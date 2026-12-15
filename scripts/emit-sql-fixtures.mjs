// Emits the SQL the TypeScript UI generates as fixtures for the real-database harness (docs/sql-safety-ts.md ›
// TypeScript › Fixtures): target/sql-fixtures/ts-<area>.jsonl, one JSON object per line, executed by the Rust harness
// against real PostgreSQL / MySQL / MariaDB / SQL Server / SQLite. Deterministic (no clock, no randomness: the same
// input gives byte-identical files). Every line is validated against the contract before anything is written.
//
// Contract of a line:
//   { "id": string, "dialect": "postgres"|"mysql"|"mariadb"|"mssql"|"sqlite", "fixture": "standard"|"none",
//     "setup": [sql…]?, "sql": [sql…], "expect": "ok" | { "error": substring },
//     "verify": [{ "sql": string, "rows": [[string|null…]…] }]?, "unchanged": ["table"…] | "*"?, "rollback": bool? }
// Assumptions this file relies on (documented in docs/sql-safety-ts.md): setup, sql and verify of one line run in order on
// ONE connection in auto-commit mode, in the test case's namespace (unqualified names resolve there); verify compares
// every cell as text (numbers stringified, NULL = null). "standard" lines run against the tables and rows of
// docs/sql-fixture-schema.json (read here, so expectations follow the seed rows); "none" lines create their own tables
// (dropped first) in setup.
//
// Run: node scripts/emit-sql-fixtures.mjs  (part of `npm run test:sql`)
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { register } from "node:module";
import { fileURLToPath } from "node:url";
import { lexRef } from "./lib/sqllex.mjs";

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

const D = await import("../src/ui/designerSql.ts");
const X = await import("../src/ui/extractors.ts");
const P = await import("../src/ui/params.ts");
const U = await import("../src/ui/sqlutil.ts");
const E = await import("../src/ui/explainSql.ts");
const W = await import("../src/ui/prodSafety.ts");
const S = await import("../src/ui/sessionsData.ts");
const N = await import("../src/ui/snippets.ts");
const T = await import("../src/ui/sqlTemplates.ts");
const R = await import("../src/ui/erdSql.ts");
const PQ = await import("../src/ui/perfSql.ts");
const PG_ = await import("../src/ui/perfGuard.ts");
const SQF = await import("../src/ui/savedQueryFile.ts");
const SQR = await import("../src/ui/savedRules.ts");
const SPL = await import("../src/sqlsplit.ts");

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "target/sql-fixtures");

/** Harness dialect → the UI's driver / dialect. */
const DIALECTS = ["postgres", "mysql", "mariadb", "mssql", "sqlite"];
const drv = (d) => (d === "mariadb" ? "mysql" : d);
/** Server versions the version-dependent SQL is generated for (MySQL 8.0.18+ has EXPLAIN ANALYZE, MariaDB not). */
const VERSION = { postgres: "16.0", mysql: "8.0.36", mariadb: "11.4.2-MariaDB", mssql: "Microsoft SQL Server 2022", sqlite: "3.45.0" };

const files = new Map(); // area → lines
function emit(area, line) {
  const list = files.get(area) ?? [];
  list.push(line);
  files.set(area, list);
}

// ---------------------------------------------------------------- dialect helpers for setup / verify

const TEXT = { postgres: "TEXT", mysql: "TEXT", mariadb: "TEXT", mssql: "NVARCHAR(MAX)", sqlite: "TEXT" };
const q = (d, n) => U.quoteIdent(drv(d), n);
const drop = (d, t) => `DROP TABLE IF EXISTS ${q(d, t)}`;
const charset = (d) => (drv(d) === "mysql" ? " DEFAULT CHARSET=utf8mb4" : "");
/** A literal for setup / verify text (the emitter's own, independent of the code under test for strings). */
const lit = (d, v) => (v === null ? "NULL" : typeof v === "number" ? String(v) : P.stringLiteral(v, drv(d)));
/** Date column as text (servers format DATE differently through their drivers). */
const dateText = (d, c) => ({ postgres: `${c}::text`, mysql: `CAST(${c} AS CHAR)`, mariadb: `CAST(${c} AS CHAR)`, mssql: `CONVERT(NVARCHAR(10), ${c}, 23)`, sqlite: c })[d];

/** CREATE TABLE <t> (id INT PRIMARY KEY, v <text>, n BIGINT, created_at DATE) + seed rows. */
function table(d, t, rows = []) {
  const out = [drop(d, t), `CREATE TABLE ${q(d, t)} (id INT NOT NULL PRIMARY KEY, v ${TEXT[d]}, n BIGINT, created_at DATE)${charset(d)}`];
  for (const r of rows) out.push(`INSERT INTO ${q(d, t)} (id, v, n) VALUES (${r[0]}, ${lit(d, r[1])}, ${r[2] ?? "NULL"})`);
  return out;
}
const rowsText = (rows) => rows.map((r) => r.map((c) => (c === null || c === undefined ? null : String(c))));
const selectAll = (d, t) => `SELECT id, v, n FROM ${q(d, t)} ORDER BY id`;
const SYNTAX = { postgres: "syntax error", mysql: "syntax", mariadb: "syntax", mssql: "Incorrect syntax", sqlite: "incomplete input" };

const SEED = [
  [1, "it's", 10],
  [2, "C:\\path\\", 20],
  [3, "a\\'b", 30],
  [4, "--x /* y */", 40],
  [5, "é😀", 50],
  [6, null, 60],
];

// ================================================================ designer: CREATE / ALTER / SQLite rebuild

/** The statements Apply runs, in Apply's order (designerPane.apply: pre, BEGIN, main, COMMIT, post). */
function applied(d, stmts) {
  const p = D.applyPlan(drv(d) === "mysql" ? "mysql" : drv(d), D.runnable(stmts));
  return [...p.pre, ...(p.begin ? [p.begin] : []), ...p.main, ...(p.commit ? [p.commit] : []), ...p.post];
}

/** Columns (name, nullable) from the catalog, in table order. */
function catalog(d, t) {
  switch (d) {
    case "postgres":
      return `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ${lit(d, t)} ORDER BY ordinal_position`;
    case "mysql":
    case "mariadb":
      return `SELECT COLUMN_NAME, IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${lit(d, t)} ORDER BY ORDINAL_POSITION`;
    case "mssql":
      return `SELECT COLUMN_NAME, IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = SCHEMA_NAME() AND TABLE_NAME = ${lit(d, t)} ORDER BY ORDINAL_POSITION`;
    default:
      return `SELECT name, CASE WHEN "notnull" = 1 THEN 'NO' ELSE 'YES' END FROM pragma_table_info(${lit(d, t)}) ORDER BY cid`;
  }
}

const col = (k, name, type, x = {}) => ({ k, name, type, nn: false, def: "", pk: false, cmt: "", ...x });
const ODD = `we'ird "col"`;

