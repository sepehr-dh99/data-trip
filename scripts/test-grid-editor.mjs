// Node tests of the v0.20 grid and gutter fixes (CONTRACT.md "v0.20 — grid and gutter fixes"):
// result-grid selection painting / copy / double-click / row element reuse (src/ui/gridSelection.ts), the SQL
// splitter's content start, MySQL `#` comments and incremental re-split (src/sqlsplit.ts), and the run gutter ▶
// placement (src/ui/runGutter.ts).
// Run: node scripts/test-grid-editor.mjs   (Node ≥ 22.18; older Node 22: node --experimental-strip-types …)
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

const G = await import("../src/ui/gridSelection.ts");
const S = await import("../src/sqlsplit.ts");
const R = await import("../src/ui/runGutter.ts");
const E = await import("../src/ui/rowEdits.ts");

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

// ---------------------------------------------------------------- bug 3: selection painting matches the selection

/** Paints a whole grid (rows × cols) as text: B = band row, h = row hint, cells: # sel, @ cur, * sel+cur, . none. */
function paint(anchor, head, rows, cols) {
  const sel = G.selRect(anchor, head);
  const out = [];
  for (let i = 0; i < rows; i++) {
    const rp = G.rowPaint(sel, i, cols);
    let line = rp.band ? "B" : rp.hint ? "h" : " ";
    line += "|";
    for (let c = 0; c < cols; c++) {
      const cp = rp.band || rp.hint ? G.cellPaint(sel, head, i, c, cols) : { sel: false, cur: false };
      line += cp.sel && cp.cur ? "*" : cp.sel ? "#" : cp.cur ? "@" : ".";
    }
    out.push(line);
  }
  return out.join("\n");
}

test("single cell: only the cell's ring and the row number — no whole-row band", () => {
  assert.equal(paint({ r: 1, c: 2 }, { r: 1, c: 2 }, 3, 4), [" |....", "h|..@.", " |...."].join("\n"));
  const rp = G.rowPaint(G.selRect({ r: 1, c: 2 }, { r: 1, c: 2 }), 1, 4);
  assert.equal(G.rowClass(false, false, rp), "g-row rowhint");
});

test("one column across several rows (the reported case): only that column's cells, rows not painted", () => {
  // click (0,1), shift-click (3,1)
  assert.equal(paint({ r: 0, c: 1 }, { r: 3, c: 1 }, 5, 4), ["h|.#..", "h|.#..", "h|.#..", "h|.*..", " |...."].join("\n"));
  for (let i = 0; i <= 3; i++) {
    const cls = G.rowClass(false, false, G.rowPaint(G.selRect({ r: 0, c: 1 }, { r: 3, c: 1 }), i, 4));
    assert.ok(!/rowsel/.test(cls), cls);
  }
});

test("rectangular cell range (drag up-left): exactly the rectangle", () => {
  assert.equal(paint({ r: 3, c: 2 }, { r: 1, c: 1 }, 5, 4), [" |....", "h|.*#.", "h|.##.", "h|.##.", " |...."].join("\n"));
});

test("whole rows via the row numbers (c 0 → last): band with rounded ends, cells not double-tinted", () => {
  assert.equal(paint({ r: 1, c: 0 }, { r: 2, c: 3 }, 4, 4), [" |....", "B|....", "B|...@", " |...."].join("\n"));
  const sel = G.selRect({ r: 1, c: 0 }, { r: 2, c: 3 });
  assert.equal(G.rowClass(false, false, G.rowPaint(sel, 1, 4)), "g-row rowsel r0");
  assert.equal(G.rowClass(false, false, G.rowPaint(sel, 2, 4)), "g-row rowsel r1");
  assert.equal(G.rowClass(true, false, G.rowPaint(sel, 1, 4)), "g-row new rowsel r0");
  assert.equal(G.rowClass(false, true, G.rowPaint(G.selRect({ r: 1, c: 0 }, { r: 1, c: 3 }), 1, 4)), "g-row del rowsel r0 r1");
});

test("select all (⌘A) paints whole rows; a single-column result's cell is its whole row", () => {
  assert.equal(paint({ r: 0, c: 0 }, { r: 2, c: 2 }, 3, 3), ["B|...", "B|...", "B|..@"].join("\n"));
  assert.equal(paint({ r: 1, c: 0 }, { r: 1, c: 0 }, 3, 1), [" |.", "B|@", " |."].join("\n"));
});

test("no selection paints nothing", () => {
  assert.equal(paint(null, null, 2, 2), [" |..", " |.."].join("\n"));
  assert.equal(G.rowClass(false, false, G.rowPaint(null, 0, 2)), "g-row");
});

