// Node tests of schema compare's pure UI module (board AA, src/ui/compareDiff.ts): the side-by-side line diff, the
// object tree, the tick rules of the migration list (a change ticks what it needs; unticking unticks what needs it)
// and the saved comparison profiles. The SQL (snapshot queries, canonical DDL, diff, migration script) is Rust:
// crates/datatrip-core/src/schema_*.rs and tests/sql_schema_compare.rs.
// Run: node scripts/test-compare.mjs   (Node ≥ 22.18)
import assert from "node:assert/strict";
import { register } from "node:module";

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

const D = await import("../src/ui/compareDiff.ts");
let n = 0;
const test = (name, fn) => {
  fn();
  n++;
};

test("inline highlights the changed middle", () => {
  const [l, r] = D.inline("amount numeric(12,2) NOT NULL,", "amount numeric(14,2) NOT NULL,");
  assert.deepEqual(l, [{ t: "amount numeric(1", hl: false }, { t: "2", hl: true }, { t: ",2) NOT NULL,", hl: false }]);
  assert.deepEqual(r[1], { t: "4", hl: true });
  assert.deepEqual(D.inline("same", "same"), [[{ t: "same", hl: false }], [{ t: "same", hl: false }]]);
});

test("line diff pairs changes and keeps equal lines", () => {
  const a = ["CREATE TABLE t (", "    a int,", "    b text NOT NULL,", "    c int", ");"];
  const b = ["CREATE TABLE t (", "    a int,", "    b text,", ");", "CREATE INDEX x"];
  const rows = D.lineDiff(a, b);
  assert.deepEqual(
    rows.map((r) => r.kind),
    ["=", "=", "~", "l", "=", "r"],
  );
  assert.equal(rows[2].ln, 3);
  assert.equal(rows[2].rn, 3);
  assert.ok(rows[2].l.some((s) => s.hl));
  assert.equal(rows[3].rn, 0);
  assert.equal(rows[5].ln, 0);
  assert.deepEqual(D.lineDiff([], []), []);
  assert.deepEqual(
    D.lineDiff(["x"], []).map((r) => r.kind),
    ["l"],
  );
});

const obj = (id, kind, status, extra = {}) => ({ id, kind, name: id, table: null, status, source: [], target: [], details: [], ...extra });

test("tree groups by kind, filters, and shows equal objects on request", () => {
  const objs = [obj("refunds", "table", "different"), obj("links", "table", "source"), obj("events", "table", "target"), obj("payments", "table", "equal"), obj("v", "view", "different"), obj("f()", "function", "equal"), obj("t", "trigger", "source", { table: "refunds" })];
  assert.deepEqual(D.counts(objs), { all: 5, source: 2, target: 1, different: 2, equal: 2 });
  const all = D.tree(objs, "all", "", false);
  assert.deepEqual(
    all.map((g) => [g.label, g.objects.length]),
    [
      ["Tables", 3],
      ["Views", 1],
      ["Triggers", 1],
    ],
  );
  const eq = D.tree(objs, "all", "", true);
  assert.equal(eq.find((g) => g.kind === "function").equal, 1);
  assert.equal(D.tree(objs, "source", "", true).flatMap((g) => g.objects).length, 2);
  assert.deepEqual(
    D.tree(objs, "all", "REF", false).flatMap((g) => g.objects.map((o) => o.id)),
    ["refunds", "t"],
  );
  assert.deepEqual(D.tree(objs, "target", "zzz", false), []);
  assert.equal(D.statusText("source", "Stage", "Prod"), "only in Stage");
  assert.equal(D.statusText("target", "Stage", "Prod"), "only in Prod");
  assert.equal(D.statusText("different", "S", "P"), "different");
  assert.equal(D.statusText("equal", "S", "P"), "equal");
});

const ch = (id, risk, requires = [], unsupported = null) => ({ id, object: "o", glyph: "~", label: "L " + id, risk, note: null, requires, unsupported });

test("ticking pulls in requirements; unticking drops dependents", () => {
  const changes = [ch("dropview", 1), ch("dropcol", 2, ["dropview"]), ch("trg", 0, ["fn"]), ch("fn", 0), ch("x", 0, [], "can't"), ch("y", 0, ["x"])];
  let t = D.setTick(changes, new Set(["fn", "trg"]), "dropcol", true);
  assert.deepEqual([...t].sort(), ["dropcol", "dropview", "fn", "trg"]);
  t = D.setTick(changes, t, "dropview", false);
  assert.deepEqual([...t].sort(), ["fn", "trg"]);
  t = D.setTick(changes, t, "fn", false);
  assert.deepEqual([...t], []);
  // unsupported never ticks, its dependent ticks alone (the backend leaves it out)
  t = D.setTick(changes, new Set(), "y", true);
  assert.deepEqual([...t], ["y"]);
  assert.deepEqual([...D.setTick(changes, new Set(), "x", true)], []);
  assert.deepEqual([...D.setTick(changes, new Set(["fn"]), "fn", true)], ["fn"]);
  assert.deepEqual([...D.setTick(changes, new Set(), "nope", false)], []);
  assert.equal(D.requiresText(changes, changes[1]), "Ticked together with: L dropview");
  assert.equal(D.requiresText(changes, changes[0]), "");
});

test("profiles parse defensively and describe their last run", () => {
  const p = { id: "a", name: "Stage → Prod", source: { connId: "s", database: null, schema: "public" }, target: { connId: "t", database: "db", schema: "public" }, options: null, palette: true, lastAt: null, lastCount: null };
  assert.deepEqual(D.parseProfiles(JSON.stringify([p, { id: 1 }, null, { id: "b", name: "x", source: {}, target: p.target }])), [p]);
  assert.deepEqual(D.parseProfiles(null), []);
  assert.deepEqual(D.parseProfiles("{"), []);
  assert.deepEqual(D.parseProfiles('{"a":1}'), []);
  assert.equal(D.lastRunText(p, Date.now()), "Not run yet");
  const now = new Date(2026, 11, 8, 15, 0).getTime();
  assert.equal(D.lastRunText({ ...p, lastAt: new Date(2026, 11, 8, 14, 32).getTime(), lastCount: 12 }, now), "Last run 14:32 · 12 differences");
  assert.equal(D.lastRunText({ ...p, lastAt: new Date(2026, 11, 2, 9, 0).getTime(), lastCount: 0 }, now), "Dec 2 · schemas match");
  assert.equal(D.lastRunText({ ...p, lastAt: now, lastCount: 1 }, now), "Last run 15:00 · 1 difference");
});

console.log(`test-compare: ${n} tests passed`);
