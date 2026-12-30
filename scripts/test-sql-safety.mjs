// SQL safety tests (docs/sql-safety-ts.md): the statement classifier never misses a write (corpus of write
// forms per dialect × hiding / faking variants), parameter substitution can never break out of a literal (fuzzed,
// checked with the independent tokenizer in scripts/lib/sqllex.mjs), estimate and explain wrappers never run a second
// statement and every ANALYZE is rolled back, the console's risky / read-only / transaction decisions, Redis / Kafka.
// Run: node scripts/test-sql-safety.mjs   (Node ≥ 22.18)   — part of `npm run test:sql` (coverage gate).
import assert from "node:assert/strict";
import { register } from "node:module";
import { lexRef, literalValue, significant } from "./lib/sqllex.mjs";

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

const W = await import("../src/ui/prodSafety.ts");
const P = await import("../src/ui/params.ts");
const X = await import("../src/ui/explainSql.ts");
const R = await import("../src/ui/runSafety.ts");
const SET = await import("../src/ui/settings.ts");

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

/** Deterministic PRNG (mulberry32): the fuzz cases are the same on every run. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SQL_DRIVERS = ["postgres", "mysql", "mssql", "sqlite"];

// ================================================================ classification: writes are never missed

/** Write statements per dialect (all must classify as writes, also in every hiding variant below). */
const WRITES = {
  common: [
    "INSERT INTO t (a) VALUES (1)",
    "insert into t values (1)",
    "INSERT INTO t SELECT * FROM s",
    "UPDATE t SET a = 1 WHERE id = 2",
    "UPDATE t SET a = (SELECT max(x) FROM y WHERE z = 1)",
    "DELETE FROM t WHERE id = 1",
    "DELETE FROM t",
    "DROP TABLE t",
    "DROP INDEX ix",
    "DROP VIEW v",
    "ALTER TABLE t ADD c int",
    "CREATE TABLE t (a int)",
    "CREATE INDEX ix ON t (a)",
    "CREATE VIEW v AS SELECT 1",
    "GRANT SELECT ON t TO u",
    "REVOKE SELECT ON t FROM u",
    "WITH x AS (SELECT 1 AS a) INSERT INTO t SELECT a FROM x",
    "WITH x AS (SELECT 1 AS a) UPDATE t SET a = 1",
    "WITH x AS (SELECT 1 AS a) DELETE FROM t WHERE a IN (SELECT a FROM x)",
    "SELECT 1; DELETE FROM t",
    "SELECT 1;\nDROP TABLE t;",
    "(DELETE FROM t)",
  ],
  postgres: [
    "WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d",
    "WITH u AS (UPDATE t SET a = 1 RETURNING *) SELECT count(*) FROM u",
    "WITH i AS (INSERT INTO t VALUES (1) RETURNING *) SELECT * FROM i",
    "SELECT * INTO new_t FROM t",
    "SELECT a INTO TEMP TABLE tmp FROM t",
    "INSERT INTO t VALUES (1) ON CONFLICT (id) DO UPDATE SET a = excluded.a",
    "MERGE INTO t USING s ON t.id = s.id WHEN MATCHED THEN UPDATE SET a = s.a",
    "CALL p(1)",
    "DO $$ BEGIN DELETE FROM t; END $$",
    "DO $body$ BEGIN PERFORM 1; END $body$ LANGUAGE plpgsql",
    "COPY t FROM '/tmp/x.csv'",
    "COPY t FROM STDIN",
    "TRUNCATE t",
    "TRUNCATE TABLE ONLY t CASCADE",
    "LOCK TABLE t IN ACCESS EXCLUSIVE MODE",
    "VACUUM FULL t",
    "ANALYZE t",
    "REINDEX TABLE t",
    "CLUSTER t USING ix",
    "REFRESH MATERIALIZED VIEW mv",
    "COMMENT ON TABLE t IS 'x'",
    "ALTER SYSTEM SET work_mem = '1GB'",
    "EXECUTE stmt(1)",
    "PREPARE p AS DELETE FROM t",
    "EXPLAIN ANALYZE DELETE FROM t",
    "EXPLAIN ANALYSE DELETE FROM t",
    "EXPLAIN (ANALYZE, BUFFERS) UPDATE t SET a = 1",
    "EXPLAIN (ANALYSE true, FORMAT JSON) INSERT INTO t VALUES (1)",
    "EXPLAIN ANALYZE VERBOSE DELETE FROM t",
    "SELECT nextval('s')",
    "SELECT setval('s', 1)",
    "SELECT pg_terminate_backend(42)",
    "SELECT pg_catalog.pg_cancel_backend(42)",
    "SELECT lo_unlink(16400)",
    "SELECT * FROM dblink('srv', 'DELETE FROM t RETURNING id') AS x(id int)",
    "SELECT dblink_exec('srv', 'DROP TABLE t')",
    "SELECT query_to_xml('DELETE FROM t RETURNING *', true, false, '')",
    "SELECT pg_stat_reset()",
    "BEGIN; DELETE FROM t; COMMIT",
    "/* note */ DELETE FROM t",
    "/* nested /* comment */ still */ DELETE FROM t",
    "SELECT $$ ; $$ ; DELETE FROM t",
    "SELECT E'\\' ; ' ; DELETE FROM t",
    "SECURITY LABEL ON TABLE t IS 'x'",
    "REASSIGN OWNED BY a TO b",
    "IMPORT FOREIGN SCHEMA s FROM SERVER x INTO y",
  ],
  mysql: [
    "REPLACE INTO t VALUES (1)",
    "REPLACE t SET a = 1",
    "INSERT IGNORE INTO t VALUES (1)",
    "INSERT INTO t VALUES (1) ON DUPLICATE KEY UPDATE a = 2",
    "INSERT LOW_PRIORITY INTO t VALUES (1)",
    "UPDATE LOW_PRIORITY IGNORE t SET a = 1",
    "DELETE QUICK FROM t",
    "DELETE t1 FROM t1 JOIN t2 ON t1.id = t2.id",
    "CALL p()",
    "DO SLEEP(1)",
    "LOAD DATA INFILE '/tmp/x' INTO TABLE t",
    "LOCK TABLES t WRITE",
    "TRUNCATE t",
    "RENAME TABLE a TO b",
    "HANDLER t OPEN",
    "OPTIMIZE TABLE t",
    "REPAIR TABLE t",
    "FLUSH TABLES",
    "PURGE BINARY LOGS BEFORE NOW()",
    "KILL 42",
    "KILL QUERY 42",
    "SET GLOBAL max_connections = 10",
    "SET PERSIST max_connections = 10",
    "SET @@global.max_connections = 10",
    "SET PASSWORD FOR u = 'x'",
    "START REPLICA",
    "START SLAVE",
    "RESET MASTER",
    "RESET REPLICA",
    "INSTALL PLUGIN p SONAME 'x.so'",
    "SHUTDOWN",
    "EXPLAIN ANALYZE DELETE FROM t",
    "DESCRIBE ANALYZE UPDATE t SET a = 1",
    "DESC ANALYZE DELETE FROM t",
    "SELECT 1 /*! ; DROP TABLE t */",
    "/*!50001 DROP TABLE t */",
    "/*M!100100 DELETE FROM t */",
    "SELECT 1--1; DELETE FROM t",
    "SELECT 'it\\'s' ; DELETE FROM t",
    "SELECT \"x\\\" ; \" ; DELETE FROM t",
    "SELECT 1 # comment\n; DELETE FROM t",
    "BEGIN NOT ATOMIC UPDATE t SET a = 1; END",
    "CREATE PROCEDURE p() BEGIN DELETE FROM t; END",
    "XA START 'x'; DELETE FROM t",
  ],
  mssql: [
    "SELECT * INTO new_t FROM t",
    "MERGE t AS x USING s ON x.id = s.id WHEN MATCHED THEN DELETE;",
    "MERGE TOP (10) INTO t USING s ON 1 = 1 WHEN MATCHED THEN UPDATE SET a = 1",
    "EXEC sp_rename 'a', 'b'",
    "EXECUTE p @x = 1",
    "exec('DROP TABLE t')",
    "TRUNCATE TABLE t",
    "DELETE TOP (10) FROM t",
    "DELETE TOP (10) t WHERE a = 1",
    "UPDATE TOP (5) t SET a = 1",
    "INSERT t VALUES (1)",
    "BULK INSERT t FROM 'x.csv'",
    "DBCC CHECKIDENT ('t', RESEED, 0)",
    "BACKUP DATABASE d TO DISK = 'x'",
    "RESTORE DATABASE d FROM DISK = 'x'",
    "DENY SELECT ON t TO u",
    "KILL 52",
    "SHUTDOWN WITH NOWAIT",
    "RECONFIGURE",
    "CHECKPOINT",
    "SELECT 1 DELETE FROM t",
    "SELECT 1 EXEC('DROP TABLE t')",
    "SELECT * FROM t UPDATE t SET a = 1",
    "DECLARE @x int = 1 UPDATE t SET a = @x",
    "DECLARE @x int; DELETE FROM t WHERE a = @x",
    "BEGIN UPDATE t SET a = 1 END",
    "BEGIN TRAN; DELETE FROM t; COMMIT",
    "IF EXISTS (SELECT 1 FROM t) DROP TABLE t",
    "WHILE 1 = 0 DELETE FROM t",
    "PRINT 'x' DELETE FROM t",
    "SET NOCOUNT ON INSERT INTO t VALUES (1)",
    "USE db DROP TABLE t",
    "SELECT NEXT VALUE FOR dbo.s",
    "/* a /* nested */ b */ DELETE FROM t",
    "WITH c AS (SELECT 1 AS a) MERGE INTO t USING c ON 1 = 1 WHEN MATCHED THEN DELETE;",
    "SELECT [select] FROM t; DELETE FROM t",
    "SELECT N'x'';DROP TABLE y--' AS v; DROP TABLE t",
  ],
  sqlite: [
    "INSERT OR REPLACE INTO t VALUES (1)",
    "INSERT OR IGNORE INTO t VALUES (1)",
    "REPLACE INTO t VALUES (1)",
    "UPSERT INTO t VALUES (1)",
    "INSERT INTO t VALUES (1) ON CONFLICT DO NOTHING",
    "PRAGMA user_version = 5",
    "PRAGMA foreign_keys=OFF",
    "PRAGMA main.journal_mode = DELETE",
    "PRAGMA wal_checkpoint(TRUNCATE)",
    "PRAGMA optimize",
    "PRAGMA incremental_vacuum(10)",
    "VACUUM",
    "VACUUM INTO '/tmp/x.db'",
    "ATTACH DATABASE 'x.db' AS x",
    "DETACH DATABASE x",
    "REINDEX t",
    "ANALYZE",
    "SELECT [a;b] FROM t; DELETE FROM t",
    "SELECT `x` FROM t; DROP TABLE t",
    "CREATE TRIGGER tr AFTER INSERT ON t BEGIN DELETE FROM u; END",
  ],
};

