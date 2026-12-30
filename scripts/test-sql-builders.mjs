// SQL builder tests (docs/sql-safety-ts.md): golden SQL per dialect and hostile names / values for the table
// designer (CREATE / ALTER / SQLite rebuild — never drops data the user didn't remove), Copy as INSERT / UPDATE /
// WHERE / IN (UPDATE always carries the full key), SQL export, paging / count wrappers (never around a write), the
// filter bar, edit-context detection, sessions (list / cancel / kill), snippets, UI statement templates and
// cross-source routing. Every generated statement is checked with the independent tokenizer (scripts/lib/sqllex.mjs).
// Run: node scripts/test-sql-builders.mjs   (Node ≥ 22.18)   — part of `npm run test:sql` (coverage gate).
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

// federation.ts registers drag listeners when a window exists: a stub records them so they are exercised too
const listeners = {};
globalThis.window = { addEventListener: (type, fn) => (listeners[type] = fn), setTimeout: (fn) => fn() };
const D = await import("../src/ui/designerSql.ts");
const RG = await import("../src/ui/runGutter.ts");
const SP = await import("../src/sqlsplit.ts");
const X = await import("../src/ui/extractors.ts");
const F = await import("../src/ui/exportFormat.ts");
const U = await import("../src/ui/sqlutil.ts");
const S = await import("../src/ui/sessionsData.ts");
const N = await import("../src/ui/snippets.ts");
const T = await import("../src/ui/sqlTemplates.ts");
const FED = await import("../src/ui/federation.ts");
const W = await import("../src/ui/prodSafety.ts");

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

const DIALECTS = ["postgres", "mysql", "mssql", "sqlite"];
const HOSTILE_NAMES = ['we"ird', "we'ird", "a`b", "a]b", "a[b", "a.b", "a b", "Ünï", "日本", "select", "x;y", "x--y", "x/*y", "$$", "MixedCase", "_ok", "1st"];

/** One statement, nothing unterminated, no comment the generator didn't intend. */
function wellFormed(sql, d, { comments = false } = {}) {
  const toks = lexRef(sql, d === "mariadb" ? "mysql" : d);
  assert.ok(!toks.some((t) => t.open), `${d}: unterminated token in ${JSON.stringify(sql)}`);
  if (!comments) assert.ok(!toks.some((t) => t.t === "comment"), `${d}: comment in ${JSON.stringify(sql)}`);
  assert.equal(W.statementCount(sql, d), 1, `${d}: not one statement: ${JSON.stringify(sql)}`);
}

/** The quoted names of a statement, decoded (to check a hostile name survives exactly). */
function identNames(sql, d) {
  return lexRef(sql, d)
    .filter((t) => t.t === "ident")
    .map((t) => {
      const b = t.text.slice(1, -1);
      const c = t.text[0] === "[" ? "]" : t.text[0];
      return b.split(c + c).join(c);
    });
}

// ================================================================ designer: CREATE

const col = (k, name, type, x = {}) => ({ k, name, type, nn: false, def: "", pk: false, cmt: "", ...x });
const idx = (k, name, cols, x = {}) => ({ k, name, cols, uniq: false, ...x });
const fk = (k, name, cols, ref, refCols, onDelete = "", x = {}) => ({ k, name, cols, ref, refCols, onDelete, ...x });

test("designer: CREATE TABLE golden per dialect", () => {
  const st = {
    schema: "app",
    name: "orders",
    cols: [col("c1", "id", "integer", { nn: true, pk: true, auto: true }), col("c2", "status", "varchar(20)", { nn: true, def: "'new'", cmt: "it's the state" }), col("c3", "paid", "boolean", { def: "false" }), col("c4", "at", "timestamp", { def: "now()" }), col("c5", "gone", "int", { deleted: true })],
    idx: [idx("i1", "ix_status", "status, lower(status) DESC", { uniq: true }), idx("i0", "orders_pkey", "id", { prim: true }), idx("i2", "ix_del", "at", { deleted: true })],
    fks: [fk("f1", "fk_cust", "customer_id", "app.customers", "id", "CASCADE"), fk("f2", "fk_x", "a", '"S"."T"', "b", "NO ACTION"), fk("f3", "fk_del", "a", "t", "b", "", { deleted: true })],
  };
  assert.deepEqual(D.runnable(D.designSql("postgres", st, null).stmts), [
    "CREATE TABLE app.orders (\n    id integer NOT NULL,\n    status varchar(20) NOT NULL DEFAULT 'new',\n    paid boolean DEFAULT false,\n    at timestamp DEFAULT now(),\n    PRIMARY KEY (id),\n    CONSTRAINT fk_cust FOREIGN KEY (customer_id) REFERENCES app.customers (id) ON DELETE CASCADE,\n    CONSTRAINT fk_x FOREIGN KEY (a) REFERENCES \"S\".\"T\" (b)\n);",
    "CREATE UNIQUE INDEX ix_status ON app.orders (status, lower(status) DESC);",
    "COMMENT ON COLUMN app.orders.status IS 'it''s the state';",
  ]);
  assert.deepEqual(D.runnable(D.designSql("mysql", st, null).stmts), [
    "CREATE TABLE app.orders (\n    id integer NOT NULL AUTO_INCREMENT,\n    status varchar(20) NOT NULL DEFAULT 'new' COMMENT 'it''s the state',\n    paid boolean DEFAULT 0,\n    at timestamp DEFAULT CURRENT_TIMESTAMP,\n    PRIMARY KEY (id),\n    CONSTRAINT fk_cust FOREIGN KEY (customer_id) REFERENCES app.customers (id) ON DELETE CASCADE,\n    CONSTRAINT fk_x FOREIGN KEY (a) REFERENCES \"S\".\"T\" (b)\n);",
    "CREATE UNIQUE INDEX ix_status ON app.orders (status, lower(status) DESC);",
  ]);
  assert.deepEqual(D.runnable(D.designSql("mssql", st, null).stmts), [
    "CREATE TABLE app.orders (\n    id integer NOT NULL,\n    status varchar(20) NOT NULL DEFAULT 'new',\n    paid boolean NULL DEFAULT 0,\n    at timestamp NULL DEFAULT SYSUTCDATETIME(),\n    CONSTRAINT PK_orders PRIMARY KEY (id),\n    CONSTRAINT fk_cust FOREIGN KEY (customer_id) REFERENCES app.customers (id) ON DELETE CASCADE,\n    CONSTRAINT fk_x FOREIGN KEY (a) REFERENCES \"S\".\"T\" (b)\n);",
    "CREATE UNIQUE INDEX ix_status ON app.orders (status, lower(status) DESC);",
    "EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'it''s the state', @level0type = N'SCHEMA', @level0name = N'app', @level1type = N'TABLE', @level1name = N'orders', @level2type = N'COLUMN', @level2name = N'status';",
  ]);
  const lite = D.designSql("sqlite", { ...st, schema: "main" }, null);
  assert.deepEqual(D.runnable(lite.stmts), [
    "CREATE TABLE orders (\n    id integer PRIMARY KEY AUTOINCREMENT,\n    status varchar(20) NOT NULL DEFAULT 'new',\n    paid boolean DEFAULT 0,\n    at timestamp DEFAULT CURRENT_TIMESTAMP,\n    CONSTRAINT fk_cust FOREIGN KEY (customer_id) REFERENCES app.customers (id) ON DELETE CASCADE,\n    CONSTRAINT fk_x FOREIGN KEY (a) REFERENCES \"S\".\"T\" (b)\n);",
    "CREATE UNIQUE INDEX ix_status ON orders (status, lower(status) DESC);",
  ]);
  assert.equal(lite.stmts[lite.stmts.length - 1].note, true);
  // SQLite: composite / non-integer keys stay a PRIMARY KEY clause; mssql without a schema comments under dbo
  assert.match(D.designSql("sqlite", { schema: "aux", name: "t", cols: [col("a", "a", "text", { pk: true, auto: true }), col("b", "b", "int", { pk: true })], idx: [], fks: [] }, null).stmts[0].sql, /^CREATE TABLE aux\.t \(\n    a text,\n    b int,\n    PRIMARY KEY \(a, b\)\n\);$/);
  assert.match(D.designSql("mssql", { schema: null, name: "t", cols: [col("a", "a", "int", { cmt: "c" })], idx: [], fks: [] }, null).stmts[1].sql, /@level0name = N'dbo'/);
  assert.equal(D.designSql("postgres", { schema: null, name: "t", cols: [col("a", "a", "int")], idx: [], fks: [] }, null).stmts.length, 1);
});

test("designer: identifiers, literals, types, defaults", () => {
  assert.equal(D.ident("postgres", "orders"), "orders");
  assert.equal(D.ident("postgres", "Orders"), '"Orders"');
  assert.equal(D.ident("postgres", "select"), '"select"');
  assert.equal(D.ident("mysql", "Orders"), "Orders");
  assert.equal(D.ident("mysql", "a`b"), "`a``b`");
  assert.equal(D.ident("mssql", "@x#"), "[@x#]");
  assert.equal(D.ident("mssql", "x@#"), "x@#");
  assert.equal(D.ident("mssql", "a]b"), "[a]]b]");
  assert.equal(D.ident("sqlite", 'a"b'), '"a""b"');
  assert.equal(D.qname("sqlite", "main", "t"), "t");
  assert.equal(D.qname("sqlite", "aux", "t"), "aux.t");
  assert.equal(D.qname("sqlite", null, "t"), "t");
  assert.equal(D.qname("postgres", "s", "t"), "s.t");
  assert.equal(D.lit("it's"), "'it''s'");
  assert.equal(D.lit("C:\\"), "'C:\\'");
  assert.equal(D.lit("C:\\", "mysql"), "'C:\\\\'");
  assert.equal(literalValue(D.lit("a\\'; DROP TABLE t; --", "mysql"), "mysql"), "a\\'; DROP TABLE t; --");
  assert.equal(D.colList("postgres", "a, B, lower(c), \"d\" DESC, (e + 1)"), 'a, "B", lower(c), "d" DESC, (e + 1)');
  assert.deepEqual(D.splitCols("a, f(b, c), , d"), ["a", "f(b, c)", "d"]);
  assert.equal(D.colList("mssql", "a b DESC, a b, x[y], c", ["a b", "x[y]"]), "[a b] DESC, [a b], [x[y]]], c");
  assert.equal(D.normType("postgres", "Character Varying ( 20 )"), "varchar(20)");
  assert.equal(D.normType("postgres", "int4[]"), "integer[]");
  assert.equal(D.normType("postgres", "bpchar(3)"), "char(3)");
  assert.equal(D.normType("postgres", "timestamp with time zone"), "timestamptz");
  assert.equal(D.normType("postgres", "my type"), "my type");
  assert.equal(D.normType("mysql", "INT(11)"), "int");
  assert.equal(D.normType("mysql", "integer"), "int");
  assert.equal(D.normType("mysql", "tinyint(1)"), "tinyint(1)");
  assert.equal(D.normType("mssql", " NVARCHAR( 10 ) "), "nvarchar(10)");
  assert.equal(D.sameType("postgres", "int", "integer"), true);
  assert.equal(D.dialectDefault("mysql", "TRUE"), "1");
  assert.equal(D.dialectDefault("mssql", "false"), "0");
  assert.equal(D.dialectDefault("postgres", "true"), "true");
  assert.equal(D.dialectDefault("postgres", "NOW()"), "now()");
  assert.equal(D.dialectDefault("sqlite", "now()"), "CURRENT_TIMESTAMP");
  assert.equal(D.dialectDefault("mssql", "now()"), "SYSUTCDATETIME()");
  assert.equal(D.dialectDefault("mysql", "  "), "");
  assert.equal(D.dialectDefault("mysql", "42"), "42");
  assert.equal(D.transactionalDdl("mysql"), false);
  assert.equal(D.transactionalDdl("sqlite"), true);
  assert.deepEqual(D.runnable([{ sql: "-- n", note: true }, { sql: "X;" }]), ["X;"]);
  // import: types per inferred kind, column names, CREATE TABLE
  const kinds = ["int", "bigint", "decimal", "bool", "date", "timestamp", "json", "text"];
  assert.deepEqual(kinds.map((k) => D.typeForKind("postgres", k, 10, 12, 4)), ["integer", "bigint", "numeric(12,4)", "boolean", "date", "timestamptz", "jsonb", "text"]);
  assert.deepEqual(kinds.map((k) => D.typeForKind("mysql", k, 10, 1, 20)), ["INT", "BIGINT", "DECIMAL(21,10)", "TINYINT(1)", "DATE", "DATETIME(6)", "JSON", "VARCHAR(100)"]);
  assert.deepEqual(kinds.map((k) => D.typeForKind("mssql", k, 5000, 50, 2)), ["int", "bigint", "decimal(38,2)", "bit", "date", "datetime2", "nvarchar(max)", "nvarchar(max)"]);
  assert.deepEqual(kinds.map((k) => D.typeForKind("sqlite", k, 10, 1, 1)), ["INTEGER", "INTEGER", "NUMERIC", "INTEGER", "TEXT", "TEXT", "TEXT", "TEXT"]);
  assert.deepEqual([0, 30, 150, 800, 5000].map((n) => D.typeForKind("mysql", "text", n, 0, 0)), ["VARCHAR(255)", "VARCHAR(100)", "VARCHAR(255)", "VARCHAR(1000)", "TEXT"]);
  assert.equal(D.typeForKind("mssql", "text", 150, 0, 0), "nvarchar(255)");
  assert.equal(D.columnNameFor(" Customer.ID "), "customer_id");
  assert.equal(D.columnNameFor("***"), "column");
  assert.equal(D.columnNameFor("1st"), "c_1st");
  assert.equal(D.createTableForImport("mssql", "dbo", "Imp ort", [{ name: "a b", type: "int" }]), "CREATE TABLE dbo.[Imp ort] (\n    [a b] int NULL\n);");
});

