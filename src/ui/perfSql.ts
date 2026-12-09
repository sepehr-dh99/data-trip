// v0.24 (board AC): the SQL of the Performance tab and of "Still running", the pure part (no I/O;
// docs/sql-safety-ts.md). Every statement here that DataTrip runs itself only reads statistics views / catalogs, is
// one statement and passes the read-only guard; the action SQL (DROP INDEX, VACUUM, OPTIMIZE, REORGANIZE, setup,
// GRANT) is only ever written into a console for the user to run (production confirmation applies there).
// Real-database fixtures: scripts/emit-sql-fixtures.mjs (area "perf"). Node tests: scripts/test-perf.mjs.
import type { Driver } from "../types";
import { maskCode, stringLiteral } from "./params";
import { classifyStatement, statementCount } from "./prodSafety";
import { quoteIdent } from "./sqlutil";
import { explainRequest } from "./explainSql";
import type { ExplainRequest } from "./explainSql";

export type InsightsDriver = "postgres" | "mysql" | "mssql";
export type Section = "top" | "idx" | "tables" | "tx" | "cache" | "mine";

export function hasInsights(driver: Driver): driver is InsightsDriver {
  return driver === "postgres" || driver === "mysql" || driver === "mssql";
}

const epoch = (x: string): string => `floor(extract(epoch FROM ${x}))::bigint`;
const PG_NOT_SYSTEM = "n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'";
const MY_NOT_SYSTEM = "('mysql', 'performance_schema', 'sys', 'information_schema')";

// ---------------------------------------------------------------- probes (state: Ready / Not set up / No permission)

/** server_version_num, pg_stat_statements schema / version, shared_preload_libraries (null when hidden), can read all stats, user, database, stats reset. */
export const PG_PROBE =
  "SELECT current_setting('server_version_num')::int, " +
  "(SELECT n.nspname FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pg_stat_statements'), " +
  "(SELECT e.extversion FROM pg_catalog.pg_extension e WHERE e.extname = 'pg_stat_statements'), " +
  "(SELECT s.setting FROM pg_catalog.pg_settings s WHERE s.name = 'shared_preload_libraries'), " +
  "EXISTS (SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname IN ('pg_read_all_stats', 'pg_monitor') AND pg_catalog.pg_has_role(current_user, r.oid, 'MEMBER')) " +
  "OR COALESCE((SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = current_user), false), " +
  "current_user, current_database(), " +
  `(SELECT ${epoch("d.stats_reset")} FROM pg_catalog.pg_stat_database d WHERE d.datname = current_database())`;

/** performance_schema on (1 / 0), version, sys schema present, CURRENT_USER(), DATABASE(). */
export const MYSQL_PROBE = "SELECT @@performance_schema, VERSION(), (SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = 'sys'), CURRENT_USER(), DATABASE()";

/** Global status values the tab uses (uptime for "since start", buffer pool, temporary tables, deadlocks). */
export const MYSQL_STATUS =
  "SHOW GLOBAL STATUS WHERE Variable_name IN ('Uptime', 'Innodb_buffer_pool_read_requests', 'Innodb_buffer_pool_reads', 'Innodb_buffer_pool_pages_total', 'Innodb_buffer_pool_pages_free', 'Created_tmp_disk_tables', 'Created_tmp_tables', 'Innodb_deadlocks')";

/** Major version, database, Query Store state (null without access), VIEW SERVER STATE, VIEW DATABASE STATE, login, user, seconds since start. */
export const MSSQL_PROBE =
  "SELECT COALESCE(CAST(SERVERPROPERTY('ProductMajorVersion') AS int), @@MICROSOFTVERSION / 16777216), DB_NAME(), " +
  "(SELECT TOP (1) o.actual_state_desc FROM sys.database_query_store_options o), " +
  "HAS_PERMS_BY_NAME(NULL, NULL, 'VIEW SERVER STATE'), HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'VIEW DATABASE STATE'), SUSER_SNAME(), USER_NAME(), " +
  "DATEDIFF(SECOND, (SELECT d.create_date FROM sys.databases d WHERE d.name = 'tempdb'), GETDATE())";

type Row = unknown[];
const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const n = (v: unknown): number | null => {
  const x = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(x) ? x : null;
};
const truthy = (v: unknown): boolean => v === true || v === 1 || v === "1" || v === "t" || v === "true" || v === "ON";

export interface Probe {
  driver: InsightsDriver;
  /** PostgreSQL server_version_num / SQL Server major version / MySQL "8.4" as 80400. */
  version: number;
  versionText: string;
  /** pg_stat_statements schema (null = not installed); MySQL: performance_schema on ("on" / null); SQL Server: Query Store state. */
  source: string | null;
  sourceVersion: string | null;
  /** shared_preload_libraries (PostgreSQL; null = hidden from this role). */
  preload: string | null;
  /** Can read every role's statistics (pg_read_all_stats / superuser; SQL Server VIEW SERVER STATE). */
  readAll: boolean;
  /** SQL Server VIEW DATABASE STATE. */
  readDb: boolean;
  /** Current role / account (`'u'@'h'` for MySQL), login on SQL Server. */
  user: string;
  /** SQL Server database user. */
  dbUser: string | null;
  database: string | null;
  /** Unix seconds when the counters start (stats reset / server start); null unknown. */
  since: number | null;
  maria: boolean;
  hasSys: boolean;
}

/** "8.4.3" → 80403; "10.11.6-MariaDB" → 101106. */
export function mysqlVersionNum(v: string): number {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v.trim());
  return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : 0;
}

