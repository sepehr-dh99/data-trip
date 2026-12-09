// Node tests of the ERD diagram's pure modules (v0.24, board Z): the model (src/ui/erdModel.ts — markers, one-to-one /
// optional relations, the FK-index check, graph, visibility), the layered auto layout (src/ui/erdLayout.ts), the
// geometry and SVG export (erdGeom.ts, erdSvg.ts), the Mermaid / DBML / PlantUML generators (erdExport.ts, golden
// output) and Copy JOIN (erdSql.ts, coverage-gated: every dialect, hostile names, checked with the reference lexer).
// Run: node scripts/test-erd.mjs   (Node ≥ 22.18)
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

const M = await import("../src/ui/erdModel.ts");
const L = await import("../src/ui/erdLayout.ts");
const G = await import("../src/ui/erdGeom.ts");
const S = await import("../src/ui/erdSvg.ts");
const X = await import("../src/ui/erdExport.ts");
const J = await import("../src/ui/erdSql.ts");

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

// ------------------------------------------------------------------ fixture: payments + billing, hostile names

const col = (name, dataType, nullable = false) => ({ name, dataType, nullable, defaultValue: null });
const tbl = (name, columns, primaryKey = [], kind = "table") => ({ name, kind, columns, primaryKey, indexes: [], foreignKeys: [], comment: null });
const SCHEMAS = [
  { name: "billing", tables: [
    tbl("invoices", [col("id", "bigint"), col("merchant_id", "bigint"), col("number", "text"), col("total", "numeric(14,2)")], ["id"]),
    tbl("invoice_lines", [col("invoice_id", "bigint"), col("line_no", "integer"), col("payment_id", "bigint", true)], ["invoice_id", "line_no"]),
    tbl("credit_notes", [col("id", "bigint"), col("invoice_id", "bigint"), col("line_no", "integer"), col("issued_at", "timestamp with time zone", true)], ["id"]),
  ], routines: [], sequences: [] },
  { name: "public", tables: [
    tbl("checkouts", [col("id", "uuid")], ["id"]),
    tbl("merchants", [col("id", "bigint"), col("name", "character varying(100)"), col("mcc", "character(4)", true)], ["id"]),
    tbl("payments", [col("id", "bigint"), col("merchant_id", "bigint"), col("checkout_id", "uuid", true), col("amount", "numeric(12,2)")], ["id"]),
    tbl("refunds", [col("id", "bigint"), col("payment_id", "bigint"), col("parent_refund_id", "bigint", true), col('we"ird col', "double precision", true)], ["id"]),
    tbl("order items", [col("x", "integer")], []),
    tbl("order-items", [col("y", "text")], []),
    tbl("v_report", [col("a", "integer")], [], "view"),
  ], routines: [], sequences: [] },
];
const fk = (schema, table, name, columns, refSchema, refTable, refColumns, onDelete = "NO ACTION", onUpdate = "NO ACTION") => ({ schema, table, name, columns, refSchema, refTable, refColumns, onDelete, onUpdate });
const FKS = [
  fk("public", "payments", "payments_merchant_id_fkey", ["merchant_id"], "public", "merchants", ["id"], "RESTRICT"),
  fk("public", "payments", "payments_checkout_fkey", ["checkout_id"], "public", "checkouts", ["id"], "SET NULL"),
  fk("public", "refunds", "refunds_payment_id_fkey", ["payment_id"], "public", "payments", ["id"], "CASCADE"),
  fk("public", "refunds", "refunds_parent_fkey", ["parent_refund_id"], "public", "refunds", ["id"]),
  fk("billing", "invoices", "invoices_merchant_id_fkey", ["merchant_id"], "public", "merchants", ["id"]),
  fk("billing", "invoice_lines", "invoice_lines_invoice_id_fkey", ["invoice_id"], "billing", "invoices", ["id"], "CASCADE"),
  fk("billing", "invoice_lines", "invoice_lines_payment_id_fkey", ["payment_id"], "public", "payments", [], "SET NULL"),
  fk("billing", "credit_notes", "cn_line_fkey", ["invoice_id", "line_no"], "billing", "invoice_lines", ["invoice_id", "line_no"], "CASCADE", "CASCADE"),
  fk("public", "payments", "ghost_fkey", ["checkout_id"], "public", "missing_table", ["id"]),
];
const ix = (schema, table, name, columns, unique = false, primary = false) => ({ schema, table, name, columns, unique, primary });
const IXS = [
  ix("public", "merchants", "merchants_pkey", ["id"], true, true),
  ix("public", "payments", "payments_pkey", ["id"], true, true),
  ix("public", "payments", "payments_merchant_idx", ["merchant_id", "id"]),
  ix("public", "payments", "payments_checkout_key", ["checkout_id"], true),
  ix("public", "refunds", "refunds_pkey", ["id"], true, true),
  ix("billing", "invoices", "invoices_number_key", ["number"], true),
  ix("billing", "invoice_lines", "invoice_lines_pkey", ["invoice_id", "line_no"], true, true),
  ix("billing", "credit_notes", "credit_notes_line_idx", ["line_no", "invoice_id"]),
];