test("designer: hostile names are quoted per dialect and survive exactly (CREATE, ALTER, rebuild)", () => {
  for (const d of DIALECTS) {
    for (const n of HOSTILE_NAMES) {
      const st = { schema: d === "sqlite" ? null : "s" + n, name: "t" + n, cols: [col("a", n, "int", { pk: true, cmt: "c" + n }), col("b", "b" + n, "int")], idx: [idx("i", "ix" + n, n + ", b" + n)], fks: [] };
      const out = D.runnable(D.designSql(d, st, null).stmts);
      for (const s of out) wellFormed(s, d);
      const names = out.flatMap((s) => identNames(s, d === "sqlite" ? "sqlite" : d));
      // every name that needed quotes appears decoded exactly once somewhere
      if (D.ident(d, n) !== n) assert.ok(names.includes(n), `${d}: ${n} lost in ${out.join(" ")}`);
      // ALTER: rename everything, add / drop a column, comment
      const orig = { ...st, cols: st.cols.map((c) => ({ ...c })), idx: st.idx.map((x) => ({ ...x })) };
      const cur = { ...st, name: "u" + n, cols: [{ ...st.cols[0], name: "r" + n, cmt: "x" + n }, { ...st.cols[1], deleted: true }, col("c", "new" + n, "int", { def: "1" })], idx: [{ ...st.idx[0], name: "jx" + n }], fks: [] };
      const alter = D.designSql(d, cur, orig);
      for (const s of D.runnable(alter.stmts)) wellFormed(s, d);
    }
  }
});

test("designer: ALTER golden — PostgreSQL", () => {
  const orig = {
    schema: "public",
    name: "customers",
    pkName: "customers_pk",
    cols: [col("a", "id", "integer", { nn: true, pk: true }), col("b", "name", "text"), col("c", "score", "int", { def: "0", cmt: "old" }), col("d", "legacy", "text"), col("e", "note", "text", { cmt: "n" })],
    idx: [idx("i1", "ix_name", "name"), idx("i2", "ix_score", "score"), idx("i3", "ix_old", "legacy"), idx("i0", "customers_pk", "id", { prim: true })],
    fks: [fk("f1", "fk_old", "legacy", "x", "id")],
  };
  const cur = {
    schema: "public",
    name: "clients",
    cols: [col("a", "id", "integer", { nn: true, pk: true }), col("b", "label", "varchar(50)", { nn: true, def: "'x'" }), col("c", "score", "int", { cmt: "" }), col("d", "legacy", "text", { deleted: true }), col("e", "note", "text", { cmt: "new note" }), col("n", "added", "int", { cmt: "it's new", pk: true }), col("z", "skip", "int", { deleted: true })],
    idx: [idx("i1", "ix_label", "name"), idx("i2", "ix_score", "score, id", { uniq: true }), idx("i3", "ix_old", "legacy", { deleted: true }), idx("i0", "customers_pk", "id", { prim: true }), idx("i4", "ix_new", "label"), idx("i5", "ix_gone", "x", { deleted: true }), idx("i6", "p", "x", { prim: true })],
    fks: [fk("f1", "fk_old", "legacy", "x", "id", "", { deleted: true }), fk("f2", "fk_new", "added", "public.other", "id", "SET NULL"), fk("f3", "fk_d", "x", "y", "z", "", { deleted: true })],
  };
  assert.deepEqual(D.runnable(D.designSql("postgres", cur, orig).stmts), [
    "ALTER TABLE public.customers DROP CONSTRAINT fk_old;",
    "DROP INDEX public.ix_score;",
    "DROP INDEX public.ix_old;",
    "ALTER TABLE public.customers RENAME COLUMN name TO label;",
    "ALTER TABLE public.customers ALTER COLUMN label TYPE varchar(50) USING label::varchar(50);",
    "ALTER TABLE public.customers ALTER COLUMN label SET NOT NULL;",
    "ALTER TABLE public.customers ALTER COLUMN label SET DEFAULT 'x';",
    "ALTER TABLE public.customers ALTER COLUMN score DROP DEFAULT;",
    "COMMENT ON COLUMN public.customers.score IS NULL;",
    "ALTER TABLE public.customers DROP COLUMN legacy;",
    "COMMENT ON COLUMN public.customers.note IS 'new note';",
    "ALTER TABLE public.customers ADD COLUMN added int;",
    "COMMENT ON COLUMN public.customers.added IS 'it''s new';",
    "ALTER TABLE public.customers DROP CONSTRAINT customers_pk;",
    "ALTER TABLE public.customers ADD PRIMARY KEY (id, added);",
    "ALTER INDEX public.ix_name RENAME TO ix_label;",
    "CREATE UNIQUE INDEX ix_score ON public.customers (score, id);",
    "CREATE INDEX ix_new ON public.customers (label);",
    "ALTER TABLE public.customers ADD CONSTRAINT fk_new FOREIGN KEY (added) REFERENCES public.other (id) ON DELETE SET NULL;",
    "ALTER TABLE public.customers RENAME TO clients;",
  ]);
  // no change → no statements; default PK name; reordering can't be done
  assert.deepEqual(D.designSql("postgres", orig, orig).stmts, []);
  const pkOnly = { ...orig, pkName: null, cols: orig.cols.map((c) => ({ ...c, pk: c.k === "b" })) };
  assert.deepEqual(D.runnable(D.designSql("postgres", pkOnly, { ...orig, pkName: null }).stmts), ["ALTER TABLE public.customers DROP CONSTRAINT customers_pkey;", "ALTER TABLE public.customers ADD PRIMARY KEY (name);"]);
  const reorder = D.designSql("postgres", { ...orig, cols: [orig.cols[1], orig.cols[0], ...orig.cols.slice(2)] }, orig);
  assert.deepEqual(reorder.stmts, [{ sql: "-- PostgreSQL can't reorder existing columns; the new order isn't applied", note: true }]);
  const noPk = D.designSql("postgres", { ...orig, cols: orig.cols.map((c) => ({ ...c, pk: false })) }, orig);
  assert.deepEqual(D.runnable(noPk.stmts), ["ALTER TABLE public.customers DROP CONSTRAINT customers_pk;"]);
  // renaming to an empty name is ignored
  assert.deepEqual(D.designSql("postgres", { ...orig, name: "  " }, orig).stmts, []);
});

test("designer: ALTER golden — MySQL", () => {
  const orig = { schema: "shop", name: "t", cols: [col("a", "id", "int", { pk: true, nn: true, auto: true }), col("b", "name", "text"), col("c", "price", "int"), col("d", "old", "int"), col("e", "x", "int")], idx: [idx("i1", "ix1", "name"), idx("i2", "ix2", "price")], fks: [fk("f1", "fk1", "old", "o", "id")] };
  const cur = {
    schema: "shop",
    name: "t2",
    cols: [col("n0", "first", "int"), col("a", "id", "int", { pk: true, nn: true, auto: true }), col("b", "title", "text"), col("c", "cost", "decimal(10,2)", { cmt: "C:\\" }), col("d", "old", "int", { deleted: true }), col("e", "x", "bigint"), col("n1", "after_x", "int")],
    idx: [idx("i1", "ix_name", "name"), idx("i2", "ix2", "price", { uniq: true })],
    fks: [fk("f1", "fk1", "old", "o", "id", "", { deleted: true })],
  };
  assert.deepEqual(D.runnable(D.designSql("mysql", cur, orig).stmts), [
    "ALTER TABLE shop.t DROP FOREIGN KEY fk1;",
    "DROP INDEX ix2 ON shop.t;",
    "ALTER TABLE shop.t ADD COLUMN first int FIRST;",
    "ALTER TABLE shop.t RENAME COLUMN name TO title;",
    "ALTER TABLE shop.t CHANGE COLUMN price cost decimal(10,2) COMMENT 'C:\\\\';",
    "ALTER TABLE shop.t DROP COLUMN old;",
    "ALTER TABLE shop.t MODIFY COLUMN x bigint;",
    "ALTER TABLE shop.t ADD COLUMN after_x int AFTER x;",
    "ALTER TABLE shop.t RENAME INDEX ix1 TO ix_name;",
    "CREATE UNIQUE INDEX ix2 ON shop.t (price);",
    "RENAME TABLE shop.t TO shop.t2;",
  ]);
  // primary key: drop + add, only add, only drop
  const k = (pk) => ({ ...orig, cols: orig.cols.map((c) => ({ ...c, pk: pk.includes(c.k) })) });
  assert.deepEqual(D.runnable(D.designSql("mysql", k(["b"]), orig).stmts), ["ALTER TABLE shop.t DROP PRIMARY KEY, ADD PRIMARY KEY (name);"]);
  assert.deepEqual(D.runnable(D.designSql("mysql", k(["b"]), k([])).stmts), ["ALTER TABLE shop.t ADD PRIMARY KEY (name);"]);
  assert.deepEqual(D.runnable(D.designSql("mysql", k([]), orig).stmts), ["ALTER TABLE shop.t DROP PRIMARY KEY;"]);
  // reorder: MODIFY … FIRST / AFTER for the moved columns only
  const re = { ...orig, cols: [orig.cols[2], orig.cols[0], orig.cols[1], orig.cols[3], orig.cols[4]] };
  assert.deepEqual(D.runnable(D.designSql("mysql", re, orig).stmts), ["ALTER TABLE shop.t MODIFY COLUMN price int FIRST;", "ALTER TABLE shop.t MODIFY COLUMN id int NOT NULL AUTO_INCREMENT AFTER price;", "ALTER TABLE shop.t MODIFY COLUMN name text AFTER id;"]);
  const re2 = { ...orig, cols: [col("q", "new", "int"), orig.cols[1], orig.cols[0], ...orig.cols.slice(2)] };
  assert.deepEqual(D.runnable(D.designSql("mysql", re2, orig).stmts), ["ALTER TABLE shop.t ADD COLUMN new int FIRST;", "ALTER TABLE shop.t MODIFY COLUMN name text AFTER new;", "ALTER TABLE shop.t MODIFY COLUMN id int NOT NULL AUTO_INCREMENT AFTER name;"]);
});

test("designer: ALTER golden — SQL Server", () => {
  const orig = {
    schema: null,
    name: "t",
    defaultConstraints: { score: "DF_old", gone: "DF_gone" },
    cols: [col("a", "id", "int", { pk: true, nn: true }), col("b", "name", "nvarchar(10)", { cmt: "n" }), col("c", "score", "int", { def: "0" }), col("d", "gone", "int", { def: "1" }), col("e", "plain", "int", { def: "5", cmt: "p" }), col("f", "nodef", "int"), col("g", "nocm", "int")],
    idx: [idx("i1", "ix1", "name"), idx("i2", "ix2", "score")],
    fks: [fk("f1", "fk1", "x", "y", "z")],
  };
  const cur = {
    schema: null,
    name: "t2",
    cols: [col("a", "id", "int", { pk: true, nn: true }), col("b", "label", "nvarchar(20)", { nn: true, cmt: "n2" }), col("c", "score", "int", { def: "now()" }), col("d", "gone", "int", { deleted: true }), col("e", "plain", "int", { def: "", cmt: "" }), col("f", "nodef", "int", { def: "true" }), col("g", "nocm", "int", { cmt: "added" }), col("n", "added", "int", { nn: true, def: "1", cmt: "c" }), col("m", "bare", "int")],
    idx: [idx("i1", "ix_one", "name"), idx("i2", "ix2", "score", { deleted: true })],
    fks: [fk("f1", "fk1", "x", "y", "z", "", { deleted: true })],
  };
  assert.deepEqual(D.runnable(D.designSql("mssql", cur, orig).stmts), [
    "ALTER TABLE t DROP CONSTRAINT fk1;",
    "DROP INDEX ix2 ON t;",
    "EXEC sp_rename N'[dbo].[t].[name]', N'label', N'COLUMN';",
    "ALTER TABLE t ALTER COLUMN label nvarchar(20) NOT NULL;",
    "EXEC sp_updateextendedproperty @name = N'MS_Description', @value = N'n2', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N't', @level2type = N'COLUMN', @level2name = N'label';",
    "ALTER TABLE t DROP CONSTRAINT DF_old;",
    "ALTER TABLE t ADD CONSTRAINT DF_t2_score DEFAULT SYSUTCDATETIME() FOR score;",
    "ALTER TABLE t DROP CONSTRAINT DF_gone;",
    "ALTER TABLE t DROP COLUMN gone;",
    "EXEC sp_dropextendedproperty @name = N'MS_Description', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N't', @level2type = N'COLUMN', @level2name = N'plain';",
    "ALTER TABLE t ADD CONSTRAINT DF_t2_nodef DEFAULT 1 FOR nodef;",
    "EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'added', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N't', @level2type = N'COLUMN', @level2name = N'nocm';",
    "ALTER TABLE t ADD added int NOT NULL CONSTRAINT DF_t2_added DEFAULT 1;",
    "EXEC sp_addextendedproperty @name = N'MS_Description', @value = N'c', @level0type = N'SCHEMA', @level0name = N'dbo', @level1type = N'TABLE', @level1name = N't', @level2type = N'COLUMN', @level2name = N'added';",
    "ALTER TABLE t ADD bare int NULL;",
    "EXEC sp_rename N'[dbo].[t].[ix1]', N'ix_one', N'INDEX';",
    "EXEC sp_rename N'[dbo].[t]', N't2';",
  ]);
  const notes = D.designSql("mssql", cur, orig).stmts.filter((s) => s.note).map((s) => s.sql);
  assert.deepEqual(notes, ["-- The old default of plain has no known constraint name: drop it by hand if needed"]);
  // primary key with the default constraint name, re-added under PK_<new name>
  const pk = D.designSql("mssql", { ...orig, cols: orig.cols.map((c) => ({ ...c, pk: c.k === "b" })) }, orig);
  assert.deepEqual(D.runnable(pk.stmts), ["ALTER TABLE t DROP CONSTRAINT PK_t;", "ALTER TABLE t ADD CONSTRAINT PK_t PRIMARY KEY (name);"]);
  // sp_rename names with dots / brackets are bracketed (never another object)
  const odd = { schema: "my.s", name: "a]b", cols: [col("a", "c.d", "int")], idx: [], fks: [] };
  assert.deepEqual(D.runnable(D.designSql("mssql", { ...odd, cols: [{ ...odd.cols[0], name: "e" }] }, odd).stmts), ["EXEC sp_rename N'[my.s].[a]]b].[c.d]', N'e', N'COLUMN';"]);
});