/** Decodes the probe row of a driver; `now` (Unix seconds) turns MySQL / SQL Server uptimes into a start time. */
export function parseProbe(driver: InsightsDriver, r: Row, now: number, uptime: number | null = null): Probe {
  if (driver === "postgres") {
    return {
      driver,
      version: n(r[0]) ?? 0,
      versionText: String(r[0] ?? ""),
      source: str(r[1]),
      sourceVersion: str(r[2]),
      preload: str(r[3]),
      readAll: truthy(r[4]),
      readDb: true,
      user: String(r[5] ?? ""),
      dbUser: null,
      database: str(r[6]),
      since: n(r[7]),
      maria: false,
      hasSys: false,
    };
  }
  if (driver === "mysql") {
    const v = String(r[1] ?? "");
    return {
      driver,
      version: mysqlVersionNum(v),
      versionText: v,
      source: truthy(r[0]) ? "on" : null,
      sourceVersion: null,
      preload: null,
      readAll: true,
      readDb: true,
      user: String(r[3] ?? ""),
      dbUser: null,
      database: str(r[4]),
      since: uptime === null ? null : now - uptime,
      maria: /maria/i.test(v),
      hasSys: (n(r[2]) ?? 0) > 0,
    };
  }
  const up = n(r[7]);
  return {
    driver,
    version: n(r[0]) ?? 0,
    versionText: String(r[0] ?? ""),
    source: str(r[2]),
    sourceVersion: null,
    preload: null,
    readAll: truthy(r[3]),
    readDb: truthy(r[4]),
    user: String(r[5] ?? ""),
    dbUser: str(r[6]),
    database: str(r[1]),
    since: up === null ? null : now - up,
    maria: false,
    hasSys: false,
  };
}

/** SHOW GLOBAL STATUS rows → name → number. */
export function statusMap(rows: Row[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) {
    const v = n(r[1]);
    if (v !== null) m.set(String(r[0]).toLowerCase(), v);
  }
  return m;
}

/** Whether Top queries can be read: "ready", "setup" (extension / performance_schema / Query Store missing). */
export function topState(p: Probe): "ready" | "setup" {
  if (p.driver === "mssql") return "ready";
  return p.source === null ? "setup" : "ready";
}

/** What an error of an insights query means: setup missing, no permission, or something else. */
export function errorKind(msg: string): "setup" | "denied" | "error" {
  if (/pg_stat_statements must be loaded|relation "?[\w.]*pg_stat_statements(_info)?"? does not exist|performance_schema is (?:disabled|not enabled)/i.test(msg)) return "setup";
  if (/permission denied|access denied|command denied|not have permission|insufficient privilege|VIEW (?:SERVER|DATABASE)(?: PERFORMANCE)? STATE|must be (?:superuser|a member)/i.test(msg)) return "denied";
  return "error";
}

/** pg_stat_statements versions name times total_exec_time (1.8+) or total_time. */
function pgssAtLeast(v: string | null, major: number, minor: number): boolean {
  const m = /^(\d+)\.(\d+)/.exec(v ?? "");
  return !!m && (Number(m[1]) > major || (Number(m[1]) === major && Number(m[2]) >= minor));
}

// ---------------------------------------------------------------- Top queries

/**
 * Top statements of pg_stat_statements in `schema` (quoted), current database, by total time (500 rows; the
 * count / sum over all of them in the window columns). Columns: id, query, calls, total ms, min, max, mean, stddev,
 * rows, shared hit, shared read, role, statements, sum total ms, stats reset (Unix s; 1.9+).
 */
export function pgTopSql(schema: string, extVersion: string | null): string {
  const t = pgssAtLeast(extVersion, 1, 8) ? "exec_time" : "time";
  const s = quoteIdent("postgres", schema);
  const reset = pgssAtLeast(extVersion, 1, 9) ? `(SELECT ${epoch("i.stats_reset")} FROM ${s}.pg_stat_statements_info i)` : "NULL";
  return (
    `SELECT s.queryid::text, s.query, s.calls, s.total_${t}, s.min_${t}, s.max_${t}, s.mean_${t}, s.stddev_${t}, s.rows, ` +
    `s.shared_blks_hit, s.shared_blks_read, r.rolname, count(*) OVER (), sum(s.total_${t}) OVER (), ${reset} ` +
    `FROM ${s}.pg_stat_statements s LEFT JOIN pg_catalog.pg_roles r ON r.oid = s.userid ` +
    `WHERE s.dbid = (SELECT d.oid FROM pg_catalog.pg_database d WHERE d.datname = current_database()) ` +
    `ORDER BY s.total_${t} DESC LIMIT 500`
  );
}

/**
 * Statement digests (performance_schema), by total time; times in ms (timers are picoseconds). MySQL 8.0.3+ also has
 * QUERY_SAMPLE_TEXT (a real statement for Explain). Columns: digest, text, schema, count, total, min, max, examined,
 * sent, no index, no good index, sample, digests.
 */
export function mysqlTopSql(withSample: boolean): string {
  return (
    "SELECT DIGEST, DIGEST_TEXT, SCHEMA_NAME, COUNT_STAR, SUM_TIMER_WAIT / 1000000000, MIN_TIMER_WAIT / 1000000000, MAX_TIMER_WAIT / 1000000000, " +
    `SUM_ROWS_EXAMINED, SUM_ROWS_SENT, SUM_NO_INDEX_USED, SUM_NO_GOOD_INDEX_USED, ${withSample ? "QUERY_SAMPLE_TEXT" : "NULL"}, ` +
    "(SELECT COUNT(*) FROM performance_schema.events_statements_summary_by_digest) " +
    "FROM performance_schema.events_statements_summary_by_digest WHERE DIGEST_TEXT IS NOT NULL ORDER BY SUM_TIMER_WAIT DESC LIMIT 500"
  );
}

/** MySQL 8.0.3+ (not MariaDB) records a sample statement per digest. */
export function mysqlHasSample(p: Probe): boolean {
  return !p.maria && p.version >= 80003;
}

/** Query Store runtime stats of the last `hours` (1, 24, 168), per query, by total duration. Columns as mssqlTopCacheSql. */
export function mssqlTopQsSql(hours: number): string {
  const h = [1, 24, 168].includes(hours) ? hours : 1;
  return (
    "SELECT TOP (500) CAST(q.query_id AS varchar(20)), qt.query_sql_text, SUM(rs.count_executions), SUM(rs.avg_duration * rs.count_executions) / 1000.0, " +
    "MIN(rs.min_duration) / 1000.0, MAX(rs.max_duration) / 1000.0, SUM(rs.avg_logical_io_reads * rs.count_executions) / NULLIF(SUM(rs.count_executions), 0), " +
    "COUNT(DISTINCT p.plan_id), SUM(rs.avg_rowcount * rs.count_executions) " +
    "FROM sys.query_store_runtime_stats rs " +
    "JOIN sys.query_store_runtime_stats_interval i ON i.runtime_stats_interval_id = rs.runtime_stats_interval_id " +
    "JOIN sys.query_store_plan p ON p.plan_id = rs.plan_id " +
    "JOIN sys.query_store_query q ON q.query_id = p.query_id " +
    "JOIN sys.query_store_query_text qt ON qt.query_text_id = q.query_text_id " +
    `WHERE i.end_time > DATEADD(HOUR, -${h}, SYSUTCDATETIME()) ` +
    "GROUP BY q.query_id, qt.query_sql_text ORDER BY SUM(rs.avg_duration * rs.count_executions) DESC"
  );
}

