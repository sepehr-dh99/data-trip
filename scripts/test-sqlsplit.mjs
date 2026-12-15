// Node tests of v0.22 "blank lines separate statements" (CONTRACT.md): the console splitter (src/sqlsplit.ts with
// `blankLines`, the options of `splitOptionsFor`), its incremental re-split, run-at-cursor (`statementAt`) and the run
// gutter ▶ (src/ui/runGutter.ts).
// Run: node scripts/test-sqlsplit.mjs   (Node ≥ 22.18; older Node 22: node --experimental-strip-types …)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

// The frontend imports siblings without an extension (Vite style): let node try "<specifier>.ts".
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
}
`),
  import.meta.url,
);

const S = await import("../src/sqlsplit.ts");
const R = await import("../src/ui/runGutter.ts");
const U = await import("../src/ui/sqlutil.ts");

let failed = 0;
let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    console.error(`✕ ${name}\n  ${String(e.stack || e.message).split("\n").slice(0, 10).join("\n  ")}`);
  }
}

const DIALECTS = ["postgres", "mysql", "sqlite", "mssql"];
const OPT = Object.fromEntries(DIALECTS.map((d) => [d, U.splitOptionsFor(d)]));
const GENERIC = { brackets: true, dollarQuotes: false, blankLines: true };
const texts = (sql, opts) => S.splitStatements(sql, opts).map((s) => s.text);
const lineNo = (text, off) => text.slice(0, off).split("\n").length;
const lineStart = (text, line) => text.split("\n").slice(0, line - 1).reduce((a, l) => a + l.length + 1, 0);
function lineAtOf(text) {
  return (pos) => {
    const from = text.lastIndexOf("\n", pos - 1) + 1;
    const nl = text.indexOf("\n", pos);
    return { from, to: nl < 0 ? text.length : nl };
  };
}
const rawOf = (stmts) => stmts.map((x) => ({ text: x.text, from: x.start, to: x.end, reach: x.endWithTerminator, content: x.contentStart }));
function markerLines(text, layout) {
  const out = [];
  let pos = 0;
  text.split("\n").forEach((l, i) => {
    if (R.runMarkerAt(layout, -1, pos)) out.push(i + 1);
    pos += l.length + 1;
  });
  return out;
}

// ---------------------------------------------------------------- options

test("splitOptionsFor: SQL consoles split on blank lines with their dialect; Redis / Kafka don't", () => {
  for (const d of DIALECTS) {
    assert.equal(OPT[d].blankLines, true, d);
    assert.equal(OPT[d].dialect, d);
  }
  assert.ok(!U.splitOptionsFor("redis").blankLines);
  assert.ok(!U.splitOptionsFor("kafka").blankLines);
  // without the option (Run SQL file counts, old callers) blank lines never split
  assert.deepEqual(texts("SELECT 1\n\nSELECT 2", {}), ["SELECT 1\n\nSELECT 2"]);
});

// ---------------------------------------------------------------- the reported example

const IDS = [46250, 46246, 46240, 46233, 46201, 46170, 46100, 46055, 46010, 45990, 45960, 45931, 45912, 45900, 45893];
const REPORT = [
  "select amount from payments",
  "WHERE status = 'confirmed' and gateway = 'omiddarik'",
  'ORDER BY "id" DESC',
  "",
  "",
  `select checkout_transaction, amount from invoices WHERE id IN (${IDS[0]},`,
  ...IDS.slice(1, -1).map((x) => `${x},`),
  `${IDS.at(-1)})`,
].join("\n");

test("reported example: two statements, two ▶ (lines 1 and 6), run at cursor runs one", () => {
  assert.equal(REPORT.split("\n").length, 20, "lines 1–3, two blank lines, lines 6–20");
  for (const d of [...DIALECTS, "generic"]) {
    const opts = d === "generic" ? GENERIC : OPT[d];
    const st = S.splitStatements(REPORT, opts);
    assert.equal(st.length, 2, d);
    assert.equal(st[0].text, REPORT.split("\n").slice(0, 3).join("\n"));
    assert.equal(st[1].text, REPORT.split("\n").slice(5).join("\n"));
    assert.equal(lineNo(REPORT, st[1].start), 6);
    assert.equal(st[0].terminated, false);
    const lay = R.layoutRunStmts(rawOf(st), lineAtOf(REPORT));
    assert.deepEqual(markerLines(REPORT, lay), [1, 6], d);
    // run at cursor
    const at = (line, col = 3) => S.statementAt(REPORT, lineStart(REPORT, line) + col, opts);
    assert.equal(at(1).text, st[0].text);
    assert.equal(at(3, 10).text, st[0].text);
    assert.equal(at(10).text, st[1].text);
    assert.equal(at(20, 2).text, st[1].text);
    assert.equal(lineNo(REPORT, st[1].end), 20);
    assert.equal(lineNo(REPORT, st[0].end), 3);
    // caret on a blank line between them: today's gap rule — the closest statement before it
    assert.equal(at(4, 0).text, st[0].text);
    assert.equal(at(5, 0).text, st[0].text);
    // gutter highlight: none on the blank lines, the right statement elsewhere
    const la = lineAtOf(REPORT);
    const act = (pos) => R.activeRunStmt(lay.stmts, pos, la(pos).to);
    assert.equal(act(lineStart(REPORT, 2)), 0);
    assert.equal(act(lineStart(REPORT, 4)), -1);
    assert.equal(act(lineStart(REPORT, 12)), 1);
  }
});

test("the reported example with a ; after the first query behaves as before", () => {
  const t = REPORT.replace('DESC\n', 'DESC;\n');
  const st = S.splitStatements(t, OPT.postgres);
  assert.deepEqual(st.map((s) => [s.text, s.terminated]), [[REPORT.split("\n").slice(0, 3).join("\n"), true], [REPORT.split("\n").slice(5).join("\n"), false]]);
  const plain = S.splitStatements(t, { brackets: false, dollarQuotes: true });
  for (const k of [0, 1]) for (const f of ["text", "start", "end", "endWithTerminator", "contentStart", "terminated"]) assert.equal(st[k][f], plain[k][f], f);
});

// ---------------------------------------------------------------- must NOT split (every dialect)

const NO_SPLIT_ALL = [
  // dangerous: a smaller statement would do more
  "DELETE FROM orders\n\nWHERE id = 1",
  "UPDATE t SET a = 1\n\n-- note\nWHERE id = 5",
  "UPDATE t\n\nSET a = 1\n\nWHERE id = 5",
  "DELETE FROM t USING\n\nother o WHERE o.id = t.id",
  "DELETE FROM t\n\nWHERE id IN (\n\nSELECT id FROM s)",
  // continuations
  "INSERT INTO t (a)\n\nSELECT a FROM s",
  "INSERT INTO t\n\nSELECT a FROM s",
  "INSERT INTO t (a)\n\nVALUES (1)",
  "INSERT INTO t\n\nWITH x AS (SELECT 1)\n\nSELECT * FROM x",
  "INSERT INTO t DEFAULT\n\nVALUES",
  "WITH x AS (select 1)\n\nSELECT * FROM x",
  "WITH x AS (select 1),\n\ny AS (select 2)\n\nSELECT * FROM x, y",
  "WITH x AS (select 1)\n\nUPDATE t SET a = 1",
  "WITH x AS (select 1)\n\nDELETE FROM t",
  "CREATE TABLE t AS\n\nSELECT 1",
  "CREATE TABLE t\n\nAS SELECT 1",
  "CREATE VIEW v AS\n\nSELECT 1",
  "CREATE VIEW v\n\nAS\n\nSELECT 1",
  "CREATE OR REPLACE VIEW v (a) AS\n\nWITH x AS (SELECT 1) SELECT * FROM x",
  "CREATE OR REPLACE VIEW v (a) AS WITH x AS (SELECT 1)\n\nSELECT * FROM x",
  "CREATE TABLE t AS WITH x AS (SELECT 1)\n\nSELECT * FROM x",
  "DECLARE c CURSOR FOR WITH x AS (SELECT 1)\n\nSELECT * FROM x",
  "EXPLAIN\n\nSELECT 1",
  "EXPLAIN\n\nDELETE FROM t",
  "SELECT 1\nUNION ALL\n\nSELECT 2",
  "SELECT 1\nUNION\n\nSELECT 2",
  "SELECT 1\n\nUNION\n\nSELECT 2",
  "SELECT 1\nINTERSECT\n\nSELECT 2",
  "SELECT 1\nEXCEPT\n\nSELECT 2",
  "SELECT a,\n\nb FROM t",
  "SELECT a FROM t WHERE x =\n\n1",
  "SELECT a FROM t WHERE x = 1 AND\n\nb = 2",
  "SELECT a FROM t WHERE x = 1 OR\n\nb = 2",
  "SELECT a FROM t\n\nJOIN s ON s.id = t.id",
  "SELECT a FROM t JOIN s ON\n\ns.id = t.id",
  "SELECT a FROM\n\nt",
  "SELECT a FROM t ORDER BY\n\na",
  "SELECT a FROM t GROUP BY a HAVING\n\ncount(*) > 1",
  "SELECT * FROM t FOR\n\nUPDATE",
  "SELECT a +\n\n1",
  "SELECT a ||\n\n'x'",
  "SELECT a *\n\n(SELECT 2)",
  "SELECT 2 *\n\nSELECT 3",
  "SELECT x.\n\ny FROM x",
  // inside things
  "SELECT f(\n\n1)",
  "SELECT 'a\n\nb'",
  "SELECT a /* x\n\nSELECT 1 */ FROM t",
  "SELECT a -- x\n\n-- SELECT 1\nFROM t",
  "SELECT CASE WHEN a = 1 THEN 'a'\n\nELSE 'b' END",
  "SELECT CASE WHEN a = 1 THEN 'a' ELSE 'b'\n\nEND",
  "SELECT CASE a WHEN 1 THEN 'x' ELSE 'y'\n\nSELECT 2", // unterminated CASE: never split
  // DECLARE … CURSOR FOR
  "DECLARE c CURSOR FOR\n\nSELECT 1",
  "DECLARE c CURSOR\n\nFOR SELECT 1",
  // statements that are only a start keyword's continuation
  "GRANT\n\nSELECT ON t TO u",
  "ALTER TABLE t\n\nDROP COLUMN c",
  "ALTER TABLE t\n\nALTER COLUMN c SET DEFAULT 1",
  "ALTER TABLE t ALTER COLUMN c\n\nSET DEFAULT 1",
  "SELECT a FROM t\n\nWITH (NOLOCK)",
  "CREATE VIEW v AS SELECT 1\n\nWITH CHECK OPTION",
  "SELECT a FROM t GROUP BY a\n\nWITH ROLLUP",
  "CREATE DATABASE d\n\nWITH OWNER = x",
  "INSERT INTO t VALUES (1) ON CONFLICT (id) DO\n\nUPDATE SET a = 2",
  "INSERT INTO t VALUES (1) ON CONFLICT (id) DO UPDATE\n\nSET a = 2",
  "INSERT INTO t VALUES (1) ON DUPLICATE KEY\n\nUPDATE a = 2",
  "INSERT INTO t\n\nSET a = 1",
  "SELECT * FROM t FOR UPDATE\n\nSET x = 1",
  "RELEASE\n\nSAVEPOINT s",
  "ROLLBACK TO\n\nSAVEPOINT s",
  "CREATE TRIGGER trg AFTER INSERT ON t FOR EACH ROW\n\nUPDATE x SET n = n + 1",
  "CREATE TRIGGER trg AFTER\n\nDELETE ON t FOR EACH ROW EXECUTE FUNCTION f()",
  "CREATE PROCEDURE p() \n\nSELECT 1\n\nUPDATE t SET a = 1",
  "MERGE INTO t USING s ON t.id = s.id\nWHEN MATCHED THEN\n\nDELETE",
  "MERGE INTO t USING s ON t.id = s.id\nWHEN MATCHED THEN UPDATE SET a = 1\n\nDELETE FROM x",
];

test("must not split: continuations, dangerous fragments, parens / strings / comments / CASE (all dialects)", () => {
  for (const d of [...DIALECTS, "generic"]) {
    const opts = d === "generic" ? GENERIC : OPT[d];
    for (const sql of NO_SPLIT_ALL) assert.deepEqual(texts(sql, opts), [sql], `${d}: ${JSON.stringify(sql)}`);
  }
});

const NO_SPLIT = {
  postgres: [
    "SELECT '$$'\n\n, $$ a\n\nSELECT 1 $$",
    "DO $$\nBEGIN\n\n  PERFORM 1;\n\n  DELETE FROM t;\nEND $$",
    "SELECT $tag$\n\nSELECT 1\n\n$tag$",
    "SELECT E'it\\'s\n\nSELECT 1'",
    "EXPLAIN (ANALYZE, BUFFERS)\n\nSELECT 1",
    "EXPLAIN ANALYZE\n\nUPDATE t SET a = 1",
    "EXPLAIN ANALYZE VERBOSE\n\nINSERT INTO t\n\nSELECT 1",
    "COPY (\n\nSELECT 1) TO STDOUT",
    "VACUUM\n\nANALYZE t",
    "ALTER DEFAULT PRIVILEGES IN SCHEMA s\n\nGRANT SELECT ON TABLES TO r",
    "CREATE RULE r AS ON DELETE TO t DO INSTEAD\n\nUPDATE t SET deleted = true",
    "CREATE FUNCTION f() RETURNS int LANGUAGE sql\n\nRETURN 1\n\nSELECT 2",
    "SELECT * FROM unnest(a)\n\nWITH ORDINALITY AS u(x, n)",
    "CREATE TABLE t (a timestamp\n\nWITH TIME ZONE)",
    "ALTER TABLE t ALTER c TYPE timestamp\n\nWITH TIME ZONE",
    "CREATE MATERIALIZED VIEW mv AS SELECT 1\n\nWITH NO DATA",
    "SELECT a::\n\ntext FROM t",
    "SELECT 1\n\nFETCH FIRST 1 ROWS ONLY",
    "COMMENT ON TABLE t\n\nIS 'x'",
    "LOCK TABLE t\n\nIN ACCESS EXCLUSIVE MODE",
    "PREPARE p AS\n\nSELECT 1",
    "DEALLOCATE\n\nPREPARE p",
    "CREATE TEMP TABLE tt (a int) ON COMMIT\n\nDROP",
    "BEGIN\n\nISOLATION LEVEL SERIALIZABLE",
  ],
  mysql: [
    "SELECT a # x\n\n# SELECT 1\nFROM t",
    "SELECT 'it\\'s\n\nSELECT 1'",
    "CREATE TABLE t2\n\nSELECT * FROM t",
    "CREATE TABLE t3 (a INT)\n\nSELECT 1 AS a",
    "CREATE TABLE t3 (a INT)\n\nREPLACE SELECT 1 AS a",
    "CREATE TABLE t4 (a INT) AS\n\nSELECT 1 AS a",
    "SELECT * FROM t\n\nUSE INDEX (i)",
    "SELECT * FROM t\n\nLOCK IN SHARE MODE",
    "REPLACE INTO t\n\nSELECT 1",
    "REPLACE INTO t\n\nVALUES (1)",
    "INSERT INTO t VALUES (1) ON DUPLICATE KEY UPDATE a = 2,\n\nb = 3",
    "UPDATE a JOIN b ON a.id = b.id\n\nSET a.x = b.x",
    "CREATE TRIGGER trg BEFORE INSERT ON t FOR EACH ROW\n\nSET NEW.a = 1",
    "CREATE EVENT e ON SCHEDULE EVERY 1 DAY DO\n\nDELETE FROM log",
    "CREATE DEFINER=root@localhost PROCEDURE p()\n\nSELECT 1\n\nDELETE FROM t",
    "EXPLAIN FORMAT=JSON\n\nSELECT 1",
    "SELECT REPLACE('a', 'b',\n\n'c')",
    "SELECT a FROM t\n\nREPLACE(a, 'x', 'y')", // a function call, not REPLACE INTO
    "START\n\nTRANSACTION",
  ],
  sqlite: [
    "SELECT [a\n\nb] FROM t",
    "INSERT OR\n\nREPLACE INTO t VALUES (1)",
    "INSERT OR REPLACE\n\nINTO t VALUES (1)",
    "EXPLAIN QUERY PLAN\n\nSELECT 1",
    "PRAGMA\n\ntable_info(t)",
    "ATTACH\n\nDATABASE 'x.db' AS x",
    "BEGIN\n\nIMMEDIATE",
    "CREATE TRIGGER trg AFTER INSERT ON t\nBEGIN\n\n  UPDATE c SET n = n + 1\n\nEND",
  ],
  mssql: [
    "SELECT [a\n\nb] FROM t",
    "UPDATE t WITH (ROWLOCK)\n\nSET a = 1",
    "INSERT INTO t\n\nEXEC p",
    "INSERT INTO t\n\nOUTPUT inserted.id\n\nVALUES (1)",
    "IF OBJECT_ID('t') IS NOT NULL\n\nDROP TABLE t",
    "IF @x = 1\nBEGIN\n  SELECT 1\n\n  UPDATE t SET a = 1\nEND\nELSE\n\nBEGIN\n  DELETE FROM t\nEND",
    "BEGIN\n  SELECT 1\n\n  DELETE FROM t WHERE id = 1\nEND",
    "BEGIN TRY\n  SELECT 1\n\n  SELECT 2\nEND TRY\n\nBEGIN CATCH\n\n  SELECT 3\nEND CATCH",
    "WHILE @i < 10\n\nSET @i = @i + 1",
    "CREATE PROCEDURE p AS\n\nSELECT 1\n\nUPDATE t SET a = 1",
    "CREATE OR ALTER PROC p AS\n\nBEGIN\n\nDELETE FROM t\n\nEND",
    "ALTER PROCEDURE p AS\n\nSELECT 1\n\nDELETE FROM t",
    "DECLARE c CURSOR LOCAL FAST_FORWARD FOR\n\nSELECT 1",
    "DENY\n\nSELECT ON t TO u",
    "BULK\n\nINSERT t FROM 'x'",
    "SAVE\n\nTRANSACTION s",
    "DROP TABLE\n\nIF EXISTS t",
    "ALTER TABLE t DROP COLUMN\n\nIF EXISTS c",
    "DROP INDEX\n\nIF EXISTS i ON t",
    "BEGIN\n\nTRAN",
    // 0.7.0: a module runs to the next GO line (or the end): blank lines and `;` don't end it
    "CREATE PROCEDURE p AS\nUPDATE t SET a = 1;\n\nDELETE FROM t2;\n\nSELECT 1",
  ],
};

test("must not split: dialect specifics (dollar bodies, CTAS, index hints, T-SQL blocks / IF / procedures, GO)", () => {
  for (const d of DIALECTS) for (const sql of NO_SPLIT[d]) assert.deepEqual(texts(sql, OPT[d]), [sql], `${d}: ${JSON.stringify(sql)}`);
});

// ---------------------------------------------------------------- MUST split

const SPLIT_ALL = [
  ["SELECT 1", "SELECT 2"],
  ["SELECT a FROM t WHERE id = 1", "UPDATE t SET a = 2 WHERE id = 1"],
  ["CREATE TABLE t (a int)", "INSERT INTO t VALUES (1)"],
  ["SELECT * FROM t ORDER BY a DESC", "-- next one\nDELETE FROM t WHERE id = 3"],
  ["SELECT 1 -- trailing", "/* about it\n\n */\nSELECT 2"],
  ["UPDATE t SET a = 1 WHERE id = 5", "SELECT * FROM t"],
  ["INSERT INTO t (a) SELECT a FROM s", "SELECT count(*) FROM t"],
  ["WITH x AS (SELECT 1) SELECT * FROM x", "WITH y AS (SELECT 2) SELECT * FROM y"],
  ["SELECT * FROM t FOR UPDATE", "SELECT 2"],
  ["CREATE VIEW v AS SELECT 1", "DROP VIEW v"],
  ["ALTER TABLE t ADD c INT", "ALTER TABLE t ADD d INT"],
  ["DROP TABLE t", "CREATE TABLE t (a int)"],
  ["INSERT INTO t DEFAULT VALUES", "SELECT 1"],
  ["SELECT CASE WHEN a THEN 1 END FROM t", "SELECT 2"],
  ["EXPLAIN SELECT 1", "SELECT 1"],
  ["COMMIT", "SELECT 1"],
  ["SELECT 1", "ROLLBACK"],
  ["SELECT f(1)", "VALUES (1)"],
  ["DELETE FROM t WHERE id = 1 RETURNING *", "SELECT t.* FROM t", "SELECT *, 1 FROM t"],
  ["SELECT 1", "WITH x (a) AS (SELECT 1) SELECT * FROM x"],
];

test("must split: complete statements followed by blank lines and a new statement (all dialects)", () => {
  for (const d of [...DIALECTS, "generic"]) {
    const opts = d === "generic" ? GENERIC : OPT[d];
    for (const parts of SPLIT_ALL) {
      for (const gap of ["\n\n", "\n\n\n", "\n  \t\n  ", "\r\n\r\n"]) {
        const sql = parts.join(gap);
        assert.deepEqual(texts(sql, opts), parts, `${d}: ${JSON.stringify(sql)}`);
      }
    }
  }
});

const SPLIT = {
  postgres: [
    ["BEGIN", "UPDATE t SET a = 1", "COMMIT"],
    ["SET search_path TO public", "SHOW search_path"],
    ["VACUUM t", "ANALYZE t"],
    ["TRUNCATE t", "COMMENT ON TABLE t IS 'x'"],
    ["DO $$ BEGIN PERFORM 1; END $$", "SELECT 1"],
    ["SELECT 1", "WITH RECURSIVE r(n) AS (SELECT 1) SELECT * FROM r"],
    ["CREATE TABLE t2 (LIKE t)", "INSERT INTO t2 SELECT * FROM t"],
    ["CREATE TEMP TABLE tt (a int) ON COMMIT DROP", "SELECT 1"],
    ["LISTEN ch", "NOTIFY ch", "LOCK TABLE t", "REFRESH MATERIALIZED VIEW mv"],
    ["SELECT 1", "ALTER SYSTEM SET work_mem = '64MB'", "ALTER DEFAULT PRIVILEGES GRANT SELECT ON TABLES TO r"],
  ],
  mysql: [
    ["BEGIN", "UPDATE t SET a = 1", "COMMIT"],
    ["START TRANSACTION", "DELETE FROM t WHERE id = 1"],
    ["USE db", "SHOW TABLES", "DESCRIBE t"],
    ["SET @a = 1", "SELECT @a"],
    ["REPLACE INTO t VALUES (1)", "SELECT 1"],
    ["CALL p(1)", "SELECT 1"],
    ["CREATE TABLE t (a INT)", "INSERT INTO t VALUES (1)"],
  ],
  sqlite: [
    ["BEGIN", "UPDATE t SET a = 1", "COMMIT"],
    ["PRAGMA foreign_keys = ON", "ATTACH DATABASE 'x.db' AS x", "VACUUM"],
    ["INSERT OR REPLACE INTO t VALUES (1)", "REPLACE INTO t VALUES (2)"],
  ],
  mssql: [
    ["BEGIN TRAN", "UPDATE t SET a = 1", "COMMIT TRAN"],
    ["SET NOCOUNT ON", "SELECT 1"],
    ["DECLARE @x INT = 1", "SELECT @x"],
    ["EXEC sp_who", "PRINT 'x'"],
    ["BEGIN\n  SELECT 1\nEND", "SELECT 2"],
    ["BEGIN TRY\n  SELECT 1\nEND TRY\nBEGIN CATCH\n  SELECT 2\nEND CATCH", "SELECT 3"],
    ["SELECT * FROM t WITH (NOLOCK)", "WITH c AS (SELECT 1 AS a) SELECT * FROM c"],
    ["SELECT 1", "MERGE t USING s ON t.id = s.id WHEN MATCHED THEN DELETE"],
    ["SELECT 1", "SAVE TRANSACTION s1"],
    ["DELETE FROM t WHERE id = 1", "IF @@ROWCOUNT = 0 PRINT 'none'"],
    ["SELECT 1", "WHILE @i < 3 SET @i = @i + 1"],
  ],
};

test("must split: dialect specifics (transactions, MySQL BEGIN, T-SQL blocks, SET / USE / PRAGMA, …)", () => {
  for (const d of DIALECTS) {
    for (const parts of SPLIT[d]) {
      const sql = parts.join("\n\n");
      assert.deepEqual(texts(sql, OPT[d]), parts, `${d}: ${JSON.stringify(sql)}`);
    }
  }
});

test("generic dialect: BEGIN is a block unless it starts a transaction", () => {
  assert.deepEqual(texts("BEGIN\n\nUPDATE t SET a = 1", GENERIC), ["BEGIN\n\nUPDATE t SET a = 1"]);
  assert.deepEqual(texts("BEGIN TRANSACTION\n\nUPDATE t SET a = 1", GENERIC), ["BEGIN TRANSACTION", "UPDATE t SET a = 1"]);
  // PostgreSQL: BEGIN is a transaction (blocks only BEGIN ATOMIC)
  assert.deepEqual(texts("BEGIN\n\nUPDATE t SET a = 1", OPT.postgres), ["BEGIN", "UPDATE t SET a = 1"]);
});

// ---------------------------------------------------------------- 0.7.0: compound statements and DELIMITER

test("a ; inside an open BEGIN … END block never ends the statement (procedures, triggers, BEGIN ATOMIC, T-SQL blocks)", () => {
  const ms = "CREATE PROCEDURE p AS\nBEGIN\n  SELECT 1;\n\n  UPDATE t SET a = 1\n\n  DELETE FROM t WHERE id = 2;\nEND;\nGO\n\nSELECT 3\n\nSELECT 4";
  assert.deepEqual(texts(ms, OPT.mssql), [
    "CREATE PROCEDURE p AS\nBEGIN\n  SELECT 1;\n\n  UPDATE t SET a = 1\n\n  DELETE FROM t WHERE id = 2;\nEND;",
    "SELECT 3",
    "SELECT 4",
  ]);
  for (const s of S.splitStatements(ms, OPT.mssql)) assert.equal(s.carry, "");
  const tsql = "BEGIN TRY\n  BEGIN TRAN;\n\n  UPDATE a SET b = b - 1 WHERE id = 1\n\n  UPDATE a SET b = b + 1 WHERE id = 2;\n  COMMIT;\nEND TRY\nBEGIN CATCH\n  ROLLBACK;\nEND CATCH";
  assert.deepEqual(texts(tsql, OPT.mssql), [tsql]);
  // T-SQL IF … BEGIN … END: the DELETE never runs on its own
  assert.deepEqual(texts("IF @x = 1 BEGIN PRINT 'a'; DELETE FROM t; END; SELECT 1;", OPT.mssql), ["IF @x = 1 BEGIN PRINT 'a'; DELETE FROM t; END", "SELECT 1"]);
  const lite = "CREATE TRIGGER trg AFTER INSERT ON t\nBEGIN\n  UPDATE c SET n = n + 1;\n\n  DELETE FROM d\n\n  ;\nEND;\n\nSELECT 1\n\nSELECT 2";
  assert.deepEqual(texts(lite, OPT.sqlite), ["CREATE TRIGGER trg AFTER INSERT ON t\nBEGIN\n  UPDATE c SET n = n + 1;\n\n  DELETE FROM d\n\n  ;\nEND", "SELECT 1", "SELECT 2"]);
  const pg = "CREATE FUNCTION f() RETURNS int LANGUAGE sql\nBEGIN ATOMIC\n  SELECT CASE WHEN true THEN 1 END;\n\n  SELECT 2\n\n  SELECT 3;\nEND;\n\nSELECT 4\n\nSELECT 5";
  assert.deepEqual(texts(pg, OPT.postgres), ["CREATE FUNCTION f() RETURNS int LANGUAGE sql\nBEGIN ATOMIC\n  SELECT CASE WHEN true THEN 1 END;\n\n  SELECT 2\n\n  SELECT 3;\nEND", "SELECT 4", "SELECT 5"]);
  // END IF / END LOOP / END WHILE / END REPEAT don't close the BEGIN; labels; nested blocks (MySQL routine)
  const my = [
    "CREATE DEFINER=`root`@`%` PROCEDURE p(IN n INT)",
    "outer_blk: BEGIN",
    "  DECLARE i INT DEFAULT 0;",
    "  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;",
    "  IF n > 0 THEN",
    "    SELECT 1;",
    "  ELSEIF n < 0 THEN SELECT 2;",
    "  END IF;",
    "  w: WHILE i < n DO SET i = i + 1; END WHILE w;",
    "  REPEAT SET i = i - 1; UNTIL i <= 0 END REPEAT;",
    "  l: LOOP LEAVE l; END LOOP l;",
    "  CASE n WHEN 1 THEN SELECT 1; ELSE BEGIN SELECT CASE WHEN n > 2 THEN 'x' END; END; END CASE;",
    "  inner_blk: BEGIN UPDATE t SET a = 1; END inner_blk;",
    "END outer_blk;",
  ].join("\n");
  assert.deepEqual(texts(`${my}\nSELECT 2;\n\nDELETE FROM t`, OPT.mysql), [`${my.slice(0, -1)}`, "SELECT 2", "DELETE FROM t"]);
  assert.deepEqual(texts(`${my}\nSELECT 2;`, { ...OPT.mysql, blankLines: false }), [my.slice(0, -1), "SELECT 2"]);
});

test("SQL Server: GO lines end batches; a module (CREATE / ALTER PROC, FUNCTION, TRIGGER) runs to the next GO or the end", () => {
  // the reported case: a body without BEGIN … END — the DELETE stays in the procedure, nothing runs on its own
  assert.deepEqual(texts("CREATE PROCEDURE p AS UPDATE t SET a=1; DELETE FROM t2;", OPT.mssql), ["CREATE PROCEDURE p AS UPDATE t SET a=1; DELETE FROM t2;"]);
  assert.deepEqual(texts("CREATE OR ALTER PROC p AS UPDATE t SET a=1; DELETE FROM t2;\nGO\nEXEC p;\nSELECT 1;", OPT.mssql), ["CREATE OR ALTER PROC p AS UPDATE t SET a=1; DELETE FROM t2;", "EXEC p", "SELECT 1"]);
  for (const head of ["ALTER PROCEDURE p AS", "CREATE FUNCTION dbo.f() RETURNS int AS", "CREATE TRIGGER g ON t AFTER INSERT AS", "ALTER TRIGGER g ON t AFTER INSERT AS"]) {
    assert.deepEqual(texts(`${head} SELECT 1; SELECT 2;\r\n  go 2 \r\nSELECT 3`, OPT.mssql), [`${head} SELECT 1; SELECT 2;`, "SELECT 3"], head);
  }
  // views, tables, … end at `;` as before; GO alone, GO n, case-insensitive; not GO in names / strings / with more text
  assert.deepEqual(texts("CREATE VIEW v AS SELECT 1; SELECT 2;\ngo\nSELECT 3\nGO 5\nSELECT 4", OPT.mssql), ["CREATE VIEW v AS SELECT 1", "SELECT 2", "SELECT 3", "SELECT 4"]);
  assert.deepEqual(texts("SELECT 1\nGO;\nSELECT 2\nGO x\nSELECT [\nGO\n] FROM t\n  GO\t\n-- c\nGO", OPT.mssql), ["SELECT 1\nGO", "SELECT 2\nGO x\nSELECT [\nGO\n] FROM t"]);
  assert.deepEqual(texts("SELECT 1 GO\nSELECT 2", OPT.mssql), ["SELECT 1 GO\nSELECT 2"]);
  // GO ends an open block too; other dialects: GO is a word
  assert.deepEqual(texts("BEGIN\n  SELECT 1;\nGO\nSELECT 2;", OPT.mssql), ["BEGIN\n  SELECT 1;", "SELECT 2"]);
  assert.deepEqual(texts("SELECT 1\nGO\nSELECT 2", OPT.postgres), ["SELECT 1\nGO\nSELECT 2"]);
  // the GO line is the statement's terminator (run at the cursor on it runs the batch above)
  const st = S.splitStatements("SELECT 1\nGO\nSELECT 2", OPT.mssql);
  assert.deepEqual(st.map((x) => [x.text, x.terminated, x.endWithTerminator]), [["SELECT 1", true, 11], ["SELECT 2", false, 20]]);
  // incremental re-split across GO lines equals a full split
  let text = "CREATE PROC p AS SELECT 1;\nGO\nSELECT 2;\nGO\nSELECT 3";
  let prev = S.splitStatements(text, OPT.mssql);
  for (const [at, ins] of [[text.indexOf("SELECT 2"), "x"], [text.indexOf("GO"), "-- "], [3, "\nGO\n"]]) {
    const e = edit(text, at, at, ins);
    const next = S.resplitStatements(prev, e.text, e.ch, OPT.mssql);
    assert.deepEqual(next, S.splitStatements(e.text, OPT.mssql));
    text = e.text;
    prev = next;
  }
});

test("compound rules don't touch transactions, END as a name, CASE expressions, strings and comments", () => {
  assert.deepEqual(texts("BEGIN;\nUPDATE t SET a = 1;\nCOMMIT;", OPT.postgres), ["BEGIN", "UPDATE t SET a = 1", "COMMIT"]);
  assert.deepEqual(texts("BEGIN ISOLATION LEVEL SERIALIZABLE; SELECT 1; END;", OPT.postgres), ["BEGIN ISOLATION LEVEL SERIALIZABLE", "SELECT 1", "END"]);
  assert.deepEqual(texts("BEGIN; START TRANSACTION; BEGIN WORK; SELECT 1;", OPT.mysql), ["BEGIN", "START TRANSACTION", "BEGIN WORK", "SELECT 1"]);
  assert.deepEqual(texts("BEGIN IMMEDIATE; BEGIN TRANSACTION; END; BEGIN;", OPT.sqlite), ["BEGIN IMMEDIATE", "BEGIN TRANSACTION", "END", "BEGIN"]);
  assert.deepEqual(texts("BEGIN TRAN; BEGIN TRANSACTION; COMMIT;", OPT.mssql), ["BEGIN TRAN", "BEGIN TRANSACTION", "COMMIT"]);
  for (const d of ["postgres", "mysql", "sqlite"]) {
    assert.deepEqual(texts("SELECT begin, end FROM t; UPDATE t SET end = 1;", OPT[d]), ["SELECT begin, end FROM t", "UPDATE t SET end = 1"], d);
  }
  for (const d of DIALECTS) {
    assert.deepEqual(texts("SELECT CASE WHEN a THEN 1 ELSE 2 END AS x FROM t; SELECT 2;", OPT[d]), ["SELECT CASE WHEN a THEN 1 ELSE 2 END AS x FROM t", "SELECT 2"], d);
    assert.deepEqual(texts("SELECT 'BEGIN', \"begin\" /* BEGIN */ -- BEGIN\n; SELECT 2;", OPT[d]), ["SELECT 'BEGIN', \"begin\" /* BEGIN */ -- BEGIN", "SELECT 2"], d);
    // an unfinished CASE before a ; (typing) doesn't keep later statements together
    assert.deepEqual(texts("SELECT CASE WHEN a THEN 1;\n\nSELECT 2", OPT[d]), ["SELECT CASE WHEN a THEN 1", "SELECT 2"], d);
  }
  // a name after `.` is never a keyword; PostgreSQL bodies in dollar quotes are one token
  assert.deepEqual(texts("CREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT t.end; END; SELECT 1;", OPT.sqlite), ["CREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT t.end; END", "SELECT 1"]);
  assert.deepEqual(texts("DO $$ BEGIN PERFORM 1; END $$; SELECT 1;", OPT.postgres), ["DO $$ BEGIN PERFORM 1; END $$", "SELECT 1"]);
  // MySQL: END closes a block only before the terminator or `END label;` (END is not reserved there)
  assert.deepEqual(texts("CREATE PROCEDURE p() BEGIN SELECT a, end FROM t; SELECT 1; END; SELECT 2;", OPT.mysql), ["CREATE PROCEDURE p() BEGIN SELECT a, end FROM t; SELECT 1; END", "SELECT 2"]);
  // generic rules (no dialect, no blank lines: `;` only, as before)
  assert.deepEqual(texts("CREATE TRIGGER g BEGIN SELECT 1; END;"), ["CREATE TRIGGER g BEGIN SELECT 1", "END"]);
});

test("unbalanced blocks keep the rest of the text in one statement (the server rejects it; no fragment runs alone)", () => {
  assert.deepEqual(texts("CREATE PROCEDURE p() BEGIN SELECT 1;\nDELETE FROM t;\nSELECT 2;", OPT.mysql), ["CREATE PROCEDURE p() BEGIN SELECT 1;\nDELETE FROM t;\nSELECT 2;"]);
  assert.deepEqual(texts("CREATE TRIGGER g AFTER INSERT ON t BEGIN DELETE FROM t;", OPT.sqlite), ["CREATE TRIGGER g AFTER INSERT ON t BEGIN DELETE FROM t;"]);
  // more ENDs than BEGINs change nothing
  assert.deepEqual(texts("END; END; SELECT 1;", OPT.sqlite), ["END", "END", "SELECT 1"]);
  // the client delimiter always ends the statement, open block or not
  assert.deepEqual(texts("DELIMITER $$\nCREATE PROCEDURE p() BEGIN SELECT 1;$$\nDELIMITER ;\nSELECT 2;", OPT.mysql), ["CREATE PROCEDURE p() BEGIN SELECT 1;", "SELECT 2"]);
});

test("MySQL DELIMITER: a client command (not sent), its delimiter ends statements, ; is ordinary text meanwhile", () => {
  const sql = [
    "SELECT 1;",
    "-- about p",
    "DELIMITER $$",
    "CREATE PROCEDURE p()",
    "BEGIN",
    "  SELECT 1;",
    "",
    "  UPDATE t SET a = 1;",
    "END$$",
    "",
    "CREATE TRIGGER g BEFORE INSERT ON t FOR EACH ROW BEGIN SET NEW.a = 1; END $$",
    "DELIMITER ;",
    "",
    "SELECT 4",
    "",
    "SELECT 5",
  ].join("\n");
  const st = S.splitStatements(sql, OPT.mysql);
  assert.deepEqual(st.map((s) => s.text), [
    "SELECT 1",
    "CREATE PROCEDURE p()\nBEGIN\n  SELECT 1;\n\n  UPDATE t SET a = 1;\nEND",
    "CREATE TRIGGER g BEFORE INSERT ON t FOR EACH ROW BEGIN SET NEW.a = 1; END",
    "SELECT 4",
    "SELECT 5",
  ]);
  assert.deepEqual(st.map((s) => s.carry), ["", "$$", "$$", "", ""]);
  assert.equal(sql.slice(st[1].end, st[1].endWithTerminator), "$$");
  // ddl.rs's SHOW CREATE output (DELIMITER ;;)
  const ddl = "DELIMITER ;;\nCREATE PROCEDURE p() BEGIN SELECT 1;\n\nSELECT 2; END\n;;\nDELIMITER ;\n\nSELECT 4\n\nSELECT 5";
  assert.deepEqual(texts(ddl, OPT.mysql), ["CREATE PROCEDURE p() BEGIN SELECT 1;\n\nSELECT 2; END", "SELECT 4", "SELECT 5"]);
  // blank lines before a DELIMITER line end the statement before it
  assert.deepEqual(texts("SELECT 1\n\nDELIMITER //\nSELECT 2//\nDELIMITER ;\nSELECT 3", OPT.mysql), ["SELECT 1", "SELECT 2", "SELECT 3"]);
  // not a command: without an argument, not first on its line, inside a statement, other dialects
  assert.deepEqual(texts("DELIMITER\nSELECT 1;\nSELECT 2\nDELIMITER //\n;", OPT.mysql), ["DELIMITER\nSELECT 1", "SELECT 2\nDELIMITER //"]);
  assert.deepEqual(texts("SELECT 1; DELIMITER //\nSELECT 2;", OPT.mysql), ["SELECT 1", "DELIMITER //\nSELECT 2"]);
  assert.deepEqual(texts("DELIMITER;\nSELECT 2;", OPT.mysql), ["DELIMITER", "SELECT 2"]);
  assert.deepEqual(texts("DELIMITER //\nSELECT 2;", OPT.postgres), ["DELIMITER //\nSELECT 2"]);
  // the rest of its line is ignored; a delimiter inside strings / comments / names doesn't count
  assert.deepEqual(texts("DELIMITER // ignored\nSELECT '//', `a//b` /* // */ FROM t//\nSELECT 3//", OPT.mysql), ["SELECT '//', `a//b` /* // */ FROM t", "SELECT 3"]);
  // a word ends at the delimiter
  assert.deepEqual(texts("DELIMITER $$\nSELECT abc$$SELECT 2$$", OPT.mysql), ["SELECT abc", "SELECT 2"]);
  // incremental re-split through a DELIMITER block equals a full split
  let text = sql;
  let prev = S.splitStatements(text, OPT.mysql);
  for (const [at, ins] of [[sql.indexOf("FOR EACH ROW"), "x "], [sql.indexOf("$$"), "//"], [sql.indexOf("DELIMITER ;"), "\n"], [5, "\n\n"], [sql.length, ";"]]) {
    const e = edit(text, at, at, ins);
    const next = S.resplitStatements(prev, e.text, e.ch, OPT.mysql);
    assert.deepEqual(next, S.splitStatements(e.text, OPT.mysql));
    text = e.text;
    prev = next;
  }
});

