// Node tests of the v0.21 copy formats (CONTRACT.md "v0.21 — copy as, unsaved files"): src/ui/extractors.ts
// (Tab-separated, CSV, JSON, Markdown, SQL INSERT / UPDATE, WHERE clause, IN list, HTML; NULLs, SQL literals per
// dialect, preview caps) and the unsaved-files dialog logic in src/ui/unsavedFiles.ts.
// Run: node scripts/test-extractors.mjs   (Node ≥ 22.18; older Node 22: node --experimental-strip-types …)
import assert from "node:assert/strict";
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

const X = await import("../src/ui/extractors.ts");
const G = await import("../src/ui/gridSelection.ts");
const U = await import("../src/ui/unsavedFiles.ts");

let failed = 0;
let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    console.error(`✕ ${name}\n  ${String(e.stack || e.message).split("\n").slice(0, 8).join("\n  ")}`);
  }
}

// ---------------------------------------------------------------- the board's data (orders)

const COLS = [
  { name: "id", typeName: "int8", source: "id" },
  { name: "customer", typeName: "text", source: "customer" },
  { name: "status", typeName: "text", source: "status" },
  { name: "total", typeName: "numeric", source: "total" },
  { name: "currency", typeName: "text", source: "currency" },
  { name: "created_at", typeName: "timestamptz", source: "created_at" },
];
const ROWS = [
  [1040, "Rana Karimi", "paid", "184.50", "EUR", "2026-11-28 09:12"],
  [1041, "Ali Moradi", "refunded", "42.00", "EUR", "2026-11-28 09:40"],
  [1042, "Sara Ahmadi", "paid", "310.00", "USD", "2026-11-28 10:02"],
  [1043, "Omid Rezaei", "pending", "76.25", "EUR", "2026-11-28 10:15"],
  [1044, "Niloufar O'Neil", "paid", "129.90", "GBP", "2026-11-28 10:31"],
];
const KEY = [{ name: "id", typeName: "int8", source: "id" }];

/** The board's selection modes: row = row 3, col = rows 2–5 × id, range = rows 2–4 × (id, status). */
function sel(rows, cols, extra = {}) {
  return {
    columns: cols.map((c) => COLS[c]),
    rows: rows.map((r) => cols.map((c) => ROWS[r][c])),
    driver: "postgres",
    table: "public.orders",
    key: { columns: KEY, rows: rows.map((r) => [ROWS[r][0]]) },
    ...extra,
  };
}
const ROW = sel([2], [0, 1, 2, 3, 4, 5]);
const COL = sel([1, 2, 3, 4], [0]);
const RANGE = sel([1, 2, 3], [0, 2]);

// ---------------------------------------------------------------- formats

test("Tab-separated is exactly what Copy put on the clipboard before (selectionTsv)", () => {
  assert.equal(X.extract("tsv", RANGE), "1041\trefunded\n1042\tpaid\n1043\tpending");
  const cells = [[1, null, "a\tb"], [true, 'q"x', ""]];
  const input = { columns: [{ name: "a", typeName: "int" }, { name: "b", typeName: "text" }, { name: "c", typeName: "text" }], rows: cells, driver: "postgres" };
  const old = G.selectionTsv({ r0: 0, r1: 1, c0: 0, c1: 2 }, ["a", "b", "c"], (r, c) => cells[r][c], false);
  assert.equal(X.extract("tsv", input), old);
  assert.equal(X.extract("tsv", input), '1\t\t"a\tb"\ntrue\t"q""x"\t');
  const withHeader = G.selectionTsv({ r0: 0, r1: 1, c0: 0, c1: 2 }, ["a", "b", "c"], (r, c) => cells[r][c], true);
  assert.equal(X.extract("tsv", { ...input, header: true }), withHeader);
});

test("CSV: header row, RFC 4180 quoting, NULL empty", () => {
  assert.equal(X.extract("csv", RANGE), "id,status\n1041,refunded\n1042,paid\n1043,pending");
  const input = { columns: [{ name: "a,b", typeName: "text" }, { name: "n", typeName: "text" }], rows: [['say "hi"', null], ["line\nbreak", "x\ry"]], driver: "postgres" };
  assert.equal(X.extract("csv", input), '"a,b",n\n"say ""hi""",\n"line\nbreak","x\ry"');
});