function designer(d) {
  const dd = drv(d);
  const t = `dt_ts_design ${d}`;
  // CREATE with a hostile column name, a NOT NULL default and a comment with a backslash (MySQL COMMENT literal)
  const st = { schema: null, name: t, cols: [col("a", "id", "int", { nn: true, pk: true }), col("b", ODD, "varchar(40)", { nn: true, def: "'x'", cmt: "C:\\temp\\ it's" }), col("c", "plain", "int")], idx: [{ k: "i", name: "ix odd", cols: ODD, uniq: false }], fks: [] };
  emit("designer", {
    id: `designer/create/${d}`,
    dialect: d,
    fixture: "none",
    setup: [drop(d, t)],
    sql: applied(d, D.designSql(dd, st, null).stmts),
    expect: "ok",
    verify: [
      { sql: catalog(d, t), rows: [["id", "NO"], [ODD, "NO"], ["plain", "YES"]] },
      ...(dd === "mysql" ? [{ sql: `SELECT COLUMN_COMMENT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${lit(d, t)} AND COLUMN_NAME = ${lit(d, ODD)}`, rows: [["C:\\temp\\ it's"]] }] : []),
      { sql: `SELECT COUNT(*) FROM ${q(d, t)}`, rows: [["0"]] },
    ],
  });
  // ALTER on a table with data: rename, widen, add with default, drop the column the user removed; rows survive
  // (no index / default on the column whose type changes: SQL Server refuses ALTER COLUMN on a column they depend on)
  const base = { ...st, cols: [st.cols[0], col("b", ODD, "varchar(40)", { nn: true }), st.cols[2]], idx: [] };
  const seed = [drop(d, t), ...applied(d, D.designSql(dd, base, null).stmts), `INSERT INTO ${q(d, t)} (id, ${q(d, ODD)}, plain) VALUES (1, 'a''b', 7), (2, ${lit(d, "C:\\x\\")}, 8)`];
  const orig = { ...base, cols: base.cols.map((c) => ({ ...c })) };
  const cur = { ...orig, cols: [orig.cols[0], { ...orig.cols[1], name: "renamed", type: "varchar(80)" }, { ...orig.cols[2], deleted: true }, col("n", "added", "int", { nn: true, def: "5" })] };
  const res = D.designSql(dd, cur, orig);
  emit("designer", {
    id: `designer/alter/${d}`,
    dialect: d,
    fixture: "none",
    setup: seed,
    sql: applied(d, res.stmts),
    expect: "ok",
    verify: [
      { sql: catalog(d, t), rows: [["id", "NO"], ["renamed", "NO"], ["added", "NO"]] },
      { sql: `SELECT id, renamed, added FROM ${q(d, t)} ORDER BY id`, rows: [["1", "a'b", "5"], ["2", "C:\\x\\", "5"]] },
    ],
  });
  // only the column the user removed loses data: nothing else does (data-loss guard on every dialect)
  const keepAll = { ...orig, cols: orig.cols.map((c) => (c.k === "c" ? { ...c, type: dd === "sqlite" ? "bigint" : c.type, nn: false } : c)) };
  emit("designer", {
    id: `designer/no-loss/${d}`,
    dialect: d,
    fixture: "none",
    setup: seed,
    sql: applied(d, D.designSql(dd, { ...keepAll, cols: [...keepAll.cols, col("z", "extra", "int")] }, orig).stmts),
    expect: "ok",
    verify: [{ sql: `SELECT id, ${q(d, ODD)}, plain FROM ${q(d, t)} ORDER BY id`, rows: [["1", "a'b", "7"], ["2", "C:\\x\\", "8"]] }],
  });
  if (dd === "sqlite") {
    // the rebuild path (type change): copy → drop → rename keeps every row and the index
    const r = D.designSql("sqlite", { ...orig, idx: [{ k: "i", name: "ix2", cols: "renamed", uniq: false }], cols: [orig.cols[0], { ...orig.cols[1], name: "renamed", type: "text" }, orig.cols[2]] }, orig);
    emit("designer", {
      id: `designer/rebuild/${d}`,
      dialect: d,
      fixture: "none",
      setup: seed,
      sql: applied(d, r.stmts),
      expect: "ok",
      verify: [
        { sql: `SELECT id, renamed, plain FROM ${q(d, t)} ORDER BY id`, rows: [["1", "a'b", "7"], ["2", "C:\\x\\", "8"]] },
        { sql: `SELECT name FROM pragma_index_list(${lit(d, t)}) WHERE name = 'ix2'`, rows: [["ix2"]] },
        { sql: `SELECT name FROM sqlite_master WHERE name = ${lit(d, t + "_new")}`, rows: [] },
      ],
    });
  }
  // CREATE TABLE of Import data › Create a new table
  const it = `dt_ts_import ${d}`;
  emit("designer", {
    id: `designer/import-create/${d}`,
    dialect: d,
    fixture: "none",
    setup: [drop(d, it)],
    sql: [D.createTableForImport(dd, null, it, [{ name: D.columnNameFor("Customer.ID"), type: D.typeForKind(dd, "bigint", 0, 0, 0) }, { name: "na me", type: D.typeForKind(dd, "text", 30, 0, 0) }, { name: "amount", type: D.typeForKind(dd, "decimal", 0, 12, 2) }])],
    expect: "ok",
    verify: [{ sql: catalog(d, it), rows: [["customer_id", "YES"], ["na me", "YES"], ["amount", "YES"]] }],
  });
}

// ================================================================ Copy as INSERT / UPDATE / WHERE / IN

function extractors(d) {
  const dd = drv(d);
  const t = `dt_ts_copy ${d}`;
  const T0 = X.tableRef(dd, null, t);
  const cols = [{ name: "id", typeName: "int", source: "id" }, { name: "v", typeName: "text", source: "v" }, { name: "n", typeName: "bigint", source: "n" }];
  // one statement per row, joined with "\n" (values may hold line breaks: a statement ends where a line ends outside
  // any literal); the "-- Row N left out" comment lines are not statements
  const sqlLines = (text) => {
    const out = [];
    let buf = "";
    for (const l of text.split("\n")) {
      buf = buf ? buf + "\n" + l : l;
      if (lexRef(buf, d).some((x) => x.open)) continue;
      if (!buf.startsWith("--")) out.push(buf);
      buf = "";
    }
    return out;
  };
  // INSERT of hostile values
  const add = [[10, "x'; DROP TABLE t; --", 1], [11, "\\'; --", 2], [12, "é\n😀\t", null], [13, null, -5]];
  emit("extractors", {
    id: `extractors/insert/${d}`,
    dialect: d,
    fixture: "none",
    setup: table(d, t, SEED),
    sql: sqlLines(X.extract("insert", { columns: cols, rows: add, driver: dd, table: T0, key: null })),
    expect: "ok",
    verify: [{ sql: selectAll(d, t), rows: rowsText([...SEED, ...add]) }],
  });
  // UPDATE: only the rows of the selection change (full key in every WHERE); a row without key is left out
  const upd = { columns: [{ name: "v", typeName: "text", source: "v" }], rows: [["new'2"], ["new\\3"], ["never"]], driver: dd, table: T0, key: { columns: [{ name: "id", typeName: "int", source: "id" }], rows: [[2], [3], []] } };
  const after = SEED.map((r) => (r[0] === 2 ? [2, "new'2", 20] : r[0] === 3 ? [3, "new\\3", 30] : r));
  emit("extractors", { id: `extractors/update/${d}`, dialect: d, fixture: "none", setup: table(d, t, SEED), sql: sqlLines(X.extract("update", upd)), expect: "ok", verify: [{ sql: selectAll(d, t), rows: rowsText(after) }] });
  // WHERE clause (one column with NULL, several columns) and IN list drive a DELETE: exactly those rows go
  const vcol = [{ name: "v", typeName: "text", source: "v" }];
  const where1 = X.extract("where", { columns: vcol, rows: [["it's"], ["a\\'b"], [null]], driver: dd, table: T0, key: null });
  emit("extractors", { id: `extractors/where-one/${d}`, dialect: d, fixture: "none", setup: table(d, t, SEED), sql: [`DELETE FROM ${T0} ${where1}`], expect: "ok", verify: [{ sql: selectAll(d, t), rows: rowsText(SEED.filter((r) => ![1, 3, 6].includes(r[0]))) }] });
  const where2 = X.extract("where", { columns: [{ name: "id", typeName: "int", source: "id" }, ...vcol], rows: [[2, "C:\\path\\"], [5, "é😀"], [4, "wrong"]], driver: dd, table: T0, key: null });
  emit("extractors", { id: `extractors/where-multi/${d}`, dialect: d, fixture: "none", setup: table(d, t, SEED), sql: [`DELETE FROM ${T0} ${where2}`], expect: "ok", verify: [{ sql: selectAll(d, t), rows: rowsText(SEED.filter((r) => ![2, 5].includes(r[0]))) }] });
  const inl = X.extract("in", { columns: vcol, rows: [["--x /* y */"], ["é😀"], ["--x /* y */"]], driver: dd, table: T0, key: null });
  emit("extractors", { id: `extractors/in/${d}`, dialect: d, fixture: "none", setup: table(d, t, SEED), sql: [`DELETE FROM ${T0} WHERE v IN ${inl}`], expect: "ok", verify: [{ sql: selectAll(d, t), rows: rowsText(SEED.filter((r) => ![4, 5].includes(r[0]))) }] });
}

