// Node tests of the v0.24 performance insights pure logic (board AC; CONTRACT.md "v0.24 — performance insights"):
// table statistics cache / keys (src/ui/tableStatsCore.ts), settings (perfSettings.ts), the pre-run guard
// (perfGuard.ts), the insights SQL (perfSql.ts) and the history comparisons (perfHistory.ts).
// Run: node scripts/test-perf.mjs   (Node ≥ 22.18)
import assert from "node:assert/strict";
import { register } from "node:module";
import { lexRef, significant } from "./lib/sqllex.mjs";

register(
  "data:text/javascript," +
    encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (e) {
    if (e && e.code === "ERR_MODULE_NOT_FOUND" && /^\\.{1,2}\\//.test(specifier) && !/\\.[a-z]+$/.test(specifier)) {
      return next(specifier + ".ts", context);
    }
    throw e;
  }
}`),
);

const C = await import("../src/ui/tableStatsCore.ts");
const S = await import("../src/ui/perfSettings.ts");
const G = await import("../src/ui/perfGuard.ts");
const Q = await import("../src/ui/perfSql.ts");
const H = await import("../src/ui/perfHistory.ts");

let failed = 0;
let passed = 0;
const pending = [];
function test(name, fn) {
  const done = (e) => {
    if (e) {
      failed++;
      console.error(`✕ ${name}\n  ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n  ")}`);
    } else passed++;
  };
  try {
    const r = fn();
    if (r && typeof r.then === "function") pending.push(r.then(() => done(null), done));
    else done(null);
  } catch (e) {
    done(e);
  }
}

const stat = (schema, name, rows, extra = {}) => ({ schema, name, rows, totalBytes: null, lastAnalyze: null, lastAutoanalyze: null, ...extra });
const DIALECT = { postgres: "postgres", mysql: "mysql", mssql: "mssql", sqlite: "sqlite" };
/** One statement for the independent tokenizer (no `;` outside literals / comments, ignoring a trailing one). */
function oneStatement(sql, driver) {
  const toks = significant(lexRef(sql, DIALECT[driver]));
  const semis = toks.filter((t) => t.t === "punct" && t.text === ";");
  return semis.length === 0 || (semis.length === 1 && toks[toks.length - 1] === semis[0]);
}

// ---------------------------------------------------------------- table statistics

test("stat keys fold per dialect; identKey folds unquoted PostgreSQL names", () => {
  assert.equal(C.statKey("postgres", "Public", "Orders"), "Public.Orders");
  assert.equal(C.statKey("mysql", "Shop", "Orders"), "shop.orders");
  assert.equal(C.statKey("mssql", "dbo", "T"), "dbo.t");
  assert.equal(C.statKey("sqlite", "main", "T"), "main.t");
  assert.equal(C.identKey("postgres", "Orders", false), "orders");
  assert.equal(C.identKey("postgres", "Orders", true), "Orders");
  assert.equal(C.identKey("mysql", "Orders", false), "Orders");
});

test("buildStatsMap keeps the larger / unknown entry on a key collision", () => {
  const m = C.buildStatsMap("mysql", [stat("s", "T", 5), stat("s", "t", 50), stat("s", "x", 1), stat("s", "X", null), stat("s", "y", null), stat("s", "Y", 9), stat("s", "z", 9), stat("s", "Z", 3)]);
  assert.equal(m.get("s.t").rows, 50);
  assert.equal(m.get("s.x").rows, null);
  assert.equal(m.get("s.y").rows, null);
  assert.equal(m.get("s.z").rows, 9);
});

test("findStat: qualified, default schema, unique match, ambiguous", () => {
  const m = C.buildStatsMap("postgres", [stat("public", "orders", 10), stat("sales", "orders", 20), stat("sales", "only_here", 7)]);
  assert.equal(C.findStat(m, "postgres", { schema: "sales", table: "orders" }, null).rows, 20);
  assert.equal(C.findStat(m, "postgres", { schema: null, table: "orders" }, "public").rows, 10);
  assert.equal(C.findStat(m, "postgres", { schema: null, table: "orders" }, null), undefined);
  assert.equal(C.findStat(m, "postgres", { schema: null, table: "only_here" }, "public").rows, 7);
  assert.equal(C.findStat(m, "postgres", { schema: null, table: "Only_Here" }, null), undefined);
  const my = C.buildStatsMap("mysql", [stat("shop", "Orders", 3)]);
  assert.equal(C.findStat(my, "mysql", { schema: null, table: "ORDERS" }, null).rows, 3);
});

test("StatsCache: TTL, in-flight sharing, invalidation, failures not cached", async () => {
  let now = 1000;
  let calls = 0;
  let fail = false;
  let release;
  const cache = new C.StatsCache(
    async (id, db) => {
      calls++;
      if (fail) throw new Error("down");
      if (db === "slow") await new Promise((r) => (release = r));
      return { driver: "postgres", stats: [stat("public", `${id}-${db}`, 1)] };
    },
    () => now,
    100,
  );
  assert.equal(cache.peek("c", null), undefined);
  const [a, b] = await Promise.all([cache.get("c", null), cache.get("c", null)]);
  assert.equal(a, b);
  assert.equal(calls, 1);
  assert.equal(cache.peek("c", null), a);
  assert.equal(await cache.get("c", null), a);
  now += 100;
  assert.equal(cache.peek("c", null), undefined);
  await cache.get("c", null);
  assert.equal(calls, 2);
  cache.invalidate("c");
  assert.equal(cache.peek("c", null), undefined);
  // an invalidation while in flight drops that result
  const p = cache.get("c", "slow");
  await new Promise((r) => setTimeout(r, 0));
  cache.invalidate("c");
  release();
  assert.ok((await p).has("public.c-slow"));
  assert.equal(cache.peek("c", "slow"), undefined);
  await cache.get("d", "x");
  const q2 = cache.get("e", "slow");
  await new Promise((r) => setTimeout(r, 0));
  cache.invalidate();
  release();
  await q2;
  assert.equal(cache.peek("d", "x"), undefined);
  assert.equal(cache.peek("e", "slow"), undefined);
  fail = true;
  await assert.rejects(cache.get("f", null), /down/);
  assert.equal(cache.peek("f", null), undefined);
  fail = false;
  assert.ok((await cache.get("f", null)).size === 1);
  const dflt = new C.StatsCache(async () => ({ driver: "sqlite", stats: [] }));
  assert.equal((await dflt.get("x", null)).size, 0);
  assert.ok(dflt.peek("x", null));
  assert.equal(C.TABLE_STATS_TTL_MS, 600000);
});

// ---------------------------------------------------------------- settings

