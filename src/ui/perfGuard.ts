// v0.24 (board AC): the pre-run guard, the pure part (no I/O; docs/sql-safety-ts.md). Before a console statement runs:
// is it a candidate (SELECT when "Also check SELECT", UPDATE, DELETE), which tables does it read, may the cached table
// statistics skip the check (zero round-trips), the one plain EXPLAIN that is sent otherwise (never ANALYZE), the rows
// the plan reads, the warning text per engine and the "Add LIMIT n" rewrite. Node tests: scripts/test-perf.mjs.
import type { Driver } from "../types";
import { maskCode } from "./params";
import { classifyStatement, statementCount } from "./prodSafety";
import type { StatementClass } from "./prodSafety";
import { explainRequest } from "./explainSql";
import type { ExplainRequest } from "./explainSql";
import { findStat, identKey } from "./tableStatsCore";
import type { StatsMap, TableRef } from "./tableStatsCore";
import { rowsLabel } from "./perfSettings";

/** Statement kinds the guard checks. */
export type GuardKind = "SELECT" | "UPDATE" | "DELETE";

/**
 * The kind the guard checks for this statement, or null: one statement only, SELECT (plain reads — no side-effect
 * calls, no SELECT INTO) when `checkSelect`, UPDATE, DELETE. Everything else runs as before.
 */
export function guardKind(sql: string, driver: Driver, checkSelect: boolean): GuardKind | null {
  if (driver === "redis" || driver === "kafka") return null;
  const body = sql.trim().replace(/;\s*$/, "");
  if (!body || statementCount(body, driver) !== 1) return null;
  const c = classifyStatement(body, driver);
  if (c.kind === "UPDATE" || c.kind === "DELETE") return c.kind;
  if (c.kind === "SELECT" && !c.write && checkSelect) return "SELECT";
  return null;
}

/** A table a statement reads, as written (identKey-ed parts) with its alias. */
export interface StmtTable extends TableRef {
  alias: string | null;
  /** The reference as written (`public.orders`). */
  raw: string;
}

interface Tok {
  t: "w" | "q" | "p" | "s";
  /** Words lower-cased; quoted names unquoted; punctuation as is. */
  v: string;
  /** Original text. */
  raw: string;
}

const CLOSE: Record<string, string> = { '"': '"', "`": "`", "[": "]" };

/** Tokens of the code (comments dropped, string literals as "s", quoted names unquoted). */
function tokens(sql: string, driver: Driver): Tok[] {
  const m = maskCode(sql, driver);
  const out: Tok[] = [];
  let i = 0;
  while (i < m.length) {
    const c = m[i];
    if (/\s/.test(c)) {
      i++;
    } else if (c === "'") {
      let j = i + 1;
      while (j < m.length && m[j] !== "'") j++;
      out.push({ t: "s", v: "", raw: sql.slice(i, j + 1) });
      i = j + 1;
    } else if (CLOSE[c] !== undefined && (c !== "[" || driver === "mssql" || driver === "sqlite")) {
      const close = CLOSE[c];
      let j = i + 1;
      while (j < m.length && m[j] !== close) j++;
      const raw = sql.slice(i, j + 1);
      out.push({ t: "q", v: raw.slice(1, -1).split(close + close).join(close), raw });
      i = j + 1;
    } else if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < m.length && /[\w$#@]/.test(m[j])) j++;
      const raw = sql.slice(i, j);
      out.push({ t: "w", v: raw.toLowerCase(), raw });
      i = j;
    } else {
      out.push({ t: "p", v: c, raw: c });
      i++;
    }
  }
  return out;
}

/** Words that end a FROM list item (never an alias). */
const NOT_ALIAS = new Set(
  "where join inner left right full outer cross natural on using set group order limit offset fetch union intersect except having window for returning into values select from as lateral straight_join with option qualify tablesample partition".split(
    " ",
  ),
);
const QUERY_START = new Set(["select", "with", "values", "table"]);

/**
 * The tables a statement reads after FROM / JOIN / UPDATE / USING (comma lists included), at query level (not inside
 * function calls such as EXTRACT(… FROM …)); CTE names, derived tables and table functions are left out. Parts are
 * identKey-ed (PostgreSQL folds unquoted names).
 */
