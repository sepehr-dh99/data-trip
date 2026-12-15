// Tests of the console capsule's pure logic (src/ui/capsuleFit.ts, board AG): middle / end ellipsis, the text width
// cache, and the plan that keeps the capsule on one line (what gives way, in which order).
// Run: node scripts/test-capsule.mjs   (Node >= 22.18; older Node 22: node --experimental-strip-types …)
import assert from "node:assert/strict";

const F = await import("../src/ui/capsuleFit.ts");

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

/** 7 px per character (a "…" is one character too). */
const m7 = (t) => Array.from(t).length * 7;

test("middleEllipsis keeps text that fits", () => {
  assert.equal(F.middleEllipsis("payments", 56, m7), "payments");
  assert.equal(F.middleEllipsis("", 10, m7), "");
});

test("middleEllipsis keeps both ends and fits the width", () => {
  const a = "asia32-payments-cluster-eu-west-1";
  const b = "asia32-payments-cluster-eu-west-2";
  for (const px of [140, 100, 70]) {
    const x = F.middleEllipsis(a, px, m7);
    assert.ok(m7(x) <= px, `${x} fits ${px}`);
    assert.ok(x.includes("…"));
    assert.ok(x.startsWith("asia"), x);
    assert.notEqual(F.middleEllipsis(b, px, m7), x, "two names that differ at the end stay distinguishable");
  }
  assert.ok(m7(F.middleEllipsis(a, 40, m7)) <= 40);
  assert.ok(F.middleEllipsis(a, 140, m7).endsWith("west-1"));
  assert.ok(F.middleEllipsis(b, 140, m7).endsWith("west-2"));
});

test("middleEllipsis uses the room it has (one more character would not fit)", () => {
  const t = "payments_reporting_2026_archive";
  for (const px of [100, 127, 150]) {
    const n = Array.from(F.middleEllipsis(t, px, m7)).length;
    assert.equal(n, Math.floor(px / 7));
  }
});

test("middleEllipsis: tiny room gives just the dots; never breaks a surrogate pair", () => {
  assert.equal(F.middleEllipsis("abcdef", 3, m7), "…");
  assert.equal(F.middleEllipsis("abcdef", 0, m7), "…");
  const x = F.middleEllipsis("🙂🙂🙂🙂🙂🙂🙂🙂", 40, m7);
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(x) && !/(?<![\ud800-\udbff])[\udc00-\udfff]/.test(x));
  assert.ok(m7(x) <= 40);
});

test("middleEllipsis: head gets the larger half", () => {
  assert.equal(F.middleEllipsis("0123456789", 8 * 7, m7), "0123…789");
});

test("endEllipsis cuts at the end", () => {
  assert.equal(F.endEllipsis("billing_reconciliation", 70, m7), "billing_r…");
  assert.equal(F.endEllipsis("public", 70, m7), "public");
  assert.equal(F.endEllipsis("abc", 0, m7), "…");
  assert.equal(F.endEllipsis("", 5, m7), "");
});

test("splitMiddle", () => {
  assert.equal(F.splitMiddle("abc", "abc"), null);
  assert.deepEqual(F.splitMiddle("ab…yz", "abcdefyz"), ["ab", "yz"]);
  assert.deepEqual(F.splitMiddle("ab…", "abcdef"), ["ab", ""]);
  assert.equal(F.splitMiddle("abc", "abcdef"), null);
});

test("cachedMeasure measures a text once and forgets everything past its limit", () => {
  let n = 0;
  const c = F.cachedMeasure((t) => (n++, t.length), 2);
  assert.equal(c("ab"), 2);
  assert.equal(c("ab"), 2);
  assert.equal(n, 1);
  c("cd");
  c("ef"); // limit reached: cache dropped
  c("ab");
  assert.equal(n, 4);
});

test("shrinkWidest narrows the widest first, down to the minimum", () => {
  assert.deepEqual(F.shrinkWidest([200, 100, 50], 40, 60), [140, 100, 50]);
  const r = F.shrinkWidest([200, 190, 50], 40, 40);
  assert.ok(Math.abs(r[0] - 175) < 0.01 && Math.abs(r[1] - 175) < 0.01 && r[2] === 50, String(r));
  assert.deepEqual(F.shrinkWidest([60, 50], 48, 100), [48, 48]);
  assert.deepEqual(F.shrinkWidest([100], 40, 0), [100]);
  assert.deepEqual(F.shrinkWidest([], 40, 10), []);
});

/** A model with a long-named console: 3 tabs, every control; natural width 2150 (the parts that never change included). */
function model(over = {}) {
  const base = {
    avail: 2150,
    natural: 2150,
    tab: { active: 260, title: 140, badge: 100, others: 220, more: 72 },
    place: 84,
    crumbs: [
      { id: "source", lead: 0, chrome: 50, text: 200, badgeOnly: 34 },
      { id: "db", lead: 7, chrome: 47, text: 200 },
      { id: "schema", lead: 7, chrome: 47, text: 150 },
    ],
    ctl: {
      goto: { w: 82, icon: 33 },
      file: { w: 59, icon: 38 },
      ai: { w: 108, icon: 38 },
      expl: { w: 75, icon: 38 },
      all: { w: 38, icon: 38 },
      fed: { w: 38, icon: 38 },
      tx: { w: 68, icon: 38 },
      res: { w: 236, icon: 38 },
    },
    aiKbd: 28,
    resLabel: 56,
    resShort: 70,
    ovf: 38,
    seps: 14,
  };
  return { ...base, ...over };
}
const plan = (avail, over) => F.planCapsule(model({ avail, ...over }));