test("performance settings: defaults, merge, thresholds, source flags", () => {
  const d = S.defaultPerfSettings();
  assert.deepEqual(d, { warn: true, warnRows: 1_000_000, selectGuard: false, stillAfter: 5, showWait: true, notify: true, slowMs: 2000, regression: 3, prodStrict: true });
  assert.deepEqual(S.mergePerfSettings(null), d);
  assert.deepEqual(S.mergePerfSettings([]), d);
  const m = S.mergePerfSettings({ warn: false, warnRows: 100_000, selectGuard: true, stillAfter: 30, showWait: false, notify: false, slowMs: 5000, regression: 5, prodStrict: false, junk: 1 });
  assert.deepEqual(m, { warn: false, warnRows: 100_000, selectGuard: true, stillAfter: 30, showWait: false, notify: false, slowMs: 5000, regression: 5, prodStrict: false });
  assert.deepEqual(S.mergePerfSettings({ warnRows: 7, stillAfter: "5", slowMs: 3, regression: 4, warn: "yes" }), d);
  // 0.7.0 stored `checkSelect: true` (its default then): dropped, SELECT is not checked unless turned on again
  assert.equal(S.mergePerfSettings({ checkSelect: true }).selectGuard, false);
  assert.equal(S.warnThreshold(d, false), 1_000_000);
  assert.equal(S.warnThreshold(d, true), 100_000);
  assert.equal(S.warnThreshold({ ...d, prodStrict: false }, true), 1_000_000);
  assert.equal(S.stillAfterSeconds(d, false), 5);
  assert.equal(S.stillAfterSeconds(d, true), 3);
  assert.equal(S.stillAfterSeconds({ ...d, prodStrict: false }, true), 5);
  assert.deepEqual(S.sourceFlags(null), { warn: true, wait: true, insights: false });
  assert.deepEqual(S.sourceFlags({ driver: "postgres", performance: { warn: false, wait: false, insights: true } }), { warn: false, wait: false, insights: true });
  assert.deepEqual(S.sourceFlags({ driver: "sqlite", performance: { insights: true } }), { warn: true, wait: false, insights: false });
  assert.equal(S.isProduction({ production: { enabled: true } }), true);
  assert.equal(S.isProduction({}), false);
  assert.equal(S.isProduction(null), false);
  assert.deepEqual([S.rowsLabel(1_000_000), S.rowsLabel(1_200_000), S.rowsLabel(100_000), S.rowsLabel(8_300), S.rowsLabel(500)], ["1M", "1.2M", "100k", "8.3k", "500"]);
});

// ---------------------------------------------------------------- the pre-run guard

test("guardKind: SELECT (when checked), UPDATE, DELETE; one statement; no side-effect reads", () => {
  assert.equal(G.guardKind("SELECT * FROM t;", "postgres", true), "SELECT");
  assert.equal(G.guardKind("WITH x AS (SELECT 1) SELECT * FROM x", "postgres", true), "SELECT");
  assert.equal(G.guardKind("SELECT * FROM t", "postgres", false), null);
  assert.equal(G.guardKind("UPDATE t SET a = 1", "mysql", false), "UPDATE");
  assert.equal(G.guardKind("DELETE FROM t WHERE a = 1", "mssql", false), "DELETE");
  assert.equal(G.guardKind("INSERT INTO t VALUES (1)", "postgres", true), null);
  assert.equal(G.guardKind("SELECT nextval('s')", "postgres", true), null);
  assert.equal(G.guardKind("SELECT 1; DELETE FROM t", "postgres", true), null);
  assert.equal(G.guardKind("  ", "postgres", true), null);
  assert.equal(G.guardKind("GET k", "redis", true), null);
  assert.equal(G.guardKind("topics", "kafka", true), null);
});

test("referencedTables: FROM / JOIN / comma lists / UPDATE / USING; aliases; CTEs, functions, derived tables skipped", () => {
  const r = G.referencedTables(
    `WITH recent (id) AS (SELECT id FROM "Orders"), other AS (SELECT 1) SELECT EXTRACT(year FROM o.created_at), x FROM public.orders o, customers c JOIN shop."Line Items" AS li ON li.o = o.id, recent, generate_series(1, 3) g, (SELECT * FROM inner_t) d LEFT JOIN ONLY logs WHERE a IS DISTINCT FROM b`,
    "postgres",
  );
  assert.deepEqual(
    r.map((x) => [x.schema, x.table, x.alias, x.raw]),
    [
      [null, "Orders", null, '"Orders"'],
      ["public", "orders", "o", "public.orders"],
      [null, "customers", "c", "customers"],
      ["shop", "Line Items", "li", 'shop."Line Items"'],
      [null, "inner_t", null, "inner_t"],
      [null, "logs", null, "logs"],
    ],
  );
  assert.deepEqual(
    G.referencedTables("UPDATE `Shop`.`T` t, u SET t.a = 1 WHERE t.id = u.id", "mysql").map((x) => [x.schema, x.table, x.alias]),
    [["Shop", "T", "t"], [null, "u", null]],
  );
  assert.deepEqual(G.referencedTables("DELETE FROM a USING b WHERE a.id = b.id", "postgres").map((x) => x.table), ["a", "b"]);
  assert.deepEqual(G.referencedTables("SELECT * FROM [dbo].[My T] x WITH (NOLOCK)", "mssql").map((x) => [x.schema, x.table, x.alias]), [["dbo", "My T", "x"]]);
  assert.deepEqual(G.referencedTables("SELECT * FROM [a]", "postgres").map((x) => x.table), []);
  assert.deepEqual(G.referencedTables("SELECT 'from x' -- FROM y\n FROM \"q\"\"t\"", "postgres").map((x) => x.table), ['q"t']);
  assert.deepEqual(G.referencedTables("SELECT 1 FROM", "postgres"), []);
  assert.deepEqual(G.referencedTables("SELECT * FROM generate_series(1, 3) g, f(", "postgres"), []);
  assert.deepEqual(G.referencedTables("SELECT 1 FROM ( SELECT 2 ) )) x", "postgres"), []);
  assert.deepEqual(G.referencedTables("SELECT * FROM a.", "postgres").map((x) => x.table), ["a"]);
  assert.deepEqual(G.referencedTables("SELECT * FROM t AS", "postgres").map((x) => x.alias), [null]);
  assert.deepEqual(G.referencedTables("SELECT * FROM t,", "postgres").map((x) => x.table), ["t"]);
  assert.deepEqual(G.referencedTables("SELECT * FROM 1", "postgres"), []);
  assert.deepEqual(G.referencedTables('SELECT * FROM t AS "A b"', "postgres").map((x) => x.alias), ["A b"]);
});

test("smallByStats: all known and under the threshold (sum) → skip; unknown / missing → check", () => {
  const m = C.buildStatsMap("postgres", [stat("public", "small", 18_000), stat("public", "big", 83_000_000), stat("public", "never", null)]);
  const refs = (s) => G.referencedTables(s, "postgres");
  assert.equal(G.smallByStats(refs("SELECT * FROM small"), m, "postgres", "public", 1_000_000), true);
  assert.equal(G.smallByStats(refs("SELECT * FROM big"), m, "postgres", "public", 1_000_000), false);
  assert.equal(G.smallByStats(refs("SELECT * FROM never"), m, "postgres", "public", 1_000_000), false);
  assert.equal(G.smallByStats(refs("SELECT * FROM missing"), m, "postgres", "public", 1_000_000), false);
  assert.equal(G.smallByStats(refs("SELECT * FROM small a, small b"), m, "postgres", "public", 30_000), false);
  assert.equal(G.smallByStats(refs("SELECT 1"), undefined, "postgres", "public", 1), true);
  assert.equal(G.smallByStats(refs("SELECT * FROM small"), undefined, "postgres", "public", 1_000_000), false);
});

test("guardExplain: plain EXPLAIN per dialect, never ANALYZE, one statement only", () => {
  assert.equal(G.guardExplain("postgres", "SELECT 1;", "16").sql, "EXPLAIN (FORMAT JSON) SELECT 1");
  assert.equal(G.guardExplain("mysql", "SELECT 1", "8.4.3").sql, "EXPLAIN FORMAT=JSON SELECT 1");
  assert.equal(G.guardExplain("sqlite", "SELECT 1", "3").sql, "EXPLAIN QUERY PLAN SELECT 1");
  const ms = G.guardExplain("mssql", "SELECT 1", "16");
  assert.deepEqual([ms.pre, ms.post, ms.analyze], [["SET SHOWPLAN_XML ON"], ["SET SHOWPLAN_XML OFF"], false]);
  assert.equal(G.guardExplain("postgres", "SELECT 1; DELETE FROM t", "16"), null);
});