test("designer: SQLite rebuild copies every kept column, drops the old table only after the copy", () => {
  const orig = { schema: "main", name: "t", autoIncrement: true, cols: [col("a", "id", "INTEGER", { pk: true, auto: true }), col("b", "name", "text"), col("c", "old", "int")], idx: [idx("i1", "ix", "name"), idx("i0", "pk", "id", { prim: true }), idx("i2", "ixd", "old")], fks: [fk("f1", "fk1", "old", "o", "id")] };
  const cur = { schema: "main", name: "t", cols: [col("a", "id", "INTEGER", { pk: true, auto: true }), col("b", "title", "varchar(9)", { nn: true }), col("c", "old", "int", { deleted: true }), col("n", "added", "int", { nn: true, def: "0", cmt: "x" })], idx: [idx("i1", "ix", "name"), idx("i0", "pk", "id", { prim: true }), idx("i2", "ixd", "old", { deleted: true })], fks: [fk("f1", "fk1", "old", "o", "id", "", { deleted: true }), fk("f2", "fk2", "added", "o", "id")] };
  const r = D.designSql("sqlite", cur, orig);
  assert.equal(r.rebuild, true);
  assert.deepEqual(D.runnable(r.stmts), [
    "PRAGMA foreign_keys = OFF;",
    "CREATE TABLE t_new (\n    id INTEGER PRIMARY KEY AUTOINCREMENT,\n    title varchar(9) NOT NULL,\n    added int NOT NULL DEFAULT 0,\n    CONSTRAINT fk2 FOREIGN KEY (added) REFERENCES o (id)\n);",
    "INSERT INTO t_new (id, title)\nSELECT id, name FROM t;",
    "DROP TABLE t;",
    "ALTER TABLE t_new RENAME TO t;",
    "CREATE INDEX ix ON t (name);",
    "PRAGMA foreign_keys = ON;",
  ]);
  // every reason for a rebuild
  const base = { schema: null, name: "t", cols: [col("a", "id", "int", { pk: true }), col("b", "v", "text")], idx: [], fks: [fk("f", "fk", "v", "o", "id")] };
  const reasons = [
    { ...base, cols: [...base.cols, col("n", "k", "int", { pk: true })] },
    { ...base, cols: [...base.cols, col("n", "nn", "int", { nn: true })] },
    { ...base, cols: [{ ...base.cols[0], deleted: true }, base.cols[1]] },
    { ...base, cols: [base.cols[0], { ...base.cols[1], type: "int" }] },
    { ...base, cols: [base.cols[0], { ...base.cols[1], nn: true }] },
    { ...base, cols: [base.cols[0], { ...base.cols[1], def: "'x'" }] },
    { ...base, cols: [{ ...base.cols[0], pk: false }, { ...base.cols[1], pk: true }] },
    { ...base, cols: [base.cols[1], base.cols[0]] },
    { ...base, fks: [{ ...base.fks[0], deleted: true }] },
    { ...base, fks: [...base.fks, fk("g", "fk2", "v", "p", "id")] },
  ];
  for (const cur2 of reasons) assert.equal(D.designSql("sqlite", cur2, base).rebuild, true, JSON.stringify(cur2.cols));
  // no rebuild: add a nullable column, rename a column, comments only (a note), rename the table, index rename
  const plain = D.designSql("sqlite", { ...base, name: "u", cols: [base.cols[0], { ...base.cols[1], name: "w", cmt: "c" }, col("n", "x", "int"), col("m", "y", "int", { nn: true, def: "1" })], idx: [idx("i", "ix", "w")] }, { ...base, idx: [idx("i", "ix_old", "w")] });
  assert.equal(plain.rebuild, false);
  assert.deepEqual(D.runnable(plain.stmts), ['ALTER TABLE t RENAME COLUMN v TO w;', "ALTER TABLE t ADD COLUMN x int;", "ALTER TABLE t ADD COLUMN y int NOT NULL DEFAULT 1;", "DROP INDEX ix_old;", "CREATE INDEX ix ON t (w);", "ALTER TABLE t RENAME TO u;"]);
  assert.equal(plain.stmts[plain.stmts.length - 1].note, true);
  // a column the design doesn't list at all is kept (only deleted: true removes data)
  const lost = D.designSql("sqlite", { ...base, cols: [{ ...base.cols[0], type: "integer" }] }, base);
  assert.match(D.runnable(lost.stmts).join("\n"), /INSERT INTO t_new \(id, v\)\nSELECT id, v FROM t;/);
  // composite key in a rebuild; rebuild keeps the table name when the new one is blank
  const comp = D.designSql("sqlite", { ...base, name: " ", cols: [base.cols[0], { ...base.cols[1], pk: true }] }, base);
  assert.match(comp.stmts[2].sql, /PRIMARY KEY \(id, v\)/);
  assert.match(comp.stmts[5].sql, /RENAME TO t;$/);
});

test("designer: data is only dropped for columns the user removed (randomized designs, every dialect)", () => {
  let seed = 11;
  const r = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let k = 0; k < 600; k++) {
    const d = DIALECTS[k % 4];
    const n = 2 + Math.floor(r() * 4);
    const orig = { schema: d === "sqlite" ? null : "s", name: "t", cols: [], idx: [], fks: [] };
    for (let c = 0; c < n; c++) orig.cols.push(col("k" + c, "c" + c, ["int", "text", "varchar(9)"][c % 3], { pk: c === 0, nn: c === 0 }));
    const cur = { ...orig, cols: orig.cols.map((c) => ({ ...c })) };
    const removed = new Set();
    for (const c of cur.cols) {
      const x = r();
      if (x < 0.2 && !c.pk) {
        c.deleted = true;
        removed.add(c.name);
      } else if (x < 0.4) c.type = c.type === "int" ? "bigint" : "text";
      else if (x < 0.5) c.name = c.name + "_r";
      else if (x < 0.6) c.nn = !c.nn;
      else if (x < 0.7) c.def = "1";
    }
    if (r() < 0.3) cur.cols.push(col("new", "added", "int", { nn: r() < 0.5, def: r() < 0.5 ? "0" : "" }));
    if (r() < 0.2) cur.cols.reverse();
    const res = D.designSql(d, cur, orig);
    const stmts = D.runnable(res.stmts);
    for (const s of stmts) {
      const m = /DROP COLUMN (\S+);$/.exec(s);
      if (m) assert.ok(removed.has(m[1]), `${d}: dropped ${m[1]} that the user didn't remove`);
      assert.doesNotMatch(s, /^TRUNCATE|^DELETE/);
    }
    const drops = stmts.filter((s) => /^DROP TABLE/.test(s));
    if (drops.length) {
      assert.equal(d, "sqlite");
      const ins = stmts.findIndex((s) => s.startsWith("INSERT INTO"));
      assert.ok(ins >= 0 && ins < stmts.indexOf(drops[0]), "DROP TABLE before the copy");
      const copied = /SELECT (.*) FROM/.exec(stmts[ins])[1].split(", ");
      for (const c of orig.cols) if (!removed.has(c.name)) assert.ok(copied.includes(c.name), `${c.name} not copied`);
    }
    for (const s of stmts) wellFormed(s, d);
  }
});

test("designer: Apply order (SQLite pragmas around the transaction, MySQL without one)", () => {
  const stmts = ["PRAGMA foreign_keys = OFF;", "CREATE TABLE x (a int);", "PRAGMA foreign_keys = ON;"];
  assert.deepEqual(D.applyPlan("sqlite", stmts), { pre: ["PRAGMA foreign_keys = OFF;"], begin: "BEGIN", main: ["CREATE TABLE x (a int);"], commit: "COMMIT", rollback: "ROLLBACK", post: ["PRAGMA foreign_keys = ON;"] });
  assert.deepEqual(D.applyPlan("mysql", ["A;", "B;"]), { pre: [], begin: null, main: ["A;", "B;"], commit: null, rollback: null, post: [] });
  assert.deepEqual(D.applyPlan("mssql", ["A;"]), { pre: [], begin: "BEGIN TRANSACTION", main: ["A;"], commit: "COMMIT TRANSACTION", rollback: "ROLLBACK TRANSACTION", post: [] });
  assert.deepEqual(D.applyPlan("postgres", stmts).main, stmts);
});

// ================================================================ Copy as INSERT / UPDATE / WHERE / IN

const C = (name, typeName, source = name) => ({ name, typeName, source });
const input = (driver, columns, rows, extra = {}) => ({ columns, rows, driver, table: "s.t", key: null, ...extra });

test("extractors: literals per dialect for hostile values", () => {
  const vals = ["it's", "C:\\path\\", "a\\'b", "\n\r\t", "é😀", "--", "/*", "]", "`", '"', "$$", ";"];
  for (const d of DIALECTS) {
    for (const v of vals) {
      const lit = X.sqlString(v, d);
      assert.equal(literalValue(lit, d), v, `${d}: ${JSON.stringify(v)} → ${lit}`);
    }
  }
  assert.equal(X.sqlString("é", "mssql"), "N'é'");
  assert.equal(X.sqlString("e", "mssql"), "'e'");
  assert.equal(X.sqlLiteral(null, "int", "postgres"), "NULL");
  assert.equal(X.sqlLiteral(undefined, "int", "postgres"), "NULL");
  assert.equal(X.sqlLiteral(true, "bool", "postgres"), "TRUE");
  assert.equal(X.sqlLiteral(false, "bool", "mysql"), "FALSE");
  assert.equal(X.sqlLiteral(true, "bit", "mssql"), "1");
  assert.equal(X.sqlLiteral(false, "bit", "mssql"), "0");
  assert.equal(X.sqlLiteral(-0, "int", "postgres"), "0");
  assert.equal(X.sqlLiteral(1e21, "float8", "postgres"), "1e+21");
  assert.equal(X.sqlLiteral(NaN, "float8", "postgres"), "'NaN'");
  assert.equal(X.sqlLiteral(Infinity, "float8", "mysql"), "'Infinity'");
  assert.equal(X.sqlLiteral(" 12.50 ", "numeric", "postgres"), "12.50");
  assert.equal(X.sqlLiteral("9223372036854775808", "int8", "postgres"), "9223372036854775808");
  assert.equal(X.sqlLiteral("1e999", "numeric", "postgres"), "1e999");
  assert.equal(X.sqlLiteral("12; DROP", "numeric", "postgres"), "'12; DROP'");
  assert.equal(X.sqlLiteral("1", "interval", "postgres"), "'1'");
  assert.equal(X.sqlLiteral("0xDEADbeef", "bytea", "postgres"), "'\\xdeadbeef'::bytea");
  assert.equal(X.sqlLiteral("0x00", "blob", "sqlite"), "X'00'");
  assert.equal(X.sqlLiteral("0x00", "varbinary", "mysql"), "X'00'");
  assert.equal(X.sqlLiteral("0x00", "varbinary", "mssql"), "0x00");
  assert.equal(X.hexLiteral("AB", "redis"), "'0xab'");
  assert.equal(X.sqlLiteral("0xZZ", "bytea", "postgres"), "'0xZZ'");
  assert.equal(X.sqlLiteral("2026-01-01", "date", "mssql"), "'2026-01-01'");
  assert.equal(X.truncatedBinary("0xab…", "bytea"), true);
  assert.equal(X.truncatedBinary("0xab", "bytea"), false);
  assert.equal(X.truncatedBinary("0xab…", "text"), false);
  assert.equal(X.truncatedBinary(5, "bytea"), false);
  assert.equal(X.jsonValue(true, "bool"), "true");
  assert.equal(X.jsonValue(false, "bool"), "false");
  assert.equal(X.jsonValue(NaN, "float8"), '"NaN"');
  assert.equal(X.jsonValue(5, "int"), "5");
  assert.equal(X.jsonValue("12345678901234567890", "numeric"), '"12345678901234567890"');
  assert.equal(X.jsonValue("1.5", "numeric"), "1.5");
  assert.equal(X.jsonValue("1e999", "float8"), '"1e999"');
  assert.equal(X.jsonValue("0.1234567890123456789", "numeric"), '"0.1234567890123456789"');
  assert.equal(X.jsonValue(null, "x"), "null");
  assert.deepEqual(X.splitQualified('"a""b".`c``d`.[e]].f] g.h'), ['a"b', "c`d", "e].f", "g", "h"]);
  assert.equal(X.tableRef("sqlite", "MAIN", "t"), "t");
  assert.equal(X.tableRef("postgres", "Public", "my t"), '"Public"."my t"');
  assert.equal(X.tableRef("mysql", null, "t"), "t");
});