export function referencedTables(sql: string, driver: Driver): StmtTable[] {
  const t = tokens(sql, driver);
  const ctes = new Set<string>();
  for (let i = 0; i + 2 < t.length; i++) {
    // `name AS (` / `name (cols) AS (` only appear in WITH lists
    if ((t[i].t === "w" || t[i].t === "q") && t[i + 1].v === "as" && t[i + 2].v === "(") ctes.add(t[i].v.toLowerCase());
    if ((t[i].t === "w" || t[i].t === "q") && t[i + 1].v === "(") {
      let j = i + 2;
      while (j < t.length && t[j].v !== ")" && t[j].v !== "(") j++;
      if (t[j]?.v === ")" && t[j + 1]?.v === "as" && t[j + 2]?.v === "(") ctes.add(t[i].v.toLowerCase());
    }
  }
  const out: StmtTable[] = [];
  const frames: boolean[] = [true];
  for (let i = 0; i < t.length; i++) {
    const k = t[i];
    if (k.v === "(") {
      frames.push(QUERY_START.has(t[i + 1]?.v ?? ""));
      continue;
    }
    if (k.v === ")") {
      if (frames.length > 1) frames.pop();
      continue;
    }
    if (k.t !== "w" || !frames[frames.length - 1]) continue;
    if (!["from", "join", "update", "using"].includes(k.v)) continue;
    if (k.v === "from" && t[i - 1]?.v === "distinct") continue;
    let j = i + 1;
    for (;;) {
      while (t[j] && t[j].t === "w" && (t[j].v === "only" || t[j].v === "lateral")) j++;
      const first = t[j];
      if (!first || (first.t !== "w" && first.t !== "q") || (first.t === "w" && NOT_ALIAS.has(first.v))) break;
      const parts: Tok[] = [first];
      j++;
      while (t[j]?.v === "." && t[j + 1] && (t[j + 1].t === "w" || t[j + 1].t === "q")) {
        parts.push(t[j + 1]);
        j += 2;
      }
      // a table function (generate_series(…), unnest(…)) or a function-style call: not a table
      if (t[j]?.v === "(") break;
      let alias: string | null = null;
      if (t[j]?.v === "as") j++;
      if (t[j] && (t[j].t === "q" || (t[j].t === "w" && !NOT_ALIAS.has(t[j].v)))) {
        alias = t[j].t === "q" ? t[j].v : t[j].raw;
        j++;
      }
      const key = (p: Tok): string => identKey(driver, p.t === "q" ? p.v : p.raw, p.t === "q");
      const table = key(parts[parts.length - 1]);
      const schema = parts.length > 1 ? key(parts[parts.length - 2]) : null;
      if (!(schema === null && ctes.has(table.toLowerCase()))) out.push({ schema, table, alias, raw: parts.map((p) => p.raw).join(".") });
      if (t[j]?.v !== ",") break;
      j++;
    }
  }
  return out;
}

/**
 * True when the cached statistics prove the statement can't read many rows: every referenced table is known and their
 * rows together stay under the threshold. Then nothing is sent (zero extra round-trips). No tables (SELECT 1) → true.
 */
export function smallByStats(refs: StmtTable[], stats: StatsMap | undefined, driver: Driver, defaultSchema: string | null, threshold: number): boolean {
  if (refs.length === 0) return true;
  if (!stats) return false;
  let sum = 0;
  for (const r of refs) {
    const s = findStat(stats, driver, r, defaultSchema);
    if (!s || s.rows === null) return false;
    sum += s.rows;
  }
  return sum < threshold;
}

/** The plain EXPLAIN the guard sends (estimated plan, never ANALYZE), or null when the text isn't one statement. */
export function guardExplain(driver: Driver, sql: string, serverVersion: string): ExplainRequest | null {
  return explainRequest(driver, sql, { analyze: false, buffers: false, serverVersion });
}

/** A scan in a plan. */
export interface ScanNode {
  /** Seq Scan, type ALL, Clustered Index Scan, SCAN … */
  op: string;
  table: string | null;
  /** Rows the scan reads (estimate). */
  rows: number;
  full: boolean;
  /** PostgreSQL index name / MySQL key. */
  index: string | null;
}

export interface ScanEstimate {
  /** Rows the plan reads over all scans. */
  read: number;
  /** The largest scan. */
  biggest: ScanNode | null;
  scans: ScanNode[];
}

export type ScanFormat = "pg-json" | "mysql-json" | "mysql-rows" | "sqlite" | "mssql-xml";