const ctx = (driver, stats = [], refs = []) => ({ driver, stats: C.buildStatsMap(driver, stats), defaultSchema: driver === "postgres" ? "public" : driver === "mssql" ? "dbo" : driver === "sqlite" ? "main" : "shop", refs });
const pgPlan = (plan) => [[JSON.stringify([{ Plan: plan }])]];

test("scanEstimate PostgreSQL: Seq Scan reads the table (stats), index scans their rows, LIMIT stops early", () => {
  const big = [stat("public", "payments", 83_000_000)];
  const sort = { "Node Type": "Sort", "Plan Rows": 8300, Plans: [{ "Node Type": "Seq Scan", "Relation Name": "payments", "Plan Rows": 8300 }] };
  let e = G.scanEstimate("pg-json", ["QUERY PLAN"], pgPlan(sort), ctx("postgres", big));
  assert.equal(e.read, 83_000_000);
  assert.equal(e.biggest.op, "Seq Scan");
  assert.equal(e.biggest.full, true);
  // LIMIT 500 over a streaming seq scan: 500 ÷ (8300 / 83M) rows
  const lim = { "Node Type": "Limit", "Plan Rows": 500, Plans: [{ "Node Type": "Gather", "Plan Rows": 8300, Plans: [{ "Node Type": "Parallel Seq Scan", "Relation Name": "payments", "Schema": "public", "Plan Rows": 4150, "Workers Planned": 1 }] }] };
  e = G.scanEstimate("pg-json", [], pgPlan(lim), ctx("postgres", big));
  assert.equal(e.read, 5_000_000);
  // LIMIT above a Sort can't stop early
  e = G.scanEstimate("pg-json", [], pgPlan({ "Node Type": "Limit", "Plan Rows": 500, Plans: [sort] }), ctx("postgres", big));
  assert.equal(e.read, 83_000_000);
  // unknown table: Plan Rows; index scans
  e = G.scanEstimate("pg-json", [], pgPlan({ "Node Type": "Nested Loop", Plans: [{ "Node Type": "Seq Scan", "Plan Rows": 40 }, { "Node Type": "Index Scan", "Relation Name": "x", "Index Name": "x_pk", "Plan Rows": 1 }, { "Node Type": "Bitmap Heap Scan", "Relation Name": "y", "Plan Rows": 3 }, { "Node Type": "Hash" }] }), ctx("postgres"));
  assert.equal(e.read, 44);
  assert.equal(e.scans[1].index, "x_pk");
  assert.equal(e.scans[2].index, null);
  assert.equal(G.scanEstimate("pg-json", [], [[[{ Plan: { "Node Type": "Result" } }]]], ctx("postgres")).biggest, null);
  assert.equal(G.scanEstimate("pg-json", [], [["[]"]], ctx("postgres")), null);
  e = G.scanEstimate("pg-json", [], pgPlan({ Plans: [{ "Node Type": "Parallel Seq Scan", "Plan Rows": 10 }] }), ctx("postgres"));
  assert.equal(e.read, 10);
  assert.equal(G.scanEstimate("pg-json", [], [["not json"]], ctx("postgres")), null);
  assert.equal(G.scanEstimate("pg-json", [], [], ctx("postgres")), null);
});

test("scanEstimate MySQL JSON (MySQL / MariaDB) and EXPLAIN rows", () => {
  const j = { query_block: { ordering_operation: { nested_loop: [{ table: { table_name: "payments", access_type: "ALL", rows_examined_per_scan: 83_000_000 } }, { table: { table_name: "c", access_type: "eq_ref", key: "PRIMARY", rows: 1 } }, { table: { table_name: "x", access_type: "index" } }] } } };
  let e = G.scanEstimate("mysql-json", [], [[JSON.stringify(j)]], ctx("mysql"));
  assert.equal(e.read, 83_000_001);
  assert.equal(e.biggest.op, "type ALL");
  assert.equal(e.scans[1].index, "PRIMARY");
  assert.equal(e.scans[2].full, true);
  e = G.scanEstimate("mysql-json", [], [[{ table: { access_type: "ref", rows: "5" } }]], ctx("mysql"));
  assert.equal(e.biggest.table, null);
  const cols = ["id", "select_type", "table", "type", "key", "rows"];
  e = G.scanEstimate("mysql-rows", cols, [[1, "SIMPLE", "payments", "ALL", null, 83_000_000], [1, "SIMPLE", "c", "ref", "c_idx", "12"], [1, "SIMPLE", null, "", null, 3], [1, "SIMPLE", "z", "index", null, "x"]], ctx("mysql"));
  assert.equal(e.read, 83_000_012);
  assert.equal(e.scans[1].index, "c_idx");
  e = G.scanEstimate("mysql-rows", ["type", "rows"], [["ALL", 5]], ctx("mysql"));
  assert.deepEqual([e.biggest.table, e.biggest.index], [null, null]);
  assert.equal(G.scanEstimate("mysql-rows", ["id"], [[1]], ctx("mysql")), null);
  assert.equal(G.scanEstimate("mysql-rows", ["type", "rows"], [[null, 5]], ctx("mysql")).read, 0);
});

test("scanEstimate SQLite (sqlite_stat1 rows, aliases) and SQL Server showplan XML", () => {
  const refs = G.referencedTables("SELECT * FROM payments p JOIN c ON 1", "sqlite");
  let e = G.scanEstimate("sqlite", [], [[2, 0, 0, "SCAN p"], [3, 0, 0, "SEARCH c USING INTEGER PRIMARY KEY (rowid=?)"], [4, 0, 0, "SCAN t USING COVERING INDEX i"], [5, 0, 0, "USE TEMP B-TREE"], [6, 0, 0, "SCAN unknown"]], ctx("sqlite", [stat("main", "payments", 1_200_000), stat("main", "c", 50), stat("main", "t", 9)], refs));
  assert.equal(e.read, 1_200_002);
  assert.equal(e.biggest.full, true);
  assert.equal(e.scans[2].full, false);
  e = G.scanEstimate("sqlite", [], [[2, 0, 0, null], [3, 0, 0, "SCAN x"]], { driver: "sqlite", stats: undefined, defaultSchema: "main", refs: [] });
  assert.equal(e.read, 0);
  const xml =
    '<ShowPlanXML><RelOp NodeId="0" PhysicalOp="Sort" EstimateRows="8300"><RelOp NodeId="1" PhysicalOp="Clustered Index Scan" EstimateRows="8300" TableCardinality="83000000"><IndexScan><Object Database="[d]" Schema="[dbo]" Table="[pay]]ments]" Index="[pk]" /></IndexScan></RelOp>' +
    '<RelOp PhysicalOp="Index Seek" EstimateRows="20" EstimatedRowsRead="40"><Object Table="[c]" /></RelOp><RelOp PhysicalOp="Key Lookup" EstimateRows="2"></RelOp><RelOp NodeId="9"></RelOp><RelOp PhysicalOp="Table Scan" EstimateRows="x"></RelOp></RelOp></ShowPlanXML>';
  e = G.scanEstimate("mssql-xml", ["Showplan"], [[xml.slice(0, 200)], [xml.slice(200)]], ctx("mssql"));
  assert.equal(e.read, 83_000_042);
  assert.equal(e.biggest.table, "dbo.pay]ments");
  assert.equal(e.biggest.index, "pk");
  assert.equal(e.scans[1].table, "c");
  assert.equal(e.scans[2].table, null);
  assert.equal(e.scans[3].rows, 0);
  assert.equal(G.scanEstimate("mssql-xml", [], [[null]], ctx("mssql")).read, 0);
});

