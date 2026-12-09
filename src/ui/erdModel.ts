// ERD diagram (v0.24, board Z), the pure model: tables / columns from the explorer's introspection plus the
// relations catalog (foreign keys with their rules, indexes) → cards with PK / FK / UQ / IX markers and
// shortened types, relations with cardinality (unique FK → one-to-one, nullable FK → optional) and the
// "is the FK column indexed?" check, the FK graph (neighbours, hop distances, a column's FK path) and which
// tables a diagram shows. Only declared constraints count: nothing is guessed from column names.
// No DOM; node tests: node scripts/test-erd.mjs.
import type { Driver, RelationFk, RelationIndex, SchemaNode } from "../types";

export interface ErdColumn {
  name: string;
  /** The catalog's type. */
  type: string;
  /** Shortened display name (timestamptz, varchar(100), int…). */
  short: string;
  nullable: boolean;
  pk: boolean;
  fk: boolean;
  /** The only column of a unique index / constraint (not the primary key). */
  uq: boolean;
  /** Leads a (non-primary, non single-column unique) index. */
  ix: boolean;
}

export interface ErdTable {
  key: string;
  schema: string;
  name: string;
  cols: ErdColumn[];
  pk: string[];
  comment: string | null;
}

export interface ErdFk {
  /** Unique in the model. */
  id: string;
  name: string;
  /** Referencing (child) table key. */
  from: string;
  /** Referenced (parent) table key. */
  to: string;
  cols: string[];
  refCols: string[];
  onDelete: string;
  onUpdate: string;
  /** Some FK column is nullable: the parent end is optional (zero or one). */
  nullable: boolean;
  /** The FK columns are exactly a unique key of the child: one-to-one. */
  unique: boolean;
  self: boolean;
  /** Index whose leading columns are the FK columns; null = none; undefined = unknown (indexes not read). */
  index: string | null | undefined;
}

export interface ErdModel {
  driver: Driver;
  tables: Map<string, ErdTable>;
  /** Table keys sorted by schema, then name. */
  order: string[];
  fks: ErdFk[];
  schemas: string[];
  /** Index list was read (UQ / IX markers and the index check are meaningful). */
  indexesKnown: boolean;
  /** Foreign keys were read. */
  fksKnown: boolean;
  /** Relations touching a table (both directions, self-references once). */
  byTable: Map<string, ErdFk[]>;
}

const SEP = "\u0000";
export const tableKey = (schema: string, name: string): string => schema + SEP + name;
export const keyParts = (key: string): { schema: string; name: string } => {
  const i = key.indexOf(SEP);
  return { schema: key.slice(0, i), name: key.slice(i + 1) };
};
/** Column path key "table key \u0001 column". */
export const colKey = (table: string, col: string): string => table + "\u0001" + col;

// ------------------------------------------------------------------ types

const PG_NAMES: [RegExp, string][] = [
  [/^character varying\b/, "varchar"],
  [/^character\b/, "char"],
  [/^timestamp(\(\d+\))? with time zone$/, "timestamptz$1"],
  [/^timestamp(\(\d+\))? without time zone$/, "timestamp$1"],
  [/^time(\(\d+\))? with time zone$/, "timetz$1"],
  [/^time(\(\d+\))? without time zone$/, "time$1"],
  [/^double precision\b/, "float8"],
  [/^integer\b/, "int"],
  [/^boolean\b/, "bool"],
  [/^bit varying\b/, "varbit"],
];