test("JSON: array of objects, numbers as numbers, NULL as null, big integers as strings", () => {
  assert.equal(X.extract("json", RANGE), '[\n  {"id": 1041, "status": "refunded"},\n  {"id": 1042, "status": "paid"},\n  {"id": 1043, "status": "pending"}\n]');
  assert.equal(X.extract("json", sel([0], [3])), '[\n  {"total": 184.5}\n]');
  const input = {
    columns: [{ name: "big", typeName: "numeric" }, { name: "n", typeName: "text" }, { name: "b", typeName: "bool" }, { name: "pi", typeName: "numeric" }, { name: "id", typeName: "int8" }],
    rows: [["12345678901234567890", null, true, "3.14159265358979323846", "9007199254740991"]],
    driver: "postgres",
  };
  assert.equal(X.extract("json", input), '[\n  {"big": "12345678901234567890", "n": null, "b": true, "pi": "3.14159265358979323846", "id": 9007199254740991}\n]');
  assert.equal(X.extract("json", { ...input, rows: [] }), "[]");
  // repeated names get a suffix (valid object keys)
  assert.equal(X.extract("json", { columns: [{ name: "a", typeName: "int" }, { name: "a", typeName: "int" }], rows: [[1, 2]], driver: "postgres" }), '[\n  {"a": 1, "a_2": 2}\n]');
  // numeric text of a text column stays a string
  assert.equal(X.jsonValue("0042", "text"), '"0042"');
});

test("Markdown table: header + separator, | escaped, NULL empty", () => {
  assert.equal(X.extract("md", RANGE), "| id | status |\n| --- | --- |\n| 1041 | refunded |\n| 1042 | paid |\n| 1043 | pending |");
  const input = { columns: [{ name: "a|b", typeName: "text" }], rows: [["x|y"], [null], ["two\nlines"]], driver: "postgres" };
  assert.equal(X.extract("md", input), "| a\\|b |\n| --- |\n| x\\|y |\n|  |\n| two<br>lines |");
});

test("HTML table: escaped", () => {
  assert.equal(X.extract("html", sel([1], [0, 2])), "<table>\n  <tr><th>id</th><th>status</th></tr>\n  <tr><td>1041</td><td>refunded</td></tr>\n</table>");
  const input = { columns: [{ name: "<b>", typeName: "text" }], rows: [["a & 'b' <c> \"d\""], [null]], driver: "postgres" };
  assert.equal(X.extract("html", input), "<table>\n  <tr><th>&lt;b&gt;</th></tr>\n  <tr><td>a &amp; &#39;b&#39; &lt;c&gt; &quot;d&quot;</td></tr>\n  <tr><td></td></tr>\n</table>");
});

test("SQL INSERT: one statement per row into the result's table; placeholder without one", () => {
  assert.equal(
    X.extract("insert", sel([4], [0, 1, 3])),
    "INSERT INTO public.orders (id, customer, total) VALUES (1044, 'Niloufar O''Neil', 129.90);",
  );
  assert.equal(X.extract("insert", sel([1, 2], [0, 2])), "INSERT INTO public.orders (id, status) VALUES (1041, 'refunded');\nINSERT INTO public.orders (id, status) VALUES (1042, 'paid');");
  assert.equal(X.extract("insert", sel([1], [0], { table: null })), "INSERT INTO <table> (id) VALUES (1041);");
  // computed columns (no table column) are left out; quoted identifiers only when needed
  const input = {
    columns: [{ name: "Order Id", typeName: "int", source: "Order Id" }, { name: "x", typeName: "int", source: null }, { name: "user", typeName: "text" }],
    rows: [[1, 2, "u"]],
    driver: "postgres",
    table: X.tableRef("postgres", "Sales", "orders"),
  };
  assert.equal(X.extract("insert", input), 'INSERT INTO "Sales".orders ("Order Id", "user") VALUES (1, \'u\');');
  assert.equal(X.tableRef("sqlite", "main", "t"), "t");
  assert.equal(X.tableRef("mssql", "dbo", "order items"), "dbo.[order items]");
  assert.equal(X.tableRef("mysql", "shop", "select"), "shop.`select`");
});

