// The SQL of Explain plan (pure, no DOM; docs/sql-safety-ts.md): the EXPLAIN wrapper per dialect, the
// transaction every ANALYZE runs in (BEGIN … ROLLBACK, SAVEPOINT … ROLLBACK TO in a manual transaction, SQL Server
// SAVE / ROLLBACK TRANSACTION) and the CREATE INDEX text of plan hints. Moved out of explainPlan.ts / consoleOps.ts;
// explainPlan.ts re-exports the request helpers. Node tests: scripts/test-sql-safety.mjs.
import type { Driver } from "../types";
import { statementCount } from "./prodSafety";
import type { StatementClass } from "./prodSafety";

export type PlanFormat = "pg-json" | "mysql-json" | "mysql-tree" | "sqlite" | "mssql-xml";

export interface ExplainRequest {
  /** Statements run before / after the explain (SQL Server SHOWPLAN on / off). */
  pre: string[];
  sql: string;
  post: string[];
  format: PlanFormat;
  /** ANALYZE actually applied (false where the dialect has none). */
  analyze: boolean;
}

/** MySQL 8.0.18+ (not MariaDB) has EXPLAIN ANALYZE. */
export function mysqlHasAnalyze(serverVersion: string): boolean {
  if (/maria/i.test(serverVersion)) return false;
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(serverVersion.trim());
  if (!m) return false;
  const v = [Number(m[1]), Number(m[2]), Number(m[3])];
  return v[0] > 8 || (v[0] === 8 && (v[1] > 0 || v[2] >= 18));
}

/** Whether the dialect / server can run EXPLAIN ANALYZE (SQL Server: the actual plan via SET STATISTICS XML). */
export function analyzeSupported(driver: Driver, serverVersion: string): boolean {
  return driver === "postgres" || driver === "mssql" || (driver === "mysql" && mysqlHasAnalyze(serverVersion));
}

/**
 * Put in front of a SQL Server statement run under SET SHOWPLAN_XML / SET STATISTICS XML: the backend
 * (`db/mssql.rs`) then returns only the showplan result sets (one row each) instead of the statement's own results.
 */
export const MSSQL_SHOWPLAN_MARKER = "/*datatrip:showplan*/";

/**
 * The explain statement(s) for `sql` (one statement, no trailing `;`). null for empty text and for text holding more
 * than one statement: `EXPLAIN SELECT 1; DELETE FROM t` would run the DELETE on servers that accept several statements
 * per call.
 */
export function explainRequest(driver: Driver, sql: string, opts: { analyze: boolean; buffers: boolean; serverVersion: string }): ExplainRequest | null {
  const body = sql.trim().replace(/;\s*$/, "");
  if (!body || statementCount(body, driver) !== 1) return null;
  if (driver === "postgres") {
    const o = ["FORMAT JSON"];
    if (opts.analyze) o.push("ANALYZE");
    if (opts.analyze && opts.buffers) o.push("BUFFERS");
    return { pre: [], sql: `EXPLAIN (${o.join(", ")}) ${body}`, post: [], format: "pg-json", analyze: opts.analyze };
  }
  if (driver === "mysql") {
    if (opts.analyze && mysqlHasAnalyze(opts.serverVersion)) return { pre: [], sql: `EXPLAIN ANALYZE ${body}`, post: [], format: "mysql-tree", analyze: true };
    return { pre: [], sql: `EXPLAIN FORMAT=JSON ${body}`, post: [], format: "mysql-json", analyze: false };
  }
  if (driver === "sqlite") return { pre: [], sql: `EXPLAIN QUERY PLAN ${body}`, post: [], format: "sqlite", analyze: false };
  if (driver === "mssql") {
    // ANALYZE: the statement runs with STATISTICS XML (actual rows / time per operator); else the estimated plan
    const text = `${MSSQL_SHOWPLAN_MARKER} ${body}`;
    if (opts.analyze) return { pre: ["SET STATISTICS XML ON"], sql: text, post: ["SET STATISTICS XML OFF"], format: "mssql-xml", analyze: true };
    return { pre: ["SET SHOWPLAN_XML ON"], sql: text, post: ["SET SHOWPLAN_XML OFF"], format: "mssql-xml", analyze: false };
  }
  return null;
}