test("keyboard: Shift+arrows grow a cell range from the anchor; arrows collapse it", () => {
  let st = { anchor: { r: 0, c: 1 }, head: { r: 0, c: 1 } };
  const key = (dr, dc, shift) => (st = G.moveSelection(st.anchor, st.head, dr, dc, shift, 10, 4));
  key(1, 0, true);
  key(1, 0, true);
  assert.deepEqual(st, { anchor: { r: 0, c: 1 }, head: { r: 2, c: 1 } });
  assert.equal(paint(st.anchor, st.head, 4, 4), ["h|.#..", "h|.#..", "h|.*..", " |...."].join("\n"));
  key(0, 1, true);
  assert.equal(paint(st.anchor, st.head, 4, 4), ["h|.##.", "h|.##.", "h|.#*.", " |...."].join("\n"));
  key(1, 0, false);
  assert.deepEqual(st, { anchor: { r: 3, c: 2 }, head: { r: 3, c: 2 } });
  // clamped; Home / End use ±1e9
  key(1e9, 1e9, true);
  assert.deepEqual(st.head, { r: 9, c: 3 });
  assert.deepEqual(G.moveSelection(null, null, 1, 0, true, 5, 3), { anchor: { r: 1, c: 0 }, head: { r: 1, c: 0 } });
  // row-number selection extended with Shift+Down stays a whole-row band; Shift+Left turns it into cells
  st = { anchor: { r: 0, c: 0 }, head: { r: 0, c: 3 } };
  key(1, 0, true);
  assert.equal(paint(st.anchor, st.head, 3, 4), ["B|....", "B|...@", " |...."].join("\n"));
  key(0, -1, true);
  assert.equal(paint(st.anchor, st.head, 3, 4), ["h|###.", "h|##*.", " |...."].join("\n"));
});

test("hibernation: the anchor / head of viewState() give the same painting after restoreView", () => {
  const view = { anchor: { r: 4, c: 2 }, head: { r: 1, c: 2 } };
  const restored = JSON.parse(JSON.stringify(view));
  assert.equal(paint(restored.anchor, restored.head, 6, 5), paint(view.anchor, view.head, 6, 5));
  assert.ok(paint(restored.anchor, restored.head, 6, 5).includes("h|..#.."));
});

test("copy: a column range across rows copies only those columns, tab-separated, header optional", () => {
  const cols = ["id", "name", "note", "total"];
  const data = [
    [1, "ann", "a\tb", 10],
    [2, "bob", null, 20],
    [3, 'c"d', "x\ny", 30],
  ];
  const order = [2, 0, 1]; // display order (sorted / filtered)
  const cell = (r, c) => data[order[r]][c];
  const sel = G.selRect({ r: 0, c: 1 }, { r: 2, c: 2 });
  assert.equal(G.selectionTsv(sel, cols, cell, false), ['"c""d"\t"x\ny"', 'ann\t"a\tb"', "bob\t"].join("\n"));
  assert.equal(G.selectionTsv(sel, cols, cell, true), ['name\tnote', '"c""d"\t"x\ny"', 'ann\t"a\tb"', "bob\t"].join("\n"));
  // one column, several rows: one value per line
  assert.equal(G.selectionTsv(G.selRect({ r: 0, c: 3 }, { r: 2, c: 3 }), cols, cell, false), "30\n10\n20");
  // the copied cells are exactly the painted ones
  const painted = paint({ r: 0, c: 3 }, { r: 2, c: 3 }, 3, 4).split("\n").map((l) => [...l.slice(2)].map((ch, c) => (ch !== "." ? c : -1)).filter((c) => c >= 0));
  assert.deepEqual(painted, [[3], [3], [3]]);
});

// ---------------------------------------------------------------- bug 5: double-click starts editing on the first try

test("double-click decision on the second press", () => {
  assert.equal(G.doubleClickAction(2, { r: 0, c: 1 }, false), "edit");
  assert.equal(G.doubleClickAction(2, { r: 0, c: 1 }, true), "viewer");
  assert.equal(G.doubleClickAction(1, { r: 0, c: 1 }, false), "none");
  assert.equal(G.doubleClickAction(3, { r: 0, c: 1 }, false), "none");
  assert.equal(G.doubleClickAction(2, { r: 0, c: -1 }, false), "none", "row number");
  assert.equal(G.doubleClickAction(2, null, false), "none", "outside the rows");
});

/** The grid's row-element bookkeeping (render() in grid.ts): window diff + LIFO pool. Returns display row → element. */
function renderRows(state, first, last) {
  const { release, need } = G.windowDiff(state.active.keys(), first, last);
  for (const i of release) {
    state.pool.push(state.active.get(i));
    state.active.delete(i);
  }
  for (const i of need) state.active.set(i, state.pool.pop() ?? { id: state.next++ });
  return new Map(state.active);
}

