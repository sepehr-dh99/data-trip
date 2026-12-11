// v0.25 (board AB · smarter SQL editor): code insight for SQL consoles, the pure part. A catalog built from the
// explorer's introspection (columns with types, primary / foreign keys, indexes, comments) and wave 1's table
// statistics; completions for the position being typed (FK-aware JOINs with the ON condition filled in, alias-aware
// columns, schema-qualified tables); the board's inspections with their quick fixes (text edits of the statement —
// nothing here ever runs SQL); and the symbol under a position (hover cards, go to declaration, rename alias).
// No DOM, no I/O; the CodeMirror side is codeInsight.ts. Node tests: scripts/test-insight.mjs (coverage-gated).
import type { Driver, IndexNode, SchemaNode, TableKind, TableStat } from "../types";
import { quoteIfNeeded } from "./sqlutil";
import { shortType } from "./erdModel";
import { statKey } from "./tableStatsCore";
import type { StatsMap } from "./tableStatsCore";
import { rowsLabel } from "./perfSettings";
import { addLimit } from "./perfGuard";
import { humanSize } from "./format";
import type { InspectionId } from "./insightSettings";
import { clauseAt, cursorContext, findCte, findRef, normRange, outputColumns, sameName, scopeAt } from "./sqlScope";
import type { ColRef, Cte, NamePart, Parsed, Scope, TableRef } from "./sqlScope";

// ------------------------------------------------------------------ catalog

export interface CatFk {
  name: string;
  from: CatTable;
  to: CatTable;
  cols: string[];
  refCols: string[];
  /** The FK columns are a unique key of the child (one-to-one). */
  unique: boolean;
  /** Some FK column is nullable. */
  nullable: boolean;
}

export interface CatColumn {
  name: string;
  type: string;
  nullable: boolean;
  def: string | null;
  pk: boolean;
  /** The (first) foreign key this column belongs to. */
  fk: CatFk | null;
}

export interface CatTable {
  schema: string;
  name: string;
  kind: TableKind;
  cols: CatColumn[];
  pk: string[];
  /** Foreign keys of this table (to parents) and to it (from children). */
  out: CatFk[];
  in: CatFk[];
  indexes: IndexNode[];
  comment: string | null;
}

export interface Catalog {
  driver: Driver;
  /** Where unqualified names resolve first (PostgreSQL search_path head, SQL Server default schema, …). */
  defaultSchema: string | null;
  tables: CatTable[];
  schemas: string[];
  stats: StatsMap | null;
}

const sameSet = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/** The catalog of one database's introspection (+ statistics when known). */
export function buildCatalog(driver: Driver, schemas: SchemaNode[], defaultSchema: string | null, stats: StatsMap | null = null): Catalog {
  const tables: CatTable[] = [];
  const fallback = driver === "postgres" ? "public" : driver === "mssql" ? "dbo" : driver === "sqlite" ? "main" : null;
  const def = defaultSchema ?? (schemas.length === 1 ? schemas[0].name : fallback);
  const raw: [CatTable, SchemaNode["tables"][number]][] = [];
  for (const s of schemas) {
    for (const t of s.tables) {
      const ct: CatTable = {
        schema: s.name,
        name: t.name,
        kind: t.kind,
        cols: t.columns.map((c) => ({ name: c.name, type: c.dataType, nullable: c.nullable, def: c.defaultValue, pk: t.primaryKey.includes(c.name), fk: null })),
        pk: t.primaryKey,
        out: [],
        in: [],
        indexes: t.indexes ?? [],
        comment: t.comment,
      };
      tables.push(ct);
      raw.push([ct, t]);
    }
  }
  for (const [ct, t] of raw) {
    for (const f of t.foreignKeys ?? []) {
      const to = tables.find((x) => x.schema === (f.refSchema ?? ct.schema) && x.name === f.refTable);
      if (!to) continue;
      // SQLite `REFERENCES parent` without columns: the parent's primary key
      const refCols = f.refColumns.length === f.columns.length ? f.refColumns : to.pk.slice(0, f.columns.length);
      const unique = sameSet(ct.pk, f.columns) || ct.indexes.some((ix) => ix.unique && sameSet(ix.columns, f.columns));
      const nullable = f.columns.some((c) => ct.cols.find((x) => x.name === c)?.nullable === true);
      const fk: CatFk = { name: f.name, from: ct, to, cols: f.columns, refCols, unique, nullable };
      ct.out.push(fk);
      to.in.push(fk);
      for (const c of ct.cols) if (!c.fk && f.columns.includes(c.name)) c.fk = fk;
    }
  }
  return { driver, defaultSchema: def, tables, schemas: schemas.map((s) => s.name), stats };
}

/** How the server compares a name part as written with a catalog name (PostgreSQL folds unquoted names). */
function eq(d: Driver, p: NamePart, name: string): boolean {
  return d === "postgres" ? (p.quoted ? p.value : p.value.toLowerCase()) === name : p.value.toLowerCase() === name.toLowerCase();
}

/**
 * The catalog table a name refers to: one part → the default schema's, else the only one of that name; two parts →
 * schema.table. null = certainly not there; undefined = can't tell (unknown schema / database / cross-source name, or
 * the name exists in several schemas).
 */
export function resolveTable(cat: Catalog, parts: NamePart[]): CatTable | null | undefined {
  const d = cat.driver;
  if (parts.length === 1) {
    const all = cat.tables.filter((t) => eq(d, parts[0], t.name));
    const hit = all.find((t) => t.schema === cat.defaultSchema) ?? (all.length === 1 ? all[0] : undefined);
    return hit ?? (all.length ? undefined : null);
  }
  if (parts.length !== 2 || !cat.schemas.some((s) => eq(d, parts[0], s))) return undefined;
  return cat.tables.find((t) => eq(d, parts[0], t.schema) && eq(d, parts[1], t.name)) ?? null;
}

/** The statistics of a table (undefined = unknown). */
export function statOf(cat: Catalog, t: CatTable): TableStat | undefined {
  return cat.stats?.get(statKey(cat.driver, t.schema, t.name));
}

/** `~83.2M`, or "" when the row estimate is unknown. */
export function rowsText(cat: Catalog, t: CatTable): string {
  const r = statOf(cat, t)?.rows;
  return r === null || r === undefined ? "" : "~" + rowsLabel(Math.round(r));
}