export interface ScanContext {
  driver: Driver;
  stats: StatsMap | undefined;
  defaultSchema: string | null;
  /** Aliases of the statement (SQLite plans name a table by its alias). */
  refs: StmtTable[];
}

const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

function tableRows(ctx: ScanContext, table: string, schema: string | null): number | null {
  const ref = ctx.refs.find((r) => r.alias !== null && r.alias.toLowerCase() === table.toLowerCase());
  const name = ref ? ref.table : table;
  const s = findStat(ctx.stats ?? new Map(), ctx.driver, { schema: ref ? ref.schema : schema, table: name }, ctx.defaultSchema);
  return s ? s.rows : null;
}

/** PostgreSQL nodes a LIMIT above can stop early through (no sort / aggregate / hash in between). */
const PG_STREAMING = new Set(["Limit", "Result", "Gather", "Subquery Scan", "Append", "ProjectSet"]);

function pgScans(node: Record<string, unknown>, ctx: ScanContext, limit: number | null, out: ScanNode[]): void {
  const type = String(node["Node Type"] ?? "");
  const planRows = num(node["Plan Rows"]) ?? 0;
  const rel = typeof node["Relation Name"] === "string" ? (node["Relation Name"] as string) : null;
  const schema = typeof node["Schema"] === "string" ? (node["Schema"] as string) : null;
  if (type === "Seq Scan" || type === "Parallel Seq Scan") {
    const workers = type === "Parallel Seq Scan" ? 1 + (num(node["Workers Planned"]) ?? 0) : 1;
    const full = (rel ? tableRows(ctx, rel, schema) : null) ?? planRows * workers;
    // under a streaming LIMIT the scan stops once it found enough rows: limit ÷ selectivity
    const rows = limit !== null ? Math.min(full, Math.ceil((limit * full) / Math.max(1, planRows * workers))) : full;
    out.push({ op: type, table: rel, rows, full: true, index: null });
  } else if (/^(Index Scan|Index Only Scan|Bitmap Heap Scan)$/.test(type)) {
    out.push({ op: type, table: rel, rows: planRows, full: false, index: typeof node["Index Name"] === "string" ? (node["Index Name"] as string) : null });
  }
  const next = type === "Limit" ? planRows : PG_STREAMING.has(type) ? limit : null;
  for (const c of Array.isArray(node.Plans) ? (node.Plans as Record<string, unknown>[]) : []) pgScans(c, ctx, next, out);
}

function mysqlJsonScans(v: unknown, out: ScanNode[]): void {
  if (Array.isArray(v)) {
    for (const x of v) mysqlJsonScans(x, out);
    return;
  }
  if (typeof v !== "object" || v === null) return;
  const o = v as Record<string, unknown>;
  if (typeof o.access_type === "string") {
    const rows = num(o.rows_examined_per_scan) ?? num(o.rows) ?? 0;
    const access = o.access_type;
    out.push({ op: `type ${access}`, table: typeof o.table_name === "string" ? o.table_name : null, rows, full: access === "ALL" || access === "index", index: typeof o.key === "string" ? o.key : null });
  }
  for (const k of Object.keys(o)) mysqlJsonScans(o[k], out);
}

function attrs(tag: string): Record<string, string> {
  const a: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:]+)="([^"]*)"/g)) a[m[1]] = m[2];
  return a;
}

const unbracket = (s: string | undefined): string | null => (s ? s.replace(/^\[|\]$/g, "").replace(/\]\]/g, "]") : null);