/** Plan cache statistics since they were cached (Query Store off). Columns: plan handle (hex), text, executions, total ms, min, max, avg logical reads, plans, rows. */
export const MSSQL_TOP_CACHE =
  "SELECT TOP (500) CONVERT(varchar(130), qs.plan_handle, 1), " +
  "SUBSTRING(st.text, qs.statement_start_offset / 2 + 1, (CASE WHEN qs.statement_end_offset = -1 THEN DATALENGTH(st.text) ELSE qs.statement_end_offset END - qs.statement_start_offset) / 2 + 1), " +
  "qs.execution_count, qs.total_elapsed_time / 1000.0, qs.min_elapsed_time / 1000.0, qs.max_elapsed_time / 1000.0, qs.total_logical_reads / NULLIF(qs.execution_count, 0), 1, qs.total_rows " +
  "FROM sys.dm_exec_query_stats qs CROSS APPLY sys.dm_exec_sql_text(qs.sql_handle) st ORDER BY qs.total_elapsed_time DESC";

/** One normalized statement of the Top queries list. */
export interface TopRow {
  id: string;
  text: string;
  calls: number;
  totalMs: number;
  meanMs: number;
  minMs: number | null;
  maxMs: number | null;
  sdMs: number | null;
  rows: number;
  /** Buffer / cache hit % (PostgreSQL). */
  hit: number | null;
  user: string | null;
  schema: string | null;
  /** MySQL rows examined, statements without index. */
  examined: number | null;
  noIndex: number | null;
  /** SQL Server: plans of the query; logical reads per execution. */
  plans: number | null;
  reads: number | null;
  /** MySQL QUERY_SAMPLE_TEXT. */
  sample: string | null;
}

export interface TopResult {
  rows: TopRow[];
  /** Statements counted by the server (not only the 500 read). */
  count: number;
  /** PostgreSQL pg_stat_statements_info.stats_reset (Unix s). */
  reset: number | null;
}

const blank = (): Omit<TopRow, "id" | "text" | "calls" | "totalMs" | "meanMs" | "rows"> => ({ minMs: null, maxMs: null, sdMs: null, hit: null, user: null, schema: null, examined: null, noIndex: null, plans: null, reads: null, sample: null });

export function parseTop(driver: InsightsDriver, rows: Row[]): TopResult {
  const out: TopRow[] = [];
  let count = rows.length;
  let reset: number | null = null;
  for (const r of rows) {
    if (driver === "postgres") {
      const calls = n(r[2]) ?? 0;
      const hit = n(r[9]) ?? 0;
      const read = n(r[10]) ?? 0;
      count = n(r[12]) ?? count;
      reset = n(r[14]);
      out.push({ ...blank(), id: str(r[0]) ?? `q${out.length}`, text: str(r[1]) ?? "<insufficient privilege>", calls, totalMs: n(r[3]) ?? 0, minMs: n(r[4]), maxMs: n(r[5]), meanMs: n(r[6]) ?? 0, sdMs: n(r[7]), rows: n(r[8]) ?? 0, hit: hit + read > 0 ? (100 * hit) / (hit + read) : null, user: str(r[11]) });
    } else if (driver === "mysql") {
      const calls = n(r[3]) ?? 0;
      const total = n(r[4]) ?? 0;
      count = n(r[12]) ?? count;
      out.push({ ...blank(), id: str(r[0]) ?? `d${out.length}`, text: str(r[1]) ?? "", schema: str(r[2]), calls, totalMs: total, meanMs: calls > 0 ? total / calls : 0, minMs: n(r[5]), maxMs: n(r[6]), examined: n(r[7]), rows: n(r[8]) ?? 0, noIndex: (n(r[9]) ?? 0) + (n(r[10]) ?? 0), sample: str(r[11]) });
    } else {
      const calls = n(r[2]) ?? 0;
      const total = n(r[3]) ?? 0;
      out.push({ ...blank(), id: str(r[0]) ?? `p${out.length}`, text: str(r[1]) ?? "", calls, totalMs: total, meanMs: calls > 0 ? total / calls : 0, minMs: n(r[4]), maxMs: n(r[5]), reads: n(r[6]), plans: n(r[7]), rows: n(r[8]) ?? 0 });
    }
  }
  return { rows: out, count, reset };
}

/** One reading of cumulative counters, taken by DataTrip while the Performance tab is open. */
export interface Reading {
  at: number;
  rows: Map<string, { calls: number; totalMs: number; rows: number }>;
}

export function readingOf(at: number, top: TopRow[]): Reading {
  return { at, rows: new Map(top.map((t) => [t.id, { calls: t.calls, totalMs: t.totalMs, rows: t.rows }])) };
}

/** The reading to compare with for "Last hour": the oldest one taken within `windowMs` before `now` (not `now` itself). */
export function baseReading(readings: Reading[], now: number, windowMs: number): Reading | null {
  const inWin = readings.filter((r) => r.at < now && now - r.at <= windowMs);
  return inWin.length ? inWin.reduce((a, b) => (b.at < a.at ? b : a)) : null;
}

/**
 * "Last hour": the difference between the current counters and an earlier reading. A statement missing from the
 * earlier reading counts in full; counters that went down (stats reset) count from zero. Statements without calls in
 * the window are dropped.
 */
export function deltaTop(cur: TopRow[], old: Reading): TopRow[] {
  const out: TopRow[] = [];
  for (const t of cur) {
    const o = old.rows.get(t.id);
    const reset = !!o && t.calls < o.calls;
    const calls = o && !reset ? t.calls - o.calls : t.calls;
    if (calls <= 0) continue;
    const totalMs = o && !reset ? Math.max(0, t.totalMs - o.totalMs) : t.totalMs;
    const rows = o && !reset ? Math.max(0, t.rows - o.rows) : t.rows;
    out.push({ ...t, calls, totalMs, rows, meanMs: totalMs / calls });
  }
  return out;
}

export type TopSort = "total" | "mean" | "calls" | "rows";