const GOLD_MERMAID = [
  "erDiagram",
  "    billing_credit_notes {",
  "        bigint id PK",
  "        bigint invoice_id FK",
  "        int line_no FK",
  "        timestamptz issued_at \"nullable\"",
  "    }",
  "    billing_invoice_lines {",
  "        bigint invoice_id PK, FK",
  "        int line_no PK",
  "        bigint payment_id FK \"nullable\"",
  "    }",
  "    billing_invoices {",
  "        bigint id PK",
  "        bigint merchant_id FK",
  "        text number UK",
  "        numeric total",
  "    }",
  "    checkouts {",
  "        uuid id PK",
  "    }",
  "    merchants {",
  "        bigint id PK",
  "        varchar(100) name",
  "        char(4) mcc \"nullable\"",
  "    }",
  "    order_items {",
  "        int x",
  "    }",
  "    order_items_2 {",
  "        text y",
  "    }",
  "    payments {",
  "        bigint id PK",
  "        bigint merchant_id FK",
  "        uuid checkout_id FK, UK \"nullable\"",
  "        numeric amount",
  "    }",
  "    refunds {",
  "        bigint id PK",
  "        bigint payment_id FK",
  "        bigint parent_refund_id FK \"nullable\"",
  "        float8 we_ird_col \"we'ird col, nullable\"",
  "    }",
  "    merchants ||--o{ payments : \"payments_merchant_id_fkey\"",
  "    checkouts |o--o| payments : \"payments_checkout_fkey\"",
  "    payments ||--o{ refunds : \"refunds_payment_id_fkey\"",
  "    refunds |o--o{ refunds : \"refunds_parent_fkey\"",
  "    merchants ||--o{ billing_invoices : \"invoices_merchant_id_fkey\"",
  "    billing_invoices ||--o{ billing_invoice_lines : \"invoice_lines_invoice_id_fkey\"",
  "    payments |o--o{ billing_invoice_lines : \"invoice_lines_payment_id_fkey\"",
  "    billing_invoice_lines ||--o{ billing_credit_notes : \"cn_line_fkey\"",
  "",
].join("\n");

const GOLD_MERMAIDKEYS = [
  "erDiagram",
  "    billing_credit_notes {",
  "        col id PK",
  "        col invoice_id FK",
  "        col line_no FK",
  "    }",
  "    billing_invoice_lines {",
  "        col invoice_id PK, FK",
  "        col line_no PK",
  "        col payment_id FK \"nullable\"",
  "    }",
  "    billing_invoices {",
  "        col id PK",
  "        col merchant_id FK",
  "        col number UK",
  "    }",
  "    checkouts {",
  "        col id PK",
  "    }",
  "    merchants {",
  "        col id PK",
  "    }",
  "    order_items",
  "    order_items_2",
  "    payments {",
  "        col id PK",
  "        col merchant_id FK",
  "        col checkout_id FK, UK \"nullable\"",
  "    }",
  "    refunds {",
  "        col id PK",
  "        col payment_id FK",
  "        col parent_refund_id FK \"nullable\"",
  "    }",
  "    merchants ||--o{ payments : \"payments_merchant_id_fkey\"",
  "    checkouts |o--o| payments : \"payments_checkout_fkey\"",
  "    payments ||--o{ refunds : \"refunds_payment_id_fkey\"",
  "    refunds |o--o{ refunds : \"refunds_parent_fkey\"",
  "    merchants ||--o{ billing_invoices : \"invoices_merchant_id_fkey\"",
  "    billing_invoices ||--o{ billing_invoice_lines : \"invoice_lines_invoice_id_fkey\"",
  "    payments |o--o{ billing_invoice_lines : \"invoice_lines_payment_id_fkey\"",
  "    billing_invoice_lines ||--o{ billing_credit_notes : \"cn_line_fkey\"",
  "",
].join("\n");