test("row elements stay put across re-renders (selection change, edit, Enter) — the double-clicked node survives", () => {
  const st = { active: new Map(), pool: [], next: 0 };
  const before = renderRows(st, 0, 20);
  // first press: selection changes → render; second press → render again: same window
  const after1 = renderRows(st, 0, 20);
  const after2 = renderRows(st, 0, 20);
  for (let i = 0; i <= 20; i++) {
    assert.equal(after1.get(i), before.get(i), `row ${i} after the first press`);
    assert.equal(after2.get(i), before.get(i), `row ${i} after the second press`);
  }
  assert.equal(st.next, 21, "no new elements");
});

test("scrolling recycles only the rows that left the window", () => {
  const st = { active: new Map(), pool: [], next: 0 };
  const a = renderRows(st, 0, 20);
  const b = renderRows(st, 5, 25);
  for (let i = 5; i <= 20; i++) assert.equal(b.get(i), a.get(i));
  assert.deepEqual([...b.keys()].sort((x, y) => x - y), Array.from({ length: 21 }, (_, k) => k + 5));
  assert.equal(st.next, 21, "rows 21–25 reuse the elements of rows 0–4");
  assert.deepEqual(G.windowDiff([3, 4, 5], 4, 6), { release: [3], need: [6] });
  // the window shrinks (filter): rows past the end are released
  assert.deepEqual(G.windowDiff([0, 1, 2, 3], 0, 1), { release: [2, 3], need: [] });
  assert.deepEqual(G.windowDiff([0, 1], 0, -1), { release: [0, 1], need: [] });
});

// ---------------------------------------------------------------- splitter: content start, `#` comments, re-split

test("contentStart skips leading comments; terminated", () => {
  const sql = "-- head\nSELECT 1; /* x */ SELECT 2 -- tail\n;\n  -- only a comment";
  const st = S.splitStatements(sql);
  assert.equal(st.length, 2);
  assert.equal(st[0].start, 0);
  assert.equal(st[0].contentStart, sql.indexOf("SELECT 1"));
  assert.equal(st[0].terminated, true);
  assert.equal(st[1].start, sql.indexOf("/* x */"));
  assert.equal(st[1].contentStart, sql.indexOf("SELECT 2"));
  assert.equal(st[1].terminated, true);
  const last = S.splitStatements("SELECT 1;\nSELECT 2  ");
  assert.equal(last[1].terminated, false);
  assert.equal(last[1].text, "SELECT 2");
});

test("semicolons in strings, quoted names, comments and dollar bodies don't split", () => {
  const pg = "SELECT 'a;b', \"c;d\" -- e;f\n/* g; /* h; */ i; */ FROM t;\nDO $$ BEGIN PERFORM 1; END $$;\nSELECT E'it\\'s;';";
  assert.deepEqual(S.splitStatements(pg, { brackets: false, dollarQuotes: true }).map((s) => s.text.slice(0, 9)), ["SELECT 'a", "DO $$ BEG", "SELECT E'"]);
  const ms = "SELECT [a;b] FROM t; SELECT 'x'';y'";
  assert.equal(S.splitStatements(ms).length, 2);
});

test("MySQL: # starts a line comment (a ; or ' in it no longer splits / opens a string)", () => {
  const my = { brackets: false, dollarQuotes: false, backslashEscapes: true, hashComments: true };
  const sql = "SELECT a # don't; stop here\nFROM t;\nSELECT 'x\\';y';";
  const st = S.splitStatements(sql, my);
  assert.deepEqual(st.map((s) => s.text.split("\n")[0]), ["SELECT a # don't; stop here", "SELECT 'x\\';y'"]);
  // without the option (other dialects) # is not a comment
  assert.equal(S.splitStatements("SELECT a # b; c", {}).length, 2);
});

/** Applies `[from, to, insert]` to text, returns the new text and the SplitChange. */
function edit(text, from, to, insert) {
  return { text: text.slice(0, from) + insert + text.slice(to), ch: { fromA: from, toA: to, fromB: from, toB: from + insert.length } };
}

const OPTS = [
  ["postgres", { brackets: false, dollarQuotes: true }],
  ["mysql", { brackets: false, dollarQuotes: false, backslashEscapes: true, hashComments: true }],
  ["mssql", { brackets: true, dollarQuotes: false }],
];