/** Everything runExplain sends, in order. */
export interface ExplainSteps {
  req: ExplainRequest;
  /** ANALYZE of a write: ask the user first. */
  ask: boolean;
  /** Opens the transaction (savepoint) the ANALYZE runs in; null when nothing runs (no ANALYZE). */
  begin: string | null;
  /** Undo everything the statement did, in order (rollback, then release the savepoint); empty without `begin`. */
  end: string[];
}

/**
 * The statements of one explain. Every ANALYZE — of a write or of anything else, since a SELECT may call a function
 * that writes — runs inside a transaction that is always rolled back: BEGIN / START TRANSACTION / BEGIN TRANSACTION …
 * ROLLBACK in auto-commit mode, a savepoint inside the user's manual transaction. DDL can't be explained. Throws with
 * the message to show.
 */
export function explainSteps(driver: Driver, sql: string, c: StatementClass, o: { analyze: boolean; buffers: boolean; serverVersion: string; manualTx: boolean }): ExplainSteps {
  const req = explainRequest(driver, sql, o);
  if (!req) throw new Error(sql.trim() ? "Explain shows one statement at a time" : "Nothing to explain");
  if (c.ddl) throw new Error(`EXPLAIN can't show a plan for ${c.kind} statements`);
  if (!req.analyze) return { req, ask: false, begin: null, end: [] };
  const ms = driver === "mssql";
  if (o.manualTx) {
    return {
      req,
      ask: c.write,
      begin: ms ? "SAVE TRANSACTION dt_explain" : "SAVEPOINT dt_explain",
      end: ms ? ["ROLLBACK TRANSACTION dt_explain"] : ["ROLLBACK TO SAVEPOINT dt_explain", "RELEASE SAVEPOINT dt_explain"],
    };
  }
  return { req, ask: c.write, begin: driver === "mysql" ? "START TRANSACTION" : ms ? "BEGIN TRANSACTION" : "BEGIN", end: [ms ? "ROLLBACK TRANSACTION" : "ROLLBACK"] };
}

// ---------------------------------------------------------------- plan hints: CREATE INDEX text (shown, never run)

/** A name for a hint's DDL: bare when a plain lower-case identifier, else quoted for the dialect. */
export function hintIdent(driver: Driver, name: string): string {
  if (/^[a-z_][a-z0-9_]*$/.test(name)) return name;
  if (driver === "mysql") return "`" + name.replace(/`/g, "``") + "`";
  if (driver === "mssql") return "[" + name.replace(/]/g, "]]") + "]";
  return '"' + name.replace(/"/g, '""') + '"';
}

/** `CREATE INDEX idx_<table>_<col> ON <schema>.<table> (<col>);` for a full scan's filter column. */
export function indexDdl(driver: Driver, schema: string | null, table: string, col: string): string {
  const t = schema && driver !== "sqlite" ? `${hintIdent(driver, schema)}.${hintIdent(driver, table)}` : hintIdent(driver, table);
  const idxName = `idx_${table}_${col}`.replace(/[^\w]/g, "_").slice(0, 60);
  return `CREATE INDEX ${hintIdent(driver, idxName)} ON ${t} (${hintIdent(driver, col)});`;
}

const bracket = (s: string): string => "[" + s.replace(/]/g, "]]") + "]";

/** SQL Server's missing-index suggestion as CREATE INDEX … INCLUDE (…); names from the plan XML, brackets removed. */
export function mssqlMissingIndexDdl(schema: string | null, table: string, cols: string[], include: string[]): string {
  const tbl = (schema ? `${bracket(schema)}.` : "") + bracket(table);
  const name = `IX_${table}_${cols.join("_")}`.replace(/[^\w]/g, "_").slice(0, 120);
  return `CREATE INDEX ${bracket(name)} ON ${tbl} (${cols.map(bracket).join(", ")})${include.length ? ` INCLUDE (${include.map(bracket).join(", ")})` : ""};`;
}