test("extractors: INSERT — one statement per row, computed columns left out, truncated binary refused", () => {
  const cols = [C("id", "int"), C("v", "text"), C("calc", "int", null), C("b", "bytea")];
  const rows = [[1, "x'y", 5, "0x00"], [2, null, 6, "0xab…"]];
  for (const d of DIALECTS) {
    const out = X.extract("insert", input(d, cols, rows)).split("\n");
    assert.equal(out.length, 2);
    wellFormed(out[0], d);
    assert.match(out[1], /^-- Row 2 left out: b holds binary data shortened/);
  }
  assert.equal(X.extract("insert", input("postgres", cols, rows)).split("\n")[0], "INSERT INTO s.t (id, v, b) VALUES (1, 'x''y', '\\x00'::bytea);");
  assert.equal(X.extract("insert", input("postgres", [C("calc", "int", null)], [[1]])), "-- None of the selected columns is a column of s.t.");
  assert.equal(X.extract("insert", input("postgres", [C("a", "int")], [[1]], { table: "" })), "INSERT INTO <table> (a) VALUES (1);");
});

const KEY = (rows, cols = [C("id", "int")]) => ({ columns: cols, rows });

test("extractors: UPDATE — full key in every WHERE, refuses without one", () => {
  const cols = [C("id", "int"), C("status", "text"), C("calc", "int", null), C("blob", "bytea")];
  const rows = [[1, "paid", 9, "0x01"], [2, "it's", 9, "0x02…"], [3, "x", 9, "0x03"], [4, "y", 9, "0x04"]];
  const key = KEY([[1], [2], [null], []]);
  const out = X.extract("update", input("postgres", cols, rows, { key })).split("\n");
  assert.deepEqual(out, [
    "UPDATE s.t SET status = 'paid', blob = '\\x01'::bytea WHERE id = 1;",
    "-- Row 2 left out: blob holds binary data shortened for display (over 4096 bytes).",
    "-- Row 3 left out: no value for its key (id).",
    "-- Row 4 left out: no value for its key (id).",
  ]);
  // composite key from columns that aren't selected; key column names compared case-insensitively
  const comp = input("mssql", [C("ID", "int", "Id"), C("v", "nvarchar")], [[1, "é"]], { key: KEY([[1, "a]b"]], [C("id", "int", "Id"), C("Region", "nvarchar")]), table: "[dbo].[t]" });
  assert.equal(X.extract("update", comp), "UPDATE [dbo].[t] SET v = N'é' WHERE Id = 1 AND Region = 'a]b';");
  assert.equal(X.extract("update", input("postgres", cols, rows, { key: null })), "-- SQL UPDATE needs a key: The result has no known key columns (a simple SELECT of one table with its primary key).");
  assert.equal(X.extract("update", input("postgres", cols, rows, { key: { columns: [], rows: [] } })).startsWith("-- SQL UPDATE needs a key"), true);
  assert.equal(X.extract("update", input("postgres", [C("id", "int"), C("c", "int", null)], [[1, 2]], { key: KEY([[1]]) })), "-- Select at least one column besides the key (id) to build UPDATE statements.");
  assert.equal(X.extract("update", input("postgres", [C("v", "text")], [["a"]], { key: KEY([[1]], [{ name: "k", typeName: "int" }]), table: "" })), "UPDATE <table> SET v = 'a' WHERE k = 1;");
  assert.equal(X.extract("update", input("postgres", [{ name: "k", typeName: "int" }, { name: "v", typeName: "text" }], [["1", "a"], ["2", "b"]], { key: KEY([[1]], [{ name: "k", typeName: "int" }]) })), "UPDATE s.t SET v = 'a' WHERE k = 1;\n-- Row 2 left out: no value for its key (k).");
  assert.equal(X.extract("update", input("postgres", [{ name: "k", typeName: "int" }], [[1]], { key: KEY([[1]], [{ name: "k", typeName: "int" }]) })), "-- Select at least one column besides the key (k) to build UPDATE statements.");
  // hostile key values / names: one statement each, the key literal decodes to the value
  for (const d of DIALECTS) {
    for (const v of ["x'; DELETE FROM t; --", "a\\'b", "]];", "$$"]) {
      const sql = X.extract("update", input(d, [C("we ird", "text")], [["v"]], { key: KEY([[v]], [C("k`]\"", "text")]) }));
      wellFormed(sql, d);
      const lits = significant(lexRef(sql, d)).filter((t) => t.t === "str" || t.t === "hex");
      assert.ok(lits.length >= 2);
    }
  }
});

test("extractors: WHERE / IN / text formats and preview", () => {
  const one = [C("id", "int")];
  assert.equal(X.extract("where", input("postgres", one, [[1], [1]])), "WHERE id = 1");
  assert.equal(X.extract("where", input("postgres", one, [[1], [2], [null]])), "WHERE (id IN (1, 2) OR id IS NULL)");
  assert.equal(X.extract("where", input("postgres", one, [[null]])), "WHERE id IS NULL");
  assert.equal(X.extract("where", input("postgres", [], [])), "");
  assert.equal(X.extract("where", input("postgres", [C("a", "int"), C("b", "text")], [[1, "x"], [2, null], [1, "x"]])), "WHERE (a = 1 AND b = 'x')\n   OR (a = 2 AND b IS NULL)");
  assert.equal(X.extract("where", input("postgres", [C("a", "int"), C("b", "text")], [[1, "x"]])), "WHERE a = 1 AND b = 'x'");
  assert.equal(X.extract("in", input("mysql", one, [[1], [2], [1]])), "(1, 2)");
  assert.equal(X.extract("in", input("mysql", [C("a", "int"), C("b", "text")], [[1, "a\\"]])), "((1, 'a\\\\'))");
  assert.equal(X.extract("in", input("mysql", [], [])), "()");
  for (const d of DIALECTS) wellFormed("SELECT * FROM t " + X.extract("where", input(d, [C("k", "text")], [["'; DROP TABLE t; --"], ["\\"]])), d);
  const cols = [C("a", "text"), C("b", "bool")];
  const rows = [['x,"y', true], [null, false]];
  assert.equal(X.extract("csv", input("postgres", cols, rows)), 'a,b\n"x,""y",true\n,false');
  assert.equal(X.extract("md", input("postgres", cols, rows)), '| a | b |\n| --- | --- |\n| x,"y | true |\n|  | false |');
  assert.equal(X.extract("md", input("postgres", [], [])), "");
  assert.equal(X.extract("json", input("postgres", cols, [])), "[]");
  assert.equal(X.extract("json", input("postgres", [C("a", "int"), C("a", "int")], [[1, 2]])), '[\n  {"a": 1, "a_2": 2}\n]');
  assert.equal(X.extract("html", input("postgres", cols, [["<&>'\"", null]])), "<table>\n  <tr><th>a</th><th>b</th></tr>\n  <tr><td>&lt;&amp;&gt;&#39;&quot;</td><td></td></tr>\n</table>");
  assert.equal(X.extract("tsv", input("postgres", [], [])), "");
  assert.equal(X.extract("tsv", input("postgres", cols, rows, { header: true })).split("\n")[0], "a\tb");
  assert.equal(X.extract("bogus", input("postgres", cols, rows)), "");
  assert.equal(X.copyFormatName("bogus"), "bogus");
  assert.equal(X.copyFormatName("where"), "WHERE clause");
  // preview: rows, lines and characters are capped; key rows follow the row cap
  const many = Array.from({ length: 250 }, (_, i) => [i]);
  let p = X.previewText("update", input("postgres", [C("id", "int"), C("v", "int")], many.map((r) => [r[0], 1]), { key: KEY(many) }));
  assert.equal(p.partial, true);
  assert.equal(p.text.split("\n").length, 200);
  p = X.previewText("in", input("postgres", one, many));
  assert.equal(p.partial, true);
  p = X.previewText("csv", input("postgres", [C("a", "text")], [["x".repeat(150_000)]]));
  assert.deepEqual([p.partial, p.text.length], [true, 100_000]);
  p = X.previewText("csv", input("postgres", [C("a", "text")], Array.from({ length: 150 }, () => ["a\nb"])));
  assert.equal(p.partial, true);
  p = X.previewText("csv", input("postgres", one, [[1]]));
  assert.equal(p.partial, false);
  assert.equal(X.selectionSize(1, 2), "1 row × 2 columns");
  assert.equal(X.copiedMessage(1234, "in"), "Copied 1,234 rows as IN list");
  assert.match(X.partialNote(1234), /first 200 rows · Copy copies all 1,234/);
  assert.equal(X.partialNote(5), "Preview is shortened · Copy copies everything");
});

// ================================================================ SQL export (byte-identical with export.rs)

test("export: SQL INSERT values per dialect, other formats", () => {
  const cols = ["id", { name: 'na"me' }, "v"];
  const rows = [[1, "O'Neil", null], [2, "C:\\x\\", true], [3, { a: 1 }, false]];
  assert.equal(F.formatRows(cols, rows, { format: "sql", includeHeader: true, tableName: "public.orders" }, "postgres"), `INSERT INTO public.orders ("id", "na""me", "v") VALUES (1, 'O''Neil', NULL);\nINSERT INTO public.orders ("id", "na""me", "v") VALUES (2, 'C:\\x\\', TRUE);\nINSERT INTO public.orders ("id", "na""me", "v") VALUES (3, '{"a":1}', FALSE);\n`);
  const my = F.formatRows(cols, rows, { format: "sql", includeHeader: false, lineEnding: "\r\n" }, "mysql");
  assert.equal(my.split("\r\n")[1], "INSERT INTO my_table VALUES (2, 'C:\\\\x\\\\', TRUE);");
  assert.equal(F.formatRows(["a"], [[true], [false]], { format: "sql", includeHeader: true }, "mssql"), "INSERT INTO my_table ([a]) VALUES (1);\nINSERT INTO my_table ([a]) VALUES (0);\n");
  // SQL Server: non-ASCII text as N'…' (else it re-imports as ?), plain ASCII unchanged — same as export.rs sql_string.
  assert.equal(F.formatRows(["a"], [["Sara Ahmadi"], ["سارا O'Neil"]], { format: "sql", includeHeader: false, tableName: "t" }, "mssql"), "INSERT INTO t VALUES ('Sara Ahmadi');\nINSERT INTO t VALUES (N'سارا O''Neil');\n");
  assert.equal(F.formatRows(["a"], [["é"]], { format: "sql", includeHeader: false, tableName: "t" }, "postgres"), "INSERT INTO t VALUES ('é');\n");
  for (const d of DIALECTS) {
    for (const v of ["x'; DROP TABLE t; --", "a\\'b", "\\", "]", "\n"]) {
      const line = F.formatRows(["c"], [[v]], { format: "sql", includeHeader: true, tableName: "t" }, d).trimEnd();
      wellFormed(line, d);
      const lit = significant(lexRef(line, d)).find((t) => t.t === "str");
      assert.equal(literalValue(lit.text, d), v, `${d}: ${line}`);
    }
  }
  // the text formats
  assert.equal(F.formatRows(["a", "b"], [['x"y', null], ["1,2", 3]], { format: "csv", includeHeader: true, nullText: "NULL" }, "postgres"), 'a,b\n"x""y",NULL\n"1,2",3\n');
  assert.equal(F.formatRows(["a"], [[false]], { format: "csv", includeHeader: false }, "postgres"), "false\n");
  assert.equal(F.formatRows(["a"], [["x;y"]], { format: "csv", includeHeader: false, delimiter: ";", quote: "'" }, "postgres"), "'x;y'\n");
  assert.equal(F.formatRows(["a"], [["x,y"]], { format: "csv", includeHeader: false, quote: "" }, "postgres"), "x,y\n");
  assert.equal(F.formatRows(["a", "b"], [["t\tx\\", null], [{ k: 1 }, true]], { format: "tsv", includeHeader: true, nullText: "\\N" }, "postgres"), "a\tb\nt\\tx\\\\\t\\N\n{\"k\":1}\ttrue\n");
  assert.equal(F.formatRows(["a", "a"], [[1, NaN], [true, "s"]], { format: "json", includeHeader: true }, "postgres"), '[\n  {"a": 1, "a_2": null},\n  {"a": true, "a_2": "s"}\n]\n');
  assert.equal(F.formatRows(["a"], [[null], [false]], { format: "json", includeHeader: false }, "postgres"), "[\n  [null],\n  [false]\n]\n");
  assert.equal(F.formatRows(["a"], [], { format: "json", includeHeader: true }, "postgres"), "[]\n");
  assert.equal(F.formatRows(["a|b", "c"], [["x\ny", null]], { format: "markdown", includeHeader: true, nullText: "∅" }, "postgres"), "| a\\|b | c |\n| --- | --- |\n| x<br>y | ∅ |\n");
  assert.equal(F.formatRows(["a"], [[1]], { format: "markdown", includeHeader: false }, "postgres"), "| col1 |\n| --- |\n| 1 |\n");
  assert.equal(F.formatRows([], [], { format: "markdown", includeHeader: true }, "postgres"), "");
  assert.deepEqual(F.uniqueNames(["a", "a", "a_2", "a"]), ["a", "a_2", "a_2_2", "a_3"]);
  assert.deepEqual(F.uniqueNames(["a_2", "a", "a"]), ["a_2", "a", "a_3"]);
  assert.equal(F.FORMAT_EXT.markdown, "md");
});