test("guardWarning per engine, LIKE hint, after Add LIMIT; prod reads line", () => {
  const est = (op, table, rows, full = true, index = null) => ({ read: rows, biggest: { op, table, rows, full, index }, scans: [] });
  assert.equal(G.guardWarning("postgres", "SELECT 1", est("Seq Scan", "t", 10), 100, 1, false), null);
  assert.equal(G.guardWarning("postgres", "SELECT 1", { read: 1000, biggest: null, scans: [] }, 100, 1, false), null);
  let w = G.guardWarning("postgres", "SELECT * FROM payments WHERE ref LIKE '%4417%'", est("Seq Scan", "payments", 83_000_000), 1_000_000, 41.2, false);
  assert.deepEqual(w, { title: "Scans ~83M rows", why: "Seq Scan on payments — LIKE '%…%' can't use a btree index", meta: "Plain EXPLAIN (nothing ran) · 41 ms · warns above 1M rows" });
  w = G.guardWarning("postgres", "SELECT * FROM p WHERE ref LIKE 'x%'", est("Index Scan", null, 2_000_000, false, "p_idx"), 1_000_000, -3, false);
  assert.equal(w.why, "Index Scan using p_idx on a table");
  assert.equal(w.meta, "Plain EXPLAIN (nothing ran) · 0 ms · warns above 1M rows");
  assert.equal(G.guardWarning("postgres", "SELECT 1", est("Index Scan", "t", 2_000_000, false), 1_000_000, 1, false).why, "Index Scan on t");
  w = G.guardWarning("mysql", "SELECT 1", est("type ALL", "payments", 83_000_000), 1_000_000, 18, false);
  assert.deepEqual([w.title, w.why, w.meta], ["Scans ~83M rows", "type ALL on payments (full table scan)", "EXPLAIN · 18 ms · warns above 1M rows"]);
  assert.equal(G.guardWarning("mysql", "SELECT 1", est("type index", "p", 2e6), 1e6, 1, false).why, "type index on p (full index scan)");
  assert.equal(G.guardWarning("mysql", "SELECT 1", est("type range", "p", 2e6, false), 1e6, 1, false).why, "type range on p");
  w = G.guardWarning("mssql", "SELECT 1", est("Clustered Index Scan", "dbo.payments", 83e6), 1e6, 55, false);
  assert.deepEqual([w.title, w.why, w.meta], ["Reads ~83M rows", "Clustered Index Scan on dbo.payments", "Estimated plan (SHOWPLAN_XML) · 55 ms · warns above 1M rows"]);
  w = G.guardWarning("sqlite", "SELECT 1", est("SCAN payments", "payments", 1.2e6), 1e6, 1, false);
  assert.deepEqual([w.title, w.why, w.meta], ["Full scan of payments", "SCAN payments — ~1.2M rows per sqlite_stat1", "EXPLAIN QUERY PLAN · 1 ms · local file, no round-trip"]);
  assert.equal(G.guardWarning("sqlite", "SELECT 1", est("SEARCH p", "p", 2e6, false), 1e6, 1, false).title, "Reads ~2M rows");
  w = G.guardWarning("postgres", "SELECT * FROM p ORDER BY a LIMIT 500", est("Seq Scan", "p", 83e6), 1e6, 1, true);
  assert.deepEqual([w.title, w.why], ["Still scans ~83M rows", "ORDER BY needs every matching row, so LIMIT can't stop the scan early"]);
  assert.equal(G.guardWarning("sqlite", "SELECT * FROM p LIMIT 5", est("SCAN p", "p", 2e6), 1e6, 1, true).title, "Still a full scan of p");
  assert.equal(G.guardWarning("mysql", "SELECT * FROM p LIMIT 5", est("type ALL", "p", 2e6), 1e6, 1, true).why, "few rows match, so LIMIT can't stop the scan early");
  assert.equal(G.prodReadsText("postgres", est("Seq Scan", "payments", 83e6), 1e5), "~83M rows · Seq Scan on payments — slow, and row locks are held until it finishes");
  assert.equal(G.prodReadsText("mysql", est("type ALL", null, 2e5), 1e5), "~200k rows · full table scan of a table — slow, and row locks are held until it finishes");
  assert.equal(G.prodReadsText("mysql", est("type ref", "x", 2e5, false), 1e5), "~200k rows · type ref on x — slow, and row locks are held until it finishes");
  assert.equal(G.prodReadsText("postgres", est("Seq Scan", "p", 10), 1e5), null);
  assert.equal(G.prodReadsText("postgres", { read: 1e9, biggest: null, scans: [] }, 1e5), null);
  assert.equal(G.approx(8300), "~8.3k");
});

test("addLimit: LIMIT before a trailing comment / ;, TOP for SQL Server, refused where unsafe", () => {
  assert.equal(G.addLimit("postgres", "SELECT * FROM p\nORDER BY a DESC; -- latest", 500), "SELECT * FROM p\nORDER BY a DESC\nLIMIT 500; -- latest");
  assert.equal(G.addLimit("mysql", "SELECT * FROM p", 500), "SELECT * FROM p LIMIT 500");
  assert.equal(G.addLimit("sqlite", "select * from p -- x\n", 10), "select * from p LIMIT 10 -- x\n");
  assert.equal(G.addLimit("mssql", "SELECT DISTINCT a FROM p;", 500), "SELECT DISTINCT TOP (500) a FROM p;");
  assert.equal(G.addLimit("mssql", "WITH x AS (SELECT 1 a) SELECT a FROM x", 5), "WITH x AS (SELECT 1 a) SELECT TOP (5) a FROM x");
  assert.equal(G.addLimit("mssql", "WITH x AS (SELECT 1 a)", 5), null);
  assert.equal(G.addLimit("mssql", "SELECT a FROM p UNION SELECT b FROM q", 5), null);
  assert.equal(G.addLimit("mssql", "SELECT TOP 5 a FROM p", 5), null);
  assert.equal(G.addLimit("postgres", "SELECT * FROM p LIMIT 5", 5), null);
  assert.equal(G.addLimit("postgres", "SELECT * FROM p FOR UPDATE", 5), null);
  assert.equal(G.addLimit("postgres", "SELECT * FROM p WHERE a IN (SELECT b FROM q LIMIT 1)", 5), "SELECT * FROM p WHERE a IN (SELECT b FROM q LIMIT 1) LIMIT 5");
  assert.equal(G.addLimit("postgres", "UPDATE p SET a = 1", 5), null);
  assert.equal(G.addLimit("postgres", "SELECT 1; SELECT 2", 5), null);
  assert.equal(G.addLimit("postgres", "SELECT 1", 0), null);
  assert.equal(G.addLimit("postgres", "SELECT 1", 1.5), null);
  for (const d of ["postgres", "mysql", "sqlite", "mssql"]) assert.ok(oneStatement(G.addLimit(d, "SELECT a FROM t -- ;'\n", 7), d), d);
});

// ---------------------------------------------------------------- insights SQL

const probePg = (o = {}) => Q.parseProbe("postgres", [160004, "public", "1.10", "pg_stat_statements", true, "app", "payments", 1733130840, ...[]], 0, null) && { ...Q.parseProbe("postgres", [160004, "public", "1.10", "pg_stat_statements", true, "app", "payments", 1733130840], 0), ...o };