test("resplitStatements = splitStatements after random edits (incl. quotes, comments, ;, dollar bodies, pastes)", () => {
  let seed = 12345;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const pieces = [";", "'", '"', "--", "\n", "/*", "*/", "$$", "$a$", "#", "[", "]", " ", "x", "SELECT 1", "E'", "\\", "-- c;\n", "SELECT 'a;b';\nSELECT 2;\n", "\n\n", "`"];
  const base = "-- head\nSELECT a, b\nFROM t\nWHERE x = 'p;q';\n\nSELECT 2; -- tail\n/* block; */\nUPDATE t\n  SET a = 1\n WHERE id = 3;\nDO $$ BEGIN PERFORM 1; END $$;\n";
  for (const [name, opts] of OPTS) {
    let text = base.repeat(3);
    let prev = S.splitStatements(text, opts);
    for (let k = 0; k < 1500; k++) {
      const from = rnd(text.length + 1);
      const del = rnd(4) === 0 ? rnd(Math.min(30, text.length - from) + 1) : 0;
      const ins = rnd(3) === 0 ? "" : pieces[rnd(pieces.length)];
      const e = edit(text, from, from + del, ins);
      const next = S.resplitStatements(prev, e.text, e.ch, opts);
      const full = S.splitStatements(e.text, opts);
      assert.deepEqual(next, full, `${name} edit #${k} at ${from} (-${del} +${JSON.stringify(ins)})`);
      text = e.text;
      prev = next;
      if (text.length > 6000) {
        text = base;
        prev = S.splitStatements(text, opts);
      }
    }
  }
});

test("resplit: undo (the reverse edit) gives back the original split", () => {
  const opts = OPTS[0][1];
  const t0 = "SELECT 1;\nSELECT 'a\nb';\nSELECT 3;";
  const s0 = S.splitStatements(t0, opts);
  const e1 = edit(t0, 10, 10, "'"); // unbalanced quote swallows the rest
  const s1 = S.resplitStatements(s0, e1.text, e1.ch, opts);
  assert.deepEqual(s1, S.splitStatements(e1.text, opts));
  const e2 = edit(e1.text, 10, 11, ""); // undo
  assert.deepEqual(S.resplitStatements(s1, e2.text, e2.ch, opts), s0);
});

test("resplit is incremental on a large script (an edit in the middle doesn't rescan everything)", () => {
  const opts = OPTS[0][1];
  const one = "SELECT o.id, o.total, o.created_at\nFROM shop.public.orders o\nWHERE o.status = 'paid' -- note; x\n  AND o.created_at > now() - INTERVAL '7 days';\n\n";
  let text = one.repeat(20000); // ≈ 2.6 MB, 20 000 statements
  let prev = S.splitStatements(text, opts);
  assert.equal(prev.length, 20000);
  const N = 200;
  let tInc = 0;
  let tFull = 0;
  for (let k = 0; k < N; k++) {
    const at = Math.floor(text.length / 2) + k * 7;
    const e = edit(text, at, at, "x");
    let t = performance.now();
    const next = S.resplitStatements(prev, e.text, e.ch, opts);
    tInc += performance.now() - t;
    t = performance.now();
    const full = k % 40 === 0 ? S.splitStatements(e.text, opts) : null;
    if (full) {
      tFull += (performance.now() - t) * 40;
      assert.equal(next.length, full.length);
      assert.deepEqual(next[10000], full[10000]);
      assert.deepEqual(next[19999], full[19999]);
    }
    text = e.text;
    prev = next;
  }
  console.log(`  resplit ${(tInc / N).toFixed(2)} ms/edit vs full split ≈ ${(tFull / N).toFixed(2)} ms/edit (${text.length.toLocaleString()} chars)`);
  assert.ok(tInc < tFull, "incremental re-split should be cheaper than a full split");
});

// ---------------------------------------------------------------- bug 6: one ▶ per statement, on its first line

function lineAtOf(text) {
  return (pos) => {
    const from = text.lastIndexOf("\n", pos - 1) + 1;
    const nl = text.indexOf("\n", pos);
    return { from, to: nl < 0 ? text.length : nl };
  };
}
function lineNo(text, off) {
  return text.slice(0, off).split("\n").length;
}
function layoutOf(text, stmts) {
  const raw = stmts.map((x) => ({ text: x.text, from: x.start, to: x.end, reach: x.endWithTerminator, content: x.contentStart }));
  return R.layoutRunStmts(raw, lineAtOf(text));
}
/** Lines (1-based) carrying a ▶, as the gutter draws them (one lineMarker call per line). */
function markerLines(text, layout) {
  const out = [];
  let pos = 0;
  text.split("\n").forEach((l, i) => {
    if (R.runMarkerAt(layout, -1, pos)) out.push(i + 1);
    pos += l.length + 1;
  });
  return out;
}

/** Simulates the editor: the run state follows each edit through resplitStatements (as editor.ts's field does). */
function editorSim(text, opts = OPTS[0][1]) {
  const sim = { text, raw: S.splitStatements(text, opts) };
  sim.apply = (from, to, insert) => {
    const e = edit(sim.text, from, to, insert);
    sim.raw = S.resplitStatements(sim.raw, e.text, e.ch, opts);
    sim.text = e.text;
    return sim;
  };
  sim.markers = () => markerLines(sim.text, layoutOf(sim.text, sim.raw));
  sim.expected = () => [...new Set(S.splitStatements(sim.text, opts).map((s) => lineNo(sim.text, s.contentStart)))];
  return sim;
}

