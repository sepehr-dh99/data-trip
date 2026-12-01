// Node tests of v0.21 "results under statements" (CONTRACT.md "v0.21 — results under statements"): where inline
// result blocks go, how they follow edits (relocation, fade on edit, removal), and their texts — src/ui/inlineResults.ts.
// Run: node scripts/test-inline-results.mjs   (Node ≥ 22.18; older Node 22: node --experimental-strip-types …)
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

const I = await import("../src/ui/inlineResults.ts");
const S = await import("../src/sqlsplit.ts");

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

// ---------------------------------------------------------------- helpers: a document, its statements, edits

/** Statements as the run gutter reports them (start incl. leading comment, end without the `;`). */
const stmtsOf = (doc) => S.splitStatements(doc).map((s) => ({ from: s.start, to: s.end, text: s.text, content: s.contentStart }));

/** One edit [from, to) → insert, with CodeMirror-like position mapping. */
function edit(doc, from, to, insert) {
  const next = doc.slice(0, from) + insert + doc.slice(to);
  const delta = insert.length - (to - from);
  const map = (pos, assoc) => {
    if (pos < from) return pos;
    if (pos > to) return pos + delta;
    // inside (or at a boundary of) the changed range
    if (from === to) return assoc < 0 ? pos : pos + insert.length;
    if (pos === from && assoc < 0) return from;
    if (pos === to && assoc > 0) return from + insert.length;
    return assoc < 0 ? from : from + insert.length;
  };
  return { doc: next, changes: [{ fromA: from, toA: to }], map };
}

/** Anchors for every statement of `doc` (as if all were run), keys 1…n. */
function anchorsOf(doc) {
  return stmtsOf(doc).map((s, i) => ({ key: i + 1, from: s.from, to: s.to, sql: s.text, stale: false }));
}

/** Applies an edit and relocates the anchors through it. */
function step(doc, anchors, from, to, insert) {
  const e = edit(doc, from, to, insert);
  return { doc: e.doc, anchors: I.relocateAnchors(anchors, stmtsOf(e.doc), e.changes, e.map) };
}

const textOf = (doc, a) => doc.slice(a.from, a.to);

// ---------------------------------------------------------------- relocation and fade on edit

const DOC = "SELECT id, customer, total FROM orders\nWHERE status = 'paid' LIMIT 3;\n\nSELECT currency, count(*) FROM orders GROUP BY 1;\n\nUPDATE orders SET statuss = 'paid' WHERE id = 1043;\n";

test("anchors start on their statements", () => {
  const a = anchorsOf(DOC);
  assert.equal(a.length, 3);
  assert.equal(textOf(DOC, a[1]), "SELECT currency, count(*) FROM orders GROUP BY 1");
});

test("typing before a statement shifts its block, not stale; untouched anchors keep their object", () => {
  const a = anchorsOf(DOC);
  const at = DOC.indexOf("UPDATE");
  const r = step(DOC, a, at, at, "\n\n");
  assert.equal(r.anchors.length, 3);
  assert.equal(r.anchors[0], a[0]);
  assert.equal(r.anchors[1], a[1]);
  assert.equal(r.anchors[2].stale, false);
  assert.equal(textOf(r.doc, r.anchors[2]), a[2].sql);
});

test("typing a newline right after a `;` touches nothing", () => {
  const a = anchorsOf(DOC);
  const at = DOC.indexOf(";") + 1;
  const r = step(DOC, a, at, at, "\n");
  assert.deepEqual(r.anchors.map((x) => x.stale), [false, false, false]);
  assert.equal(r.anchors[0], a[0]);
});