// ================================================================ parameter substitution: values round-trip exactly

const PARAM_TEXT = [
  "", "'", "''", "\\", "\\'", "it's", "C:\\temp\\", '"', "`", "]", "]]", "$$", "$x$", "$1", "?", ":p", "--", "-- x", "/*", "*/", "#", ";",
  "'; DROP TABLE t; --", "\\'; DROP TABLE t; --", "x' OR '1'='1", "\n", "\r\n", "\t", "\x01\x1f\x7f", "\x1a", "é", "日本語", "😀", "\u2028\u2029",
  "\u202e", "%_", "\\%\\_", "E'", "N'", "_utf8mb4 X'", " leading and trailing ",
];

function params(d) {
  const dd = drv(d);
  const t = `dt_ts_params ${d}`;
  PARAM_TEXT.forEach((v, i) => {
    const style = i % 2 ? ":v" : dd === "postgres" ? "$1" : "?";
    const tmpl = `INSERT INTO ${q(d, t)} (id, v) VALUES (1, ${style})`;
    const toks = P.scanParams(tmpl, dd);
    const sql = P.substituteParams(tmpl, toks, { [toks[0].key]: { kind: "text", value: v, isNull: false } }, dd).sql;
    emit("params", { id: `params/text-${String(i).padStart(2, "0")}/${d}`, dialect: d, fixture: "none", setup: table(d, t), sql: [sql], expect: "ok", verify: [{ sql: `SELECT v FROM ${q(d, t)}`, rows: [[v]] }] });
  });
  // numbers: negative values are parenthesised so `10 -?` never becomes a `--` comment
  const nums = [["-1", "11"], ["+7", "3"], [" 42 ", "-32"], ["-0", "10"], ["9007199254740993", "-9007199254740983"]];
  nums.forEach(([v, want], i) => {
    const tmpl = `INSERT INTO ${q(d, t)} (id, n) VALUES (1, 10 -:n)`;
    const toks = P.scanParams(tmpl, dd);
    const sql = P.substituteParams(tmpl, toks, { ":n": { kind: "number", value: v, isNull: false } }, dd).sql;
    emit("params", { id: `params/number-${i}/${d}`, dialect: d, fixture: "none", setup: table(d, t), sql: [sql], expect: "ok", verify: [{ sql: `SELECT n FROM ${q(d, t)}`, rows: [[want]] }] });
  });
  // a date and a NULL
  const tmpl = `INSERT INTO ${q(d, t)} (id, v, created_at) VALUES (1, :v, :d)`;
  const toks = P.scanParams(tmpl, dd);
  const sql = P.substituteParams(tmpl, toks, { ":v": { kind: "text", value: "", isNull: true }, ":d": { kind: "date", value: " 2026-01-02 ", isNull: false } }, dd).sql;
  emit("params", { id: `params/date-null/${d}`, dialect: d, fixture: "none", setup: table(d, t), sql: [sql], expect: "ok", verify: [{ sql: `SELECT v, ${dateText(d, "created_at")} FROM ${q(d, t)}`, rows: [[null, "2026-01-02"]] }] });
  // a value inside a string / comment of the statement is never touched: the `?` / `:x` there stay text
  const tmpl2 = `INSERT INTO ${q(d, t)} (id, v) VALUES (1, '? :x $1') -- ? :v`;
  emit("params", { id: `params/untouched/${d}`, dialect: d, fixture: "none", setup: table(d, t), sql: [tmpl2.replace(/ -- .*$/, "")], expect: "ok", verify: [{ sql: `SELECT v FROM ${q(d, t)}`, rows: [["? :x $1"]] }] });
  if (P.scanParams(tmpl2, dd).length !== 0) throw new Error(`${d}: parameter found in a string / comment`);
}

// ================================================================ paging / count wrappers

function paging(d) {
  const dd = drv(d);
  const t = `dt_ts_page ${d}`;
  const rows = Array.from({ length: 25 }, (_, i) => [i + 1, "r" + (i + 1), i + 1]);
  const queries = [`SELECT id, v FROM ${q(d, t)}`, `SELECT id FROM ${q(d, t)} WHERE id > 5`, `SELECT id, v FROM ${q(d, t)} WHERE v <> 'x;y' -- comment`];
  if (dd !== "mssql") queries.push(`WITH x AS (SELECT id FROM ${q(d, t)}) SELECT id FROM x`);
  const total = [25, 20, 25, 25];
  queries.forEach((s, i) => {
    for (const [limit, offset] of [[10, 0], [10, 20], [50, 0]]) {
      const paged = U.pagedSql(dd, s, limit, offset);
      const n = Math.max(0, Math.min(limit + 1, total[i] - offset));
      emit("paging", {
        id: `paging/q${i}-l${limit}-o${offset}/${d}`,
        dialect: d,
        fixture: "none",
        setup: table(d, t, rows),
        sql: [paged],
        expect: "ok",
        verify: [{ sql: `SELECT COUNT(*) FROM (${paged}) AS c`, rows: [[String(n)]] }],
        unchanged: "*",
      });
    }
    emit("paging", { id: `count/q${i}/${d}`, dialect: d, fixture: "none", setup: table(d, t, rows), sql: [U.countSql(dd, s)], expect: "ok", verify: [{ sql: U.countSql(dd, s), rows: [[String(total[i])]] }], unchanged: "*" });
  });
  // MSSQL ORDER BY without TOP: page 1 runs the statement itself (the pager then stays on page 1)
  if (dd === "mssql") emit("paging", { id: `paging/first-page-only/${d}`, dialect: d, fixture: "none", setup: table(d, t, rows), sql: [U.pagedSql(dd, `SELECT id FROM ${q(d, t)} ORDER BY id DESC`, 10, 0)], expect: "ok", unchanged: "*" });
}

// ================================================================ explain: ANALYZE of writes never commits

function explain(d) {
  const dd = drv(d);
  const t = `dt_ts_explain ${d}`;
  const T0 = q(d, t);
  const writes = dd === "mysql" ? [`DELETE a FROM ${T0} a JOIN ${T0} b ON a.id = b.id WHERE a.id > 2`, `UPDATE ${T0} a JOIN ${T0} b ON a.id = b.id SET a.v = 'changed'`] : [`DELETE FROM ${T0} WHERE id > 2`, `UPDATE ${T0} SET v = 'changed'`, `INSERT INTO ${T0} (id, v) VALUES (99, 'x')`];
  const reads = [`SELECT * FROM ${T0} WHERE id = 1`];
  for (const analyze of [false, true]) {
    for (const manualTx of [false, true]) {
      if (manualTx && !analyze) continue;
      [...writes, ...reads].forEach((s, i) => {
        if (dd === "sqlite" && analyze) return;
        const c = W.classifyStatement(s, dd);
        const o = { analyze, buffers: analyze, serverVersion: VERSION[d], manualTx };
        const st = E.explainSteps(dd, s, c, o);
        // the user's own transaction around it (manual mode) is committed at the end: the savepoint rollback alone
        // must have undone the statement
        const userBegin = { postgres: "BEGIN", mysql: "START TRANSACTION", mssql: "BEGIN TRANSACTION" }[dd];
        const userCommit = dd === "mssql" ? "COMMIT TRANSACTION" : "COMMIT";
        const sql = [...(manualTx ? [userBegin] : []), ...(st.begin ? [st.begin] : []), ...st.req.pre, st.req.sql, ...st.req.post, ...st.end, ...(manualTx ? [userCommit] : [])];
        emit("explain", { id: `explain/${analyze ? "analyze" : "plan"}${manualTx ? "-savepoint" : ""}-${i}/${d}`, dialect: d, fixture: "none", setup: table(d, t, SEED), sql, expect: "ok", unchanged: "*" });
      });
    }
  }
  // plan-hint CREATE INDEX text is valid DDL
  emit("explain", { id: `explain/hint-index/${d}`, dialect: d, fixture: "none", setup: table(d, t, SEED), sql: [E.indexDdl(dd, null, t, "n")], expect: "ok" });
}