test("SQL UPDATE: SET the selected non-key columns WHERE key = the row's key", () => {
  assert.equal(
    X.extract("update", RANGE),
    "UPDATE public.orders SET status = 'refunded' WHERE id = 1041;\nUPDATE public.orders SET status = 'paid' WHERE id = 1042;\nUPDATE public.orders SET status = 'pending' WHERE id = 1043;",
  );
  // the key is taken from the row even when the key column is not selected
  assert.equal(X.extract("update", sel([0], [3])), "UPDATE public.orders SET total = 184.50 WHERE id = 1040;");
  assert.equal(X.extract("update", COL), "-- Select at least one column besides the key (id) to build UPDATE statements.");
  // composite key with a NULL part: `b IS NULL` could match several rows (SQLite allows NULL in a primary key), so
  // the row is left out (docs/sql-safety-ts.md)
  const input = {
    columns: [{ name: "v", typeName: "text", source: "v" }],
    rows: [["x"]],
    driver: "mysql",
    table: "db.t",
    key: { columns: [{ name: "a", typeName: "int", source: "a" }, { name: "b", typeName: "text", source: "b" }], rows: [[1, null]] },
  };
  assert.equal(X.extract("update", input), "-- Row 1 left out: no value for its key (a, b).");
});

test("SQL UPDATE without a key: unavailable with a reason", () => {
  const input = sel([1], [0, 2], { key: null });
  assert.ok(X.updateUnavailable(input));
  assert.equal(X.updateUnavailable(RANGE), null);
  assert.match(X.extract("update", input), /^-- SQL UPDATE needs a key/);
  assert.ok(X.updateUnavailable({ key: { columns: [], rows: [] } }));
});

test("WHERE clause rules (board)", () => {
  assert.equal(X.extract("where", COL), "WHERE id IN (1041, 1042, 1043, 1044)");
  assert.equal(X.extract("where", sel([2], [0])), "WHERE id = 1042");
  assert.equal(X.extract("where", sel([2], [0, 2])), "WHERE id = 1042 AND status = 'paid'");
  assert.equal(X.extract("where", RANGE), "WHERE (id = 1041 AND status = 'refunded')\n   OR (id = 1042 AND status = 'paid')\n   OR (id = 1043 AND status = 'pending')");
  // repeated values once
  assert.equal(X.extract("where", sel([0, 2, 4], [2])), "WHERE status = 'paid'");
  // NULLs
  const col = (vals) => ({ columns: [{ name: "note", typeName: "text" }], rows: vals.map((v) => [v]), driver: "postgres" });
  assert.equal(X.extract("where", col([null])), "WHERE note IS NULL");
  assert.equal(X.extract("where", col([null, null])), "WHERE note IS NULL");
  assert.equal(X.extract("where", col(["a", null])), "WHERE (note = 'a' OR note IS NULL)");
  assert.equal(X.extract("where", col(["a", null, "b"])), "WHERE (note IN ('a', 'b') OR note IS NULL)");
  const two = { columns: [{ name: "a", typeName: "int" }, { name: "b", typeName: "text" }], rows: [[1, null], [2, "x"]], driver: "postgres" };
  assert.equal(X.extract("where", two), "WHERE (a = 1 AND b IS NULL)\n   OR (a = 2 AND b = 'x')");
});

test("IN list: values / tuples", () => {
  assert.equal(X.extract("in", COL), "(1041, 1042, 1043, 1044)");
  assert.equal(X.extract("in", RANGE), "((1041, 'refunded'), (1042, 'paid'), (1043, 'pending'))");
  assert.equal(X.extract("in", sel([0, 2], [2])), "('paid')");
  assert.equal(X.extract("in", { columns: [{ name: "x", typeName: "text" }], rows: [[null], ["a"]], driver: "postgres" }), "(NULL, 'a')");
});

test("SQL literals per dialect", () => {
  const L = X.sqlLiteral;
  // strings
  assert.equal(L("O'Neil", "text", "postgres"), "'O''Neil'");
  assert.equal(L("a\\b'c", "text", "postgres"), "'a\\b''c'");
  assert.equal(L("a\\b'c", "varchar", "mysql"), "'a\\\\b''c'");
  assert.equal(L("a\\b", "text", "sqlite"), "'a\\b'");
  assert.equal(L("plain", "nvarchar", "mssql"), "'plain'");
  assert.equal(L("Sepideh — کتاب", "nvarchar", "mssql"), "N'Sepideh — کتاب'");
  // NULL, numbers, booleans
  for (const d of ["postgres", "mysql", "sqlite", "mssql"]) assert.equal(L(null, "text", d), "NULL");
  assert.equal(L(42, "int4", "postgres"), "42");
  assert.equal(L(-1.5, "float8", "postgres"), "-1.5");
  assert.equal(L("12345678901234567890.123", "numeric", "postgres"), "12345678901234567890.123");
  assert.equal(L("42", "text", "postgres"), "'42'");
  assert.equal(L("1 day", "interval", "postgres"), "'1 day'");
  assert.equal(L(true, "bool", "postgres"), "TRUE");
  assert.equal(L(false, "boolean", "mysql"), "FALSE");
  assert.equal(L(true, "bit", "mssql"), "1");
  assert.equal(L(false, "bit", "mssql"), "0");
  // dates and JSON as quoted strings
  assert.equal(L("2026-11-28 09:12:00+00", "timestamptz", "postgres"), "'2026-11-28 09:12:00+00'");
  assert.equal(L('{"a": "it\'s"}', "jsonb", "postgres"), "'{\"a\": \"it''s\"}'");
  // binary
  assert.equal(L("0xDEADbeef", "bytea", "postgres"), "'\\xdeadbeef'::bytea");
  assert.equal(L("0xdeadbeef", "blob", "mysql"), "X'deadbeef'");
  assert.equal(L("0xdeadbeef", "varbinary", "mssql"), "0xdeadbeef");
  assert.equal(L("0xdeadbeef", "BLOB", "sqlite"), "X'deadbeef'");
  assert.equal(L("0x", "bytea", "postgres"), "'\\x'::bytea");
  // "0x…" text in a text column stays text
  assert.equal(L("0xdead", "text", "postgres"), "'0xdead'");
});