export function sortTop(rows: TopRow[], by: TopSort): TopRow[] {
  const k = (r: TopRow): number => (by === "total" ? r.totalMs : by === "mean" ? r.meanMs : by === "calls" ? r.calls : r.rows);
  return [...rows].sort((a, b) => k(b) - k(a));
}

/** Query text hidden from this role (pg_stat_statements without pg_read_all_stats). */
export function isHiddenText(t: TopRow): boolean {
  return t.text === "<insufficient privilege>";
}

/**
 * Explain for a Top query (never ANALYZE; nothing is executed). PostgreSQL: `$1…$n` placeholders need
 * `EXPLAIN (GENERIC_PLAN)` (16+); MySQL: the digest's sample statement; text that isn't exactly one statement, DDL
 * or hidden text → `{ reason }`.
 */
export function topExplain(driver: InsightsDriver, t: TopRow, version: number, serverVersion: string): ExplainRequest | { reason: string } {
  const text = (driver === "mysql" ? t.sample : t.text) ?? "";
  if (driver === "mssql") return { reason: "SQL Server shows the cached plan instead (Show plan)" };
  if (!text.trim() || isHiddenText(t)) return { reason: driver === "mysql" ? "No sample statement for this digest (MySQL 8.0.3+ records one)" : "The query text is hidden from your role" };
  const body = text.trim().replace(/;\s*$/, "");
  if (statementCount(body, driver) !== 1) return { reason: "Explain shows one statement at a time" };
  const c = classifyStatement(body, driver);
  if (c.ddl || !/^(SELECT|INSERT|UPDATE|DELETE|MERGE|WITH)/.test(c.kind)) return { reason: `EXPLAIN can't show a plan for ${c.kind || "this statement"}` };
  if (driver === "postgres" && /\$\d+/.test(maskCode(body, driver))) {
    if (version < 160000) return { reason: "Plans with $1…$n placeholders need PostgreSQL 16 (EXPLAIN GENERIC_PLAN) — open it in a console and run with values" };
    return { pre: [], sql: `EXPLAIN (FORMAT JSON, GENERIC_PLAN) ${body}`, post: [], format: "pg-json", analyze: false };
  }
  return explainRequest(driver, body, { analyze: false, buffers: false, serverVersion }) as ExplainRequest;
}

/** SQL Server: the newest Query Store plan of a query (id from mssqlTopQsSql) as showplan XML; null for a bad id. */
export function mssqlQsPlanSql(queryId: string): string | null {
  if (!/^\d{1,19}$/.test(queryId)) return null;
  return `SELECT TOP (1) p.query_plan FROM sys.query_store_plan p WHERE p.query_id = ${queryId} ORDER BY p.last_execution_time DESC`;
}

/** SQL Server: a cached plan by handle (hex from MSSQL_TOP_CACHE); null unless the handle is plain hex. */
export function mssqlCachedPlanSql(handle: string): string | null {
  if (!/^0x[0-9A-Fa-f]{2,128}$/.test(handle)) return null;
  return `SELECT qp.query_plan FROM sys.dm_exec_query_plan(${handle}) qp`;
}

// ---------------------------------------------------------------- Indexes

/** Never-scanned indexes since the stats reset (not primary / unique / constraint). Columns: schema, table, index, bytes, scans, table writes, definition. */
export const PG_UNUSED_INDEXES =
  "SELECT s.schemaname, s.relname, s.indexrelname, pg_catalog.pg_relation_size(s.indexrelid), s.idx_scan, " +
  "COALESCE(t.n_tup_ins + t.n_tup_upd + t.n_tup_del, 0), pg_catalog.pg_get_indexdef(s.indexrelid) " +
  "FROM pg_catalog.pg_stat_user_indexes s JOIN pg_catalog.pg_index i ON i.indexrelid = s.indexrelid " +
  "LEFT JOIN pg_catalog.pg_stat_user_tables t ON t.relid = s.relid " +
  "WHERE s.idx_scan = 0 AND NOT i.indisprimary AND NOT i.indisunique AND i.indisvalid " +
  "AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conindid = s.indexrelid) " +
  "ORDER BY pg_catalog.pg_relation_size(s.indexrelid) DESC LIMIT 200";

/**
 * Indexes whose columns (and operator classes) equal, or are a prefix of, another index of the same table and access
 * method (no expressions / predicates; never primary / unique / constraint ones). Columns: schema, table, index,
 * covering index, bytes, "identical" | "prefix", definition, covering definition.
 */
export const PG_DUPLICATE_INDEXES =
  "SELECT n.nspname, t.relname, ia.relname, ib.relname, pg_catalog.pg_relation_size(a.indexrelid), " +
  "CASE WHEN a.indkey::text = b.indkey::text THEN 'identical' ELSE 'prefix' END, " +
  "pg_catalog.pg_get_indexdef(a.indexrelid), pg_catalog.pg_get_indexdef(b.indexrelid) " +
  "FROM pg_catalog.pg_index a " +
  "JOIN pg_catalog.pg_index b ON b.indrelid = a.indrelid AND b.indexrelid <> a.indexrelid " +
  "JOIN pg_catalog.pg_class ia ON ia.oid = a.indexrelid JOIN pg_catalog.pg_class ib ON ib.oid = b.indexrelid " +
  "JOIN pg_catalog.pg_class t ON t.oid = a.indrelid JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace " +
  `WHERE ${PG_NOT_SYSTEM} AND ia.relam = ib.relam ` +
  "AND a.indexprs IS NULL AND b.indexprs IS NULL AND a.indpred IS NULL AND b.indpred IS NULL " +
  "AND NOT a.indisprimary AND NOT a.indisunique AND a.indisvalid AND b.indisvalid " +
  "AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conindid = a.indexrelid) " +
  "AND (b.indkey::text = a.indkey::text OR b.indkey::text LIKE a.indkey::text || ' %') " +
  "AND (b.indclass::text = a.indclass::text OR b.indclass::text LIKE a.indclass::text || ' %') " +
  "AND (a.indkey::text <> b.indkey::text OR b.indisunique OR b.indisprimary OR a.indexrelid > b.indexrelid) " +
  "ORDER BY pg_catalog.pg_relation_size(a.indexrelid) DESC LIMIT 200";

