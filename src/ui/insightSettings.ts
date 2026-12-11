// v0.25 (board AB): Settings › Code insight, the pure part — completion switches, alias style, where ⌘-click goes,
// each inspection on / off with its severity, and the "SELECT * on a large table" threshold. The shape is owned by the
// frontend (settings.json `insight`, kept as written by settings.ts so none of this is in the initial bundle; the lazy
// code-insight modules read it through `readInsight`).

export type InspectionId = "unknown" | "ambiguous" | "nowhere" | "star" | "nulleq" | "groupby" | "unused";
export type Severity = "error" | "warn" | "weak";
export type AliasStyle = "init" | "first" | "none";
export type GoTo = "explorer" | "ddl";
export type StarRows = 100_000 | 1_000_000 | 10_000_000;

export const INSPECTIONS: InspectionId[] = ["unknown", "ambiguous", "nowhere", "star", "nulleq", "groupby", "unused"];
export const STAR_ROWS: StarRows[] = [100_000, 1_000_000, 10_000_000];
/** Owner's answer: on production data sources SELECT * is flagged from 100k rows. */
export const PROD_STAR_ROWS = 100_000;

export interface InsightSettings {
  /** Suggest JOINs from foreign keys (related tables first, alias and ON condition). */
  fkJoins: boolean;
  /** Column types, PK / FK markers and nullability in the list; details beside it. */
  details: boolean;
  /** A column found in several joined tables is offered as alias.column. */
  qualify: boolean;
  alias: AliasStyle;
  /** ⌘-click / F12: reveal in the explorer, or open the DDL. */
  goTo: GoTo;
  inspections: Record<InspectionId, { on: boolean; severity: Severity }>;
  starRows: StarRows;
}

const SEVERITY: Record<InspectionId, Severity> = { unknown: "error", ambiguous: "error", nowhere: "warn", star: "weak", nulleq: "warn", groupby: "error", unused: "weak" };

/** The approved defaults (board AB). */
export function defaultInsightSettings(): InsightSettings {
  const inspections = {} as InsightSettings["inspections"];
  for (const id of INSPECTIONS) inspections[id] = { on: true, severity: SEVERITY[id] };
  return { fkJoins: true, details: true, qualify: true, alias: "init", goTo: "explorer", inspections, starRows: 1_000_000 };
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const bool = (v: unknown, d: boolean): boolean => (typeof v === "boolean" ? v : d);
function oneOf<T extends string | number>(v: unknown, allowed: readonly T[], d: T): T {
  return allowed.includes(v as T) ? (v as T) : d;
}

/** Tolerant merge of a stored `insight` object (unknown keys dropped, bad values → defaults). */
export function mergeInsightSettings(raw: unknown): InsightSettings {
  const d = defaultInsightSettings();
  if (!isObj(raw)) return d;
  const ins = isObj(raw.inspections) ? raw.inspections : {};
  for (const id of INSPECTIONS) {
    const x = isObj(ins[id]) ? (ins[id] as Obj) : {};
    d.inspections[id] = { on: bool(x.on, true), severity: oneOf(x.severity, ["error", "warn", "weak"] as Severity[], SEVERITY[id]) };
  }
  return {
    fkJoins: bool(raw.fkJoins, d.fkJoins),
    details: bool(raw.details, d.details),
    qualify: bool(raw.qualify, d.qualify),
    alias: oneOf(raw.alias, ["init", "first", "none"] as AliasStyle[], d.alias),
    goTo: oneOf(raw.goTo, ["explorer", "ddl"] as GoTo[], d.goTo),
    inspections: d.inspections,
    starRows: oneOf(raw.starRows, STAR_ROWS, d.starRows),
  };
}

const memo = new WeakMap<object, InsightSettings>();

/** The merged settings of a stored `insight` value (memoized per stored object). */
export function readInsight(raw: unknown): InsightSettings {
  if (!isObj(raw)) return mergeInsightSettings(raw);
  let m = memo.get(raw);
  if (!m) {
    m = mergeInsightSettings(raw);
    memo.set(raw, m);
  }
  return m;
}

/** Rows from which "SELECT * on a large table" flags a statement (production: at most 100k). */
export function starThreshold(s: InsightSettings, production: boolean): number {
  return production ? Math.min(s.starRows, PROD_STAR_ROWS) : s.starRows;
}