test("probes decode per engine; states and error kinds", () => {
  const pg = Q.parseProbe("postgres", ["160004", null, null, null, "f", "app_ro", "db", null], 0);
  assert.deepEqual([pg.version, pg.source, pg.preload, pg.readAll, pg.user, pg.since, Q.topState(pg)], [160004, null, null, false, "app_ro", null, "setup"]);
  assert.equal(Q.topState(probePg()), "ready");
  assert.equal(Q.parseProbe("postgres", [undefined], 0).version, 0);
  const my = Q.parseProbe("mysql", [1, "8.4.3", 1, "beta_ro@%", "beta"], 1000, 400);
  assert.deepEqual([my.version, my.source, my.since, my.maria, my.hasSys, Q.topState(my), Q.mysqlHasSample(my)], [80403, "on", 600, false, true, "ready", true]);
  const maria = Q.parseProbe("mysql", ["0", "11.4.2-MariaDB", 0, "root@localhost", null], 1000);
  assert.deepEqual([maria.source, maria.since, maria.maria, maria.hasSys, Q.topState(maria), Q.mysqlHasSample(maria)], [null, null, true, false, "setup", false]);
  assert.equal(Q.parseProbe("mysql", [], 0).version, 0);
  assert.equal(Q.mysqlVersionNum("x"), 0);
  const ms = Q.parseProbe("mssql", [16, "reporting", "READ_WRITE", 1, 0, "rep_ro", "rep_user", 259200], 1_000_000);
  assert.deepEqual([ms.version, ms.database, ms.source, ms.readAll, ms.readDb, ms.since, Q.topState(ms)], [16, "reporting", "READ_WRITE", true, false, 740800, "ready"]);
  assert.equal(Q.parseProbe("mssql", [null], 0).since, null);
  assert.equal(Q.errorKind('relation "pg_stat_statements" does not exist'), "setup");
  assert.equal(Q.errorKind("pg_stat_statements must be loaded via shared_preload_libraries"), "setup");
  assert.equal(Q.errorKind("SELECT command denied to user 'beta_ro'@'%' for table 'events_statements_summary_by_digest'"), "denied");
  assert.equal(Q.errorKind("VIEW SERVER PERFORMANCE STATE permission was denied"), "denied");
  assert.equal(Q.errorKind("syntax error"), "error");
  assert.deepEqual([...Q.statusMap([["Uptime", "259200"], ["X", "n/a"]])], [["uptime", 259200]]);
  assert.equal(Q.hasInsights("postgres") && Q.hasInsights("mysql") && Q.hasInsights("mssql"), true);
  assert.equal(Q.hasInsights("sqlite") || Q.hasInsights("redis"), false);
});

test("Top queries SQL per engine / version; parsing; deltas; sorting", () => {
  const a = Q.pgTopSql("public", "1.10");
  assert.ok(a.includes('FROM "public".pg_stat_statements s') && a.includes("s.total_exec_time") && a.includes('"public".pg_stat_statements_info'));
  const b = Q.pgTopSql('we"ird', "1.7");
  assert.ok(b.includes('"we""ird".pg_stat_statements') && b.includes("s.total_time") && b.includes(", NULL FROM"));
  assert.ok(Q.pgTopSql("x", "1.8").includes("total_exec_time") && Q.pgTopSql("x", "1.8").includes(", NULL FROM"));
  assert.ok(Q.pgTopSql("x", "2.0").includes("pg_stat_statements_info"));
  assert.ok(Q.pgTopSql("x", null).includes("total_time"));
  assert.ok(Q.mysqlTopSql(true).includes("QUERY_SAMPLE_TEXT") && !Q.mysqlTopSql(false).includes("QUERY_SAMPLE_TEXT"));
  assert.ok(Q.mssqlTopQsSql(24).includes("DATEADD(HOUR, -24,") && Q.mssqlTopQsSql(99).includes("DATEADD(HOUR, -1,"));
  const pg = Q.parseTop("postgres", [["1", "SELECT $1", 10, 100, 1, 50, 10, 2, 20, 90, 10, "app", 1284, 300, 1733130840], [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]]);
  assert.equal(pg.count, 1284);
  assert.equal(pg.reset, null);
  assert.deepEqual([pg.rows[0].hit, pg.rows[0].meanMs, pg.rows[1].text, pg.rows[1].hit, pg.rows[1].id], [90, 10, "<insufficient privilege>", null, "q1"]);
  assert.equal(Q.isHiddenText(pg.rows[1]), true);
  const my = Q.parseTop("mysql", [["d1", "SELECT ?", "beta", 4, 8, 1, 3, 100, 4, 1, 1, "SELECT 1", 412], [null, null, null, null, null, null, null, null, null, null, null, null, null]]);
  assert.deepEqual([my.count, my.rows[0].meanMs, my.rows[0].noIndex, my.rows[1].meanMs, my.rows[1].id, my.rows[1].text], [412, 2, 2, 0, "d1", ""]);
  const ms = Q.parseTop("mssql", [["7", "SELECT 1", 2, 10, 1, 9, 5, 2, 4], [null, null, null, null, null, null, null, null, null]]);
  assert.deepEqual([ms.count, ms.rows[0].meanMs, ms.rows[0].plans, ms.rows[1].id, ms.rows[1].meanMs, ms.rows[1].text], [2, 5, 2, "p1", 0, ""]);
  assert.deepEqual(Q.parseTop("postgres", []), { rows: [], count: 0, reset: null });

  const r0 = Q.readingOf(1000, [{ ...pg.rows[0], id: "a", calls: 10, totalMs: 100, rows: 5 }, { ...pg.rows[0], id: "b", calls: 50, totalMs: 500, rows: 50 }, { ...pg.rows[0], id: "c", calls: 3, totalMs: 3, rows: 3 }]);
  const cur = [
    { ...pg.rows[0], id: "a", calls: 14, totalMs: 180, rows: 9 },
    { ...pg.rows[0], id: "b", calls: 5, totalMs: 40, rows: 4 },
    { ...pg.rows[0], id: "c", calls: 3, totalMs: 3, rows: 3 },
    { ...pg.rows[0], id: "new", calls: 2, totalMs: 20, rows: 1 },
  ];
  const d = Q.deltaTop(cur, r0);
  assert.deepEqual(d.map((x) => [x.id, x.calls, x.totalMs, x.rows, x.meanMs]), [["a", 4, 80, 4, 20], ["b", 5, 40, 4, 8], ["new", 2, 20, 1, 10]]);
  assert.deepEqual(Q.deltaTop([{ ...pg.rows[0], id: "a", calls: 12, totalMs: 90, rows: 1 }], r0).map((x) => [x.totalMs, x.rows]), [[0, 0]]);
  assert.equal(Q.baseReading([r0, Q.readingOf(2000, []), Q.readingOf(5000, [])], 5000, 3600_000), r0);
  assert.equal(Q.baseReading([Q.readingOf(2000, []), r0], 5000, 3600_000), r0);
  assert.equal(Q.baseReading([r0], 1000, 3600_000), null);
  assert.equal(Q.baseReading([r0], 1000 + 3600_001, 3600_000), null);
  for (const [by, first] of [["total", "a"], ["mean", "a"], ["calls", "b"], ["rows", "a"]]) assert.equal(Q.sortTop(d, by)[0].id, first);
});