// ================================================================ paging / count wrappers

test("paging: only single read-only SELECT / WITH is wrapped; DML / DDL / side effects never", () => {
  for (const d of DIALECTS) {
    const wrapped = U.pagedSql(d, "SELECT * FROM t WHERE a = ';'", 100, 200);
    assert.ok(wrapped, d);
    wellFormed(wrapped, d);
    assert.equal(W.classifyStatement(wrapped, d).write, false);
    const cnt = U.countSql(d, "SELECT a FROM t -- trailing comment");
    assert.equal(cnt, "SELECT COUNT(*) FROM (\nSELECT a FROM t -- trailing comment\n) AS _dt_count");
    for (const s of ["INSERT INTO t VALUES (1)", "UPDATE t SET a = 1", "DELETE FROM t", "DROP TABLE t", "CREATE TABLE t (a int)", "TRUNCATE t", "SELECT 1; DELETE FROM t", "SELECT * INTO n FROM t", "SELECT * FROM t FOR UPDATE", "WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d", "SELECT nextval('s')", "EXPLAIN SELECT 1", "VALUES (1)", "CALL p()", "SHOW TABLES", "", "SELECT 1 /* x */; -- y\n; UPDATE t SET a = 1"]) {
      assert.equal(U.pagedSql(d, s, 10, 0), null, `${d}: ${s}`);
      assert.equal(U.countSql(d, s), null, `${d}: ${s}`);
      assert.equal(U.isPageable(d, s), false);
    }
  }
  assert.equal(U.pagedSql("postgres", "SELECT 1", 10.7, 20.2), "SELECT * FROM (\nSELECT 1\n) AS _dt_page LIMIT 11 OFFSET 20");
  assert.equal(U.pagedSql("postgres", "SELECT 1", 0, 0), null);
  assert.equal(U.pagedSql("postgres", "SELECT 1", 10, -1), null);
  assert.equal(U.pagedSql("postgres", "SELECT 1", NaN, 0), null);
  assert.equal(U.pagedSql("mssql", "SELECT * FROM t", 10, 5), "SELECT * FROM (\nSELECT * FROM t\n) AS _dt_page ORDER BY (SELECT NULL) OFFSET 5 ROWS FETCH NEXT 11 ROWS ONLY");
  assert.equal(U.pagedSql("mssql", "WITH x AS (SELECT 1 a) SELECT * FROM x", 10, 0), null);
  assert.equal(U.pagedSql("mssql", "SELECT * FROM t ORDER BY a", 10, 0), "SELECT * FROM t ORDER BY a");
  assert.equal(U.pagedSql("mssql", "SELECT * FROM t ORDER BY a", 10, 10), null);
  assert.equal(U.pagingFirstPageOnly("mssql", "SELECT * FROM t ORDER BY a"), true);
  assert.equal(U.pagingFirstPageOnly("mssql", "SELECT TOP 5 * FROM t ORDER BY a"), false);
  assert.equal(U.pagingFirstPageOnly("mssql", "SELECT * FROM (SELECT TOP 5 a FROM t ORDER BY a) x"), false);
  assert.equal(U.pagingFirstPageOnly("mssql", "SELECT a, (SELECT 1) FROM t"), false);
  assert.equal(U.pagingFirstPageOnly("postgres", "SELECT * FROM t ORDER BY a"), false);
  assert.equal(U.pagingFirstPageOnly("mssql", "DELETE FROM t"), false);
  assert.equal(U.countSql("mssql", "SELECT * FROM t ORDER BY a"), null);
  assert.equal(U.pagedSql("redis", "GET a", 10, 0), null);
  assert.equal(U.pagedSql("kafka", "topics", 10, 0), null);
  assert.equal(U.pagedSql("mysql", "SELECT 1 -- note", 5, 0), "SELECT * FROM (\nSELECT 1 -- note\n) AS _dt_page LIMIT 6 OFFSET 0");
  assert.equal(U.pagedSql("mysql", "SELECT 1 # note", 5, 0), "SELECT * FROM (\nSELECT 1 # note\n) AS _dt_page LIMIT 6 OFFSET 0");
  assert.equal(U.pagedSql("postgres", "(SELECT 1)", 5, 0) !== null, true);
  assert.equal(U.pagedSql("postgres", "  ;  ", 5, 0), null);
  assert.equal(U.pagedSql("postgres", "1", 5, 0), null);
  assert.equal(U.pagedSql("mysql", "SELECT a INTO @x FROM t", 5, 0), null);
});

// ================================================================ filter bar

test("filter bar: parse, rebuild, and refuse a filter that runs another statement or writes", () => {
  const p = U.parseFilterable("-- head\nSELECT a, b FROM s.t AS x WHERE a = 1 ORDER BY b DESC LIMIT 10;", "postgres");
  assert.deepEqual(p, { prefix: "-- head\n", head: "SELECT a, b FROM s.t AS x", where: "a = 1", order: "b DESC", tail: "LIMIT 10", schema: "s", table: "t" });
  assert.equal(U.buildFilteredSql(p, "b > 2;", "a;"), "-- head\nSELECT a, b FROM s.t AS x\nWHERE b > 2\nORDER BY a\nLIMIT 10");
  assert.equal(U.buildFilteredSql(p, "", ""), "-- head\nSELECT a, b FROM s.t AS x\nLIMIT 10");
  for (const d of DIALECTS) {
    const q = U.parseFilterable("SELECT * FROM t", d);
    assert.equal(U.filterProblem(U.buildFilteredSql(q, "a = 1", "b"), d), null);
    assert.equal(U.filterProblem(U.buildFilteredSql(q, "a = 'x;y' -- ; c", ""), d), null);
    assert.match(U.filterProblem(U.buildFilteredSql(q, "1=1; DELETE FROM t", ""), d), /another statement/);
    assert.match(U.filterProblem(U.buildFilteredSql(q, "", "a; DROP TABLE t"), d), /another statement/);
    assert.match(U.filterProblem(U.buildFilteredSql(q, "a IN (SELECT setval('s', 1))", ""), d), /can only read rows/);
  }
  assert.match(U.filterProblem(U.buildFilteredSql(U.parseFilterable("SELECT * FROM t", "mssql"), "1=1 DELETE FROM t", ""), "mssql"), /can only read rows/);
  assert.match(U.filterProblem(U.buildFilteredSql(U.parseFilterable("SELECT * FROM t", "mysql"), "a = 1--1; DELETE FROM t", ""), "mysql"), /another statement/);
  // what is (not) filterable
  const ok = (s, d = "postgres") => U.parseFilterable(s, d) !== null;
  assert.equal(ok("SELECT * FROM t"), true);
  assert.equal(ok("select a from t x where b = 'order by' order by a for update"), true);
  assert.equal(ok("SELECT * FROM [dbo].[t] WITH (NOLOCK)", "mssql"), false);
  assert.equal(ok("SELECT * FROM `t` WHERE a = 'x\\'y' # c", "mysql"), true);
  assert.equal(ok("SELECT * FROM t WHERE a = $$x$$ OFFSET 5"), true);
  assert.equal(ok("SELECT * FROM t WHERE a = $1"), true);
  assert.equal(ok("SELECT * FROM t /* c */ WHERE a = 'it''s' AND \"b\"\"c\" = 1"), true);
  assert.equal(typeof ok("SELECT * FROM t x WHERE a = 1 FOR"), "boolean");
  assert.deepEqual(U.parseFilterable("SELECT * FROM t WHERE ORDER BY a", "postgres").where, "");
  assert.deepEqual(U.parseFilterable("SELECT * FROM t ORDER BY a", "postgres").order, "a");
  assert.equal(ok("SELECT (rank() over (order by b)) FROM t"), false);
  assert.equal(ok("SELECT f(over) FROM t"), true);
  assert.equal(ok("SELECT FROM t x"), false);
  assert.equal(ok("SELECT * FROM t t2"), true);
  assert.equal(ok("SELECT * FROM t \"x\""), true);
  assert.equal(ok("SELECT * FROM a.b.c FETCH FIRST 5 ROWS ONLY"), true);
  for (const s of ["", "-- only", "SELECT", "UPDATE t SET a = 1", "SELECT count(*) FROM t", "SELECT a INTO b FROM t", "SELECT rank() OVER (ORDER BY a) FROM t", "SELECT * FROM t JOIN u ON 1=1", "SELECT * FROM t, u", "SELECT * FROM (SELECT 1) x", "SELECT * FROM t.", "SELECT * FROM t GROUP BY a", "SELECT * FROM t UNION SELECT * FROM u", "SELECT * FROM t AS", "SELECT * FROM t x y", "SELECT 1; SELECT 2", "SELECT * FROM t WHERE 'open", "SELECT * FROM \"open", "SELECT * FROM t /* open", "SELECT * FROM t WHERE $$open", "SELECT * FROM where", "SELECT a, b over FROM t", "SELECT * FROM t INTO x"]) assert.equal(ok(s), false, s);
  assert.equal(U.parseFilterable("GET a", "redis"), null);
  // ORDER BY items, header clicks
  assert.deepEqual(U.parseOrderItems('a, "B" DESC, t.c ASC NULLS LAST, lower(d) NULLS FIRST, e NULLS LAST DESC, ,', "postgres"), [
    { expr: "a", col: "a", dir: null, nulls: "" },
    { expr: '"B"', col: "B", dir: "DESC", nulls: "" },
    { expr: "t.c", col: "c", dir: "ASC", nulls: "NULLS LAST" },
    { expr: "lower(d)", col: null, dir: null, nulls: "NULLS FIRST" },
    { expr: "e", col: "e", dir: "DESC", nulls: "NULLS LAST" },
  ]);
  assert.deepEqual(U.parseOrderItems("", "postgres"), []);
  assert.deepEqual(U.parseOrderItems("'open", "postgres"), []);
  assert.deepEqual(U.parseOrderItems("desc", "postgres"), [{ expr: "desc", col: "desc", dir: null, nulls: "" }]);
  assert.deepEqual(U.orderMarks("a DESC, f(x), [b]", "mssql"), [{ name: "a", dir: "desc" }, { name: "b", dir: "asc" }]);
  assert.equal(U.nextOrder("", "Name", false, "postgres"), '"Name" ASC');
  assert.equal(U.nextOrder('"Name" ASC', "Name", false, "postgres"), '"Name" DESC');
  assert.equal(U.nextOrder('"Name" DESC', "name", false, "postgres"), "");
  assert.equal(U.nextOrder("a, b", "a", false, "mysql"), "`a` ASC");
  assert.equal(U.nextOrder("a", "b", true, "mysql"), "a, `b` ASC");
  assert.equal(U.nextOrder("a, b", "a", true, "mysql"), "a DESC, b");
  assert.equal(U.nextOrder("a DESC, b", "a", true, "mysql"), "b");
  assert.equal(U.formatOrderItems([{ expr: "x", col: "x", dir: null, nulls: "NULLS FIRST" }]), "x NULLS FIRST");
});

// ================================================================ quoting, edit context, completion