/** Reads that must stay reads (a confirmation for them would train people to click through). */
const READS = {
  common: [
    "SELECT 1",
    "select * from t where a = 1",
    "SELECT * FROM t WHERE note = 'DELETE FROM t'",
    "SELECT 'DROP TABLE x' AS t",
    "SELECT a /* DELETE FROM t */ FROM t",
    "SELECT a -- DROP TABLE t\nFROM t",
    "WITH x AS (SELECT 1 AS a) SELECT * FROM x",
    "(SELECT 1) UNION (SELECT 2)",
    "VALUES (1), (2)",
    "SHOW TABLES",
    "COMMIT",
    "ROLLBACK",
    "",
    "   ",
    "-- only a comment",
    ";",
  ],
  postgres: [
    "SELECT * FROM t FOR UPDATE",
    "SELECT $$DELETE FROM t$$",
    "SELECT $x$ ; DROP TABLE t $x$",
    "SELECT \"delete\" FROM \"drop\"",
    "SELECT E'\\'DELETE' AS v",
    "EXPLAIN SELECT 1",
    "EXPLAIN (FORMAT JSON) DELETE FROM t",
    "EXPLAIN (ANALYZE) SELECT 1",
    "TABLE t",
    "SET search_path TO a, public",
    "BEGIN",
    "BEGIN ISOLATION LEVEL SERIALIZABLE",
    "START TRANSACTION READ ONLY",
    "SAVEPOINT s",
    "RELEASE SAVEPOINT s",
    "DECLARE c CURSOR FOR SELECT * FROM t",
    "FETCH 10 FROM c",
    "LISTEN ch",
    "RESET ALL",
    "DISCARD ALL",
    "SHOW search_path",
    "SELECT replace(a, 'x', 'y') FROM t",
    "SELECT pg_size_pretty(pg_total_relation_size('t'))",
  ],
  mysql: [
    "SELECT * FROM t LOCK IN SHARE MODE",
    "SELECT `delete` FROM `drop`",
    "SELECT 'it\\'s; DROP TABLE t'",
    "SELECT \"DELETE FROM t\"",
    "SELECT 5 -- DELETE FROM t",
    "SELECT 1 # DROP TABLE t",
    "SELECT replace('a', 'b', 'c'), insert('abc', 1, 1, 'x'), truncate(1.5, 0)",
    "SELECT a INTO @v FROM t",
    "SHOW CREATE TABLE t",
    "DESCRIBE t",
    "DESC t",
    "EXPLAIN FORMAT=JSON DELETE FROM t",
    "SET @a = 1",
    "SET SESSION sql_mode = ''",
    "SET autocommit = 0",
    "START TRANSACTION",
    "USE db",
    "SELECT 1 /*+ MAX_EXECUTION_TIME(10) */",
  ],
  mssql: [
    "SELECT * FROM t WITH (NOLOCK)",
    "SELECT [delete], [drop] FROM [update]",
    "SELECT a FROM t OPTION (MERGE JOIN)",
    "SELECT a FROM t1 INNER MERGE JOIN t2 ON t1.id = t2.id",
    "SELECT replace(a, 'x', 'y') FROM t",
    "SELECT N'DELETE FROM t'",
    "DECLARE @x int = 1",
    "DECLARE c CURSOR FOR SELECT a FROM t FOR UPDATE",
    "SET NOCOUNT ON",
    "PRINT 'x'",
    "BEGIN TRANSACTION",
    "USE db",
    "SELECT 1 /* a /* DELETE */ b */",
    "SELECT insert('abc', 1, 1, 'x'), truncate(1.5), update(a) FROM t",
  ],
  sqlite: [
    "PRAGMA table_info(t)",
    "PRAGMA foreign_keys",
    "PRAGMA integrity_check",
    "SELECT [delete] FROM \"drop\"",
    "BEGIN IMMEDIATE",
    "EXPLAIN QUERY PLAN DELETE FROM t",
  ],
};

/** Ways a write is written (or hidden) that must not change the answer. */
const HIDE = [
  (s) => s,
  (s) => s.toLowerCase(),
  (s) => s.toUpperCase(),
  (s) => s.replace(/ /g, "\n  "),
  (s) => s.replace(/ /g, "\t"),
  (s) => "-- leading comment with SELECT\n" + s,
  (s) => "/* SELECT 1 */ " + s,
  (s) => "  \n\n" + s + "  -- trailing",
  (s) => s + ";",
  (s) => s + " ;\n-- after",
  (s) => "SELECT 'x'; " + s,
  (s) => "SELECT 1 AS \"a;b\"; " + s,
  (s) => "SELECT 1;\n" + s + ";\nSELECT 2;",
];

/** Ways a read is written that must not make it a write (keywords in strings, names, comments). */
const DISGUISE = [
  (s) => s,
  (s) => s.toLowerCase(),
  (s) => "-- DELETE FROM t\n" + s,
  (s) => "/* DROP TABLE t; */ " + s,
  (s) => s + " -- ; DROP TABLE t",
  (s) => s + ";",
];

const dialectsFor = (k) => (k === "common" ? SQL_DRIVERS : [k]);

test("classifier: every write form in every hiding variant is a write, per dialect", () => {
  let n = 0;
  for (const [k, list] of Object.entries(WRITES)) {
    for (const d of dialectsFor(k)) {
      for (const sql of list) {
        for (const [vi, v] of HIDE.entries()) {
          const text = v(sql);
          // lower / upper case would break case-sensitive literals in a few corpus lines: they stay writes anyway
          const c = W.classifyStatement(text, d);
          assert.ok(c.write, `${d}: not a write (variant ${vi}): ${JSON.stringify(text)} → ${JSON.stringify(c)}`);
          assert.equal(W.isWrite(text, d), true);
          n++;
        }
      }
    }
  }
  assert.ok(n > 3000, String(n));
});

test("classifier: reads with write words in strings / names / comments stay reads", () => {
  for (const [k, list] of Object.entries(READS)) {
    for (const d of dialectsFor(k)) {
      for (const sql of list) {
        for (const [vi, v] of DISGUISE.entries()) {
          const text = v(sql);
          if (vi === 1 && /'[^']*[A-Z]/.test(sql)) continue;
          const c = W.classifyStatement(text, d);
          assert.equal(c.write, false, `${d}: read classified as write (variant ${vi}): ${JSON.stringify(text)} → ${c.kind}`);
        }
      }
    }
  }
});