const GOLD_DBML = [
  "Table billing.credit_notes {",
  "  id bigint [pk]",
  "  invoice_id bigint [not null]",
  "  line_no int [not null]",
  "  issued_at timestamptz",
  "}",
  "Table billing.invoice_lines {",
  "  invoice_id bigint [not null]",
  "  line_no int [not null]",
  "  payment_id bigint",
  "  indexes {",
  "    (invoice_id, line_no) [pk]",
  "  }",
  "}",
  "Table billing.invoices {",
  "  id bigint [pk]",
  "  merchant_id bigint [not null]",
  "  number text [not null, unique]",
  "  total numeric(14,2) [not null]",
  "}",
  "Table public.checkouts {",
  "  id uuid [pk]",
  "}",
  "Table public.merchants {",
  "  id bigint [pk]",
  "  name varchar(100) [not null]",
  "  mcc char(4)",
  "}",
  "Table public.\"order items\" {",
  "  x int [not null]",
  "}",
  "Table public.\"order-items\" {",
  "  y text [not null]",
  "}",
  "Table public.payments {",
  "  id bigint [pk]",
  "  merchant_id bigint [not null]",
  "  checkout_id uuid [unique]",
  "  amount numeric(12,2) [not null]",
  "}",
  "Table public.refunds {",
  "  id bigint [pk]",
  "  payment_id bigint [not null]",
  "  parent_refund_id bigint",
  "  \"we\\\"ird col\" float8",
  "}",
  "Ref payments_merchant_id_fkey: public.payments.merchant_id > public.merchants.id [delete: restrict]",
  "Ref payments_checkout_fkey: public.payments.checkout_id - public.checkouts.id [delete: set null]",
  "Ref refunds_payment_id_fkey: public.refunds.payment_id > public.payments.id [delete: cascade]",
  "Ref refunds_parent_fkey: public.refunds.parent_refund_id > public.refunds.id",
  "Ref invoices_merchant_id_fkey: billing.invoices.merchant_id > public.merchants.id",
  "Ref invoice_lines_invoice_id_fkey: billing.invoice_lines.invoice_id > billing.invoices.id [delete: cascade]",
  "Ref invoice_lines_payment_id_fkey: billing.invoice_lines.payment_id > public.payments.id [delete: set null]",
  "Ref cn_line_fkey: billing.credit_notes.(invoice_id, line_no) > billing.invoice_lines.(invoice_id, line_no) [delete: cascade, update: cascade]",
  "",
].join("\n");

const GOLD_PLANTUML = [
  "@startuml",
  "hide circle",
  "skinparam linetype ortho",
  "",
  "package billing {",
  "  entity \"credit_notes\" as billing_credit_notes {",
  "    * id : bigint <<PK>>",
  "    --",
  "    * invoice_id : bigint <<FK>>",
  "    * line_no : int <<FK>>",
  "    issued_at : timestamptz",
  "  }",
  "  entity \"invoice_lines\" as billing_invoice_lines {",
  "    * invoice_id : bigint <<PK>> <<FK>>",
  "    * line_no : int <<PK>>",
  "    --",
  "    payment_id : bigint <<FK>>",
  "  }",
  "  entity \"invoices\" as billing_invoices {",
  "    * id : bigint <<PK>>",
  "    --",
  "    * merchant_id : bigint <<FK>>",
  "    * number : text",
  "    * total : numeric(14,2)",
  "  }",
  "}",
  "package public {",
  "  entity \"checkouts\" as public_checkouts {",
  "    * id : uuid <<PK>>",
  "  }",
  "  entity \"merchants\" as public_merchants {",
  "    * id : bigint <<PK>>",
  "    --",
  "    * name : varchar(100)",
  "    mcc : char(4)",
  "  }",
  "  entity \"order items\" as public_order_items {",
  "    --",
  "    * x : int",
  "  }",
  "  entity \"order-items\" as public_order_items_2 {",
  "    --",
  "    * y : text",
  "  }",
  "  entity \"payments\" as public_payments {",
  "    * id : bigint <<PK>>",
  "    --",
  "    * merchant_id : bigint <<FK>>",
  "    checkout_id : uuid <<FK>>",
  "    * amount : numeric(12,2)",
  "  }",
  "  entity \"refunds\" as public_refunds {",
  "    * id : bigint <<PK>>",
  "    --",
  "    * payment_id : bigint <<FK>>",
  "    parent_refund_id : bigint <<FK>>",
  "    we'ird col : float8",
  "  }",
  "}",
  "",
  "public_merchants ||--o{ public_payments : payments_merchant_id_fkey",
  "public_checkouts |o--o| public_payments : payments_checkout_fkey",
  "public_payments ||--o{ public_refunds : refunds_payment_id_fkey",
  "public_refunds |o--o{ public_refunds : refunds_parent_fkey",
  "public_merchants ||--o{ billing_invoices : invoices_merchant_id_fkey",
  "billing_invoices ||--o{ billing_invoice_lines : invoice_lines_invoice_id_fkey",
  "public_payments |o--o{ billing_invoice_lines : invoice_lines_payment_id_fkey",
  "billing_invoice_lines ||--o{ billing_credit_notes : cn_line_fkey",
  "@enduml",
  "",
].join("\n");

const model = () => M.buildModel("postgres", SCHEMAS, { foreignKeys: FKS, indexes: IXS });
const K = (s, n) => M.tableKey(s, n);
const fkBy = (m, name) => m.fks.find((f) => f.name === name);
const colOf = (m, s, t, c) => m.tables.get(K(s, t)).cols.find((x) => x.name === c);

// ------------------------------------------------------------------ model