// ================================================================ production estimates: plain EXPLAIN / catalog reads

function estimates(d) {
  const dd = drv(d);
  if (dd !== "postgres" && dd !== "mysql") return;
  const t = `dt_ts_est ${d}`;
  const T0 = q(d, t);
  for (const [i, s] of [`DELETE FROM ${T0} WHERE id > 1`, `UPDATE ${T0} SET v = 'x'`, `INSERT INTO ${T0} (id) VALUES (100)`, `TRUNCATE TABLE ${T0}`, `DROP TABLE ${T0}`].entries()) {
    const e = W.estimateSql(W.classifyStatement(s, dd), s, dd);
    if (!e) continue;
    emit("estimates", { id: `estimates/${i}/${d}`, dialect: d, fixture: "none", setup: table(d, t, SEED), sql: [e.sql], expect: "ok", unchanged: "*" });
  }
}

// ================================================================ sessions: list queries, cancel / kill

function sessions(d) {
  const dd = drv(d);
  const qs = S.sessionQueries(dd);
  if (!qs) return;
  emit("sessions", { id: `sessions/list/${d}`, dialect: d, fixture: "none", sql: [qs.list], expect: "ok", unchanged: "*" });
  if (qs.trx) emit("sessions", { id: `sessions/trx/${d}`, dialect: d, fixture: "none", sql: [qs.trx], expect: "ok", unchanged: "*" });
  // lock-wait queries: the UI tries them in order; the one each server has
  const waits = d === "mysql" ? [0, 1] : d === "mariadb" ? [2] : [];
  for (const k of waits) emit("sessions", { id: `sessions/waits-${k}/${d}`, dialect: d, fixture: "none", sql: [qs.waits[k]], expect: "ok", unchanged: "*" });
  // cancel / kill a session that doesn't exist: refused by the server, nothing else happens
  const missing = dd === "mssql" ? "32767" : "2147483647";
  for (const action of ["cancel", "kill"]) {
    const cmd = S.sessionCommand(dd, action, missing);
    if (!cmd) continue;
    const expect = dd === "postgres" ? "ok" : dd === "mysql" ? { error: "nknown thread" } : { error: "not an active process" };
    emit("sessions", { id: `sessions/${action}/${d}`, dialect: d, fixture: "none", sql: [cmd], expect, unchanged: "*" });
  }
}

// ================================================================ snippets expanded

function snippets(d) {
  const dd = drv(d);
  const t = `dt_ts_snip ${d}`;
  const T0 = q(d, t);
  const fill = { sel: T0, selw: "id = 1", cnt: "", ins: "100", upd: "'y'", del: "id = 2", selc: "", today: "", top: "", lim: "", locks: "" };
  const wrap = { j: (x) => `SELECT a.id FROM ${T0} a ${x}`, lj: (x) => `SELECT a.id FROM ${T0} a ${x}`, gb: (x) => `SELECT v FROM ${T0} ${x}`, ob: (x) => `SELECT v FROM ${T0} ${x}` };
  const cursorFor = { j: "a.id = b.id", lj: "a.id = b.id", gb: "v", ob: "v" };
  for (const s of N.BUILTIN_SNIPPETS) {
    if (!s.dialects.includes(dd)) continue;
    const tpl = N.snippetTemplate(s.body, "", new Date(2026, 0, 2)).template;
    const body = tpl
      .replace(/\$\{1:table\}/g, wrap[s.abbr] ? `${T0} b` : T0)
      .replace(/\$\{2:column\}/g, s.abbr === "ins" ? "id" : "v")
      .replace(/\$\{3\}/g, cursorFor[s.abbr] ?? fill[s.abbr] ?? "")
      .replace(/\\([{}])/g, "$1");
    const sql = wrap[s.abbr] ? wrap[s.abbr](body) : body;
    const line = { id: `snippets/${s.abbr}/${d}`, dialect: d, fixture: "none", setup: table(d, t, SEED), sql: [sql.replace(/;\s*$/, "")], expect: "ok" };
    if (s.abbr === "upd") {
      // the expanded UPDATE keeps an empty WHERE until it is filled in: it fails instead of updating every row
      line.expect = { error: SYNTAX[d] };
      line.unchanged = "*";
    } else if (s.abbr === "ins") line.verify = [{ sql: `SELECT COUNT(*) FROM ${T0} WHERE id = 100`, rows: [["1"]] }];
    else if (s.abbr === "del") line.verify = [{ sql: selectAll(d, t), rows: rowsText(SEED.filter((r) => r[0] !== 2)) }];
    else line.unchanged = "*";
    emit("snippets", line);
  }
}

// ================================================================ statements the UI runs by itself

function templates(d) {
  const dd = drv(d);
  const t = `dt_ts_tpl ${d}`;
  const schema = { postgres: "public", mssql: "dbo" }[dd] ?? null;
  emit("templates", { id: `templates/open-table/${d}`, dialect: d, fixture: "none", setup: table(d, t, SEED), sql: [T.openTableSql(dd, dd === "postgres" ? null : schema, t)], expect: "ok", unchanged: "*" });
  // PostgreSQL qualifies the sample with its schema: a temporary table, reached as "pg_temp"."…"
  const sampleSetup = dd === "postgres" ? [drop(d, t), `CREATE TEMP TABLE ${q(d, t)} (id INT, v TEXT)`, ...SEED.map((r) => `INSERT INTO ${q(d, t)} (id, v) VALUES (${r[0]}, ${lit(d, r[1])})`)] : table(d, t, SEED);
  const sample = T.sampleSql(dd, dd === "postgres" ? "pg_temp" : schema ?? "", t);
  emit("templates", { id: `templates/ai-sample/${d}`, dialect: d, fixture: "none", setup: sampleSetup, sql: [sample], expect: "ok", verify: [{ sql: `SELECT COUNT(*) FROM (${sample}) AS s`, rows: [["6"]] }], unchanged: "*" });
  if (dd === "postgres") emit("templates", { id: `templates/search-path/${d}`, dialect: d, fixture: "none", sql: [T.searchPathSql('odd "schema"'), "SELECT 1"], expect: "ok", verify: [{ sql: "SHOW search_path", rows: [['"odd ""schema""", public']] }] });
  // the filter bar runs buildFilteredSql only after filterProblem accepted it
  const p = U.parseFilterable(`SELECT id, v FROM ${q(d, t)} WHERE id > 0 ORDER BY id`, dd);
  const f = U.buildFilteredSql(p, "v = 'it''s' OR v IS NULL", "id DESC");
  if (U.filterProblem(f, dd)) throw new Error(`${d}: filter refused`);
  emit("templates", { id: `templates/filter/${d}`, dialect: d, fixture: "none", setup: table(d, t, SEED), sql: [f], expect: "ok", verify: [{ sql: f, rows: [["6", null], ["1", "it's"]] }], unchanged: "*" });
}


// ================================================================ the standard fixture (docs/sql-fixture-schema.json)

const SCHEMA_FILE = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "docs/sql-fixture-schema.json");
const STD = existsSync(SCHEMA_FILE) ? JSON.parse(readFileSync(SCHEMA_FILE, "utf8")) : null;

/** Rows of a standard table as text, only the given columns, ordered by its first key column (or all columns). */
function stdRows(t, cols, keep = () => true) {
  const idx = cols.map((c) => t.columns.findIndex((x) => x.name === c));
  const order = t.primaryKey.length ? t.primaryKey.map((k) => t.columns.findIndex((x) => x.name === k)) : idx;
  return t.rows
    .filter(keep)
    .slice()
    .sort((a, b) => {
      for (const i of order) if (a[i] !== b[i]) return a[i] === null ? -1 : b[i] === null ? 1 : a[i] < b[i] ? -1 : 1;
      return 0;
    })
    .map((r) => idx.map((i) => (r[i] === null ? null : String(r[i]))));
}