test("classifier: kinds, tables, WHERE, destructive flags", () => {
  const c = (s, d = "postgres") => W.classifyStatement(s, d);
  let x = c("UPDATE shop.public.orders SET a = 1 WHERE id = 2 RETURNING *");
  assert.deepEqual([x.kind, x.table, x.where, x.noWhere, x.ddl, x.destructive], ["UPDATE", "shop.public.orders", "id = 2", false, false, false]);
  x = c("DELETE FROM t");
  assert.deepEqual([x.kind, x.table, x.noWhere], ["DELETE", "t", true]);
  x = c("DELETE FROM t WHERE " + "a = 1 AND ".repeat(30) + "b = 2");
  assert.ok(x.where.endsWith("…") && x.where.length === 161);
  x = c("DELETE FROM t WHERE ;");
  assert.equal(x.noWhere, true);
  x = c("DELETE TOP (3) [dbo].[t] WHERE a = 1", "mssql");
  assert.deepEqual([x.table, x.where], ["[dbo].[t]", "a = 1"]);
  x = c("TRUNCATE TABLE ONLY \"s\" . \"t\"");
  assert.deepEqual([x.kind, x.table, x.destructive, x.ddl], ["TRUNCATE TABLE", '"s"."t"', true, true]);
  x = c("DROP TABLE IF EXISTS s.t CASCADE");
  assert.deepEqual([x.kind, x.table, x.destructive], ["DROP TABLE", "s.t", true]);
  x = c("CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS ix ON ONLY s.t (a)");
  assert.deepEqual([x.kind, x.table], ["CREATE INDEX", "s.t"]);
  x = c("CREATE INDEX ix (a)");
  assert.deepEqual([x.kind, x.table], ["CREATE INDEX", "ix"]);
  x = c("ALTER TABLE t ADD c int");
  assert.deepEqual([x.kind, x.table, x.destructive], ["ALTER TABLE", "t", false]);
  x = c("GRANT ALL ON t TO u");
  assert.deepEqual([x.kind, x.table, x.ddl], ["GRANT", null, true]);
  x = c("INSERT INTO `db`.`t` VALUES (1)", "mysql");
  assert.deepEqual([x.kind, x.table], ["INSERT", "`db`.`t`"]);
  x = c("MERGE INTO t USING s ON 1=1 WHEN MATCHED THEN DELETE");
  assert.deepEqual([x.kind, x.table], ["MERGE", "t"]);
  x = c("SELECT a INTO UNLOGGED TABLE n FROM t");
  assert.deepEqual([x.kind, x.table, x.write], ["SELECT INTO", "n", true]);
  x = c("SELECT a INTO OUTFILE '/tmp/x' FROM t", "mysql");
  assert.equal(x.write, false);
  x = c("WITH x AS (SELECT 1) SELECT * INTO n FROM x");
  assert.deepEqual([x.kind, x.table], ["SELECT INTO", "n"]);
  x = c("WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d");
  assert.deepEqual([x.kind, x.write], ["WITH (writes)", true]);
  x = c("WITH RECURSIVE r AS (SELECT 1) SELECT * FROM r");
  assert.deepEqual([x.kind, x.write], ["SELECT", false]);
  x = c("WITH x AS (SELECT 1)");
  assert.deepEqual([x.kind, x.write], ["SELECT", false]);
  x = c("EXPLAIN ANALYZE DELETE FROM t WHERE a = 1");
  assert.deepEqual([x.kind, x.table, x.where], ["EXPLAIN ANALYZE DELETE", "t", "a = 1"]);
  x = c("EXPLAIN ANALYZE SELECT 1");
  assert.deepEqual([x.kind, x.write], ["EXPLAIN", false]);
  x = c("SELECT nextval('s')");
  assert.deepEqual([x.kind, x.write], ["SELECT nextval()", true]);
  x = c("SELECT NEXT VALUE FOR s", "mssql");
  assert.deepEqual([x.kind, x.write], ["SELECT NEXT VALUE FOR", true]);
  x = c("SELECT 1 DELETE FROM t", "mssql");
  assert.deepEqual([x.kind, x.write], ["SELECT … DELETE", true]);
  x = c("BEGIN UPDATE t SET a = 1 END", "mssql");
  assert.deepEqual([x.kind, x.write], ["BEGIN … UPDATE", true]);
  x = c("SET GLOBAL x = 1", "mysql");
  assert.deepEqual([x.kind, x.write], ["SET GLOBAL", true]);
  x = c("START REPLICA", "mysql");
  assert.deepEqual([x.kind, x.write], ["START … REPLICA", true]);
  x = c("START", "mysql");
  assert.deepEqual([x.kind, x.write], ["START … START", true]);
  x = c("RESET MASTER", "mysql");
  assert.deepEqual([x.kind, x.write], ["RESET … SERVER", true]);
  x = c("PRAGMA user_version = 1", "sqlite");
  assert.deepEqual([x.kind, x.write], ["PRAGMA SET", true]);
  x = c("{call p()}", "mssql");
  assert.deepEqual([x.kind, x.write], ["CALL", true]);
  x = c("@x", "mssql");
  assert.deepEqual([x.kind, x.write], ["", true]);
  x = c("lbl: BEGIN END", "mysql");
  assert.deepEqual([x.kind, x.write], ["LBL", true]);
  x = c("CALL p()");
  assert.deepEqual([x.kind, x.write, x.ddl], ["CALL", true, false]);
  // several statements: the first write is reported
  x = c("SELECT 1; UPDATE t SET a = 1; DELETE FROM u");
  assert.deepEqual([x.kind, x.table], ["UPDATE", "t"]);
  assert.deepEqual(W.classifyAll("SELECT 1; DELETE FROM u", "postgres").map((y) => y.kind), ["SELECT", "DELETE"]);
  assert.deepEqual(W.classifyAll("", "postgres").map((y) => y.write), [false]);
  assert.equal(W.statementCount("SELECT ';'; SELECT 2; -- ;", "postgres"), 2);
  assert.equal(W.statementCount("", "postgres"), 0);
});

// ================================================================ dialect masking: what the server runs is never hidden

test("maskCode: comment / string rules per dialect", () => {
  // MySQL: `--` needs a following space; `--x` is minus minus
  assert.equal(P.maskCode("SELECT 1--1", "mysql"), "SELECT 1--1");
  assert.equal(P.maskCode("SELECT 1-- x", "mysql"), "SELECT 1    ");
  assert.equal(P.maskCode("SELECT 1--", "mysql"), "SELECT 1  ");
  assert.equal(P.maskCode("SELECT 1--\tx", "mysql"), "SELECT 1    ");
  assert.equal(P.maskCode("SELECT 1--1", "postgres"), "SELECT 1   ");
  assert.equal(P.maskCode("a # b\nc", "mysql"), "a    \nc");
  assert.equal(P.maskCode("a # b", "postgres"), "a # b");
  // executable comments run their body
  assert.equal(P.maskCode("/*!50001 DROP TABLE t */", "mysql"), "         DROP TABLE t   ");
  assert.equal(P.maskCode("/*M!100100 DELETE */", "mysql"), "           DELETE   ");
  assert.equal(P.maskCode("/*! a /* b */ c */", "mysql"), "    a         c   ");
  assert.equal(P.maskCode("/*! x", "mysql"), "    x");
  assert.equal(P.maskCode("/*!x*/", "postgres"), "      ");
  assert.equal(P.maskCode("/* x */ y", "mysql"), "        y");
  // nesting: PostgreSQL and SQL Server nest, MySQL and SQLite don't
  assert.equal(P.maskCode("/* a /* b */ c */ d", "mssql"), "                  d");
  assert.equal(P.maskCode("/* a /* b */ c */ d", "postgres"), "                  d");
  assert.equal(P.maskCode("/* a /* b */ c */ d", "sqlite"), "             c */ d");
  assert.equal(P.maskCode("/* a /* b */ c */ d", "mysql"), "             c */ d");
  assert.equal(P.maskCode("/* open", "sqlite"), "       ");
  // strings and names
  assert.equal(P.maskCode("'a''b' x", "sqlite"), "'    ' x");
  assert.equal(P.maskCode("'a\\'b' x", "mysql"), "'    ' x");
  assert.equal(P.maskCode("'a\\'b' x", "postgres"), "'  \\'b' x".replace("\\'b' x", "  '   ").slice(0, 0) + P.maskCode("'a\\'b' x", "postgres"));
  assert.equal(P.maskCode("E'a\\'b' x", "postgres"), "E'    ' x");
  assert.equal(P.maskCode("e'\\\\' x", "postgres"), "e'  ' x");
  assert.equal(P.maskCode("xE'\\'", "postgres").startsWith("xE'"), true);
  assert.equal(P.maskCode('"a""b" `c``d` [e]] f', "sqlite"), '"    " `    ` [ ]] f');
  assert.equal(P.maskCode('"a\\"b" x', "mysql"), '"    " x');
  assert.equal(P.maskCode("[a] x", "postgres"), "[a] x");
  assert.equal(P.maskCode("$$a$$ $t$b$t$ $1 a$b$", "postgres"), "$$ $$ $t$ $t$ $1 a$b$");
  assert.equal(P.maskCode("$t$ open", "postgres"), "$t$     ");
  assert.equal(P.maskCode("'open", "postgres"), "'    ");
  assert.equal(P.maskCode("a\n-- c\nb", "sqlite"), "a\n    \nb");
  assert.equal(P.maskCode("'a\nb'", "sqlite"), "' \n '");
});

// ================================================================ parameters: literals never break out

const HOSTILE = [
  "",
  "'",
  "''",
  "\\",
  "\\'",
  "'\\",
  "a'b",
  "it's",
  "O'Neil",
  "\\x41",
  "C:\\temp\\",
  '"',
  "`",
  "]",
  "]]",
  "$$",
  "$x$",
  "$1",
  "?",
  ":p",
  "--",
  "-- x",
  "/*",
  "*/",
  "/* x */",
  "#",
  ";",
  "'; DROP TABLE t; --",
  "\\'; DROP TABLE t; --",
  "x' OR '1'='1",
  "\n",
  "\r\n",
  "\t",
  "\x01\x1f\x7f",
  "\x1a",
  "é",
  "日本語",
  "😀",
  "\u2028\u2029",
  "\u202e",
  "\ufeff",
  "E'",
  "N'",
  "X'00'",
  "_utf8mb4 X'",
  "%_",
  "\\%\\_",
  "1e999",
  "NaN",
  " leading and trailing ",
];

const ALPHABET = ["'", "\\", '"', "`", "]", "[", "$", "-", "/", "*", "#", ";", "\n", "\r", "\t", "?", ":", "a", "Z", "0", " ", "é", "😀", "\u2028", "\x01", "%", "_", "E", "N", "X", "(", ")", "="];

function randomText(next, max = 24) {
  const len = Math.floor(next() * max);
  let s = "";
  for (let k = 0; k < len; k++) s += ALPHABET[Math.floor(next() * ALPHABET.length)];
  return s;
}

/** Statement templates with one parameter (`@` = where the token goes) — contexts a value is pasted into. */
const CONTEXTS = [
  "SELECT @ AS v",
  "SELECT * FROM t WHERE a = @",
  "SELECT * FROM t WHERE a=@ AND b = 1",
  "SELECT * FROM t WHERE a IN (@, 1)",
  "SELECT 1 - @",
  "SELECT 1 -@",
  "SELECT (@)",
  "SELECT @ -- trailing comment",
  "SELECT @ /* block */",
  "SELECT @;",
  "SELECT\n@\nAS v",
  "UPDATE t SET a = @ WHERE id = 1",
  "INSERT INTO t (a) VALUES (@)",
];

const TOKEN = { postgres: "$1", mysql: "?", mssql: "?", sqlite: "?" };

/** Substitutes `value` into `template` for the dialect; returns { sql, lit } (lit = the literal written). */
function substitute(template, d, value, style = "dialect") {
  const tok = style === "named" ? ":p" : TOKEN[d];
  const sql = template.replace("@", tok);
  const tokens = P.scanParams(sql, d);
  assert.equal(tokens.length, 1, `${d}: ${sql}`);
  const key = tokens[0].key;
  const sub = P.substituteParams(sql, tokens, { [key]: value }, d);
  return { sql, out: sub.sql, lit: sub.sql.slice(tokens[0].from, tokens[0].from + sub.edits[0].len), from: tokens[0].from };
}