test("Explain of a Top query: generic plan for $n on 16+, MySQL sample, refusals", () => {
  const row = (text, sample = null) => ({ id: "1", text, sample, calls: 1, totalMs: 1, meanMs: 1, rows: 1 });
  assert.equal(Q.topExplain("postgres", row("SELECT * FROM t WHERE a = $1"), 160000, "16").sql, "EXPLAIN (FORMAT JSON, GENERIC_PLAN) SELECT * FROM t WHERE a = $1");
  assert.match(Q.topExplain("postgres", row("SELECT * FROM t WHERE a = $1"), 150000, "15").reason, /PostgreSQL 16/);
  assert.equal(Q.topExplain("postgres", row("SELECT '$1' FROM t;"), 150000, "15").sql, "EXPLAIN (FORMAT JSON) SELECT '$1' FROM t");
  assert.equal(Q.topExplain("postgres", row("UPDATE t SET a = $1 WHERE id = $2"), 170000, "17").sql.startsWith("EXPLAIN (FORMAT JSON, GENERIC_PLAN) UPDATE"), true);
  assert.match(Q.topExplain("postgres", row("<insufficient privilege>"), 160000, "16").reason, /hidden/);
  assert.match(Q.topExplain("postgres", row("SELECT 1; SELECT 2"), 160000, "16").reason, /one statement/);
  assert.match(Q.topExplain("postgres", row("CREATE TABLE x (a int)"), 160000, "16").reason, /CREATE TABLE/);
  assert.match(Q.topExplain("postgres", row("VACUUM t"), 160000, "16").reason, /VACUUM/);
  assert.match(Q.topExplain("postgres", row("  "), 160000, "16").reason, /hidden/);
  assert.match(Q.topExplain("postgres", row(";"), 160000, "16").reason, /this statement|one statement/);
  assert.match(Q.topExplain("postgres", row("42"), 160000, "16").reason, /for this statement/);
  assert.equal(Q.topExplain("mysql", row("SELECT ?", "SELECT 1"), 80403, "8.4.3").sql, "EXPLAIN FORMAT=JSON SELECT 1");
  assert.match(Q.topExplain("mysql", row("SELECT ?"), 101100, "10.11.2-MariaDB").reason, /sample/);
  assert.match(Q.topExplain("mssql", row("SELECT 1"), 16, "16").reason, /Show plan/);
  assert.equal(Q.mssqlQsPlanSql("42"), "SELECT TOP (1) p.query_plan FROM sys.query_store_plan p WHERE p.query_id = 42 ORDER BY p.last_execution_time DESC");
  assert.equal(Q.mssqlQsPlanSql("1; DROP TABLE t"), null);
  assert.equal(Q.mssqlCachedPlanSql("0x06AB"), "SELECT qp.query_plan FROM sys.dm_exec_query_plan(0x06AB) qp");
  assert.equal(Q.mssqlCachedPlanSql("0x06; --"), null);
});

test("transactions, cache counters, ratios", () => {
  const pg = Q.parseLongTx("postgres", [[48122, "u", "checkout-worker", "idle in transaction", 724, 3, 1, "UPDATE  payments\n SET x"], [1, "u", "", "active", null, null, 0, null]]);
  assert.deepEqual(pg[0], { pid: "48122", app: "checkout-worker", state: "idle in transaction", seconds: 724, blocks: 3, holdsVacuum: true, query: "UPDATE payments SET x" });
  assert.deepEqual([pg[1].app, pg[1].seconds, pg[1].blocks, pg[1].holdsVacuum, pg[1].query], ["u", 0, 0, false, ""]);
  const my = Q.parseLongTx("mysql", [[3312, "app", "10.0.0.1:5521", "Sleep", "RUNNING", 552, 0, "UPDATE x"], [5, null, null, "Query", "LOCK WAIT", 400, 0, null], [6, "a", "h", "Query", "RUNNING", 400, 0, "x"]]);
  assert.deepEqual(my.map((x) => [x.app, x.state, x.seconds]), [["app@10.0.0.1", "idle in transaction", 552], ["?@", "waiting for a lock", 400], ["a@h", "active", 400]]);
  const ms = Q.parseLongTx("mssql", [[61, "login", "settlement job", "active", 400, 2, 0, "EXEC x"], [62, "login", null, "idle in transaction", 300, 0, 0, null], [null, null, null, null, null, null, null, null]]);
  assert.deepEqual(ms.map((x) => [x.pid, x.app, x.blocks, x.state]), [["61", "settlement job", 2, "active"], ["62", "login", 0, "idle in transaction"], ["", "", 0, ""]]);
  assert.equal(Q.ratio(99, 1), 99);
  assert.equal(Q.ratio(null, null), null);
  const c = Q.parseMssqlCounters([
    ["SQLServer:Buffer Manager", "Buffer cache hit ratio", "", 999],
    ["SQLServer:Buffer Manager", "Buffer cache hit ratio base", "", 1000],
    ["SQLServer:Buffer Manager", "Page life expectancy", "", 2460],
    ["MSSQL$X:Memory Manager", "Memory Grants Pending", "", 0],
    ["SQLServer:Locks", "Number of Deadlocks/sec", "Page", 4],
    ["SQLServer:Locks", "Number of Deadlocks/sec", "_Total", 7],
  ]);
  assert.deepEqual(c, { hitPct: 99.9, pleSeconds: 2460, grantsPending: 0, deadlocks: 7 });
  assert.deepEqual(Q.parseMssqlCounters([["SQLServer:Buffer Manager", "Buffer cache hit ratio base", "", 0]]), { hitPct: null, pleSeconds: null, grantsPending: null, deadlocks: null });
});

test("Still running: live wait SQL / parsing per engine, running plan", () => {
  assert.equal(Q.liveWaitSql("postgres", 0), null);
  assert.equal(Q.liveWaitSql("postgres", 1.5), null);
  assert.ok(Q.liveWaitSql("postgres", 51904).endsWith("WHERE a.pid = 51904"));
  assert.ok(Q.liveWaitSql("mysql", 4471).endsWith("WHERE p.ID = 4471"));
  assert.ok(Q.liveWaitSql("mssql", 74).endsWith("WHERE r.session_id = 74"));
  assert.ok(Q.mysqlBlockerSql(4471).includes("waiting_pid = 4471"));
  assert.equal(Q.mysqlBlockerSql(-1), null);
  assert.equal(Q.parseLiveWait("postgres", undefined), null);
  assert.deepEqual(Q.parseLiveWait("postgres", ["active", "IO", "DataFileRead", "", null]), { tag: "IO", text: "Waiting on IO: DataFileRead", sub: "Reading or writing data files · from pg_stat_activity, every 2 s", lock: false, blocker: null });
  assert.equal(Q.parseLiveWait("postgres", ["active", "Extension", null, null, null]).text, "Waiting on Extension: ?");
  assert.equal(Q.parseLiveWait("postgres", ["active", "Extension", "x", null, null]).sub, "Server wait event · from pg_stat_activity, every 2 s");
  assert.equal(Q.parseLiveWait("postgres", ["active", null, null, "", null]).tag, "CPU");
  let w = Q.parseLiveWait("postgres", ["active", "Lock", "transactionid", "48122,9", "checkout-worker · idle in transaction for 724 s"]);
  assert.deepEqual([w.tag, w.text, w.sub, w.lock, w.blocker], ["Lock", "Waiting for a lock: transactionid", "Blocked by pid 48122 — checkout-worker · idle in transaction for 724 s", true, "48122"]);
  assert.equal(Q.parseLiveWait("postgres", ["active", "Lock", null, "5", null]).sub, "Blocked by pid 5");
  assert.equal(Q.parseLiveWait("postgres", ["active", "Lock", null, "5", null]).text, "Waiting for a lock");
  w = Q.parseLiveWait("mysql", ["Query", "Sending data", 14, null, null]);
  assert.deepEqual([w.tag, w.text, w.lock], ["State", "Sending data", false]);
  assert.equal(Q.parseLiveWait("mysql", ["Query", "", 1], [null]).text, "Query");
  assert.equal(Q.parseLiveWait("mysql", [null, null, 1]).text, "running");
  assert.equal(Q.parseLiveWait("mysql", ["Query", "Waiting for table metadata lock", 1]).tag, "Lock");
  w = Q.parseLiveWait("mysql", ["Query", "updating", 1], [3312, "UPDATE payments SET status = ?"]);
  assert.deepEqual([w.text, w.sub, w.blocker], ["Waiting for a row lock", "Blocked by thread 3312 — UPDATE payments SET status = ? (sys.innodb_lock_waits)", "3312"]);
  assert.equal(Q.parseLiveWait("mysql", ["Query", "x", 1], [7, null]).sub, "Blocked by thread 7 (sys.innodb_lock_waits)");
  w = Q.parseLiveWait("mssql", ["suspended", "LCK_M_S", "LCK_M_S", "61", "settlement job"]);
  assert.deepEqual([w.tag, w.text, w.sub, w.blocker], ["Lock", "LCK_M_S", "Blocked by session 61 — settlement job", "61"]);
  assert.equal(Q.parseLiveWait("mssql", ["suspended", null, null, "61", null]).text, "LCK");
  assert.equal(Q.parseLiveWait("mssql", ["suspended", null, null, "61", null]).sub, "Blocked by session 61");
  assert.deepEqual([Q.parseLiveWait("mssql", ["suspended", "PAGEIOLATCH_SH", null, null, null]).tag, Q.parseLiveWait("mssql", ["suspended", "PAGEIOLATCH_SH", null, null, null]).text], ["Wait", "PAGEIOLATCH_SH"]);
  assert.equal(Q.parseLiveWait("mssql", ["running", null, "SOS_SCHEDULER_YIELD", null, null]).text, "running · last wait SOS_SCHEDULER_YIELD");
  assert.equal(Q.parseLiveWait("mssql", [null, null, null, null, null]).text, "running");
  assert.equal(Q.runningPlan("mysql", 4471, "SELECT 1", "8.4.3").sql, "EXPLAIN FORMAT=JSON FOR CONNECTION 4471");
  assert.equal(Q.runningPlan("mysql", 4471, "SELECT 1", "11.4.2-MariaDB").sql, "EXPLAIN FORMAT=JSON SELECT 1");
  assert.equal(Q.runningPlan("mysql", null, "SELECT 1", "8.4.3").sql, "EXPLAIN FORMAT=JSON SELECT 1");
  assert.ok(Q.runningPlan("mssql", 74, "SELECT 1", "16").sql.endsWith("WHERE r.session_id = 74"));
  assert.equal(Q.runningPlan("mssql", null, "SELECT 1", "16"), null);
  assert.equal(Q.runningPlan("mssql", 0, "SELECT 1", "16"), null);
  assert.equal(Q.runningPlan("postgres", 9, "SELECT 1", "16").sql, "EXPLAIN (FORMAT JSON) SELECT 1");
});