/** Shortened display name of a column type (cards are narrow; the tooltip keeps the full one); cut at `max`. */
export function shortType(driver: Driver, type: string, max = 22): string {
  let t = type.trim().replace(/\s+/g, " ");
  if (driver === "postgres") {
    for (const [re, to] of PG_NAMES) {
      if (re.test(t)) {
        t = t.replace(re, to);
        break;
      }
    }
  } else if (driver === "mysql") {
    // display widths of integer types are noise: int(11) → int, keep tinyint(1) (boolean)
    t = t.replace(/^(bigint|int|mediumint|smallint)\(\d+\)/i, "$1");
    t = t.replace(/^(enum|set)\(.*\)$/i, "$1(…)");
  }
  t = t.replace(/ zerofill$/i, "");
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

// ------------------------------------------------------------------ model

interface IxInfo {
  name: string;
  cols: string[];
  unique: boolean;
  primary: boolean;
}

const sameSet = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Builds the model from every base table of the introspected schemas and the relations catalog (null parts =
 * not read). Foreign keys whose ends aren't both known tables are left out.
 */
export function buildModel(driver: Driver, schemas: SchemaNode[], rel: { foreignKeys: RelationFk[] | null; indexes: RelationIndex[] | null }): ErdModel {
  const tables = new Map<string, ErdTable>();
  const ixBy = new Map<string, IxInfo[]>();
  for (const ix of rel.indexes ?? []) {
    const k = tableKey(ix.schema, ix.table);
    const list = ixBy.get(k) ?? [];
    list.push({ name: ix.name, cols: ix.columns, unique: ix.unique, primary: ix.primary });
    ixBy.set(k, list);
  }
  const fkCols = new Map<string, Set<string>>();
  for (const f of rel.foreignKeys ?? []) {
    const k = tableKey(f.schema, f.table);
    const set = fkCols.get(k) ?? new Set<string>();
    f.columns.forEach((c) => set.add(c));
    fkCols.set(k, set);
  }
  const schemaNames: string[] = [];
  for (const s of schemas) {
    let any = false;
    for (const t of s.tables) {
      if (t.kind !== "table") continue;
      any = true;
      const key = tableKey(s.name, t.name);
      const ixs = ixBy.get(key) ?? [];
      const fks = fkCols.get(key);
      const cols = t.columns.map((c): ErdColumn => {
        const pk = t.primaryKey.includes(c.name);
        const uq = !pk && ixs.some((x) => x.unique && !x.primary && x.cols.length === 1 && x.cols[0] === c.name);
        const ix = !pk && !uq && ixs.some((x) => !x.primary && x.cols[0] === c.name);
        return { name: c.name, type: c.dataType, short: shortType(driver, c.dataType), nullable: c.nullable, pk, fk: !!fks?.has(c.name), uq, ix };
      });
      tables.set(key, { key, schema: s.name, name: t.name, cols, pk: t.primaryKey, comment: t.comment ?? null });
    }
    if (any) schemaNames.push(s.name);
  }
  const order = [...tables.keys()].sort((a, b) => {
    const x = tables.get(a)!;
    const y = tables.get(b)!;
    return x.schema === y.schema ? (x.name < y.name ? -1 : x.name > y.name ? 1 : 0) : x.schema < y.schema ? -1 : 1;
  });
  const fks: ErdFk[] = [];
  const seen = new Map<string, number>();
  for (const f of rel.foreignKeys ?? []) {
    const from = tableKey(f.schema, f.table);
    const to = tableKey(f.refSchema, f.refTable);
    const child = tables.get(from);
    const parent = tables.get(to);
    if (!child || !parent) continue;
    // SQLite `REFERENCES parent` without columns: the parent's primary key.
    const refCols = f.refColumns.length === f.columns.length ? f.refColumns : parent.pk.slice(0, f.columns.length);
    const cols = f.columns;
    const nullable = cols.some((c) => child.cols.find((x) => x.name === c)?.nullable ?? false);
    const ixs = ixBy.get(from) ?? [];
    const keys: IxInfo[] = child.pk.length ? [{ name: ixs.find((x) => x.primary)?.name ?? "primary key", cols: child.pk, unique: true, primary: true }, ...ixs.filter((x) => !x.primary)] : ixs;
    const unique = keys.some((x) => x.unique && sameSet(x.cols, cols));
    const cover = keys.find((x) => x.cols.length >= cols.length && sameSet(x.cols.slice(0, cols.length), cols));
    const index = cover ? cover.name : rel.indexes ? null : undefined;
    const base = from + SEP + f.name;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    fks.push({ id: n === 1 ? base : base + SEP + n, name: f.name, from, to, cols, refCols, onDelete: f.onDelete, onUpdate: f.onUpdate, nullable, unique, self: from === to, index });
  }
  const byTable = new Map<string, ErdFk[]>();
  for (const f of fks) {
    for (const k of f.self ? [f.from] : [f.from, f.to]) {
      const list = byTable.get(k) ?? [];
      list.push(f);
      byTable.set(k, list);
    }
  }
  return { driver, tables, order, fks, schemas: schemaNames, indexesKnown: rel.indexes !== null, fksKnown: rel.foreignKeys !== null, byTable };
}

// ------------------------------------------------------------------ graph

/** Tables related to `key` by a foreign key in either direction (itself excluded). */
export function neighbors(m: ErdModel, key: string): string[] {
  const out = new Set<string>();
  for (const f of m.byTable.get(key) ?? []) {
    if (f.from !== key) out.add(f.from);
    if (f.to !== key) out.add(f.to);
  }
  return [...out];
}

/** FK hops from `start` (both directions); unreachable tables are absent. */
export function distances(m: ErdModel, start: string): Map<string, number> {
  const d = new Map<string, number>([[start, 0]]);
  const q = [start];
  for (let i = 0; i < q.length; i++) {
    const x = q[i];
    for (const n of neighbors(m, x)) {
      if (!d.has(n)) {
        d.set(n, d.get(x)! + 1);
        q.push(n);
      }
    }
  }
  return d;
}

/**
 * A column's FK path: up through every key it references (recursively, following the referenced columns) and
 * one level down to the foreign keys that reference it.
 */
export function fkPath(m: ErdModel, table: string, col: string): { edges: Set<string>; cols: Set<string> } {
  const edges = new Set<string>();
  const cols = new Set<string>([colKey(table, col)]);
  const up = (t: string, c: string): void => {
    for (const f of m.fks) {
      if (f.from !== t || !f.cols.includes(c) || edges.has(f.id)) continue;
      edges.add(f.id);
      f.cols.forEach((x) => cols.add(colKey(f.from, x)));
      f.refCols.forEach((x) => {
        cols.add(colKey(f.to, x));
        up(f.to, x);
      });
    }
  };
  up(table, col);
  for (const f of m.fks) {
    if (f.to !== table || !f.refCols.includes(col)) continue;
    edges.add(f.id);
    f.cols.forEach((x) => cols.add(colKey(f.from, x)));
    f.refCols.forEach((x) => cols.add(colKey(f.to, x)));
  }
  return { edges, cols };
}

// ------------------------------------------------------------------ which tables are drawn

/** Levels of "Related" (FK hops from the start table). */
export type Levels = 0 | 1 | 2 | 3 | "all";

export interface VisibleSpec {
  /** Tables the diagram is about (scope: every table, a schema's, or the picked ones). */
  base: string[];
  /** Start-from table: the tables within `levels` hops of it replace `base`. */
  focus: string | null;
  levels: Levels;
  added: ReadonlySet<string>;
  removed: ReadonlySet<string>;
}

/** The tables on the diagram, in model order. */
export function visibleTables(m: ErdModel, v: VisibleSpec): string[] {
  let set: Set<string>;
  if (v.focus && m.tables.has(v.focus)) {
    const d = distances(m, v.focus);
    const max = v.levels === "all" ? Infinity : v.levels;
    set = new Set([...d].filter(([, n]) => n <= max).map(([k]) => k));
  } else set = new Set(v.base.filter((k) => m.tables.has(k)));
  for (const k of v.added) if (m.tables.has(k)) set.add(k);
  for (const k of v.removed) set.delete(k);
  return m.order.filter((k) => set.has(k));
}

/** `keys` plus every table one FK hop away (Show diagram with related). */
export function withRelated(m: ErdModel, keys: string[]): string[] {
  const set = new Set(keys);
  for (const k of keys) for (const n of neighbors(m, k)) set.add(n);
  return m.order.filter((k) => set.has(k));
}

/** Relations between drawn tables. */
export function visibleFks(m: ErdModel, keys: ReadonlySet<string>): ErdFk[] {
  return m.fks.filter((f) => keys.has(f.from) && keys.has(f.to));
}

/** Above this many tables nothing is drawn until a start table is picked (or "draw all"). */
export const PICK_START_OVER = 80;
/** Above this many cards, columns switch to keys only (unless chosen). */
export const KEYS_ONLY_OVER = 40;

/** Start-table suggestions: the most connected tables. */
export function suggestStarts(m: ErdModel, among: string[], n = 4): string[] {
  return [...among].sort((a, b) => (m.byTable.get(b)?.length ?? 0) - (m.byTable.get(a)?.length ?? 0) || (a < b ? -1 : 1)).slice(0, n);
}

// ------------------------------------------------------------------ texts

/** Card title prefix: schema + "." unless it is the default schema (or the only one). */
export function displayName(m: ErdModel, key: string, defaultSchema: string | null): { prefix: string; name: string } {
  const t = m.tables.get(key);
  if (!t) return { prefix: "", name: keyParts(key).name };
  const plain = m.schemas.length <= 1 || t.schema === defaultSchema;
  return { prefix: plain ? "" : t.schema + ".", name: t.name };
}

/** "many refunds → one payments", "one-to-one", "(optional)" for self-references. */
export function cardinalityText(m: ErdModel, f: ErdFk): string {
  const child = m.tables.get(f.from)?.name ?? "";
  const parent = m.tables.get(f.to)?.name ?? "";
  if (f.self) return `${child} row → parent ${child} row (${f.nullable ? "optional" : "required"})`;
  return `${f.unique ? "one" : "many"} ${child} → ${f.nullable ? "zero or one" : "one"} ${parent}`;
}

/** The index line of the relation tooltip: ok (with its name), a warning, or unknown. */
export function indexText(m: ErdModel, f: ErdFk): { ok: boolean | null; text: string } {
  const child = m.tables.get(f.from)?.name ?? "";
  const parent = m.tables.get(f.to)?.name ?? "";
  if (f.index) return { ok: true, text: `✓ ${f.index}` };
  if (f.index === undefined) return { ok: null, text: "unknown — indexes couldn’t be read" };
  return { ok: false, text: `⚠ none on ${child} (${f.cols.join(", ")}) — deleting from ${parent} scans ${child}` };
}

/** Relations without an index on the FK columns (the missing-FK-index hint). */
export function unindexedFks(fks: ErdFk[]): ErdFk[] {
  return fks.filter((f) => f.index === null);
}