/** Indexes without reads since the server started (performance_schema; not PRIMARY / unique). Columns: schema, table, index, reads, writes. */
export const MYSQL_UNUSED_INDEXES =
  "SELECT t.OBJECT_SCHEMA, t.OBJECT_NAME, t.INDEX_NAME, t.COUNT_READ, t.COUNT_WRITE " +
  "FROM performance_schema.table_io_waits_summary_by_index_usage t " +
  "WHERE t.INDEX_NAME IS NOT NULL AND t.INDEX_NAME <> 'PRIMARY' AND t.COUNT_READ = 0 " +
  `AND t.OBJECT_SCHEMA NOT IN ${MY_NOT_SYSTEM} ` +
  "AND NOT EXISTS (SELECT 1 FROM information_schema.STATISTICS s WHERE s.TABLE_SCHEMA = t.OBJECT_SCHEMA AND s.TABLE_NAME = t.OBJECT_NAME AND s.INDEX_NAME = t.INDEX_NAME AND s.NON_UNIQUE = 0) " +
  "ORDER BY t.COUNT_WRITE DESC LIMIT 200";

const MY_INDEX_COLS =
  "SELECT TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, MAX(NON_UNIQUE) AS nu, MAX(INDEX_TYPE) AS it, COUNT(SUB_PART) AS parts, " +
  "SUM(COLUMN_NAME IS NULL) AS expr, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',') AS cols " +
  `FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = COALESCE(DATABASE(), TABLE_SCHEMA) AND TABLE_SCHEMA NOT IN ${MY_NOT_SYSTEM} ` +
  "GROUP BY TABLE_SCHEMA, TABLE_NAME, INDEX_NAME";

/** Duplicate / covered (left-prefix) indexes from information_schema (no prefix parts / expressions). Columns: schema, table, index, covering index, columns, covering columns. */
export const MYSQL_DUPLICATE_INDEXES =
  `SELECT a.TABLE_SCHEMA AS sch, a.TABLE_NAME AS tbl, a.INDEX_NAME AS idx, b.INDEX_NAME AS covering, a.cols AS cols, b.cols AS covering_cols FROM (${MY_INDEX_COLS}) a ` +
  `JOIN (${MY_INDEX_COLS}) b ON b.TABLE_SCHEMA = a.TABLE_SCHEMA AND b.TABLE_NAME = a.TABLE_NAME AND b.INDEX_NAME <> a.INDEX_NAME AND b.it = a.it ` +
  "WHERE a.nu = 1 AND a.parts = 0 AND b.parts = 0 AND a.expr = 0 AND b.expr = 0 " +
  "AND (b.cols = a.cols OR LEFT(b.cols, CHAR_LENGTH(a.cols) + 1) = CONCAT(a.cols, ',')) " +
  "AND (a.cols <> b.cols OR b.nu = 0 OR a.INDEX_NAME > b.INDEX_NAME) " +
  "ORDER BY a.TABLE_NAME, a.INDEX_NAME LIMIT 200";

const MS_SIZE = (obj: string, idx: string | null): string =>
  "(SELECT SUM(CAST(au.total_pages AS bigint)) * 8192 FROM sys.partitions p JOIN sys.allocation_units au " +
  `ON au.container_id = CASE WHEN au.type IN (1, 3) THEN p.hobt_id ELSE p.partition_id END WHERE p.object_id = ${obj}${idx ? ` AND p.index_id = ${idx}` : ""})`;

/** Nonclustered, non-unique indexes without seeks / scans / lookups since the server started. Columns: schema, table, index, bytes, reads, writes. */
export const MSSQL_UNUSED_INDEXES =
  `SELECT TOP (200) sc.name AS sch, t.name AS tbl, i.name AS idx, ${MS_SIZE("i.object_id", "i.index_id")} AS bytes, ` +
  "ISNULL(u.user_seeks + u.user_scans + u.user_lookups, 0) AS reads, ISNULL(u.user_updates, 0) AS writes " +
  "FROM sys.indexes i JOIN sys.tables t ON t.object_id = i.object_id JOIN sys.schemas sc ON sc.schema_id = t.schema_id " +
  "LEFT JOIN sys.dm_db_index_usage_stats u ON u.database_id = DB_ID() AND u.object_id = i.object_id AND u.index_id = i.index_id " +
  "WHERE i.type = 2 AND i.is_primary_key = 0 AND i.is_unique_constraint = 0 AND i.is_unique = 0 AND t.is_ms_shipped = 0 " +
  "AND ISNULL(u.user_seeks + u.user_scans + u.user_lookups, 0) = 0 ORDER BY 4 DESC";

// ---------------------------------------------------------------- Tables & vacuum

/** Columns: schema, table, live, dead, bytes, last vacuum, last autovacuum, last analyze, last autoanalyze (Unix s), now. */
export const PG_TABLES =
  `SELECT s.schemaname, s.relname, s.n_live_tup, s.n_dead_tup, pg_catalog.pg_total_relation_size(s.relid), ${epoch("s.last_vacuum")}, ` +
  `${epoch("s.last_autovacuum")}, ${epoch("s.last_analyze")}, ${epoch("s.last_autoanalyze")}, ${epoch("now()")} ` +
  "FROM pg_catalog.pg_stat_user_tables s ORDER BY s.n_dead_tup DESC, s.n_live_tup DESC LIMIT 200";

/** Columns: schema, table, rows (estimate), data bytes, index bytes, free bytes, engine. */
export const MYSQL_TABLES =
  "SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_ROWS, DATA_LENGTH, INDEX_LENGTH, DATA_FREE, ENGINE FROM information_schema.TABLES " +
  `WHERE TABLE_TYPE = 'BASE TABLE' AND TABLE_SCHEMA = COALESCE(DATABASE(), TABLE_SCHEMA) AND TABLE_SCHEMA NOT IN ${MY_NOT_SYSTEM} ` +
  "ORDER BY DATA_FREE DESC, DATA_LENGTH DESC LIMIT 200";

/** Columns: schema, table, rows, reserved bytes. */
export const MSSQL_TABLES =
  "SELECT TOP (200) sc.name AS sch, t.name AS tbl, (SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = t.object_id AND p.index_id IN (0, 1)) AS row_count, " +
  `${MS_SIZE("t.object_id", null)} AS bytes FROM sys.tables t JOIN sys.schemas sc ON sc.schema_id = t.schema_id WHERE t.is_ms_shipped = 0 ORDER BY 4 DESC`;