/** scripts/fixtures/split-corpus.txt: the golden corpus shared with Run SQL file (crates/datatrip-core/src/script_split_tests.rs). */
function sharedCorpus() {
  const text = readFileSync(new URL("./fixtures/split-corpus.txt", import.meta.url), "utf8");
  const cases = [];
  let cur = null;
  let part = null;
  for (const line of text.split("\n")) {
    const m = /^@@ case (.*) \| (.*)$/.exec(line);
    if (m) {
      cur = { name: m[1], dialects: m[2].trim().split(/\s+/), sql: [], stmts: [] };
      part = cur.sql;
    } else if (cur && line === "@@ stmt") {
      part = [];
      cur.stmts.push(part);
    } else if (cur && line === "@@ end") {
      cases.push({ name: cur.name, dialects: cur.dialects, sql: cur.sql.join("\n"), stmts: cur.stmts.map((l) => l.join("\n")) });
      cur = null;
    } else if (cur) part.push(line);
  }
  return cases;
}

test("shared golden corpus (the same statements as Run SQL file), with and without blank-line rules", () => {
  const cases = sharedCorpus();
  assert.ok(cases.length >= 10);
  for (const c of cases) {
    for (const d of c.dialects) {
      assert.ok(DIALECTS.includes(d), c.name);
      for (const blank of [false, true]) {
        assert.deepEqual(texts(c.sql, { ...OPT[d], blankLines: blank }), c.stmts, `${c.name} (${d}, blankLines=${blank})`);
      }
    }
  }
});