const SCRIPT = ["-- Paid orders this week", "SELECT o.id, o.total", "FROM shop.public.orders o", "WHERE o.status = 'paid'", "  AND o.total > 10;", "", "SELECT COUNT(*) FROM users;", "", "UPDATE orders", "   SET status = 'refunded'", " WHERE id = 48213;"].join("\n");

test("one ▶ per statement on its first SQL line (a comment above doesn't take it)", () => {
  const sim = editorSim(SCRIPT);
  assert.deepEqual(sim.markers(), [2, 7, 9]);
});

test("typing inside a statement never adds a ▶ on the edited line", () => {
  const sim = editorSim(SCRIPT);
  const at = (line, col) => SCRIPT.split("\n").slice(0, line - 1).reduce((a, l) => a + l.length + 1, 0) + col;
  // change line 3 character by character
  let p = at(3, 25);
  for (const ch of " AS orders_alias") {
    sim.apply(p, p, ch);
    p++;
    assert.deepEqual(sim.markers(), [2, 7, 9], sim.text);
  }
  // edit line 10 (inside UPDATE): replace the string
  const q = sim.text.indexOf("'refunded'");
  sim.apply(q + 1, q + 9, "cancelled");
  assert.deepEqual(sim.markers(), [2, 7, 9]);
});

test("a comment typed after a statement's ; doesn't move the next statement's ▶ onto that line", () => {
  const sim = editorSim(SCRIPT);
  // "--" arrives as one token (a lone "-" after the ; would be SQL — a statement of its own — for one keystroke)
  for (const chunk of ["  ", "--", ...[..." only big ones; or not"]]) {
    const eol = sim.text.indexOf("\n", sim.text.indexOf("10;"));
    sim.apply(eol, eol, chunk);
    assert.deepEqual(sim.markers(), [2, 7, 9], JSON.stringify(sim.text.split("\n")[4]));
  }
  // the highlight of the next statement doesn't start on the line that ends the previous one
  const lay = layoutOf(sim.text, sim.raw);
  assert.equal(lineNo(sim.text, lay.stmts[1].from), 5, "the statement text starts with the trailing comment");
  assert.equal(lineNo(sim.text, lay.stmts[1].hlFrom), 6);
  assert.equal(lineNo(sim.text, lay.stmts[1].mark), 7);
});

test("comment lines typed between statements keep the ▶ on the SQL line", () => {
  const sim = editorSim(SCRIPT);
  const p = sim.text.indexOf("SELECT COUNT");
  sim.apply(p, p, "-- how many users; roughly\n");
  assert.deepEqual(sim.markers(), [2, 8, 10]);
  const lay = layoutOf(sim.text, sim.raw);
  assert.equal(lineNo(sim.text, lay.stmts[1].hlFrom), 7, "the comment line is part of the statement's highlight");
});

test("adding / removing blank lines between statements moves the ▶s with them", () => {
  const sim = editorSim(SCRIPT);
  const p = sim.text.indexOf("\n\nSELECT COUNT");
  sim.apply(p, p, "\n\n\n");
  assert.deepEqual(sim.markers(), [2, 10, 12]);
  sim.apply(p, p + 3, "");
  assert.deepEqual(sim.markers(), [2, 7, 9]);
  // remove the blank line: statement right after the previous one's line
  sim.apply(p, p + 1, "");
  assert.deepEqual(sim.markers(), [2, 6, 8]);
});

test("pasting several statements adds exactly one ▶ each; undo removes them", () => {
  const sim = editorSim(SCRIPT);
  const p = sim.text.indexOf("UPDATE");
  const paste = "SELECT 1;\n-- x; y\nSELECT 'a;b'\n  FROM t;\n";
  sim.apply(p, p, paste);
  assert.deepEqual(sim.markers(), [2, 7, 9, 11, 13]);
  sim.apply(p, p + paste.length, "");
  assert.deepEqual(sim.markers(), [2, 7, 9]);
});

test("two statements on one line share a single ▶ (first statement; the caret's when it is there)", () => {
  const text = "SELECT 1; SELECT 2;\nSELECT 3;";
  const st = S.splitStatements(text);
  const lay = layoutOf(text, st);
  assert.deepEqual(markerLines(text, lay), [1, 2]);
  assert.deepEqual(R.runMarkerAt(lay, -1, 0), { index: 0, on: false });
  assert.deepEqual(R.runMarkerAt(lay, 1, 0), { index: 1, on: true }, "caret in SELECT 2");
  assert.deepEqual(R.runMarkerAt(lay, 2, 0), { index: 0, on: false });
  assert.deepEqual(R.runMarkerAt(lay, 2, text.indexOf("SELECT 3")), { index: 2, on: true });
  assert.equal(R.runMarkerAt(lay, 0, 3), null, "not a line start");
});