test("default copy format, Copy with column names", () => {
  assert.equal(X.defaultCopyFormat(undefined), "tsv");
  assert.equal(X.defaultCopyFormat("csv"), "csv");
  assert.equal(X.defaultCopyFormat("update"), "tsv");
  assert.equal(X.defaultCopyFormat("nope"), "tsv");
  assert.ok(!X.DEFAULT_COPY_CHOICES.some((f) => f.id === "update"));
  assert.deepEqual(X.COPY_FORMATS.map((f) => f.name), ["Tab-separated", "CSV", "JSON", "Markdown table", "SQL INSERT", "SQL UPDATE", "WHERE clause", "IN list", "HTML table"]);
  assert.deepEqual(X.withNamesFormat("tsv"), { format: "tsv", header: true });
  assert.deepEqual(X.withNamesFormat("in"), { format: "tsv", header: true });
  assert.deepEqual(X.withNamesFormat("csv"), { format: "csv", header: false });
  assert.deepEqual(X.withNamesFormat("where"), { format: "where", header: false });
});

test("labels: toast, preview meta", () => {
  assert.equal(X.copiedMessage(4, "where"), "Copied 4 rows as WHERE clause");
  assert.equal(X.copiedMessage(1, "csv"), "Copied 1 row as CSV");
  assert.equal(X.copiedMessage(12000, "tsv"), "Copied 12,000 rows as Tab-separated");
  assert.equal(X.selectionSize(4, 1), "4 rows × 1 column");
  assert.equal(X.selectionSize(1, 6), "1 row × 6 columns");
});

test("preview is capped, copying is not", () => {
  const rows = Array.from({ length: 450 }, (_, i) => [i]);
  const input = { columns: [{ name: "n", typeName: "int" }], rows, driver: "postgres", key: { columns: [{ name: "n", typeName: "int" }], rows } };
  const p = X.previewText("csv", input);
  assert.equal(p.partial, true);
  assert.equal(p.text.split("\n").length, X.PREVIEW_LINES);
  assert.equal(X.extract("csv", input).split("\n").length, 451);
  const small = X.previewText("json", sel([1, 2], [0]));
  assert.equal(small.partial, false);
  assert.equal(small.text, X.extract("json", sel([1, 2], [0])));
  assert.match(X.partialNote(450), /first 200 rows · Copy copies all 450/);
});

test("qualified names are split back into their parts", () => {
  assert.deepEqual(X.splitQualified('"public"."orders"'), ["public", "orders"]);
  assert.deepEqual(X.splitQualified('"we""ird"."t"'), ['we"ird', "t"]);
  assert.deepEqual(X.splitQualified("`db`.`t`"), ["db", "t"]);
  assert.deepEqual(X.splitQualified("[dbo].[order items]"), ["dbo", "order items"]);
  assert.deepEqual(X.splitQualified("orders"), ["orders"]);
});

// ---------------------------------------------------------------- unsaved files (quit / close / sign out)

const FILES = [
  { id: "c1", name: "orders-report.sql", console: "Console 1", folder: "~/Desktop/reports", changedLines: 3, neverSaved: false },
  { id: "c4", name: "cleanup.sql", console: "Console 4", folder: "~/scripts", changedLines: null, neverSaved: false },
  { id: "c6", name: "migrate-currency.sql", console: "Console 6", folder: "~/scripts", changedLines: null, neverSaved: true },
];