/** On request (LIMITED scan): indexes of 1000+ pages by fragmentation. Columns: schema, table, index, fragmentation %, pages. */
export const MSSQL_FRAGMENTATION =
  "SELECT TOP (200) sc.name, t.name, i.name, s.avg_fragmentation_in_percent, s.page_count " +
  "FROM sys.dm_db_index_physical_stats(DB_ID(), NULL, NULL, NULL, 'LIMITED') s " +
  "JOIN sys.indexes i ON i.object_id = s.object_id AND i.index_id = s.index_id " +
  "JOIN sys.tables t ON t.object_id = s.object_id JOIN sys.schemas sc ON sc.schema_id = t.schema_id " +
  "WHERE s.index_id > 0 AND s.page_count >= 1000 ORDER BY s.avg_fragmentation_in_percent DESC";

// ---------------------------------------------------------------- Transactions

/** Transactions open longer than 5 minutes. Columns: pid, user, application, state, seconds open, sessions it blocks, holds back vacuum (1 / 0), query. */
export const PG_LONG_TX =
  `SELECT a.pid, a.usename, a.application_name, a.state, ${epoch("now() - a.xact_start")}, ` +
  "(SELECT count(*) FROM pg_catalog.pg_stat_activity b WHERE a.pid = ANY (pg_catalog.pg_blocking_pids(b.pid))), " +
  "CASE WHEN a.backend_xmin IS NULL THEN 0 ELSE 1 END, left(a.query, 500) " +
  "FROM pg_catalog.pg_stat_activity a WHERE a.xact_start < now() - interval '5 minutes' " +
  "AND a.pid <> pg_catalog.pg_backend_pid() AND a.backend_type = 'client backend' ORDER BY a.xact_start LIMIT 100";

/** Columns: thread id, user, host, command, InnoDB state, seconds open, 0, statement. */
export const MYSQL_LONG_TX =
  "SELECT t.trx_mysql_thread_id, p.USER, p.HOST, p.COMMAND, t.trx_state, TIMESTAMPDIFF(SECOND, t.trx_started, NOW()), 0, COALESCE(t.trx_query, p.INFO) " +
  "FROM information_schema.INNODB_TRX t LEFT JOIN information_schema.PROCESSLIST p ON p.ID = t.trx_mysql_thread_id " +
  "WHERE t.trx_started < NOW() - INTERVAL 5 MINUTE ORDER BY t.trx_started LIMIT 100";

/** Columns: session id, program, login, state, seconds open, sessions it blocks, 0, statement. */
export const MSSQL_LONG_TX =
  "SELECT TOP (100) s.session_id, s.login_name, s.program_name, CASE WHEN r.session_id IS NULL THEN 'idle in transaction' ELSE 'active' END, " +
  "DATEDIFF(SECOND, atx.transaction_begin_time, GETDATE()), (SELECT COUNT(*) FROM sys.dm_exec_requests b WHERE b.blocking_session_id = s.session_id), 0, LEFT(txt.text, 500) " +
  "FROM sys.dm_tran_session_transactions st " +
  "JOIN sys.dm_tran_active_transactions atx ON atx.transaction_id = st.transaction_id " +
  "JOIN sys.dm_exec_sessions s ON s.session_id = st.session_id " +
  "LEFT JOIN sys.dm_exec_requests r ON r.session_id = s.session_id " +
  "LEFT JOIN sys.dm_exec_connections c ON c.session_id = s.session_id " +
  "OUTER APPLY sys.dm_exec_sql_text(COALESCE(r.sql_handle, c.most_recent_sql_handle)) txt " +
  "WHERE atx.transaction_begin_time < DATEADD(MINUTE, -5, GETDATE()) AND s.session_id <> @@SPID ORDER BY atx.transaction_begin_time";

export interface LongTx {
  pid: string;
  app: string;
  state: string;
  seconds: number;
  blocks: number;
  holdsVacuum: boolean;
  query: string;
}

export function parseLongTx(driver: InsightsDriver, rows: Row[]): LongTx[] {
  return rows.map((r) => {
    const state = String(r[3] ?? "");
    const mysqlIdle = driver === "mysql" && /^sleep$/i.test(state);
    return {
      pid: String(r[0] ?? ""),
      app: driver === "mysql" ? `${str(r[1]) ?? "?"}@${(str(r[2]) ?? "").replace(/:\d+$/, "")}` : str(r[2]) || str(r[1]) || "",
      state: driver === "mysql" ? (String(r[4]) === "LOCK WAIT" ? "waiting for a lock" : mysqlIdle ? "idle in transaction" : "active") : state,
      seconds: n(r[4 + (driver === "mysql" ? 1 : 0)]) ?? 0,
      blocks: n(r[5 + (driver === "mysql" ? 1 : 0)]) ?? 0,
      holdsVacuum: driver === "postgres" && truthy(r[6]),
      query: String(r[7] ?? "").replace(/\s+/g, " ").trim(),
    };
  });
}

// ---------------------------------------------------------------- Cache & I/O

/** Columns: blocks hit, read, temp bytes, deadlocks, stats reset, index hit, index read, work_mem, block size. */
export const PG_CACHE =
  `SELECT d.blks_hit, d.blks_read, d.temp_bytes, d.deadlocks, ${epoch("d.stats_reset")}, ` +
  "(SELECT sum(x.idx_blks_hit) FROM pg_catalog.pg_statio_user_indexes x), (SELECT sum(x.idx_blks_read) FROM pg_catalog.pg_statio_user_indexes x), " +
  "current_setting('work_mem'), current_setting('block_size')::bigint FROM pg_catalog.pg_stat_database d WHERE d.datname = current_database()";

/** Columns: schema, table, heap blocks hit, heap blocks read. */
export const PG_CACHE_TABLES =
  "SELECT s.schemaname, s.relname, s.heap_blks_hit, s.heap_blks_read FROM pg_catalog.pg_statio_user_tables s ORDER BY s.heap_blks_read DESC NULLS LAST LIMIT 50";

export const MYSQL_POOL_SIZE = "SELECT @@innodb_buffer_pool_size";

