// Node tests of the v0.25 smarter SQL editor pure logic (board AB; CONTRACT.md "v0.25 — smarter SQL editor"): the
// statement scope resolver (src/ui/sqlScope.ts), the catalog / completion / inspections / quick fixes / symbols
// (insightCore.ts) and Settings › Code insight (insightSettings.ts). Quick fixes are SQL text: every fix is applied to
// its statement here and the result compared verbatim (golden), per dialect, with hostile identifiers.
// Run: node scripts/test-insight.mjs   (Node ≥ 22.18)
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
}`),
);

const S = await import("../src/ui/sqlScope.ts");
const I = await import("../src/ui/insightCore.ts");
const C = await import("../src/ui/insightSettings.ts");
const K = await import("../src/ui/keywordSection.ts");
const { EditorState } = await import("@codemirror/state");
const { sql: sqlLang, PostgreSQL } = await import("@codemirror/lang-sql");
const { CompletionContext } = await import("@codemirror/autocomplete");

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

// ------------------------------------------------------------------ fixtures: the board's payment schema

const col = (name, dataType, nullable = false, defaultValue = null) => ({ name, dataType, nullable, defaultValue });
const fk = (name, columns, refTable, refColumns = ["id"], refSchema = null) => ({ name, columns, refSchema, refTable, refColumns });
const tbl = (name, columns, o = {}) => ({ name, kind: o.kind ?? "table", columns, primaryKey: o.pk ?? ["id"], indexes: o.indexes ?? [], foreignKeys: o.fks ?? [], comment: o.comment ?? null });

const PUBLIC = {
  name: "public",
  routines: [],
  sequences: [],
  tables: [
    tbl("payments", [col("id", "bigint"), col("checkout_id", "bigint"), col("customer_id", "bigint", true), col("amount", "numeric(12,2)"), col("currency", "character(3)", false, "'EUR'::bpchar"), col("status", "payment_status", false, "'pending'"), col("method", "text"), col("psp_reference", "text", true), col("created_at", "timestamp with time zone", false, "now()"), col("captured_at", "timestamp with time zone", true)], {
      fks: [fk("payments_checkout_id_fkey", ["checkout_id"], "checkouts"), fk("payments_customer_id_fkey", ["customer_id"], "customers")],
      indexes: [{ name: "payments_pkey", columns: ["id"], unique: true, primary: true }],
      comment: "One row per payment attempt.",
    }),
    tbl("refunds", [col("id", "bigint"), col("payment_id", "bigint"), col("amount", "numeric(12,2)"), col("reason", "text", true), col("status", "refund_status", false, "'requested'"), col("created_at", "timestamp with time zone", false, "now()")], {
      fks: [fk("refunds_payment_id_fkey", ["payment_id"], "payments")],
      indexes: [{ name: "refunds_pkey", columns: ["id"], unique: true, primary: true }, { name: "refunds_payment_id_idx", columns: ["payment_id"], unique: false, primary: false }],
      comment: "Refunds issued against captured payments.",
    }),
    tbl("checkouts", [col("id", "bigint"), col("customer_id", "bigint"), col("merchant_id", "bigint"), col("total", "numeric"), col("created_at", "timestamp with time zone")], { fks: [fk("checkouts_customer_id_fkey", ["customer_id"], "customers"), fk("checkouts_merchant_id_fkey", ["merchant_id"], "merchants")] }),
    tbl("customers", [col("id", "bigint"), col("email", "text")]),
    tbl("disputes", [col("id", "bigint"), col("payment_id", "bigint")], { fks: [fk("disputes_payment_id_fkey", ["payment_id"], "payments")], indexes: [{ name: "disputes_payment_id_key", columns: ["payment_id"], unique: true, primary: false }] }),
    tbl("merchants", [col("id", "bigint"), col("name", "text")]),
    tbl("payment_events", [col("id", "bigint"), col("payment_id", "bigint"), col("type", "text"), col("payload", "jsonb"), col("source", "text"), col("created_at", "timestamp with time zone")], { fks: [fk("payment_events_payment_id_fkey", ["payment_id"], "payments")] }),
    tbl("v_open", [col("id", "bigint")], { kind: "view", pk: [] }),
  ],
};
const BILLING = {
  name: "billing",
  routines: [],
  sequences: [],
  tables: [
    tbl("invoices", [col("id", "bigint"), col("checkout_id", "bigint"), col("number", "text"), col("total", "numeric"), col("issued_at", "date")], { fks: [fk("invoices_checkout_id_fkey", ["checkout_id"], "checkouts", ["id"], "public")], indexes: [{ name: "invoices_checkout_id_key", columns: ["checkout_id"], unique: true, primary: false }], comment: "One invoice per completed checkout." }),
    tbl("invoice_lines", [col("id", "bigint"), col("invoice_id", "bigint")], { fks: [fk("invoice_lines_invoice_id_fkey", ["invoice_id"], "invoices")] }),
    tbl("tax_rates", [col("country", "text")], { pk: [] }),
  ],
};
const stat = (schema, name, rows, extra = {}) => ({ schema, name, rows, totalBytes: null, lastAnalyze: null, lastAutoanalyze: null, ...extra });
const NOW = Date.parse("2026-12-10T12:00:00Z");
const STATS = new Map(
  [
    stat("public", "payments", 83_200_000),
    stat("public", "refunds", 2_100_000, { totalBytes: 640 * 1024 * 1024, lastAutoanalyze: "2026-12-10T11:25:00Z" }),
    stat("public", "checkouts", 64_000_000),
    stat("public", "customers", 9_800_000),
    stat("public", "disputes", 118_000),
    stat("public", "merchants", 18_000),
    stat("public", "payment_events", 310_000_000, { lastAnalyze: "2026-12-10T09:00:00Z" }),
    stat("billing", "invoices", 12_000_000),
  ].map((s) => [s.schema + "." + s.name, s]),
);
const CAT = I.buildCatalog("postgres", [PUBLIC, BILLING], "public", STATS);
const OPTS = { fkJoins: true, details: true, qualify: true, alias: "init" };
const ALL_ON = { unknown: true, ambiguous: true, nowhere: true, star: true, nulleq: true, groupby: true, unused: true };
const IOPTS = { enabled: ALL_ON, starRows: 1_000_000, dbLabel: "payments", schemaAge: "2 min ago", now: NOW };

/** Completions at the "|" marker. */
function complete(sqlWithCaret, o = OPTS, cat = CAT, driver = "postgres") {
  const pos = sqlWithCaret.indexOf("|");
  const sql = sqlWithCaret.slice(0, pos) + sqlWithCaret.slice(pos + 1);
  return I.completeAt(cat, S.parseStatement(sql, driver), pos, o);
}
const problems = (sql, o = IOPTS, cat = CAT, driver = "postgres") => I.inspect(cat, S.parseStatement(sql, driver), o);
/** The statement with a fix's edits applied. */
function applyFix(sql, f) {
  let out = sql;
  for (const e of [...f.edits].sort((a, b) => b.from - a.from)) out = out.slice(0, e.from) + e.insert + out.slice(e.to);
  return out;
}

// ------------------------------------------------------------------ board scene 1: JOIN completion

test("JOIN after FROM payments p: FK-related tables first with alias and ON, then others by name", () => {
  const r = complete("SELECT p.id, p.amount, p.method\nFROM payments p\nJOIN |");
  assert.equal(r.foot, "join");
  const rel = r.items.filter((x) => x.section === "Related by foreign key");
  assert.deepEqual(
    rel.map((x) => x.apply),
    ["checkouts c ON c.id = p.checkout_id", "customers c ON c.id = p.customer_id", "refunds r ON r.payment_id = p.id", "disputes d ON d.payment_id = p.id", "payment_events pe ON pe.payment_id = p.id"],
  );
  assert.equal(rel[2].extra, " r ON r.payment_id = p.id");
  assert.equal(rel[2].onAt, "refunds r ON ".length);
  assert.equal(rel[2].info.title, "refunds_payment_id_fkey");
  assert.deepEqual(rel[2].info.rows, [
    { k: "Key", v: "refunds.payment_id → payments.id", tone: "type" },
    { k: "Joins", v: "one payments → many refunds", tone: "plain" },
    { k: "Rows", v: "~2.1M (estimate)", tone: "num" },
  ]);
  assert.equal(rel[2].info.comment, "Inserts: JOIN refunds r ON r.payment_id = p.id");
  assert.equal(rel[3].info.rows[1].v, "one payments → at most one disputes");
  assert.equal(rel[0].info.rows[1].v, "many payments → one checkouts");
  assert.equal(rel[1].info.rows[1].v, "many payments → zero or one customers");
  const others = r.items.filter((x) => x.section === "Other tables");
  assert.deepEqual(others.map((x) => x.label), ["merchants", "v_open", "billing.invoice_lines", "billing.invoices", "billing.tax_rates"]);
  assert.equal(others[0].apply, "merchants m ON ");
  assert.equal(others[0].info.rows[0].v, "no foreign key to payments");
});

test("second JOIN: alias clash (customers → cu), one item per key path", () => {
  const r = complete("SELECT p.id FROM payments p\nJOIN checkouts c ON c.id = p.checkout_id\nLEFT JOIN |");
  const rel = r.items.filter((x) => x.section === "Related by foreign key").map((x) => x.apply);
  assert.deepEqual(rel, ["customers cu ON cu.id = c.customer_id", "merchants m ON m.id = c.merchant_id", "billing.invoices i ON i.checkout_id = c.id", "customers cu ON cu.id = p.customer_id", "refunds r ON r.payment_id = p.id", "disputes d ON d.payment_id = p.id", "payment_events pe ON pe.payment_id = p.id"]);
  assert.equal(r.items[0].info.comment, "Inserts: LEFT JOIN customers cu ON cu.id = c.customer_id");
});

test("JOIN completion: FK suggestions off, alias styles", () => {
  const off = complete("SELECT 1 FROM payments p JOIN |", { ...OPTS, fkJoins: false });
  assert.ok(off.items.every((x) => x.section === "Other tables"));
  assert.ok(off.items.some((x) => x.apply === "refunds r ON "));
  const first = complete("SELECT 1 FROM payments p JOIN |", { ...OPTS, alias: "first" });
  assert.equal(first.items.find((x) => x.label === "payment_events").apply, "payment_events pa ON pa.payment_id = p.id");
  const none = complete("SELECT 1 FROM payments p JOIN |", { ...OPTS, alias: "none" });
  assert.equal(none.items.find((x) => x.label === "refunds").apply, "refunds ON refunds.payment_id = p.id");
  assert.equal(none.items.find((x) => x.label === "merchants").apply, "merchants ON ");
  const empty = complete("SELECT 1 FROM nothing_here n JOIN |");
  assert.equal(empty.items[0].info.rows[0].v, "no table in FROM yet");
});

// ------------------------------------------------------------------ board scene 2: columns & names

test("alias. lists that table's columns with types, keys and nullability", () => {
  const r = complete("SELECT p.|\nFROM payments p\nJOIN refunds r ON r.payment_id = p.id");
  assert.equal(r.items.length, 10);
  assert.equal(r.items[0].section, "p = payments · 10 columns");
  const cust = r.items.find((x) => x.label === "customer_id");
  assert.equal(cust.detail, "bigint · null");
  assert.equal(cust.badge, "FK");
  assert.equal(cust.extra, "  → customers.id");
  assert.equal(r.items[0].badge, "PK");
  assert.equal(r.items.find((x) => x.label === "created_at").detail, "timestamptz");
  assert.deepEqual(cust.info.commentOf, { schema: "public", table: "payments", column: "customer_id" });
  assert.deepEqual(r.items.find((x) => x.label === "currency").info.rows, [
    { k: "Type", v: "character(3)", tone: "type" },
    { k: "Null", v: "NOT NULL", tone: "plain" },
    { k: "Default", v: "'EUR'::bpchar", tone: "num" },
  ]);
  const plain = complete("SELECT r.|\nFROM payments p\nJOIN refunds r ON r.payment_id = p.id", { ...OPTS, details: false });
  assert.equal(plain.items[0].detail, "");
  assert.equal(plain.items[0].badge, "");
});

test("bare column in several joined tables is offered qualified", () => {
  const r = complete("SELECT p.id, r.amount AS refunded FROM payments p JOIN refunds r ON r.payment_id = p.id WHERE amo|");
  const amb = r.items.filter((x) => x.section === "In 2 joined tables — qualified");
  assert.ok(amb.some((x) => x.label === "p.amount" && x.apply === "p.amount"));
  assert.ok(amb.some((x) => x.label === "r.amount"));
  assert.ok(r.items.some((x) => x.label === "method" && x.section === "Columns" && x.note === "p = payments, r = refunds"));
  assert.ok(r.items.some((x) => x.label === "p" && x.detail === "alias of payments"));
  const off = complete("SELECT 1 FROM payments p JOIN refunds r ON r.payment_id = p.id WHERE amo|", { ...OPTS, qualify: false });
  assert.equal(off.items.filter((x) => x.section === "Ambiguous (qualifying is off)" && x.label === "amount").length, 1);
});

test("tables outside the search_path come schema-qualified; schema. lists its tables", () => {
  const r = complete("SELECT i.number FROM bill|");
  const inv = r.items.find((x) => x.label === "billing.invoices");
  assert.equal(inv.section, "Not on the search_path");
  assert.equal(inv.note, "inserted with schema");
  assert.equal(inv.detail, "table · ~12M rows");
  assert.equal(inv.apply, "billing.invoices");
  assert.equal(inv.info.comment, "One invoice per completed checkout.");
  assert.ok(r.items.some((x) => x.label === "billing" && x.apply === "billing." && x.reopen));
  assert.equal(r.items.find((x) => x.label === "v_open").detail, "view");
  const m = complete("SELECT 1 FROM billing.|");
  assert.deepEqual(m.items.map((x) => x.label), ["invoices", "invoice_lines", "tax_rates"]);
});

// ------------------------------------------------------------------ board scene 3: inspections

const BOARD = `SELECT p.currency, p.method, sum(r.amount) AS refunded
FROM payments p
JOIN refunds r ON r.payment_id = p.id
WHERE status = 'succeeded' AND r.reason = NULL
  AND r.created_at > now() - interval '7 days'