test("model: base tables only, sorted by schema then name; schemas with tables", () => {
  const m = model();
  assert.deepEqual(m.order.map((k) => M.keyParts(k).name), ["credit_notes", "invoice_lines", "invoices", "checkouts", "merchants", "order items", "order-items", "payments", "refunds"]);
  assert.deepEqual(m.schemas, ["billing", "public"]);
  assert.equal(m.tables.has(K("public", "v_report")), false);
  assert.equal(m.indexesKnown, true);
  assert.equal(m.fksKnown, true);
  assert.deepEqual(M.keyParts(K("a\u0000b", "c")), { schema: "a", name: "\u0000b\u0000c".slice(1) });
});

test("model: PK / FK / UQ / IX markers", () => {
  const m = model();
  const flags = (c) => [c.pk && "PK", c.fk && "FK", c.uq && "UQ", c.ix && "IX"].filter(Boolean).join(" ");
  assert.equal(flags(colOf(m, "public", "payments", "id")), "PK");
  assert.equal(flags(colOf(m, "public", "payments", "merchant_id")), "FK IX");
  assert.equal(flags(colOf(m, "public", "payments", "checkout_id")), "FK UQ");
  assert.equal(flags(colOf(m, "billing", "invoices", "number")), "UQ");
  assert.equal(flags(colOf(m, "billing", "invoice_lines", "invoice_id")), "PK FK");
  assert.equal(flags(colOf(m, "billing", "credit_notes", "line_no")), "FK IX");
  assert.equal(flags(colOf(m, "billing", "credit_notes", "invoice_id")), "FK");
  assert.equal(colOf(m, "billing", "credit_notes", "issued_at").short, "timestamptz");
  assert.equal(colOf(m, "public", "merchants", "name").short, "varchar(100)");
});

test("model: relations — unknown targets dropped, implicit refs, one-to-one, optional, self", () => {
  const m = model();
  assert.equal(m.fks.length, 8);
  assert.equal(fkBy(m, "ghost_fkey"), undefined);
  const impl = fkBy(m, "invoice_lines_payment_id_fkey");
  assert.deepEqual(impl.refCols, ["id"]);
  assert.equal(impl.nullable, true);
  assert.equal(impl.unique, false);
  const oneToOne = fkBy(m, "payments_checkout_fkey");
  assert.equal(oneToOne.unique, true);
  assert.equal(oneToOne.nullable, true);
  const self = fkBy(m, "refunds_parent_fkey");
  assert.equal(self.self, true);
  assert.equal(self.from, self.to);
  const multi = fkBy(m, "cn_line_fkey");
  assert.deepEqual(multi.cols, ["invoice_id", "line_no"]);
  assert.equal(multi.onUpdate, "CASCADE");
  // a key whose columns are the child's primary key is one-to-one
  const lines = fkBy(m, "invoice_lines_invoice_id_fkey");
  assert.equal(lines.unique, false);
  assert.equal(m.byTable.get(K("public", "refunds")).filter((f) => f.self).length, 1);
});

test("model: FK index check — leading columns of an index, the primary key, missing, unknown", () => {
  const m = model();
  assert.equal(fkBy(m, "payments_merchant_id_fkey").index, "payments_merchant_idx");
  assert.equal(fkBy(m, "invoice_lines_invoice_id_fkey").index, "invoice_lines_pkey");
  assert.equal(fkBy(m, "cn_line_fkey").index, "credit_notes_line_idx");
  assert.equal(fkBy(m, "refunds_payment_id_fkey").index, null);
  assert.deepEqual(M.unindexedFks(m.fks).map((f) => f.name).sort(), ["invoice_lines_payment_id_fkey", "invoices_merchant_id_fkey", "refunds_parent_fkey", "refunds_payment_id_fkey"]);
  const t = M.indexText(m, fkBy(m, "refunds_payment_id_fkey"));
  assert.equal(t.ok, false);
  assert.match(t.text, /none on refunds \(payment_id\) — deleting from payments scans refunds/);
  assert.deepEqual(M.indexText(m, fkBy(m, "payments_merchant_id_fkey")), { ok: true, text: "✓ payments_merchant_idx" });
  // indexes not read: only the primary key counts, the rest is unknown; no UQ / IX markers
  const n = M.buildModel("postgres", SCHEMAS, { foreignKeys: FKS, indexes: null });
  assert.equal(n.indexesKnown, false);
  assert.equal(fkBy(n, "refunds_payment_id_fkey").index, undefined);
  assert.equal(fkBy(n, "invoice_lines_invoice_id_fkey").index, "primary key");
  assert.equal(M.indexText(n, fkBy(n, "refunds_payment_id_fkey")).ok, null);
  assert.equal(colOf(n, "public", "payments", "checkout_id").uq, false);
  assert.equal(M.unindexedFks(n.fks).length, 0);
  // foreign keys not read: no relations
  const f = M.buildModel("postgres", SCHEMAS, { foreignKeys: null, indexes: IXS });
  assert.equal(f.fksKnown, false);
  assert.equal(f.fks.length, 0);
});

