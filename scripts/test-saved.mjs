// Node tests of saved queries & quick charts (v0.25, board AE): the library model (savedModel.ts), the .sql file format
// (savedQueryFile.ts — header writer / parser, round trips, hostile content; coverage-gated), the rules that decide
// which SQL runs and with what (savedRules.ts — scope, parameter defaults, run plan, chart reload; coverage-gated),
// and the quick-chart model (chartConfig / chartModel / chartSvg).
// Run: node scripts/test-saved.mjs   (Node ≥ 22.18)
import assert from "node:assert/strict";
import { register } from "node:module";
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
}
`),
  import.meta.url,
);

const M = await import("../src/ui/savedModel.ts");
const F = await import("../src/ui/savedQueryFile.ts");
const R = await import("../src/ui/savedRules.ts");
const C = await import("../src/ui/chartConfig.ts");
const CM = await import("../src/ui/chartModel.ts");
const CS = await import("../src/ui/chartSvg.ts");
const P = await import("../src/ui/params.ts");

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

const NOW = 1_765_000_000_000;
let seq = 0;
function q(over = {}) {
  seq++;
  return {
    id: "q" + seq,
    name: "Refunds per reason",
    folder: "Finance/Refunds",
    scope: { kind: "engine", engine: "postgres" },
    description: "Refund count per reason.",
    tags: ["refunds", "finance"],
    sql: "SELECT reason, count(*) FROM refunds WHERE created_at >= :from_date AND status = :status GROUP BY 1",
    params: [
      { key: ":from_date", kind: "date", default: "today-30d", defaultNull: false },
      { key: ":status", kind: "text", default: "refunded", defaultNull: false },
    ],
    ask: true,
    star: false,
    chart: null,
    createdAt: NOW,
    updatedAt: NOW,
    lastRun: null,
    ...over,
  };
}
const OPTS = { engineOf: (id) => ({ pg1: "postgres", my1: "mysql" })[id] ?? null };
const lib = (...queries) => ({ v: 1, queries, folders: [] });

// ============================================================ library model

test("parseLibrary: tolerant reading", () => {
  assert.deepEqual(M.parseLibrary(null), M.emptyLibrary());
  assert.deepEqual(M.parseLibrary([]), M.emptyLibrary());
  assert.deepEqual(M.parseLibrary("x"), M.emptyLibrary());
  const l = M.parseLibrary(
    {
      queries: [
        { id: "a", name: " One ", sql: "select 1", folder: " Fin / / Ref/ ", tags: ["a", "A", "b,c", 5], scope: { kind: "source", connId: "c1", name: "PG" }, ask: false, star: true, chart: { type: "bar", x: "r" }, params: [{ key: ":x", kind: "number", default: "1" }, { key: "bad key" }, { key: ":x" }, null], lastRun: { at: 5, connId: "c1", rows: 3, ms: 2 } },
        { id: "a", name: "dup id", sql: "select 2" },
        { id: "b", name: "", sql: "select 3" },
        { id: "c", name: "no sql", sql: "  " },
        { id: "d", name: "engine", sql: "select 4", scope: { kind: "engine", engine: "mysql" } },
        { id: "e", name: "bad scope", sql: "select 5", scope: { kind: "engine", engine: "oracle" }, lastRun: { at: "x" } },
        { id: "f", name: "bad source", sql: "select 5", scope: { kind: "source" }, createdAt: 7, updatedAt: 8, lastRun: 3 },
        3,
        null,
      ],
      folders: ["Archive/ Old", "", 7, "Archive/Old"],
    },
    99,
  );
  assert.equal(l.queries.length, 4);
  const a = l.queries[0];
  assert.equal(a.name, "One");
  assert.equal(a.folder, "Fin/Ref");
  assert.deepEqual(a.tags, ["a", "b c"]);
  assert.deepEqual(a.scope, { kind: "source", connId: "c1", name: "PG" });
  assert.equal(a.ask, false);
  assert.equal(a.star, true);
  assert.deepEqual(a.chart, { type: "bar", x: "r" });
  assert.deepEqual(a.params, [{ key: ":x", kind: "number", default: "1", defaultNull: false }]);
  assert.deepEqual(a.lastRun, { at: 5, connId: "c1", connName: "", rows: 3, ms: 2, ok: true });
  assert.equal(a.createdAt, 99);
  assert.deepEqual(l.queries[1].scope, { kind: "engine", engine: "mysql" });
  assert.deepEqual(l.queries[2].scope, { kind: "any" });
  assert.equal(l.queries[2].lastRun, null);
  assert.equal(l.queries[3].createdAt, 7);
  assert.deepEqual(l.folders, ["Archive/Old"]);
  assert.equal(M.parseLibrary({ queries: "x", folders: "y" }).queries.length, 0);
});

test("names, folders, tags", () => {
  assert.equal(M.folderPath("  Finance /Refunds// "), "Finance/Refunds");
  assert.equal(M.folderPath("a\nb/c"), "a b/c");
  assert.equal(M.oneLine("a\r\nb\u2028c\u0085d   e"), "a b c d e");
  assert.deepEqual(M.cleanTags(["x", "X", " y ", "", "a,b"]), ["x", "y", "a b"]);
  assert.equal(M.cleanTags(Array.from({ length: 40 }, (_, i) => "t" + i)).length, M.MAX_TAGS);
  const l = lib(q({ name: "Daily revenue", folder: "Finance" }), q({ name: "Daily revenue (2)", folder: "Finance" }));
  assert.ok(M.findByName(l, "daily REVENUE ", "finance"));
  assert.equal(M.findByName(l, "daily revenue", "other"), null);
  assert.equal(M.findByName(l, "Daily revenue", "Finance", l.queries[0].id), null);
  assert.equal(M.uniqueName(l, "Daily revenue", "Finance"), "Daily revenue (3)");
  assert.equal(M.uniqueName(l, "New", "Finance"), "New");
  assert.equal(M.uniqueName(l, "Daily revenue", "Finance", l.queries[0].id), "Daily revenue");
});

test("changes", () => {
  const a = q();
  const b = q({ name: "Other" });
  let l = M.upsertQuery(lib(a), b);
  assert.equal(l.queries.length, 2);
  l = M.upsertQuery(l, { ...a, name: "Renamed" });
  assert.equal(l.queries[0].name, "Renamed");
  assert.equal(M.patchQuery(l, b.id, { star: true }).queries[1].star, true);
  assert.equal(M.removeQueries(l, [a.id]).queries.length, 1);
  const d = M.duplicateQuery(l, b.id, "new1", 5);
  assert.equal(d.copy.name, "Other (2)");
  assert.equal(d.copy.id, "new1");
  assert.equal(d.copy.lastRun, null);
  assert.equal(M.duplicateQuery(l, "nope", "x", 1).copy, null);
  assert.equal(M.addFolder(l, "A / B").folders[0], "A/B");
  assert.equal(M.addFolder(M.addFolder(l, "A"), "A").folders.length, 1);
  assert.equal(M.addFolder(l, " / ").folders.length, 0);
  const many = { ...M.emptyLibrary(), queries: Array.from({ length: M.MAX_QUERIES }, (_, i) => q({ id: "m" + i })) };
  assert.equal(M.upsertQuery(many, q({ id: "extra" })).queries.length, M.MAX_QUERIES);
});

test("search and view", () => {
  const l = {
    v: 1,
    folders: ["Empty/Sub"],
    queries: [
      q({ id: "1", name: "Refunds per reason", folder: "Finance/Refunds", star: true, lastRun: { at: 3, connId: "c", connName: "C", rows: 1, ms: 1, ok: true } }),
      q({ id: "2", name: "Daily revenue", folder: "Finance", star: true, tags: ["revenue"], lastRun: { at: 9, connId: "c", connName: "C", rows: 1, ms: 1, ok: true } }),
      q({ id: "3", name: "Failed payments", folder: "Payments", scope: { kind: "source", connId: "x", name: "X" }, sql: "select 1" }),
      q({ id: "4", name: "Loose", folder: "", sql: "select 2" }),
    ],
  };
  assert.ok(M.matchesTerm(l.queries[1], "REVENUE daily"));
  assert.ok(M.matchesTerm(l.queries[1], "  "));
  assert.ok(!M.matchesTerm(l.queries[1], "nothing"));
  const v = M.buildView(l, { term: "", here: null, collapsed: new Set() });
  const labels = v.rows.map((r) => (r.kind === "head" ? "# " + r.label + (r.meta ? " " + r.meta : "") : r.kind === "folder" ? "▸".repeat(r.depth + 1) + r.name + r.count + (r.open ? "" : "(closed)") : "- " + r.q.name + " " + r.section));
  assert.deepEqual(labels, [
    "# Favourites",
    "- Daily revenue fav",
    "- Refunds per reason fav",
    "# Recently run",
    "- Daily revenue rec",
    "- Refunds per reason rec",
    "# Folders all sources",
    "▸Empty0",
    "▸▸Sub0",
    "▸Finance2",
    "▸▸Refunds1",
    "- Refunds per reason folder",
    "- Daily revenue folder",
    "▸Payments1",
    "- Failed payments folder",
    "- Loose folder",
  ]);
  assert.equal(v.shown, 4);
  const closed = M.buildView(l, { term: "", here: (x) => x.scope.kind !== "source", collapsed: new Set(["Finance"]) });
  assert.ok(closed.rows.some((r) => r.kind === "head" && r.meta === "runs here"));
  assert.ok(closed.rows.some((r) => r.kind === "folder" && r.name === "Finance" && !r.open));
  assert.ok(!closed.rows.some((r) => r.kind === "item" && r.q.name === "Daily revenue" && r.section === "folder"));
  assert.equal(closed.shown, 3);
  const s = M.buildView(l, { term: "daily", here: null, collapsed: new Set() });
  assert.deepEqual(s.rows.map((r) => r.kind), ["head", "item"]);
  assert.equal(s.rows[0].meta, "1 of 4");
  const none = M.buildView(l, { term: "xyz", here: null, collapsed: new Set() });
  assert.equal(none.rows.length, 0);
  assert.equal(none.total, 4);
  assert.deepEqual(M.buildView(M.emptyLibrary(), { term: "", here: null, collapsed: new Set() }).rows, []);
});

test("relativeTime and fileStem", () => {
  const now = Date.UTC(2026, 11, 10, 12);
  const ago = (ms) => M.relativeTime(now - ms, now);
  assert.equal(ago(10_000), "just now");
  assert.equal(ago(10 * 60_000), "10 min ago");
  assert.equal(ago(2 * 3_600_000), "2 h ago");
  assert.equal(ago(30 * 3_600_000), "yesterday");
  assert.equal(ago(3 * 86_400_000), "3 d ago");
  assert.equal(ago(9 * 86_400_000), "last week");
  assert.equal(ago(20 * 86_400_000), "3 weeks ago");
  assert.equal(ago(100 * 86_400_000), "2026-09-01");
  assert.equal(M.fileStem("Refunds per reason"), "refunds-per-reason");
  assert.equal(M.fileStem("Crème brûlée / ½"), "creme-brulee-1-2");
  assert.equal(M.fileStem("日本語"), "query");
});

// ============================================================ .sql files (header format)

const BOARD_FILE = [
  "-- @datatrip saved-query 1",
  "-- name: Refunds per reason",
  "-- folder: Finance/Refunds",
  "-- runs-on: postgresql",
  "-- description: Refund count and amount per reason and day, for the finance weekly.",
  "-- tags: refunds, finance",
  "-- param :from_date date default=today-30d",
  "-- param :status text default='refunded'",
  "-- param :max_rows number default=500",
  '-- chart: {"type":"bar","x":"reason","y":"refunds","agg":"sum","sort":"desc","top":8}',
  "-- @end",
  "SELECT r.reason, count(*) AS refunds",
  "FROM refunds r",
  "WHERE r.created_at >= :from_date AND r.status = :status",
  "LIMIT :max_rows;",
  "",
].join("\n");

test("file: the board's example parses", () => {
  const f = F.parseSavedFile(BOARD_FILE, "refunds-per-reason.sql");
  assert.equal(f.queries.length, 1);
  const x = f.queries[0];
  assert.equal(x.name, "Refunds per reason");
  assert.equal(x.folder, "Finance/Refunds");
  assert.equal(x.runsOn, "postgres");
  assert.equal(x.description, "Refund count and amount per reason and day, for the finance weekly.");
  assert.deepEqual(x.tags, ["refunds", "finance"]);
  assert.deepEqual(x.params, [
    { key: ":from_date", kind: "date", default: "today-30d", defaultNull: false },
    { key: ":status", kind: "text", default: "refunded", defaultNull: false },
    { key: ":max_rows", kind: "number", default: "500", defaultNull: false },
  ]);
  assert.deepEqual(x.chart, { type: "bar", x: "reason", y: "refunds", agg: "sum", sort: "desc", top: 8 });
  assert.equal(x.sql, "SELECT r.reason, count(*) AS refunds\nFROM refunds r\nWHERE r.created_at >= :from_date AND r.status = :status\nLIMIT :max_rows;");
  assert.equal(x.headered, true);
  assert.equal(x.hasStatement, true);
  assert.equal(x.ask, true);
  assert.equal(x.star, false);
  assert.equal(f.skippedText, false);
});

test("file: writer produces the board's header", () => {
  const x = F.parseSavedFile(BOARD_FILE, "x.sql").queries[0];
  const sq = M.parseLibrary({ queries: [{ id: "a", name: x.name, folder: x.folder, sql: x.sql, description: x.description, tags: x.tags, params: x.params, chart: x.chart, scope: { kind: "engine", engine: "postgres" } }] }).queries[0];
  const out = F.exportFile([sq], OPTS);
  assert.equal(out.text, BOARD_FILE);
  assert.deepEqual(out.written, ["a"]);
  assert.deepEqual(out.skipped, []);
});

test("file: plain .sql without header", () => {
  const f = F.parseSavedFile("\n\nSELECT * FROM refunds WHERE since > :since;\n\n", "/tmp/adhoc-refund_check.sql");
  assert.equal(f.queries.length, 1);
  assert.equal(f.queries[0].name, "adhoc refund check");
  assert.equal(f.queries[0].headered, false);
  assert.equal(f.queries[0].sql, "SELECT * FROM refunds WHERE since > :since;");
  assert.equal(F.parseSavedFile("-- only a note\n/* and another */\n;", "notes.sql").queries[0].hasStatement, false);
  assert.equal(F.parseSavedFile("# mysql note\nselect 1", "n.sql").queries[0].hasStatement, true);
  assert.equal(F.parseSavedFile("# mysql note\n/* open", "n.sql").queries[0].hasStatement, false);
  assert.equal(F.parseSavedFile("", "C:\\dir\\.sql").queries[0].name, "Imported query");
  assert.equal(F.nameFromFile("a/b/Daily-Revenue.TXT"), "Daily Revenue");
});

test("file: several queries in one file, text before the first header", () => {
  const a = q({ name: "A", folder: "", sql: "select 1" });
  const b = q({ name: "B", folder: "X", sql: "select 2;\nselect 3;", params: [], tags: [], description: "", chart: { type: "pie" }, star: true, ask: false, scope: { kind: "any" } });
  const text = F.exportFile([a, b], OPTS).text;
  const back = F.parseSavedFile(text, "all.sql");
  assert.deepEqual(back.queries.map((x) => [x.name, x.sql, x.star, x.ask, x.runsOn, x.folder]), [
    ["A", "select 1", false, true, "postgres", ""],
    ["B", "select 2;\nselect 3;", true, false, "any", "X"],
  ]);
  const pre = F.parseSavedFile("-- my notes\n" + text, "all.sql");
  assert.equal(pre.skippedText, true);
  assert.equal(pre.queries.length, 2);
});

test("file: header parsing is tolerant", () => {
  const text = [
    "-- @datatrip saved-query 3",
    "--   NAME :  Spacey  ",
    "-- runs-on: SQL Server",
    "-- unknown-key: whatever",
    "-- a line that is not a key",
    "-- tags:  a ,b,, A",
    "-- favorite: TRUE",
    "-- ask: never",
    "-- param :n number default=NULL",
    "-- param :n text",
    "-- param ?1 text default='it''s'",
    "-- param $2 date",
    "-- param nope text",
    "-- param :t text default='x",
    "-- param :bare date default=2026-11-08",
    "-- chart: not json",
    "-- @end",
    "select :n;",
  ].join("\r\n");
  const x = F.parseSavedFile(text, "f.sql").queries[0];
  assert.equal(x.name, "Spacey");
  assert.equal(x.runsOn, "mssql");
  assert.deepEqual(x.tags, ["a", "b"]);
  assert.equal(x.star, true);
  assert.equal(x.ask, false);
  assert.deepEqual(x.params, [
    { key: ":n", kind: "number", default: "", defaultNull: true },
    { key: "?1", kind: "text", default: "it's", defaultNull: false },
    { key: "$2", kind: "date", default: "", defaultNull: false },
    { key: ":t", kind: "text", default: "x", defaultNull: false },
    { key: ":bare", kind: "date", default: "2026-11-08", defaultNull: false },
  ]);
  assert.equal(x.chart, null);
  assert.ok(x.notes.some((n) => /newer DataTrip/.test(n)));
  assert.ok(x.notes.some((n) => /nope/.test(n)));
  assert.ok(x.notes.some((n) => /chart/.test(n)));
  const odd = F.parseSavedFile("-- @datatrip saved-query 1\n-- runs-on: oracle\n-- name:\n-- @end\nselect 1", "my-file.sql").queries[0];
  assert.equal(odd.name, "my file");
  assert.equal(odd.runsOn, "any");
  assert.ok(odd.notes.some((n) => /oracle/.test(n)));
  const blank = F.parseSavedFile("-- @datatrip saved-query 1\n-- runs-on:\n-- @end\nselect 1", "f.sql").queries[0];
  assert.equal(blank.runsOn, "any");
  assert.deepEqual(blank.notes, []);
});

test("file: an unterminated or broken header is just text", () => {
  const broken = "-- @datatrip saved-query 1\n-- name: x\nSELECT 1;\n";
  const f = F.parseSavedFile(broken, "broken.sql");
  assert.equal(f.queries[0].headered, false);
  assert.equal(f.queries[0].sql, broken.trim());
  const open = F.parseSavedFile("-- @datatrip saved-query 1\n-- name: x\n", "open.sql");
  assert.equal(open.queries[0].headered, false);
  assert.equal(F.parseSavedFile("-- @datatrip saved-query 1\n-- name: x", "open.sql").queries[0].headered, false);
});

test("file: hostile values can't leave their comment line", () => {
  const evil = "x\nDROP TABLE users; --\r\nDELETE FROM t\u2028SELECT 1\u2029\u0085\u0000";
  const query = q({ name: evil, folder: "a\nDROP TABLE f/" + evil, description: evil, tags: [evil, "t\nDROP"], params: [{ key: ":p", kind: "text", default: evil, defaultNull: false }, { key: ":d", kind: "date", default: "2026-01-01\nDROP", defaultNull: false }], chart: { type: "bar", x: evil, y: "a\u2028b" }, sql: "select :p, :d" });
  const text = F.exportFile([query], OPTS).text;
  const lines = text.split("\n");
  const header = lines.slice(0, lines.indexOf("-- @end") + 1);
  assert.ok(header.length >= 9);
  for (const l of header) assert.ok(l.startsWith("--"), JSON.stringify(l));
  assert.ok(!/[\r\u2028\u2029\u0085\u0000]/.test(header.join("\n")));
  for (const dialect of ["postgres", "mysql", "mssql", "sqlite"]) {
    const toks = lexRef(text, dialect).filter((t) => t.t !== "ws" && t.t !== "comment");
    assert.deepEqual(toks.map((t) => t.text).join(" "), "select :p , :d", dialect);
  }
  const back = F.parseSavedFile(text, "x.sql").queries[0];
  assert.equal(back.sql, "select :p, :d");
  assert.ok(!/[\n\r\u2028]/.test(back.name));
  assert.equal(back.chart.x.includes("DROP"), true);
});

test("file: a body that looks like a header is refused, the others still write", () => {
  const bad = q({ name: "bad", sql: "select 1;\n  -- @datatrip saved-query 1\n-- name: evil\n-- @end\nselect 2" });
  const empty = q({ name: "empty", sql: " \n " });
  const noName = q({ name: " \n ", sql: "select 1" });
  const ok = q({ name: "ok", sql: "select 1" });
  const r = F.exportFile([bad, empty, noName, ok], OPTS);
  assert.deepEqual(r.written, [ok.id]);
  assert.deepEqual(r.skipped.map((s) => s.name), ["bad", "empty", " \n "]);
  assert.ok(r.skipped[0].reason.includes("looks like a DataTrip header"));
  assert.ok(r.skipped[1].reason.includes("no SQL"));
  assert.ok(r.skipped[2].reason.includes("no name"));
  assert.equal(F.exportFile([], OPTS).text, "");
  // a harmless comment about DataTrip is fine
  assert.equal(F.exportProblem(q({ sql: "-- datatrip rocks\nselect 1" })), "");
});

test("file: round trip of random queries", () => {
  let s = 12345;
  const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const words = ["alpha", "Beta", "x y", "O'Reilly", "日本語", "a:b", "--", "/*", "';--", "", "  pad ", "50%", "{\"j\":1}"];
  const sqls = ["select 1", "select 'a' -- c\nfrom t;", "-- lead\n\nselect 2;\n\nselect 3", "  select\n    4\n  from x  ", "SELECT $$ -- @end $$;", "select '\n-- name: no\n';"];
  for (let i = 0; i < 200; i++) {
    const params = [];
    const n = Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) {
      const kind = pick(["text", "number", "date"]);
      params.push({ key: ":p" + k, kind, default: pick(words.concat(["500", "-1.5e3", "today", "today-30d", "2026-11-08", "NULL"])), defaultNull: rnd() < 0.2 });
    }
    const query = q({
      name: "n " + pick(words) + i,
      folder: pick(["", "A", "A/B"]),
      description: pick(words),
      tags: [pick(words), pick(words)],
      params,
      sql: pick(sqls),
      star: rnd() < 0.5,
      ask: rnd() < 0.5,
      chart: rnd() < 0.5 ? { type: pick(["bar", "line"]), x: pick(words) || undefined, top: 5 } : null,
      scope: pick([{ kind: "any" }, { kind: "engine", engine: "mysql" }, { kind: "source", connId: "pg1", name: "P" }]),
    });
    const text = F.exportFile([query], OPTS).text;
    const back = F.parseSavedFile(text, "f.sql").queries[0];
    const clean = (v) => M.oneLine(v);
    assert.equal(back.name, clean(query.name), text);
    assert.equal(back.folder, M.folderPath(clean(query.folder)));
    assert.equal(back.description, clean(query.description));
    assert.deepEqual(back.tags, M.cleanTags(query.tags));
    assert.equal(back.sql, F.canonicalSql(query.sql));
    assert.equal(back.star, query.star);
    assert.equal(back.ask, query.ask);
    assert.deepEqual(back.chart, C.normalizeChart(query.chart));
    assert.equal(back.params.length, params.length);
    params.forEach((p, k) => {
      const b = back.params[k];
      assert.equal(b.key, p.key);
      assert.equal(b.kind, p.kind);
      assert.equal(b.defaultNull, p.defaultNull);
      if (!p.defaultNull) assert.equal(b.default, clean(p.default), JSON.stringify([p, text]));
    });
    const eng = query.scope.kind === "engine" ? "mysql" : query.scope.kind === "source" ? "postgres" : "any";
    assert.equal(back.runsOn, eng);
    // writing what was read gives the same text
    const again = F.exportFile([{ ...query, name: back.name, folder: back.folder, description: back.description, tags: back.tags, params: back.params, chart: back.chart, sql: back.sql }], OPTS).text;
    assert.equal(again, text);
  }
});

test("file: scope of a source whose engine is unknown, bare / quoted defaults", () => {
  const x = q({ scope: { kind: "source", connId: "gone", name: "Gone" }, params: [{ key: ":a", kind: "number", default: "12abc", defaultNull: false }, { key: ":b", kind: "text", default: "NULL", defaultNull: false }, { key: ":c", kind: "date", default: "has space", defaultNull: false }, { key: ":d", kind: "date", default: "NULL", defaultNull: false }, { key: ":e", kind: "text", default: "", defaultNull: false }, { key: ":f", kind: "number", default: "42", defaultNull: false }] });
  const lines = F.headerLines(x, OPTS);
  assert.ok(lines.includes("-- runs-on: any"));
  assert.ok(lines.includes("-- param :a number default='12abc'"));
  assert.ok(lines.includes("-- param :b text default='NULL'"));
  assert.ok(lines.includes("-- param :c date default='has space'"));
  assert.ok(lines.includes("-- param :d date default='NULL'"));
  assert.ok(lines.includes("-- param :e text"));
  assert.ok(lines.includes("-- param :f number default=42"));
  const back = F.parseSavedFile(F.exportFile([x], OPTS).text, "f.sql").queries[0];
  assert.equal(back.params.find((p) => p.key === ":b").defaultNull, false);
  assert.equal(back.params.find((p) => p.key === ":b").default, "NULL");
  assert.equal(back.params.find((p) => p.key === ":d").defaultNull, false);
});

test("file: import classification", () => {
  const existing = q({ name: "Daily revenue", folder: "Finance", sql: "select 1", params: [], tags: ["a"], description: "d", chart: null });
  const l = lib(existing);
  const mk = (over) => ({ name: "Daily revenue", folder: "Finance", runsOn: "any", description: "d", tags: ["a"], params: [], chart: null, star: false, ask: true, sql: "select 1", headered: true, hasStatement: true, notes: [], ...over });
  assert.equal(F.classifyImport(l, mk({}), "Finance"), "identical");
  assert.equal(F.classifyImport(l, mk({}), "Other"), "new");
  assert.equal(F.classifyImport(l, mk({ sql: "select 2" }), "Finance"), "changed");
  assert.equal(F.classifyImport(l, mk({ description: "x" }), "Finance"), "changed");
  assert.equal(F.classifyImport(l, mk({ tags: ["a", "b"] }), "Finance"), "changed");
  assert.equal(F.classifyImport(l, mk({ tags: ["b"] }), "Finance"), "changed");
  assert.equal(F.classifyImport(l, mk({ params: [{ key: ":x", kind: "text", default: "", defaultNull: false }] }), "Finance"), "changed");
  assert.equal(F.classifyImport(l, mk({ chart: { type: "pie" } }), "Finance"), "changed");
  assert.equal(F.classifyImport(l, mk({ hasStatement: false }), "Finance"), "empty");
  const withP = lib({ ...existing, params: [{ key: ":x", kind: "text", default: "a", defaultNull: false }] });
  for (const diff of [{ key: ":y" }, { kind: "number" }, { default: "b" }, { defaultNull: true }]) {
    assert.equal(F.classifyImport(withP, mk({ params: [{ key: ":x", kind: "text", default: "a", defaultNull: false, ...diff }] }), "Finance"), "changed");
  }
  assert.equal(F.classifyImport(withP, mk({ params: [{ key: ":x", kind: "text", default: "a", defaultNull: false }] }), "Finance"), "identical");
  const here = { kind: "source", connId: "c9", name: "Here" };
  assert.deepEqual(F.importScope(mk({ headered: false }), here), here);
  assert.deepEqual(F.importScope(mk({ runsOn: "any" }), here), { kind: "any" });
  assert.deepEqual(F.importScope(mk({ runsOn: "mysql" }), here), { kind: "engine", engine: "mysql" });
  const made = F.importedQuery(mk({ star: true, ask: false }), { id: "n1", now: 5, folder: "F", scope: here });
  assert.equal(made.name, "Daily revenue");
  assert.equal(made.star, true);
  assert.equal(made.ask, false);
  assert.equal(made.createdAt, 5);
  assert.equal(F.importedQuery(mk({}), { id: "n2", now: 5, folder: "F", scope: here, name: "Renamed" }).name, "Renamed");
  assert.deepEqual(F.FILE_ENGINES, M.ENGINES);
});

// ============================================================ rules: scope, parameters, run plan

const CONNS = [
  { id: "pg1", name: "Payment Production", driver: "postgres" },
  { id: "pg2", name: "Beta Payments", driver: "postgres" },
  { id: "my1", name: "Payments (MySQL)", driver: "mysql" },
  { id: "sq1", name: "Local sandbox", driver: "sqlite" },
  { id: "ms1", name: "Warehouse", driver: "mssql" },
  { id: "rd1", name: "Cache", driver: "redis" },
  { id: "kf1", name: "Events", driver: "kafka" },
];

test("rules: scope", () => {
  assert.equal(R.engineOf("postgres"), "postgres");
  assert.equal(R.engineOf("redis"), null);
  assert.equal(R.engineOf("kafka"), null);
  const src = { kind: "source", connId: "pg1", name: "Payment Production" };
  const eng = { kind: "engine", engine: "postgres" };
  const any = { kind: "any" };
  assert.deepEqual(R.candidateSources(src, CONNS).map((c) => c.id), ["pg1"]);
  assert.deepEqual(R.candidateSources(eng, CONNS).map((c) => c.id), ["pg1", "pg2"]);
  assert.deepEqual(R.candidateSources(any, CONNS).map((c) => c.id), ["pg1", "pg2", "my1", "sq1", "ms1"]);
  assert.deepEqual(R.candidateSources({ kind: "source", connId: "rd1", name: "x" }, CONNS), []);
  assert.deepEqual(R.candidateSources({ kind: "source", connId: "deleted", name: "x" }, CONNS), []);
  // the console's own source wins, then the one it ran on last time, then the first
  assert.equal(R.defaultSource(eng, CONNS, "pg2", "pg1").id, "pg2");
  assert.equal(R.defaultSource(eng, CONNS, "my1", "pg2").id, "pg2");
  assert.equal(R.defaultSource(eng, CONNS, null, null).id, "pg1");
  assert.equal(R.defaultSource(eng, CONNS, "rd1", "kf1").id, "pg1");
  assert.equal(R.defaultSource({ kind: "engine", engine: "mysql" }, CONNS.slice(0, 2), null, null), null);
  assert.equal(R.scopeChip(any, "pg1"), "any source");
  assert.equal(R.scopeChip(eng, "pg1"), "any PG");
  assert.equal(R.scopeChip({ kind: "engine", engine: "mssql" }, null), "any SQL Server");
  assert.equal(R.scopeChip(src, "pg1"), "this source");
  assert.equal(R.scopeChip(src, "pg2"), "Payment Production");
  assert.equal(R.scopeChip({ kind: "source", connId: "x", name: "" }, null), "a data source");
  const mysqlOnly = q({ scope: { kind: "source", connId: "my1", name: "M" } });
  assert.equal(R.runsHere(mysqlOnly, "pg1", CONNS), false);
  assert.equal(R.runsHere(mysqlOnly, "my1", CONNS), true);
  assert.equal(R.runsHere(mysqlOnly, "rd1", CONNS), false);
  assert.equal(R.runsHere(mysqlOnly, null, CONNS), true);
  assert.equal(R.runsHere(mysqlOnly, "nope", CONNS), true);
});

test("rules: parameters of a statement list are numbered like a console run", () => {
  assert.deepEqual(R.scanKeys("select :a, :b, :a", "postgres"), [{ key: ":a", style: "named" }, { key: ":b", style: "named" }]);
  assert.deepEqual(R.scanKeys("select ?, ?;\nselect ?;", "mysql").map((k) => k.key), ["?1", "?2", "?3"]);
  assert.deepEqual(R.scanKeys("select $1, $2, $1", "postgres").map((k) => k.key), ["$1", "$2"]);
  assert.deepEqual(R.scanKeys("select ':no', -- :no\n 1", "postgres"), []);
  assert.deepEqual(R.scanKeys("select :a", "redis"), []);
  assert.deepEqual(R.statementsOf("select 1; select 2", "postgres"), ["select 1", "select 2"]);
  const kept = [{ key: ":a", kind: "number", default: "5", defaultNull: false }, { key: ":gone", kind: "text", default: "x", defaultNull: false }];
  assert.deepEqual(R.syncParams("select :a, :b, :c", "postgres", kept, { ":b": "date" }), [
    kept[0],
    { key: ":b", kind: "date", default: "", defaultNull: false },
    { key: ":c", kind: "text", default: "", defaultNull: false },
  ]);
  assert.deepEqual(R.syncParams("select 1", "postgres", kept), []);
});

test("rules: default values, relative dates", () => {
  const now = new Date(2026, 11, 10, 23, 59);
  assert.equal(R.relativeDate("today", now), "2026-12-10");
  assert.equal(R.relativeDate("Today-30d", now), "2026-11-10");
  assert.equal(R.relativeDate("today+1d", now), "2026-12-11");
  assert.equal(R.relativeDate("today-2w", now), "2026-11-26");
  assert.equal(R.relativeDate("today+3W", now), "2026-12-31");
  assert.equal(R.relativeDate("today-365d", now), "2025-12-10");
  assert.equal(R.relativeDate("yesterday", now), null);
  assert.equal(R.relativeDate("today-30", now), null);
  assert.equal(R.relativeDate(" today ", new Date(2026, 0, 1, 0, 0)), "2026-01-01");
  const p = (kind, d, n = false) => ({ key: ":p", kind, default: d, defaultNull: n });
  assert.deepEqual(R.defaultValue(p("date", "today-30d"), now), { kind: "date", value: "2026-11-10", isNull: false });
  assert.deepEqual(R.defaultValue(p("date", "2026-01-02"), now), { kind: "date", value: "2026-01-02", isNull: false });
  assert.deepEqual(R.defaultValue(p("text", "today-30d"), now), { kind: "text", value: "today-30d", isNull: false });
  assert.deepEqual(R.defaultValue(p("number", "7"), now), { kind: "number", value: "7", isNull: false });
  assert.deepEqual(R.defaultValue(p("number", "7", true), now), { kind: "number", value: "", isNull: true });
  assert.equal(R.defaultTag(p("date", "today-30d")), "today − 30d");
  assert.equal(R.defaultTag(p("date", "today+2w")), "today + 2w");
  assert.equal(R.defaultTag(p("date", "today")), "today");
  assert.equal(R.defaultTag(p("date", "2026-01-01")), "default");
  assert.equal(R.defaultTag(p("text", "today")), "default");
  assert.equal(R.defaultTag(p("text", "", true)), "default NULL");
});

test("rules: prompt rows, values, validity", () => {
  const now = new Date(2026, 11, 10, 12);
  const sql = "SELECT * FROM refunds WHERE created_at >= :from_date AND status = :status AND n < :n AND x = ?";
  const saved = [{ key: ":from_date", kind: "date", default: "today-30d", defaultNull: false }, { key: ":status", kind: "text", default: "refunded", defaultNull: false }];
  const infos = [{ key: ":from_date", label: ":from_date", hint: "refunds.created_at · date", columnType: "date", kind: "date", style: "named", column: "", equality: false }, { key: ":n", label: ":n", hint: "refunds.n · bigint", columnType: "bigint", kind: "number", style: "named", column: "", equality: false }];
  const rows = R.paramRows(sql, "mysql", saved, infos, now);
  assert.deepEqual(rows.map((r) => [r.key, r.label, r.kind, r.value.value, r.tag, r.hint]), [
    [":from_date", ":from_date", "date", "2026-11-10", "today − 30d", "refunds.created_at · date"],
    [":status", ":status", "text", "refunded", "default", ""],
    [":n", ":n", "number", "", "", "refunds.n · bigint"],
    ["?1", "? #1", "text", "", "", ""],
  ]);
  assert.deepEqual(R.firstInvalid(rows, {}), { key: ":n", message: "Enter a value or choose NULL" });
  const ok = R.valuesOf(rows, { ":n": { kind: "number", value: "5", isNull: false }, "?1": { kind: "text", value: "x", isNull: false } });
  assert.equal(ok[":n"].value, "5");
  assert.equal(ok[":status"].value, "refunded");
  assert.equal(R.firstInvalid(rows, ok), null);
  assert.deepEqual(R.firstInvalid(rows, { ":n": { kind: "number", value: "abc", isNull: false } }), { key: ":n", message: "Not a number — the column is bigint" });
  assert.equal(R.valuesOf(rows)[":n"].value, "");
});

test("rules: run plan", () => {
  const now = new Date(2026, 11, 10);
  const mk = (over) => q({ scope: { kind: "engine", engine: "postgres" }, ...over });
  const plain = mk({ sql: "select 1", params: [], ask: true });
  const withP = mk({ ask: true });
  const lazy = mk({ ask: false });
  const rowsOf = (x) => R.paramRows(x.sql, "postgres", x.params, [], now);
  assert.deepEqual(R.planRun(plain, CONNS, "pg1", rowsOf(plain), "ask"), { source: CONNS[0], candidates: [CONNS[0], CONNS[1]], prompt: false, why: "" });
  assert.equal(R.planRun(withP, CONNS, "pg1", rowsOf(withP), "ask").why, "asks");
  assert.equal(R.planRun(withP, CONNS, "pg1", rowsOf(withP), "defaults").prompt, false);
  assert.equal(R.planRun(lazy, CONNS, "pg1", rowsOf(lazy), "ask").prompt, false);
  assert.equal(R.planRun(withP, CONNS.slice(2), "my1", rowsOf(withP), "ask").why, "no-source");
  const missing = mk({ sql: "select :nothing", params: [], ask: false });
  const numInfo = [{ key: ":nothing", label: ":nothing", hint: "", columnType: "int", kind: "number", style: "named", column: "", equality: false }];
  assert.equal(R.planRun(missing, CONNS, "pg1", R.paramRows(missing.sql, "postgres", [], numInfo, now), "defaults").why, "invalid");
  assert.equal(R.planRun(lazy, CONNS, "my1", rowsOf(lazy), "ask").source.id, "pg1");
  assert.equal(R.planRun({ ...lazy, lastRun: { at: 1, connId: "pg2", connName: "B", rows: 1, ms: 1, ok: true } }, CONNS, null, rowsOf(lazy), "ask").source.id, "pg2");
});

test("rules: a chart only reloads one read-only SELECT", () => {
  assert.equal(R.canReloadForChart("SELECT a, count(*) FROM t GROUP BY a", "postgres"), true);
  assert.equal(R.canReloadForChart("WITH x AS (SELECT 1) SELECT * FROM x", "postgres"), true);
  assert.equal(R.canReloadForChart("SELECT 1; SELECT 2", "postgres"), false);
  assert.equal(R.canReloadForChart("DELETE FROM t RETURNING *", "postgres"), false);
  assert.equal(R.canReloadForChart("WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d", "postgres"), false);
  assert.equal(R.canReloadForChart("INSERT INTO t SELECT 1 RETURNING 1", "postgres"), false);
  assert.equal(R.canReloadForChart("SELECT nextval('s')", "postgres"), false);
  assert.equal(R.canReloadForChart("SELECT * INTO new_t FROM t", "mssql"), false);
  assert.equal(R.canReloadForChart("GET key", "redis"), false);
  assert.equal(R.canReloadForChart("EXPLAIN ANALYZE SELECT 1", "postgres"), false);
});

// ============================================================ chart model

const col = (name, typeName) => ({ name, typeName });
const DAILY_COLS = [col("day", "date"), col("method", "text"), col("refunds", "int8"), col("amount", "numeric")];
function dailyRows() {
  const rows = [];
  for (let d = 0; d < 30; d++) {
    const day = new Date(Date.UTC(2026, 10, 8 + d)).toISOString().slice(0, 10);
    for (const [m, n] of [["card", 30 + (d % 7)], ["sepa", 12], ["paypal", 8]]) rows.push([day, m, n, n * 61.5]);
  }
  rows.push(["2026-11-13", null, 2, 96.4]);
  return rows;
}

test("chart: config normalisation", () => {
  assert.equal(C.normalizeChart(null), null);
  assert.equal(C.normalizeChart([]), null);
  assert.equal(C.normalizeChart({ junk: 1 }), null);
  assert.deepEqual(C.normalizeChart({ type: "bar", x: "r", y: "n", series: "s", agg: "avg", bucket: "week", sort: "asc", top: 5, nulls: "skip", extra: 1 }), { type: "bar", x: "r", y: "n", series: "s", agg: "avg", bucket: "week", sort: "asc", top: 5, nulls: "skip" });
  assert.deepEqual(C.normalizeChart({ type: "donut", x: "", y: 5, top: 99, agg: "median", bucket: "year", sort: "up", nulls: "maybe", series: "x".repeat(300) }), null);
  assert.deepEqual(C.normalizeChart({ top: 0.5 }), null);
  assert.deepEqual(C.normalizeChart({ top: 0 }), { top: 0 });
  assert.ok(C.sameChart({ type: "bar", x: "a" }, { x: "a", type: "bar" }));
  assert.ok(C.sameChart(null, undefined));
  assert.ok(!C.sameChart({ type: "bar" }, null));
  assert.ok(C.sameChart({ type: "bar", x: undefined }, { type: "bar" }));
});

test("chart: column kinds and the automatic suggestion", () => {
  const d = CM.chartData(DAILY_COLS, dailyRows(), false, null);
  assert.deepEqual(d.cols.map((c) => c.kind), ["date", "cat", "num", "num"]);
  const sg = CM.suggestChart(d);
  assert.deepEqual(sg, { type: "line", x: "day", y: "amount", series: "" });
  const reasons = CM.chartData([col("reason", "text"), col("refunds", "int8")], [["a", 3], ["b", 1]], false, null);
  assert.deepEqual(CM.suggestChart(reasons), { type: "bar", x: "reason", y: "refunds", series: "" });
  const one = CM.chartData([col("refunded_today", "numeric")], [[18420.5]], false, null);
  assert.deepEqual(CM.suggestChart(one), { type: "number", x: "", y: "refunded_today", series: "" });
  const pts = Array.from({ length: 40 }, (_, i) => ["p" + i, i % 3 ? "card" : "sepa", i * 2, i]);
  const sc = CM.chartData([col("id", "text"), col("method", "text"), col("amount", "numeric"), col("fee", "numeric")], pts, false, null);
  assert.deepEqual(CM.suggestChart(sc), { type: "scatter", x: "amount", y: "fee", series: "method" });
  const many = CM.chartData([col("id", "text"), col("m", "text"), col("a", "numeric"), col("f", "numeric")], pts.map((r, i) => [r[0], "m" + i, r[2], r[3]]), false, null);
  assert.equal(CM.suggestChart(many).series, "");
  const onlyText = CM.chartData([col("reason", "text")], [["a"], ["b"]], false, null);
  assert.deepEqual(CM.suggestChart(onlyText), { type: "bar", x: "reason", y: "", series: "" });
  assert.deepEqual(CM.suggestChart(CM.chartData([], [], false, null)), { type: "bar", x: "", y: "", series: "" });
  // type names vs what is inside
  const odd = CM.chartData([col("t", "time"), col("y", "year"), col("n", "numeric"), col("b", "boolean"), col("s", "text"), col("d", "timestamp")], [["14:30:00", 2024, "abc", true, "x", "2026-01-02 10:00:00"], [null, 2025, "1", false, null, "2026-01-03T00:00:00Z"]], false, null);
  assert.deepEqual(odd.cols.map((c) => c.kind), ["cat", "num", "cat", "cat", "cat", "date"]);
  assert.equal(CM.toNumber(true), 1);
  assert.equal(CM.toNumber("  "), null);
  assert.equal(CM.toNumber(NaN), null);
  assert.equal(CM.toNumber("1e3"), 1000);
  assert.equal(CM.toNumber(null), null);
  assert.equal(CM.dayOf("2026-11-08T10:00"), "2026-11-08");
  assert.equal(CM.dayOf(5), null);
});

test("chart: resolving saved settings against a result", () => {
  const d = CM.chartData(DAILY_COLS, dailyRows(), false, null);
  const auto = CM.resolveChart(d, null);
  assert.equal(auto.type, "line");
  assert.equal(auto.picked, false);
  assert.equal(auto.x, "day");
  assert.equal(auto.sort, "x");
  const bar = CM.resolveChart(d, { type: "bar", x: "method", y: "refunds", agg: "avg", top: 3 });
  assert.equal(bar.type, "bar");
  assert.equal(bar.picked, true);
  assert.equal(bar.sort, "desc");
  assert.equal(bar.agg, "avg");
  assert.equal(bar.top, 3);
  // columns that don't exist in this result fall back to the automatic ones
  const gone = CM.resolveChart(d, { type: "bar", x: "gone", y: "gone", series: "gone" });
  assert.equal(gone.x, "day");
  assert.equal(gone.y, "amount");
  assert.equal(gone.series, "");
  assert.equal(CM.resolveChart(d, { type: "bar", x: "refunds" }).x, "day");
  assert.equal(CM.resolveChart(d, { type: "bar", y: "method" }).y, "refunds");
  const sc = CM.resolveChart(d, { type: "scatter", x: "method", y: "refunds" });
  assert.deepEqual([sc.type, sc.x, sc.y], ["scatter", "refunds", "amount"]);
  assert.equal(CM.resolveChart(d, { type: "scatter", x: "refunds", y: "refunds" }).y, "amount");
  const num = CM.resolveChart(d, { type: "number", y: "method" });
  assert.deepEqual([num.type, num.y, num.x], ["number", "refunds", ""]);
  // a type the result can't draw becomes the suggestion
  const text = CM.chartData([col("a", "text")], [["x"], ["y"]], false, null);
  assert.equal(CM.resolveChart(text, { type: "scatter" }).type, "bar");
  assert.equal(CM.resolveChart(text, { type: "number" }).type, "bar");
  assert.equal(CM.resolveChart(d, { type: "bar", x: "method", series: "-" }).series, "");
  assert.equal(CM.resolveChart(d, { type: "bar", x: "day", series: "method" }).series, "method");
  assert.equal(CM.resolveChart(d, { type: "pie", x: "method", series: "day" }).series, "");
  assert.equal(CM.resolveChart(d, { type: "bar", x: "day", series: "day" }).series, "");
  // problems
  assert.equal(CM.typeProblem(d, auto, "bar"), "");
  assert.equal(CM.typeProblem(d, auto, "line"), "");
  assert.equal(CM.typeProblem(d, bar, "line"), "X is a category: lines would imply an order. Use bars.");
  assert.equal(CM.typeProblem(d, auto, "pie"), "Time goes on an axis, not in slices.");
  assert.equal(CM.typeProblem(d, CM.resolveChart(d, { type: "bar", x: "day", series: "method" }), "pie"), "Pie shows one series. Remove the split.");
  assert.equal(CM.typeProblem(d, { ...auto, series: "method", xCol: d.cols[1] }, "pie"), "Pie shows one series. Remove the split.");
  assert.equal(CM.typeProblem(d, bar, "pie"), "");
  assert.equal(CM.typeProblem(d, auto, "scatter"), "");
  assert.equal(CM.typeProblem(text, CM.resolveChart(text, null), "scatter"), "Needs two numeric columns.");
  assert.equal(CM.typeProblem(text, CM.resolveChart(text, null), "number"), "Needs a numeric column.");
  assert.equal(CM.typeProblem(d, auto, "number"), "");
  const one = CM.chartData([col("v", "numeric")], [[1]], false, null);
  assert.match(CM.typeProblem(one, CM.resolveChart(one, null), "bar"), /One value/);
  assert.equal(CM.typeProblem(one, CM.resolveChart(one, null), "number"), "");
});

test("chart: aggregation", () => {
  const d = CM.chartData(DAILY_COLS, dailyRows(), false, null);
  // line per day, summed
  const a = CM.aggregate(d, CM.resolveChart(d, { type: "line", y: "refunds" }));
  assert.equal(a.cats.length, 30);
  assert.equal(a.cats[0], "2026-11-08");
  assert.equal(a.bucket, "day");
  assert.equal(a.isDate, true);
  assert.equal(a.label("2026-11-08"), "Nov 8");
  assert.equal(a.series.length, 1);
  assert.equal(a.series[0].name, "sum(refunds)");
  assert.equal(a.nullRows, 0);
  const total = a.series[0].vals.reduce((p, q2) => p + q2, 0);
  assert.equal(total, dailyRows().reduce((p, r) => p + r[2], 0));
  // per method (series), NULL kept as (null) and last
  const per = CM.aggregate(d, CM.resolveChart(d, { type: "bar", x: "day", y: "refunds", series: "method" }));
  assert.deepEqual(per.series.map((s) => s.name), ["card", "sepa", "paypal", "(null)"]);
  assert.equal(per.series[3].color, -1);
  // NULL skipped
  const skip = CM.aggregate(d, CM.resolveChart(d, { type: "bar", x: "day", y: "refunds", series: "method", nulls: "skip" }));
  assert.deepEqual(skip.series.map((s) => s.name), ["card", "sepa", "paypal"]);
  assert.equal(skip.nullRows, 1);
  // weeks and months
  const wk = CM.aggregate(d, CM.resolveChart(d, { type: "line", y: "refunds", bucket: "week" }));
  assert.equal(wk.bucket, "week");
  assert.ok(wk.cats.length >= 4 && wk.cats.length <= 6);
  assert.equal(wk.cats[0], "2026-11-02");
  assert.equal(wk.label("2026-11-02"), "wk of Nov 2");
  const mo = CM.aggregate(d, CM.resolveChart(d, { type: "line", y: "refunds", bucket: "month" }));
  assert.deepEqual(mo.cats, ["2026-11", "2026-12"]);
  assert.equal(mo.label("2026-12"), "Dec 2026");
  // aggregations
  const cat = CM.chartData([col("k", "text"), col("v", "numeric")], [["a", 1], ["a", 3], ["b", null], ["b", 5], ["c", null]], false, null);
  const val = (agg) => CM.aggregate(cat, CM.resolveChart(cat, { type: "bar", x: "k", y: "v", agg, sort: "x" })).series[0].vals;
  assert.deepEqual(val("sum"), [4, 5, 0]);
  assert.deepEqual(val("avg"), [2, 5, 0]);
  assert.deepEqual(val("count"), [2, 2, 1]);
  assert.deepEqual(val("min"), [1, 5, 0]);
  assert.deepEqual(val("max"), [3, 5, 0]);
  // no numeric column: rows are counted
  const names = CM.chartData([col("reason", "text")], [["a"], ["a"], ["b"], [null]], false, null);
  const cnt = CM.aggregate(names, CM.resolveChart(names, null));
  assert.deepEqual(cnt.cats, ["a", "b", "(null)"]);
  assert.deepEqual(cnt.series[0].vals, [2, 1, 1]);
  assert.equal(cnt.series[0].name, "count");
  // top N with Others, (null) last
  const lots = CM.chartData([col("k", "text"), col("v", "int8")], [..."abcdefghijkl"].map((k, i) => [k, 100 - i * 5]).concat([[null, 1]]), false, null);
  const t5 = CM.aggregate(lots, CM.resolveChart(lots, { top: 5 }));
  assert.deepEqual(t5.cats, ["a", "b", "c", "d", "e", "Others", "(null)"]);
  assert.equal(t5.otherN, 7);
  assert.equal(t5.series[0].vals[5], [..."fghijkl"].reduce((p, _, i) => p + 100 - (i + 5) * 5, 0));
  const all = CM.aggregate(lots, CM.resolveChart(lots, { top: 0 }));
  assert.equal(all.cats.length, 13);
  assert.equal(all.otherN, 0);
  const pie = CM.aggregate(lots, CM.resolveChart(lots, { type: "pie", top: 8 }));
  assert.equal(pie.cats.length, 7);
  // sorting
  assert.equal(CM.aggregate(lots, CM.resolveChart(lots, { sort: "asc", top: 0 })).cats[0], "l");
  assert.equal(CM.aggregate(lots, CM.resolveChart(lots, { sort: "x", top: 0 })).cats[0], "a");
  // series beyond five fold into Others
  const rows = [];
  for (let i = 0; i < 8; i++) rows.push(["x", "s" + i, 10 - i]);
  rows.push(["x", null, 1]);
  const ser = CM.chartData([col("k", "text"), col("s", "text"), col("v", "int8")], rows, false, null);
  const folded = CM.aggregate(ser, CM.resolveChart(ser, { type: "bar", x: "k", y: "v", series: "s" }));
  assert.deepEqual(folded.series.map((s) => s.name), ["s0", "s1", "s2", "s3", "Others", "(null)"]);
  assert.equal(folded.series[4].vals[0], 6 + 5 + 4 + 3);
  assert.equal(folded.series[4].color, -1);
  // dates that don't parse count as NULL
  const bad = CM.chartData([col("d", "date"), col("v", "int8")], [["2026-01-01", 1], ["2026-01-02", 2]], false, null);
  bad.rows.push([null, 3]);
  assert.equal(CM.aggregate(bad, CM.resolveChart(bad, null)).nullRows, 1);
  assert.equal(CM.autoBucket([]), "day");
  assert.equal(CM.autoBucket(["2026-01-01", "2026-06-01"]), "week");
  assert.equal(CM.autoBucket(["2026-01-01", "2028-03-01"]), "month");
  assert.equal(CM.autoBucket(["2026-06-01", "2026-01-01"]), "week");
});

test("chart: numbers", () => {
  assert.equal(CM.fmtNum(1234567), "1,234,567");
  assert.equal(CM.fmtNum(1234.5678), "1,234.57");
  assert.equal(CM.fmtNum(null), "—");
  assert.equal(CM.fmtNum(NaN), "—");
  assert.equal(CM.shortNum(1_500_000_000), "1.5B");
  assert.equal(CM.shortNum(1_500_000), "1.5M");
  assert.equal(CM.shortNum(12_400), "12k");
  assert.equal(CM.shortNum(1_500), "1.5k");
  assert.equal(CM.shortNum(12.345), "12.35");
  assert.deepEqual(CM.niceTicks(0), [0, 1]);
  assert.deepEqual(CM.niceTicks(Infinity), [0, 1]);
  assert.deepEqual(CM.niceTicks(100), [0, 25, 50, 75, 100]);
  assert.deepEqual(CM.niceTicks(412), [0, 200, 400, 600]);
  assert.deepEqual(CM.niceTicks(8), [0, 2, 4, 6, 8]);
  assert.ok(CM.niceTicks(0.3).every((v) => v >= 0));
  assert.equal(CM.fitLabel("short", 10), "short");
  assert.equal(CM.fitLabel("subscription_cancel", 10), "subscript…");
  assert.equal(CM.fitLabel("日本語日本語日本語", 4), "日本語…");
});

const SIZE = { w: 720, h: 330 };
const layout = (d, cfg) => CM.layoutChart(d, CM.resolveChart(d, cfg), SIZE);
const insideSvg = (l) => {
  for (const x of l.labels) assert.ok(Number.isFinite(x.x) && Number.isFinite(x.y), JSON.stringify(x));
  for (const m of l.marks) assert.ok(!/NaN|Infinity|undefined/.test(m.d), m.d.slice(0, 100));
  assert.ok(!/NaN|Infinity|undefined/.test(l.grid + l.base));
  for (const h of l.hits) assert.ok([h.x, h.y, h.w, h.h, h.tip.x, h.tip.y].every(Number.isFinite));
};

test("chart: layouts of every type", () => {
  const d = CM.chartData(DAILY_COLS, dailyRows(), false, null);
  for (const cfg of [null, { type: "line", series: "method" }, { type: "area", y: "refunds" }, { type: "area", series: "method" }, { type: "bar", x: "method", y: "refunds" }, { type: "bar", x: "day", y: "refunds", series: "method", bucket: "week" }, { type: "pie", x: "method", y: "refunds" }, { type: "scatter", x: "refunds", y: "amount" }, { type: "number", y: "amount" }]) {
    const l = layout(d, cfg);
    insideSvg(l);
    assert.ok(l.points > 0, JSON.stringify(cfg));
  }
  const line = layout(d, { type: "line", series: "method" });
  assert.equal(line.marks.length, 4);
  assert.equal(line.legend.length, 4);
  assert.ok(line.banner.includes("1 row with NULL method shown as “(null)”."));
  assert.equal(line.hits.length, 30);
  assert.ok(line.hits[3].rule && line.hits[3].dots && line.hits[3].tip.rows.at(-1).name === "total");
  assert.equal(layout(d, { type: "line", series: "method", nulls: "skip" }).banner, "1 row with NULL skipped.");
  const area = layout(d, { type: "area", series: "method" });
  assert.equal(area.marks.length, 4);
  assert.ok(area.marks.every((m) => m.fillOpacity === 0.55));
  assert.equal(layout(d, { type: "area", y: "refunds" }).marks[0].fillOpacity, 0.22);
  // vertical bars: value labels for ≤ 12 categories, horizontal when the labels are long
  const bar = layout(d, { type: "bar", x: "method", y: "refunds" });
  assert.equal(bar.hits.length, 4);
  assert.ok(bar.labels.some((x) => x.role === "value"));
  const reasons = CM.chartData([col("reason", "text"), col("refunds", "int8")], [["customer_request", 412], ["duplicate", 233], ["fraud", 87], [null, 3]], false, null);
  const hbar = layout(reasons, null);
  assert.ok(hbar.labels.some((x) => x.anchor === "end" && x.role === "cat"));
  assert.ok(hbar.labels.some((x) => x.role === "grey"), "(null) is greyed");
  assert.equal(hbar.marks.at(-1).fill, -1);
  // pie
  const pie = layout(d, { type: "pie", x: "method", y: "refunds" });
  assert.equal(pie.marks.length, 4);
  assert.ok(pie.labels.some((x) => x.role === "title" && x.t === CM.shortNum(dailyRows().reduce((p, r) => p + r[2], 0))));
  const whole = layout(CM.chartData([col("k", "text"), col("v", "int8")], [["only", 5]], false, null), { type: "pie" });
  assert.equal(whole.marks.length, 1);
  assert.ok(/A\d+ \d+ 0 1 1/.test(whole.marks[0].d));
  insideSvg(whole);
  // number
  const nl = layout(CM.chartData([col("v", "numeric")], [[18420.5]], false, null), null);
  assert.deepEqual(nl.number, { label: "v", value: "18,420.5", sub: "1 row × 1 column → shown as a number" });
  const nl2 = layout(d, { type: "number", y: "refunds" });
  assert.match(nl2.number.label, /sum of 91 rows/);
  assert.equal(nl2.number.sub, "Sum over all loaded rows");
  // empty result
  const empty = CM.chartData(DAILY_COLS, [], false, null);
  assert.equal(layout(empty, null).marks.length, 0);
  assert.equal(layout(empty, { type: "pie" }).marks.length, 0);
  // truncated
  const cut = CM.chartData(DAILY_COLS, dailyRows(), true, 8214);
  assert.match(layout(cut, { type: "line", series: "method", nulls: "skip" }).banner, /Charted from the 91 rows loaded so far, of 8,214\. Load all to chart everything \(up to 50,000 rows\)/);
  assert.match(layout(CM.chartData(DAILY_COLS, dailyRows(), true, null), null).banner, /loaded so far\. Load all/);
  assert.match(layout(cut, { type: "number" }).banner, /Load all/);
  const others = CM.chartData([col("k", "text"), col("v", "int8")], [..."abcdefghijkl"].map((k) => [k, 1]), false, null);
  assert.ok(layout(others, { top: 3 }).banner.includes("Others = 9 smaller categories."));
  assert.equal(layout(CM.chartData([col("k", "text"), col("v", "int8")], [["a", 1]], false, null), null).points, 1);
});

test("chart: scatter", () => {
  const pts = Array.from({ length: 90 }, (_, i) => ["p" + i, ["card", "sepa", "paypal"][i % 3], 8 + i * 4.5, 0.3 + i * 0.07]);
  const d = CM.chartData([col("id", "text"), col("method", "text"), col("amount", "numeric"), col("fee", "numeric")], pts, true, 8214);
  const l = layout(d, null);
  insideSvg(l);
  assert.equal(l.marks.length, 3);
  assert.equal(l.legend.length, 3);
  assert.equal(l.hits.length, 90);
  assert.equal(l.points, 90);
  assert.ok(l.hits[0].dots && l.hits[0].tip.title === "card");
  assert.match(l.banner, /Charted from the 90 rows/);
  const plain = layout(d, { type: "scatter", series: "-" });
  assert.equal(plain.marks.length, 1);
  assert.equal(plain.hits[0].tip.title, "row 1");
  // many points: compact dots, hover targets thinned
  const big = Array.from({ length: 6000 }, (_, i) => ["p", "card", i, i % 97]);
  const bd = CM.chartData([col("id", "text"), col("method", "text"), col("a", "numeric"), col("f", "numeric")], big, false, null);
  const bl = layout(bd, null);
  assert.equal(bl.marks[0].dots, true);
  assert.ok(bl.hits.length <= 1500);
  // rows without numbers are skipped
  const holes = CM.chartData([col("a", "numeric"), col("b", "numeric")], [[1, 2], [null, 3], [4, null], [5, 6]], false, null);
  const hl = layout(holes, { type: "scatter" });
  assert.equal(hl.points, 2);
  assert.match(hl.banner, /2 rows without a number skipped/);
  const one = layout(CM.chartData([col("a", "numeric"), col("b", "numeric")], [[1, 2], [null, 3]], false, null), { type: "scatter" });
  assert.match(one.banner, /1 row without a number skipped/);
  // more than five colours: no split
  const spread = pts.map((r, i) => [r[0], "m" + i, r[2], r[3]]);
  const sd = CM.chartData([col("id", "text"), col("method", "text"), col("amount", "numeric"), col("fee", "numeric")], spread, false, null);
  assert.equal(layout(sd, { type: "scatter", series: "method" }).legend.length, 5);
});

test("chart: titles, notes, data text", () => {
  const d = CM.chartData(DAILY_COLS, dailyRows(), false, null);
  const t = (cfg) => CM.chartTitle(d, CM.resolveChart(d, cfg));
  assert.equal(t(null), "sum(amount) by day");
  assert.equal(t({ series: "method", y: "refunds", bucket: "month" }), "sum(refunds) by month, per method");
  assert.equal(t({ type: "scatter" }), "amount vs refunds");
  assert.equal(t({ type: "number", y: "refunds" }), "refunds");
  assert.equal(t({ type: "bar", x: "method" }), "sum(amount) by method");
  const names = CM.chartData([col("reason", "text")], [["a"]], false, null);
  assert.equal(CM.chartTitle(names, CM.resolveChart(names, null)), "count(*) by reason");
  const note = (cfg) => CM.autoNote(CM.resolveChart(d, cfg));
  assert.equal(note(null), "Suggested from the columns: a date and numbers");
  assert.equal(note({ type: "bar" }), "Picked by you · the “auto” type goes back");
  assert.equal(CM.autoNote(CM.resolveChart(names, null)), "Suggested from the columns: text only, so rows are counted");
  assert.equal(CM.autoNote(CM.resolveChart(CM.chartData([col("k", "text"), col("v", "int8")], [["a", 1]], false, null), null)), "Suggested from the columns: text and a number");
  const pts = CM.chartData([col("a", "numeric"), col("b", "numeric")], Array.from({ length: 40 }, (_, i) => [i, i]), false, null);
  assert.equal(CM.autoNote(CM.resolveChart(pts, null)), "Suggested from the columns: two numbers");
  assert.equal(CM.autoNote(CM.resolveChart(CM.chartData([col("v", "numeric")], [[1]], false, null), null)), "Suggested from the columns: a single value");
  assert.equal(CM.autoNote({ ...CM.resolveChart(d, null), type: "pie", suggested: "pie" }), "Suggested from the columns: your choice");
  const tsv = CM.chartDataTsv(d, CM.resolveChart(d, { type: "line", y: "refunds", series: "method" }));
  assert.equal(tsv.rows, 30);
  assert.equal(tsv.text.split("\n")[0], "day\tcard\tsepa\tpaypal\t(null)");
  const raw = CM.chartDataTsv(CM.chartData([col("a", "numeric"), col("b", "numeric"), col("c", "text")], [[1, 2, "x\ty"], [3, null, null]], false, null), { type: "scatter", x: "a", y: "b", series: "c" });
  assert.equal(raw.text, "a\tb\tc\n1\t2\tx y\n3\t\t\n");
  assert.equal(CM.chartDataTsv(CM.chartData([col("v", "numeric")], [[5]], false, null), { type: "number", y: "v" }).text, "v\n5\n");
  assert.equal(CM.chartDataTsv(d, CM.resolveChart(d, { type: "scatter", x: "refunds", y: "amount" })).text.split("\n")[0], "refunds\tamount");
});

test("chart svg: escaped, standalone, themed", () => {
  const evil = '</text><script>alert(1)</script>"&\'';
  const d = CM.chartData([col("k", "text"), col("v", "int8")], [[evil, 5], ["b", 3]], false, null);
  const l = layout(d, null);
  for (const bg of ["dark", "light", "none"]) {
    const doc = CS.chartDocument(l, { title: evil, subtitle: evil, bg, header: true });
    assert.ok(!doc.svg.includes("<script>"), bg);
    assert.ok(doc.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
    assert.ok(doc.svg.includes("&lt;script&gt;"));
    assert.equal(doc.svg.includes('<rect width='), bg !== "none");
    assert.ok(doc.width > l.size.w && doc.height > l.size.h);
    assert.ok(!/NaN|undefined/.test(doc.svg));
  }
  const plain = CS.chartDocument(l, { title: "t", subtitle: "s", bg: "dark", header: false });
  assert.equal(plain.width, l.size.w);
  assert.ok(!plain.svg.includes(">t</text>"));
  assert.equal(CS.chartTheme("light").bg, "#ffffff");
  assert.equal(CS.chartTheme("none").bg, "");
  assert.equal(CS.chartTheme("none").text, CS.chartTheme("dark").text);
  assert.equal(CS.paint(CS.chartTheme("dark"), 7), CS.chartTheme("dark").pal[2]);
  assert.equal(CS.paint(CS.chartTheme("dark"), -1), "#6e6e76");
  assert.equal(CS.paint(CS.chartTheme("dark"), -2), "none");
  assert.equal(CS.paint(CS.chartTheme("dark"), -3), "#f2f2f5");
  // every chart type renders and legends / numbers are drawn
  const daily = CM.chartData(DAILY_COLS, dailyRows(), false, null);
  for (const cfg of [{ type: "line", series: "method" }, { type: "pie", x: "method", y: "refunds" }, { type: "scatter", x: "refunds", y: "amount" }, { type: "number", y: "amount" }, { type: "bar", x: "method", y: "refunds" }]) {
    const svg = CS.chartDocument(layout(daily, cfg), { title: "T", subtitle: "S", bg: "light", header: true }).svg;
    assert.ok(svg.endsWith("</svg>"));
    assert.ok(!/NaN|Infinity|undefined/.test(svg), JSON.stringify(cfg));
  }
  const num = CS.chartDocument(layout(CM.chartData([col("v", "numeric")], [[7]], false, null), null), { title: "T", subtitle: "S", bg: "dark", header: false }).svg;
  assert.ok(num.includes(">7</text>"));
  const screen = CS.chartScreenSvg(l, evil);
  assert.ok(screen.includes('class="qc-svg"') && !screen.includes("<script>"));
  const long = CS.chartDocument({ ...l, legend: [{ name: "a-very-long-series-name-here", color: 0 }, { name: "short", color: 1 }] }, { title: "T", subtitle: "S", bg: "dark", header: true }).svg;
  assert.ok(long.includes("a-very-long-ser…"));
  assert.ok(CS.pngScale({ w: 720, h: 330 }) === 2);
  assert.ok(CS.pngScale({ w: 20000, h: 100 }) <= 0.8);
  assert.ok(CS.pngScale({ w: 10000, h: 10000 }) < 1.1);
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