// ---------------------------------------------------------------- dialect comments and quoted names

test("MySQL: -- starts a comment only before whitespace / a control character / the end", () => {
  const my = OPT.mysql;
  assert.equal(my.dashCommentSpace, true);
  assert.deepEqual(texts("SELECT 5--1; DELETE FROM t", my), ["SELECT 5--1", "DELETE FROM t"]);
  assert.deepEqual(texts("SELECT 5 --1;\nDELETE FROM t;", my), ["SELECT 5 --1", "DELETE FROM t"]);
  assert.deepEqual(texts("SELECT 5-- 1; DELETE FROM t", my), ["SELECT 5-- 1; DELETE FROM t"]);
  assert.deepEqual(texts("SELECT 5--\t1; DELETE FROM t", my), ["SELECT 5--\t1; DELETE FROM t"]);
  assert.deepEqual(texts("SELECT 5--\x01; DELETE FROM t", my), ["SELECT 5--\x01; DELETE FROM t"]);
  assert.deepEqual(texts("SELECT 5--\n;DELETE FROM t", my), ["SELECT 5--", "DELETE FROM t"]);
  assert.deepEqual(texts("SELECT 5;--", my), ["SELECT 5"], "-- at the very end is a comment");
  // a `--x` is not a comment, so its ' opens a string as the server sees it
  assert.deepEqual(texts("SELECT 1--'x;y'\n;SELECT 2", my), ["SELECT 1--'x;y'", "SELECT 2"]);
  // other dialects: -- is always a comment
  for (const d of ["postgres", "sqlite", "mssql"]) assert.deepEqual(texts("SELECT 5--1; DELETE FROM t", OPT[d]), ["SELECT 5--1; DELETE FROM t"], d);
  // blank-line rules see the same tokens: `5--1` is an expression, `x --1` ends in a number
  assert.deepEqual(texts("SELECT 5--\n\nSELECT 1", my), ["SELECT 5--", "SELECT 1"], "`--` + newline is a comment");
  assert.deepEqual(texts("SELECT 5 -\n\nSELECT 1", my), ["SELECT 5 -\n\nSELECT 1"], "a trailing operator continues");
  assert.deepEqual(texts("SELECT 1\n\n--x\nSELECT 2", my), ["SELECT 1\n\n--x\nSELECT 2"], "--x is code, not a comment");
  assert.deepEqual(texts("SELECT 1\n\n-- x\nSELECT 2", my), ["SELECT 1", "-- x\nSELECT 2"]);
});