/** Rows the plan reads, from the guard's EXPLAIN result (or the production estimate's), or null when unreadable. */
export function scanEstimate(format: ScanFormat, columns: string[], rows: unknown[][], ctx: ScanContext): ScanEstimate | null {
  const scans: ScanNode[] = [];
  try {
    if (format === "pg-json") {
      const raw = rows[0]?.[0];
      const j = (typeof raw === "string" ? JSON.parse(raw) : raw) as { Plan?: Record<string, unknown> }[];
      const plan = j?.[0]?.Plan;
      if (!plan) return null;
      pgScans(plan, ctx, null, scans);
    } else if (format === "mysql-json") {
      const raw = rows[0]?.[0];
      mysqlJsonScans(typeof raw === "string" ? JSON.parse(raw) : raw, scans);
    } else if (format === "mysql-rows") {
      const col = (n: string): number => columns.findIndex((c) => c.toLowerCase() === n);
      const ti = col("type");
      const ri = col("rows");
      if (ti < 0 || ri < 0) return null;
      const tbl = col("table");
      const key = col("key");
      for (const r of rows) {
        const access = String(r[ti] ?? "");
        const n = num(r[ri]);
        if (n === null || !access) continue;
        out(scans, { op: `type ${access}`, table: tbl >= 0 && typeof r[tbl] === "string" ? (r[tbl] as string) : null, rows: n, full: access === "ALL" || access === "index", index: key >= 0 && typeof r[key] === "string" ? (r[key] as string) : null });
      }
    } else if (format === "sqlite") {
      for (const r of rows) {
        const detail = String(r[r.length - 1] ?? "");
        const m = /^(SCAN|SEARCH)\s+(?:TABLE\s+)?(\S+)(?:\s+AS\s+(\S+))?/.exec(detail);
        if (!m) continue;
        const n = tableRows(ctx, m[2], null);
        const full = m[1] === "SCAN" && !/USING (?:COVERING )?INDEX/.test(detail);
        if (n === null) continue;
        out(scans, { op: detail, table: m[2], rows: full ? n : Math.min(n, 1), full, index: null });
      }
    } else {
      const xml = rows.map((r) => String(r[0] ?? "")).join("");
      const ops = [...xml.matchAll(/<RelOp\b([^>]*)>/g)];
      ops.forEach((m, i) => {
        const a = attrs(m[1]);
        const op = a.PhysicalOp ?? "";
        if (!/Scan|Seek|Lookup/.test(op)) return;
        const end = i + 1 < ops.length ? (ops[i + 1].index as number) : xml.length;
        const objTag = /<Object\b([^>]*)\/?>/.exec(xml.slice(m.index as number, end));
        const o = objTag ? attrs(objTag[1]) : {};
        const full = /^(Table Scan|Clustered Index Scan|Index Scan)$/.test(op);
        const n = (full ? num(a.TableCardinality) : null) ?? num(a.EstimatedRowsRead) ?? num(a.EstimateRows) ?? 0;
        const table = unbracket(o.Table);
        out(scans, { op, table: table && o.Schema ? `${unbracket(o.Schema)}.${table}` : table, rows: n, full, index: unbracket(o.Index) });
      });
    }
  } catch {
    return null;
  }
  const read = scans.reduce((a, s) => a + s.rows, 0);
  const biggest = scans.reduce<ScanNode | null>((b, s) => (b === null || s.rows > b.rows ? s : b), null);
  return { read, biggest, scans };
}

function out(list: ScanNode[], n: ScanNode): void {
  list.push(n);
}

/** What the warning chip says. */
export interface GuardWarning {
  title: string;
  why: string;
  meta: string;
}

/** `~83M`, `~1.2M`, `~8.3k`, `~500`. */
export function approx(n: number): string {
  return "~" + rowsLabel(Math.round(n));
}

function hasLeadingWildcardLike(sql: string, driver: Driver): boolean {
  const m = maskCode(sql, driver);
  const re = /\b(i?like)\s+'/gi;
  let r: RegExpExecArray | null;
  while ((r = re.exec(m))) {
    if (sql[r.index + r[0].length] === "%") return true;
  }
  return false;
}

/**
 * The warning when the plan reads more than `threshold` rows, else null. Engine wording (board AC): PostgreSQL "Scans
 * ~83M rows · Seq Scan on payments", MySQL "type ALL on payments (full table scan)", SQL Server "Reads ~83M rows ·
 * Clustered Index Scan on dbo.payments", SQLite "Full scan of payments". `limited`: re-checked after Add LIMIT.
 */