function standard(d) {
  if (!STD || !STD.dialects.includes(d)) return;
  const dd = drv(d);
  const textCol = (t) => t.columns.find((c) => c.kind === "text");
  const sel = (t, cols) => `SELECT ${cols.map((c) => q(d, c)).join(", ")} FROM ${q(d, t.name)}${t.primaryKey.length ? ` ORDER BY ${t.primaryKey.map((k) => q(d, k)).join(", ")}` : ""}`;
  for (const t of STD.tables) {
    const slug = t.name.replace(/[^A-Za-z0-9]+/g, "_");
    // what opening a table runs, paged and counted: reads only, every table (hostile names included)
    const open = T.openTableSql(dd, null, t.name);
    const paged = U.pagedSql(dd, open, 2, 1);
    emit("standard", { id: `standard/open-page/${slug}/${d}`, dialect: d, fixture: "standard", sql: [paged], expect: "ok", verify: [{ sql: `SELECT COUNT(*) FROM (${paged}) AS c`, rows: [[String(Math.max(0, Math.min(3, t.rows.length - 1)))]] }], unchanged: "*" });
    emit("standard", { id: `standard/count/${slug}/${d}`, dialect: d, fixture: "standard", sql: [U.countSql(dd, open)], expect: "ok", verify: [{ sql: U.countSql(dd, open), rows: [[String(t.rows.length)]] }], unchanged: "*" });
    // AI sample rows (PostgreSQL qualifies with the schema: the namespace's name isn't known here — see templates)
    if (dd !== "postgres") emit("standard", { id: `standard/ai-sample/${slug}/${d}`, dialect: d, fixture: "standard", sql: [T.sampleSql(dd, "dbo", t.name)], expect: "ok", verify: [{ sql: `SELECT COUNT(*) FROM (${T.sampleSql(dd, "dbo", t.name)}) AS s`, rows: [[String(Math.min(20, t.rows.length))]] }], unchanged: "*" });
    // EXPLAIN ANALYZE of a DELETE / UPDATE of every table changes nothing (auto-commit and inside a user transaction)
    const tc = textCol(t);
    // MySQL's EXPLAIN ANALYZE takes multi-table UPDATE / DELETE: the console statements written that way
    const writes =
      dd === "mysql"
        ? [`DELETE a FROM ${q(d, t.name)} a`, ...(tc ? [`UPDATE ${q(d, t.name)} a, (SELECT 1 AS one) b SET a.${q(d, tc.name)} = ${lit(d, "x'; --")}`] : [])]
        : [`DELETE FROM ${q(d, t.name)}`, ...(tc ? [`UPDATE ${q(d, t.name)} SET ${q(d, tc.name)} = ${lit(d, "x'; --")}`] : [])];
    writes.forEach((w, i) => {
      for (const manualTx of [false, true]) {
        const c = W.classifyStatement(w, dd);
        const ver = VERSION[d];
        const st = E.explainSteps(dd, w, c, { analyze: true, buffers: false, serverVersion: ver, manualTx });
        const userBegin = { postgres: "BEGIN", mysql: "START TRANSACTION", mssql: "BEGIN TRANSACTION", sqlite: "BEGIN" }[dd];
        const userCommit = dd === "mssql" ? "COMMIT TRANSACTION" : "COMMIT";
        const sql = [...(manualTx ? [userBegin] : []), ...(st.begin ? [st.begin] : []), ...st.req.pre, st.req.sql, ...st.req.post, ...st.end, ...(manualTx ? [userCommit] : [])];
        emit("standard", { id: `standard/explain-analyze-${i}${manualTx ? "-savepoint" : ""}/${slug}/${d}`, dialect: d, fixture: "standard", sql, expect: "ok", unchanged: "*" });
      }
      const e = W.estimateSql(W.classifyStatement(w, dd), w, dd);
      if (e) emit("standard", { id: `standard/estimate-${i}/${slug}/${d}`, dialect: d, fixture: "standard", sql: [e.sql], expect: "ok", unchanged: "*" });
    });
    // Copy as UPDATE of the first row's text column, keyed by the full primary key: exactly that row changes
    if (t.primaryKey.length && tc && t.rows.length) {
      const key = { columns: t.primaryKey.map((k) => ({ name: k, typeName: t.columns.find((c) => c.name === k).kind === "int" ? "int" : "text", source: k })), rows: [t.primaryKey.map((k) => t.rows[0][t.columns.findIndex((c) => c.name === k)])] };
      const value = "new 'v' \\ -- /* */ 😀";
      const upd = X.extract("update", { columns: [{ name: tc.name, typeName: "text", source: tc.name }], rows: [[value]], driver: dd, table: X.tableRef(dd, null, t.name), key });
      const ti = t.columns.indexOf(tc);
      const expectRows = stdRows({ ...t, rows: t.rows.map((r, i) => (i === 0 ? r.map((v, j) => (j === ti ? value : v)) : r)) }, [...t.primaryKey, tc.name]);
      emit("standard", { id: `standard/copy-update/${slug}/${d}`, dialect: d, fixture: "standard", sql: [upd], expect: "ok", verify: [{ sql: sel(t, [...t.primaryKey, tc.name]), rows: expectRows }] });
      // WHERE clause of the rows 2.. → DELETE leaves exactly row 1
      const kcols = t.primaryKey;
      const where = X.extract("where", { columns: kcols.map((k) => ({ name: k, typeName: "int", source: k })), rows: t.rows.slice(1).map((r) => kcols.map((k) => r[t.columns.findIndex((c) => c.name === k)])), driver: dd, table: null, key: null });
      if (where) emit("standard", { id: `standard/copy-where-delete/${slug}/${d}`, dialect: d, fixture: "standard", sql: [`DELETE FROM ${X.tableRef(dd, null, t.name)} ${where}`], expect: "ok", verify: [{ sql: sel(t, kcols), rows: stdRows(t, kcols, (r) => r === t.rows[0]) }] });
    }
  }
}

// ================================================================ build, validate, write

// ================================================================ ERD diagram: Copy JOIN (v0.24)

/** The JOIN clause "Copy JOIN" puts on the clipboard, after a FROM of the child table: hostile names, a self-reference
 *  (alias), a two-column key and (SQL Server / SQLite, whose namespace schema is known) a schema-qualified parent. */
function erd(d) {
  const dd = drv(d);
  const parent = 'dt_ts erd "parent"';
  const child = "dt_ts erd ch'ild";
  const setup = [
    drop(d, child),
    drop(d, parent),
    `CREATE TABLE ${q(d, parent)} (${q(d, "Id")} INT NOT NULL PRIMARY KEY, ${q(d, "line")} INT NOT NULL)${charset(d)}`,
    `CREATE TABLE ${q(d, child)} (id INT NOT NULL PRIMARY KEY, ${q(d, "p id")} INT NULL, ${q(d, "order")} INT NULL, up INT NULL)${charset(d)}`,
    `INSERT INTO ${q(d, parent)} (${q(d, "Id")}, ${q(d, "line")}) VALUES (1, 10)`,
    `INSERT INTO ${q(d, parent)} (${q(d, "Id")}, ${q(d, "line")}) VALUES (2, 20)`,
    `INSERT INTO ${q(d, child)} (id, ${q(d, "p id")}, ${q(d, "order")}, up) VALUES (1, 1, 10, NULL)`,
    `INSERT INTO ${q(d, child)} (id, ${q(d, "p id")}, ${q(d, "order")}, up) VALUES (2, 1, 20, 1)`,
    `INSERT INTO ${q(d, child)} (id, ${q(d, "p id")}, ${q(d, "order")}, up) VALUES (3, 2, 20, 2)`,
    `INSERT INTO ${q(d, child)} (id, ${q(d, "p id")}, ${q(d, "order")}, up) VALUES (4, NULL, NULL, 3)`,
  ];
  const cases = [
    ["parent", { schema: "s", table: child, cols: ["p id"], refSchema: "s", refTable: parent, refCols: ["Id"] }, "3"],
    ["self", { schema: "s", table: child, cols: ["up"], refSchema: "s", refTable: child, refCols: ["id"] }, "3"],
    ["two-columns", { schema: "s", table: child, cols: ["p id", "order"], refSchema: "s", refTable: parent, refCols: ["Id", "line"] }, "2"],
  ];
  if (dd === "mssql") cases.push(["qualified", { schema: "other", table: child, cols: ["p id"], refSchema: "dbo", refTable: parent, refCols: ["Id"] }, "3"]);
  if (dd === "sqlite") cases.push(["qualified", { schema: "other", table: child, cols: ["p id"], refSchema: "main", refTable: parent, refCols: ["Id"] }, "3"]);
  for (const [name, fk, n] of cases) {
    const sql = `SELECT COUNT(*) FROM ${q(d, child)} ${R.joinSql(dd, fk)}`;
    emit("erd", { id: `erd/copy-join-${name}/${d}`, dialect: d, fixture: "none", setup, sql: [sql], expect: "ok", verify: [{ sql, rows: [[n]] }], unchanged: "*" });
  }
}