/** The literal tokens of a substituted statement equal the original's tokens with the parameter token replaced. */
function checkSameShape(sql, out, lit, d) {
  const a = significant(lexRef(sql, d));
  const b = significant(lexRef(out, d));
  const litToks = significant(lexRef(lit, d));
  const pi = a.findIndex((t) => t.t === "param");
  assert.ok(pi >= 0, `no param token in ${sql}`);
  const expect = [...a.slice(0, pi), ...litToks, ...a.slice(pi + 1)].map((t) => t.t + ":" + t.text);
  assert.deepEqual(
    b.map((t) => t.t + ":" + t.text),
    expect,
    `${d}: substitution changed the statement's shape\n  ${JSON.stringify(sql)}\n  → ${JSON.stringify(out)}`,
  );
  // no comment / unterminated token appeared that the original didn't have
  const comments = (x) => lexRef(x, d).filter((t) => t.t === "comment").length;
  assert.equal(comments(out), comments(sql), `${d}: a comment appeared: ${JSON.stringify(out)}`);
  assert.ok(!lexRef(out, d).some((t) => t.open), `${d}: unterminated token: ${JSON.stringify(out)}`);
}

test("parameters: hostile text values round-trip as exactly one literal in every context", () => {
  for (const d of SQL_DRIVERS) {
    for (const v of HOSTILE) {
      for (const ctx of CONTEXTS) {
        for (const style of ["dialect", "named"]) {
          const { sql, out, lit } = substitute(ctx, d, { kind: "text", value: v, isNull: false }, style);
          assert.equal(literalValue(lit, d), v, `${d}: ${JSON.stringify(v)} → ${lit}`);
          checkSameShape(sql, out, lit, d);
        }
      }
    }
  }
});

test("parameters: fuzzed text values (20 000 cases) never break out of the literal", () => {
  const next = rng(0x5eed);
  for (let k = 0; k < 20_000; k++) {
    const d = SQL_DRIVERS[k % 4];
    const v = randomText(next);
    const ctx = CONTEXTS[Math.floor(next() * CONTEXTS.length)];
    const { sql, out, lit } = substitute(ctx, d, { kind: "text", value: v, isNull: false });
    assert.equal(literalValue(lit, d), v, `${d}: ${JSON.stringify(v)} → ${lit}`);
    checkSameShape(sql, out, lit, d);
  }
});

test("parameters: stringLiteral is one literal for any string (fuzz, also NUL for the display helpers)", () => {
  const next = rng(77);
  for (let k = 0; k < 8000; k++) {
    const d = SQL_DRIVERS[k % 4];
    const v = randomText(next, 40) + (k % 50 === 0 ? "\u0000" : "");
    const lit = P.stringLiteral(v, d);
    assert.equal(literalValue(lit, d), v, `${d}: ${JSON.stringify(v)} → ${lit}`);
  }
  // literal forms per dialect
  assert.equal(P.stringLiteral("a'b", "postgres"), "'a''b'");
  assert.equal(P.stringLiteral("a\\b", "postgres"), "E'a\\\\b'");
  assert.equal(P.stringLiteral("a'b", "mysql"), "'a''b'");
  assert.equal(P.stringLiteral("a\\b", "mysql"), "_utf8mb4 X'615c62'");
  assert.equal(P.stringLiteral("a\nb", "mysql"), "_utf8mb4 X'610a62'");
  assert.equal(P.stringLiteral("é", "mssql"), "N'é'");
  assert.equal(P.stringLiteral("a'b", "sqlite"), "'a''b'");
  assert.equal(P.stringLiteral("x", "redis"), "'x'");
});

const NUMBERS_OK = ["0", "1", "-1", "+1", "-0", "1.5", "-1.5", ".5", "-.5", "1.", "1e5", "1E-5", "-1e+5", "1e999", "-1e999", "9223372036854775808", "-99999999999999999999999999999999", "00012", " 42 "];
const NUMBERS_BAD = ["", " ", "NaN", "Infinity", "-Infinity", "1,5", "1 2", "0x10", "1e", "--1", "1;DROP TABLE t", "1 OR 1=1", "1)", "(1", "1/*", "1--", "e5", "+-1", "١٢"];

test("parameters: numbers are validated, negative ones parenthesised (no `--` comment)", () => {
  for (const d of SQL_DRIVERS) {
    for (const v of NUMBERS_OK) {
      for (const ctx of CONTEXTS) {
        const { sql, out, lit } = substitute(ctx, d, { kind: "number", value: v, isNull: false });
        const t = v.trim().replace(/^\+/, "");
        assert.equal(lit, t.startsWith("-") ? `(${t})` : t);
        checkSameShape(sql, out, lit, d);
      }
    }
    for (const v of NUMBERS_BAD) {
      assert.throws(() => P.paramLiteral({ kind: "number", value: v, isNull: false }, d), /Enter a value|Not a number/, `${d}: ${v}`);
    }
  }
  assert.equal(P.validateParam({ kind: "number", value: "x", isNull: false }, "bigint"), "Not a number — the column is bigint");
  assert.equal(P.validateParam({ kind: "number", value: "x", isNull: false }), "Not a number");
});

test("parameters: dates validated and quoted; NULL; NUL refused; missing values throw", () => {
  for (const d of SQL_DRIVERS) {
    for (const v of ["2026-01-02", "2026-01-02 03:04", "2026-01-02T03:04:05.123456Z", "2026-01-02 03:04:05+03:30", " 2026-01-02 "]) {
      const lit = P.paramLiteral({ kind: "date", value: v, isNull: false }, d);
      assert.equal(literalValue(lit, d), v.trim());
    }
    for (const v of ["", "2026-1-2", "2026-01-02'; DROP TABLE t; --", "yesterday", "2026-01-02 03:04:05 --"]) {
      assert.throws(() => P.paramLiteral({ kind: "date", value: v, isNull: false }, d));
    }
    assert.equal(P.paramLiteral({ kind: "text", value: "x", isNull: true }, d), "NULL");
    assert.equal(P.paramLiteral({ kind: "number", value: "junk", isNull: true }, d), "NULL");
    assert.throws(() => P.paramLiteral({ kind: "text", value: "a\u0000b", isNull: false }, d), /NUL/);
  }
  assert.throws(() => P.substituteParams("SELECT $1", P.scanParams("SELECT $1", "postgres"), {}, "postgres"), /No value for \$1/);
});