/** Columns: object, counter, instance, value. */
export const MSSQL_CACHE =
  "SELECT RTRIM(object_name), RTRIM(counter_name), RTRIM(instance_name), cntr_value FROM sys.dm_os_performance_counters " +
  "WHERE counter_name IN ('Buffer cache hit ratio', 'Buffer cache hit ratio base', 'Page life expectancy', 'Memory Grants Pending', 'Number of Deadlocks/sec')";

/** Hit ratio in %, null without reads at all. */
export function ratio(hit: number | null, read: number | null): number | null {
  const h = hit ?? 0;
  const r = read ?? 0;
  return h + r > 0 ? (100 * h) / (h + r) : null;
}

export interface MssqlCounters {
  hitPct: number | null;
  pleSeconds: number | null;
  grantsPending: number | null;
  deadlocks: number | null;
}

export function parseMssqlCounters(rows: Row[]): MssqlCounters {
  const get = (obj: RegExp, counter: string, inst?: string): number | null => {
    const r = rows.find((x) => obj.test(String(x[0])) && String(x[1]) === counter && (inst === undefined || String(x[2]) === inst));
    return r ? n(r[3]) : null;
  };
  const hit = get(/Buffer Manager$/, "Buffer cache hit ratio");
  const base = get(/Buffer Manager$/, "Buffer cache hit ratio base");
  return {
    hitPct: hit !== null && base ? (100 * hit) / base : null,
    pleSeconds: get(/Buffer Manager$/, "Page life expectancy"),
    grantsPending: get(/Memory Manager$/, "Memory Grants Pending"),
    deadlocks: get(/Locks$/, "Number of Deadlocks/sec", "_Total"),
  };
}

// ---------------------------------------------------------------- Still running: live wait and the running plan

/** What session `id` (the console's backend) is doing / waiting on, read from another session; null for a bad id. */
export function liveWaitSql(driver: InsightsDriver, id: number): string | null {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (driver === "postgres") {
    return (
      "SELECT a.state, a.wait_event_type, a.wait_event, array_to_string(pg_catalog.pg_blocking_pids(a.pid), ','), " +
      "(SELECT b.application_name || ' · ' || b.state || CASE WHEN b.state_change IS NULL THEN '' ELSE ' for ' || " +
      `${epoch("now() - b.state_change")}::text || ' s' END FROM pg_catalog.pg_stat_activity b WHERE b.pid = (pg_catalog.pg_blocking_pids(a.pid))[1]) ` +
      `FROM pg_catalog.pg_stat_activity a WHERE a.pid = ${id}`
    );
  }
  if (driver === "mysql") return `SELECT p.COMMAND, p.STATE, p.TIME, NULL, NULL FROM information_schema.PROCESSLIST p WHERE p.ID = ${id}`;
  return (
    "SELECT r.status, r.wait_type, r.last_wait_type, CAST(NULLIF(r.blocking_session_id, 0) AS varchar(12)), " +
    `(SELECT s.program_name FROM sys.dm_exec_sessions s WHERE s.session_id = r.blocking_session_id) FROM sys.dm_exec_requests r WHERE r.session_id = ${id}`
  );
}

/** MySQL: who blocks thread `id` (sys schema; fall back to nothing when it is missing). */
export function mysqlBlockerSql(id: number): string | null {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return `SELECT w.blocking_pid, w.blocking_query FROM sys.innodb_lock_waits w WHERE w.waiting_pid = ${id} LIMIT 1`;
}

export interface LiveWait {
  /** IO / Lock / State / Wait / CPU… */
  tag: string;
  /** "Waiting on IO: DataFileRead", "Sending data", "PAGEIOLATCH_SH". */
  text: string;
  /** Explanation line (blocking session). */
  sub: string;
  lock: boolean;
  /** Blocking session id, when blocked. */
  blocker: string | null;
}

const PG_WAIT_HELP: Record<string, string> = {
  IO: "Reading or writing data files",
  Lock: "Waiting for a lock held by another session",
  LWLock: "Waiting for an internal lock",
  BufferPin: "Waiting for a buffer another session uses",
  Client: "Waiting for the client to read results",
  IPC: "Waiting for another server process (parallel workers)",
  Timeout: "Sleeping (pg_sleep / vacuum delay)",
};

/** The live-wait row (`liveWaitSql`, plus the MySQL blocker row) → what the card shows; null when the session isn't running anymore. */
export function parseLiveWait(driver: InsightsDriver, r: Row | undefined, blocker: Row | undefined = undefined): LiveWait | null {
  if (!r) return null;
  if (driver === "postgres") {
    const type = str(r[1]);
    const ev = str(r[2]);
    const blockers = String(r[3] ?? "").split(",").filter(Boolean);
    if (blockers.length) return { tag: "Lock", text: `Waiting for a lock${ev ? ": " + ev : ""}`, sub: `Blocked by pid ${blockers[0]}${r[4] ? " — " + String(r[4]) : ""}`, lock: true, blocker: blockers[0] };
    if (!type) return { tag: "CPU", text: "Running on the CPU", sub: "No wait event · from pg_stat_activity, every 2 s", lock: false, blocker: null };
    return { tag: type, text: `Waiting on ${type}: ${ev ?? "?"}`, sub: `${PG_WAIT_HELP[type] ?? "Server wait event"} · from pg_stat_activity, every 2 s`, lock: type === "Lock", blocker: null };
  }
  if (driver === "mysql") {
    const state = str(r[1]) || str(r[0]) || "running";
    if (blocker && blocker[0] !== null && blocker[0] !== undefined) {
      return { tag: "Lock", text: "Waiting for a row lock", sub: `Blocked by thread ${String(blocker[0])}${blocker[1] ? " — " + String(blocker[1]).slice(0, 80) : ""} (sys.innodb_lock_waits)`, lock: true, blocker: String(blocker[0]) };
    }
    const lock = /lock/i.test(state);
    return { tag: lock ? "Lock" : "State", text: state, sub: "PROCESSLIST STATE, every 2 s", lock, blocker: null };
  }
  const wait = str(r[1]);
  const blk = str(r[3]);
  if (blk) return { tag: "Lock", text: wait ?? "LCK", sub: `Blocked by session ${blk}${r[4] ? " — " + String(r[4]) : ""}`, lock: true, blocker: blk };
  return { tag: wait ? "Wait" : "Running", text: wait ?? `${str(r[0]) ?? "running"}${r[2] ? " · last wait " + String(r[2]) : ""}`, sub: "sys.dm_exec_requests, every 2 s", lock: false, blocker: null };
}