test("editing a statement fades its block; undoing the edit makes it fresh again", () => {
  const a = anchorsOf(DOC);
  const at = DOC.indexOf("LIMIT 3") + 6;
  const r1 = step(DOC, a, at, at + 1, "5");
  assert.equal(r1.anchors[0].stale, true);
  assert.equal(r1.anchors[1].stale, false);
  assert.equal(textOf(r1.doc, r1.anchors[0]).endsWith("LIMIT 5"), true);
  const r2 = step(r1.doc, r1.anchors, at, at + 1, "3");
  assert.equal(r2.doc, DOC);
  assert.equal(r2.anchors[0].stale, false);
});

test("reformatting (whitespace only) does not fade", () => {
  const a = anchorsOf(DOC);
  const at = DOC.indexOf(" FROM orders GROUP");
  const r = step(DOC, a, at, at + 1, "\n  ");
  assert.equal(r.anchors[1].stale, false);
  assert.equal(textOf(r.doc, r.anchors[1]), "SELECT currency, count(*)\n  FROM orders GROUP BY 1");
});

test("typing at the end of a statement (before its `;`) extends the range and fades", () => {
  const a = anchorsOf(DOC);
  const at = DOC.indexOf("GROUP BY 1") + "GROUP BY 1".length;
  const r = step(DOC, a, at, at, " ORDER BY 2");
  assert.equal(r.anchors[1].stale, true);
  assert.equal(textOf(r.doc, r.anchors[1]), "SELECT currency, count(*) FROM orders GROUP BY 1 ORDER BY 2");
});

test("typing at the start of a statement fades it; a newline there does not", () => {
  const a = anchorsOf(DOC);
  const at = DOC.indexOf("UPDATE");
  const r1 = step(DOC, a, at, at, "EXPLAIN ");
  assert.equal(r1.anchors[2].stale, true);
  assert.equal(textOf(r1.doc, r1.anchors[2]).startsWith("EXPLAIN UPDATE"), true);
  const r2 = step(DOC, a, at, at, "\n");
  assert.equal(r2.anchors[2].stale, false);
});

test("deleting a statement (with its `;`) removes its block; the next block stays put", () => {
  const a = anchorsOf(DOC);
  const from = DOC.indexOf("SELECT currency");
  const to = DOC.indexOf("GROUP BY 1;") + "GROUP BY 1;".length;
  const r = step(DOC, a, from, to, "");
  assert.deepEqual(r.anchors.map((x) => x.key), [1, 3]);
  assert.equal(textOf(r.doc, r.anchors[1]), a[2].sql);
  assert.equal(r.anchors[1].stale, false);
});

test("deleting a statement's text but not its `;` removes the block too", () => {
  const a = anchorsOf(DOC);
  const from = DOC.indexOf("SELECT currency");
  const to = DOC.indexOf("GROUP BY 1") + "GROUP BY 1".length;
  const r = step(DOC, a, from, to, "");
  assert.deepEqual(r.anchors.map((x) => x.key), [1, 3]);
});

test("replacing the whole document removes every block", () => {
  const a = anchorsOf(DOC);
  const r = step(DOC, a, 0, DOC.length, "SELECT 1;");
  assert.deepEqual(r.anchors, []);
});

test("commenting a statement out removes its block", () => {
  const doc = "SELECT 1;\nSELECT 2;\nSELECT 3;\n";
  const a = anchorsOf(doc);
  const at = doc.indexOf("SELECT 2");
  const r = step(doc, a, at, at, "-- ");
  assert.deepEqual(r.anchors.map((x) => x.key), [1, 3]);
});

test("removing the `;` between two statements merges them: both blocks fade", () => {
  const doc = "SELECT 1;\nSELECT 2;\n";
  const a = anchorsOf(doc);
  const at = doc.indexOf(";");
  const r = step(doc, a, at, at + 1, "");
  assert.equal(r.anchors.length, 2);
  assert.ok(r.anchors.every((x) => x.stale));
  assert.equal(textOf(r.doc, r.anchors[0]), "SELECT 1\nSELECT 2");
});