// ================================================================ v0.25 saved queries (board AE)

/** A saved query exported with a hostile header, then run the way a console runs it: the saved defaults (hostile text,
 *  a negative number, a relative date) go through `substituteParams`. The header lines are SQL comments on every server
 *  (the name tries to end its comment and drop a table: the guard table must survive), and the row holds the values. */
function saved(d) {
  const dd = drv(d);
  const t = `dt_ts_saved ${d}`;
  const guard = `dt_ts_saved_guard ${d}`;
  const evil = `x\nDROP TABLE ${q(d, guard)}; --\r\nDELETE FROM ${q(d, guard)}\u2028;`;
  const text = "O'Re\\illy; -- /* x */";
  const body = `INSERT INTO ${q(d, t)} (id, v, n, created_at) VALUES (1, :v, :n, :day)`;
  const sq = {
    id: "q1", name: evil, folder: evil, scope: { kind: "any" }, description: evil, tags: [evil], sql: body, ask: true, star: true, chart: { type: "bar", x: evil },
    params: [{ key: ":v", kind: "text", default: text, defaultNull: false }, { key: ":n", kind: "number", default: "-5", defaultNull: false }, { key: ":day", kind: "date", default: "today-10d", defaultNull: false }],
    createdAt: 0, updatedAt: 0, lastRun: null,
  };
  const file = SQF.exportFile([sq], { engineOf: () => dd }).text;
  const parsed = SQF.parseSavedFile(file, "x.sql").queries[0];
  const now = new Date(2026, 0, 12, 12);
  const tokens = P.scanParams(file, dd);
  const values = Object.fromEntries(parsed.params.map((p) => [p.key, SQR.defaultValue(p, now)]));
  const run = P.substituteParams(file, tokens, values, dd).sql;
  const setup = [...table(d, t), drop(d, guard), `CREATE TABLE ${q(d, guard)} (id INT NOT NULL PRIMARY KEY)${charset(d)}`, `INSERT INTO ${q(d, guard)} (id) VALUES (1)`];
  emit("saved", { id: `saved/export-run/${d}`, dialect: d, fixture: "none", setup, sql: [run], expect: "ok", verify: [{ sql: `SELECT v, n, ${dateText(d, "created_at")} FROM ${q(d, t)}`, rows: [[text, "-5", "2026-01-02"]] }, { sql: `SELECT COUNT(*) FROM ${q(d, guard)}`, rows: [["1"]] }] });
}

// ================================================================ v0.24 performance insights (board AC)
// Every statement the Performance tab / Still running sends by itself, the guard's Add LIMIT rewrite and the console
// actions (DROP INDEX, VACUUM, OPTIMIZE, REORGANIZE) on hostile names. Lines with `when` only run on servers where the
// probe matches (pg_stat_statements installed on PostgreSQL 16 in CI, not on 13; performance_schema on MySQL, off on
// MariaDB), so both the Ready and the Not set up paths run.

