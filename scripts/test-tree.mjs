// Node tests of the explorer tree's pure logic (board AF; CONTRACT.md "v0.26 — explorer tree"): the click / key state
// machine, the pinned ancestor header, indent-guide runs and row-estimate labels (src/ui/treeModel.ts).
// Run: node scripts/test-tree.mjs   (Node ≥ 22.18)
import assert from "node:assert/strict";

const M = await import("../src/ui/treeModel.ts");
const RV = await import("../src/ui/treeReveal.ts");

let failed = 0;
let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    console.error(`✕ ${name}\n  ${String(e.stack || e.message).split("\n").slice(0, 6).join("\n  ")}`);
  }
}

// ---------------------------------------------------------------- click state machine

const ctx = (o) => ({ expandable: true, selectOnly: false, onTwisty: false, detail: 1, ...o });

test("containers keep click-to-toggle; the second click of a double-click is ignored", () => {
  assert.equal(M.clickAction(ctx({})), "toggle");
  assert.equal(M.clickAction(ctx({ detail: 2 })), "none");
  assert.equal(M.clickAction(ctx({ detail: 3 })), "none");
});

test("tables select on click, whatever the click count (no flicker on a double-click)", () => {
  assert.equal(M.clickAction(ctx({ selectOnly: true })), "select");
  assert.equal(M.clickAction(ctx({ selectOnly: true, detail: 2 })), "select");
});

test("the chevron always toggles; leaves only select", () => {
  assert.equal(M.clickAction(ctx({ selectOnly: true, onTwisty: true })), "toggle");
  assert.equal(M.clickAction(ctx({ onTwisty: true })), "toggle");
  assert.equal(M.clickAction(ctx({ onTwisty: true, detail: 2 })), "toggle");
  assert.equal(M.clickAction(ctx({ expandable: false })), "select");
  assert.equal(M.clickAction(ctx({ expandable: false, onTwisty: true })), "select");
});

// ---------------------------------------------------------------- keys

const nav = (o) => ({ idx: 3, count: 10, expandable: true, open: false, parent: 1, child: 4, ...o });

test("arrows move the selection and clamp at both ends", () => {
  assert.deepEqual(M.navCommand("ArrowDown", nav({})), { cmd: "select", idx: 4 });
  assert.deepEqual(M.navCommand("ArrowDown", nav({ idx: 9 })), { cmd: "select", idx: 9 });
  assert.deepEqual(M.navCommand("ArrowUp", nav({})), { cmd: "select", idx: 2 });
  assert.deepEqual(M.navCommand("ArrowUp", nav({ idx: 0 })), { cmd: "select", idx: 0 });
});

test("→ expands a closed row, then selects its first child; nothing on a leaf", () => {
  assert.deepEqual(M.navCommand("ArrowRight", nav({})), { cmd: "toggle" });
  assert.deepEqual(M.navCommand("ArrowRight", nav({ open: true })), { cmd: "select", idx: 4 });
  assert.deepEqual(M.navCommand("ArrowRight", nav({ open: true, child: -1 })), { cmd: "none" });
  assert.deepEqual(M.navCommand("ArrowRight", nav({ expandable: false })), { cmd: "none" });
});

test("← collapses an open row, else selects the parent; nothing on a root", () => {
  assert.deepEqual(M.navCommand("ArrowLeft", nav({ open: true })), { cmd: "toggle" });
  assert.deepEqual(M.navCommand("ArrowLeft", nav({})), { cmd: "select", idx: 1 });
  assert.deepEqual(M.navCommand("ArrowLeft", nav({ expandable: false })), { cmd: "select", idx: 1 });
  assert.deepEqual(M.navCommand("ArrowLeft", nav({ parent: -1 })), { cmd: "none" });
});

test("↵ activates", () => {
  assert.deepEqual(M.navCommand("Enter", nav({})), { cmd: "activate" });
});

// ---------------------------------------------------------------- structure

// source(0) db(1) schema(2) Tables(3) t1(4) c1(5) c2(6) t2(7) Views(8) | source2(9)
const rows = [0, 1, 2, 3, 4, 5, 5, 4, 3, 0].map((depth) => ({ depth }));

test("parentIndexes / ancestorsOf", () => {
  const p = M.parentIndexes(rows);
  assert.deepEqual([...p], [-1, 0, 1, 2, 3, 4, 4, 3, 2, -1]);
  assert.deepEqual(M.ancestorsOf(p, 5), [0, 1, 2, 3, 4]);
  assert.deepEqual(M.ancestorsOf(p, 0), []);
  assert.deepEqual(M.ancestorsOf(p, 9), []);
});