test("active statement (red ▶ + highlight) follows the caret", () => {
  const st = S.splitStatements(SCRIPT);
  const lay = layoutOf(SCRIPT, st);
  const la = lineAtOf(SCRIPT);
  const act = (pos) => R.activeRunStmt(lay.stmts, pos, la(pos).to);
  assert.equal(act(SCRIPT.indexOf("FROM shop")), 0);
  assert.equal(act(SCRIPT.indexOf("COUNT")), 1);
  assert.equal(act(SCRIPT.indexOf("refunded")), 2);
  assert.equal(act(0), 0, "on the leading comment");
});

test("every random edit leaves exactly the ▶s of a fresh split (no duplicates in between)", () => {
  let seed = 99;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const pieces = ["x", " ", "\n", ";", "-- c\n", "'", "''", "/* ; */", "SELECT 9;\n", "\n\n"];
  const sim = editorSim(SCRIPT.repeat(2));
  for (let k = 0; k < 800; k++) {
    const from = rnd(sim.text.length + 1);
    const del = rnd(5) === 0 ? rnd(Math.min(12, sim.text.length - from) + 1) : 0;
    sim.apply(from, from + del, rnd(4) === 0 ? "" : pieces[rnd(pieces.length)]);
    const m = sim.markers();
    assert.deepEqual(m, sim.expected(), `edit #${k}`);
    assert.equal(new Set(m).size, m.length);
  }
});

test("Redis / Kafka: one ▶ per command line", () => {
  const text = "GET a\n\n# note\nSET b 1\n  HGETALL h";
  const raw = [
    { text: "GET a", from: 0, to: 5, reach: 5, content: 0 },
    { text: "SET b 1", from: 14, to: 21, reach: 21, content: 14 },
    { text: "HGETALL h", from: 24, to: 33, reach: 33, content: 24 },
  ];
  assert.deepEqual(markerLines(text, R.layoutRunStmts(raw, lineAtOf(text))), [1, 4, 5]);
});

// ---------------------------------------------------------------- edited rows keep their place after Submit

const upd = (key, changes) => ({ kind: "update", schema: "public", table: "t", key, changes, columnTypes: {} });
const del = (key) => ({ kind: "delete", schema: "public", table: "t", key, changes: {}, columnTypes: {} });
const ins = (changes) => ({ kind: "insert", schema: "public", table: "t", key: {}, changes, columnTypes: {} });
const shown = (rows, over = {}) => ({ rows, pk: ["id"], pkIdx: [0], types: { id: "integer" }, ...over });

test("PostgreSQL returns an updated row last: it goes back to where it was", () => {
  const keys = E.keysAfterEdits(shown([[1, "a"], [2, "b"], [3, "c"]]), [upd({ id: 1 }, { name: "A" })]);
  const fresh = [[2, "b"], [3, "c"], [1, "A"]];
  assert.deepEqual(E.missingKeys(keys, fresh, [0]), []);
  assert.deepEqual(E.keepRowOrder(keys, fresh, [0]), [[1, "A"], [2, "b"], [3, "c"]]);
});

test("deleted rows leave, inserted and unknown rows follow the known ones in server order", () => {
  const keys = E.keysAfterEdits(shown([[1, "a"], [2, "b"], [3, "c"]]), [del({ id: 2 }), upd({ id: 1 }, { name: "A" }), ins({ id: 9 })]);
  assert.deepEqual(keys, [[1], [3]]);
  assert.deepEqual(E.keepRowOrder(keys, [[3, "c"], [9, "n"], [1, "A"], [8, "x"]], [0]), [[1, "A"], [3, "c"], [9, "n"], [8, "x"]]);
});

test("a changed primary key keeps the row's place; composite keys; number and text keys stay apart", () => {
  const two = shown([["x", 1, "a"], ["x", 2, "b"]], { pk: ["k", "n"], pkIdx: [0, 1], types: { k: "text", n: "int" } });
  const keys = E.keysAfterEdits(two, [upd({ k: "x", n: 1 }, { n: 7 })]);
  assert.deepEqual(keys, [["x", 7], ["x", 2]]);
  assert.deepEqual(E.keepRowOrder(keys, [["x", 2, "b"], ["x", 7, "a"]], [0, 1]), [["x", 7, "a"], ["x", 2, "b"]]);
  assert.deepEqual(E.missingKeys([[1], ["1"]], [["1"]], [0]), [[1]]);
});