test("inserting a `;` inside a statement splits it: the block keeps the first part, faded", () => {
  const doc = "SELECT 1 FROM t WHERE x = 1;\n";
  const a = anchorsOf(doc);
  const at = doc.indexOf(" WHERE");
  const r = step(doc, a, at, at, ";");
  assert.equal(r.anchors.length, 1);
  assert.equal(r.anchors[0].stale, true);
  assert.equal(textOf(r.doc, r.anchors[0]), "SELECT 1 FROM t");
});

test("line-based consoles (Redis): one anchor per command line", () => {
  const lines = (doc) => {
    const out = [];
    let pos = 0;
    for (const raw of doc.split("\n")) {
      const t = raw.trim();
      if (t && !t.startsWith("#")) out.push({ from: pos + raw.indexOf(t), to: pos + raw.indexOf(t) + t.length, text: t });
      pos += raw.length + 1;
    }
    return out;
  };
  const doc = "GET a\nHGETALL user:1\n";
  const a = lines(doc).map((s, i) => ({ key: i + 1, from: s.from, to: s.to, sql: s.text, stale: false }));
  const e = edit(doc, 0, 0, "SET a 1\n");
  const r = I.relocateAnchors(a, lines(e.doc), e.changes, e.map);
  assert.deepEqual(r.map((x) => [x.key, e.doc.slice(x.from, x.to), x.stale]), [
    [1, "GET a", false],
    [2, "HGETALL user:1", false],
  ]);
  const e2 = edit(e.doc, e.doc.indexOf("user:1") + 5, e.doc.indexOf("user:1") + 6, "2");
  const r2 = I.relocateAnchors(r, lines(e2.doc), e2.changes, e2.map);
  assert.deepEqual(r2.map((x) => x.stale), [false, true]);
});

test("random edits: kept anchors always sit exactly on a statement, inside the document", () => {
  let seed = 7;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const pieces = ["SELECT 1", ";", "\n", " ", "x", "-- c\n", "'a;b'", "FROM t", "WHERE y = 2", ""];
  for (let round = 0; round < 300; round++) {
    let doc = "SELECT a FROM t;\nSELECT b FROM u WHERE c = 1;\n\nUPDATE t SET a = 1;\nSELECT 4;";
    let anchors = anchorsOf(doc);
    for (let k = 0; k < 12; k++) {
      const from = rnd(doc.length + 1);
      const to = Math.min(doc.length, from + rnd(6));
      const r = step(doc, anchors, from, to, pieces[rnd(pieces.length)]);
      doc = r.doc;
      anchors = r.anchors;
      const stmts = stmtsOf(doc);
      for (const a of anchors) {
        assert.ok(a.from >= 0 && a.to <= doc.length && a.from < a.to, `range ${a.from}-${a.to} in ${doc.length}`);
        assert.ok(stmts.some((s) => s.from === a.from && s.to === a.to), `anchor ${a.from}-${a.to} is a statement of ${JSON.stringify(doc)}`);
        assert.equal(a.stale, I.normSql(textOf(doc, a)) !== I.normSql(a.sql));
      }
      // two anchors may share a merged statement but never cross
      for (let i = 1; i < anchors.length; i++) assert.ok(anchors[i - 1].from <= anchors[i].from);
    }
  }
});

// ---------------------------------------------------------------- statementFor / findAnchor / placement

test("statementFor: containing, overlapping, none", () => {
  const st = [
    { from: 0, to: 8, text: "a" },
    { from: 10, to: 18, text: "b" },
    { from: 30, to: 40, text: "c" },
  ];
  assert.equal(I.statementFor(st, 2, 5), 0);
  assert.equal(I.statementFor(st, 9, 12), 1);
  assert.equal(I.statementFor(st, 20, 25), -1);
  assert.equal(I.statementFor(st, 41, 50), -1);
  assert.equal(I.statementFor([], 0, 1), -1);
  const many = Array.from({ length: 1000 }, (_, i) => ({ from: i * 10, to: i * 10 + 5, text: String(i) }));
  assert.equal(I.statementFor(many, 7772, 7774), 777);
});