test("activeRun: the selected row's siblings and their descendants", () => {
  assert.equal(M.activeRun(rows, 0), null);
  assert.equal(M.activeRun(rows, -1), null);
  assert.deepEqual(M.activeRun(rows, 4), { lvl: 3, a: 3, b: 7 });
  assert.deepEqual(M.activeRun(rows, 5), { lvl: 4, a: 4, b: 6 });
  assert.deepEqual(M.activeRun(rows, 8), { lvl: 2, a: 2, b: 8 });
});

test("guideX: centre of the ancestor's chevron, both densities", () => {
  assert.deepEqual([0, 1, 2].map((l) => M.guideX(l, true)), [6, 18, 30]);
  assert.deepEqual([0, 1, 2].map((l) => M.guideX(l, false)), [7, 23, 37]);
});

// ---------------------------------------------------------------- pinned header

test("pinLayout: up to three as they are; more → first, the middle as one path line, nearest parent", () => {
  assert.deepEqual(M.pinLayout([]), []);
  assert.deepEqual(M.pinLayout([0, 1, 2]), [{ row: 0 }, { row: 1 }, { row: 2 }]);
  assert.deepEqual(M.pinLayout([0, 1, 2, 3, 4]), [{ row: 0 }, { path: [1, 2, 3] }, { row: 4 }]);
  assert.deepEqual(M.pinLayout([0, 1, 2, 3]), [{ row: 0 }, { path: [1, 2] }, { row: 3 }]);
});

// A long list: source(0) db(1) schema(2) Tables(3), then 40 tables of 3 columns each.
function bigTree() {
  const r = [0, 1, 2, 3].map((depth) => ({ depth }));
  const kinds = ["folder", "src", "db", "schema"]; // index 0 pretends to be a user folder
  for (let t = 0; t < 40; t++) {
    r.push({ depth: 4 }, { depth: 5 }, { depth: 5 }, { depth: 5 });
    kinds.push("t", "c", "c", "c");
  }
  return { r, kinds };
}

test("pinnedHeader: none at the top, none while nothing scrolled out, then the ancestors", () => {
  const { r, kinds } = bigTree();
  const p = M.parentIndexes(r);
  const skip = (i) => kinds[i] === "folder";
  assert.deepEqual(M.pinnedHeader(p, r.length, 0, 22, skip), []);
  // scrolled to a column deep in the list: db, schema, Tables (the folder never pins), then the table
  const out = M.pinnedHeader(p, r.length, 30 * 22, 22, skip);
  const rowsOf = (l) => l.map((x) => ("row" in x ? x.row : x.path));
  assert.ok(out.length >= 1 && out.length <= 3);
  assert.deepEqual(rowsOf(out)[0], 1);
  assert.equal(out.some((x) => "row" in x && x.row === 0), false);
  // the last pinned row is the nearest ancestor of the row shown under the header
  const last = out[out.length - 1];
  const below = Math.floor((30 * 22) / 22) + out.length;
  assert.equal(last.row, p[below]);
});

test("pinnedHeader: a folder-only chain pins nothing; bounds are safe", () => {
  const r = [{ depth: 0 }, { depth: 1 }, { depth: 1 }, { depth: 1 }, { depth: 1 }];
  const p = M.parentIndexes(r);
  assert.deepEqual(M.pinnedHeader(p, r.length, 44, 22, () => true), []);
  assert.deepEqual(M.pinnedHeader(p, 0, 100, 22, () => false), []);
  assert.doesNotThrow(() => M.pinnedHeader(p, r.length, 9999, 22, () => false));
  assert.equal(M.pinHeight([{ row: 1 }, { path: [2] }]), 2);
});

test("pinnedHeader never exceeds three rows however deep the tree is", () => {
  const r = Array.from({ length: 12 }, (_, i) => ({ depth: i })).concat(Array.from({ length: 30 }, () => ({ depth: 12 })));
  const p = M.parentIndexes(r);
  const out = M.pinnedHeader(p, r.length, 20 * 22, 22, () => false);
  assert.equal(out.length, 3);
  assert.ok("path" in out[1]);
});

// ---------------------------------------------------------------- labels

test("formatRowEstimate", () => {
  const f = M.formatRowEstimate;
  assert.deepEqual(
    [83_000_000, 118_000, 9_800_000, 8_400, 2_100_000, 310_000_000, 410_000, 1_200_000, 18_000, 950, 0].map(f),
    ["~83M", "~118k", "~9.8M", "~8.4k", "~2.1M", "~310M", "~410k", "~1.2M", "~18k", "~950", "~0"],
  );
  assert.equal(f(999_600), "~1M");
  assert.equal(f(1000), "~1k");
  assert.equal(f(2_500_000_000), "~2.5B");
  assert.equal(f(4_000_000_000_000), "~4T");
  assert.deepEqual([null, undefined, -1, NaN, Infinity].map(f), ["", "", "", "", ""]);
});