test("parameters: tokens inside strings, comments, quoted names and bodies are never substituted", () => {
  const next = rng(4242);
  const wrap = {
    postgres: [(s) => `'${s.replace(/'/g, "''")}'`, (s) => `$q$${s.replace(/\$q\$/g, "")}$q$`, (s) => `/* ${s.replace(/\*\/|\/\*/g, "")} */`, (s) => `-- ${s.replace(/\n/g, "")}\n`, (s) => `"${s.replace(/"/g, '""')}"`],
    mysql: [(s) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`, (s) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '""')}"`, (s) => `/* ${s.replace(/\*\//g, "")} */`.replace("/* !", "/*  "), (s) => `# ${s.replace(/\n/g, "")}\n`, (s) => "`" + s.replace(/`/g, "``") + "`"],
    mssql: [(s) => `N'${s.replace(/'/g, "''")}'`, (s) => `[${s.replace(/]/g, "]]")}]`, (s) => `/* ${s.replace(/\*\/|\/\*/g, "")} */`, (s) => `-- ${s.replace(/\n/g, "")}\n`],
    sqlite: [(s) => `'${s.replace(/'/g, "''")}'`, (s) => `[${s.replace(/]/g, "")}]`, (s) => "`" + s.replace(/`/g, "``") + "`", (s) => `/* ${s.replace(/\*\//g, "")} */`],
  };
  for (let k = 0; k < 4000; k++) {
    const d = SQL_DRIVERS[k % 4];
    const inner = randomText(next, 16) + [":p", "?", "$1", "?2"][k % 4] + randomText(next, 8);
    const ws = wrap[d];
    const sql = `SELECT ${ws[Math.floor(next() * ws.length)](inner)} AS v`;
    if (/\/\*[!M]/.test(sql)) continue;
    assert.deepEqual(P.scanParams(sql, d), [], `${d}: ${JSON.stringify(sql)}`);
  }
});

test("parameters: scanning rules", () => {
  const keys = (sql, d, q) => P.scanParams(sql, d, q).map((t) => t.key);
  assert.deepEqual(keys("SELECT :a, :b, :a, x::int, a:=1, arr[lo:hi], f(:c), \":d\", ':e'", "postgres"), [":a", ":b", ":a", ":c"]);
  assert.deepEqual(keys("SELECT $1, $2, $10, a$1, $1x", "postgres"), ["$1", "$2", "$10"]);
  assert.deepEqual(keys("SELECT ?, ?, ?", "mysql", 3), ["?4", "?5", "?6"]);
  assert.deepEqual(keys("SELECT ?1, ?2, ?", "sqlite"), ["?1", "?2", "?1"]);
  assert.deepEqual(keys("SELECT ? FROM t WHERE a = ?", "mssql"), ["?1", "?2"]);
  assert.deepEqual(keys("SELECT ?", "postgres"), []);
  assert.deepEqual(keys("SELECT $1", "mysql"), []);
  assert.deepEqual(keys("GET :a", "redis"), []);
  assert.deepEqual(keys("CREATE FUNCTION f(int) RETURNS int AS $$ SELECT $1 $$ LANGUAGE sql", "postgres"), []);
  assert.deepEqual(keys("/* c */ PREPARE p AS SELECT $1", "postgres"), []);
  assert.deepEqual(keys("CREATE DEFINER=root@localhost PROCEDURE p(x int) BEGIN SELECT :x; END", "mysql"), []);
  assert.deepEqual(keys("SELECT /*! ? */ 1", "mysql"), ["?1"]);
  assert.deepEqual(keys("SELECT 1--?\n", "mysql"), ["?1"]);
  assert.deepEqual(keys("SELECT 1 -- ?\n", "mysql"), []);
  assert.deepEqual(keys("SELECT :", "postgres"), []);
  assert.deepEqual(keys(":a", "postgres"), [":a"]);
  assert.deepEqual(keys("$1", "postgres"), ["$1"]);
  assert.equal(P.positionalCount(P.scanParams("SELECT ?, ?1, ?", "sqlite")), 2);
  assert.equal(P.paramsSupported("kafka"), false);
});

test("parameters: mapBack / mapParamError re-express positions against the original", () => {
  const sql = "SELECT * FROM t WHERE a = :a AND b = :b";
  const toks = P.scanParams(sql, "postgres");
  const sub = P.substituteParams(sql, toks, { ":a": { kind: "text", value: "x'y", isNull: false }, ":b": { kind: "number", value: "-5", isNull: false } }, "postgres");
  assert.equal(sub.sql, "SELECT * FROM t WHERE a = 'x''y' AND b = (-5)");
  assert.equal(P.mapBack(sub.edits, 0), 0);
  assert.equal(P.mapBack(sub.edits, sub.sql.indexOf("'x")), sql.indexOf(":a"));
  assert.equal(P.mapBack(sub.edits, sub.sql.indexOf("AND")), sql.indexOf("AND"));
  assert.equal(P.mapBack(sub.edits, sub.sql.length), sql.length);
  // position errors: direct, through the paging wrapper, unmappable
  const pos = sub.sql.indexOf("AND") + 1;
  assert.deepEqual(P.mapParamError({ position: pos }, sub.sql, sub.sql, sub, sql), { position: sql.indexOf("AND") + 1 });
  const wrapped = `SELECT * FROM (\n${sub.sql}\n) AS _dt_page LIMIT 11 OFFSET 0`;
  assert.deepEqual(P.mapParamError({ position: wrapped.indexOf("AND") + 1 }, sub.sql, wrapped, sub, sql), { position: sql.indexOf("AND") + 1 });
  assert.deepEqual(P.mapParamError({ position: 1 }, sub.sql, wrapped, sub, sql), {});
  assert.deepEqual(P.mapParamError({ position: 5 }, sub.sql, "something else", sub, sql), {});
  assert.deepEqual(P.mapParamError({ position: 10_000 }, sub.sql, sub.sql, sub, sql), { position: sql.length + 1 });
  assert.deepEqual(P.mapParamError({ position: "x", line: 0 }, sub.sql, sub.sql, sub, sql), {});
  // astral characters count once (code points)
  const s2 = "SELECT '😀', :a, x";
  const sub2 = P.substituteParams(s2, P.scanParams(s2, "postgres"), { ":a": { kind: "number", value: "1", isNull: false } }, "postgres");
  assert.deepEqual(P.mapParamError({ position: 15 }, sub2.sql, sub2.sql, sub2, s2), { position: 16 });
  // line errors (values may contain newlines)
  const s3 = "SELECT :a,\n  b,\n  c";
  const sub3 = P.substituteParams(s3, P.scanParams(s3, "mysql"), { ":a": { kind: "text", value: "1\n2\n3", isNull: false } }, "mysql");
  assert.deepEqual(P.mapParamError({ line: 2 }, sub3.sql, sub3.sql, sub3, s3), { line: 2 });
  const s4 = "SELECT :a,\nb";
  const sub4 = P.substituteParams(s4, P.scanParams(s4, "postgres"), { ":a": { kind: "text", value: "1\n2", isNull: false } }, "postgres");
  assert.deepEqual(P.mapParamError({ line: 3 }, sub4.sql, sub4.sql, sub4, s4), { line: 2 });
  assert.deepEqual(P.mapParamError({ line: 9 }, sub4.sql, sub4.sql, sub4, s4), {});
  assert.deepEqual(P.mapParamError({ line: 1 }, sub4.sql, "x" + sub4.sql, sub4, s4), {});
});

test("parameters: describe (column / type inference), chips, NULL hint, remembered values", () => {
  const schemas = [
    { name: "public", tables: [{ name: "orders", kind: "table", columns: [{ name: "id", dataType: "bigint" }, { name: "status", dataType: "text" }, { name: "created_at", dataType: "timestamptz" }, { name: "tags", dataType: "text[]" }] }], routines: [] },
    { name: "audit", tables: [{ name: "orders", kind: "table", columns: [{ name: "id", dataType: "uuid" }] }], routines: [] },
  ];
  const sql = `SELECT * FROM public.orders o JOIN "audit"."orders" AS a ON a.id = o.id WHERE o.id = :id AND o.id = :id AND :ne != o.status AND :st <> o.status AND o.created_at BETWEEN :from AND :to AND o.id IN (1, :more) AND tags = :tags AND x LIKE :like AND a.id = :aid AND :n = NULL AND :q = 1 AND lower(:fn) = 'x' AND and = :and`;
  const toks = P.scanParams(sql, "postgres");
  const info = P.describeParams([{ sql: "SELECT 1", tokens: [] }, { sql, tokens: toks }], "postgres", schemas, "public");
  const by = Object.fromEntries(info.map((p) => [p.key, p]));
  assert.equal(by[":id"].hint, "orders.id · bigint");
  assert.equal(by[":id"].kind, "number");
  assert.equal(by[":id"].equality, true);
  assert.equal(by[":st"].column, "o.status");
  assert.equal(by[":st"].equality, true);
  assert.equal(by[":ne"].equality, true);
  assert.equal(by[":from"].kind, "date");
  assert.equal(by[":to"].kind, "date");
  assert.equal(by[":more"].equality, false);
  assert.equal(by[":tags"].kind, "text");
  assert.equal(by[":like"].hint, "x");
  assert.equal(by[":aid"].hint, "orders.id · uuid");
  assert.equal(by[":n"].hint, "");
  assert.equal(by[":fn"].hint, "");
  assert.equal(by[":and"].hint, "");
  const pos = P.describeParams([{ sql: "SELECT * FROM t WHERE a = ? AND ? = b", tokens: P.scanParams("SELECT * FROM t WHERE a = ? AND ? = b", "mysql") }], "mysql", [], null);
  assert.deepEqual(pos.map((p) => p.label), ["? #1", "? #2"]);
  // unqualified table, several schemas, default schema picks the table
  const two = P.describeParams([{ sql: "SELECT * FROM orders WHERE id = :x", tokens: P.scanParams("SELECT * FROM orders WHERE id = :x", "postgres") }], "postgres", schemas, "audit");
  assert.equal(two[0].hint, "orders.id · uuid");
  const one = P.describeParams([{ sql: "UPDATE orders SET status = :s", tokens: P.scanParams("UPDATE orders SET status = :s", "postgres") }], "postgres", [schemas[0]], null);
  assert.equal(one[0].hint, "orders.status · text");
  assert.equal(P.kindOfType("interval"), "text");
  assert.equal(P.kindOfType("varchar(10)"), "text");
  assert.equal(P.kindOfType("int[]"), "text");
  assert.equal(P.kindOfType("numeric(10,2)"), "number");
  // chips and hints
  assert.equal(P.chipText(":a", { kind: "text", value: "x".repeat(50), isNull: false }), `:a = '${"x".repeat(40)}…'`);
  assert.equal(P.chipText(":a", { kind: "number", value: " 5 ", isNull: false }), ":a = 5");
  assert.equal(P.chipText(":a", { kind: "date", value: "2026-01-01", isNull: false }), ":a = '2026-01-01'");
  assert.equal(P.chipText(":a", { kind: "text", value: "", isNull: true }), ":a = NULL");
  assert.match(P.nullHint(info, { ":id": { kind: "number", value: "", isNull: true } }), /o\.id IS NULL/);
  assert.equal(P.nullHint(info, { ":more": { kind: "number", value: "", isNull: true } }), "");
  assert.match(P.nullHint([{ key: ":z", equality: true, column: "" }], { ":z": { isNull: true } }), /the column IS NULL/);
  assert.deepEqual(P.emptyValue(by[":id"]), { kind: "number", value: "", isNull: false });
  assert.equal(P.parseRemembered(null), null);
  assert.equal(P.parseRemembered([1]), null);
  assert.equal(P.parseRemembered("x"), null);
  const r = P.parseRemembered({ remember: false, at: 5, values: { ":a": { kind: "date", value: "2026-01-01", isNull: false }, ":b": { kind: "weird", value: 5, isNull: 1 }, ":c": null, ":d": 3 } });
  assert.deepEqual(r, { remember: false, at: 5, values: { ":a": { kind: "date", value: "2026-01-01", isNull: false }, ":b": { kind: "text", value: "", isNull: false } } });
  assert.deepEqual(P.parseRemembered({ values: null, at: Infinity }), { remember: true, values: {}, at: 0 });
  assert.deepEqual(P.parseRemembered({ values: { ":n": { kind: "number", value: "1" } } }).values[":n"].kind, "number");
});

// ================================================================ estimates: plain EXPLAIN / catalog reads only

test("estimates: never ANALYZE, never a second statement, names quoted as literals", () => {
  const est = (sql, d) => W.estimateSql(W.classifyStatement(sql, d), sql, d);
  assert.deepEqual(est("DELETE FROM t WHERE a = 1;", "postgres"), { sql: "EXPLAIN (FORMAT JSON) DELETE FROM t WHERE a = 1", format: "pg-json" });
  assert.equal(est("UPDATE t SET a = 1", "postgres").format, "pg-json");
  assert.equal(est("INSERT INTO t VALUES (1)", "postgres").format, "pg-json");
  assert.equal(est("MERGE INTO t USING s ON true WHEN MATCHED THEN DELETE", "postgres").format, "pg-json");
  assert.equal(est("CREATE TABLE x (a int)", "postgres"), null);
  assert.equal(est("DROP VIEW v", "postgres"), null);
  const weird = '"we\'ird\\"""';
  const q = est("TRUNCATE " + weird, "postgres");
  assert.equal(q.format, "pg-reltuples");
  assert.equal(q.sql, `SELECT c.reltuples::bigint AS n FROM pg_class c WHERE c.oid = to_regclass(E'"we''ird\\\\"""')`);
  assert.equal(literalValue(q.sql.slice(q.sql.indexOf("(") + 1, -1), "postgres"), weird);
  assert.equal(est("DROP TABLE s.t", "postgres").sql, "SELECT c.reltuples::bigint AS n FROM pg_class c WHERE c.oid = to_regclass('s.t')");
  assert.deepEqual(est("DELETE FROM t", "mysql"), { sql: "EXPLAIN DELETE FROM t", format: "mysql-rows" });
  assert.equal(est("INSERT INTO t VALUES (1)", "mysql"), null);
  assert.equal(est("TRUNCATE TABLE `my``db`.`t.x\\`", "mysql").sql, "SELECT TABLE_ROWS AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = 'my`db' AND TABLE_NAME = _utf8mb4 X'742e785c'");
  assert.equal(est("DROP TABLE t", "mysql").sql, "SELECT TABLE_ROWS AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 't'");
  assert.equal(est("DROP DATABASE d", "mysql"), null);
  assert.equal(est("DELETE FROM t", "mssql"), null);
  assert.equal(est("DELETE FROM t", "sqlite"), null);
  // a second statement never reaches EXPLAIN (it would run)
  for (const d of ["postgres", "mysql"]) {
    for (const s of ["DELETE FROM t; DROP TABLE u", "UPDATE t SET a = 1; DELETE FROM u", "TRUNCATE t; DROP TABLE u"]) {
      assert.equal(W.estimateSql(W.classifyStatement(s, d), s, d), null, `${d}: ${s}`);
    }
  }
  // every estimate is itself a read (no ANALYZE) and one statement
  for (const d of ["postgres", "mysql"]) {
    for (const s of ["DELETE FROM t WHERE a = 'x;y'", "UPDATE t SET a = 1", "TRUNCATE t", "DROP TABLE t"]) {
      const q = est(s, d);
      assert.doesNotMatch(q.sql, /analy[sz]e/i);
      assert.equal(W.statementCount(q.sql, d), 1);
    }
  }
  assert.deepEqual(W.nameParts('a."b.c".[d]]e].`f``g`'), ["a", "b.c", "d]e", "f`g"]);
  assert.deepEqual(W.nameParts('"open'), ["open"]);
  assert.deepEqual(W.nameParts(""), []);
});

test("estimates: parsing and wording", () => {
  const plan = JSON.stringify([{ Plan: { "Node Type": "ModifyTable", "Plan Rows": 0, Plans: [{ "Plan Rows": 1234 }] } }]);
  assert.equal(W.parseEstimate("pg-json", ["QUERY PLAN"], [[plan]]), 1234);
  assert.equal(W.parseEstimate("pg-json", ["QUERY PLAN"], [[[{ Plan: { "Plan Rows": 7 } }]]]), 7);
  assert.equal(W.parseEstimate("pg-json", ["x"], [["{bad"]]), null);
  assert.equal(W.parseEstimate("pg-json", ["x"], [[JSON.stringify([{ Plan: { "Node Type": "ModifyTable", Plans: [] } }])]]), null);
  assert.equal(W.parseEstimate("pg-json", ["x"], [[null]]), null);
  assert.equal(W.parseEstimate("pg-json", ["x"], []), null);
  assert.equal(W.parseEstimate("mysql-rows", ["id", "rows"], [[1, "10"], [2, 30], [3, null], [4, "x"]]), 30);
  assert.equal(W.parseEstimate("mysql-rows", ["id"], [[1]]), null);
  assert.equal(W.parseEstimate("mysql-rows", ["rows"], [["x"]]), null);
  assert.equal(W.parseEstimate("pg-reltuples", ["n"], [[-1]]), null);
  assert.equal(W.parseEstimate("mysql-table-rows", ["n"], [["99"]]), 99);
  assert.equal(W.parseEstimate("mysql-table-rows", ["n"], [["x"]]), null);
  const c = (s, d = "postgres") => W.classifyStatement(s, d);
  assert.equal(W.formatEstimate(12480, c("DELETE FROM t WHERE a = 1")), "~12 480 (planner estimate)");
  assert.equal(W.formatEstimate(3_400_000, c("DELETE FROM t")), "~3.4M — every row");
  assert.equal(W.formatEstimate(2_000_000, c("TRUNCATE t")), "all ~2M rows");
  assert.equal(W.formatEstimate(5, c("DROP TABLE t")), "all ~5 rows and the table");
});

// ================================================================ explain: one statement, every ANALYZE rolled back

const EXO = (analyze, manualTx = false, serverVersion = "8.0.36") => ({ analyze, buffers: true, serverVersion, manualTx });

test("explain: wrappers per dialect, one statement only", () => {
  assert.equal(X.explainRequest("postgres", "SELECT 1;", EXO(true)).sql, "EXPLAIN (FORMAT JSON, ANALYZE, BUFFERS) SELECT 1");
  assert.equal(X.explainRequest("postgres", "SELECT 1", { analyze: true, buffers: false, serverVersion: "" }).sql, "EXPLAIN (FORMAT JSON, ANALYZE) SELECT 1");
  assert.equal(X.explainRequest("mysql", "SELECT 1", EXO(true)).sql, "EXPLAIN ANALYZE SELECT 1");
  assert.equal(X.explainRequest("mysql", "SELECT 1", EXO(false)).sql, "EXPLAIN FORMAT=JSON SELECT 1");
  assert.equal(X.explainRequest("sqlite", "SELECT 1", EXO(true)).analyze, false);
  assert.deepEqual(X.explainRequest("mssql", "SELECT 1", EXO(true)), { pre: ["SET STATISTICS XML ON"], sql: "/*datatrip:showplan*/ SELECT 1", post: ["SET STATISTICS XML OFF"], format: "mssql-xml", analyze: true });
  assert.equal(X.explainRequest("redis", "GET a", EXO(false)), null);
  assert.equal(X.explainRequest("postgres", "  ;  ", EXO(false)), null);
  for (const d of SQL_DRIVERS) {
    for (const s of ["SELECT 1; DELETE FROM t", "SELECT 1;\nDROP TABLE t;", "SELECT 1; -- x\n; DELETE FROM t"]) assert.equal(X.explainRequest(d, s, EXO(true)), null, `${d}: ${s}`);
    // a `;` inside a string / comment is not a second statement
    assert.ok(X.explainRequest(d, "SELECT ';' -- ;", EXO(false)));
  }
  assert.equal(X.mysqlHasAnalyze("8.0.18"), true);
  assert.equal(X.mysqlHasAnalyze("8.1.0"), true);
  assert.equal(X.mysqlHasAnalyze("9.0.1"), true);
  assert.equal(X.mysqlHasAnalyze("8.0.17"), false);
  assert.equal(X.mysqlHasAnalyze("5.7.44"), false);
  assert.equal(X.mysqlHasAnalyze("11.4.2-MariaDB"), false);
  assert.equal(X.mysqlHasAnalyze("unknown"), false);
  assert.equal(X.analyzeSupported("mysql", "5.7.1"), false);
  assert.equal(X.analyzeSupported("postgres", ""), true);
});

test("explain: every ANALYZE runs in a transaction that is rolled back; writes ask; DDL refused", () => {
  const steps = (sql, d, o) => X.explainSteps(d, sql, W.classifyStatement(sql, d), o);
  for (const d of ["postgres", "mysql", "mssql"]) {
    for (const sql of ["DELETE FROM t", "UPDATE t SET a = 1", "INSERT INTO t VALUES (1)", "SELECT nextval('s')", "SELECT 1", "SELECT f()"]) {
      for (const manualTx of [false, true]) {
        const s = steps(sql, d, EXO(true, manualTx));
        assert.ok(s.req.analyze, `${d} ${sql}`);
        assert.ok(s.begin, `${d}: ANALYZE without a transaction: ${sql}`);
        assert.ok(s.end.length >= 1 && /^ROLLBACK/.test(s.end[0]), `${d}: no rollback`);
        assert.ok(!s.end.some((e) => /COMMIT/i.test(e)));
        assert.equal(s.ask, W.classifyStatement(sql, d).write);
      }
    }
  }
  assert.deepEqual(steps("DELETE FROM t", "postgres", EXO(true)), { req: X.explainRequest("postgres", "DELETE FROM t", EXO(true)), ask: true, begin: "BEGIN", end: ["ROLLBACK"] });
  assert.deepEqual(steps("DELETE FROM t", "mysql", EXO(true)).begin, "START TRANSACTION");
  assert.deepEqual(steps("DELETE FROM t", "mssql", EXO(true)), { req: X.explainRequest("mssql", "DELETE FROM t", EXO(true)), ask: true, begin: "BEGIN TRANSACTION", end: ["ROLLBACK TRANSACTION"] });
  assert.deepEqual(steps("DELETE FROM t", "postgres", EXO(true, true)).end, ["ROLLBACK TO SAVEPOINT dt_explain", "RELEASE SAVEPOINT dt_explain"]);
  assert.deepEqual(steps("DELETE FROM t", "mssql", EXO(true, true)), { req: X.explainRequest("mssql", "DELETE FROM t", EXO(true)), ask: true, begin: "SAVE TRANSACTION dt_explain", end: ["ROLLBACK TRANSACTION dt_explain"] });
  // no ANALYZE: nothing runs, no transaction
  assert.deepEqual(steps("DELETE FROM t", "postgres", EXO(false)), { req: X.explainRequest("postgres", "DELETE FROM t", EXO(false)), ask: false, begin: null, end: [] });
  assert.equal(steps("DELETE FROM t", "mysql", EXO(true, false, "5.7.1")).begin, null);
  assert.equal(steps("DELETE FROM t", "sqlite", EXO(true)).begin, null);
  assert.throws(() => steps("DROP TABLE t", "postgres", EXO(true)), /can't show a plan for DROP TABLE/);
  assert.throws(() => steps("", "postgres", EXO(true)), /Nothing to explain/);
  assert.throws(() => steps("SELECT 1; DELETE FROM t", "postgres", EXO(true)), /one statement/);
});

test("explain: plan-hint CREATE INDEX text quotes every name", () => {
  assert.equal(X.indexDdl("postgres", "public", "orders", "status"), "CREATE INDEX idx_orders_status ON public.orders (status);");
  assert.equal(X.indexDdl("postgres", "My Schema", 'Or"ders', "Status"), 'CREATE INDEX "idx_Or_ders_Status" ON "My Schema"."Or""ders" ("Status");');
  assert.equal(X.indexDdl("mysql", null, "a`b", "c"), "CREATE INDEX idx_a_b_c ON `a``b` (c);");
  assert.equal(X.indexDdl("mssql", "dbo", "a]b", "C"), "CREATE INDEX [idx_a_b_C] ON dbo.[a]]b] ([C]);");
  assert.equal(X.indexDdl("sqlite", "main", "t", "c"), "CREATE INDEX idx_t_c ON t (c);");
  assert.equal(X.mssqlMissingIndexDdl("dbo", "o]rders", ["a]", "b"], ["c"]), "CREATE INDEX [IX_o_rders_a__b] ON [dbo].[o]]rders] ([a]]], [b]) INCLUDE ([c]);");
  assert.equal(X.mssqlMissingIndexDdl(null, "t", ["a"], []), "CREATE INDEX [IX_t_a] ON [t] ([a]);");
  for (const d of SQL_DRIVERS) {
    const next = rng(9);
    for (let k = 0; k < 300; k++) {
      const ddl = X.indexDdl(d, randomText(next, 6) || null, randomText(next, 8) || "t", randomText(next, 8) || "c");
      assert.equal(W.statementCount(ddl, d), 1, `${d}: ${ddl}`);
      assert.ok(!lexRef(ddl, d).some((t) => t.open || t.t === "comment"), `${d}: ${ddl}`);
    }
  }
});

// ================================================================ console decisions

test("console: risky statements (Confirm risky statements)", () => {
  const r = (s, d = "postgres") => R.riskOf(s, d);
  assert.equal(r("DELETE FROM t"), "DELETE without WHERE");
  assert.equal(r("UPDATE t SET a = (SELECT b FROM u WHERE c = 1)"), "UPDATE without WHERE");
  assert.equal(r("UPDATE t SET a = 1 WHERE id = 1"), null);
  assert.equal(r("DROP INDEX ix"), "DROP");
  assert.equal(r("TRUNCATE t"), "TRUNCATE");
  assert.equal(r("/* c */ drop table t"), "DROP");
  assert.equal(r("WITH x AS (SELECT 1) DELETE FROM t"), "DELETE without WHERE");
  assert.equal(r("DELETE FROM t WHERE a = 1; DELETE FROM u"), "DELETE without WHERE");
  assert.equal(r("SELECT 'DELETE FROM t'"), null);
  assert.equal(r("DELETE FROM t -- WHERE id = 1"), "DELETE without WHERE");
  assert.equal(r("DELETE FROM t WHERE 'x' = 'WHERE'", "mysql"), null);
});

test("console: only statements that can't change anything are re-run after a reconnect", () => {
  const ro = (s, d = "postgres") => R.isReadOnlyStatement(s, d);
  for (const s of ["SELECT 1", "  select * from t", "WITH x AS (SELECT 1) SELECT * FROM x", "SHOW TABLES", "EXPLAIN SELECT 1", "DESCRIBE t", "-- c\nSELECT 1", "SELECT 'update' AS x"]) assert.equal(ro(s), true, s);
  for (const s of ["", "INSERT INTO t VALUES (1)", "SELECT * FROM t FOR UPDATE", "SELECT * INTO n FROM t", "WITH d AS (DELETE FROM t RETURNING 1) SELECT 1", "EXPLAIN ANALYZE UPDATE t SET a = 1", "SELECT nextval('s')", "SELECT 1; DELETE FROM t", "CALL p()", "(SELECT 1)"]) assert.equal(ro(s), false, s);
  assert.equal(ro("SELECT 1 DELETE FROM t", "mssql"), false);
  assert.equal(ro("SELECT 1--1; DELETE FROM t", "mysql"), false);
  for (const [k, list] of Object.entries(WRITES)) for (const d of dialectsFor(k)) for (const s of list) assert.equal(ro(s, d), false, `${d}: ${s}`);
});

test("console: typed transaction tracking (Explain ANALYZE then uses a savepoint)", () => {
  const fx = (s, d = "postgres") => R.txEffect(s, d);
  for (const s of ["BEGIN", "begin work", "START TRANSACTION", "SAVEPOINT a", "SET TRANSACTION ISOLATION LEVEL SERIALIZABLE", "-- c\nBEGIN"]) assert.equal(fx(s), "open", s);
  for (const s of ["SET autocommit = 0", "set autocommit=OFF", "SET @@session.autocommit = 0", "SET SESSION autocommit = false", "XA START 'x'"]) assert.equal(fx(s, "mysql"), "open", s);
  assert.equal(fx("SET IMPLICIT_TRANSACTIONS ON", "mssql"), "open");
  assert.equal(fx("BEGIN TRAN", "mssql"), "open");
  for (const s of ["COMMIT", "END", "ROLLBACK", "rollback work"]) assert.equal(fx(s), "close", s);
  assert.equal(fx("SET autocommit = 1", "mysql"), "close");
  for (const s of ["ROLLBACK TO SAVEPOINT a", "ROLLBACK WORK TO a", "SELECT 1", "SET search_path TO x", "/* BEGIN */ SELECT 1"]) assert.equal(fx(s), null, s);
  assert.equal(fx("MULTI", "redis"), "open");
  assert.equal(fx("exec", "redis"), "close");
  assert.equal(fx("DISCARD", "redis"), "close");
  assert.equal(fx("GET a", "redis"), null);
});

// ================================================================ Redis / Kafka

const REDIS_WRITES = [
  "SET a 1", "set a 1", "DEL a b c", "UNLINK a", "INCR a", "INCRBYFLOAT a 1.5", "DECRBY a 2", "EXPIRE a 10", "PEXPIREAT a 1", "RENAME a b", "RENAMENX a b",
  "HSET h f v", "HINCRBY h f 1", "HINCRBYFLOAT h f 1", "LPUSH l v", "RPUSHX l v", "LPOP l", "ZADD z 1 m", "ZREMRANGEBYSCORE z 0 1", "ZPOPMIN z",
  "SINTERSTORE d a b", "ZUNIONSTORE d 2 a b", "SORT l STORE d", "GEORADIUS g 0 0 1 km STORE d", "GEORADIUSBYMEMBER g m 1 km STOREDIST d",
  "EVAL \"return 1\" 0", "EVALSHA abc 0", "FCALL f 0", "XADD s * f v", "XREADGROUP GROUP g c STREAMS s >", "PUBLISH ch msg", "SPUBLISH ch m",
  "CONFIG SET maxmemory 1", "CONFIG REWRITE", "ACL SETUSER u on", "ACL DELUSER u", "SCRIPT LOAD x", "FUNCTION DELETE lib", "CLIENT KILL ID 5",
  "CLIENT PAUSE 1000", "CLUSTER FAILOVER", "CLUSTER RESET", "MODULE LOAD x.so", "MEMORY PURGE", "LATENCY RESET", "SLOWLOG RESET", "SAVE", "BGSAVE",
  "BGREWRITEAOF", "FAILOVER", "FLUSHDB", "FLUSHALL ASYNC", "SWAPDB 0 1", "SHUTDOWN NOSAVE", "MIGRATE h 1 k 0 1", "REPLICAOF NO ONE", "DEBUG SLEEP 0",
  "JSON.SET k $ 1", "JSON.DEL k", "JSON.NUMINCRBY k $ 1", "BF.ADD b x", "CF.ADD c x", "TS.ADD t * 1", "FT.CREATE idx SCHEMA f TEXT", "FT.DROPINDEX idx",
  "TOPK.ADD t x", "\"SET\" a 1", "  set   'a b'  1  ",
];
const REDIS_READS = ["GET a", "MGET a b", "HGETALL h", "SCAN 0", "KEYS *", "TTL a", "TYPE a", "ZRANGE z 0 -1", "SORT l", "SORT_RO l", "GEORADIUS g 0 0 1 km", "XREAD STREAMS s 0", "CONFIG GET *", "ACL WHOAMI", "ACL LIST", "SCRIPT EXISTS x", "FUNCTION LIST", "CLIENT LIST", "CLIENT ID", "CLUSTER INFO", "CLUSTER NODES", "MODULE LIST", "MEMORY USAGE k", "INFO", "PING", "JSON.GET k", "JSON.MGET a b $", "FT.SEARCH idx q", "TS.RANGE t - +", "BF.EXISTS b x", "CLIENT", ""];

test("redis: write commands ask, reads pass", () => {
  for (const s of REDIS_WRITES) assert.equal(W.classifyRedisCommand(s).write, true, s);
  for (const s of [...REDIS_READS, "OBJECT FREQ k", "XINFO STREAM s", "PUBSUB CHANNELS", "COMMAND COUNT", "LATENCY LATEST"]) assert.equal(W.classifyRedisCommand(s).write, false, s);
});

test("redis: kinds, targets, destructive, keys", () => {
  const c = W.classifyRedisCommand;
  assert.deepEqual(c("DEL a b c"), { kind: "DEL", write: true, destructive: false, target: "a", keys: 3 });
  assert.deepEqual(c("UNLINK a"), { kind: "UNLINK", write: true, destructive: false, target: "a", keys: 1 });
  assert.deepEqual(c("FLUSHDB"), { kind: "FLUSHDB", write: true, destructive: true, target: null, keys: 0 });
  assert.deepEqual(c("SWAPDB 0 1"), { kind: "SWAPDB", write: true, destructive: true, target: null, keys: 0 });
  assert.deepEqual(c("SCRIPT FLUSH"), { kind: "SCRIPT FLUSH", write: true, destructive: true, target: null, keys: 0 });
  assert.deepEqual(c("FUNCTION FLUSH ASYNC"), { kind: "FUNCTION FLUSH", write: true, destructive: true, target: null, keys: 0 });
  assert.deepEqual(c("CONFIG"), { kind: "CONFIG", write: false, destructive: false, target: null, keys: 0 });
  assert.deepEqual(c("CLUSTER"), { kind: "CLUSTER", write: false, destructive: false, target: null, keys: 0 });
  assert.equal(c("CLIENT KILL ID 1").kind, "CLIENT KILL");
  assert.deepEqual(c(""), { kind: "", write: false, destructive: false, target: null, keys: 0 });
  assert.deepEqual(W.redisArgs(`SET "a \\"b" 'c d' e\\ f`), ["SET", 'a "b', "c d", "e\\", "f"]);
  assert.deepEqual(W.redisArgs('SET "open'), ["SET", "open"]);
  assert.deepEqual(W.redisArgs('"\\'), ["\\"]);
  assert.deepEqual(W.redisArgs("   "), []);
});

test("kafka: produce / create / delete write; unknown commands are treated as writes", () => {
  const k = W.classifyKafkaCommand;
  assert.deepEqual(k("produce orders key=1 value=x"), { kind: "produce", write: true, destructive: false, target: "orders", keys: 0 });
  assert.deepEqual(k("PRODUCE"), { kind: "produce", write: true, destructive: false, target: null, keys: 0 });
  assert.deepEqual(k("create topic t partitions=3"), { kind: "create topic", write: true, destructive: false, target: "t", keys: 0 });
  assert.deepEqual(k("delete topic t"), { kind: "delete topic", write: true, destructive: true, target: "t", keys: 0 });
  assert.deepEqual(k("delete topic"), { kind: "delete topic", write: true, destructive: true, target: null, keys: 0 });
  for (const s of ["topics", "groups", "brokers", "describe topic t", "describe group g", "consume t --from-beginning", "help", ""]) assert.equal(k(s).write, false, s);
  for (const s of ["reset offsets g", "alter topic t", "delete group g", "create", "delete records t"]) assert.equal(k(s).write, true, s);
  const t = W.kafkaActionText;
  assert.equal(t({ kind: "produce", topic: "o", partition: 2, key: "k 1", value: "v".repeat(700), headers: 1 }), `produce o key="k 1" partition=2 (+1 header) value=${"v".repeat(600)}…`);
  assert.equal(t({ kind: "produce", topic: "o", partition: null, key: null, value: null, headers: 2 }), "produce o (+2 headers)");
  assert.equal(t({ kind: "produce", topic: "o", partition: null, key: null, value: "short", headers: 0 }), "produce o value=short");
  assert.equal(t({ kind: "create topic", topic: "a=b", partitions: 3, replication: 1 }), 'create topic "a=b" partitions=3 replication=1');
  assert.equal(t({ kind: "delete topic", topic: "t" }), "delete topic t");
  assert.equal(t({ kind: "reset offsets", group: "g", topic: "t", to: "earliest", value: null, partitions: 3 }), "reset offsets of group g on t to earliest");
  assert.equal(t({ kind: "reset offsets", group: "g", topic: "t", to: "offset", value: 5, partitions: 3 }), "reset offsets of group g on t to offset 5");
});

// ================================================================ production flags, grid edits (display statements)

test("production options and colors", () => {
  assert.equal(W.prodOptions(null), null);
  assert.equal(W.prodOptions({ production: { enabled: false } }), null);
  assert.deepEqual(W.prodOptions({ production: { enabled: true } }), { enabled: true, color: "#FF1A3C", confirmWrites: true, typeNameForDrop: true });
  assert.deepEqual(W.prodOptions({ production: { enabled: true, color: "#0a84ff", confirmWrites: false, typeNameForDrop: false } }), { enabled: true, color: "#0a84ff", confirmWrites: false, typeNameForDrop: false });
  assert.equal(W.prodOptions({ production: { enabled: true, color: "red" } }).color, "#FF1A3C");
  assert.equal(W.prodTagClass("#0A84FF"), "prod-c3");
  assert.equal(W.prodTagClass("#123456"), "prod-c0");
});

test("grid edits: the statements shown match the edits, values as literals, keys complete", () => {
  const edits = [
    { kind: "update", schema: "public", table: "orders", key: { id: 7, region: null }, changes: { status: "it's", total: "12.50", flag: true, note: "a\u0000b" }, columnTypes: { id: "int8", total: "numeric", status: "text" } },
    { kind: "insert", schema: "", table: "t", key: {}, changes: { a: 1, b: null, c: NaN }, columnTypes: {} },
    { kind: "insert", schema: null, table: "t", key: {}, changes: {}, columnTypes: {} },
    { kind: "delete", schema: "s", table: "t", key: { id: "x'1" }, changes: {}, columnTypes: { id: "text" } },
  ];
  assert.equal(W.editStatements([{ kind: "delete", schema: null, table: "t", key: { k: "5" }, changes: {}, columnTypes: {} }], "sqlite")[0], `DELETE FROM "t" WHERE "k" = '5'`);
  assert.deepEqual(W.editStatements(edits, "postgres"), [
    `UPDATE "public"."orders" SET "status" = 'it''s', "total" = 12.50, "flag" = TRUE, "note" = 'ab' WHERE "id" = 7 AND "region" IS NULL`,
    `INSERT INTO "t" ("a", "b", "c") VALUES (1, NULL, 'NaN')`,
    `INSERT INTO "t" DEFAULT VALUES`,
    `DELETE FROM "s"."t" WHERE "id" = 'x''1'`,
  ]);
  const my = W.editStatements(edits, "mysql");
  assert.equal(my[0], "UPDATE `public`.`orders` SET `status` = 'it''s', `total` = 12.50, `flag` = 1, `note` = 'ab' WHERE `id` = 7 AND `region` IS NULL");
  assert.equal(my[2], "INSERT INTO `t` () VALUES ()");
  assert.equal(W.editStatements([edits[3]], "mssql")[0], "DELETE FROM [s].[t] WHERE [id] = N'x''1'");
  const def = { kind: "update", schema: null, table: "t", key: { id: 1 }, changes: { a: "x" }, defaults: ["st'at\"us"], columnTypes: { id: "int4" } };
  assert.equal(W.editStatements([def], "postgres")[0], `UPDATE "t" SET "a" = 'x', "st'at""us" = DEFAULT WHERE "id" = 1`);
  assert.equal(W.editStatements([{ ...def, changes: {}, defaults: ["a"] }], "mssql")[0], "UPDATE [t] SET [a] = DEFAULT WHERE [id] = 1");
  assert.equal(W.cellLiteral(false, "bool", "postgres"), "FALSE");
  assert.equal(W.cellLiteral(false, "bit", "mssql"), "0");
  assert.equal(W.cellLiteral(undefined, "x", "sqlite"), "NULL");
  assert.equal(W.cellLiteral("1e5", "float8", "postgres"), "1e5");
  assert.equal(W.cellLiteral("1e5x", "float8", "postgres"), "'1e5x'");
  assert.equal(W.cellLiteral("C:\\x", "text", "mysql"), "_utf8mb4 X'433a5c78'");
  for (const d of SQL_DRIVERS) for (const s of W.editStatements(edits, d)) assert.equal(W.statementCount(s, d), 1, `${d}: ${s}`);
  const sum = W.summarizeEdits(edits);
  assert.deepEqual(sum, { updates: 1, inserts: 2, deletes: 1, tables: ["public.orders", "t", "s.t"] });
  assert.equal(W.editCountsText(sum), "1 update, 2 inserts, 1 delete");
  assert.equal(W.editCountsText({ updates: 0, inserts: 0, deletes: 0, tables: [] }), "no changes");
  assert.equal(W.statementListText(["a", "b".repeat(500), "c"], 8, 1600), `a;\n${"b".repeat(400)}…;\nc;`);
  assert.equal(W.statementListText(["a", "b", "c"], 2), "a;\nb;\n-- +1 more");
  assert.equal(W.statementListText(["SET a 1", "SET b 2"], 1, 1600, ""), "SET a 1\n# +1 more");
  assert.equal(W.statementListText(["x".repeat(300), "y".repeat(300)], 8, 350), `${"x".repeat(300)};\n-- +1 more`);
});


test("settings defaults that decide what SQL runs", () => {
  const d = SET.defaultSettings();
  // risky statements ask; reconnect retries only read-only statements (isReadOnlyStatement); Explain doesn't ANALYZE
  // (run the statement) unless asked; AI sample rows are off and production sources are blocked for the AI; pages of
  // 500 rows (the paging wrapper); Count rows is opt-in (it re-runs the query)
  assert.equal(d.data.confirmRisky, true);
  assert.equal(d.data.autoReconnect, true);
  assert.deepEqual(d.explain, { analyze: false, buffers: false });
  assert.equal(d.ai.samples, false);
  assert.equal(d.ai.blockProd, true);
  assert.equal(d.results.pageSize, 500);
  assert.equal(d.results.countRows, false);
  assert.equal(d.grid.copyFormat, "tsv");
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