test("nothing gives way while the line fits", () => {
  const p = plan(2150);
  assert.deepEqual(p.applied, []);
  assert.ok(p.fits && !p.overflow);
  assert.equal(p.width, 2150);
});

test("narrower room only adds steps (never undoes one), always in the fixed order, and stops at the first fit", () => {
  let prev = null;
  for (let avail = 2150; avail >= 300; avail -= 20) {
    const p = plan(avail);
    if (prev) for (const n of prev.applied) assert.ok(p.applied.includes(n), `${n} undone at ${avail}`);
    const idx = p.applied.map((n) => F.STEP_NAMES.indexOf(n));
    assert.deepEqual(idx, [...idx].sort((a, b) => a - b));
    if (p.fits) assert.ok(p.width <= avail + 0.001, `${p.width} > ${avail}`);
    prev = p;
  }
});

test("order: labels, icons, tabs, explain icon, then the Results switch folds first", () => {
  const p = plan(1700);
  assert.deepEqual(p.applied, ["labels", "icons", "tabs"]);
  assert.ok(p.state.noResLabel && p.state.shortRes && p.state.noPlace && p.state.noKbd);
  assert.ok(p.state.icon.file && p.state.icon.goto);
  const q = plan(1600);
  assert.ok(q.applied.includes("fold-results"));
  assert.deepEqual(q.folded, ["res"]);
  assert.ok(q.overflow);
  assert.ok(!q.state.fold.expl && !q.state.fold.all, "Run all / Explain fold later than the Results switch");
});

test("every fold keeps its control reachable: the folded ids are exactly the hidden ones", () => {
  const p = plan(1100);
  for (const id of ["res", "fed", "tx", "expl", "all"]) assert.equal(p.folded.includes(id), p.state.fold[id]);
  assert.ok(p.overflow);
});

test("names shrink (widest first) before the explain / run-all controls fold", () => {
  const p = plan(1400);
  assert.ok(p.applied.includes("names"));
  assert.ok(!p.applied.includes("fold-explain-all"));
  assert.ok(p.state.label.source < 200 && p.state.label.db < 200);
  assert.ok(p.state.label.schema <= 150);
});

test("tabs: others go behind +N more early, then into ⋯ when even that does not fit", () => {
  const a = plan(1700);
  assert.ok(a.state.tabsMin && !a.state.tabsFold);
  assert.ok(a.tabBudget >= 260 + 72 - 0.001, "the budget holds the active tab and the +N more button");
  const b = plan(950);
  assert.ok(b.state.tabsFold);
  assert.ok(b.overflow);
});

test("the breadcrumb collapses last: schema folds into the tooltip, then one pill", () => {
  const p = plan(900);
  assert.equal(p.state.crumb, "noschema");
  const q = plan(600);
  assert.equal(q.state.crumb, "single");
  assert.ok(q.applied.indexOf("no-schema") < q.applied.indexOf("one-pill"));
  assert.ok(q.state.label.db >= 70 && q.state.label.db <= 120);
  assert.equal(q.applied[q.applied.length - 1], "one-pill");
  const z = plan(450);
  assert.ok(z.state.tight && z.applied[z.applied.length - 1] === "tight");
  assert.ok(z.width < q.width);
});

test("last resort: even the narrowest state is reported (fits=false), never worse than the natural width", () => {
  const p = plan(200);
  assert.ok(!p.fits);
  assert.equal(p.state.crumb, "single");
  assert.ok(p.width < 2150);
});

test("a step that gains nothing is skipped (one tab: no +N more, tabs never fold)", () => {
  const p = plan(1400, { tab: { active: 260, title: 140, badge: 100, others: 0, more: 0 } });
  assert.ok(!p.applied.includes("tabs") && !p.applied.includes("fold-tabs"));
  assert.ok(!p.state.tabsFold);
});

test("missing controls (a Redis console has no Explain, Ask AI, Transaction) are not planned", () => {
  const m = model({ avail: 1000 });
  delete m.ctl.ai;
  delete m.ctl.expl;
  delete m.ctl.tx;
  const p = F.planCapsule(m);
  assert.ok(!p.folded.includes("expl") && !p.folded.includes("tx"));
});

test("the active tab's title and badge shorten (the badge goes last, for good below 30 px)", () => {
  const p = plan(1300);
  assert.ok(p.applied.includes("names"));
  const q = plan(900);
  assert.ok(q.state.tabTitle >= 100 || !Number.isFinite(q.state.tabTitle));
  const r = plan(700);
  assert.ok(r.state.tabTitle >= 64);
  assert.ok(r.state.tabBadge === 0 || r.state.tabBadge >= 30 || !Number.isFinite(r.state.tabBadge));
});

test("without a tab (empty window) the tab parts are zero and nothing breaks", () => {
  const p = plan(800, { natural: 1700, tab: { active: 0, title: 0, badge: 0, others: 0, more: 0 }, place: 0 });
  assert.ok(Number.isFinite(p.width) && p.tabBudget >= 0);
});

test("initialState: everything natural", () => {
  const s = F.initialState();
  assert.equal(s.crumb, "full");
  assert.equal(s.label.db, F.LABEL_CAP);
  assert.equal(F.LABEL_CAP, 200);
  assert.equal(F.ICON_W, 32);
});

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