test("SQL Server: ]] inside [..] is an escaped ]; SQLite [names] have no escape", () => {
  assert.deepEqual(texts("SELECT [a]]; DELETE FROM t; x] FROM t; SELECT 2", OPT.mssql), ["SELECT [a]]; DELETE FROM t; x] FROM t", "SELECT 2"]);
  assert.deepEqual(texts("SELECT [a]]\n\nb] FROM t\n\nSELECT 2", OPT.mssql), ["SELECT [a]]\n\nb] FROM t", "SELECT 2"]);
  assert.deepEqual(texts("SELECT [a]]; DELETE FROM t", OPT.sqlite), ["SELECT [a]]", "DELETE FROM t"]);
  assert.equal(OPT.sqlite.bracketEscapes, false);
  // the default (no options) keeps the SQL Server rule
  assert.equal(texts("SELECT [a]]; b] FROM t", {}).length, 1);
});

test("block comments nest in PostgreSQL and SQL Server, not in MySQL / SQLite", () => {
  const sql = "/* a /* b */ ; DELETE FROM t; */ SELECT 1";
  for (const d of ["postgres", "mssql"]) assert.deepEqual(texts(sql, OPT[d]), ["/* a /* b */ ; DELETE FROM t; */ SELECT 1"], d);
  for (const d of ["mysql", "sqlite"]) assert.deepEqual(texts(sql, OPT[d]), ["DELETE FROM t", "*/ SELECT 1"], d);
  // blank lines inside a nested comment never split; after a non-nested one they are SQL again
  const blank = "SELECT 1 /* a /* b */\n\nSELECT 2 */\n\nSELECT 3";
  assert.deepEqual(texts(blank, OPT.postgres), ["SELECT 1 /* a /* b */\n\nSELECT 2 */", "SELECT 3"]);
  assert.deepEqual(texts(blank, OPT.mysql), ["SELECT 1 /* a /* b */", "SELECT 2 */\n\nSELECT 3"], "the stray */ ends in an operator");
  assert.deepEqual(texts("SELECT 1 /*/ x */\n\nSELECT 2", OPT.mysql), ["SELECT 1 /*/ x */", "SELECT 2"], "/*/ doesn't close itself");
});