/**
 * Explain of a running statement from a second session. MySQL 5.7+ (not MariaDB): the plan the server executes
 * (`EXPLAIN FORMAT=JSON FOR CONNECTION id`); SQL Server: the running request's cached plan; otherwise (PostgreSQL,
 * MariaDB, SQLite) a plain EXPLAIN of the statement — never ANALYZE, the running statement isn't touched.
 */
export function runningPlan(driver: Driver, id: number | null, sql: string, serverVersion: string): ExplainRequest | null {
  const okId = id !== null && Number.isSafeInteger(id) && id > 0;
  if (driver === "mysql" && okId && !/maria/i.test(serverVersion)) return { pre: [], sql: `EXPLAIN FORMAT=JSON FOR CONNECTION ${id}`, post: [], format: "mysql-json", analyze: false };
  if (driver === "mssql") {
    if (!okId) return null;
    return { pre: [], sql: `SELECT qp.query_plan FROM sys.dm_exec_requests r CROSS APPLY sys.dm_exec_query_plan(r.plan_handle) qp WHERE r.session_id = ${id}`, post: [], format: "mssql-xml", analyze: false };
  }
  return explainRequest(driver, sql, { analyze: false, buffers: false, serverVersion });
}

// ---------------------------------------------------------------- actions: SQL opened in a console, never run here

const q = quoteIdent;

export function dropIndexSql(driver: InsightsDriver, schema: string, table: string, index: string): string {
  if (driver === "postgres") return `-- Usage is counted since the last stats reset and per server: check replicas and rare jobs first.\nDROP INDEX CONCURRENTLY IF EXISTS ${q(driver, schema)}.${q(driver, index)};`;
  if (driver === "mysql") return `-- Usage is counted since the server started: check replicas and rare jobs first.\nALTER TABLE ${q(driver, schema)}.${q(driver, table)} DROP INDEX ${q(driver, index)};`;
  return `-- Usage is counted since the server started: check rare jobs first.\nDROP INDEX ${q(driver, index)} ON ${q(driver, schema)}.${q(driver, table)};`;
}

export function vacuumSql(schema: string, table: string): string {
  return `VACUUM (ANALYZE, VERBOSE) ${q("postgres", schema)}.${q("postgres", table)};`;
}

export function optimizeSql(schema: string, table: string): string {
  return `-- Rebuilds the table (InnoDB: online, but it takes I/O and space while it runs).\nOPTIMIZE TABLE ${q("mysql", schema)}.${q("mysql", table)};`;
}

export function reorganizeSql(schema: string, table: string): string {
  return `ALTER INDEX ALL ON ${q("mssql", schema)}.${q("mssql", table)} REORGANIZE;`;
}

/** shared_preload_libraries with pg_stat_statements added (null when it already has it). */
export function preloadWith(preload: string | null): string | null {
  const libs = (preload ?? "").split(",").map((s) => s.trim().replace(/^"|"$/g, "")).filter(Boolean);
  if (libs.includes("pg_stat_statements")) return null;
  return [...libs, "pg_stat_statements"].join(", ");
}

/** The setup steps of pg_stat_statements (step 1 only when the library isn't loaded yet). */
export function pgSetupSteps(preload: string | null): { text: string; sql: string }[] {
  const list = preloadWith(preload);
  const steps: { text: string; sql: string }[] = [];
  if (list !== null) {
    steps.push({
      text: "Load the library (needs a restart). Managed PostgreSQL (RDS, Cloud SQL, Azure): set it in the parameter group instead.",
      sql: `ALTER SYSTEM SET shared_preload_libraries = ${stringLiteral(list, "postgres")};`,
    });
  }
  steps.push({ text: `${list !== null ? "After the restart, create" : "Create"} the extension in this database (needs CREATE privilege).`, sql: "CREATE EXTENSION IF NOT EXISTS pg_stat_statements;" });
  return steps;
}

export function pgSetupSql(preload: string | null): string {
  return pgSetupSteps(preload)
    .map((s, i) => `-- ${i + 1}. ${s.text}\n${s.sql}`)
    .join("\n\n");
}

export function mssqlQueryStoreOnSql(database: string): string {
  return `ALTER DATABASE ${q("mssql", database)} SET QUERY_STORE = ON (OPERATION_MODE = READ_WRITE);`;
}

/** The GRANT an admin runs so this account can read the statistics. */
export function grantSql(driver: InsightsDriver, p: Pick<Probe, "user" | "dbUser" | "version">): string {
  if (driver === "postgres") return `GRANT pg_read_all_stats TO ${q("postgres", p.user)};`;
  if (driver === "mysql") {
    const at = p.user.lastIndexOf("@");
    const u = at < 0 ? p.user : p.user.slice(0, at);
    const host = at < 0 ? "%" : p.user.slice(at + 1);
    return `GRANT SELECT ON performance_schema.* TO ${stringLiteral(u, "mysql")}@${stringLiteral(host, "mysql")};`;
  }
  const server = p.version >= 16 ? "VIEW SERVER PERFORMANCE STATE" : "VIEW SERVER STATE";
  return `GRANT ${server} TO ${q("mssql", p.user)};\nGRANT VIEW DATABASE STATE TO ${q("mssql", p.dbUser ?? p.user)};`;
}

/** Every statement DataTrip runs by itself for a driver (fixtures / guard tests). */
export function readQueries(driver: InsightsDriver): string[] {
  if (driver === "postgres") return [PG_PROBE, PG_UNUSED_INDEXES, PG_DUPLICATE_INDEXES, PG_TABLES, PG_LONG_TX, PG_CACHE, PG_CACHE_TABLES, liveWaitSql(driver, 1) as string];
  if (driver === "mysql") return [MYSQL_PROBE, MYSQL_STATUS, MYSQL_UNUSED_INDEXES, MYSQL_DUPLICATE_INDEXES, MYSQL_TABLES, MYSQL_LONG_TX, MYSQL_POOL_SIZE, liveWaitSql(driver, 1) as string];
  return [MSSQL_PROBE, MSSQL_TOP_CACHE, mssqlTopQsSql(1), MSSQL_UNUSED_INDEXES, MSSQL_TABLES, MSSQL_FRAGMENTATION, MSSQL_LONG_TX, MSSQL_CACHE, liveWaitSql(driver, 1) as string];
}