test("shortVersion", () => {
  assert.equal(M.shortVersion("PostgreSQL", "PostgreSQL 16.2 (Debian 16.2-1) on x86_64"), "PostgreSQL 16.2");
  assert.equal(M.shortVersion("MySQL", "8.4.0-log"), "MySQL 8.4.0");
  assert.equal(M.shortVersion("SQLite", "3.46.1"), "SQLite 3.46.1");
  assert.equal(M.shortVersion("Kafka", "Kafka 3.7"), "Kafka 3.7");
  assert.equal(M.shortVersion("Redis", ""), "");
  assert.equal(M.shortVersion("Redis", "unknown"), "");
});

test("planReveal: keys to open and the table row to select", () => {
  const sc = (name, tables) => ({ name, tables: tables.map(([n, kind]) => ({ name: n, kind })), routines: [], sequences: [] });
  const schemas = [sc("public", [["orders", "table"], ["v", "view"], ["mv", "materialized"]]), sc("billing", [["x", "table"]])];
  const t = (table, schema = "public") => ({ connId: "c1", database: "db", schema, table });
  assert.deepEqual(RV.planReveal(t("orders"), schemas, false), { ok: true, keys: ["c:c1", "d:c1:db", "s:c1:db:public", "f:c1:db:public:tables"], want: "t:c1:db:public:orders" });
  assert.equal(RV.planReveal(t("v"), schemas, false).keys[3], "f:c1:db:public:views");
  assert.equal(RV.planReveal(t("mv"), schemas, false).keys[3], "f:c1:db:public:mviews");
  assert.equal(RV.planReveal(t("x", "billing"), schemas, false).want, "t:c1:db:billing:x");
  assert.deepEqual(RV.planReveal(t("orders", null), [schemas[0]], true), { ok: true, keys: ["c:c1", "d:c1:db", "f:c1:db:public:tables"], want: "t:c1:db:public:orders" });
  assert.deepEqual(RV.planReveal(t("nope"), schemas, false), { ok: false, reason: "not-in-tree" });
  assert.deepEqual(RV.planReveal(t("orders", "missing"), schemas, false), { ok: false, reason: "not-in-tree" });
});


// ------------------------------------------------------------------ separator rows (owner report: lines stuck to rows)

test("rowTops / rowAtOffset: separator rows are SEP_GAP taller, every offset maps back to its row", () => {
  const sep = (i) => i === 2 || i === 5;
  const tops = M.rowTops(7, 22, M.SEP_GAP, sep);
  assert.equal(M.SEP_GAP, 12);
  assert.deepEqual(tops, [0, 22, 44, 78, 100, 122, 156, 178]);
  assert.equal(M.rowAtOffset(tops, -5), 0);
  assert.equal(M.rowAtOffset(tops, 0), 0);
  assert.equal(M.rowAtOffset(tops, 21.9), 0);
  assert.equal(M.rowAtOffset(tops, 44), 2);
  assert.equal(M.rowAtOffset(tops, 77), 2);
  assert.equal(M.rowAtOffset(tops, 78), 3);
  assert.equal(M.rowAtOffset(tops, 177), 6);
  assert.equal(M.rowAtOffset(tops, 10_000), 6);
  assert.equal(M.rowAtOffset([0], 50), 0);
  for (let i = 0; i < 7; i++) assert.equal(M.rowAtOffset(tops, tops[i]), i);
});

test("separatorRows: top-level folders after the first row, and the first top-level row after a folder's block", () => {
  const r = (depth, folder = false) => ({ depth, folder });
  // folder A (+2 children), folder B (+1 child), ungrouped X (+1 child), ungrouped Y, folder C
  const rows = [r(0, true), r(1), r(2), r(0, true), r(1), r(0), r(1), r(0), r(0, true)];
  assert.deepEqual(M.separatorRows(rows), [false, false, false, true, false, true, false, false, true]);
  // ungrouped rows first: no line between them, a line before the first folder
  assert.deepEqual(M.separatorRows([r(0), r(1), r(0), r(0, true)]), [false, false, false, true]);
  assert.deepEqual(M.separatorRows([]), []);
});

test("pinnedHeader: takes the first visible row from the variable offsets when given", () => {
  // 0 data source › 1 database › 2..40 tables
  const parents = new Int32Array(41).fill(1);
  parents[0] = -1;
  parents[1] = 0;
  const fixed = M.pinnedHeader(parents, 41, 10 * 22, 22, () => false);
  const shifted = M.pinnedHeader(parents, 41, 10 * 22, 22, () => false, () => 0);
  assert.notDeepEqual(fixed, []);
  assert.deepEqual(shifted, []);
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