test("model: duplicate constraint names on one table get distinct ids", () => {
  const dup = [...FKS, { ...FKS[0], columns: ["merchant_id"] }];
  const m = M.buildModel("postgres", SCHEMAS, { foreignKeys: dup, indexes: IXS });
  const ids = m.fks.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("model: cardinality texts", () => {
  const m = model();
  assert.equal(M.cardinalityText(m, fkBy(m, "refunds_payment_id_fkey")), "many refunds → one payments");
  assert.equal(M.cardinalityText(m, fkBy(m, "payments_checkout_fkey")), "one payments → zero or one checkouts");
  assert.equal(M.cardinalityText(m, fkBy(m, "refunds_parent_fkey")), "refunds row → parent refunds row (optional)");
  const req = { ...fkBy(m, "refunds_parent_fkey"), nullable: false };
  assert.equal(M.cardinalityText(m, req), "refunds row → parent refunds row (required)");
});

test("model: shortType per dialect", () => {
  const s = M.shortType;
  assert.equal(s("postgres", "timestamp(3) with time zone"), "timestamptz(3)");
  assert.equal(s("postgres", "timestamp without time zone"), "timestamp");
  assert.equal(s("postgres", "time with time zone"), "timetz");
  assert.equal(s("postgres", "time without time zone"), "time");
  assert.equal(s("postgres", "character varying"), "varchar");
  assert.equal(s("postgres", "integer[]"), "int[]");
  assert.equal(s("postgres", "double precision"), "float8");
  assert.equal(s("postgres", "boolean"), "bool");
  assert.equal(s("postgres", "bit varying(8)"), "varbit(8)");
  assert.equal(s("postgres", "payment_status"), "payment_status");
  assert.equal(s("mysql", "int(11)"), "int");
  assert.equal(s("mysql", "bigint(20) unsigned"), "bigint unsigned");
  assert.equal(s("mysql", "tinyint(1)"), "tinyint(1)");
  assert.equal(s("mysql", "int(10) unsigned zerofill"), "int unsigned");
  assert.equal(s("mysql", "enum('a','b','c')"), "enum(…)");
  assert.equal(s("mssql", "nvarchar(max)"), "nvarchar(max)");
  assert.equal(s("sqlite", "VARCHAR(40)"), "VARCHAR(40)");
  assert.equal(s("postgres", "x".repeat(40)), "x".repeat(21) + "…");
  assert.equal(s("postgres", "x".repeat(40), Infinity), "x".repeat(40));
});

test("graph: neighbours, hop distances, FK path (up through keys, one level down)", () => {
  const m = model();
  assert.deepEqual(M.neighbors(m, K("public", "refunds")), [K("public", "payments")]);
  const d = M.distances(m, K("public", "refunds"));
  assert.equal(d.get(K("public", "refunds")), 0);
  assert.equal(d.get(K("public", "payments")), 1);
  assert.equal(d.get(K("public", "merchants")), 2);
  assert.equal(d.get(K("billing", "credit_notes")), 3);
  assert.equal(d.has(K("public", "order items")), false);
  const p = M.fkPath(m, K("billing", "credit_notes"), "invoice_id");
  assert.deepEqual([...p.edges].map((id) => m.fks.find((f) => f.id === id).name).sort(), ["cn_line_fkey", "invoice_lines_invoice_id_fkey"]);
  assert.ok(p.cols.has(M.colKey(K("billing", "invoices"), "id")));
  assert.ok(p.cols.has(M.colKey(K("billing", "credit_notes"), "line_no")));
  const down = M.fkPath(m, K("public", "payments"), "id");
  assert.deepEqual([...down.edges].map((id) => m.fks.find((f) => f.id === id).name).sort(), ["invoice_lines_payment_id_fkey", "refunds_payment_id_fkey"]);
  // self-reference: no endless recursion
  const self = M.fkPath(m, K("public", "refunds"), "parent_refund_id");
  assert.equal(self.edges.size, 1);
});

test("visibility: scope, start table with levels, added / removed, related, suggestions", () => {
  const m = model();
  const none = new Set();
  const v = (o) => M.visibleTables(m, { base: [], focus: null, levels: 1, added: none, removed: none, ...o }).map((k) => M.keyParts(k).name);
  assert.deepEqual(v({ base: [K("public", "refunds"), K("nope", "x")] }), ["refunds"]);
  assert.deepEqual(v({ focus: K("public", "refunds"), levels: 0 }), ["refunds"]);
  assert.deepEqual(v({ focus: K("public", "refunds"), levels: 1 }), ["payments", "refunds"]);
  assert.deepEqual(v({ focus: K("public", "refunds"), levels: 2 }), ["invoice_lines", "checkouts", "merchants", "payments", "refunds"]);
  assert.equal(v({ focus: K("public", "refunds"), levels: "all" }).length, 7);
  assert.deepEqual(v({ focus: K("public", "refunds"), added: new Set([K("public", "order items"), K("x", "y")]), removed: new Set([K("public", "payments")]) }), ["order items", "refunds"]);
  assert.deepEqual(v({ focus: K("gone", "t"), base: [K("public", "merchants")] }), ["merchants"]);
  assert.deepEqual(M.withRelated(m, [K("public", "refunds")]).map((k) => M.keyParts(k).name), ["payments", "refunds"]);
  assert.deepEqual(M.visibleFks(m, new Set([K("public", "refunds"), K("public", "payments")])).map((f) => f.name), ["refunds_payment_id_fkey", "refunds_parent_fkey"]);
  assert.deepEqual(M.suggestStarts(m, m.order, 2).map((k) => M.keyParts(k).name), ["payments", "invoice_lines"]);
  assert.equal(M.PICK_START_OVER, 80);
  assert.equal(M.KEYS_ONLY_OVER, 40);
});

test("display names: the default schema (or a single one) unprefixed", () => {
  const m = model();
  assert.deepEqual(M.displayName(m, K("public", "refunds"), "public"), { prefix: "", name: "refunds" });
  assert.deepEqual(M.displayName(m, K("billing", "invoices"), "public"), { prefix: "billing.", name: "invoices" });
  assert.deepEqual(M.displayName(m, K("x", "gone"), "public"), { prefix: "", name: "gone" });
  const one = M.buildModel("sqlite", [SCHEMAS[1]], { foreignKeys: [], indexes: [] });
  assert.deepEqual(M.displayName(one, K("public", "refunds"), null), { prefix: "", name: "refunds" });
});

// ------------------------------------------------------------------ layout

const overlaps = (nodes, pos) => {
  let n = 0;
  for (let a = 0; a < nodes.length; a++)
    for (let b = a + 1; b < nodes.length; b++) {
      const A = { ...nodes[a], ...pos.get(nodes[a].id) };
      const B = { ...nodes[b], ...pos.get(nodes[b].id) };
      if (A.x < B.x + B.w && B.x < A.x + A.w && A.y < B.y + B.h && B.y < A.y + A.h) n++;
    }
  return n;
};

test("layout: parents left of children, no overlaps, deterministic, cycles and self loops", () => {
  const m = model();
  const nodes = m.order.map((k) => ({ id: k, w: 200, h: 60 + (k.length % 5) * 18, group: m.tables.get(k).schema }));
  const edges = [...m.fks.map((f) => ({ from: f.from, to: f.to })), { from: K("public", "merchants"), to: K("billing", "credit_notes") }, { from: "missing", to: K("public", "refunds") }];
  const pos = L.layeredLayout(nodes, edges);
  assert.equal(pos.size, nodes.length);
  assert.equal(overlaps(nodes, pos), 0);
  assert.ok(pos.get(K("public", "payments")).x < pos.get(K("public", "refunds")).x);
  const acyclic = L.layeredLayout(nodes, m.fks.map((f) => ({ from: f.from, to: f.to })));
  for (const f of m.fks) if (!f.self) assert.ok(acyclic.get(f.to).x < acyclic.get(f.from).x, f.name);
  assert.deepEqual([...L.layeredLayout(nodes, edges)], [...pos]);
  const g = L.layeredLayout(nodes, edges, { group: true });
  assert.equal(overlaps(nodes, g), 0);
  assert.equal(L.layeredLayout([], []).size, 0);
  for (const p of pos.values()) assert.ok(p.x >= 0 && p.y >= 0);
});

test("layout: 300 random tables stay fast and overlap-free; tall layers wrap", () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const nodes = Array.from({ length: 300 }, (_, i) => ({ id: "t" + i, w: 200, h: 40 + Math.floor(rnd() * 200) }));
  const edges = [];
  for (let i = 1; i < 300; i++) edges.push({ from: "t" + i, to: "t" + Math.floor(rnd() * Math.min(i, 3)) });
  const t0 = performance.now();
  const pos = L.layeredLayout(nodes, edges);
  assert.ok(performance.now() - t0 < 2000);
  assert.equal(overlaps(nodes, pos), 0);
  const w = Math.max(...nodes.map((n) => pos.get(n.id).x + n.w));
  const h = Math.max(...nodes.map((n) => pos.get(n.id).y + n.h));
  assert.ok(h < w * 2, `aspect ${w}×${h}`);
});

test("layout helpers: placeInOrder keeps order and gaps; grid", () => {
  assert.deepEqual(L.placeInOrder([0, 0, 0], [10, 10, 10], 5), [-15, 0, 15]);
  assert.deepEqual(L.placeInOrder([0, 100], [10, 10], 5), [0, 100]);
  const g = L.gridLayout([{ id: "a", w: 100, h: 50 }, { id: "b", w: 100, h: 20 }, { id: "c", w: 100, h: 30 }], 2, 10, 10);
  assert.deepEqual([...g.pos], [["a", { x: 0, y: 0 }], ["b", { x: 110, y: 0 }], ["c", { x: 0, y: 60 }]]);
  assert.equal(g.w, 210);
  assert.equal(g.h, 90);
  assert.equal(L.gridLayout([]).pos.size, 0);
});

// ------------------------------------------------------------------ geometry & SVG

test("geometry: rows, heights, crow's feet per direction", () => {
  const m = model();
  const t = m.tables.get(K("public", "payments"));
  assert.equal(G.cardRows(t, "all", false).rows.length, 4);
  assert.deepEqual(G.cardRows(t, "keys", false).rows.map((c) => c.name), ["id", "merchant_id", "checkout_id"]);
  assert.equal(G.cardRows(t, "keys", false).hidden, 1);
  assert.deepEqual(G.cardRows(t, "names", false), { rows: [], hidden: 0 });
  assert.deepEqual(G.cardRows(t, "all", true), { rows: [], hidden: 0 });
  assert.equal(G.cardHeight(3, 1), 28 + 54 + 18 + 6);
  assert.equal(G.rowY(100, -1), 114);
  assert.equal(G.rowY(100, 2), 100 + 28 + 36 + 9);
  const many = G.edgeGeom({ self: false, unique: false, nullable: false }, { x: 400, y: 0 }, [50], { x: 0, y: 0 }, [40]);
  assert.ok(many.d.startsWith("M400 50C"));
  assert.ok(many.marks.includes("L400 44.5"));
  assert.equal(many.circles.length, 1);
  const one = G.edgeGeom({ self: false, unique: true, nullable: true }, { x: 0, y: 0 }, [50, 68], { x: 400, y: 0 }, [40, 58]);
  assert.ok(one.d.startsWith("M205 59C"));
  assert.equal(one.circles.length, 2);
  const self = G.edgeGeom({ self: true, unique: false, nullable: true }, { x: 0, y: 0 }, [60], { x: 0, y: 0 }, [40]);
  assert.ok(self.d.startsWith("M200 60C246 60 246 40 200 40"));
  const stacked = G.edgeGeom({ self: false, unique: false, nullable: false }, { x: 0, y: 200 }, [210], { x: 50, y: 0 }, [10]);
  assert.ok(stacked.d.startsWith("M0 210C-50 210 0 10 50 10"));
});

test("SVG export: size, escaping, transparent background, frames", () => {
  const card = { x: 10, y: 20, h: 70, prefix: "billing.", name: 'a<b>&"c', color: "#8fb4ff", rows: [{ k1: "PK", k2: "FK", name: "id", type: "bigint", nullable: false }, { k1: "", k2: "", name: "x'y", type: "text", nullable: true }], note: "+ 2 more columns", meta: "" };
  const plain = { ...card, x: 300, color: null, rows: [], note: "", meta: "4 cols" };
  const edge = { geom: G.edgeGeom({ self: false, unique: false, nullable: true }, { x: 300, y: 20 }, [34], { x: 10, y: 20 }, [57]) };
  const r = S.diagramSvg([card, plain], [edge], [{ x: 0, y: 0, w: 520, h: 120, label: "billing · 2", color: null }], { transparent: false });
  assert.equal(r.width, 520 + 80);
  assert.equal(r.height, 120 + 22 + 80);
  assert.ok(r.svg.startsWith("<svg xmlns=\"http://www.w3.org/2000/svg\""));
  assert.ok(r.svg.includes("a&lt;b&gt;&amp;&quot;c"));
  assert.ok(r.svg.includes("x&#39;y"));
  assert.ok(r.svg.includes('fill="#141418"'));
  assert.ok(!r.svg.includes("<b>"));
  assert.ok(!S.diagramSvg([card], [], [], { transparent: true }).svg.includes('fill="#141418"'));
  assert.equal(S.diagramSvg([], [], [], { transparent: true, pad: 0 }).width, 100);
  assert.equal(S.fit("abcdefghij", 35, 7), "abcd…");
  assert.equal(S.fit("abc", 70, 7), "abc");
});

// ------------------------------------------------------------------ text exports (golden)

test("export: Mermaid golden (types without commas, prefixed schemas, unique names, nullable notes)", () => {
  const m = model();
  assert.equal(X.toMermaid(m, m.order, m.fks, { cols: "all", types: true, defaultSchema: "public" }), GOLD_MERMAID);
  assert.equal(X.toMermaid(m, m.order, m.fks, { cols: "keys", types: false, defaultSchema: "public" }), GOLD_MERMAIDKEYS);
  // one schema: no prefixes; relations only between exported tables
  const pub = m.order.filter((k) => k.startsWith("public"));
  const out = X.exportText("mermaid", m, pub, m.fks, { cols: "all", types: true, defaultSchema: null });
  assert.ok(out.includes("    payments {") && !out.includes("billing"));
  assert.equal(X.mermaidType("numeric(12,2)"), "numeric");
  assert.equal(X.mermaidType("timestamp(3) with time zone"), "timestamp(3)_with_time_zone");
  assert.equal(X.mermaidType('"char"'), "char");
  assert.equal(X.mermaidType("1x"), "t1x");
  assert.equal(X.mermaidType("int[]"), "int[]");
});

test("export: DBML golden (quoted names, composite keys, ref rules, one-to-one)", () => {
  const m = model();
  assert.equal(X.toDbml(m, m.order, m.fks, { cols: "all", types: true, defaultSchema: "public" }), GOLD_DBML);
  assert.equal(X.dbmlType("numeric(12,2)"), "numeric(12,2)");
  assert.equal(X.dbmlType("double precision"), '"double precision"');
  assert.equal(X.dbmlType('a"b\\c'), '"a\\"b\\\\c"');
  assert.equal(X.dbmlType("int[]"), "int[]");
  const noTypes = X.exportText("dbml", m, [K("public", "checkouts")], m.fks, { cols: "all", types: false, defaultSchema: "public" });
  assert.equal(noTypes, "Table public.checkouts {\n  id col [pk]\n}\n");
});

test("export: PlantUML golden (packages, NOT NULL stars, aliases)", () => {
  const m = model();
  assert.equal(X.toPlantUml(m, m.order, m.fks, { cols: "all", types: true, defaultSchema: "public" }), GOLD_PLANTUML);
  const odd = M.buildModel("postgres", [{ name: 'my "schema"', tables: SCHEMAS[1].tables.slice(0, 1), routines: [], sequences: [] }], { foreignKeys: [], indexes: [] });
  const out = X.exportText("plantuml", odd, odd.order, [], { cols: "keys", types: false, defaultSchema: null });
  assert.ok(out.includes("package \"my 'schema'\" {"));
  assert.ok(out.includes("    * id <<PK>>"));
  assert.equal(X.TEXT_EXT.plantuml, "puml");
});

// ------------------------------------------------------------------ Copy JOIN (coverage-gated)

const DRIVERS = ["postgres", "mysql", "mssql", "sqlite"];
const LEX = { postgres: "postgres", mysql: "mysql", mssql: "mssql", sqlite: "sqlite" };

test("Copy JOIN: same schema, cross schema, multi-column, self-reference alias", () => {
  const fk = { schema: "public", table: "refunds", cols: ["payment_id"], refSchema: "public", refTable: "payments", refCols: ["id"] };
  assert.equal(J.joinSql("postgres", fk), "JOIN payments ON payments.id = refunds.payment_id");
  assert.equal(J.joinSql("postgres", { ...fk, schema: "billing", table: "invoice_lines" }), "JOIN public.payments ON payments.id = invoice_lines.payment_id");
  assert.equal(
    J.joinSql("mssql", { schema: "dbo", table: "credit_notes", cols: ["invoice_id", "line_no"], refSchema: "dbo", refTable: "invoice_lines", refCols: ["invoice_id", "line_no"] }),
    "JOIN invoice_lines ON invoice_lines.invoice_id = credit_notes.invoice_id AND invoice_lines.line_no = credit_notes.line_no",
  );
  assert.equal(J.joinSql("mysql", { ...fk, table: "payments", cols: ["parent_id"] }), "JOIN payments AS parent ON parent.id = payments.parent_id");
  assert.equal(J.joinSql("sqlite", { schema: "main", table: "parent", cols: ["up"], refSchema: "main", refTable: "parent", refCols: ["id"] }), "JOIN parent AS parent_row ON parent_row.id = parent.up");
  assert.equal(J.joinSql("postgres", { schema: "a", table: "t", cols: ["x"], refSchema: "b", refTable: "t", refCols: ["id"] }), "JOIN b.t AS parent ON parent.id = t.x");
});

test("Copy JOIN: hostile names are quoted per dialect and stay one clause", () => {
  const names = ['we"ird', "it's", "a]b", "a`b", "Select", "order", "x y", "ünï", "--c", "/*x*/"];
  for (const d of DRIVERS) {
    for (const n of names) {
      const sql = J.joinSql(d, { schema: "s1", table: n, cols: [n + "_id"], refSchema: "s 2", refTable: n + "p", refCols: [n] });
      const toks = lexRef("SELECT 1 FROM t " + sql, LEX[d]);
      assert.ok(!toks.some((t) => t.open), `${d} ${n}: ${sql}`);
      assert.ok(sql.startsWith("JOIN "), sql);
      assert.ok(!/;/.test(sql.replace(/(["`\]])[^"`\]]*\1/g, "")), sql);
    }
  }
  assert.equal(J.joinSql("postgres", { schema: "s", table: "Child", cols: ["Pid"], refSchema: "s", refTable: "par ent", refCols: ["ID"] }), 'JOIN "par ent" ON "par ent"."ID" = "Child"."Pid"');
  assert.equal(J.joinSql("mssql", { schema: "s", table: "a]b", cols: ["c"], refSchema: "o", refTable: "p", refCols: ["id"] }), "JOIN o.p ON p.id = [a]]b].c");
  assert.equal(J.joinSql("mysql", { schema: "s", table: "a`b", cols: ["c"], refSchema: "s", refTable: "order", refCols: ["id"] }), "JOIN `order` ON `order`.id = `a``b`.c");
});

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
