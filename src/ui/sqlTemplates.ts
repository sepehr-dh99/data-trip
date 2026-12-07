// Statements the UI writes for the user to read or run (pure, no DOM; docs/sql-safety-ts.md): opening a
// table (explorer, navigator, palette — run at once), routine / sequence skeletons (inserted, not run), AI sample rows
// (run at once, read-only), the PostgreSQL search_path of a console (run at once), the example cross-source query
// (inserted) and the import plan preview (shown; the backend builds the statements it runs from the ImportRequest).
// Moved out of navigator.ts / explorer.ts / app.ts / aiContext.ts / crossSource.ts / importWizard.ts / console.ts.
// Node tests: scripts/test-sql-builders.mjs.
import type { Driver, ImportRequest, RoutineNode, SchemaNode, TableNode } from "../types";
import type { Dialect } from "./designerSql";
import { qname } from "./designerSql";
import { refPart, tableRef } from "./federation";
import { qualifiedName, quoteIdent } from "./sqlutil";

// ---------------------------------------------------------------- objects

/** `SELECT * FROM "schema"."table" ` — what opening a table / view runs (the trailing space is for typing on). */
export function openTableSql(driver: Driver, schema: string | null, table: string): string {
  return `SELECT * FROM ${qualifiedName(driver, schema, table)} `;
}

/** A call skeleton for a routine (inserted, not run). The catalog's argument list goes in a comment, `*\/` and `/*` defused. */
export function routineSkeleton(driver: Driver, schema: string, r: Pick<RoutineNode, "name" | "kind" | "arguments">): string {
  const q = qualifiedName(driver, schema, r.name);
  const args = r.arguments ? `/* ${r.arguments.replace(/\*\//g, "* /").replace(/\/\*/g, "/ *")} */` : "";
  if (driver === "mssql") return r.kind === "procedure" ? `EXEC ${q} ${args}` : `SELECT ${q}(${args})`;
  return r.kind === "procedure" ? `CALL ${q}(${args});` : `SELECT ${q}(${args});`;
}

/** The skeleton when the routine isn't in the cached metadata. */
export function routineFallback(driver: Driver, schema: string, name: string, kind: string): string {
  return `${kind === "procedure" ? "CALL" : "SELECT"} ${qualifiedName(driver, schema, name)}()`;
}

/**
 * The statement inserted for a sequence (not run): PostgreSQL / SQL Server fetch the next value (advances the
 * sequence when run; on production the write confirmation asks first), others show it.
 */
export function sequenceSql(driver: Driver, schema: string, name: string): string {
  const q = qualifiedName(driver, schema, name);
  if (driver === "postgres") return `SELECT nextval('${q.replace(/'/g, "''")}');`;
  if (driver === "mssql") return `SELECT NEXT VALUE FOR ${q};`;
  return `SELECT * FROM ${q};`;
}

/** `SET search_path TO "schema", public` — a PostgreSQL console's explicit schema. */
export function searchPathSql(schema: string): string {
  return `SET search_path TO ${quoteIdent("postgres", schema)}, public`;
}

// ---------------------------------------------------------------- AI sample rows

export const SAMPLE_ROWS = 20;

/** `SELECT * … LIMIT 20` (SQL Server: TOP 20) for one table, identifiers quoted. */
export function sampleSql(driver: Driver, schema: string, table: string): string {
  const q = (driver === "postgres" || driver === "mssql" ? quoteIdent(driver, schema) + "." : "") + quoteIdent(driver, table);
  return driver === "mssql" ? `SELECT TOP ${SAMPLE_ROWS} * FROM ${q}` : `SELECT * FROM ${q} LIMIT ${SAMPLE_ROWS}`;
}

// ---------------------------------------------------------------- import plan preview

const fmtN = (n: number): string => n.toLocaleString();