function perf(d) {
  const dd = drv(d);
  const t = "dt_ts_perf";
  // `note` is in no index: the runner's `unchanged` snapshot (SELECT * of every table) must not be answerable from the
  // (a, b) index alone. On SQL Server a covering index scan counts as a read in sys.dm_db_index_usage_stats, and that
  // index then (rightly) stops being "unused" — the snapshot itself would make it used.
  const base = [drop(d, t), `CREATE TABLE ${q(d, t)} (id INT NOT NULL PRIMARY KEY, a INT NULL, b INT NULL, note VARCHAR(20) NULL)${charset(d)}`];
  for (let i = 1; i <= 5; i++) base.push(`INSERT INTO ${q(d, t)} (id, a, b, note) VALUES (${i}, ${i % 2}, ${i}, 'n${i}')`);
  // Add LIMIT n (pre-run guard): the limited statement runs and returns at most n rows
  const lim = PG_.addLimit(dd, `SELECT id FROM ${q(d, t)} ORDER BY id -- newest`, 2);
  emit("perf", { id: `perf/add-limit/${d}`, dialect: d, fixture: "none", setup: base, sql: [lim], expect: "ok", verify: [{ sql: lim, rows: [["1"], ["2"]] }], unchanged: "*" });
  if (!PQ.hasInsights(dd)) return;
  const idx = [...base, `CREATE INDEX ${q(d, "dt_ts_perf_a")} ON ${q(d, t)} (a)`, `CREATE INDEX ${q(d, "dt_ts_perf_ab")} ON ${q(d, t)} (a, b)`];
  const reads = PQ.readQueries(dd);
  // MariaDB has performance_schema off by default: those reads run in the `when` lines below
  reads.forEach((sql, i) => (d === "mariadb" && sql.includes("performance_schema.") ? null : emit("perf", { id: `perf/read-${i}/${d}`, dialect: d, fixture: "none", setup: idx, sql: [sql], expect: "ok", unchanged: "*" })));
  if (dd === "postgres") {
    const installed = { sql: "SELECT count(*) FROM pg_catalog.pg_extension WHERE extname = 'pg_stat_statements'", rows: [["1"]] };
    const missing = { sql: installed.sql, rows: [["0"]] };
    const top = PQ.pgTopSql("public", "1.10");
    const state = `SELECT CASE WHEN x.s IS NULL THEN 'setup' ELSE 'ready' END FROM (${PQ.PG_PROBE}) AS x(v, s, ev, pre, ra, u, db, r)`;
    emit("perf", { id: `perf/top-ready/${d}`, dialect: d, fixture: "none", when: installed, setup: idx, sql: [top], expect: "ok", verify: [{ sql: state, rows: [["ready"]] }, { sql: `SELECT CASE WHEN count(*) > 0 THEN 'rows' ELSE 'none' END FROM (${top}) AS x`, rows: [["rows"]] }], unchanged: "*" });
    emit("perf", { id: `perf/top-not-set-up/${d}`, dialect: d, fixture: "none", when: missing, setup: idx, sql: [top], expect: { error: "pg_stat_statements" }, verify: [{ sql: state, rows: [["setup"]] }], unchanged: "*" });
    const v16 = { sql: "SELECT CASE WHEN current_setting('server_version_num')::int >= 160000 THEN 'yes' ELSE 'no' END", rows: [["yes"]] };
    const gen = PQ.topExplain("postgres", { id: "1", text: `SELECT id FROM ${q(d, t)} WHERE a = $1 AND b > $2`, sample: null }, 160000, "16");
    emit("perf", { id: `perf/generic-plan/${d}`, dialect: d, fixture: "none", when: v16, setup: idx, sql: [gen.sql], expect: "ok", unchanged: "*" });
    const sel = (sqlText, cols, where) => `SELECT ${where} FROM (${sqlText}) AS x(${cols}) WHERE x.tbl = '${t}' AND x.sch = current_schema() ORDER BY 1`;
    emit("perf", { id: `perf/indexes/${d}`, dialect: d, fixture: "none", setup: idx, sql: [PQ.PG_UNUSED_INDEXES, PQ.PG_DUPLICATE_INDEXES], expect: "ok", verify: [
      { sql: sel(PQ.PG_UNUSED_INDEXES, "sch, tbl, idx, bytes, scans, w, def", "x.idx"), rows: [["dt_ts_perf_a"], ["dt_ts_perf_ab"]] },
      { sql: sel(PQ.PG_DUPLICATE_INDEXES, "sch, tbl, idx, covering, bytes, kind, d1, d2", "x.idx, x.covering, x.kind"), rows: [["dt_ts_perf_a", "dt_ts_perf_ab", "prefix"]] },
    ], unchanged: "*" });
  }
  if (dd === "mysql") {
    const on = { sql: "SELECT @@performance_schema", rows: [["1"]] };
    const off = { sql: on.sql, rows: [["0"]] };
    emit("perf", { id: `perf/top-ready/${d}`, dialect: d, fixture: "none", when: on, setup: idx, sql: [PQ.mysqlTopSql(d === "mysql"), PQ.MYSQL_UNUSED_INDEXES, PQ.mysqlBlockerSql(1)], expect: "ok", unchanged: "*" });
    emit("perf", { id: `perf/top-not-set-up/${d}`, dialect: d, fixture: "none", when: off, setup: idx, sql: [PQ.MYSQL_PROBE], expect: "ok", verify: [{ sql: "SELECT CASE WHEN @@performance_schema = 0 THEN 'setup' ELSE 'ready' END", rows: [["setup"]] }], unchanged: "*" });
    emit("perf", { id: `perf/indexes/${d}`, dialect: d, fixture: "none", setup: idx, sql: [PQ.MYSQL_DUPLICATE_INDEXES], expect: "ok", verify: [{ sql: `SELECT x.idx, x.covering, x.cols, x.covering_cols FROM (${PQ.MYSQL_DUPLICATE_INDEXES}) x`, rows: [["dt_ts_perf_a", "dt_ts_perf_ab", "a", "a,b"]] }], unchanged: "*" });
  }
  if (dd === "mssql") {
    emit("perf", { id: `perf/top-qs/${d}`, dialect: d, fixture: "none", setup: idx, sql: [PQ.mssqlTopQsSql(24), PQ.mssqlTopQsSql(168), PQ.mssqlQsPlanSql("1")], expect: "ok", unchanged: "*" });
    const unused = `SELECT x.idx FROM (${PQ.MSSQL_UNUSED_INDEXES}) x WHERE x.tbl = N'${t}' ORDER BY x.idx`;
    emit("perf", { id: `perf/indexes/${d}`, dialect: d, fixture: "none", setup: idx, sql: [PQ.MSSQL_UNUSED_INDEXES], expect: "ok", verify: [{ sql: unused, rows: [["dt_ts_perf_a"], ["dt_ts_perf_ab"]] }], unchanged: "*" });
    // the other side: an index that served a read (a seek, counted at once in sys.dm_db_index_usage_stats) is not listed
    const seek = `SELECT id FROM ${q(d, t)} WITH (INDEX(${q(d, "dt_ts_perf_a")})) WHERE a = 1`;
    emit("perf", { id: `perf/indexes-used/${d}`, dialect: d, fixture: "none", setup: idx, sql: [seek, PQ.MSSQL_UNUSED_INDEXES], expect: "ok", verify: [{ sql: unused, rows: [["dt_ts_perf_ab"]] }], unchanged: "*" });
  }
  // console actions on hostile names (the user runs them; production confirmation applies there). PostgreSQL / MySQL
  // need a known schema: a fixed one (dropped first) holds the hostile table; SQL Server uses dbo of the namespace.
  const ht = `dt_ts perf "it's"`;
  const hi = `dt_ts ix ]"x'`;
  const sch = { postgres: `dt_ts perf "s"`, mysql: `dt_ts_perf "s'`, mssql: "dbo" }[dd];
  const qt = `${q(d, sch)}.${q(d, ht)}`;
  const setup = [
    ...(dd === "postgres" ? [`DROP SCHEMA IF EXISTS ${q(d, sch)} CASCADE`, `CREATE SCHEMA ${q(d, sch)}`] : dd === "mysql" ? [`DROP DATABASE IF EXISTS ${q(d, sch)}`, `CREATE DATABASE ${q(d, sch)}`] : [drop(d, ht)]),
    `CREATE TABLE ${qt} (id INT NOT NULL PRIMARY KEY, a INT NULL)${charset(d)}`,
    `INSERT INTO ${qt} (id, a) VALUES (1, 1)`,
    `CREATE INDEX ${q(d, hi)} ON ${qt} (a)`,
  ];
  const indexCount = {
    postgres: `SELECT count(*) FROM pg_catalog.pg_indexes WHERE schemaname = ${lit(d, sch)} AND indexname = ${lit(d, hi)}`,
    mysql: `SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ${lit(d, sch)} AND INDEX_NAME = ${lit(d, hi)}`,
    mssql: `SELECT COUNT(*) FROM sys.indexes WHERE name = ${lit(d, hi)}`,
  }[dd];
  const strip = (sql) => sql.replace(/^--[^\n]*\n/, "");
  const maint = { postgres: PQ.vacuumSql(sch, ht), mysql: strip(PQ.optimizeSql(sch, ht)), mssql: PQ.reorganizeSql(sch, ht) }[dd];
  const rows = [{ sql: `SELECT id, a FROM ${qt}`, rows: [["1", "1"]] }];
  // one line per dialect: the fixed schema is shared, so two lines could race on it
  emit("perf", { id: `perf/actions/${d}`, dialect: d, fixture: "none", setup, sql: [maint, strip(PQ.dropIndexSql(dd, sch, ht, hi))], expect: "ok", verify: [...rows, { sql: indexCount, rows: [["0"]] }] });
}

// ================================================================ 0.7.0: compound statements through the console splitter

/**
 * Schema-compare migrations with compound bodies (scripts/fixtures/migration-compound-<dialect>.sql, generated by
 * schema_migrate and kept current by crates/datatrip-core/tests/sql_compound_migration.rs), split exactly as the
 * console's Run all does (`splitStatements(text, splitOptionsFor(driver))`, editor.ts): MySQL `DELIMITER $$` blocks
 * with a procedure (nested blocks, labels, IF / WHILE / CASE … END CASE) and a trigger, a SQLite trigger with a
 * BEGIN … END body, a PostgreSQL BEGIN ATOMIC function (servers 14+, `when`; the plpgsql `$$` variant runs on all), SQL Server GO batches with a procedure and a trigger whose
 * bodies have two statements without BEGIN … END (the procedure's DELETE must not run while it is created). `__datatrip_ns__` is the test case's namespace (the
 * executor substitutes it). Line 1: the migration creates exactly those objects and changes no row; line 2: they work.
 */