test("quoting helpers", () => {
  for (const d of DIALECTS) {
    for (const n of HOSTILE_NAMES) {
      const q = U.quoteIdent(d, n);
      const toks = significant(lexRef(q, d));
      assert.equal(toks.length, 1, `${d}: ${n} → ${q}`);
      assert.deepEqual(identNames(q, d), [n]);
      assert.equal(U.qualifiedName(d, n, n), q + "." + q);
    }
  }
  assert.equal(U.qualifiedName("postgres", null, "t"), '"t"');
  assert.equal(U.quoteIfNeeded("postgres", "orders"), "orders");
  assert.equal(U.quoteIfNeeded("postgres", "Orders"), '"Orders"');
  assert.equal(U.quoteIfNeeded("mysql", "Orders"), "Orders");
  assert.equal(U.quoteIfNeeded("mysql", "order"), "`order`");
  assert.equal(U.quoteIfNeeded("mssql", "a b"), "[a b]");
  assert.equal(U.splitOptionsFor("postgres").dollarQuotes, true);
  assert.equal(U.splitOptionsFor("mysql").backslashEscapes, true);
  assert.equal(U.splitOptionsFor("sqlite").brackets, true);
  assert.equal(U.splitOptionsFor("mssql").brackets, true);
  assert.equal(U.connColor({ color: "#123456", driver: "postgres" }), "#123456");
  assert.equal(U.connColor({ driver: "mysql" }), "#c4701f");
  assert.equal(U.connColor({ driver: "other" }), "#0A84FF");
  const fc = U.filterCompletions("where", "postgres", [{ name: "Name", type: "text" }, { name: "id" }]);
  assert.deepEqual(fc.slice(0, 2), [{ label: '"Name"', apply: '"Name"', kind: "column", detail: "text" }, { label: "id", apply: "id", kind: "column", detail: undefined }]);
  assert.ok(fc.some((x) => x.label === "ILIKE"));
  assert.ok(!U.filterCompletions("where", "mysql", []).some((x) => x.label === "ILIKE"));
  assert.ok(U.filterCompletions("order", "sqlite", [{ name: "id" }], true).some((x) => x.label === "NULLS LAST"));
  assert.ok(!U.filterCompletions("order", "mssql", []).some((x) => x.label === "NULLS LAST"));
  assert.equal(U.filterCompletions("order", "mysql", [{ name: "id" }], true)[0].label, "`id`");
  const schemas = [{ name: "public", tables: [{ name: "t", columns: [{ name: "a" }] }] }, { name: "x", tables: [{ name: "u", columns: [{ name: "b" }] }] }];
  assert.deepEqual(U.buildCompletionSchema(schemas, "public"), { "public.t": ["a"], t: ["a"], "x.u": ["b"] });
  assert.deepEqual(U.buildCompletionSchema([schemas[1]], null), { "x.u": ["b"], u: ["b"] });
});

const tbl = (name, cols, pk, kind = "table") => ({ name, kind, columns: cols.map(([n, t]) => ({ name: n, dataType: t ?? "int", nullable: true, defaultValue: null })), primaryKey: pk, indexes: [], foreignKeys: [], comment: null });

test("filter by value: only columns the WHERE sees under that name", () => {
  const w = (sql, ...names) => U.whereColumns(U.parseFilterable(sql, "postgres"), names);
  assert.deepEqual(w("SELECT * FROM t WHERE a = 1", "a", "b"), ["a", "b"]);
  assert.deepEqual(w("SELECT id, Name, t.x AS y, b AS B, lower(c) FROM t", "id", "name", "y", "b", "lower"), ["id", "name", null, "b", null]);
  // `name AS id` next to *: "id" would filter the real id column
  assert.deepEqual(w("SELECT *, name AS id FROM t", "id", "name", "id"), [null, "name", null]);
  assert.deepEqual(w('SELECT a FROM t AS "x y"', "a"), [null]);
});

test("edit context: edits only ever target the table and row the SELECT read", () => {
  const schemas = [
    { name: "public", tables: [tbl("orders", [["id"], ["name", "text"], ["img", "bytea"]], ["id"]), tbl("Orders", [["id"], ["x"]], ["id"]), tbl("v", [["id"]], ["id"], "view"), tbl("nokey", [["a"]], [])], routines: [] },
    { name: "other", tables: [tbl("orders", [["id"], ["name", "text"]], ["id"])], routines: [] },
  ];
  const cm = (...names) => names.map((n) => ({ name: n, typeName: "x" }));
  const det = (sql, cols, d = "postgres", ro = false, def = "public") => U.detectEditContext(sql, cols, schemas, def, ro, d);
  let r = det("SELECT id, name, img FROM orders", cm("id", "name", "img"));
  assert.deepEqual(r.ctx, { schema: "public", table: "orders", pk: ["id"], colMap: ["id", "name", null], pkIdx: [0], types: { id: "int", name: "text", img: "bytea" }, defaults: { id: null, name: null, img: null } });
  // PostgreSQL: unquoted Orders is orders; quoted "Orders" is Orders
  assert.equal(det("SELECT id, x FROM Orders", cm("id", "x")).ctx.table, "orders");
  assert.equal(det('SELECT id, x FROM "Orders"', cm("id", "x")).ctx.table, "Orders");
  assert.equal(det("SELECT id, x FROM Orders", cm("id", "x"), "mysql").ctx.table, "Orders");
  assert.equal(det("SELECT id, x FROM Orders", cm("id", "x"), null).ctx.table, "Orders");
  assert.equal(det("SELECT * FROM other.orders WHERE 1=1", cm("id", "name")).ctx.schema, "other");
  assert.equal(det("SELECT * FROM orders", cm("id", "name"), "postgres", false, "other").ctx.schema, "other");
  assert.equal(det("SELECT * FROM ORDERS_x", cm("id")).reason, "Read-only result: table not found in schema");
  assert.equal(det("SELECT * FROM nope.orders", cm("id")).reason, "Read-only result: table not found in schema");
  assert.equal(det("SELECT * FROM v", cm("id")).reason, "Read-only result: views cannot be edited");
  assert.equal(det("SELECT * FROM nokey", cm("a")).reason, "Read-only result: table has no primary key");
  assert.equal(det("SELECT name FROM orders", cm("name")).reason, 'Read-only result: primary key column "id" is not in the result');
  assert.equal(det("SELECT * FROM orders", cm("id"), "postgres", true).reason, "Read-only connection");
  for (const s of ["SELECT * FROM a JOIN b ON 1=1", "SELECT DISTINCT id FROM orders", "SELECT id FROM orders GROUP BY id", "UPDATE orders SET a = 1", "SELECT id FROM orders UNION SELECT id FROM orders"]) {
    assert.equal(det(s, cm("id")).reason, "Read-only result: editing needs a simple single-table SELECT", s);
  }
  // aliases never make an expression look like a key column
  r = det("SELECT name AS id, id AS name FROM orders", cm("id", "name"));
  assert.deepEqual(r.ctx.colMap, ["name", "id"]);
  r = det("SELECT *, name AS id FROM orders", cm("id", "name", "img", "id"));
  assert.equal(r.reason, 'Read-only result: primary key column "id" is not in the result');
  r = det("SELECT *, upper(name) up, 'a,b' AS \"q\", [x]]y] FROM orders", cm("id", "name", "img", "up", "q", "x]y"), "mssql");
  assert.deepEqual(r.ctx.colMap, ["id", "name", null, null, null, null]);
  r = det("SELECT `id`, (name) FROM `orders` -- c\n", cm("id", "name"), "mysql");
  assert.deepEqual(r.ctx.colMap, ["id", null]);
  r = det('SELECT o.id, o."name" FROM public.orders o /* c */', cm("id", "name"));
  assert.deepEqual(r.ctx.colMap, ["id", "name"]);
});

// ================================================================ sessions

test("sessions: list queries are reads; cancel / kill commands take only numeric ids", () => {
  for (const d of ["postgres", "mysql", "mssql"]) {
    const q = S.sessionQueries(d);
    for (const s of [q.list, ...q.waits, ...(q.trx ? [q.trx] : [])]) {
      wellFormed(s, d);
      assert.equal(W.classifyStatement(s, d).write, false, `${d}: ${s}`);
    }
  }
  assert.equal(S.sessionQueries("sqlite"), null);
  assert.equal(S.sessionCommand("postgres", "cancel", "42"), "SELECT pg_cancel_backend(42);");
  assert.equal(S.sessionCommand("postgres", "kill", "42"), "SELECT pg_terminate_backend(42);");
  assert.equal(S.sessionCommand("mysql", "cancel", "42"), "KILL QUERY 42;");
  assert.equal(S.sessionCommand("mysql", "kill", "42"), "KILL 42;");
  assert.equal(S.sessionCommand("mssql", "kill", "42"), "KILL 42;");
  assert.equal(S.sessionCommand("mssql", "cancel", "42"), null);
  assert.equal(S.sessionCommand("sqlite", "kill", "42"), null);
  for (const pid of ["", "42; DROP TABLE t", "-1", "1 OR 1=1", "4 2", "0x10", "١"]) {
    for (const d of ["postgres", "mysql", "mssql"]) for (const a of ["cancel", "kill"]) assert.equal(S.sessionCommand(d, a, pid), null, `${d} ${a} ${pid}`);
  }
  // every command is classified as a write (a production console asks)
  for (const d of ["postgres", "mysql", "mssql"]) for (const a of ["cancel", "kill"]) { const c = S.sessionCommand(d, a, "7"); if (c) assert.equal(W.classifyStatement(c, d).write, true, c); }
});

test("sessions: rows, waits, chains, filters", () => {
  const pg = S.normalizeSessions("postgres", ["PID", "user_name", "application_name", "state", "backend_type", "blocked_by", "duration_s", "is_self", "wait_event_type", "wait_event", "query"], [
    [1, "u", "", "", "autovacuum launcher", "", null, "t", "", "", " q "],
    [2, "u", "app", "active", "client backend", "3, 0, 2", "1.5", 1, "Lock", "tuple", null],
    [3, "u", "", "idle", "", "", "x", false, "", "", ""],
  ]);
  assert.deepEqual(pg.map((r) => [r.pid, r.state, r.app, r.background, r.blockedBy, r.durationS, r.self, r.waitEvent, r.query]), [
    ["1", "background", "autovacuum launcher", true, [], null, true, "", "q"],
    ["2", "active", "app", false, ["3"], 1.5, true, "Lock: tuple", ""],
    ["3", "idle", "", false, [], null, false, "", ""],
  ]);
  const my = S.normalizeSessions("mysql", ["pid", "user_name", "command", "state_detail", "application_name"], [
    [1, "a", "Sleep", "", ""],
    [2, "a", "Query", "executing", ""],
    [3, "event_scheduler", "Daemon", "", ""],
    [4, "rep", "Binlog Dump", "", ""],
    [5, "x", "Connect", "", "given"],
    [6, "x", "Killed", "", ""],
    [7, "x", "", "", ""],
  ]);
  assert.deepEqual(my.map((r) => [r.state, r.app, r.background, r.waitEvent]), [["idle", "", false, ""], ["active", "", false, "executing"], ["background", "event scheduler", true, ""], ["background", "binlog dump", true, ""], ["background", "given", true, ""], ["killed", "", false, ""], ["unknown", "", false, ""]]);
  S.applyWaits(my, [["2", "1"], ["2", "1"], ["9", "1"], ["3", "3"], ["4", ""]]);
  assert.deepEqual(my[1].blockedBy, ["1"]);
  S.applyTransactions(my, [["1", 30], ["2", 5], ["9", 1], ["6", null]]);
  assert.deepEqual([my[0].state, my[0].durationS], ["idle in transaction", 30]);
  const t2 = S.normalizeSessions("mysql", ["pid", "command"], [[1, "Sleep"]]);
  S.applyTransactions(t2, [["1", null]]);
  assert.deepEqual([t2[0].state, t2[0].durationS], ["idle in transaction", null]);
  const rows = (spec) => spec.map(([pid, by, state = "active"]) => ({ pid, blockedBy: by, state, user: "", app: "", client: "", db: "", query: "q" + pid, durationS: null, waitEvent: "", self: false, background: false }));
  const chain = rows([["1", []], ["2", ["1"]], ["3", ["2"]], ["4", ["1"]], ["5", ["9"]]]);
  assert.deepEqual(S.blockedChain(chain, "1"), ["2", "4", "3"]);
  assert.deepEqual(S.lockChains(chain), [{ root: "1", waiting: ["2", "4", "3"] }]);
  assert.deepEqual(S.lockChains(rows([["1", ["2"]], ["2", ["1"]]])), [{ root: "1", waiting: ["2"] }]);
  assert.deepEqual(S.lockChains(rows([["1", ["9"]]])), []);
  assert.deepEqual(S.lockChains(rows([["1", []], ["2", ["1"]], ["3", []], ["4", ["3"]], ["5", ["3"]]])).map((c) => c.root), ["3", "1"]);
  assert.equal(S.fmtDuration(null), "");
  assert.equal(S.fmtDuration(Infinity), "");
  assert.equal(S.fmtDuration(-5), "0 s");
  assert.equal(S.fmtDuration(48), "48 s");
  assert.equal(S.fmtDuration(724), "12 min 04 s");
  assert.equal(S.fmtDuration(7322), "2 h 02 min");
  const f = rows([["1", [], "active"], ["2", [], "idle"], ["3", ["1"], "idle"], ["4", [], "idle in transaction"]]);
  assert.deepEqual(S.filterSessions(f, { activeOnly: true, hideIdle: false, query: "" }).map((r) => r.pid), ["1", "3"]);
  assert.deepEqual(S.filterSessions(f, { activeOnly: false, hideIdle: true, query: "" }).map((r) => r.pid), ["1", "3", "4"]);
  assert.deepEqual(S.filterSessions(f, { activeOnly: false, hideIdle: false, query: " Q4 " }).map((r) => r.pid), ["4"]);
});