test("rows the reload pushed off the page are read by key, inside the statement's own WHERE", () => {
  const s = shown([], { types: { id: "integer" } });
  assert.equal(
    E.rowsByKeySql("SELECT * FROM t WHERE a = 1 OR b = 2 LIMIT 10 OFFSET 5;", "postgres", s, [[1], [2]]),
    'SELECT * FROM t\nWHERE (a = 1 OR b = 2) AND (("id" = 1) OR ("id" = 2))',
  );
  const two = shown([], { pk: ["k", "n"], types: { k: "text" } });
  assert.equal(E.rowsByKeySql("SELECT * FROM t", "mysql", two, [["it's", 2]]), "SELECT * FROM t\nWHERE ((`k` = 'it''s' AND `n` = 2))");
});

test("nothing to read, a NULL key or a statement that isn't a plain SELECT: no key query", () => {
  const s = shown([]);
  assert.equal(E.rowsByKeySql("SELECT * FROM t", "postgres", s, []), null);
  assert.equal(E.rowsByKeySql("SELECT * FROM t", "postgres", s, [[null]]), null);
  assert.equal(E.rowsByKeySql("SELECT * FROM t JOIN u ON true", "postgres", s, [[1]]), null);
});

test("the order is only ours to keep when the statement has no ORDER BY", () => {
  assert.equal(E.keepsRowOrder("SELECT * FROM t WHERE x = 'order by'", "postgres"), true);
  assert.equal(E.keepsRowOrder("SELECT * FROM t ORDER BY updated_at", "postgres"), false);
  assert.equal(E.keepsRowOrder("SELECT * FROM t JOIN u ON true", "postgres"), false);
});

// ---------------------------------------------------------------- Set Now

test("Set Now: the value follows the column type and the server", () => {
  const at = new Date(2026, 11, 30, 4, 5, 6);
  const p2 = (n) => String(n).padStart(2, "0");
  const utcD = `${at.getUTCFullYear()}-${p2(at.getUTCMonth() + 1)}-${p2(at.getUTCDate())}`;
  const utcT = `${p2(at.getUTCHours())}:${p2(at.getUTCMinutes())}:${p2(at.getUTCSeconds())}`;
  const now = (type, driver) => E.nowValue(type, driver, at);
  // no zone in the column: this computer's clock
  assert.equal(now("date", "postgres"), "2026-12-30");
  assert.equal(now("time(3) without time zone", "postgres"), "04:05:06");
  assert.equal(now("timestamp(3) without time zone", "postgres"), "2026-12-30 04:05:06");
  assert.equal(now("datetime(6)", "mysql"), "2026-12-30 04:05:06");
  assert.equal(now("DATETIME", "sqlite"), "2026-12-30 04:05:06");
  assert.equal(now("TIMESTAMP", "sqlite"), "2026-12-30 04:05:06");
  // SQL Server reads "YYYY-MM-DD hh:mm:ss" by the login's DATEFORMAT; the T form is unambiguous
  assert.equal(now("datetime2", "mssql"), "2026-12-30T04:05:06");
  assert.equal(now("smalldatetime", "mssql"), "2026-12-30T04:05:06");
  // zone-aware: the exact instant (sessions run in UTC)
  assert.equal(now("timestamp with time zone", "postgres"), `${utcD} ${utcT}+00`);
  assert.equal(now("timestamptz", "postgres"), `${utcD} ${utcT}+00`);
  assert.equal(now("time with time zone", "postgres"), `${utcT}+00`);
  assert.equal(now("timestamp", "mysql"), `${utcD} ${utcT}`);
  assert.equal(now("datetimeoffset", "mssql"), `${utcD}T${utcT}+00:00`);
});

test("Set Now: not offered for other types", () => {
  const at = new Date();
  for (const t of ["", "text", "integer", "interval", "daterange", "tstzrange", "timestamp without time zone[]", "year"]) assert.equal(E.nowValue(t, "postgres", at), null, t);
  assert.equal(E.nowValue("timestamp", "mssql", at), null); // rowversion: the server writes it
});

test("Set Now (UTC): the UTC clock in a column without a zone, the same value where it is UTC already", () => {
  const at = new Date(2026, 11, 30, 4, 5, 6);
  assert.equal(E.nowValue("timestamp without time zone", "postgres", at, true), at.toISOString().slice(0, 19).replace("T", " "));
  assert.equal(E.nowValue("date", "postgres", at, true), at.toISOString().slice(0, 10));
  assert.equal(E.nowValue("timestamptz", "postgres", at, true), E.nowValue("timestamptz", "postgres", at));
  assert.equal(E.nowValue("text", "postgres", at, true), null);
});

// ---------------------------------------------------------------- Set Default