/** The statements an import runs, as shown in the wizard (placeholders for the values; the backend binds them). */
export function importPlanSql(d: Dialect, req: Pick<ImportRequest, "target" | "mapping" | "keyColumns" | "options">, rows: number, batch: number): string {
  const T = qname(d, req.target.schema, req.target.table);
  const cols = req.mapping.map((m) => qname(d, null, m.column)).join(", ");
  const batches = Math.max(1, Math.ceil(rows / Math.max(1, batch)));
  const ph = d === "postgres" ? "$1, $2, …" : d === "mssql" ? "@P1, @P2, …" : "?, ?, …";
  const lines: string[] = [];
  for (const c of req.target.createSql) lines.push(c);
  if (req.options.truncate) lines.push(d === "sqlite" ? `DELETE FROM ${T};` : `TRUNCATE TABLE ${T};`);
  const keys = req.keyColumns.map((k) => qname(d, null, k)).join(", ");
  const head = req.options.onConflict === "skip" && d === "mysql" ? "INSERT IGNORE INTO" : d === "mssql" && req.options.onConflict === "update" ? "MERGE INTO" : "INSERT INTO";
  let s = `${head} ${T} (${cols})\nVALUES (${ph}), …   -- ~${fmtN(rows)} rows in ${fmtN(batches)} batch${batches === 1 ? "" : "es"}`;
  if (req.options.onConflict === "skip") s += d === "postgres" || d === "sqlite" ? `\nON CONFLICT DO NOTHING` : d === "mssql" ? `\n-- rows whose key (${keys}) exists are skipped (WHERE NOT EXISTS)` : "";
  if (req.options.onConflict === "update") s += d === "postgres" || d === "sqlite" ? `\nON CONFLICT (${keys}) DO UPDATE SET …` : d === "mysql" ? "\nON DUPLICATE KEY UPDATE …" : `\n-- MERGE … ON (${keys}) WHEN MATCHED THEN UPDATE … WHEN NOT MATCHED THEN INSERT …`;
  lines.push(s + ";");
  if (req.options.transaction === "single") {
    lines.unshift("BEGIN;");
    lines.push("COMMIT;   -- or ROLLBACK if any row fails");
  }
  return lines.join("\n");
}

// ---------------------------------------------------------------- example cross-source query

export interface ExampleSource {
  /** How the source is written in SQL: its slug (or quoted name / attached alias). */
  ref: string;
  /** Data source name (for the comment line). */
  name: string;
  driver: Driver;
  /** Database the tables come from (null = unknown: the older `source.schema.table` form is written). */
  database: string | null;
  schemas: SchemaNode[];
  /** Schema unqualified names resolve to (tried first). */
  defaultSchema: string | null;
}

interface Cand {
  schema: string;
  t: TableNode;
  cols: Set<string>;
  def: boolean;
}

const SYSTEM_SCHEMA = /^(information_schema|pg_catalog|pg_toast|sys|mysql|performance_schema|INFORMATION_SCHEMA)$/;

/** Tables of a source worth showing in an example (plain tables first, then views), default schema first. */
function candidates(src: ExampleSource): Cand[] {
  const out: Cand[] = [];
  for (const s of src.schemas) {
    if (SYSTEM_SCHEMA.test(s.name)) continue;
    for (const t of s.tables) out.push({ schema: s.name, t, cols: new Set(t.columns.map((c) => c.name.toLowerCase())), def: s.name === src.defaultSchema });
  }
  const rank = (c: Cand): number => (c.t.kind === "table" ? 0 : 2) + (c.def ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b) || a.t.name.localeCompare(b.t.name)).slice(0, 400);
}

/** "users" → "user", "categories" → "category", "addresses" → "address". */
function singular(n: string): string {
  const s = n.toLowerCase();
  if (s.endsWith("ies") && s.length > 4) return s.slice(0, -3) + "y";
  if (/(sses|xes|ches|shes)$/.test(s)) return s.slice(0, -2);
  if (s.endsWith("s") && !s.endsWith("ss") && s.length > 2) return s.slice(0, -1);
  return s;
}

/** Original-case column name of `t` matching lower-case `low` (always one of its columns: `cols` was built from them). */
const colOf = (t: TableNode, low: string): string => (t.columns.find((c) => c.name.toLowerCase() === low) as TableNode["columns"][number]).name;

interface Join {
  score: number;
  /** Column of the first table, column of the second. */
  ac: string;
  bc: string;
}