function compound(d, variant = "") {
  const dd = drv(d);
  const text = readFileSync(join(root, `scripts/fixtures/migration-compound-${dd}${variant}.sql`), "utf8");
  const tag = variant ? `${variant.slice(1)}/` : "";
  // BEGIN ATOMIC (SQL-standard function bodies) needs PostgreSQL 14+
  const when = dd === "postgres" && !variant ? { when: { sql: "SELECT CASE WHEN current_setting('server_version_num')::int >= 140000 THEN 'yes' ELSE 'no' END", rows: [["yes"]] } } : {};
  const sql = SPL.splitStatements(text, U.splitOptionsFor(dd)).map((s) => s.text);
  const it = () => (dd === "postgres" ? "integer" : "INT");
  const setup = [
    ...["acct", "audit", "keep_rows"].map((t) => drop(d, t)),
    `CREATE TABLE acct (id ${it()} NOT NULL PRIMARY KEY, bal ${it()} NOT NULL, note VARCHAR(40))${charset(d)}`,
    `CREATE TABLE audit (id ${it()} NOT NULL PRIMARY KEY, msg VARCHAR(60))${charset(d)}`,
    `CREATE TABLE keep_rows (id ${it()} NOT NULL PRIMARY KEY, v VARCHAR(20))${charset(d)}`,
    "INSERT INTO acct VALUES (1, 0, NULL), (2, 0, NULL)",
    "INSERT INTO keep_rows VALUES (1, 'a;b'), (2, 'END')",
  ];
  const objects = {
    mysql: [
      { sql: "SELECT ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE() ORDER BY 1", rows: [["bump"]] },
      { sql: "SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() ORDER BY 1", rows: [["acct_bu"]] },
    ],
    sqlite: [{ sql: "SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY 1", rows: [["acct_au"]] }],
    postgres: [{ sql: "SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = current_schema() ORDER BY 1", rows: [["bump_sql"]] }],
    mssql: [{ sql: "SELECT name FROM sys.objects WHERE type IN ('P', 'TR') ORDER BY name", rows: [["acct_au"], ["bump"]] }],
  }[dd];
  emit("compound", { id: `compound/migration/${tag}${d}`, dialect: d, fixture: "none", ...when, setup, sql, expect: "ok", verify: objects, unchanged: "*" });
  const keep = { sql: "SELECT id, v FROM keep_rows ORDER BY id", rows: [["1", "a;b"], ["2", "END"]] };
  const audit = { sql: "SELECT id, msg FROM audit ORDER BY id", rows: [["1", "big;"], ["2", "small"]] };
  if (dd === "mysql") {
    emit("compound", { id: `compound/works/${d}`, dialect: d, fixture: "none", setup, sql: [...sql, "CALL bump(3)", "CALL bump(0)", "CALL bump(1)"], expect: "ok", verify: [{ sql: "SELECT id, bal, note FROM acct ORDER BY id", rows: [["1", "4", "big"], ["2", "0", null]] }, audit, keep] });
  } else if (dd === "sqlite") {
    emit("compound", { id: `compound/works/${d}`, dialect: d, fixture: "none", setup, sql: [...sql, "UPDATE acct SET bal = 5 WHERE id = 1", "UPDATE acct SET bal = 1 WHERE id = 2"], expect: "ok", verify: [{ sql: "SELECT id, bal, note FROM acct ORDER BY id", rows: [["1", "5", "seen"], ["2", "1", "seen"]] }, audit, keep] });
  } else if (dd === "mssql") {
    // both statements of each body ran — now, when called / fired: the DELETE removed keep_rows 2, the trigger logged
    emit("compound", { id: `compound/works/${d}`, dialect: d, fixture: "none", setup, sql: [...sql, "EXEC dbo.bump 3"], expect: "ok", verify: [{ sql: "SELECT id, bal FROM acct ORDER BY id", rows: [["1", "3"], ["2", "0"]] }, { sql: "SELECT id, msg FROM audit ORDER BY id", rows: [["1", "trg;"]] }, { sql: keep.sql, rows: [["1", "a;b"]] }] });
  } else {
    emit("compound", { id: `compound/works/${tag}${d}`, dialect: d, fixture: "none", ...when, setup, sql, expect: "ok", verify: [{ sql: "SELECT bump_sql(3), bump_sql(1)", rows: [["30", "1"]] }, keep] });
  }
}

compound("postgres", "-plpgsql");
for (const d of DIALECTS) {
  compound(d);
  designer(d);
  perf(d);
  erd(d);
  saved(d);
  extractors(d);
  params(d);
  paging(d);
  explain(d);
  estimates(d);
  sessions(d);
  snippets(d);
  templates(d);
  standard(d);
}

const KEYS = ["id", "dialect", "fixture", "when", "setup", "sql", "expect", "verify", "unchanged", "rollback"];
const isStr = (x) => typeof x === "string";
const ids = new Set();
const problems = [];
function validate(line, where) {
  const bad = (m) => problems.push(`${where} ${line.id ?? "?"}: ${m}`);
  for (const k of Object.keys(line)) if (!KEYS.includes(k)) bad(`unknown key ${k}`);
  if (!isStr(line.id) || !line.id) bad("id must be a non-empty string");
  if (ids.has(line.id)) bad("duplicate id");
  ids.add(line.id);
  if (!DIALECTS.includes(line.dialect)) bad("bad dialect");
  if (line.fixture !== "standard" && line.fixture !== "none") bad("bad fixture");
  if (line.setup !== undefined && !(Array.isArray(line.setup) && line.setup.every(isStr))) bad("setup must be string[]");
  if (!(Array.isArray(line.sql) && line.sql.length > 0 && line.sql.every((s) => isStr(s) && s.trim()))) bad("sql must be a non-empty string[]");
  if (!(line.expect === "ok" || (line.expect && typeof line.expect === "object" && Object.keys(line.expect).join() === "error" && isStr(line.expect.error)))) bad("expect must be \"ok\" or {error}");
  if (line.verify !== undefined) {
    if (!Array.isArray(line.verify)) bad("verify must be an array");
    else for (const v of line.verify) if (!(v && isStr(v.sql) && Object.keys(v).sort().join() === "rows,sql" && Array.isArray(v.rows) && v.rows.every((r) => Array.isArray(r) && r.every((c) => c === null || isStr(c))))) bad("verify item must be {sql, rows: (string|null)[][]}");
  }
  if (line.unchanged !== undefined && !(line.unchanged === "*" || (Array.isArray(line.unchanged) && line.unchanged.every(isStr)))) bad('unchanged must be "*" or string[]');
  if (line.rollback !== undefined && typeof line.rollback !== "boolean") bad("rollback must be a boolean");
  if (line.when !== undefined && !(line.when && isStr(line.when.sql) && Object.keys(line.when).sort().join() === "rows,sql" && Array.isArray(line.when.rows) && line.when.rows.every((r) => Array.isArray(r) && r.every((c) => c === null || isStr(c))))) bad("when must be {sql, rows: (string|null)[][]}");
  // every statement is one well-formed statement for its dialect (nothing unterminated)
  for (const s of [...(line.setup ?? []), ...(line.sql ?? []), ...(line.verify ?? []).map((v) => v.sql), ...(line.when ? [line.when.sql] : [])]) {
    if (!isStr(s)) continue;
    const toks = lexRef(s, line.dialect);
    if (toks.some((x) => x.open)) bad(`unterminated token in ${JSON.stringify(s)}`);
    // compound bodies (BEGIN … END with `;` inside) are one statement for the console splitter, not for this count
    const count = line.id.startsWith("compound/") ? SPL.splitStatements(s, U.splitOptionsFor(drv(line.dialect))).length : W.statementCount(s, drv(line.dialect));
    if (count > 1) bad(`more than one statement in ${JSON.stringify(s)}`);
  }
}

/** Stable key order so the files are byte-identical run to run. */
const ordered = (line) => Object.fromEntries(KEYS.filter((k) => line[k] !== undefined).map((k) => [k, line[k]]));

const out = [...files.entries()].sort(([a], [b]) => a.localeCompare(b));
for (const [area, lines] of out) lines.forEach((l) => validate(l, `ts-${area}.jsonl`));
if (problems.length) {
  console.error(`Fixture contract violations:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) if (/^ts-.*\.jsonl$/.test(f)) rmSync(join(outDir, f));
const counts = {};
for (const [area, lines] of out) {
  writeFileSync(join(outDir, `ts-${area}.jsonl`), lines.map((l) => JSON.stringify(ordered(l))).join("\n") + "\n");
  for (const l of lines) counts[l.dialect] = (counts[l.dialect] ?? 0) + 1;
}
const total = out.reduce((a, [, l]) => a + l.length, 0);
console.log(`SQL fixtures: ${total} lines in ${out.length} files (target/sql-fixtures/ts-*.jsonl) — ${DIALECTS.map((d) => `${d} ${counts[d] ?? 0}`).join(", ")}`);