test("actions are console SQL with hostile names quoted; setup and GRANTs", () => {
  const hostile = ["x", 'a"b', "a`b", "a]b", "x; DROP TABLE t; --", "it's", "new\nline"];
  for (const h of hostile) {
    for (const [d, sql] of [
      ["postgres", Q.dropIndexSql("postgres", h, h, h)],
      ["mysql", Q.dropIndexSql("mysql", h, h, h)],
      ["mssql", Q.dropIndexSql("mssql", h, h, h)],
      ["postgres", Q.vacuumSql(h, h)],
      ["mysql", Q.optimizeSql(h, h)],
      ["mssql", Q.reorganizeSql(h, h)],
      ["mssql", Q.mssqlQueryStoreOnSql(h)],
      ["postgres", Q.grantSql("postgres", { user: h, dbUser: null, version: 0 })],
      ["mysql", Q.grantSql("mysql", { user: `${h}@${h}`, dbUser: null, version: 0 })],
    ]) {
      const body = sql.replace(/^--[^\n]*\n/, "");
      assert.ok(oneStatement(body, d), `${d}: ${sql}`);
    }
  }
  assert.equal(Q.dropIndexSql("postgres", "public", "t", "i").split("\n")[1], 'DROP INDEX CONCURRENTLY IF EXISTS "public"."i";');
  assert.equal(Q.dropIndexSql("mysql", "s", "t", "i").split("\n")[1], "ALTER TABLE `s`.`t` DROP INDEX `i`;");
  assert.equal(Q.dropIndexSql("mssql", "dbo", "t", "i").split("\n")[1], "DROP INDEX [i] ON [dbo].[t];");
  assert.equal(Q.vacuumSql("public", "t"), 'VACUUM (ANALYZE, VERBOSE) "public"."t";');
  assert.equal(Q.reorganizeSql("dbo", "t"), "ALTER INDEX ALL ON [dbo].[t] REORGANIZE;");
  assert.equal(Q.preloadWith(null), "pg_stat_statements");
  assert.equal(Q.preloadWith('auto_explain, "pg_stat_statements"'), null);
  assert.equal(Q.preloadWith("auto_explain"), "auto_explain, pg_stat_statements");
  assert.equal(Q.pgSetupSteps("pg_stat_statements").length, 1);
  assert.match(Q.pgSetupSteps("pg_stat_statements")[0].text, /^Create the extension/);
  const setup = Q.pgSetupSql("auto_explain");
  assert.ok(setup.includes("ALTER SYSTEM SET shared_preload_libraries = 'auto_explain, pg_stat_statements';") && setup.includes("-- 2. After the restart, create"));
  assert.equal(Q.grantSql("postgres", { user: "app_ro", dbUser: null, version: 0 }), 'GRANT pg_read_all_stats TO "app_ro";');
  assert.equal(Q.grantSql("mysql", { user: "beta_ro@%", dbUser: null, version: 0 }), "GRANT SELECT ON performance_schema.* TO 'beta_ro'@'%';");
  assert.equal(Q.grantSql("mysql", { user: "plain", dbUser: null, version: 0 }), "GRANT SELECT ON performance_schema.* TO 'plain'@'%';");
  assert.equal(Q.grantSql("mssql", { user: "rep", dbUser: "rep_user", version: 16 }), "GRANT VIEW SERVER PERFORMANCE STATE TO [rep];\nGRANT VIEW DATABASE STATE TO [rep_user];");
  assert.equal(Q.grantSql("mssql", { user: "rep", dbUser: null, version: 15 }), "GRANT VIEW SERVER STATE TO [rep];\nGRANT VIEW DATABASE STATE TO [rep];");
});

test("every insights read is one statement with no write word (read-only guard shape)", () => {
  const writeWord = /\b(insert|update|delete|merge|into|create|alter|drop|truncate|grant|revoke|exec|execute|set|lock|share|kill|disable|enable)\b/i;
  for (const d of ["postgres", "mysql", "mssql"]) {
    const qs = [...Q.readQueries(d), d === "postgres" ? Q.pgTopSql("public", "1.11") : d === "mysql" ? Q.mysqlTopSql(true) : Q.mssqlTopQsSql(168)];
    if (d === "mysql") qs.push(Q.mysqlBlockerSql(5));
    for (const sql of qs) {
      assert.ok(oneStatement(sql, d), sql);
      const code = significant(lexRef(sql, d)).filter((t) => t.t === "word");
      const head = code[0].text.toLowerCase();
      assert.ok(head === "select" || head === "show", sql);
      for (const t of code.slice(1)) assert.ok(!writeWord.test(t.text) || t.text.length !== t.text.match(writeWord)[0].length, `${d}: ${t.text} in ${sql}`);
    }
  }
});

// ---------------------------------------------------------------- history

const entry = (id, ms, o = {}) => ({ id, connectionId: "c", sql: "SELECT 1", executedAt: "2026-12-08T10:00:00.000Z", elapsedMs: ms, rows: 10, ok: true, error: null, fingerprint: "select ?", ...o });