test("Set Default: the server's DEFAULT keyword, no default = not offered", () => {
  assert.deepEqual(E.columnDefault("postgres", "now()"), { value: E.USE_DEFAULT });
  assert.deepEqual(E.columnDefault("mysql", ""), { value: E.USE_DEFAULT }); // DEFAULT ''
  assert.match(E.columnDefault("mssql", null).why, /no default/);
  assert.match(E.columnDefault("sqlite", undefined).why, /no default/);
});

test("Set Default: SQLite has no DEFAULT in UPDATE: constants are written as values", () => {
  const at = new Date(Date.UTC(2026, 11, 30, 4, 5, 6));
  const d = (text) => E.columnDefault("sqlite", text, at).value;
  assert.equal(d("0"), 0);
  assert.equal(d("-1.5"), -1.5);
  assert.equal(d("9007199254740993"), "9007199254740993"); // exact
  assert.equal(d("'it''s'"), "it's");
  assert.equal(d('"new"'), "new");
  assert.equal(d("null"), null);
  assert.equal(d("TRUE"), 1);
  assert.equal(d("false"), 0);
  assert.equal(d("CURRENT_TIMESTAMP"), "2026-12-30 04:05:06");
  assert.equal(d("current_date"), "2026-12-30");
  assert.equal(d("CURRENT_TIME"), "04:05:06");
  for (const t of ["datetime('now')", "'a' || 'b'", "x'00'"]) assert.match(E.columnDefault("sqlite", t, at).why, /SQLite/, t);
});

test("a primary key set to its default has no known value: the row isn't searched by its old key", () => {
  const e = { ...upd({ id: 1 }, {}), defaults: ["id"] };
  assert.deepEqual(E.keysAfterEdits(shown([[1, "a"], [2, "b"]]), [e]), [[2]]);
  assert.deepEqual(E.keysAfterEdits(shown([[1, "a"], [2, "b"]]), [{ ...e, defaults: ["name"] }]), [[1], [2]]);
});

// ---------------------------------------------------------------- UUID, booleans, filter by value

test("Generate UUID: uuid columns only, valid version 4 values, all different", () => {
  for (const t of ["uuid", "UNIQUEIDENTIFIER", "char(36)", "GUID"]) assert.equal(E.isUuidType(t), true, t);
  for (const t of ["text", "uuid[]", "char(3)", "varchar(360)", ""]) assert.equal(E.isUuidType(t), false, t);
  const ids = Array.from({ length: 200 }, () => E.newUuid());
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(new Set(ids).size, ids.length);
});

test("Toggle: flips the value in the form the server uses, NULL becomes true", () => {
  for (const t of ["boolean", "BOOL", "tinyint(1)", "bit"]) assert.equal(E.isBoolType(t), true, t);
  for (const t of ["tinyint", "bit(8)", "bit varying", "boolean[]", "int"]) assert.equal(E.isBoolType(t), false, t);
  assert.equal(E.toggled(true, "postgres"), false);
  assert.equal(E.toggled(false, "postgres"), true);
  assert.equal(E.toggled(1, "mysql"), 0);
  assert.equal(E.toggled(0, "sqlite"), 1);
  assert.equal(E.toggled("1", "mysql"), 0);
  assert.equal(E.toggled("0", "mysql"), 1);
  assert.equal(E.toggled(null, "postgres"), true);
  assert.equal(E.toggled(null, "mssql"), true);
  assert.equal(E.toggled(null, "mysql"), 1);
  assert.equal(E.toggled("maybe", "sqlite"), undefined); // not a boolean: left alone
});

test("Filter by this value: joins the WHERE that is there", () => {
  const f = (where, col, v, type, driver = "postgres") => E.whereWithValue(where, driver, col, v, type);
  assert.equal(f("", "status", "it's", "text"), "status = 'it''s'");
  assert.equal(f("a = 1", "id", 7, "int4"), "a = 1 AND id = 7");
  assert.equal(f("a = 1 OR b = 2", "id", 7, "int4"), "(a = 1 OR b = 2) AND id = 7");
  assert.equal(f("a = 1", "deleted_at", null, "timestamptz"), "a = 1 AND deleted_at IS NULL");
  assert.equal(f("a = 1 AND id = 7", "id", 7, "int4"), "a = 1 AND id = 7"); // already there
  assert.equal(f("grid = 7", "id", 7, "int4"), "grid = 7 AND id = 7"); // only a whole condition counts
  assert.equal(f("", "Mixed Case", true, "bool"), '"Mixed Case" = TRUE');
  assert.equal(f("", "r", 1.1, "float4"), "r = '1.1'"); // real = 1.1 compares as double precision: no match
  assert.equal(f("", "order", 1, "int", "mysql"), "`order` = 1");
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