function joinOf(a: Cand, b: Cand): Join | null {
  const aFk = singular(b.t.name) + "_id";
  if (a.cols.has(aFk) && b.cols.has("id")) return { score: 5, ac: colOf(a.t, aFk), bc: colOf(b.t, "id") };
  const bFk = singular(a.t.name) + "_id";
  if (b.cols.has(bFk) && a.cols.has("id")) return { score: 5, ac: colOf(a.t, "id"), bc: colOf(b.t, bFk) };
  const common = [...a.cols].filter((c) => c !== "id" && c.endsWith("_id") && b.cols.has(c)).sort()[0];
  if (common) return { score: 3, ac: colOf(a.t, common), bc: colOf(b.t, common) };
  for (const c of ["uuid", "email", "code", "sku", "name"]) if (a.cols.has(c) && b.cols.has(c)) return { score: 2, ac: colOf(a.t, c), bc: colOf(b.t, c) };
  if (a.cols.has("id") && b.cols.has("id")) return { score: 1, ac: colOf(a.t, "id"), bc: colOf(b.t, "id") };
  return null;
}

/** Table alias: the table's first letter (a second one if both start alike). */
function tableAlias(name: string, taken: string): string {
  const l = (/[a-z]/i.exec(name)?.[0] ?? "t").toLowerCase();
  return l === taken ? l + "2" : l;
}

const colRef = (alias: string, col: string): string => `${alias}.${refPart(col)}`;

/**
 * An example cross-source query over the first two sources that have tables: a pair of tables that share a
 * join column (orders.user_id = users.id, a common *_id column…) when one exists, else the first table of each
 * with a join condition to adjust. Null when fewer than two sources have tables. Inserted into the editor, not run.
 */
export function exampleQuery(sources: ExampleSource[]): string | null {
  const withTables = sources.map((s) => ({ s, c: candidates(s) })).filter((x) => x.c.length > 0);
  if (withTables.length < 2) return null;
  const [A, B] = withTables;
  let best: { a: Cand; b: Cand; j: Join } | null = null;
  // Bounded search: enough for real schemas, cheap for huge ones.
  for (const a of A.c.slice(0, 150)) {
    for (const b of B.c.slice(0, 150)) {
      const j = joinOf(a, b);
      if (j && (!best || j.score > best.j.score)) best = { a, b, j };
    }
    if (best && best.j.score >= 5) break;
  }
  const a = best?.a ?? A.c[0];
  const b = best?.b ?? B.c[0];
  const aa = tableAlias(a.t.name, "");
  const ba = tableAlias(b.t.name, aa);
  // source.database.table (PostgreSQL / SQL Server schemas other than public / dbo: source.database.schema.table).
  const ref = (src: ExampleSource, c: Cand): string => tableRef(src.ref, src.driver, src.database, c.schema, c.t.name);
  const strong = best !== null && best.j.score >= 2;
  const j = best?.j ?? null;
  const pick = (c: Cand, n: number, skip: string | null): string[] =>
    c.t.columns
      .map((x) => x.name)
      .filter((x) => x !== skip)
      .slice(0, n);
  const aCols = pick(a, 3, null).map((x) => colRef(aa, x));
  const bCols = pick(b, 2, j?.bc ?? null).map((x) => colRef(ba, x));
  const cols = [...aCols, ...bCols];
  const lines: string[] = [];
  lines.push(
    strong
      ? `-- Example: ${oneLine(a.t.name)} (${oneLine(A.s.name)}) joined with ${oneLine(b.t.name)} (${oneLine(B.s.name)})`
      : `-- Example: ${oneLine(a.t.name)} (${oneLine(A.s.name)}) next to ${oneLine(b.t.name)} (${oneLine(B.s.name)}) — adjust the join condition`,
  );
  lines.push(`SELECT ${cols.length ? cols.join(", ") : `${aa}.*, ${ba}.*`}`);
  lines.push(`FROM ${ref(A.s, a)} ${aa}`);
  if (j) lines.push(`JOIN ${ref(B.s, b)} ${ba} ON ${colRef(ba, j.bc)} = ${colRef(aa, j.ac)}`);
  else {
    const ac = a.t.columns[0]?.name;
    const bc = b.t.columns[0]?.name;
    lines.push(ac && bc ? `JOIN ${ref(B.s, b)} ${ba} ON ${colRef(ba, bc)} = ${colRef(aa, ac)}` : `CROSS JOIN ${ref(B.s, b)} ${ba}`);
  }
  lines.push("LIMIT 100;");
  return lines.join("\n");
}

/** A name inside a `--` comment line: a line break would end the comment and make the rest code. */
function oneLine(s: string): string {
  return s.replace(/[\r\n]+/g, " ");
}