GROUP BY p.currency`;

test("board statement 1: GROUP BY, ambiguous column, = NULL", () => {
  const ps = problems(BOARD);
  assert.deepEqual(ps.map((x) => x.id), ["groupby", "ambiguous", "nulleq"]);
  const [g, a, n] = ps;
  assert.equal(g.message, "p.method must appear in GROUP BY or be used in an aggregate");
  assert.equal(g.more, "PostgreSQL would reject it. Columns of a grouped primary key are fine, so GROUP BY p.id would also allow it.");
  assert.deepEqual(g.fixes.map((f) => f.label), ["Add p.method to GROUP BY", "Wrap in max(p.method)"]);
  assert.ok(applyFix(BOARD, g.fixes[0]).endsWith("GROUP BY p.currency, p.method"));
  assert.ok(applyFix(BOARD, g.fixes[1]).startsWith("SELECT p.currency, max(p.method) AS method, sum"));
  assert.equal(a.message, "Column reference “status” is ambiguous");
  assert.equal(a.more, "Both payments.status (payment_status) and refunds.status (refund_status) match.");
  assert.deepEqual(a.fixes.map((f) => f.label), ["Qualify as p.status — payments", "Qualify as r.status — refunds"]);
  assert.ok(applyFix(BOARD, a.fixes[1]).includes("WHERE r.status = 'succeeded'"));
  assert.equal(BOARD.slice(n.from, n.to), "r.reason = NULL");
  assert.equal(n.fixes[0].label, "Replace with r.reason IS NULL");
  assert.ok(applyFix(BOARD, n.fixes[0]).includes("AND r.reason IS NULL\n"));
});

test("board statement 2: SELECT * on a large table, unused alias", () => {
  const sql = "SELECT * FROM payment_events ev ORDER BY created_at DESC";
  const ps = problems(sql);
  assert.deepEqual(ps.map((x) => x.id), ["star", "unused"]);
  const [st, un] = ps;
  assert.equal(st.message, "SELECT * on payment_events (~310M rows) without LIMIT");
  assert.equal(st.more, "Row estimate from the catalog (pg_class.reltuples, analyzed 3 h ago). Tables under the threshold are never flagged.");
  assert.equal(applyFix(sql, st.fixes[0]), "SELECT * FROM payment_events ev ORDER BY created_at DESC LIMIT 500");
  assert.equal(st.fixes[1].label, "Expand * into its 6 columns");
  assert.equal(applyFix(sql, st.fixes[1]), "SELECT id, payment_id, \"type\", payload, source, created_at FROM payment_events ev ORDER BY created_at DESC");
  assert.equal(un.message, "Alias ev is never used");
  assert.equal(un.more, "Nothing in the statement refers to ev.");
  assert.equal(applyFix(sql, un.fixes[0]), "SELECT * FROM payment_events ORDER BY created_at DESC");
});

test("board statement 3: unknown column with did-you-mean and Refresh schema", () => {
  const sql = "SELECT c.id, c.totl FROM checkouts c WHERE c.created_at >= '2026-12-01'";
  const [p] = problems(sql);
  assert.equal(p.message, "Unknown column “totl” in checkouts");
  assert.equal(p.more, "Did you mean total (numeric)? Checked against the schema loaded 2 min ago.");
  assert.equal(sql.slice(p.from, p.to), "c.totl");
  assert.equal(p.fixes[0].label, "Change to c.total");
  assert.equal(applyFix(sql, p.fixes[0]), sql.replace("c.totl", "c.total"));
  assert.deepEqual(p.fixes[1], { label: "Refresh schema of payments", edits: [], refresh: true });
});

test("board statement 4: unknown table and UPDATE without WHERE", () => {
  const sql = "UPDATE refund SET status = 'failed'";
  const ps = problems(sql);
  assert.deepEqual(ps.map((x) => x.id), ["nowhere", "unknown"]);
  const [nw, un] = ps;
  assert.equal(un.message, "Unknown table “refund”");
  assert.equal(un.more, "Did you mean refunds (public)? A table created a moment ago shows up after Refresh schema.");
  assert.equal(applyFix(sql, un.fixes[0]), "UPDATE refunds SET status = 'failed'");
  assert.equal(nw.message, "UPDATE without WHERE changes every row");
  assert.equal(nw.more, "Running it still asks first: Confirm risky statements, and always on production.");
  assert.deepEqual(nw.fixes, []);
  const fixed = "UPDATE refunds SET status = 'failed'";
  const [nw2] = problems(fixed);
  assert.equal(nw2.more, "refunds has ~2.1M rows. Running it still asks first: Confirm risky statements, and always on production.");
  assert.equal(nw2.fixes[0].label, "Add WHERE id = :id");
  assert.equal(applyFix(fixed, nw2.fixes[0]), "UPDATE refunds SET status = 'failed' WHERE id = :id");
});

// ------------------------------------------------------------------ board scene 4: hover & go to

test("symbols: table, column, alias; hover cards", () => {
  const sql = "SELECT r.id, r.amount, r.reason, r.created_at\nFROM payments p\nJOIN refunds r ON r.payment_id = p.id\nWHERE p.psp_reference = 'pi_3QX8hL2eZvKYlo2C'";
  const p = S.parseStatement(sql, "postgres");
  const at = (s, k = 0) => sql.indexOf(s) + k;
  const t = I.symbolAt(CAT, p, at("refunds") + 2);
  assert.equal(t.kind, "table");
  const card = I.tableCard(CAT, t.table, "Payment Production › payments", NOW);
  assert.equal(card.title, "public.refunds");
  assert.equal(card.kind, "table · Payment Production › payments");
  assert.equal(card.comment, "Refunds issued against captured payments.");
  assert.deepEqual(card.rows.map((r) => r.v), ["~2.1M — estimate, analyzed 35 min ago", "640 MB with indexes", "id", "payment_id → payments.id", "refunds_pkey, refunds_payment_id_idx"]);
  const c = I.symbolAt(CAT, p, at("r.payment_id") + 4);
  assert.equal(c.kind, "column");
  const cc = I.columnCard(c.table, c.column, c.via);
  assert.equal(cc.title, "refunds.payment_id");
  assert.equal(cc.kind, "column · r = public.refunds");
  assert.deepEqual(cc.rows.map((r) => r.v), ["bigint", "NOT NULL", "—", "→ payments.id  (refunds_payment_id_fkey)", "refunds_payment_id_idx (payment_id)"]);
  const a = I.symbolAt(CAT, p, at(" r ON") + 1);
  assert.equal(a.kind, "alias");
  assert.equal(a.uses, 5);
  const ac = I.aliasCard(CAT, a, 3);
  assert.equal(ac.kind, "alias of public.refunds · line 3");
  assert.deepEqual(ac.rows.map((r) => r.v), ["5 times in this statement", "~2.1M (estimate)"]);
  assert.equal(I.symbolAt(CAT, p, at("r.reason") + 0).kind, "alias");
});

// ------------------------------------------------------------------ settings

test("Settings › Code insight: defaults, tolerant merge, thresholds", () => {
  const d = C.defaultInsightSettings();
  assert.equal(d.starRows, 1_000_000);
  assert.deepEqual(d.inspections.unknown, { on: true, severity: "error" });
  assert.deepEqual(d.inspections.star, { on: true, severity: "weak" });
  assert.deepEqual(C.mergeInsightSettings(null), d);
  const m = C.mergeInsightSettings({ fkJoins: false, alias: "bogus", goTo: "ddl", starRows: 100_000, inspections: { star: { on: false, severity: "error" }, unused: "x", nulleq: { severity: "nope" } } });
  assert.equal(m.fkJoins, false);
  assert.equal(m.alias, "init");
  assert.equal(m.goTo, "ddl");
  assert.deepEqual(m.inspections.star, { on: false, severity: "error" });
  assert.deepEqual(m.inspections.unused, { on: true, severity: "weak" });
  assert.deepEqual(m.inspections.nulleq, { on: true, severity: "warn" });
  assert.equal(C.starThreshold(m, false), 100_000);
  assert.equal(C.starThreshold(d, false), 1_000_000);
  assert.equal(C.starThreshold(d, true), 100_000);
  assert.equal(C.starThreshold({ ...d, starRows: 10_000_000 }, true), 100_000);
});


// ------------------------------------------------------------------ lexer: dialects

const kinds = (sql, d = "postgres") => S.lex(sql, d).map((t) => t.k + ":" + t.text);

test("lexer: strings, quoted names, dollar quotes, params, numbers, operators per dialect", () => {
  assert.deepEqual(kinds(`SELECT 'a''b', "Q""x", $$ body $$, $tag$x$tag$, $1, :name, x::int, 1.5e3, .5, 2. -- c\n/* b */ a->>'k'`), [
    "word:SELECT", "string:'a''b'", "punct:,", "qident:\"Q\"\"x\"", "punct:,", "string:$$ body $$", "punct:,", "string:$tag$x$tag$", "punct:,", "param:$1", "punct:,", "param::name", "punct:,",
    "word:x", "op:::", "word:int", "punct:,", "number:1.5e3", "punct:,", "number:.5", "punct:,", "number:2.", "word:a", "op:->>", "string:'k'",
  ]);
  assert.equal(S.lex(`"Q""x"`, "postgres")[0].value, 'Q"x');
  assert.deepEqual(kinds('SELECT `a`, "s", @v, @@g, ?, # c\n1', "mysql"), ["word:SELECT", "qident:`a`", "punct:,", 'string:"s"', "punct:,", "param:@v", "punct:,", "param:@@g", "punct:,", "param:?", "punct:,", "number:1"]);
  assert.deepEqual(kinds("SELECT [a]]b], N'x', #tmp, @p FROM ##g", "mssql"), ["word:SELECT", "qident:[a]]b]", "punct:,", "string:N'x'", "punct:,", "word:#tmp", "punct:,", "param:@p", "word:FROM", "word:##g"]);
  assert.equal(S.lex("[a]]b]", "mssql")[0].value, "a]b");
  assert.deepEqual(kinds("SELECT [x], ? FROM t", "sqlite"), ["word:SELECT", "qident:[x]", "punct:,", "param:?", "word:FROM", "word:t"]);
  assert.deepEqual(kinds("a ? b", "postgres"), ["word:a", "op:?", "word:b"]);
  assert.deepEqual(kinds('"unterminated'), ['qident:"unterminated']);
  assert.equal(S.lex('"unterminated', "postgres")[0].value, "unterminated");
  assert.deepEqual(kinds("'open"), ["string:'open"]);
  assert.deepEqual(kinds("E'x' X'0F' B'1' en'x'"), ["string:E'x'", "string:X'0F'", "string:B'1'", "word:en", "string:'x'"]);
  assert.deepEqual(kinds("$ $x"), ["op:$", "op:$", "word:x"]);
  const d = S.lex("f((a)) )", "postgres").map((t) => t.depth);
  assert.deepEqual(d, [0, 0, 1, 2, 1, 0, 0]);
});

// ------------------------------------------------------------------ parser

const P = (sql, d = "postgres") => S.parseStatement(sql, d);
const names = (sc) => sc.tables.map((t) => t.kind + ":" + t.parts.map((x) => x.value).join(".") + (t.alias ? " " + t.alias.value : ""));
const cols = (sc) => sc.cols.map((c) => c.parts.map((x) => x.value).join(".") + "@" + c.clause + (c.setTarget ? "!" : ""));

test("parser: CTEs, set operations, subqueries, derived tables, functions", () => {
  const p = P("WITH RECURSIVE x(a, b) AS (SELECT 1, 2), y AS NOT MATERIALIZED (SELECT a FROM x) SELECT a FROM y JOIN (SELECT id FROM t WHERE id IN (SELECT 1)) s (sid) USING (id) LEFT JOIN generate_series(1, 3) AS g ON true UNION ALL SELECT 1 FROM z INTERSECT SELECT 2 EXCEPT DISTINCT SELECT 3");
  assert.deepEqual(p.root.ctes.map((c) => c.name.value + "(" + c.cols + ")"), ["x(a,b)", "y()"]);
  assert.deepEqual(names(p.root), ["table:y", "subquery: s", "function:generate_series g"]);
  assert.deepEqual(p.root.tables[1].colAliases, ["sid"]);
  assert.deepEqual(p.root.tables[1].using, ["id"]);
  assert.equal(p.root.tables[2].join, "LEFT JOIN");
  assert.ok(p.root.hasSetOps);
  assert.equal(p.scopes.filter((s) => s.setPart).length, 3);
  assert.deepEqual(S.outputColumns(p.root.ctes[1].sub), ["a"]);
  assert.equal(S.outputColumns(p.root.ctes[0].sub), null);
  assert.equal(S.findCte(p.scopes[p.scopes.length - 1], { value: "X", quoted: false }).name.value, "x");
  assert.equal(S.findCte(p.root, { value: "nope", quoted: false }), null);
  const empty = P("WITH a AS (SELECT 1");
  assert.equal(empty.root.ctes[0].sub.kind, "select");
  const w2 = P("WITH a (x");
  assert.deepEqual(w2.root.ctes[0].cols, ["x"]);
  assert.equal(P("WITH").root.ctes.length, 0);
  assert.equal(P("").root.kind, "other");
});

test("parser: UPDATE / DELETE / INSERT targets, WHERE insertion point", () => {
  let p = P("UPDATE ONLY payments p SET status = 'x', amount = amount + 1 WHERE p.id = 1 RETURNING p.id");
  assert.equal(p.root.kind, "update");
  assert.deepEqual(cols(p.root), ["status@set!", "amount@set!", "amount@set", "p.id@where", "p.id@returning"]);
  assert.ok(p.root.hasWhere);
  p = P("UPDATE refunds SET status = 1 RETURNING id");
  assert.equal(p.text.slice(p.root.whereAt), "RETURNING id");
  p = P("UPDATE t SET a = 1 ORDER BY id LIMIT 3", "mysql");
  assert.equal(p.text.slice(p.root.whereAt), "ORDER BY id LIMIT 3");
  p = P("DELETE FROM t LIMIT 3", "mysql");
  assert.equal(p.text.slice(p.root.whereAt), "LIMIT 3");
  p = P("UPDATE a JOIN b ON a.id = b.aid SET a.x = b.y", "mysql");
  assert.deepEqual(names(p.root), ["table:a", "table:b"]);
  assert.equal(p.root.target.parts[0].value, "a");
  p = P("UPDATE x SET x.v = 1 FROM t x OPTION (MAXDOP 1)", "mssql");
  assert.deepEqual(names(p.root), ["table:t x"]);
  assert.equal(p.root.target.parts[0].value, "t");
  assert.equal(p.text.slice(p.root.whereAt), "OPTION (MAXDOP 1)");
  p = P("DELETE a FROM t a JOIN u ON u.id = a.uid", "mysql");
  assert.equal(p.root.target.alias.value, "a");
  assert.deepEqual(p.root.targetNames.map((n) => n.value), ["a"]);
  p = P("DELETE t1 FROM t1 JOIN t2 ON t2.id = t1.id", "mysql");
  assert.equal(p.root.target.parts[0].value, "t1");
  p = P("DELETE dbo_t WHERE id = 1", "mssql");
  assert.deepEqual(names(p.root), ["table:dbo_t"]);
  p = P("DELETE FROM t USING u, v WHERE t.id = u.id");
  assert.deepEqual(names(p.root), ["table:t", "table:u", "table:v"]);
  p = P("DELETE FROM t");
  assert.equal(p.text.slice(p.root.whereAt), "");
  p = P("DELETE");
  assert.equal(p.root.target, null);
  p = P("INSERT INTO t (a, b) VALUES (1, 2) ON CONFLICT (a) DO UPDATE SET b = 2 RETURNING a");
  assert.equal(p.root.kind, "insert");
  assert.equal(p.root.target.parts[0].value, "t");
  assert.equal(p.text.slice(p.root.insertCols.from, p.root.insertCols.to), "(a, b");
  p = P("INSERT INTO t SELECT * FROM s");
  assert.equal(p.scopes[1].kind, "select");
  assert.deepEqual(names(p.scopes[1]), ["table:s"]);
  p = P("REPLACE INTO t (a", "mysql");
  assert.equal(p.root.kind, "insert");
  assert.ok(p.root.insertCols);
  p = P("INSERT INTO s.t VALUES (1)");
  assert.equal(p.root.insertCols, null);
});

test("parser: other statements, select clauses, hints, aliases", () => {
  let p = P("CREATE VIEW v AS SELECT a FROM t");
  assert.equal(p.root.kind, "other");
  assert.equal(p.scopes[1].kind, "select");
  p = P("EXPLAIN (ANALYZE) WITH c AS (SELECT 1) SELECT * FROM c");
  assert.equal(p.scopes[1].ctes.length, 1);
  p = P("SET x = (SELECT 1)");
  assert.equal(p.scopes.length, 2);
  p = P("SELECT DISTINCT ON (a) a, b AS bb, c cc, d + e, f.*, NOT g, 'x' lbl, count(*) n, h :: int FROM t WITH (NOLOCK) WHERE a IS DISTINCT FROM b GROUP BY 1, a HAVING count(*) > 1 WINDOW w AS (ORDER BY a) ORDER BY a OFFSET 2 FETCH FIRST 1 ROWS ONLY FOR UPDATE");
  const it = p.root.items.map((i) => p.text.slice(i.from, i.exprTo) + (i.alias ? "=" + i.alias.value : "") + (i.star ? "*" : ""));
  assert.deepEqual(it, ["a", "b=bb", "c=cc", "d + e", "f.**", "NOT g", "'x'=lbl", "count(*)=n", "h :: int"]);
  assert.deepEqual(p.root.group.map((g) => g.norm + "|" + g.ordinal), ["1|1", "A|null"]);
  assert.ok(p.root.hasLimit && p.root.hasWhere);
  p = P("SELECT TOP 5 PERCENT WITH TIES a FROM t", "mssql");
  assert.ok(p.root.hasLimit);
  assert.equal(p.text.slice(p.root.items[0].from, p.root.items[0].to), "a");
  p = P("SELECT ALL a FROM t a2 USE INDEX (ix) TABLESAMPLE SYSTEM (1), u AS x(c1, c2) CROSS APPLY fn(a2.x) f NATURAL JOIN v", "mssql");
  assert.deepEqual(names(p.root), ["table:t a2", "table:u x", "function:fn f", "table:v"]);
  assert.deepEqual(p.root.tables[1].colAliases, ["c1", "c2"]);
  assert.ok(p.root.tables[3].natural);
  p = P("SELECT left(a, 1), right(b, 2) FROM t JOIN u ON t.id = u.id, w WHERE x = 1");
  assert.deepEqual(names(p.root), ["table:t", "table:u", "table:w"]);
  p = P("SELECT * FROM t LEFT JOIN (u JOIN v ON u.a = v.a) ON true");
  assert.equal(p.root.tables[1].kind, "group");
  p = P("SELECT a FROM t, (SELECT b FROM u");
  assert.equal(p.root.tables[1].kind, "subquery");
  p = P("SELECT a FROM t,");
  assert.equal(p.root.tables.length, 1);
  p = P("SELECT a FROM f(1");
  assert.equal(p.root.tables[0].kind, "function");
  p = P("SELECT a FROM t AS");
  assert.equal(p.root.tables[0].alias, null);
  p = P("SELECT a FROM t x (q");
  assert.deepEqual(p.root.tables[0].colAliases, ["q"]);
  p = P("SELECT a FROM t x (1)");
  assert.deepEqual(p.root.tables[0].colAliases, []);
  p = P("SELECT a FROM t x y");
  assert.equal(p.root.tables[0].alias.value, "x");
  p = P("SELECT (a).b, x.y.z, extract(year FROM d), date '2020-01-01', t.* FROM t");
  assert.deepEqual(cols(p.root), ["a@select", "x.y.z@select", "d@select", "t.*@select"]);
  p = P("SELECT a FROM t INTO u", "postgres");
  assert.deepEqual(names(p.root), ["table:t"]);
  p = P("SELECT * FROM a UNION SELECT * FROM b ORDER BY 1");
  assert.equal(p.scopes[1].setPart, true);
  assert.equal(S.findRef(p.scopes[1], { value: "a", quoted: false }), null);
  assert.equal(S.findRef(p.scopes[1], { value: "b", quoted: false }).ref.parts[0].value, "b");
  p = P("SELECT * FROM a WHERE x IN (SELECT y FROM b WHERE b.k = a.k)");
  assert.equal(S.findRef(p.scopes[1], { value: "a", quoted: false }).scope, p.root);
  assert.equal(S.normRange(p, 0, 8), "SELECT *");
  assert.equal(S.normRange(P('SELECT "A"'), 0, 10), 'SELECT "A"');
  assert.ok(S.sameName({ value: "A", quoted: false }, { value: "a", quoted: false }));
  assert.ok(!S.sameName({ value: "A", quoted: true }, { value: "a", quoted: false }));
  assert.equal(S.clauseAt(p.root, 0), "select");
  assert.equal(S.clauseAt(P("x").root, 0), "other");
  assert.equal(S.outputColumns(P("SELECT 1").root), null);
  assert.equal(S.isIdent(undefined), false);
});

test("cursor context: what is being typed", () => {
  const cx = (s, d = "postgres") => {
    const pos = s.indexOf("|");
    const sql = s.slice(0, pos) + s.slice(pos + 1);
    const c = S.cursorContext(S.parseStatement(sql, d), pos);
    return [c.kind, c.prefix, c.quoted, c.qualifier.map((q) => q.value).join("."), c.joinKw].join("|");
  };
  assert.equal(cx("SELECT * FROM a LEFT OUTER JOIN |"), "join||false||LEFT OUTER JOIN");
  assert.equal(cx("SELECT * FROM a CROSS APPLY |", "mssql"), "join||false||CROSS APPLY");
  assert.equal(cx("SELECT s.t.| FROM x"), "member||false|s.t|");
  assert.equal(cx('SELECT "S".| FROM x'), "member||false|S|");
  assert.equal(cx("SELECT (a).| FROM x"), "none||false||");
  assert.equal(cx('SELECT * FROM "Pay|'), "table|Pay|true||");
  assert.equal(cx('SELECT * FROM "Pay"|'), "none||false||");
  assert.equal(cx("UPDATE |"), "table||false||");
  assert.equal(cx("SELECT * FROM a, b|"), "table|b|false||");
  assert.equal(cx("SELECT * FROM f(1, |"), "none||false||");
  assert.equal(cx("INSERT INTO t (a, |) VALUES (1)"), "insertCols||false||");
  assert.equal(cx("INSERT INTO t (a) VALUES (|"), "none||false||");
  assert.equal(cx("SELECT a FROM t WHERE x = |"), "column||false||");
  assert.equal(cx("SELECT a FROM t ORDER BY |"), "column||false||");
  assert.equal(cx("SELECT a FROM t LIMIT |"), "none||false||");
  assert.equal(cx("SELECT 12|"), "none||false||");
  assert.equal(cx("SELECT :p|"), "none||false||");
  assert.equal(cx("SELECT a <|> b"), "none||false||");
  assert.equal(cx("SELECT /* x |*/"), "none||false||");
  assert.equal(cx("| SELECT"), "none||false||");
  assert.equal(cx("SELECT a FROM t WHERE (|"), "column||false||");
});

// ------------------------------------------------------------------ catalog, other dialects

const MY = I.buildCatalog("mysql", [{ name: "shop", routines: [], sequences: [], tables: [tbl("Orders", [col("id", "int(11)"), col("user_id", "int(11)", true)], { fks: [fk("fk_u", ["user_id"], "users")] }), tbl("users", [col("id", "int(11)"), col("email", "varchar(255)")])] }], null, null);
const LITE = I.buildCatalog("sqlite", [{ name: "main", routines: [], sequences: [], tables: [tbl("a", [col("id", "INTEGER"), col("b_id", "INTEGER")], { fks: [fk("a_fk_0", ["b_id"], "b", [])] }), tbl("b", [col("id", "INTEGER")]), tbl("c", [col("x", "TEXT")], { fks: [fk("c_fk", ["x"], "nowhere")], pk: [] })] }], null, new Map());
const MS = I.buildCatalog("mssql", [{ name: "dbo", routines: [], sequences: [], tables: [tbl("T", [col("Id", "int")])] }, { name: "sales", routines: [], sequences: [], tables: [tbl("T", [col("Id", "int")])] }], null, null);

test("catalog: defaults per dialect, implicit FK columns, unknown parents, resolution", () => {
  assert.equal(MY.defaultSchema, "shop");
  assert.equal(LITE.defaultSchema, "main");
  assert.equal(MS.defaultSchema, "dbo");
  assert.equal(I.buildCatalog("postgres", [], null).defaultSchema, "public");
  assert.equal(I.buildCatalog("mysql", [], null).defaultSchema, null);
  assert.deepEqual(LITE.tables[0].out[0].refCols, ["id"]);
  assert.equal(LITE.tables[2].out.length, 0);
  const n = (v, q = false) => ({ value: v, quoted: q, from: 0, to: 0 });
  assert.equal(I.resolveTable(MY, [n("ORDERS")]).name, "Orders");
  assert.equal(I.resolveTable(CAT, [n("Payments")]).name, "payments");
  assert.equal(I.resolveTable(CAT, [n("Payments", true)]), null);
  assert.equal(I.resolveTable(MS, [n("t")]).schema, "dbo");
  assert.equal(I.resolveTable(I.buildCatalog("mssql", [{ name: "a", tables: [tbl("t", [])], routines: [], sequences: [] }, { name: "b", tables: [tbl("t", [])], routines: [], sequences: [] }], "zz"), [n("t")]), undefined);
  assert.equal(I.resolveTable(MS, [n("SALES"), n("t")]).schema, "sales");
  assert.equal(I.resolveTable(MS, [n("sales"), n("u")]), null);
  assert.equal(I.resolveTable(MS, [n("other"), n("t")]), undefined);
  assert.equal(I.resolveTable(MS, [n("db"), n("dbo"), n("t")]), undefined);
  assert.equal(I.tableSql(MS, MS.tables[1]), "sales.T");
  assert.equal(I.tableSql(MY, MY.tables[0]), "Orders");
  assert.equal(I.rowsText(MY, MY.tables[0]), "");
  assert.equal(I.rowsText(I.buildCatalog("postgres", [PUBLIC], null, new Map([["public.payments", stat("public", "payments", null)]])), I.buildCatalog("postgres", [PUBLIC], null).tables[0]), "");
});

test("helpers: ago, distance, closest, aliasFor", () => {
  assert.equal(I.ago(null, NOW), "");
  assert.equal(I.ago("bogus", NOW), "");
  assert.equal(I.ago("2026-12-10T11:59:50Z", NOW), "just now");
  assert.equal(I.ago("2026-12-10T11:00:00Z", NOW), "60 min ago".replace("60 min", "1 h"));
  assert.equal(I.ago("2026-12-07T12:00:00Z", NOW), "3 d ago");
  assert.equal(I.ago("2026-12-10T13:00:00Z", NOW), "just now");
  assert.equal(I.distance("kitten", "sitting"), 3);
  assert.equal(I.closest("refund", ["refunds", "payments"], (x) => x), "refunds");
  assert.equal(I.closest("zzz", ["refunds"], (x) => x), null);
  assert.equal(I.aliasFor("payment_events", [], "init"), "pe");
  assert.equal(I.aliasFor("payment_events", [], "first"), "p");
  assert.equal(I.aliasFor("customers", ["c"], "init"), "cu");
  assert.equal(I.aliasFor("orders_notes", [], "init"), "ord");
  assert.equal(I.aliasFor("on", ["o"], "init"), "o2");
  assert.equal(I.aliasFor("2fa", [], "init"), "t");
  assert.equal(I.aliasFor("__", [], "init"), "_");
  assert.equal(I.aliasFor("x", [], "none"), "");
});

// ------------------------------------------------------------------ completion: more contexts

test("completion: CTEs, derived tables, insert columns, schemas, nothing known", () => {
  let r = complete("WITH recent AS (SELECT id, amount AS amt FROM payments) SELECT * FROM |");
  assert.equal(r.items[0].label, "recent");
  assert.equal(r.items[0].section, "Common table expressions");
  r = complete("WITH recent AS (SELECT id, amount AS amt FROM payments) SELECT recent.| FROM recent");
  assert.deepEqual(r.items.map((x) => x.label), ["id", "amt"]);
  r = complete("WITH recent (a, b) AS (SELECT 1, 2) SELECT x.| FROM recent x");
  assert.deepEqual(r.items.map((x) => x.label), ["a", "b"]);
  r = complete("WITH recent AS (SELECT 1, 2) SELECT recent.| FROM payments");
  assert.equal(r, null);
  r = complete("WITH recent (a) AS (SELECT 1) SELECT recent.| FROM payments");
  assert.deepEqual(r.items.map((x) => x.label), ["a"]);
  r = complete("SELECT s.| FROM (SELECT id, total AS t FROM checkouts) s");
  assert.deepEqual(r.items.map((x) => x.label), ["id", "t"]);
  assert.equal(r.items[0].section, "s = subquery · 2 columns");
  r = complete("SELECT g.| FROM generate_series(1, 3) g (n)");
  assert.deepEqual(r.items.map((x) => x.label), ["n"]);
  r = complete("SELECT | FROM (SELECT id, total FROM checkouts) s JOIN payments p ON p.checkout_id = s.id");
  assert.ok(r.items.some((x) => x.label === "s.id" && x.section === "In 2 joined tables — qualified"));
  assert.ok(r.items.some((x) => x.label === "total" && x.info === null));
  assert.ok(r.items.some((x) => x.label === "s" && x.detail === "alias of subquery"));
  r = complete("SELECT | FROM payments");
  assert.ok(r.items.some((x) => x.label === "payments" && x.detail === "payments"));
  r = complete("INSERT INTO refunds (|");
  assert.equal(r.items.length, 6);
  r = complete("SELECT public.payments.| FROM public.payments");
  assert.equal(r.items.length, 10);
  assert.equal(r.items[0].section, "payments · 10 columns");
  assert.equal(complete("SELECT nope.| FROM payments"), null);
  assert.equal(complete("SELECT | FROM nothing"), null);
  assert.equal(complete("SELECT * FROM t LIMIT |"), null);
  r = complete("SELECT * FROM |", OPTS, LITE, "sqlite");
  assert.ok(!r.items.some((x) => x.section === "Schemas"));
  assert.equal(r.items.find((x) => x.label === "a").detail, "table");
  r = complete("SELECT * FROM |", OPTS, MS, "mssql");
  assert.equal(r.items.find((x) => x.label === "sales.T").section, "Other schemas");
  r = complete("SELECT * FROM |", OPTS, I.buildCatalog("mysql", [{ name: "a", tables: [tbl("x", [])], routines: [], sequences: [] }, { name: "b", tables: [tbl("y", [])], routines: [], sequences: [] }], "a"), "mysql");
  assert.equal(r.items.find((x) => x.label === "b.y").section, "Other databases");
  r = complete("SELECT 1 FROM orders o JOIN |", OPTS, MY, "mysql");
  assert.ok(r.items.some((x) => x.label === "users"));
  r = complete("SELECT 1 FROM a JOIN |", OPTS, LITE, "sqlite");
  assert.equal(r.items[0].apply, "b ON b.id = a.b_id");
  r = complete("SELECT 1 FROM b JOIN |", OPTS, LITE, "sqlite");
  assert.equal(r.items[0].apply, "a ON a.b_id = b.id");
  r = complete("SELECT * FROM payments JOIN |", OPTS, CAT);
  assert.equal(r.items[0].apply, "checkouts c ON c.id = payments.checkout_id");
  const mv = I.buildCatalog("postgres", [{ name: "public", routines: [], sequences: [], tables: [tbl("mv", [col("a", "int")], { kind: "materialized", pk: [] })] }], null);
  assert.equal(complete("SELECT * FROM |", OPTS, mv).items[0].detail, "materialized view");
});

// ------------------------------------------------------------------ inspections: negative cases & variants

const ids = (sql, o = IOPTS, cat = CAT, d = "postgres") => problems(sql, o, cat, d).map((x) => x.id);

test("inspections: nothing flagged in clean statements", () => {
  assert.deepEqual(ids("SELECT p.id, p.amount FROM payments p WHERE p.status = 'x' LIMIT 5"), []);
  assert.deepEqual(ids("SELECT * FROM pg_class"), []);
  assert.deepEqual(ids("SELECT * FROM information_schema.tables"), []);
  assert.deepEqual(ids("SELECT * FROM other_db.dbo.t"), []);
  assert.deepEqual(ids("WITH x AS (SELECT 1 AS a) SELECT a FROM x"), []);
  assert.deepEqual(ids("SELECT * FROM disputes"), []);
  assert.deepEqual(ids("SELECT * FROM payments WHERE id = 1"), []);
  assert.deepEqual(ids("SELECT * FROM payments UNION SELECT * FROM payments"), []);
  assert.deepEqual(ids("SELECT currency, count(*) FROM payments GROUP BY currency"), []);
  assert.deepEqual(ids("SELECT id, status FROM payments GROUP BY id"), []);
  assert.deepEqual(ids("SELECT status s FROM payments GROUP BY s"), []);
  assert.deepEqual(ids("SELECT status, method FROM payments GROUP BY 1, 2"), []);
  assert.deepEqual(ids("SELECT status FROM payments JOIN refunds USING (status) WHERE status = 1"), []);
  assert.deepEqual(ids("SELECT status FROM payments NATURAL JOIN refunds"), []);
  assert.deepEqual(ids("SELECT p.status FROM payments p JOIN refunds r ON r.payment_id = p.id ORDER BY status"), []);
  assert.deepEqual(ids("UPDATE payments SET status = NULL WHERE id = 1"), []);
  assert.deepEqual(ids("SELECT x = NULL FROM payments WHERE id = 1", IOPTS, CAT, "mssql"), []);
  assert.deepEqual(ids("SET x = NULL"), []);
  assert.deepEqual(ids("SELECT * FROM refunds AS r WHERE r.id = 1"), []);
  assert.deepEqual(ids("DELETE r FROM refunds r WHERE id = 1", IOPTS, CAT, "mysql"), []);
  assert.deepEqual(ids("SELECT generate_series FROM generate_series(1, 2) g"), []);
  assert.deepEqual(ids("SELECT * FROM missing", IOPTS, null), []);
  assert.deepEqual(ids("SELECT a FROM t GROUP BY b", IOPTS, CAT, "sqlite"), ["unknown"]);
  const off = { ...IOPTS, enabled: { unknown: false, ambiguous: false, nowhere: false, star: false, nulleq: false, groupby: false, unused: false } };
  assert.deepEqual(ids(BOARD, off), []);
  assert.deepEqual(ids("UPDATE refund SET status = 'failed'", off), []);
});

test("inspections: variants and texts per dialect", () => {
  let ps = problems("SELECT * FROM refunds r WHERE NULL <> r.reason AND NULL = 1 AND reason != NULL AND 1 = NULL");
  const nul = ps.filter((x) => x.id === "nulleq");
  assert.deepEqual(nul.map((x) => x.fixes.map((f) => f.label).join()), ["Replace with r.reason IS NOT NULL", "", "Replace with reason IS NOT NULL", "Replace with IS NULL"]);
  const sql0 = "SELECT * FROM refunds r WHERE NULL <> r.reason";
  assert.equal(applyFix(sql0, problems(sql0)[0].fixes[0]), "SELECT * FROM refunds r WHERE r.reason IS NOT NULL");
  ps = problems("SELECT x.nope, s.nope, z.q FROM payments x, (SELECT 1 AS a) s, (SELECT * FROM refunds) z");
  assert.deepEqual(ps.map((x) => x.message), ["Unknown column “nope” in payments", "Unknown column “nope” in subquery"]);
  assert.equal(ps[0].more, "payments has no such column. Checked against the schema loaded 2 min ago.");
  assert.deepEqual(ps[1].fixes, []);
  assert.equal(ps[1].more, "subquery has no such column.");
  ps = problems("SELECT public.payments.amout FROM public.payments", { ...IOPTS, schemaAge: "" });
  assert.equal(ps[0].more, "Did you mean amount (numeric(12,2))?");
  ps = problems("SELECT * FROM billing.invoice");
  assert.equal(applyFix("SELECT * FROM billing.invoice", ps[0].fixes[0]), "SELECT * FROM billing.invoices");
  ps = problems("SELECT * FROM zzzzzz");
  assert.equal(ps[0].more, "A table created a moment ago shows up after Refresh schema.");
  assert.equal(ps[0].fixes.length, 1);
  ps = problems("SELECT * FROM invoice");
  assert.equal(applyFix("SELECT * FROM invoice", ps[0].fixes[0]), "SELECT * FROM billing.invoices");
  ps = problems("SELECT id FROM payments p JOIN refunds r ON r.payment_id = p.id JOIN payment_events e ON e.payment_id = p.id WHERE e.id = 1 AND r.id = 2");
  assert.equal(ps[0].more, "payments.id (bigint), refunds.id (bigint) and payment_events.id (bigint) match.");
  ps = problems("SELECT id FROM refunds JOIN (SELECT id FROM payments) s ON s.id = refunds.id");
  assert.equal(ps[0].more, "Both refunds.id (bigint) and subquery.id match.");
  ps = problems("DELETE FROM refunds");
  assert.equal(ps[0].message, "DELETE without WHERE deletes every row");
  assert.equal(applyFix("DELETE FROM refunds RETURNING id", problems("DELETE FROM refunds RETURNING id")[0].fixes[0]), "DELETE FROM refunds WHERE id = :id RETURNING id");
  const kp = I.buildCatalog("postgres", [{ name: "public", routines: [], sequences: [], tables: [tbl("Odd", [col("Tenant Id", "int"), col("k", "int")], { pk: ["Tenant Id", "k"] })] }], null, null);
  ps = problems('UPDATE "Odd" SET k = 1;', IOPTS, kp);
  assert.equal(ps[0].fixes[0].label, 'Add WHERE "Tenant Id" = :tenant_id AND k = :k');
  assert.equal(applyFix('UPDATE "Odd" SET k = 1', ps[0].fixes[0]), 'UPDATE "Odd" SET k = 1 WHERE "Tenant Id" = :tenant_id AND k = :k');
  ps = problems("UPDATE x SET a = 1 FROM unknown_t x");
  assert.ok(ps.some((p) => p.id === "nowhere" && p.fixes.length === 0 && !p.more.includes("rows")));
  ps = problems("SELECT * FROM payment_events", IOPTS, I.buildCatalog("mssql", [PUBLIC], "public", STATS), "mssql");
  const st = ps.find((x) => x.id === "star");
  assert.equal(st.message, "SELECT * on payment_events (~310M rows) without TOP");
  assert.equal(st.fixes[0].label, "Add TOP (500)");
  assert.equal(st.more, "Row estimate from the catalog (sys.partitions, analyzed 3 h ago). Tables under the threshold are never flagged.");
  ps = problems("SELECT * FROM payments p JOIN refunds r ON r.payment_id = p.id");
  assert.equal(applyFix("SELECT * FROM payments p JOIN refunds r ON r.payment_id = p.id", ps.find((x) => x.id === "star").fixes[1]).split(", ").length, 16);
  ps = problems("SELECT p.* FROM payments p JOIN refunds r ON r.payment_id = p.id");
  assert.ok(applyFix("SELECT p.* FROM payments p JOIN refunds r ON r.payment_id = p.id", ps.find((x) => x.id === "star").fixes[1]).startsWith("SELECT p.id, p.checkout_id"));
  ps = problems("SELECT * FROM payments FOR UPDATE");
  assert.equal(ps.find((x) => x.id === "star").fixes.length, 1);
  ps = problems("SELECT * FROM checkouts c JOIN zz z ON true", IOPTS);
  assert.equal(ps.find((x) => x.id === "star").fixes.length, 1);
  ps = problems("SELECT * FROM checkouts", { ...IOPTS, now: NOW });
  assert.equal(ps[0].more, "Row estimate from the catalog (pg_class.reltuples). Tables under the threshold are never flagged.");
  ps = problems("SELECT * FROM refunds", { ...IOPTS, starRows: 100_000 }, I.buildCatalog("postgres", [PUBLIC], "public", new Map([["public.refunds", stat("public", "refunds", 200_000, { lastAnalyze: "2026-12-10T10:00:00Z", lastAutoanalyze: "2026-12-09T10:00:00Z" })], ["public.payments", stat("public", "payments", 150_000)]])));
  assert.ok(ps[0].more.includes("analyzed 2 h ago"));
  ps = problems("SELECT p.method, max(p.id) FROM payments p GROUP BY p.currency", IOPTS, CAT, "mysql");
  assert.equal(ps[0].more, "MySQL rejects it with ONLY_FULL_GROUP_BY (the default). Columns of a grouped primary key are fine, so GROUP BY p.id would also allow it.");
  ps = problems("SELECT p.method FROM payments p GROUP BY p.currency", IOPTS, CAT, "mssql");
  assert.equal(ps[0].more, "SQL Server would reject it.");
  ps = problems("SELECT c.x AS y FROM (SELECT 1 AS x, 2 AS z) c GROUP BY c.z");
  assert.equal(ps[0].more, "PostgreSQL would reject it.");
  assert.equal(applyFix("SELECT c.x AS y FROM (SELECT 1 AS x, 2 AS z) c GROUP BY c.z", ps[0].fixes[1]), "SELECT max(c.x) AS y FROM (SELECT 1 AS x, 2 AS z) c GROUP BY c.z");
  ps = problems("SELECT method FROM payments GROUP BY", IOPTS);
  assert.deepEqual(ps[0].fixes.map((f) => f.label), ["Wrap in max(method)"]);
  assert.deepEqual(ids("SELECT method FROM payments, refunds GROUP BY nope"), []);
  assert.deepEqual(ids("SELECT q.method FROM payments p GROUP BY p.id"), []);
  assert.deepEqual(ids("SELECT a.b.c FROM payments GROUP BY 1"), []);
  assert.deepEqual(ids("SELECT status FROM payments p JOIN refunds r ON r.id = 1 GROUP BY p.id"), ["ambiguous"]);
  assert.deepEqual(ids("SELECT x.status FROM payments p, (SELECT status FROM refunds) x WHERE p.status IN (SELECT y.status FROM refunds y) GROUP BY p.id"), ["groupby"]);
  assert.deepEqual(ids("SELECT payments.status FROM payments GROUP BY public.payments.id"), []);
  const sql = "SELECT * FROM refunds AS r";
  assert.equal(applyFix(sql, problems(sql).find((x) => x.id === "unused").fixes[0]), "SELECT * FROM refunds");
  assert.deepEqual(ids("UPDATE p SET x = 1 FROM payments p WHERE id = 1", IOPTS, CAT, "mssql"), []);
  assert.deepEqual(ids("SELECT r FROM refunds r WHERE id = 1"), []);
});

// ------------------------------------------------------------------ symbols & rename

test("symbols: CTEs, qualifiers without alias, unknowns; rename alias", () => {
  const sql = "WITH w AS (SELECT 1 AS a) SELECT payments.id, w.a, amount, nope, x.y FROM payments, w, missing m, (SELECT 1) s WHERE payments.status = 'x'";
  const p = P(sql);
  const at = (s, k = 0) => sql.indexOf(s) + k;
  assert.equal(I.symbolAt(CAT, p, at("w AS")).kind, "cte");
  assert.equal(I.symbolAt(CAT, p, at("w, missing")).kind, "cte");
  assert.equal(I.symbolAt(CAT, p, at("payments.id")).kind, "table");
  assert.equal(I.symbolAt(CAT, p, at("payments, w")).kind, "table");
  const c = I.symbolAt(CAT, p, at("amount"));
  assert.equal(c.kind, "column");
  assert.equal(c.via, "payments");
  assert.equal(I.columnCard(c.table, c.column, c.via).kind, "column · public.payments");
  assert.equal(I.symbolAt(CAT, p, at("nope")), null);
  assert.equal(I.symbolAt(CAT, p, at("x.y")), null);
  assert.equal(I.symbolAt(CAT, p, at("w.a")), null);
  assert.equal(I.symbolAt(CAT, p, at("w.a") + 2), null);
  assert.equal(I.symbolAt(CAT, p, at("missing")), null);
  assert.equal(I.symbolAt(CAT, p, at(" m,") + 1).table, null);
  assert.equal(I.aliasCard(CAT, I.symbolAt(CAT, p, at(" m,") + 1), 1).kind, "alias of missing · line 1");
  assert.equal(I.aliasCard(CAT, I.symbolAt(CAT, p, at("s WHERE")), 1).kind, "alias of a subquery · line 1");
  assert.equal(I.aliasCard(null, I.symbolAt(CAT, p, at("s WHERE")), 1).rows[0].v, "0 times in this statement");
  assert.equal(I.symbolAt(CAT, p, at("SELECT payments")), null);
  assert.equal(I.symbolAt(CAT, P("SELECT payments.nope FROM payments"), 18), null);
  assert.equal(I.symbolAt(CAT, P("SELECT q.x FROM payments"), 7), null);
  assert.equal(I.symbolAt(CAT, P("SELECT x.id FROM (SELECT 1 AS id) x"), 9), null);
  assert.equal(I.symbolAt(CAT, P("SELECT t.* FROM payments t"), 9), null);
  const pk = I.symbolAt(CAT, P("SELECT id FROM payments"), 8);
  assert.deepEqual(I.columnCard(pk.table, pk.column, pk.via).rows.map((r) => r.k), ["Type", "Nullable", "Default", "Primary key", "Indexed by"]);
  const cust = I.symbolAt(CAT, P("SELECT customer_id FROM payments"), 8);
  assert.equal(I.columnCard(cust.table, cust.column, cust.via).icon, "FK");
  const two = I.buildCatalog("postgres", [{ name: "public", routines: [], sequences: [], tables: [tbl("k", [col("a", "int", false, "1"), col("b", "int")], { pk: ["a", "b"] })] }], null);
  const ka = I.symbolAt(two, P("SELECT a FROM k"), 7);
  const kc = I.columnCard(ka.table, ka.column, "k");
  assert.equal(kc.rows[3].v, "part of (a, b)");
  assert.equal(kc.rows[2].tone, "num");
  const plain = I.symbolAt(two, P("SELECT b FROM k"), 7);
  assert.equal(I.columnCard(plain.table, plain.column, "k").icon, "PK");
  assert.equal(I.tableCard(two, two.tables[0], "", NOW).kind, "table");
  const tc = I.tableCard(CAT, CAT.tables.find((t) => t.name === "payments"), "x", NOW);
  assert.ok(tc.rows.some((r) => r.k === "Referenced by"));
  // rename
  const rs = "SELECT r.id, (SELECT max(r.amount) FROM payments) FROM refunds r WHERE r.id = 1";
  const rp = P(rs);
  const sym = I.symbolAt(CAT, rp, rs.indexOf("r WHERE"));
  assert.equal(applyFix(rs, { edits: I.renameAlias(rp, sym.scope, sym.ref, "rf") }), "SELECT rf.id, (SELECT max(rf.amount) FROM payments) FROM refunds rf WHERE rf.id = 1");
  assert.equal(I.renameAlias(rp, sym.scope, sym.ref, "1x"), null);
  assert.equal(I.renameAlias(rp, sym.scope, sym.ref, "on"), null);
  const two2 = "SELECT 1 FROM refunds r JOIN payments p ON true";
  const p2 = P(two2);
  const s2 = I.symbolAt(CAT, p2, two2.indexOf("r JOIN"));
  assert.equal(I.renameAlias(p2, s2.scope, s2.ref, "P"), null);
  const ms = "UPDATE r SET r.x = 1 FROM refunds r";
  const p3 = P(ms, "mssql");
  const s3 = I.symbolAt(CAT, p3, ms.lastIndexOf("r"));
  assert.equal(applyFix(ms, { edits: I.renameAlias(p3, s3.scope, s3.ref, "Order") }), "UPDATE [Order] SET [Order].x = 1 FROM refunds [Order]".replace(/\[Order\]/g, "[Order]"));
  assert.equal(I.renameAlias(p2, s2.scope, { ...s2.ref, alias: null }, "z"), null);
});


test("edge cases: remaining branches", () => {
  const n = (v) => ({ value: v, quoted: false, from: 0, to: 0 });
  assert.deepEqual(kinds("SELECT $"), ["word:SELECT", "op:$"]);
  assert.deepEqual(kinds("SELECT :"), ["word:SELECT", "op::"]);
  assert.equal(P("SELECT 1 UNION").scopes.length, 2);
  assert.deepEqual(names(P("DELETE TOP (1) FROM t", "mssql").root), ["table:t"]);
  assert.ok(P("SELECT TOP (3) a FROM t", "mssql").root.hasLimit);
  assert.deepEqual(P('SELECT "Status" FROM t GROUP BY "Status"').root.group.map((g) => g.norm), ['"Status"']);
  assert.equal(S.findRef(P("SELECT 1 FROM (SELECT 1)").root, n("x")), null);
  const c = S.cursorContext(P("JOIN "), 5);
  assert.equal(c.joinKw, "JOIN");
  // catalog: optional introspection parts, duplicate FKs
  const loose = I.buildCatalog("postgres", [{ name: "public", routines: [], sequences: [], tables: [{ name: "x", kind: "table", columns: [col("id", "int"), col("y_id", "int")], primaryKey: ["id"], comment: null }, tbl("y", [col("id", "int")], { fks: undefined })] }], null);
  assert.equal(loose.tables[0].indexes.length, 0);
  const dup = I.buildCatalog("postgres", [{ name: "public", routines: [], sequences: [], tables: [tbl("a", [col("id", "int"), col("b_id", "int")], { fks: [fk("f1", ["b_id"], "b"), fk("f2", ["b_id"], "b")] }), tbl("b", [col("id", "int")]), tbl("e", [], { pk: [] })] }], null, new Map([["public.e", stat("public", "e", 5_000_000)]]));
  assert.equal(complete("SELECT 1 FROM b JOIN |", OPTS, dup).items.filter((x) => x.section === "Related by foreign key").length, 1);
  assert.deepEqual(problems("SELECT * FROM e", IOPTS, dup).find((x) => x.id === "star").fixes.map((f) => f.label), ["Add LIMIT 500"]);
  assert.equal(I.resolveTable(CAT, [n("invoices")]).schema, "billing");
  const both = I.buildCatalog("postgres", [PUBLIC], "public", new Map([["public.refunds", stat("public", "refunds", 5_000_000, { lastAnalyze: "2026-12-09T10:00:00Z", lastAutoanalyze: "2026-12-10T11:00:00Z" })]]));
  assert.ok(problems("SELECT * FROM refunds", IOPTS, both)[0].more.includes("analyzed 1 h ago"));
  // CTE columns: column aliases on the reference, a CTE without a body
  let r = complete("WITH c AS (SELECT 1 AS a) SELECT z.| FROM c z (q)");
  assert.deepEqual(r.items.map((x) => x.label), ["q"]);
  r = complete("WITH c (a), d AS (SELECT 1) SELECT c.| FROM c");
  assert.deepEqual(r.items.map((x) => x.label), ["a"]);
  assert.equal(complete("WITH c, d AS (SELECT 1) SELECT c.| FROM c"), null);
  assert.equal(complete("WITH c, d AS (SELECT 1) SELECT c.| FROM payments"), null);
  assert.equal(complete("SELECT nosuch.t.| FROM payments"), null);
  assert.ok(complete("SELECT 1 FROM payments p, (SELECT 1) JOIN |").items.length > 0);
  assert.deepEqual(ids("SELECT a FROM t GROUP BY b", IOPTS, null), []);
  assert.deepEqual(ids("SELECT a.b.c.d FROM payments"), []);
  assert.equal(I.aliasFor("on", ["o", "o2"], "init"), "o3");
  assert.deepEqual(ids("SELECT p.id AS x FROM payments p JOIN refunds r ON r.id = p.id ORDER BY status"), ["ambiguous"]);
  const q = "SELECT public.payments.amount FROM public.payments";
  assert.equal(I.symbolAt(CAT, P(q), q.indexOf("amount") + 1).via, "payments");
  const inner = "SELECT 1 FROM payments p WHERE EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id)";
  const ip = P(inner);
  const is = I.symbolAt(CAT, ip, inner.indexOf("r WHERE"));
  assert.equal(is.uses, 1);
  assert.equal(I.aliasCard(CAT, is, 1).rows[0].v, "1 time in this statement");
  assert.equal(applyFix(inner, { edits: I.renameAlias(ip, is.scope, is.ref, "rr") }), inner.replace("refunds r WHERE r.", "refunds rr WHERE rr."));
  // settings: inspections not an object, memoized read
  assert.deepEqual(C.mergeInsightSettings({ inspections: 5 }).inspections.unused, { on: true, severity: "weak" });
  assert.deepEqual(C.readInsight(null), C.defaultInsightSettings());
  const raw = { alias: "first" };
  assert.equal(C.readInsight(raw), C.readInsight(raw));
  assert.equal(C.readInsight(raw).alias, "first");
});


// ------------------------------------------------------------------ unqualified columns of the FROM / JOIN tables

const ORDERS = {
  name: "public",
  routines: [],
  sequences: [],
  tables: [
    tbl("orders", [col("id", "bigint"), col("order_date", "date"), col("Total", "numeric"), col("customer_id", "bigint"), col("status", "text")], { fks: [fk("orders_customer_id_fkey", ["customer_id"], "customers")] }),
    tbl("customers", [col("id", "bigint"), col("email", "text"), col("name", "text")]),
  ],
};
const OCAT = I.buildCatalog("postgres", [ORDERS], "public", null);
/** What the editor lists for the word typed before "|": the column items whose label starts with it (case-insensitive). */
function offered(sqlWithCaret, cat = OCAT, driver = "postgres") {
  const r = complete(sqlWithCaret, OPTS, cat, driver);
  if (!r) return null;
  const pos = sqlWithCaret.indexOf("|");
  const typed = sqlWithCaret.slice(r.from, pos).toLowerCase();
  return r.items.filter((x) => x.type === "property" && x.label.toLowerCase().startsWith(typed)).map((x) => x.label);
}

test("typing a prefix after WHERE offers the table's columns starting with it, case-insensitively", () => {
  assert.deepEqual(offered("select * from orders where o|"), ["order_date"]);
  assert.deepEqual(offered("SELECT * FROM orders WHERE O|"), ["order_date"]);
  assert.deepEqual(offered("select * from orders where t|"), ["Total"]);
  assert.deepEqual(offered("select * from orders where |").sort(), ["Total", "customer_id", "id", "order_date", "status"]);
  assert.deepEqual(offered("select * from orders where id = 1 and st|"), ["status"]);
  const r = complete("select * from orders where o|", OPTS, OCAT);
  const c = r.items.find((x) => x.label === "order_date");
  assert.equal(c.apply, "order_date");
  assert.equal(c.section, "Columns");
  assert.equal(complete("select * from orders where Tot|", OPTS, OCAT).items.find((x) => x.label === "Total").apply, '"Total"');
});

test("unqualified columns in SELECT list, ON, GROUP BY, HAVING and ORDER BY", () => {
  assert.deepEqual(offered("select o| from orders"), ["order_date"]);
  assert.deepEqual(offered("select id, c| from orders"), ["customer_id"]);
  assert.deepEqual(offered("select * from orders join customers on o|"), ["orders.id", "order_date"]);
  assert.deepEqual(offered("select status, count(*) from orders group by s|"), ["status"]);
  assert.deepEqual(offered("select status, count(*) from orders group by status having c|"), ["customer_id"]);
  assert.deepEqual(offered("select * from orders order by o|"), ["order_date"]);
  assert.deepEqual(offered("select * from orders where id in (select customer_id from orders where o|)"), ["order_date"]);
});

test("columns of every FROM / JOIN table; a column present in several is offered qualified", () => {
  assert.deepEqual(offered("select * from orders o join customers c on c.id = o.customer_id where e|"), ["email"]);
  assert.deepEqual(offered("select * from orders, customers where n|"), ["name"]);
  assert.deepEqual(offered("select * from orders o join customers c on o.customer_id = c.id where i|"), []);
  assert.deepEqual(offered("select * from orders o join customers c on o.customer_id = c.id where |").filter((x) => /id$/.test(x)).sort(), ["c.id", "customer_id", "o.id"]);
});

test("other dialects; nothing for unknown tables", () => {
  const my = I.buildCatalog("mysql", [{ ...ORDERS, name: "shop" }], "shop", null);
  assert.deepEqual(offered("select * from orders where o|", my, "mysql"), ["order_date"]);
  const ms = I.buildCatalog("mssql", [{ ...ORDERS, name: "dbo" }], "dbo", null);
  assert.deepEqual(offered("SELECT * FROM orders WHERE o|", ms, "mssql"), ["order_date"]);
  assert.equal(complete("select * from nosuch where o|", OPTS, OCAT), null);
});

test("keywords sit in a section after every code insight section (CodeMirror ranks sectioned below unsectioned)", () => {
  const r = complete("select * from orders where o|", OPTS, OCAT);
  assert.ok(Math.max(...r.items.map((x) => x.rank)) < K.KEYWORD_SECTION_RANK);
  assert.deepEqual(K.sectionedKeyword("ORDER", "keyword"), { label: "ORDER", type: "keyword", section: { name: "Keywords", rank: K.KEYWORD_SECTION_RANK } });
});

const kwDoc = "select * from orders where o";
const kwState = EditorState.create({ doc: kwDoc, extensions: [sqlLang({ dialect: PostgreSQL, schema: {}, upperCaseKeywords: true, keywordCompletion: K.sectionedKeyword })] });
const kwOpts = [];
for (const src of kwState.languageDataAt("autocomplete", kwDoc.length)) kwOpts.push(...((await src(new CompletionContext(kwState, kwDoc.length, false)))?.options ?? []));
test("the SQL language, given sectionedKeyword, sectionises every keyword it offers", () => {
  assert.ok(kwOpts.length > 100);
  assert.ok(kwOpts.every((o) => o.section?.name === "Keywords" && o.section.rank === K.KEYWORD_SECTION_RANK));
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