// ================================================================ snippets

test("snippets: settings, expansion, templates", () => {
  assert.deepEqual(N.mergeSnippetSettings(null), N.defaultSnippetSettings());
  assert.deepEqual(N.mergeSnippetSettings([]), N.defaultSnippetSettings());
  const m = N.mergeSnippetSettings({ user: [null, 5, { abbr: 1, body: "x" }, { abbr: "sel", body: "SELECT $CURSOR", name: "n", dialects: ["postgres", "nope"] }, { abbr: "x", body: "y" }], hidden: ["ins", 3], expandKey: "space", inCompletion: false });
  assert.deepEqual(m.user, [{ abbr: "sel", name: "n", body: "SELECT $CURSOR", dialects: ["postgres"] }, { abbr: "x", name: "", body: "y", dialects: ["postgres", "mysql", "mssql", "sqlite"] }]);
  assert.deepEqual([m.hidden, m.expandKey, m.inCompletion], [["ins"], "space", false]);
  assert.equal(N.mergeSnippetSettings({ expandKey: "bogus" }).expandKey, "tab");
  assert.equal(N.mergeSnippetSettings({ expandKey: "enter", hidden: "x" }).expandKey, "enter");
  const eff = N.effectiveSnippets(m);
  assert.ok(eff.some((s) => s.abbr === "sel" && s.builtin && s.edited));
  assert.ok(eff.some((s) => s.abbr === "x" && !s.builtin));
  assert.ok(!eff.some((s) => s.abbr === "ins"));
  assert.deepEqual(N.snippetsFor(eff, "redis"), []);
  assert.ok(N.snippetsFor(eff, "mysql").every((s) => s.dialects.includes("mysql")));
  assert.equal(N.validAbbr("1x"), false);
  assert.deepEqual(N.abbrBefore("  sel", 5), { word: "sel", from: 2 });
  assert.equal(N.abbrBefore("x.sel", 5), null);
  assert.equal(N.abbrBefore("'a sel", 6), null);
  assert.equal(N.abbrBefore("-- sel", 6), null);
  assert.equal(N.abbrBefore("a +", 3), null);
  assert.equal(N.findSnippet(eff, "SEL").abbr, "sel");
  assert.equal(N.findSnippet(eff, "zzz"), null);
  const t = N.snippetTemplate("SELECT $COLUMN FROM $TABLE WHERE d = '$DATE' AND e = $DATE AND x IN ($SELECTION) {} $CURSOR", "1, 2", new Date(2026, 0, 5));
  assert.deepEqual(t, { template: "SELECT ${2:column} FROM ${1:table} WHERE d = '2026-01-05' AND e = '2026-01-05' AND x IN (1, 2) \\{\\} ${3}", firstIsTable: false, firstIsColumn: true, cursorAfterTableKeyword: false });
  assert.equal(N.snippetTemplate("SELECT * FROM $CURSOR", "", new Date()).cursorAfterTableKeyword, true);
  assert.equal(N.snippetTemplate("SELECT $CURSOR FROM t", "", new Date()).cursorAfterTableKeyword, false);
  assert.equal(N.snippetTemplate("$TABLE", "", new Date()).firstIsTable, true);
  assert.equal(N.snippetPreview(" a \n b "), "a b");
  assert.equal(N.dialectLabel(["postgres", "mysql", "mssql", "sqlite"]), "all SQL");
  assert.equal(N.dialectLabel([]), "none");
  assert.equal(N.dialectLabel(["postgres", "mysql"]), "PG, MySQL");
  // every built-in snippet expands to well-formed SQL in its dialects
  for (const s of N.BUILTIN_SNIPPETS) {
    const body = N.snippetTemplate(s.body, "x", new Date(2026, 0, 1)).template.replace(/\$\{\d(?::(\w+))?\}/g, (_, n) => n ?? "x").replace(/\\([{}])/g, "$1");
    for (const d of s.dialects) {
      const toks = lexRef(body, d);
      assert.ok(!toks.some((x) => x.open), `${s.abbr} (${d}): ${body}`);
    }
  }
});

// ================================================================ statement templates

test("templates: open table, routines, sequences, search_path, samples, import plan", () => {
  for (const d of DIALECTS) {
    for (const n of HOSTILE_NAMES) {
      const open = T.openTableSql(d, "s" + n, n);
      wellFormed(open, d);
      assert.equal(W.classifyStatement(open, d).write, false);
      assert.ok(open.endsWith(" "));
      const sample = T.sampleSql(d, "s" + n, n);
      wellFormed(sample, d);
      assert.equal(W.classifyStatement(sample, d).write, false);
      for (const kind of ["procedure", "function"]) {
        wellFormed(T.routineSkeleton(d, "s", { name: n, kind, arguments: "a int DEFAULT '*/ DROP TABLE t; /*'" }), d, { comments: true });
        wellFormed(T.routineFallback(d, "s", n, kind), d);
      }
      wellFormed(T.sequenceSql(d, "s" + n, n), d);
    }
  }
  assert.equal(T.openTableSql("postgres", null, "t"), 'SELECT * FROM "t" ');
  assert.equal(T.routineSkeleton("mssql", "dbo", { name: "p", kind: "procedure", arguments: null }), "EXEC [dbo].[p] ");
  assert.equal(T.routineSkeleton("mssql", "dbo", { name: "f", kind: "function", arguments: "@a int" }), "SELECT [dbo].[f](/* @a int */)");
  assert.equal(T.routineSkeleton("postgres", "public", { name: "p", kind: "procedure", arguments: "a */ b" }), 'CALL "public"."p"(/* a * / b */);');
  assert.equal(T.routineSkeleton("mysql", "db", { name: "f", kind: "function", arguments: "" }), "SELECT `db`.`f`();");
  assert.equal(T.routineFallback("postgres", "s", "f", "function"), 'SELECT "s"."f"()');
  assert.equal(T.sequenceSql("postgres", "s", "q'x"), `SELECT nextval('"s"."q''x"');`);
  assert.equal(literalValue(T.sequenceSql("postgres", "s", "q'x").slice(15, -2), "postgres"), '"s"."q\'x"');
  assert.equal(T.sequenceSql("mssql", "dbo", "s"), "SELECT NEXT VALUE FOR [dbo].[s];");
  assert.equal(T.sequenceSql("mysql", "db", "s"), "SELECT * FROM `db`.`s`;");
  assert.equal(T.searchPathSql('a"b'), 'SET search_path TO "a""b", public');
  wellFormed(T.searchPathSql('x"; DROP TABLE t; --'), "postgres");
  assert.equal(T.sampleSql("mssql", "dbo", "t"), "SELECT TOP 20 * FROM [dbo].[t]");
  assert.equal(T.sampleSql("mysql", "db", "t"), "SELECT * FROM `t` LIMIT 20");
  const req = (o) => ({ target: { schema: "s", table: "t", createSql: ["CREATE TABLE s.t (a int);"] }, mapping: [{ source: 0, column: "a", typeName: "int" }, { source: 1, column: "b c", typeName: "text" }], keyColumns: ["a"], options: { truncate: false, onConflict: "fail", batchSize: 500, transaction: "batch", stopAfter: 0, ...o } });
  assert.equal(T.importPlanSql("postgres", req({}), 1200, 500), 'CREATE TABLE s.t (a int);\nINSERT INTO s.t (a, "b c")\nVALUES ($1, $2, …), …   -- ~1,200 rows in 3 batches;');
  assert.equal(T.importPlanSql("sqlite", req({ truncate: true, onConflict: "skip", transaction: "single" }), 1, 0), 'BEGIN;\nCREATE TABLE s.t (a int);\nDELETE FROM s.t;\nINSERT INTO s.t (a, "b c")\nVALUES (?, ?, …), …   -- ~1 rows in 1 batch\nON CONFLICT DO NOTHING;\nCOMMIT;   -- or ROLLBACK if any row fails');
  assert.match(T.importPlanSql("mysql", req({ truncate: true, onConflict: "skip" }), 0, 10), /TRUNCATE TABLE s\.t;\nINSERT IGNORE INTO/);
  assert.match(T.importPlanSql("mysql", req({ onConflict: "update" }), 0, 10), /ON DUPLICATE KEY UPDATE …;$/);
  assert.match(T.importPlanSql("mssql", req({ onConflict: "update" }), 0, 10), /^CREATE TABLE s\.t \(a int\);\nMERGE INTO s\.t \(a, \[b c\]\)\nVALUES \(@P1, @P2, …\)/);
  assert.match(T.importPlanSql("mssql", req({ onConflict: "skip" }), 0, 10), /-- rows whose key \(a\) exists are skipped/);
  assert.match(T.importPlanSql("postgres", req({ onConflict: "update" }), 0, 10), /ON CONFLICT \(a\) DO UPDATE SET …;$/);
});

test("templates: example cross-source query", () => {
  const src = (ref, driver, tables, schema = "public", def = "public", db = "db") => ({ ref, name: ref.toUpperCase(), driver, database: db, defaultSchema: def, schemas: [{ name: "pg_catalog", tables: [tbl("pg_class", [["oid"]], [])] }, { name: schema, tables }] });
  const users = tbl("users", [["id"], ["email"], ["name"], ["created"]], ["id"]);
  const orders = tbl("orders", [["id"], ["user_id"], ["total"]], ["id"]);
  assert.equal(T.exampleQuery([src("a", "postgres", [users]), src("b", "mysql", [orders], "shop", "shop")]), "-- Example: users (A) joined with orders (B)\nSELECT u.id, u.email, u.name, o.id, o.total\nFROM a.db.users u\nJOIN b.db.orders o ON o.user_id = u.id\nLIMIT 100;");
  assert.match(T.exampleQuery([src("b", "mysql", [orders]), src("a", "postgres", [users])]), /JOIN a\.db\.users u ON u\.id = o\.user_id/);
  const cat = tbl("categories", [["id"], ["code"]], ["id"]);
  const prod = tbl("products", [["category_id"], ["code"]], []);
  assert.match(T.exampleQuery([src("a", "sqlite", [prod]), src("b", "mssql", [cat], "sales", "dbo")]), /FROM a\.main\.products p\nJOIN b\.db\.sales\.categories c ON c\.id = p\.category_id/);
  const x1 = tbl("boxes", [["ref_id"], ["k"]], []);
  const x2 = tbl("crates", [["ref_id"]], []);
  assert.match(T.exampleQuery([src("a", "postgres", [x1]), src("b", "postgres", [x2])]), /ON c\.ref_id = b\.ref_id/);
  const e1 = tbl("people", [["email"]], []);
  const e2 = tbl("contacts", [["email"]], [], "view");
  assert.match(T.exampleQuery([src("a", "postgres", [e1]), src("b", "postgres", [e2])]), /ON c\.email = p\.email/);
  const i1 = tbl("ax", [["id"]], []);
  const i2 = tbl("ay", [["id"]], []);
  assert.match(T.exampleQuery([src("a", "postgres", [i1]), src("b", "postgres", [i2])]), /-- Example: ax \(A\) next to ay \(B\) — adjust the join condition\nSELECT a\.id\nFROM a\.db\.ax a\nJOIN b\.db\.ay a2 ON a2\.id = a\.id\n/);
  const n1 = tbl("n1", [["p"]], []);
  const n2 = tbl("n2", [["q"]], []);
  assert.match(T.exampleQuery([src("a", "postgres", [n1]), src("b", "postgres", [n2])]), /JOIN b\.db\.n2 n2 ON n2\.q = n\.p/);
  const z1 = tbl("_", [], []);
  const z2 = tbl("9", [], []);
  assert.match(T.exampleQuery([src("a", "postgres", [z1]), src("b", "postgres", [z2], "x", "x", null)]), /SELECT t\.\*, t2\.\*\nFROM a\.db\._ t\nCROSS JOIN b\.x\."9" t2/);
  assert.equal(T.exampleQuery([src("a", "postgres", [users])]), null);
  assert.equal(T.exampleQuery([src("a", "postgres", []), src("b", "postgres", [users])]), null);
  // names with line breaks can't end the comment line
  const evil = { ...src("a", "postgres", [tbl("t\nDROP TABLE x", [["id"]], [])]), name: "A\r\nDELETE FROM y" };
  const q = T.exampleQuery([evil, src("b", "postgres", [tbl("u", [["id"]], [])])]);
  assert.equal(q.split("\n")[0], "-- Example: t DROP TABLE x (A DELETE FROM y) next to u (B) — adjust the join condition");
  for (const d of ["postgres", "sqlite"]) assert.equal(W.classifyStatement(q, d).write, false);
  // big schemas: the search is bounded, singulars
  const manyA = Array.from({ length: 200 }, (_, i) => tbl("a" + i, [["x" + i]], []));
  const manyB = [tbl("addresses", [["id"]], []), tbl("boxes", [["address_id"]], [])];
  assert.match(T.exampleQuery([src("a", "postgres", manyA), src("b", "postgres", manyB)]), /^-- Example/);
  assert.match(T.exampleQuery([src("a", "postgres", [tbl("glasses", [["id"]], [])]), src("b", "postgres", [tbl("t", [["glass_id"]], [])])]), /ON t\.glass_id = g\.id/);
  assert.match(T.exampleQuery([src("a", "postgres", [tbl("boss", [["id"]], [])]), src("b", "postgres", [tbl("t", [["boss_id"]], [])])]), /ON t\.boss_id = b\.id/);
  assert.match(T.exampleQuery([src("a", "postgres", [tbl("s", [["id"]], [])]), src("b", "postgres", [tbl("t", [["s_id"]], [])])]), /ON t\.s_id = s\.id/);
});