/** How the table is written in SQL: bare in the default schema (or the only one), else schema-qualified. */
export function tableSql(cat: Catalog, t: CatTable): string {
  const name = quoteIfNeeded(cat.driver, t.name);
  return t.schema === cat.defaultSchema || cat.schemas.length <= 1 ? name : quoteIfNeeded(cat.driver, t.schema) + "." + name;
}

const colSql = (cat: Catalog, name: string): string => quoteIfNeeded(cat.driver, name);

/** "3 h ago", "35 min ago", "2 d ago", "just now". */
export function ago(iso: string | null | undefined, now: number): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!isFinite(t)) return "";
  const min = Math.max(0, Math.round((now - t) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

/** The newer of last ANALYZE / autoanalyze. */
function analyzedAt(s: TableStat | undefined): string | null {
  const a = s?.lastAnalyze ?? null;
  const b = s?.lastAutoanalyze ?? null;
  return a && b ? (a > b ? a : b) : (a ?? b);
}

/** Levenshtein distance (names are short). */
export function distance(a: string, b: string): number {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[y.length];
}

/** The closest name ("did you mean"): at most 2 edits (a third of a long name), ties → the first. */
export function closest<T>(want: string, among: T[], name: (x: T) => string): T | null {
  let best: T | null = null;
  let bd = Math.max(2, Math.floor(want.length / 3)) + 1;
  for (const x of among) {
    const d = distance(want, name(x));
    if (d < bd) {
      bd = d;
      best = x;
    }
  }
  return best;
}

// ------------------------------------------------------------------ what a table reference is

export type Source =
  | { kind: "table"; table: CatTable }
  | { kind: "cte"; cte: Cte; cols: string[] | null }
  | { kind: "derived"; cols: string[] | null }
  | { kind: "unknown" };

/** What a FROM item reads: a catalog table, a CTE, a derived table / function (columns when known), or unknown. */
export function sourceOf(cat: Catalog | null, sc: Scope, r: TableRef): Source {
  if (r.kind === "table") {
    const cte = r.parts.length === 1 ? findCte(sc, r.parts[0]) : null;
    if (cte) return { kind: "cte", cte, cols: r.colAliases.length ? r.colAliases : cteCols(cte) };
    const t = cat ? resolveTable(cat, r.parts) : null;
    return t ? { kind: "table", table: t } : { kind: "unknown" };
  }
  if (r.colAliases.length) return { kind: "derived", cols: r.colAliases };
  return { kind: "derived", cols: r.sub ? outputColumns(r.sub) : null };
}

/** Output columns of a CTE: its column list, else its body's (null = unknown). */
function cteCols(c: Cte): string[] | null {
  return c.cols.length ? c.cols : c.sub ? outputColumns(c.sub) : null;
}

/** Column names of a source (null = unknown). */
function colsOf(s: Source): string[] | null {
  return s.kind === "table" ? s.table.cols.map((c) => c.name) : s.kind === "unknown" ? null : s.cols;
}

/** How the statement refers to a FROM item: its alias as written, else its name as written. */
function refText(p: Parsed, r: TableRef): string {
  const n = r.alias ?? r.parts[r.parts.length - 1];
  return p.text.slice(n.from, n.to);
}

/** Has the column (catalog case rules for tables; derived names case-insensitively). */
function hasCol(cat: Catalog | null, s: Source, col: NamePart): boolean {
  if (s.kind === "table") return s.table.cols.some((c) => eq(cat!.driver, col, c.name));
  return (colsOf(s) as string[]).some((c) => sameName({ value: c, quoted: false, from: 0, to: 0 }, col));
}

/** The source a qualified column reference reads (its qualifier: an alias / table / CTE, or schema.table). */
function qualifierSource(cat: Catalog | null, sc: Scope, c: ColRef): { source: Source; ref: TableRef | null } | null {
  const q = c.parts.slice(0, -1);
  if (q.length === 1) {
    const hit = findRef(sc, q[0]);
    if (hit) return { source: sourceOf(cat, hit.scope, hit.ref), ref: hit.ref };
    return null;
  }
  if (q.length === 2 && cat) {
    const t = resolveTable(cat, q);
    return t ? { source: { kind: "table", table: t }, ref: null } : null;
  }
  return null;
}

// ------------------------------------------------------------------ completion

export interface InsightOpts {
  fkJoins: boolean;
  details: boolean;
  qualify: boolean;
  alias: "init" | "first" | "none";
}

export type Tone = "type" | "key" | "num" | "plain" | "dim";

export interface InfoRow {
  k: string;
  v: string;
  tone: Tone;
}

export interface InfoModel {
  title: string;
  rows: InfoRow[];
  comment: string;
  /** Load the column comment lazily (table_extras) when the panel opens. */
  commentOf: { schema: string; table: string; column: string } | null;
}

export interface CompItem {
  /** Matched against the typed text. */
  label: string;
  /** Inserted. */
  apply: string;
  type: "class" | "property" | "namespace" | "variable";
  detail: string;
  /** Grey text after the label (" r ON r.payment_id = p.id", "  → checkouts.id"). */
  extra: string;
  badge: "PK" | "FK" | "";
  section: string;
  note: string;
  rank: number;
  boost: number;
  /** JOIN items: offset in `apply` where the ON condition starts (⇥ selects it); -1 = none. */
  onAt: number;
  /** Re-open completion after inserting (schema → its tables). */
  reopen: boolean;
  info: InfoModel | null;
}

export interface Completions {
  /** Statement offset where the replaced word starts. */
  from: number;
  items: CompItem[];
  /** Footer: JOIN suggestions or a plain list. */
  foot: "join" | "list";
}

const ALIAS_STOP = new Set("as at by do go if in is of on or to all and any are asc end for key not set top use".split(" "));

/** Alias for a new table: initials (payment_events → pe) or first letter, never one already taken (customers → cu). */
export function aliasFor(name: string, taken: string[], style: InsightOpts["alias"]): string {
  if (style === "none") return "";
  const low = name.toLowerCase().replace(/[^a-z0-9_]/g, "");
  const base = /^[a-z_]/.test(low) ? low : "t" + low;
  const words = base.split("_").filter(Boolean);
  const first = (style === "first" || words.length === 0 ? base[0] : words.map((w) => w[0]).join("")) as string;
  const ok = (a: string): boolean => !taken.includes(a) && !ALIAS_STOP.has(a);
  // a one-letter table needs no alias of the same name
  if (first === low) return "";
  if (ok(first)) return first;
  for (let n = 2; n <= base.length; n++) if (ok(base.slice(0, n))) return base.slice(0, n);
  let n = 2;
  while (!ok(first + n)) n++;
  return first + n;
}

const item = (x: Partial<CompItem> & Pick<CompItem, "label" | "apply" | "type" | "section">): CompItem => ({ detail: "", extra: "", badge: "", note: "", rank: 5, boost: 0, onAt: -1, reopen: false, info: null, ...x });

/** "table", "view", "materialized view". */
const kindText = (k: TableKind): string => (k === "materialized" ? "materialized view" : k);

function columnItem(cat: Catalog, t: CatTable, c: CatColumn, o: InsightOpts, label: string, section: string, note: string, rank: number): CompItem {
  const fk = c.fk;
  const ref = fk ? `${fk.to.name}.${fk.refCols[fk.cols.indexOf(c.name)]}` : "";
  const rows: InfoRow[] = [
    { k: "Type", v: c.type, tone: "type" },
    { k: "Null", v: c.nullable ? "nullable" : "NOT NULL", tone: "plain" },
    { k: "Default", v: c.def ?? "—", tone: "num" },
  ];
  if (c.pk) rows.push({ k: "Key", v: "primary key", tone: "num" });
  if (fk) rows.push({ k: "FK", v: "→ " + ref, tone: "type" });
  return item({
    label,
    apply: label === c.name ? colSql(cat, c.name) : label.slice(0, label.lastIndexOf(".") + 1) + colSql(cat, c.name),
    type: "property",
    detail: o.details ? shortType(cat.driver, c.type) + (c.nullable ? " · null" : "") : "",
    extra: o.details && fk ? "  → " + ref : "",
    badge: o.details ? (c.pk ? "PK" : fk ? "FK" : "") : "",
    section,
    note,
    rank,
    info: { title: `${t.name}.${c.name}`, rows, comment: "", commentOf: { schema: t.schema, table: t.name, column: c.name } },
  });
}

function tableInfo(cat: Catalog, t: CatTable, other: boolean): InfoModel {
  const rows: InfoRow[] = [];
  const r = rowsText(cat, t);
  if (r) rows.push({ k: "Rows", v: r + " (estimate)", tone: "num" });
  if (other) rows.push({ k: "Schema", v: t.schema + (cat.driver === "postgres" ? " (not on search_path)" : ""), tone: "plain" });
  rows.push({ k: "Columns", v: String(t.cols.length), tone: "plain" });
  return { title: `${t.schema}.${t.name}`, rows, comment: t.comment ?? "", commentOf: null };
}

/** Section of tables outside the default schema. */
const otherSection = (d: Driver): string => (d === "postgres" ? "Not on the search_path" : d === "mysql" ? "Other databases" : "Other schemas");

function tableItems(cat: Catalog, sc: Scope): CompItem[] {
  const out: CompItem[] = [];
  for (let s: Scope | null = sc; s; s = s.parent) {
    for (const c of s.ctes) out.push(item({ label: c.name.value, apply: quoteIfNeeded(cat.driver, c.name.value), type: "class", detail: "CTE", section: "Common table expressions", rank: 0 }));
  }
  for (const t of cat.tables) {
    const sql = tableSql(cat, t);
    const other = sql.includes(".");
    const r = rowsText(cat, t);
    out.push(
      item({
        label: other ? `${t.schema}.${t.name}` : t.name,
        apply: sql,
        type: "class",
        detail: kindText(t.kind) + (r ? ` · ${r} rows` : ""),
        section: other ? otherSection(cat.driver) : "Tables",
        note: other ? "inserted with schema" : "",
        rank: other ? 2 : 1,
        info: tableInfo(cat, t, other),
      }),
    );
  }
  for (const s of cat.schemas) {
    if (cat.schemas.length < 2) break;
    const n = cat.tables.filter((t) => t.schema === s).length;
    out.push(item({ label: s, apply: quoteIfNeeded(cat.driver, s) + ".", type: "namespace", detail: `schema · ${n} tables`, section: "Schemas", rank: 3, reopen: true }));
  }
  return out;
}

/** Every alias / unaliased table name of the statement (taken for new aliases). */
function takenNames(p: Parsed): string[] {
  const out: string[] = [];
  for (const s of p.scopes) for (const r of s.tables) out.push(((r.alias ?? r.parts[r.parts.length - 1])?.value ?? "").toLowerCase());
  return out;
}

function joinItems(cat: Catalog, p: Parsed, sc: Scope, o: InsightOpts, joinKw: string): CompItem[] {
  const inFrom: { table: CatTable; ref: TableRef }[] = [];
  for (const r of sc.tables) {
    const s = sourceOf(cat, sc, r);
    if (s.kind === "table") inFrom.push({ table: s.table, ref: r });
  }
  const taken = takenNames(p);
  const fromTables = inFrom.map((x) => x.table);
  const rel: CompItem[] = [];
  const relTables = new Set<CatTable>();
  const seen = new Set<string>();
  if (o.fkJoins) {
    for (const { table, ref } of [...inFrom].reverse()) {
      const ta = refText(p, ref);
      for (const [fk, dir] of [...table.out.map((f) => [f, "out"] as const), ...table.in.map((f) => [f, "in"] as const)]) {
        const other = dir === "out" ? fk.to : fk.from;
        if (fromTables.includes(other)) continue;
        const alias = aliasFor(other.name, taken, o.alias);
        const name = tableSql(cat, other);
        const oref = alias || quoteIfNeeded(cat.driver, other.name);
        const pairs = fk.cols.map((c, i) => (dir === "out" ? `${oref}.${colSql(cat, fk.refCols[i])} = ${ta}.${colSql(cat, c)}` : `${oref}.${colSql(cat, c)} = ${ta}.${colSql(cat, fk.refCols[i])}`));
        const on = pairs.join(" AND ");
        const key = name + "|" + on;
        if (seen.has(key)) continue;
        seen.add(key);
        relTables.add(other);
        const head = name + (alias ? " " + alias : "") + " ON ";
        const card = dir === "out" ? `many ${table.name} → ${fk.nullable ? "zero or one" : "one"} ${other.name}` : `one ${table.name} → ${fk.unique ? "at most one" : "many"} ${other.name}`;
        const r = rowsText(cat, other);
        const rows: InfoRow[] = [
          { k: "Key", v: `${fk.from.name}.${fk.cols.join(", ")} → ${fk.to.name}.${fk.refCols.join(", ")}`, tone: "type" },
          { k: "Joins", v: card, tone: "plain" },
        ];
        if (r) rows.push({ k: "Rows", v: r + " (estimate)", tone: "num" });
        rel.push(
          item({
            label: name,
            apply: head + on,
            type: "class",
            detail: r ? r + " rows" : "",
            extra: (alias ? " " + alias : "") + " ON " + on,
            section: "Related by foreign key",
            note: "with ON",
            rank: 0,
            boost: 50 - rel.length,
            onAt: head.length,
            info: { title: fk.name, rows, comment: `Inserts: ${joinKw} ${head}${on}`, commentOf: null },
          }),
        );
      }
    }
  }
  const names = fromTables.map((t) => t.name);
  const others = cat.tables
    .filter((t) => !fromTables.includes(t) && !relTables.has(t))
    .map((t) => ({ t, k: (t.schema === cat.defaultSchema ? "0" : "1") + t.schema + "\u0000" + t.name }))
    .sort((a, b) => (a.k < b.k ? -1 : 1))
    .map((x) => x.t)
    .map((t) => {
      const alias = aliasFor(t.name, taken, o.alias);
      const name = tableSql(cat, t);
      const head = name + (alias ? " " + alias : "") + " ON ";
      const r = rowsText(cat, t);
      const rows: InfoRow[] = [{ k: "Key", v: names.length ? `no foreign key to ${names.join(" or ")}` : "no table in FROM yet", tone: "dim" }];
      if (r) rows.push({ k: "Rows", v: r + " (estimate)", tone: "num" });
      return item({
        label: name,
        apply: head,
        type: "class",
        detail: r ? r + " rows" : "",
        extra: alias ? " " + alias : "",
        section: "Other tables",
        note: "by name",
        rank: 1,
        info: { title: name, rows, comment: `Inserts ${name}${alias ? " " + alias : ""} ON and leaves the condition to you; column completion then suggests matching names.`, commentOf: null },
      });
    });
  return [...rel, ...others];
}

function sourceColumnItems(cat: Catalog, s: Source, o: InsightOpts, prefix: string, section: string, note: string, rank: number): CompItem[] {
  if (s.kind === "table") return s.table.cols.map((c) => columnItem(cat, s.table, c, o, prefix + c.name, section, note, rank));
  return (colsOf(s) ?? []).map((c) => item({ label: prefix + c, apply: prefix + quoteIfNeeded(cat.driver, c), type: "property", section, note, rank }));
}

function sourceName(s: Source): string {
  return s.kind === "table" ? s.table.name : s.kind === "cte" ? s.cte.name.value : "subquery";
}

function columnItems(cat: Catalog, p: Parsed, sc: Scope, o: InsightOpts): CompItem[] {
  const srcs = sc.tables.map((r) => ({ r, s: sourceOf(cat, sc, r), q: refText(p, r) })).filter((x) => colsOf(x.s));
  if (!srcs.length) return [];
  const count = new Map<string, number>();
  for (const x of srcs) for (const c of colsOf(x.s) as string[]) count.set(c.toLowerCase(), (count.get(c.toLowerCase()) ?? 0) + 1);
  const out: CompItem[] = [];
  const note = srcs.map((x) => (x.r.alias ? `${x.q} = ${sourceName(x.s)}` : x.q)).join(", ");
  const emitted = new Set<string>();
  for (const x of srcs) {
    const plain = sourceColumnItems(cat, x.s, o, "", "Columns", note, 1);
    const qual = o.qualify ? sourceColumnItems(cat, x.s, o, x.q + ".", "", "", 0) : [];
    plain.forEach((ci, i) => {
      const n = count.get(ci.label.toLowerCase()) as number;
      if (n < 2) out.push(ci);
      else if (o.qualify) out.push({ ...qual[i], section: `In ${n} joined tables — qualified` });
      else if (!emitted.has(ci.label.toLowerCase())) {
        emitted.add(ci.label.toLowerCase());
        out.push({ ...ci, section: "Ambiguous (qualifying is off)", note: "", rank: 0 });
      }
    });
  }
  for (const x of srcs) out.push(item({ label: x.q, apply: x.q, type: "variable", detail: x.r.alias ? "alias of " + sourceName(x.s) : sourceName(x.s), section: "Tables in this statement", rank: 4 }));
  return out;
}

function memberItems(cat: Catalog, p: Parsed, sc: Scope, q: NamePart[], o: InsightOpts): CompItem[] | null {
  const fake: ColRef = { parts: [...q, { value: "", quoted: false, from: 0, to: 0 }], star: false, from: 0, to: 0, clause: "select", setTarget: false };
  const hit = qualifierSource(cat, sc, fake);
  if (hit && colsOf(hit.source)) {
    const cols = colsOf(hit.source) as string[];
    const name = sourceName(hit.source);
    const head = hit.ref?.alias ? `${refText(p, hit.ref)} = ${name}` : name;
    return sourceColumnItems(cat, hit.source, o, "", `${head} · ${cols.length} columns`, "", 0);
  }
  const cte = q.length === 1 ? findCte(sc, q[0]) : null;
  if (cte) return sourceColumnItems(cat, { kind: "cte", cte, cols: cteCols(cte) }, o, "", cte.name.value, "", 0);
  if (q.length === 1) {
    const schema = cat.schemas.find((s) => eq(cat.driver, q[0], s));
    if (schema !== undefined) {
      return cat.tables
        .filter((t) => t.schema === schema)
        .map((t) => item({ label: t.name, apply: quoteIfNeeded(cat.driver, t.name), type: "class", detail: kindText(t.kind) + (rowsText(cat, t) ? ` · ${rowsText(cat, t)} rows` : ""), section: schema, rank: 0, info: tableInfo(cat, t, false) }));
    }
  }
  return null;
}

/** Completions at statement offset `pos` (null = nothing schema-aware here; keywords stay the language's). */
export function completeAt(cat: Catalog, p: Parsed, pos: number, o: InsightOpts): Completions | null {
  const cx = cursorContext(p, pos);
  const sc = cx.scope;
  let items: CompItem[] | null = null;
  if (cx.kind === "join") items = joinItems(cat, p, sc, o, cx.joinKw);
  else if (cx.kind === "table") items = tableItems(cat, sc);
  else if (cx.kind === "member") items = memberItems(cat, p, sc, cx.qualifier, o);
  else if (cx.kind === "column") items = columnItems(cat, p, sc, o);
  else if (cx.kind === "insertCols" && sc.target) {
    const s = sourceOf(cat, sc, sc.target);
    items = sourceColumnItems(cat, s, o, "", sourceName(s), "", 0);
  }
  if (!items || !items.length) return null;
  return { from: cx.from, items, foot: cx.kind === "join" ? "join" : "list" };
}

// ------------------------------------------------------------------ inspections

/** Names and notes shown in Settings › Code insight, the problem card and the problems list (board AB). */
export const INSPECTION_NAMES: Record<InspectionId, string> = {
  unknown: "Unknown table or column",
  ambiguous: "Ambiguous column",
  nowhere: "UPDATE / DELETE without WHERE",
  star: "SELECT * on a large table",
  nulleq: "Comparison with NULL",
  groupby: "Column missing from GROUP BY",
  unused: "Unused alias",
};
export const INSPECTION_NOTES: Record<InspectionId, string> = {
  unknown: "with “did you mean”",
  ambiguous: "",
  nowhere: "run still asks first",
  star: "uses row estimates",
  nulleq: "= NULL, <> NULL",
  groupby: "engine rules; off for SQLite",
  unused: "shown faded",
};

export interface Edit {
  from: number;
  to: number;
  insert: string;
}

export interface Fix {
  label: string;
  edits: Edit[];
  /** Refresh the data source's schema instead of editing. */
  refresh: boolean;
}

export interface Problem {
  id: InspectionId;
  from: number;
  to: number;
  message: string;
  more: string;
  fixes: Fix[];
}

export interface InspectOpts {
  enabled: Record<InspectionId, boolean>;
  /** SELECT * is flagged from this many estimated rows. */
  starRows: number;
  /** Database shown in "Refresh schema of …". */
  dbLabel: string;
  /** "2 min ago" — when the schema was loaded. */
  schemaAge: string;
  now: number;
}

const ENGINE: Record<Driver, string> = { postgres: "PostgreSQL", mysql: "MySQL", mssql: "SQL Server", sqlite: "SQLite", redis: "Redis", kafka: "Kafka" };
const ESTIMATE_FROM: Record<Driver, string> = { postgres: "pg_class.reltuples", mysql: "information_schema.TABLES", mssql: "sys.partitions", sqlite: "sqlite_stat1", redis: "", kafka: "" };
/** Names the server resolves outside the introspected schemas (system catalogs, temp tables). */
const SYSTEM_NAME: Record<Driver, RegExp> = { postgres: /^pg_/i, mysql: /^dual$/i, mssql: /^(?:sys|#)/i, sqlite: /^sqlite_/i, redis: /^/, kafka: /^/ };

const fix = (label: string, edits: Edit[]): Fix => ({ label, edits, refresh: false });

/** Problems of one statement (offsets relative to it). `cat` null = schema not loaded (schema checks are skipped). */
export function inspect(cat: Catalog | null, p: Parsed, o: InspectOpts): Problem[] {
  const out: Problem[] = [];
  const known = !!cat && cat.tables.length > 0;
  const refresh: Fix = { label: `Refresh schema of ${o.dbLabel}`, edits: [], refresh: true };
  const checked = o.schemaAge ? ` Checked against the schema loaded ${o.schemaAge}.` : "";
  const d = p.driver;
  for (const sc of p.scopes) {
    // ---- unknown tables
    if (o.enabled.unknown && known) {
      for (const r of sc.tables) {
        if (r.kind !== "table" || (r.parts.length === 1 && findCte(sc, r.parts[0])) || SYSTEM_NAME[d].test(r.parts[0].value)) continue;
        if (resolveTable(cat as Catalog, r.parts) !== null) continue;
        const a = r.parts[0].from;
        const b = r.parts[r.parts.length - 1].to;
        const name = r.parts[r.parts.length - 1].value;
        const schema = r.parts.length === 2 ? r.parts[0].value.toLowerCase() : null;
        const among = (cat as Catalog).tables.filter((t) => schema === null || t.schema.toLowerCase() === schema);
        const best = closest(name, among, (t) => t.name);
        out.push({
          id: "unknown",
          from: a,
          to: b,
          message: `Unknown table “${p.text.slice(a, b)}”`,
          more: (best ? `Did you mean ${best.name} (${best.schema})? ` : "") + "A table created a moment ago shows up after Refresh schema.",
          fixes: best ? [fix(`Change to ${best.name}`, [{ from: a, to: b, insert: schema === null ? tableSql(cat as Catalog, best) : p.text.slice(r.parts[0].from, r.parts[0].to) + "." + quoteIfNeeded(d, best.name) }]), refresh] : [refresh],
        });
      }
    }
    for (const c of sc.cols) {
      // ---- unknown columns (qualified references)
      if (o.enabled.unknown && c.parts.length >= 2 && !c.star) {
        const hit = qualifierSource(cat, sc, c);
        const col = c.parts[c.parts.length - 1];
        if (hit && colsOf(hit.source) && !hasCol(cat, hit.source, col)) {
          const s = hit.source;
          const best = s.kind === "table" ? closest(col.value, s.table.cols, (x) => x.name) : null;
          const fixes: Fix[] = [];
          if (best) fixes.push(fix(`Change to ${p.text.slice(c.from, col.from)}${best.name}`, [{ from: col.from, to: col.to, insert: colSql(cat as Catalog, best.name) }]));
          if (s.kind === "table") fixes.push(refresh);
          out.push({
            id: "unknown",
            from: c.from,
            to: c.to,
            message: `Unknown column “${col.value}” in ${sourceName(s)}`,
            more: ((best ? `Did you mean ${best.name} (${shortType(d, best.type)})?` : `${sourceName(s)} has no such column.`) + (s.kind === "table" ? checked : "")).trim(),
            fixes,
          });
        }
      }
      // ---- ambiguous columns
      if (o.enabled.ambiguous && c.parts.length === 1 && !c.setTarget && c.clause !== "returning" && !sc.tables.some((r) => r.natural || r.using.some((u) => sameName({ value: u, quoted: false, from: 0, to: 0 }, c.parts[0])))) {
        if (c.clause === "order" && sc.items.some((it) => (it.alias && sameName(it.alias, c.parts[0])) || (it.ref && sameName(it.ref.parts[it.ref.parts.length - 1], c.parts[0])))) continue;
        const hits = sc.tables.map((r) => ({ r, s: sourceOf(cat, sc, r) })).filter((x) => colsOf(x.s) && hasCol(cat, x.s, c.parts[0]));
        if (hits.length >= 2) {
          const typeOf = (x: (typeof hits)[number]): string => (x.s.kind === "table" ? ` (${x.s.table.cols.find((k) => eq(d, c.parts[0], k.name))?.type})` : "");
          const list = hits.map((x) => `${sourceName(x.s)}.${c.parts[0].value}${typeOf(x)}`);
          out.push({
            id: "ambiguous",
            from: c.from,
            to: c.to,
            message: `Column reference “${c.parts[0].value}” is ambiguous`,
            more: `${hits.length === 2 ? "Both " : ""}${list.slice(0, -1).join(", ")} and ${list[list.length - 1]} match.`,
            fixes: hits.map((x) => fix(`Qualify as ${refText(p, x.r)}.${c.parts[0].value} — ${sourceName(x.s)}`, [{ from: c.from, to: c.from, insert: refText(p, x.r) + "." }])),
          });
        }
      }
    }
    // ---- UPDATE / DELETE without WHERE
    if (o.enabled.nowhere && (sc.kind === "update" || sc.kind === "delete") && !sc.hasWhere && sc.target) {
      const kw = p.toks.find((t) => t.from >= sc.from) as Parsed["toks"][number];
      const src = sourceOf(cat, sc, sc.target);
      const t = src.kind === "table" ? src.table : null;
      const rows = t && cat ? rowsText(cat, t) : "";
      const name = t ? t.name : refText(p, sc.target);
      const fixes: Fix[] = [];
      if (t && t.pk.length) {
        const cond = t.pk.map((k) => `${colSql(cat as Catalog, k)} = :${k.toLowerCase().replace(/[^a-z0-9_]/g, "_")}`).join(" AND ");
        const atEnd = sc.whereAt >= p.text.length || /\s/.test(p.text[sc.whereAt]) || p.text[sc.whereAt] === ";";
        fixes.push(fix(`Add WHERE ${cond}`, [{ from: sc.whereAt, to: sc.whereAt, insert: atEnd ? ` WHERE ${cond}` : `WHERE ${cond} ` }]));
      }
      out.push({
        id: "nowhere",
        from: kw.from,
        to: kw.to,
        message: sc.kind === "update" ? "UPDATE without WHERE changes every row" : "DELETE without WHERE deletes every row",
        more: (rows ? `${name} has ${rows} rows. ` : "") + "Running it still asks first: Confirm risky statements, and always on production.",
        fixes,
      });
    }
    // ---- column missing from GROUP BY
    if (o.enabled.groupby && sc.group && sc.kind === "select" && d !== "sqlite") groupBy(cat, p, sc, out);
    // ---- unused alias
    if (o.enabled.unused) {
      for (const r of sc.tables) {
        if (r.kind !== "table" || !r.alias || usesOf(p, sc, r.alias) > 0) continue;
        const a = r.alias;
        out.push({ id: "unused", from: a.from, to: a.to, message: `Alias ${a.value} is never used`, more: `Nothing in the statement refers to ${a.value}.`, fixes: [fix(`Remove alias ${a.value}`, [{ from: r.aliasCut, to: a.to, insert: "" }])] });
      }
    }
  }
  // ---- comparison with NULL (one pass over the tokens, each in its innermost scope)
  if (o.enabled.nulleq) {
    for (let k = 0; k < p.toks.length; k++) {
      const op = p.toks[k];
      if (op.k !== "op" || !["=", "<>", "!="].includes(op.text)) continue;
      const sc = scopeAt(p, op.from);
      const cl = clauseAt(sc, op.from);
      if (cl === "other" || cl === "set" || cl === "values" || (cl === "select" && d === "mssql")) continue;
      const before = p.toks[k - 1];
      const after = p.toks[k + 1];
      const not = op.text === "=" ? "" : "NOT ";
      if (after?.up === "NULL") {
        const left = sc.cols.find((x) => x.to === before?.to);
        const label = left ? `${p.text.slice(left.from, left.to)} IS ${not}NULL` : `IS ${not}NULL`;
        out.push({ id: "nulleq", from: left ? left.from : op.from, to: after.to, message: "Comparison with NULL is never true", more: `${op.text} NULL yields NULL, so this filter drops every row.`, fixes: [fix(`Replace with ${label}`, [{ from: op.from, to: after.to, insert: `IS ${not}NULL` }])] });
      } else if (before?.up === "NULL") {
        const right = sc.cols.find((x) => x.from === after?.from);
        out.push({
          id: "nulleq",
          from: before.from,
          to: right ? right.to : op.to,
          message: "Comparison with NULL is never true",
          more: `NULL ${op.text} yields NULL, so this filter drops every row.`,
          fixes: right ? [fix(`Replace with ${p.text.slice(right.from, right.to)} IS ${not}NULL`, [{ from: before.from, to: right.to, insert: `${p.text.slice(right.from, right.to)} IS ${not}NULL` }])] : [],
        });
      }
    }
  }
  // ---- SELECT * on a large table
  const root = p.root;
  if (o.enabled.star && known && root.kind === "select" && !root.hasSetOps && !root.hasLimit && !root.hasWhere && !root.group) {
    const star = root.items.find((it) => it.star);
    let big: { t: CatTable; rows: number } | null = null;
    for (const r of root.tables) {
      const s = sourceOf(cat, root, r);
      const rows = s.kind === "table" ? statOf(cat as Catalog, s.table)?.rows : null;
      if (s.kind === "table" && typeof rows === "number" && rows >= o.starRows && (!big || rows > big.rows)) big = { t: s.table, rows };
    }
    if (star && big) {
      const c = cat as Catalog;
      const st = statOf(c, big.t);
      const when = ago(analyzedAt(st), o.now);
      const fixes: Fix[] = [];
      const limited = addLimit(d, p.text, 500);
      if (limited !== null) fixes.push(fix(d === "mssql" ? "Add TOP (500)" : "Add LIMIT 500", [{ from: 0, to: p.text.length, insert: limited }]));
      const expanded = expandStar(c, p, root, star);
      if (expanded) fixes.push(fix(`Expand * into its ${expanded.n} columns`, [{ from: star.from, to: star.to, insert: expanded.text }]));
      const starTok = p.toks.find((t) => t.text === "*" && t.from >= star.from) as Parsed["toks"][number];
      out.push({
        id: "star",
        from: starTok.from,
        to: starTok.to,
        message: `SELECT * on ${big.t.name} (${rowsText(c, big.t)} rows) without ${d === "mssql" ? "TOP" : "LIMIT"}`,
        more: `Row estimate from the catalog (${ESTIMATE_FROM[d]}${when ? ", analyzed " + when : ""}). Tables under the threshold are never flagged.`,
        fixes,
      });
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

/** References to an alias anywhere in the scope (subqueries included), and UPDATE / DELETE targets naming it. */
function usesOf(p: Parsed, sc: Scope, alias: NamePart): number {
  let n = sc.targetNames.filter((x) => sameName(x, alias)).length;
  for (const s of p.scopes) {
    if (s.from < sc.from || s.to > sc.to) continue;
    for (const c of s.cols) if (sameName(c.parts[0], alias)) n++;
  }
  return n;
}

/** `*` / `x.*` → the column list, when every table it covers is a catalog table. */
function expandStar(cat: Catalog, p: Parsed, sc: Scope, star: Scope["items"][number]): { text: string; n: number } | null {
  const qual = p.text.slice(star.from, star.to) !== "*";
  const refs = qual ? sc.tables.filter((r) => p.text.slice(star.from, star.to).startsWith(refText(p, r) + ".")) : sc.tables;
  const names: string[] = [];
  for (const r of refs) {
    const s = sourceOf(cat, sc, r);
    if (s.kind !== "table") return null;
    for (const c of s.table.cols) names.push((qual || refs.length > 1 ? refText(p, r) + "." : "") + colSql(cat, c.name));
  }
  return names.length ? { text: names.join(", "), n: names.length } : null;
}

/** Resolution key of a column reference in a scope ("<ref index>:<column>"), null = can't tell. */
function colKey(cat: Catalog | null, p: Parsed, sc: Scope, c: ColRef): string | null {
  const col = c.parts[c.parts.length - 1];
  if (c.parts.length === 2) {
    const hit = findRef(sc, c.parts[0]);
    return hit && hit.scope === sc ? `${sc.tables.indexOf(hit.ref)}:${col.value.toLowerCase()}` : null;
  }
  if (c.parts.length > 2) return null;
  const hits = sc.tables.filter((r) => {
    const s = sourceOf(cat, sc, r);
    return colsOf(s) && hasCol(cat, s, col);
  });
  return hits.length === 1 ? `${sc.tables.indexOf(hits[0])}:${col.value.toLowerCase()}` : null;
}

function groupBy(cat: Catalog | null, p: Parsed, sc: Scope, out: Problem[]): void {
  const group = sc.group as NonNullable<Scope["group"]>;
  const gcols = sc.cols.filter((c) => c.clause === "group");
  const gkeys = gcols.map((c) => colKey(cat, p, sc, c));
  if (gkeys.some((k) => k === null)) return;
  const norms = new Set(group.map((g) => g.norm));
  sc.items.forEach((it, idx) => {
    if (!it.ref || group.some((g) => g.ordinal === idx + 1)) return;
    const expr = p.text.slice(it.from, it.exprTo);
    if (norms.has(normRange(p, it.from, it.exprTo)) || (it.alias && norms.has(normRange(p, it.alias.from, it.alias.to)))) return;
    const key = colKey(cat, p, sc, it.ref);
    if (key === null || gkeys.includes(key)) return;
    const r = sc.tables[Number(key.slice(0, key.indexOf(":")))];
    const s = sourceOf(cat, sc, r);
    const t = s.kind === "table" ? s.table : null;
    // PostgreSQL / MySQL: grouping by a table's primary key covers its other columns
    const pkCovered = (tb: CatTable): boolean => tb.pk.length > 0 && tb.pk.every((k) => gkeys.includes(`${sc.tables.indexOf(r)}:${k.toLowerCase()}`));
    const fd = p.driver === "postgres" || p.driver === "mysql";
    if (t && fd && pkCovered(t)) return;
    const q = refText(p, r);
    const col = it.ref.parts[it.ref.parts.length - 1];
    const rule = p.driver === "mysql" ? "MySQL rejects it with ONLY_FULL_GROUP_BY (the default)." : `${ENGINE[p.driver]} would reject it.`;
    const hint = t && fd && t.pk.length ? ` Columns of a grouped primary key are fine, so GROUP BY ${t.pk.map((k) => `${q}.${colSql(cat as Catalog, k)}`).join(", ")} would also allow it.` : "";
    const fixes: Fix[] = [];
    if (sc.groupEnd >= 0) fixes.push(fix(`Add ${expr} to GROUP BY`, [{ from: sc.groupEnd, to: sc.groupEnd, insert: `, ${expr}` }]));
    fixes.push(fix(`Wrap in max(${expr})`, [{ from: it.from, to: it.exprTo, insert: `max(${expr})` + (it.alias ? "" : ` AS ${p.text.slice(col.from, col.to)}`) }]));
    out.push({ id: "groupby", from: it.from, to: it.exprTo, message: `${expr} must appear in GROUP BY or be used in an aggregate`, more: rule + hint, fixes });
  });
}

// ------------------------------------------------------------------ symbols (hover, go to declaration, rename)

export type Sym =
  | { kind: "table"; from: number; to: number; table: CatTable }
  | { kind: "column"; from: number; to: number; table: CatTable; column: CatColumn; via: string }
  | { kind: "alias"; from: number; to: number; ref: TableRef; scope: Scope; table: CatTable | null; uses: number; defAt: number }
  | { kind: "cte"; from: number; to: number; cte: Cte };

const inside = (pos: number, x: { from: number; to: number }): boolean => pos >= x.from && pos <= x.to;

function aliasSym(cat: Catalog | null, p: Parsed, sc: Scope, r: TableRef, from: number, to: number): Sym {
  const s = sourceOf(cat, sc, r);
  return { kind: "alias", from, to, ref: r, scope: sc, table: s.kind === "table" ? s.table : null, uses: usesOf(p, sc, r.alias as NamePart), defAt: (r.alias as NamePart).from };
}

/** The table / column / alias / CTE at statement offset `pos` (null = nothing known there). */
export function symbolAt(cat: Catalog | null, p: Parsed, pos: number): Sym | null {
  const sc = scopeAt(p, pos);
  for (const r of sc.tables) {
    if (r.alias && inside(pos, r.alias)) return aliasSym(cat, p, sc, r, r.alias.from, r.alias.to);
    if (r.kind === "table" && r.parts.length && inside(pos, { from: r.parts[0].from, to: r.parts[r.parts.length - 1].to })) {
      const s = sourceOf(cat, sc, r);
      const span = { from: r.parts[0].from, to: r.parts[r.parts.length - 1].to };
      if (s.kind === "table") return { kind: "table", ...span, table: s.table };
      if (s.kind === "cte") return { kind: "cte", ...span, cte: s.cte };
      return null;
    }
  }
  for (const c of sc.ctes) if (inside(pos, c.name)) return { kind: "cte", from: c.name.from, to: c.name.to, cte: c };
  const c = sc.cols.find((x) => inside(pos, x));
  if (!c || c.star) return null;
  const col = c.parts[c.parts.length - 1];
  if (c.parts.length >= 2 && pos <= c.parts[0].to) {
    const hit = findRef(sc, c.parts[0]);
    if (!hit) return null;
    if (hit.ref.alias) return aliasSym(cat, p, hit.scope, hit.ref, c.parts[0].from, c.parts[0].to);
    const s = sourceOf(cat, hit.scope, hit.ref);
    return s.kind === "table" ? { kind: "table", from: c.parts[0].from, to: c.parts[0].to, table: s.table } : null;
  }
  let src: { source: Source; ref: TableRef | null } | null = null;
  if (c.parts.length >= 2) src = qualifierSource(cat, sc, c);
  else {
    const hits = sc.tables.map((r) => ({ source: sourceOf(cat, sc, r), ref: r })).filter((x) => x.source.kind === "table" && hasCol(cat, x.source, col));
    src = hits.length === 1 ? hits[0] : null;
  }
  if (!src || src.source.kind !== "table") return null;
  const table = src.source.table;
  const column = table.cols.find((x) => eq(p.driver, col, x.name)) as CatColumn | undefined;
  if (!column) return null;
  return { kind: "column", from: col.from, to: col.to, table, column, via: src.ref ? refText(p, src.ref) : table.name };
}

/** Edits renaming an alias (its definition and every `alias.` qualifier / target in the scope); null = invalid name. */
export function renameAlias(p: Parsed, sc: Scope, r: TableRef, name: string): Edit[] | null {
  const alias = r.alias;
  if (!alias || !/^[A-Za-z_][A-Za-z0-9_$]*$/.test(name) || ALIAS_STOP.has(name.toLowerCase())) return null;
  const clash = p.scopes.some((s) => s.tables.some((x) => x !== r && x.alias && x.alias.value.toLowerCase() === name.toLowerCase()));
  if (clash) return null;
  const q = quoteIfNeeded(p.driver, name);
  const edits: Edit[] = [{ from: alias.from, to: alias.to, insert: q }];
  for (const t of sc.targetNames) if (sameName(t, alias)) edits.push({ from: t.from, to: t.to, insert: q });
  for (const s of p.scopes) {
    if (s.from < sc.from || s.to > sc.to) continue;
    for (const c of s.cols) if (c.parts.length >= 2 && sameName(c.parts[0], alias)) edits.push({ from: c.parts[0].from, to: c.parts[0].to, insert: q });
  }
  return edits.sort((a, b) => a.from - b.from);
}

// ------------------------------------------------------------------ hover cards

export interface Card {
  icon: string;
  tone: "table" | "fk" | "pk" | "col" | "alias";
  title: string;
  kind: string;
  comment: string;
  rows: InfoRow[];
}

/** Hover card of a table (`where`: "Payment Production › payments"). */
export function tableCard(cat: Catalog, t: CatTable, where: string, now: number): Card {
  const st = statOf(cat, t);
  const rows: InfoRow[] = [];
  const r = rowsText(cat, t);
  if (r) {
    const when = ago(analyzedAt(st), now);
    rows.push({ k: "Rows", v: `${r} — estimate${when ? ", analyzed " + when : ""}`, tone: "num" });
  }
  const size = humanSize(st?.totalBytes);
  if (size) rows.push({ k: "Size", v: `${size} with indexes`, tone: "plain" });
  if (t.pk.length) rows.push({ k: "Primary key", v: t.pk.join(", "), tone: "plain" });
  if (t.out.length) rows.push({ k: "Foreign keys", v: t.out.map((f) => `${f.cols.join(", ")} → ${f.to.name}.${f.refCols.join(", ")}`).join("; "), tone: "type" });
  if (t.in.length) rows.push({ k: "Referenced by", v: t.in.map((f) => `${f.from.name}.${f.cols.join(", ")}`).join("; "), tone: "type" });
  if (t.indexes.length) rows.push({ k: "Indexes", v: t.indexes.map((i) => i.name).join(", "), tone: "dim" });
  return { icon: "▦", tone: "table", title: `${t.schema}.${t.name}`, kind: `${kindText(t.kind)}${where ? " · " + where : ""}`, comment: t.comment ?? "", rows };
}

/** Hover card of a column (`via`: the alias or table name it was reached through). */
export function columnCard(t: CatTable, c: CatColumn, via: string): Card {
  const rows: InfoRow[] = [
    { k: "Type", v: c.type, tone: "type" },
    { k: "Nullable", v: c.nullable ? "nullable" : "NOT NULL", tone: "plain" },
    { k: "Default", v: c.def ?? "—", tone: c.def ? "num" : "dim" },
  ];
  if (c.pk) rows.push({ k: "Primary key", v: t.pk.length > 1 ? `part of (${t.pk.join(", ")})` : "yes", tone: "num" });
  if (c.fk) rows.push({ k: "Foreign key", v: `→ ${c.fk.to.name}.${c.fk.refCols[c.fk.cols.indexOf(c.name)]}  (${c.fk.name})`, tone: "type" });
  const ix = t.indexes.filter((i) => i.columns[0] === c.name);
  if (ix.length) rows.push({ k: "Indexed by", v: ix.map((i) => `${i.name} (${i.columns.join(", ")})`).join(", "), tone: "dim" });
  const alias = via !== t.name ? `${via} = ` : "";
  return { icon: c.pk ? "PK" : c.fk ? "FK" : "·", tone: c.pk ? "pk" : c.fk ? "fk" : "col", title: `${t.name}.${c.name}`, kind: `column · ${alias}${t.schema}.${t.name}`, comment: "", rows };
}

/** Hover card of an alias (`line`: 1-based line of its definition in the console). */
export function aliasCard(cat: Catalog | null, s: Extract<Sym, { kind: "alias" }>, line: number): Card {
  const a = (s.ref.alias as NamePart).value;
  const target = s.table ? `${s.table.schema}.${s.table.name}` : s.ref.kind === "table" ? s.ref.parts.map((x) => x.value).join(".") : "a subquery";
  const rows: InfoRow[] = [{ k: "Used", v: `${s.uses} time${s.uses === 1 ? "" : "s"} in this statement`, tone: "plain" }];
  const r = s.table && cat ? rowsText(cat, s.table) : "";
  if (r) rows.push({ k: "Rows", v: `${r} (estimate)`, tone: "num" });
  return { icon: a.slice(0, 2), tone: "alias", title: a, kind: `alias of ${target} · line ${line}`, comment: "", rows };
}