test("findAnchor: re-running a statement finds its block (exact first, else overlapping)", () => {
  const a = [
    { key: 1, from: 0, to: 8, sql: "", stale: false },
    { key: 2, from: 10, to: 30, sql: "", stale: false },
    { key: 3, from: 12, to: 20, sql: "", stale: false },
  ];
  assert.equal(I.findAnchor(a, 0, 8).key, 1);
  assert.equal(I.findAnchor(a, 12, 20).key, 3);
  assert.equal(I.findAnchor(a, 15, 25).key, 2);
  assert.equal(I.findAnchor(a, 8, 10), null);
  assert.equal(I.findAnchor([], 0, 1), null);
});

test("blockPositions: after the statement's last line; statements sharing a line keep their order", () => {
  const doc = "SELECT 1; SELECT 2;\nSELECT a\nFROM t;\n";
  const lineEndAt = (pos) => {
    const nl = doc.indexOf("\n", pos);
    return nl < 0 ? doc.length : nl;
  };
  const a = anchorsOf(doc).reverse();
  const p = I.blockPositions(a, lineEndAt);
  assert.deepEqual(p, [
    { key: 1, pos: 19 },
    { key: 2, pos: 19 },
    { key: 3, pos: doc.indexOf("FROM t;") + 7 },
  ]);
});

// ---------------------------------------------------------------- texts

test("footer texts", () => {
  assert.equal(I.rowsFooter({ shown: 3, loaded: 3, more: false, total: null }), "All 3 rows shown");
  assert.equal(I.rowsFooter({ shown: 1, loaded: 1, more: false, total: null }), "1 row shown");
  assert.equal(I.rowsFooter({ shown: 0, loaded: 0, more: false, total: null }), "No rows");
  assert.equal(I.rowsFooter({ shown: 10, loaded: 42, more: false, total: null }), "Showing 10 of 42 rows — Open in results for more");
  assert.equal(I.rowsFooter({ shown: 10, loaded: 500, more: true, total: null }), "Showing 10 of 500+ rows — Open in results for more");
  assert.equal(I.rowsFooter({ shown: 10, loaded: 500, more: true, total: 12431 }), "Showing 10 of 12,431 rows — Open in results for more");
  assert.equal(I.rowsFooter({ shown: 10, loaded: 10, more: true, total: null }), "Showing 10 of 10+ rows — Open in results for more");
  assert.equal(I.rowsFooter({ shown: 7, loaded: 7, more: true, total: 7 }), "All 7 rows shown");
});

test("meta texts", () => {
  assert.equal(I.rowsMeta({ shown: 3, loaded: 3, more: false, total: null }, 14), "3 rows · 14 ms");
  assert.equal(I.rowsMeta({ shown: 1, loaded: 1, more: false, total: null }, 9.4), "1 row · 9 ms");
  assert.equal(I.rowsMeta({ shown: 10, loaded: 500, more: true, total: null }, 1204), "500+ rows · 1.20 s");
  assert.equal(I.rowsMeta({ shown: 10, loaded: 500, more: true, total: 12431 }, 30), "12,431 rows · 30 ms");
  assert.equal(I.okMeta("UPDATE orders SET status = 'paid' WHERE id = 1", 1, 5), "Updated 1 row");
  assert.equal(I.okMeta("  -- fix\n delete from t", 12, 5), "Deleted 12 rows");
  assert.equal(I.okMeta("INSERT INTO t VALUES (1), (2)", 2, 5), "Inserted 2 rows");
  assert.equal(I.okMeta("WITH x AS (SELECT 1) UPDATE t SET a = 1 FROM x", 3, 5), "Updated 3 rows");
  assert.equal(I.okMeta("CREATE TABLE t (a int)", null, 4), "Done · 4 ms");
  assert.equal(I.okMeta("UPDATE t SET a = 1", null, 4), "Done · 4 ms");
  assert.equal(I.okBody(3), "3 rows affected");
  assert.equal(I.okBody(1), "1 row affected");
  assert.equal(I.okBody(null), "Statement executed");
  assert.equal(I.errorMeta(6.2), "after 6 ms");
  assert.equal(I.errorMeta(null), "");
  assert.equal(I.fmtMs(999), "999 ms");
  assert.equal(I.fmtMs(2500), "2.50 s");
});