// ================================================================ cross-source routing

test("routing: names, aliases, drag data", () => {
  assert.equal(FED.aliasSlug("***"), "src");
  assert.equal(FED.aliasSlug("1st db"), "s_1st_db");
  assert.equal(FED.uniqueAlias("a", ["A", "a_2"]), "a_3");
  assert.equal(FED.uniqueAlias("a", []), "a");
  assert.equal(FED.defaultSchemaOf("mysql"), null);
  assert.equal(FED.tableRef("s", "postgres", null, null, "t"), "s.t");
  assert.equal(FED.tableRef("s", "postgres", "", "x", "t"), "s.x.t");
  assert.equal(FED.refPart("Ab"), '"Ab"');
  const toks = FED.findTableRefs("SELECT 1 /* x.y.z */ -- a.b.c\nFROM a.b.c, [d]]e].f.g /* open");
  assert.deepEqual(toks.map((r) => r.parts.map((p) => p.text)), [["a", "b", "c"], ["d]e", "f", "g"]]);
  assert.deepEqual(FED.findTableRefs("SELECT * FROM 'x'.y, a1.2e5").length, 0);
  assert.deepEqual(FED.findTableRefs("SELECT * FROM x.y LIMIT 1").map((r) => r.parts.length), [2]);
  assert.deepEqual(FED.findTableRefs("SELECT * FROM ONLY a.b.c").map((r) => r.parts.length), [3]);
  const ctx = { ownConnId: "o", sources: [{ connId: "o", name: "Own", driver: "postgres" }, { connId: "a", name: "Dup", driver: "postgres" }, { connId: "b", name: "dup", driver: "mysql" }, { connId: "c", name: "Lite", driver: "sqlite" }], attached: [], ownAlias: null, nativeNames: new Set(["own"]) };
  assert.deepEqual(FED.routeStatement("SELECT * FROM dup.x", ctx), { kind: "native" });
  assert.equal(FED.routeStatement("SELECT * FROM dup.db.x", ctx).kind, "error");
  assert.equal(FED.routeStatement("SELECT * FROM lite.x", ctx).kind, "federated");
  assert.deepEqual(FED.resolveSource({ text: "", quoted: false }, ctx), null);
  assert.equal(FED.resolveSource({ text: "DUP", quoted: true }, ctx).kind, "ambiguous");
  const amb = FED.resolveSource({ text: "dup", quoted: false }, { ...ctx, sources: [...ctx.sources, { connId: "z", name: "z", driver: "postgres" }] });
  assert.match(amb.message, /Dup, dup/);
  // the own source and a referenced source whose slug collides with an attached alias stay reachable
  const own = { connId: "o", name: "lite", database: null };
  const fs = FED.fedSourcesFor([{ connId: "c", via: "name", ref: null }, { connId: "c", via: "name", ref: null }, { connId: "zz", via: "slug", ref: null }], own, null, [{ alias: "lite", connId: "a", database: "d" }], ctx.sources);
  assert.deepEqual(fs.map((f) => [f.alias, f.connectionId]), [["lite", "a"], ["lite_2", "o"], ["lite_3", "c"]]);
  const fs2 = FED.fedSourcesFor([{ connId: "c", via: "name", ref: null }], own, "lite", [{ alias: "lite", connId: "c", database: "d" }], ctx.sources);
  assert.deepEqual(fs2.map((f) => [f.alias, f.connectionId]), [["lite", "c"], ["lite_2", "o"]]);
  const fs5 = FED.fedSourcesFor([{ connId: "c", via: "name", ref: null }], { connId: "o", name: "own", database: null }, null, [{ alias: "1x", connId: "c", database: "d" }, { alias: "lite", connId: "a", database: null }], ctx.sources);
  assert.deepEqual(fs5.map((f) => [f.alias, f.connectionId, f.database]), [["lite", "a", null], ["own", "o", null], ["lite_2", "c", "d"]]);
  const fs3 = FED.fedSourcesFor([], { connId: "o", name: "Ünï ++", database: null }, null, [], ctx.sources);
  assert.deepEqual(fs3.map((f) => f.alias), ["n"]);
  const fs4 = FED.fedSourcesFor([], { connId: "o", name: "++", database: null }, null, [], ctx.sources);
  assert.deepEqual(fs4.map((f) => f.alias), ["src"]);
  // drag data
  assert.equal(FED.tableDrag(), null);
  FED.setTableDrag({ connId: "a", database: null, schema: "s", table: "t" });
  assert.equal(FED.tableDrag().table, "t");
  FED.setTableDrag(null);
  const ev = (data, types = [FED.TABLE_DRAG_MIME]) => ({ dataTransfer: { getData: () => data, types } });
  assert.deepEqual(FED.droppedTable(ev(JSON.stringify({ connId: "a", schema: "s", table: "t", database: "d" }))), { connId: "a", database: "d", schema: "s", table: "t" });
  assert.deepEqual(FED.droppedTable(ev(JSON.stringify({ connId: "a", schema: "s", table: "t", database: 5 }))).database, null);
  assert.equal(FED.droppedTable(ev(JSON.stringify({ connId: "a" }))), null);
  assert.equal(FED.droppedTable(ev("{bad")), null);
  assert.equal(FED.droppedTable(ev("")), null);
  assert.equal(FED.droppedTable({}), null);
  assert.equal(FED.hasTableDrag(ev("", [])), false);
  assert.equal(FED.hasTableDrag(ev("")), true);
  assert.equal(FED.hasTableDrag({}), false);
  FED.setTableDrag({ connId: "a", database: null, schema: "s", table: "t" });
  listeners.dragend();
  assert.equal(FED.tableDrag(), null);
  FED.setTableDrag({ connId: "a", database: null, schema: "s", table: "t" });
  listeners.drop();
  assert.equal(FED.tableDrag(), null);
});


test("designer / templates / gutter: remaining branches", () => {
  // PK column missing from the design; an index that became the primary key's index is left alone
  const orig = { schema: null, name: "t", cols: [col("a", "id", "int", { pk: true }), col("b", "v", "int")], idx: [idx("i", "t_pk", "id")], fks: [] };
  const cur = { schema: null, name: "t", cols: [col("b", "v", "int", { pk: true })], idx: [idx("i", "t_pk", "id", { prim: true })], fks: [] };
  assert.deepEqual(D.runnable(D.designSql("postgres", cur, orig).stmts), ["ALTER TABLE t DROP CONSTRAINT t_pkey;", "ALTER TABLE t ADD PRIMARY KEY (v);"]);
  const orig2 = { ...orig, idx: [idx("i", "t_pk", "id", { prim: true })] };
  assert.deepEqual(D.runnable(D.designSql("postgres", { ...orig2, idx: [idx("i", "renamed", "id")] }, orig2).stmts), []);
  // example query: ranking (views, other schemas) and a better join found later
  const src = (ref, schemas) => ({ ref, name: ref, driver: "postgres", database: "db", defaultSchema: "public", schemas });
  const a = src("a", [{ name: "public", tables: [tbl("v1", [["id"]], [], "view"), tbl("users", [["id"]], [])] }, { name: "other", tables: [tbl("o1", [["id"]], [])] }]);
  const b = src("b", [{ name: "public", tables: [tbl("orders", [["user_id"], ["id"]], [])] }]);
  const a2 = src("a", [{ name: "public", tables: [tbl("aa", [["id"]], []), tbl("users", [["id"]], [])] }]);
  assert.match(T.exampleQuery([a2, b]), /JOIN b\.db\.orders o ON o\.user_id = u\.id/);
  assert.match(T.exampleQuery([a, b]), /FROM a\.db\.users u\nJOIN b\.db\.orders o ON o\.user_id = u\.id/);
  // run gutter: caret before the first statement / between statements / after the last
  const stmts = [{ text: "a", from: 5, to: 6, reach: 7, content: 5 }, { text: "b", from: 10, to: 11, reach: 12, content: 10 }];
  assert.equal(RG.activeRunStmt(stmts, 0, 0), -1);
  assert.equal(RG.activeRunStmt(stmts, 8, 8), -1);
  assert.equal(RG.activeRunStmt(stmts, 20, 20), -1);
  assert.equal(RG.activeRunStmt(stmts, 6, 7), 0);
});


test("splitter: blank-line rules never merge or cut a statement in ways that run something else", () => {
  const split = (sql, dialect, extra = {}) => SP.splitStatements(sql, { ...U.splitOptionsFor(dialect), ...extra }).map((x) => x.text);
  // peeking past comments / a `;` / the end after blank lines
  assert.equal(split("SELECT 1\n\nWITH -- c\n x AS (SELECT 1) SELECT * FROM x", "postgres").length, 2);
  assert.equal(split("SELECT 1\n\nWITH /* c */ x AS (SELECT 1) SELECT * FROM x", "postgres").length, 2);
  assert.equal(split("SELECT 1\n\nWITH # c\n x AS (SELECT 1) SELECT * FROM x", "mysql").length, 2);
  assert.equal(split("SELECT 1\n\nWITH;", "postgres").length, 1);
  assert.equal(split("SELECT 1\n\nWITH /* c */ ;", "postgres").length, 1);
  assert.equal(split("SELECT 1\n\nWITH", "postgres").length, 1);
  assert.equal(split("SELECT 1\n\nWITH -", "postgres").length, 1);
  assert.equal(split("SELECT 1\n\nALTER", "postgres").length, 1);
  assert.equal(split("SELECT 1\n\nALTER (", "postgres").length, 1);
  assert.equal(split("SELECT 1\n\nSTART TRANSACTION", "postgres").length, 2);
  assert.equal(split("SELECT 1\n\nSTART x", "postgres").length, 1);
  assert.equal(split("SELECT 1\n\nSTART", "postgres").length, 1);
  // FOR NO KEY ↵ UPDATE continues; INSERT INTO t (SELECT …) completes the INSERT
  assert.equal(split("SELECT * FROM t FOR NO KEY\n\nUPDATE", "postgres").length, 1);
  assert.equal(split("INSERT INTO t (SELECT 1)\n\nSELECT 2", "postgres").length, 2);
  assert.equal(split("WITH x AS WITH y AS (SELECT 1) SELECT 1", "postgres").length, 1);
  // CASE … END CASE inside a MySQL routine body: one statement (0.7.0: the whole procedure, `;`s included)
  assert.equal(split("CREATE PROCEDURE p() BEGIN CASE x WHEN 1 THEN SELECT 1; END CASE; END", "mysql").length, 1);
  assert.equal(split("SELECT CASE WHEN a THEN 1 END CASE\n\nSELECT 2", "mysql").length, 1);
  // names with ]] and non-ASCII spaces
  assert.deepEqual(split("SELECT [a]];b] FROM t; SELECT 2", "mssql"), ["SELECT [a]];b] FROM t", "SELECT 2"]);
  assert.deepEqual(split("SELECT a\u00a0b; SELECT 2", "postgres").length, 2);
  // statement at the cursor
  assert.equal(SP.statementAt("", 0), null);
  assert.equal(SP.statementAt("   SELECT 1", 0).text, "SELECT 1");
  assert.equal(SP.statementAt("SELECT 1;\n\n  SELECT 2", 11).text, "SELECT 1");
  assert.equal(SP.statementAt("SELECT 1;  ", 11).text, "SELECT 1");
});


test("statementColumns: columns of quoted / bare / three-part table names, case-insensitive, not inside strings", () => {
  const sch = { "public.refund": ["id", "service"], refund: ["id", "service"], "dbo.Orders": ["OrderId"], "public.My Tbl": ["x"], "app.t`q": ["y"] };
  assert.deepEqual(U.statementColumns('SELECT * FROM "public"."refund" where ser', "postgres", sch), ["id", "service"]);
  assert.deepEqual(U.statementColumns('select * from refund r join public."My Tbl" t on', "postgres", sch), ["id", "service", "x"]);
  assert.deepEqual(U.statementColumns("SELECT * FROM [dbo].[Orders] WHERE", "mssql", sch), ["OrderId"]);
  assert.deepEqual(U.statementColumns("select * from `app`.`t``q` where", "mysql", sch), ["y"]);
  assert.deepEqual(U.statementColumns("select 'from refund' x", "postgres", sch), []);
  assert.deepEqual(U.statementColumns("select * from mydb.public.refund", "postgres", sch), ["id", "service"]);
  assert.deepEqual(U.statementColumns("SELECT * FROM PUBLIC.REFUND", "postgres", sch), ["id", "service"]);
  assert.deepEqual(U.statementColumns("update refund set ", "postgres", sch), ["id", "service"]);
  assert.deepEqual(U.statementColumns("select * from nowhere join public.missing m on", "postgres", sch), []);
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