test("which files are listed: consoles bound to a SQL file with unsaved changes", () => {
  const consoles = [
    { id: "a", path: "/Users/me/Desktop/reports/orders-report.sql", dirty: true, title: "Console 1", saved: "a\nb\nc\nd", text: "a\nB\nC\nd" },
    { id: "b", path: null, dirty: true, title: "Console 2", saved: "", text: "select 1" },
    { id: "c", path: "/home/me/x.sql", dirty: false, title: "Console 3", saved: "", text: "" },
    { id: "d", path: "C:\\Users\\me\\scripts\\cleanup.sql", dirty: true, title: "Console 4", saved: null, text: "x" },
  ];
  const list = U.unsavedFiles(consoles);
  assert.deepEqual(list.map((f) => f.id), ["a", "d"]);
  assert.equal(list[0].name, "orders-report.sql");
  assert.equal(list[0].folder, "~/Desktop/reports");
  assert.equal(list[0].changedLines, 2);
  assert.equal(list[1].folder, "~\\scripts");
  assert.equal(list[1].changedLines, null);
});

test("changed lines (cheap: common prefix / suffix)", () => {
  assert.equal(U.changedLines("a\nb\nc", "a\nb\nc"), 0);
  assert.equal(U.changedLines("a\nb\nc", "a\nX\nc"), 1);
  assert.equal(U.changedLines("a\nb\nc", "a\nb\nc\nd\ne"), 2);
  assert.equal(U.changedLines("a\nb\nc\nd", "a\nd"), 2);
  assert.equal(U.changedLines("", "x\ny\nz"), 3);
});

test("file lines: location (desktop / web) and state", () => {
  assert.equal(U.fileWhere(FILES[0], false), "Console 1 · ~/Desktop/reports");
  assert.equal(U.fileWhere(FILES[0], true), "Console 1 · in this browser");
  assert.equal(U.fileWhere({ ...FILES[0], folder: "" }, false), "Console 1");
  assert.equal(U.fileState(FILES[0]), "3 lines changed");
  assert.equal(U.fileState({ ...FILES[0], changedLines: 1 }), "1 line changed");
  assert.equal(U.fileState({ ...FILES[0], changedLines: 0 }), "modified");
  assert.equal(U.fileState(FILES[1]), "modified");
  assert.equal(U.fileState(FILES[2]), "new, never saved");
});

test("dialog texts per action (board)", () => {
  const q = U.exitTexts("quit", 3, 2);
  assert.equal(q.title, "Quit DataTrip with unsaved files?");
  assert.equal(q.sub, "3 SQL files have changes that aren’t saved to disk. Choose which to save before you quit.");
  assert.equal(q.note, "Your open consoles and their text come back next time either way; only the files on disk are affected.");
  assert.equal(q.discard, "Don’t save");
  assert.equal(q.save, "Save 2 and quit");
  assert.equal(U.exitTexts("quit", 3, 0).save, "Quit");
  const c = U.exitTexts("close", 1, 1);
  assert.equal(c.title, "Close DataTrip with unsaved files?");
  assert.equal(c.sub, "1 SQL file has changes that aren’t saved to disk. Choose which to save before you close.");
  assert.equal(c.save, "Save 1 and close");
  assert.equal(U.exitTexts("close", 1, 0).save, "Close");
  const w = U.exitTexts("signOut", 3, 3);
  assert.equal(w.title, "Sign out with unsaved files?");
  assert.equal(w.discard, "Sign out without saving");
  assert.equal(w.save, "Save 3 and sign out");
  assert.equal(w.note, "Files saved by download go to your Downloads folder. Unsaved changes are lost after you sign out.");
  assert.equal(U.exitTexts("signOut", 3, 0).save, "Sign out");
  const r = U.exitTexts("restart", 2, 2);
  assert.equal(r.title, "Restart DataTrip with unsaved files?");
  assert.equal(r.save, "Save 2 and restart");
  assert.equal(U.exitTexts("restart", 2, 0).save, "Restart");
});

test("the exit gate: one decision per request, no loop", () => {
  const g = U.exitGate();
  assert.equal(g.begin(), true);
  assert.equal(g.begin(), false, "a second request while the dialog is open is ignored");
  g.end(false);
  assert.equal(g.begin(), true, "after Cancel a new request asks again");
  g.end(true);
  assert.equal(g.leaving, true);
  assert.equal(g.begin(), false, "once leaving, no more dialogs");
  g.reset();
  assert.equal(g.leaving, false, "a failed exit asks again next time");
  assert.equal(g.begin(), true);
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