test("median, compare, regression text, pill chip", () => {
  assert.equal(H.median([]), null);
  assert.equal(H.median([3, 1, 2]), 2);
  assert.equal(H.median([4, 1, 2, 3]), 2.5);
  const earlier = [entry(1, 7600), entry(2, 8400), entry(3, 8100), entry(4, 99999, { ok: false })];
  const c = H.compareRun(27_400, earlier, 3);
  assert.deepEqual([c.medianMs, +c.factor.toFixed(2), c.regression, c.baseline], [8100, 3.38, true, 3]);
  assert.equal(H.regressionText(c), "3.4× slower than usual (8.1 s)");
  assert.equal(H.pillChip(27_400, 2000, c), "slow · 3.4×");
  const few = H.compareRun(27_400, earlier.slice(0, 2), 3);
  assert.deepEqual([few.medianMs, few.regression, H.regressionText(few)], [null, false, null]);
  assert.equal(H.pillChip(27_400, 2000, few), "slow");
  assert.equal(H.pillChip(10, 2000, null), null);
  const zero = H.compareRun(5, [entry(1, 0), entry(2, 0), entry(3, 0)], 3);
  assert.deepEqual([zero.factor, zero.regression], [null, false]);
  assert.equal(H.pillChip(5, 2000, zero), null);
  assert.equal(H.isSlow(2000, 2000), true);
  assert.deepEqual(H.earlierRuns(entry(5, 1), [entry(6, 1), entry(5, 1), entry(4, 1)]).map((e) => e.id), [4]);
  assert.deepEqual(H.splitJustRun([entry(9, 5, { ok: false }), entry(8, 27_400), entry(7, 100)], 27_400).earlier.map((e) => e.id), [7]);
  assert.equal(H.splitJustRun([entry(9, 5)], 6), null);
});

test("formatting and the compare note", () => {
  assert.deepEqual([H.fmtMs(41.234), H.fmtMs(2.345), H.fmtMs(8100), H.fmtMs(27_400), H.fmtMs(2000), H.fmtMs(126_000), H.fmtMs(4_320_000), H.fmtMs(1500)], ["41 ms", "2.35 ms", "8.1 s", "27.4 s", "2 s", "2.1 min", "1.2 h", "1.5 s"]);
  assert.deepEqual([H.fmtFactor(3.38), H.fmtFactor(12.4)], ["3.4×", "12×"]);
  const reg = H.compareRun(27_400, [entry(1, 7600), entry(2, 8400), entry(3, 8100)], 3);
  assert.match(H.compareNote(27_400, 2000, 3, reg, [318, 310, 330, null]), /Flagged because this run is ≥ 3× .*Rows are similar \(310–330\)/);
  assert.doesNotMatch(H.compareNote(27_400, 2000, 3, reg, [1, 5000]), /Rows are similar/);
  assert.doesNotMatch(H.compareNote(27_400, 2000, 3, reg, [5]), /Rows are similar/);
  const steady = H.compareRun(9900, [entry(1, 4000), entry(2, 4200), entry(3, 4400)], 3);
  assert.match(H.compareNote(9900, 2000, 3, steady, []), /^Slow \(above 2 s\) but steady: 2\.4× the median — under the 3× regression mark/);
  assert.match(H.compareNote(4200, 5000, 3, H.compareRun(4200, [entry(1, 4000), entry(2, 4200), entry(3, 4400)], 3), []), /^1\.0× the median — nothing unusual/);
  assert.match(H.compareNote(1, 5000, 3, H.compareRun(5, [entry(1, 0), entry(2, 0), entry(3, 0)], 3), []), /^As usual/);
  assert.match(H.compareNote(5, 2000, 3, H.compareRun(5, [], 3), []), /Needs 3\+ earlier successful runs of this query to compare \(0 so far\)/);
  assert.match(H.compareNote(9000, 2000, 3, { medianMs: 1, factor: null, regression: false, baseline: 3 }, []), /^Slow \(above 2 s\) but steady:  — under/);
  assert.deepEqual([H.clock(14_000), H.clock(72_500), H.clock(724_000), H.clock(3_723_000), H.clock(-5)], ["0:14", "1:12", "12:04", "1:02:03", "0:00"]);
});

test("runs chart bars and day labels", () => {
  const now = new Date("2026-12-08T15:00:00");
  const runs = [entry(9, 99, { executedAt: "2026-12-09T10:00:00" }), entry(8, 27_400, { executedAt: "2026-12-08T14:02:11" }), entry(7, 8800, { executedAt: "2026-12-04T10:00:00" }), entry(6, 7900, { ok: false, executedAt: "bad" }), entry(5, 8100, { executedAt: "2026-12-02T10:00:00" }), entry(4, 8400, { executedAt: "2026-11-30T10:00:00" }), entry(3, 7600, { executedAt: "2026-11-27T10:00:00" })];
  const r = H.runBars(runs, 8, now, 12);
  assert.deepEqual(r.bars.map((b) => [b.label, b.current, b.failed]), [["Nov 27", false, false], ["Nov 30", false, false], ["Dec 2", false, false], ["", false, true], ["Dec 4", false, false], ["today", true, false]]);
  assert.equal(r.medianMs, 8250);
  assert.equal(+r.medianH.toFixed(3), +(8250 / 27_400).toFixed(3));
  assert.equal(r.bars[5].h, 1);
  const few = H.runBars([entry(2, 0), entry(1, 0)], 2, now, 1);
  assert.deepEqual([few.bars.length, few.medianH, few.medianMs, few.bars[0].h], [1, null, null, 0]);
});

test("My slow queries groups and the trend", () => {
  const list = [
    entry(10, 27_400, { fingerprint: "a", sql: "SELECT a 10" }),
    entry(9, 8100, { fingerprint: "a" }),
    entry(8, 8400, { fingerprint: "a" }),
    entry(7, 7600, { fingerprint: "a" }),
    entry(9, 8100, { fingerprint: "a" }),
    entry(6, 9900, { fingerprint: "b", sql: "SELECT b" }),
    entry(5, 4200, { fingerprint: "b" }),
    entry(4, 4000, { fingerprint: "b" }),
    entry(3, 4400, { fingerprint: "b" }),
    entry(12, 48_000, { fingerprint: "c", ok: false }),
    entry(11, 52_100, { fingerprint: "c" }),
    entry(13, 100, { fingerprint: "d" }),
    entry(14, 3000, { fingerprint: "e" }),
    entry(15, 3000, { fingerprint: "f" }),
    entry(16, 3100, { fingerprint: "f" }),
    entry(17, 5000, { fingerprint: "g", ok: false }),
    entry(18, 6000, { fingerprint: "g", ok: false }),
    entry(19, 9, { fingerprint: null }),
    entry(20, 9, { fingerprint: "" }),
    entry(21, 9999, { fingerprint: undefined }),
  ];
  const g = H.slowGroups(list, 2000, 3);
  assert.deepEqual(
    g.map((x) => [x.fingerprint, x.runs, x.trend, x.tone]),
    [["g", 2, "failed 2×", "w"], ["f", 2, "few runs", "n"], ["e", 1, "first run", "n"], ["c", 2, "canceled once", "w"], ["a", 4, "3.4× slower", "r"], ["b", 4, "stable", "n"]],
  );
  const a = g.find((x) => x.fingerprint === "a");
  assert.deepEqual([a.sql, a.medianMs, a.worstMs, a.lastId], ["SELECT a 10", 8250, 27_400, 10]);
  assert.equal(g.find((x) => x.fingerprint === "g").medianMs, 5500);
  assert.equal(H.displayFingerprint('select p.id, count (*) from "Select" where a in (?) order by b desc'), 'SELECT p.id, COUNT (*) FROM "Select" WHERE a IN (?) ORDER BY b DESC');
});

test("finished notices", () => {
  assert.equal(H.finishedNotice("Console 1", 29_999, 1, null), null);
  assert.deepEqual(H.finishedNotice("Console 1", 48_200, 18_412, null), { title: "Console 1 finished after 48.2 s", body: "18,412 rows. Click to open." });
  assert.deepEqual(H.finishedNotice("Console 1", 48_200, null, null), { title: "Console 1 finished after 48.2 s", body: "Click to open." });
  assert.equal(H.finishedNotice("C", 60_000, null, "x".repeat(300)).body.length, 160);
  assert.equal(H.finishedNotice("C", 60_000, null, "boom").title, "C failed after 1.0 min");
  assert.equal(H.dayLabel("nope", new Date()), "");
});

await Promise.all(pending);
console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