test("titles: the table read or changed, the command of a Redis / Kafka line", () => {
  assert.equal(I.inlineTitle("SELECT id, customer, total FROM orders\nWHERE status = 'paid' LIMIT 3"), "orders");
  assert.equal(I.inlineTitle("SELECT currency, count(*) FROM orders GROUP BY 1"), "orders");
  assert.equal(I.inlineTitle('select * from public."Order Items" oi join x on true'), "Order Items");
  assert.equal(I.inlineTitle("SELECT * FROM [dbo].[Customers]"), "Customers");
  assert.equal(I.inlineTitle("SELECT * FROM `shop`.`users`"), "users");
  assert.equal(I.inlineTitle("SELECT EXTRACT(YEAR FROM created_at) FROM events"), "events");
  assert.equal(I.inlineTitle("SELECT * FROM (SELECT 1) s"), "Result");
  assert.equal(I.inlineTitle("SELECT 1"), "Result");
  assert.equal(I.inlineTitle("-- from comments\nSELECT 'from x' AS a FROM t2"), "t2");
  assert.equal(I.inlineTitle("WITH c AS (SELECT * FROM a) SELECT * FROM c"), "c");
  assert.equal(I.inlineTitle("UPDATE orders SET statuss = 'paid' WHERE id = 1043"), "orders");
  assert.equal(I.inlineTitle("insert into shop.orders (id) values (1)"), "orders");
  assert.equal(I.inlineTitle("DELETE FROM sessions WHERE expired"), "sessions");
  assert.equal(I.inlineTitle("TABLE orders"), "orders");
  assert.equal(I.inlineTitle("CREATE TABLE t (a int)"), "Result");
  assert.equal(I.inlineTitle("SELECT * FROM generate_series(1, 3)"), "Result");
  assert.equal(I.inlineTitle("hgetall user:1", true), "HGETALL");
  assert.equal(I.inlineTitle("consume orders.v2 --latest --limit 20", true), "consume orders.v2");
  assert.equal(I.inlineTitle("   ", true), "Reply");
});

test("cells: column kinds like the main grid, labels", () => {
  assert.equal(I.columnKind("id", "int8"), "key");
  assert.equal(I.columnKind("customer_id", "int4"), "key");
  assert.equal(I.columnKind("total", "numeric"), "num");
  assert.equal(I.columnKind("created_at", "timestamptz"), "date");
  assert.equal(I.columnKind("paid", "bool"), "bool");
  assert.equal(I.columnKind("customer", "text"), "text");
  assert.equal(I.isNumericType("double precision"), true);
  assert.equal(I.cellLabel(null, "NULL"), "NULL");
  assert.equal(I.cellLabel(true, "NULL"), "true");
  assert.equal(I.cellLabel("a\nb\tc", "NULL"), "a b c");
  assert.equal(I.cellLabel("x".repeat(300), "NULL").length, 201);
});

test("settings / workspace values", () => {
  assert.equal(I.parseResultsMode("under"), "under");
  assert.equal(I.parseResultsMode("panel"), "panel");
  assert.equal(I.parseResultsMode("inline"), null);
  assert.equal(I.parseResultsMode(undefined), null);
  assert.ok(I.INLINE_ROW_CHOICES.includes(I.DEFAULT_INLINE_ROWS));
});

console.log(`inline results: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