export function guardWarning(driver: Driver, sql: string, est: ScanEstimate, threshold: number, elapsedMs: number, limited: boolean): GuardWarning | null {
  if (est.read <= threshold || !est.biggest) return null;
  const b = est.biggest;
  const on = b.table ?? "a table";
  const ms = `${Math.max(0, Math.round(elapsedMs))} ms`;
  const warns = `warns above ${rowsLabel(threshold)} rows`;
  let title = `Scans ${approx(est.read)} rows`;
  let why: string;
  let meta: string;
  if (driver === "postgres") {
    why = b.full ? `${b.op} on ${on}` : `${b.op}${b.index ? " using " + b.index : ""} on ${on}`;
    if (b.full && hasLeadingWildcardLike(sql, driver)) why += " — LIKE '%…%' can't use a btree index";
    meta = `Plain EXPLAIN (nothing ran) · ${ms} · ${warns}`;
  } else if (driver === "mysql") {
    why = `${b.op} on ${on}${b.full ? (b.op === "type index" ? " (full index scan)" : " (full table scan)") : ""}`;
    meta = `EXPLAIN · ${ms} · ${warns}`;
  } else if (driver === "mssql") {
    title = `Reads ${approx(est.read)} rows`;
    why = `${b.op} on ${on}`;
    meta = `Estimated plan (SHOWPLAN_XML) · ${ms} · ${warns}`;
  } else {
    title = b.full ? `Full scan of ${on}` : `Reads ${approx(est.read)} rows`;
    why = `${b.op} — ${approx(b.rows)} rows per sqlite_stat1`;
    meta = `EXPLAIN QUERY PLAN · ${ms} · local file, no round-trip`;
  }
  if (limited) {
    title = driver === "sqlite" ? `Still a full scan of ${on}` : `Still ${title.charAt(0).toLowerCase()}${title.slice(1)}`;
    why = /\border\s+by\b/i.test(maskCode(sql, driver))
      ? "ORDER BY needs every matching row, so LIMIT can't stop the scan early"
      : "few rows match, so LIMIT can't stop the scan early";
  }
  return { title, why, meta };
}

/** Production writes: the "Reads" line of the single production confirmation (no second prompt). */
export function prodReadsText(driver: Driver, est: ScanEstimate, threshold: number): string | null {
  if (est.read <= threshold || !est.biggest) return null;
  const b = est.biggest;
  const on = b.table ?? "a table";
  const op = driver === "mysql" && b.full ? `full table scan of ${on}` : `${b.op} on ${on}`;
  return `${approx(est.read)} rows · ${op} — slow, and row locks are held until it finishes`;
}

/** Index of the end of the last code character (before trailing comments / `;` / whitespace). */
function codeEnd(masked: string): number {
  let e = masked.length;
  while (e > 0 && /[\s;]/.test(masked[e - 1])) e--;
  return e;
}

/** Index of the first top-level occurrence (depth 0) of a word in masked text from `from`, or -1. */
function topWord(masked: string, words: RegExp, from = 0): number {
  let depth = 0;
  for (let i = from; i < masked.length; i++) {
    const c = masked[i];
    if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && /[A-Za-z]/.test(c) && !/[\w$]/.test(masked[i - 1] ?? " ")) {
      const m = words.exec(masked.slice(i, i + 30));
      if (m && m.index === 0) return i;
    }
  }
  return -1;
}

/**
 * "Add LIMIT n": the SELECT with a row limit — PostgreSQL / MySQL / SQLite `LIMIT n` after the last clause (before a
 * trailing comment and `;`), SQL Server `TOP (n)` after the main SELECT [DISTINCT]. null when it can't be added safely:
 * not a plain SELECT, a limit / TOP / FETCH / OFFSET already there, FOR UPDATE / INTO, SQL Server set operations.
 */
export function addLimit(driver: Driver, sql: string, n: number): string | null {
  if (!Number.isInteger(n) || n <= 0) return null;
  const c: StatementClass = classifyStatement(sql, driver);
  if (c.kind !== "SELECT" || c.write || statementCount(sql, driver) !== 1) return null;
  const m = maskCode(sql, driver);
  if (topWord(m, /^(?:limit|fetch|offset|top|for\s+(?:update|share|no\s+key|key)|into|lock\s+in)\b/i) >= 0) return null;
  if (driver === "mssql") {
    if (topWord(m, /^(?:union|intersect|except)\b/i) >= 0) return null;
    const head = m.length - m.replace(/^[\s(]+/, "").length;
    const sel = /^with\b/i.test(m.slice(head)) ? topWord(m, /^select\b/i, head + 4) : head;
    if (sel < 0) return null;
    const s = /^select(\s+(?:distinct|all)\b)?/i.exec(m.slice(sel)) as RegExpExecArray;
    const at = sel + s[0].length;
    return `${sql.slice(0, at)} TOP (${n})${sql.slice(at)}`;
  }
  const end = codeEnd(m);
  const line = sql.slice(0, end).includes("\n") ? "\n" : " ";
  return `${sql.slice(0, end)}${line}LIMIT ${n}${sql.slice(end)}`;
}