// ---------------------------------------------------------------- property tests

function rng(seed) {
  return (n) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
}

/**
 * Corpus of complete statements per dialect (many with blank lines inside that must not split). Flags: `last` — the
 * statement never splits from what follows (routines, IF / WHILE, MERGE, …), `setBlock` — a following SET continues
 * it, `ctas` — MySQL CREATE TABLE with its query (a later SELECT is a new statement).
 */
const COMMON_CORPUS = [
  "SELECT 1",
  REPORT.split("\n").slice(0, 3).join("\n"),
  REPORT.split("\n").slice(5).join("\n"),
  "DELETE FROM orders\n\nWHERE id = 1",
  "UPDATE t SET a = 1\n\n-- note\nWHERE id = 5",
  "UPDATE t\n\nSET a = 2\n\nWHERE id = 6",
  "INSERT INTO t (a)\n\nSELECT a FROM s",
  "INSERT INTO t (a, b)\n\nVALUES (1,\n\n2)",
  "WITH x AS (select 1)\n\nSELECT * FROM x",
  "WITH x AS (\n\n  SELECT 1\n\n)\n\n, y AS (SELECT 2)\n\nSELECT * FROM x, y",
  "SELECT 1\nUNION ALL\n\nSELECT 2",
  "SELECT 1\n\nUNION\n\nSELECT 2",
  "SELECT a,\n\n  b\nFROM t",
  "SELECT *\nFROM t\nWHERE a =\n\n  1",
  "SELECT 'x\n\ny' AS s",
  "SELECT a -- c\n\n/* x\n\nSELECT 1 */\nFROM t",
  "SELECT CASE WHEN a = 1 THEN 'a'\n\nELSE 'b' END AS c FROM t",
  "DELETE FROM t\n\nWHERE id IN (\n\nSELECT id FROM s)",
  "SELECT a FROM t\n\nJOIN s ON s.id = t.id\n\nWHERE t.x > 0\n\nORDER BY a",
  "CREATE TABLE t AS\n\nSELECT 1 AS a",
  "CREATE VIEW v AS\n\nSELECT 1 AS a",
  "CREATE VIEW v\n\nAS\n\nSELECT 1 AS a",
  "CREATE INDEX i ON t (a)",
  "DROP TABLE t",
  "ALTER TABLE t ADD c INT",
  "ALTER TABLE t\n\nDROP COLUMN c",
  "SELECT * FROM t FOR UPDATE",
  "EXPLAIN\n\nSELECT 1",
  "SELECT 1 FROM t WHERE a IN (1,\n\n2)",
  "INSERT INTO t DEFAULT VALUES",
  "COMMIT",
  "ROLLBACK",
  "UPDATE t SET a = 1 WHERE id = (\n\n  SELECT max(id) FROM t)",
  "SELECT a\n\nFROM t\n\nWHERE b = 'x'",
  "VALUES (1),\n\n(2)",
];
const CORPUS = {
  postgres: [
    ...COMMON_CORPUS,
    "UPDATE t SET a = 1\n\nFROM s\n\nWHERE s.id = t.id",
    "DO $$\nBEGIN\n\n  PERFORM 1;\n\nEND $$",
    "INSERT INTO t VALUES (1)\n\nON CONFLICT (id)\n\nDO UPDATE SET a = 2",
    "DELETE FROM t USING\n\nother o WHERE o.id = t.id",
    "EXPLAIN (ANALYZE, BUFFERS)\n\nSELECT 1",
    "EXPLAIN ANALYZE\n\nUPDATE t SET a = 1",
    "WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r WHERE n < 5)\n\nSELECT * FROM r",
    "WITH d AS (DELETE FROM t RETURNING *)\n\nINSERT INTO log SELECT * FROM d",
    "COPY (\n\nSELECT 1) TO STDOUT",
    "CREATE TEMP TABLE tt (a int) ON COMMIT DROP",
    { sql: "CREATE TRIGGER trg AFTER INSERT ON t FOR EACH ROW EXECUTE FUNCTION f()", last: true },
    { sql: "CREATE RULE r AS ON DELETE TO t DO INSTEAD\n\nUPDATE t SET deleted = true", last: true },
    { sql: "CREATE FUNCTION f() RETURNS int AS $$\n  SELECT 1;\n\n  SELECT 2\n$$ LANGUAGE sql", last: true },
    { sql: "ALTER DEFAULT PRIVILEGES IN SCHEMA s\n\nGRANT SELECT ON TABLES TO r", last: true },
    { sql: "MERGE INTO t USING s ON t.id = s.id\nWHEN MATCHED THEN\n\nUPDATE SET a = s.a\n\nWHEN NOT MATCHED THEN\n\nINSERT VALUES (s.id, s.a)", last: true },
    "COMMENT ON TABLE t IS 'x'",
    "VACUUM\n\nANALYZE t",
    "VACUUM t",
    "SET search_path TO\n\npublic",
    "SHOW search_path",
    "TRUNCATE t",
    "GRANT SELECT ON t TO u",
    "REVOKE\n\nSELECT ON t FROM u",
    "LOCK TABLE t IN ACCESS EXCLUSIVE MODE",
    "SELECT now() AT TIME ZONE 'UTC'",
    "CREATE TABLE t2 (LIKE t)",
    "CREATE TABLE p1 PARTITION OF p\n\nFOR VALUES IN (1)",
    "INSERT INTO t\n\nWITH x AS (SELECT 1)\n\nSELECT * FROM x",
    "UPDATE t SET a = 1 FROM s WHERE s.id = t.id RETURNING *",
    "SELECT 1\n\nINTERSECT\n\nSELECT 1",
    "DECLARE c CURSOR FOR\n\nSELECT 1",
    "PREPARE p AS\n\nSELECT 1",
    "SELECT a::\n\ntext FROM t",
    "BEGIN",
    "BEGIN ISOLATION LEVEL SERIALIZABLE",
    "START TRANSACTION",
    "SELECT $q$ a\n\nSELECT 1 $q$",
    "SELECT 1 /* a /* b */ ;\n\nDELETE FROM t */ FROM t",
  ],
  mysql: [
    ...COMMON_CORPUS,
    "REPLACE INTO t VALUES (1)",
    "INSERT INTO t SET a = 1",
    "INSERT INTO t (a)\n\nVALUES (1)\n\nON DUPLICATE KEY\n\nUPDATE a = 2",
    { sql: "CREATE TABLE t2\n\nSELECT * FROM t", ctas: true },
    { sql: "CREATE TABLE t3 (a INT)\n\nSELECT 1 AS a", ctas: true },
    "SELECT * FROM t\n\nUSE INDEX (i)",
    "SELECT * FROM t\n\nLOCK IN SHARE MODE",
    "SELECT a # c\n\nFROM t",
    "START TRANSACTION",
    "BEGIN",
    "SHOW TABLES",
    "USE db",
    "DESCRIBE t",
    "SET @a = 1",
    "UPDATE a JOIN b ON a.id = b.id\n\nSET a.x = b.x",
    "CALL p(1)",
    "EXPLAIN FORMAT=JSON\n\nSELECT 1",
    { sql: "CREATE TRIGGER trg BEFORE INSERT ON t FOR EACH ROW\n\nSET NEW.a = 1", last: true },
    { sql: "CREATE EVENT e ON SCHEDULE EVERY 1 DAY DO\n\nDELETE FROM log", last: true },
    { sql: "CREATE DEFINER=root@localhost PROCEDURE p()\n\nSELECT 1", last: true },
    "SELECT 'it\\'s\n\nok'",
    "SELECT 5--1",
    "SELECT 5 --1\nFROM t",
    "SELECT 1 /* a /* b */ FROM t",
    "TRUNCATE TABLE t",
    "GRANT SELECT ON db.* TO u",
  ],
  sqlite: [
    ...COMMON_CORPUS,
    "PRAGMA foreign_keys = ON",
    "ATTACH DATABASE 'x.db' AS x",
    "INSERT OR REPLACE INTO t VALUES (1)",
    "REPLACE INTO t VALUES (1)",
    "VACUUM",
    "BEGIN",
    "BEGIN IMMEDIATE",
    "SELECT [a\n\nb] FROM t",
    "SELECT 1 /* a /* b */ FROM t",
    "EXPLAIN QUERY PLAN\n\nSELECT 1",
    "ANALYZE",
    { sql: "CREATE TRIGGER trg AFTER INSERT ON t\nBEGIN\n\n  UPDATE c SET n = n + 1\n\nEND", last: true },
  ],
  mssql: [
    ...COMMON_CORPUS,
    "SELECT TOP 10 * FROM t",
    "SELECT [a]]\n\nb] FROM t",
    "SELECT 1 /* a /* b */ ;\n\nSELECT 2 */ FROM t",
    "SELECT [a\n\nb] FROM t",
    "UPDATE t WITH (ROWLOCK)\n\nSET a = 1",
    "SELECT * FROM t\n\nWITH (NOLOCK)",
    "DECLARE @x INT = 1",
    "SET NOCOUNT ON",
    "EXEC sp_who",
    "INSERT INTO t\n\nEXEC p",
    "BEGIN TRAN",
    "COMMIT TRAN",
    { sql: "IF OBJECT_ID('t') IS NOT NULL\n\nDROP TABLE t", last: true },
    { sql: "IF @x = 1\nBEGIN\n  SELECT 1\n\n  UPDATE t SET a = 1\nEND\nELSE\n\nBEGIN\n  SELECT 2\nEND", last: true },
    "BEGIN\n  SELECT 1\n\n  DELETE FROM t WHERE id = 1\nEND",
    "BEGIN TRY\n  SELECT 1\n\n  SELECT 2\nEND TRY\nBEGIN CATCH\n\n  SELECT 3\nEND CATCH",
    { sql: "WHILE @i < 10\n\nSET @i = @i + 1", last: true },
    { sql: "CREATE PROCEDURE p AS\n\nSELECT 1\n\nUPDATE t SET a = 1", last: true },
    { sql: "MERGE t USING s ON t.id = s.id\nWHEN MATCHED THEN\n\nDELETE", last: true },
    "WAITFOR DELAY '00:00:01'",
    "PRINT 'x'",
    "SAVE TRANSACTION s1",
    "TRUNCATE TABLE t",
    "WITH cte AS (SELECT 1 AS a)\n\nSELECT * FROM cte",
    "DENY SELECT ON t TO u",
  ],
};
const entry = (c) => (typeof c === "string" ? { sql: c } : c);
const firstWord = (s) => (/^\s*(?:(?:--[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*([A-Za-z]+)/.exec(s)?.[1] ?? "").toUpperCase();
const DANGEROUS = new Set(["UPDATE", "DELETE", "TRUNCATE", "DROP", "ALTER"]);
/** True when a statement `b` (after blank lines) may not split from `a` by the documented conservative rules. */
function staysJoined(d, a, b) {
  if (a.last) return true;
  if (/\b(VACUUM|FREEZE|VERBOSE)\s*$/i.test(a.sql) && /^ANALYZE\b/i.test(b.sql)) return true; // VACUUM ↵ ANALYZE
  const w = firstWord(b.sql);
  if (w === "SET" && /\b(UPDATE|INSERT|REPLACE|MERGE|ALTER|CREATE)\b/i.test(a.sql)) return true;
  return false;
}
const JOINERS = [
  ["", "\n\n", ""],
  ["", "\n\n\n", ""],
  ["", "\n \t\n", ""],
  ["", "\r\n\r\n", ""],
  ["  -- trailing", "\n\n", ""],
  ["\n-- about the previous one", "\n\n", ""],
  ["", "\n\n", "-- next\n"],
  ["", "\n\n", "/* next\n\n one */\n"],
  ["", "\n\n", "-- a\n\n-- b\n"],
];

test("property: blank-line joins of complete statements split back into exactly those statements", () => {
  const r = rng(4242);
  for (const d of DIALECTS) {
    const corpus = CORPUS[d].map(entry);
    let checked = 0;
    for (let round = 0; round < 1500; round++) {
      const k = 2 + r(5);
      const picks = [];
      for (let j = 0; j < k; j++) picks.push(corpus[r(corpus.length)]);
      if (picks.some((p, j) => j + 1 < picks.length && staysJoined(d, p, picks[j + 1]))) continue;
      checked++;
      let sql = "";
      const expected = [];
      let lead = "";
      for (let j = 0; j < k; j++) {
        const jn = j + 1 < k ? JOINERS[r(JOINERS.length)] : ["", "", ""];
        const exp = lead + picks[j].sql + jn[0];
        expected.push(exp);
        sql += picks[j].sql + jn[0] + jn[1] + jn[2];
        lead = jn[2];
      }
      const st = S.splitStatements(sql, OPT[d]);
      assert.deepEqual(
        st.map((s) => s.text),
        expected,
        `${d} round ${round}: ${JSON.stringify(sql)}`,
      );
      // ▶ on each statement's first SQL line
      for (let j = 0; j < k; j++) assert.equal(firstWord(sql.slice(st[j].contentStart)), firstWord(picks[j].sql));
      // resplit from scratch-ish: removing and re-adding the whole text gives the same
      assert.deepEqual(S.resplitStatements(S.splitStatements("", OPT[d]), sql, { fromA: 0, toA: 0, fromB: 0, toB: sql.length }, OPT[d]), st);
    }
    assert.ok(checked > 800, `${d}: ${checked} joins checked`);
  }
});

/**
 * Reference lexer (independent of the splitter), per dialect: whitespace offsets outside strings, quoted names,
 * comments and dollar bodies (`gaps`: blank lines may go there) and the top-level `;` that end a statement with
 * content (`ends`). Dialect rules: MySQL backslash escapes in '…' "…", `#` comments, `--` a comment only before
 * whitespace / a control character / the end; [names] in SQL Server (`]]` escapes) and SQLite (no escape); block
 * comments nest in PostgreSQL and SQL Server; PostgreSQL $tag$ bodies (not right after a name character).
 */
function lex(sql, d) {
  const gapsOut = [];
  const ends = [];
  const n = sql.length;
  const my = d === "mysql";
  const nests = d === "postgres" || d === "mssql";
  const ident = (c) => c !== undefined && /[A-Za-z0-9_$\u0080-\uffff]/.test(c);
  let content = false;
  let i = 0;
  while (i < n) {
    const c = sql[i];
    const nx = sql[i + 1];
    if ((c === "-" && nx === "-" && (!my || i + 2 >= n || /[\s\x00-\x1f]/.test(sql[i + 2]))) || (c === "#" && my)) {
      while (i < n && sql[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && nx === "*") {
      let depth = 1;
      let j = i + 2;
      while (j < n && depth > 0) {
        if (nests && sql[j] === "/" && sql[j + 1] === "*") {
          depth++;
          j += 2;
        } else if (sql[j] === "*" && sql[j + 1] === "/") {
          depth--;
          j += 2;
        } else j++;
      }
      i = j;
      continue;
    }
    if (c === ";") {
      if (content) ends.push(i);
      content = false;
      i++;
      continue;
    }
    if (c === " " || c === "\n" || c === "\t" || c === "\r") {
      gapsOut.push(i);
      i++;
      continue;
    }
    content = true;
    if (c === "'" || c === '"' || c === "`" || (c === "[" && (d === "mssql" || d === "sqlite"))) {
      const close = c === "[" ? "]" : c;
      let j = i + 1;
      while (j < n) {
        if (my && c !== "`" && sql[j] === "\\") {
          j += 2;
          continue;
        }
        if (sql[j] === close) {
          if (sql[j + 1] === close && (c !== "[" || d === "mssql")) {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      i = j + 1;
      continue;
    }
    if (c === "$" && d === "postgres" && !ident(sql[i - 1])) {
      const m = /^\$([A-Za-z_]\w*)?\$/.exec(sql.slice(i));
      if (m) {
        const e = sql.indexOf(m[0], i + m[0].length);
        i = e < 0 ? n : e + m[0].length;
        continue;
      }
    }
    i++;
  }
  return { gaps: gapsOut.filter((g) => sql[g] === " " || sql[g] === "\n"), ends };
}
const gaps = (sql, d) => lex(sql, d).gaps;

test("property: the ; that end statements are exactly a reference lexer's, per dialect (comments, names, escapes)", () => {
  const alphabet = ["SELECT 1", " ", "\n", "\n\n", ";", "'", "''", '"', "--", "-- ", "--1", "-", "1", "#", "/*", "*/", "/* a /* b */", "[", "]", "]]", "\\", "$$", "x", "\t", "DELETE FROM t", "\x01"];
  const r = rng(2024);
  for (const d of DIALECTS) {
    for (let round = 0; round < 3000; round++) {
      let sql = "";
      const k = 1 + r(14);
      for (let j = 0; j < k; j++) sql += alphabet[r(alphabet.length)];
      const ref = lex(sql, d).ends;
      for (const blank of [false, true]) {
        const st = S.splitStatements(sql, { ...OPT[d], blankLines: blank });
        const semis = st.filter((s) => s.terminated).map((s) => s.endWithTerminator - 1);
        assert.deepEqual(semis, ref, `${d} blankLines=${blank}: ${JSON.stringify(sql)}`);
      }
    }
  }
});

test("property: blank lines added anywhere between the tokens of one statement never split it", () => {
  const r = rng(777);
  for (const d of DIALECTS) {
    for (const c of CORPUS[d].map(entry)) {
      const g = gaps(c.sql, d);
      if (!g.length) continue;
      for (let round = 0; round < 40; round++) {
        // insert blank lines at 1–4 random gaps (from the end so offsets stay valid)
        const at = [...new Set(Array.from({ length: 1 + r(4) }, () => g[r(g.length)]))].sort((a, b) => b - a);
        let sql = c.sql;
        for (const p of at) sql = sql.slice(0, p) + "\n\n" + sql.slice(p);
        const st = S.splitStatements(sql, OPT[d]);
        assert.equal(st.length, 1, `${d}: ${JSON.stringify(sql)} → ${JSON.stringify(st.map((s) => s.text))}`);
      }
    }
  }
});

test("property: a split never yields a fragment starting with UPDATE / DELETE / TRUNCATE / DROP / ALTER that wasn't a statement's start", () => {
  const r = rng(31337);
  for (const d of DIALECTS) {
    const corpus = CORPUS[d].map(entry);
    for (let round = 0; round < 1500; round++) {
      // any join, including the ones that stay joined, and blank lines inside the pieces
      const k = 1 + r(4);
      let sql = "";
      const starts = new Set();
      for (let j = 0; j < k; j++) {
        let piece = corpus[r(corpus.length)].sql;
        const g = gaps(piece, d);
        if (g.length && r(2) === 0) {
          const p = g[r(g.length)];
          piece = piece.slice(0, p) + "\n\n" + piece.slice(p);
        }
        if (j > 0) sql += ["\n\n", "\n\n-- x\n", ";\n\n", "\n"][r(4)];
        starts.add(sql.length);
        sql += piece;
      }
      for (const s of S.splitStatements(sql, OPT[d])) {
        if (DANGEROUS.has(firstWord(sql.slice(s.contentStart)))) {
          assert.ok(starts.has(s.contentStart), `${d}: fragment ${JSON.stringify(s.text)} of ${JSON.stringify(sql)}`);
        }
      }
    }
  }
});

test("statements ended by ; split exactly as without blank-line rules", () => {
  const r = rng(5);
  for (const d of DIALECTS) {
    const corpus = CORPUS[d].map(entry).filter((c) => !c.last && !/;/.test(c.sql.replace(/\$\$[\s\S]*?\$\$|\$q\$[\s\S]*?\$q\$|'[^']*'/g, "")));
    for (let round = 0; round < 300; round++) {
      const k = 1 + r(5);
      const parts = Array.from({ length: k }, () => corpus[r(corpus.length)].sql.replace(/\n\n/g, "\n"));
      const sql = parts.map((p) => p + ";").join(["\n", "\n\n", " "][r(3)]);
      const a = S.splitStatements(sql, OPT[d]);
      const b = S.splitStatements(sql, { ...OPT[d], blankLines: false });
      const core = (x) => x.map((s) => [s.text, s.start, s.end, s.endWithTerminator, s.contentStart, s.terminated]);
      assert.deepEqual(core(a), core(b), `${d}: ${JSON.stringify(sql)}`);
    }
  }
});

// ---------------------------------------------------------------- incremental re-split

function edit(text, from, to, insert) {
  return { text: text.slice(0, from) + insert + text.slice(to), ch: { fromA: from, toA: to, fromB: from, toB: from + insert.length } };
}

test("resplitStatements = splitStatements after random edits, with blank-line rules (every dialect)", () => {
  const pieces = [
    "\n\n", "\n", " ", ";", "'", "--", "/*", "*/", "x", "(", ")", ",", "SELECT 1", "UPDATE t SET a = 1", "DELETE FROM t",
    "WITH x AS (SELECT 1)", "INSERT INTO t", "BEGIN", "END", "CASE", "BEGIN TRAN", "GO", "\nGO\n", "DELIMITER $$\n",
    "DELIMITER ;\n", "$$", "#", "[", "]", "UNION ALL", "AS", "CREATE TABLE t", "EXPLAIN", "\n\nSELECT 2\n\n", "-- c\n\n",
    "ALTER TABLE t", "DROP", "COLUMN", "SET", "IF", "TRY", "CREATE PROCEDURE p AS", "VALUES (1)", "=", "\n\n\n",
    "--1", "-- ", "-", "/* a /* b */", "]]", "[a]]b]", "*/;", "\\",
  ];
  const base = [
    "-- head",
    "SELECT a, b",
    "FROM t",
    "WHERE x = 'p;q'",
    "",
    "",
    "SELECT 2",
    "",
    "UPDATE t",
    "  SET a = 1",
    "",
    " WHERE id = 3;",
    "BEGIN",
    "  SELECT 1;",
    "",
    "  DELETE FROM t",
    "END",
    "",
    "WITH x AS (SELECT 1)",
    "",
    "SELECT * FROM x",
    "",
  ].join("\n");
  for (const d of DIALECTS) {
    const r = rng(d.length * 101 + 7);
    const opts = OPT[d];
    let text = base.repeat(3);
    let prev = S.splitStatements(text, opts);
    for (let k = 0; k < 2500; k++) {
      const from = r(text.length + 1);
      const del = r(4) === 0 ? r(Math.min(30, text.length - from) + 1) : 0;
      const ins = r(3) === 0 ? "" : pieces[r(pieces.length)];
      const e = edit(text, from, from + del, ins);
      const next = S.resplitStatements(prev, e.text, e.ch, opts);
      const full = S.splitStatements(e.text, opts);
      assert.deepEqual(next, full, `${d} edit #${k} at ${from} (-${del} +${JSON.stringify(ins)})`);
      text = e.text;
      prev = next;
      if (text.length > 5000) {
        text = base;
        prev = S.splitStatements(text, opts);
      }
    }
  }
});

test("typing a statement after blank lines adds its ▶ when it starts one; the editor's incremental state agrees", () => {
  const opts = OPT.postgres;
  let text = "SELECT a\nFROM t\nWHERE x = 1\n\n";
  let raw = S.splitStatements(text, opts);
  const marks = () => {
    const lay = R.layoutRunStmts(rawOf(raw), lineAtOf(text));
    return markerLines(text, lay);
  };
  const steps = [];
  for (const ch of "UPDATE t SET a = 2 WHERE id = 1") {
    const e = edit(text, text.length, text.length, ch);
    raw = S.resplitStatements(raw, e.text, e.ch, opts);
    text = e.text;
    assert.deepEqual(raw, S.splitStatements(text, opts));
    steps.push(marks().length);
  }
  // "U", "UP", …: not a statement keyword yet → one ▶; from "UPDATE" (ended by the space) on → two
  assert.equal(steps[0], 1);
  assert.equal(steps.at(-1), 2);
  assert.deepEqual(marks(), [1, 5]);
  assert.equal(S.statementAt(text, 3, opts).text, "SELECT a\nFROM t\nWHERE x = 1", "running the first one never runs the UPDATE");
});

test("resplit stays incremental on a large script without semicolons", () => {
  const opts = OPT.postgres;
  const one = "SELECT o.id, o.total, o.created_at\nFROM shop.public.orders o\nWHERE o.status = 'paid' -- note; x\n  AND o.created_at > now() - INTERVAL '7 days'\n\n";
  let text = one.repeat(20000);
  let prev = S.splitStatements(text, opts);
  assert.equal(prev.length, 20000);
  const N = 200;
  let tInc = 0;
  let tFull = 0;
  for (let k = 0; k < N; k++) {
    const at = Math.floor(text.length / 2) + k * 7;
    const e = edit(text, at, at, k % 10 === 0 ? "\n\n" : "x");
    let t = performance.now();
    const next = S.resplitStatements(prev, e.text, e.ch, opts);
    tInc += performance.now() - t;
    if (k % 40 === 0) {
      t = performance.now();
      const full = S.splitStatements(e.text, opts);
      tFull += (performance.now() - t) * 40;
      assert.deepEqual(next, full);
    }
    text = e.text;
    prev = next;
  }
  console.log(`  blank-line resplit ${(tInc / N).toFixed(2)} ms/edit vs full split ≈ ${(tFull / N).toFixed(2)} ms/edit`);
  assert.ok(tInc * 5 < tFull, "incremental re-split should be much cheaper than a full split");
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
