// Quick charts (v0.25, board AE): the chart settings a user picked, as they are saved with a query and written to
// the `-- chart:` header of an exported .sql file. Pure (no DOM). Only explicit choices are stored; everything left
// out is picked automatically from the columns of the result (chartModel.ts `resolveChart`).

export type ChartType = "bar" | "line" | "area" | "pie" | "scatter" | "number";
export type ChartAgg = "sum" | "avg" | "count" | "min" | "max";
export type ChartBucket = "auto" | "day" | "week" | "month";
export type ChartSort = "desc" | "asc" | "x";
export type ChartNulls = "show" | "skip";

export interface ChartConfig {
  /** "" / absent: chosen automatically from the column types. */
  type?: ChartType;
  x?: string;
  y?: string;
  series?: string;
  agg?: ChartAgg;
  bucket?: ChartBucket;
  sort?: ChartSort;
  /** Largest number of categories kept before "Others" (0 = all). */
  top?: number;
  nulls?: ChartNulls;
}

export const CHART_TYPES: ChartType[] = ["bar", "line", "area", "pie", "scatter", "number"];
export const CHART_AGGS: ChartAgg[] = ["sum", "avg", "count", "min", "max"];
export const CHART_BUCKETS: ChartBucket[] = ["auto", "day", "week", "month"];
export const CHART_SORTS: ChartSort[] = ["desc", "asc", "x"];
/** Largest "Show top N" a saved chart may ask for. */
export const MAX_TOP = 50;
/** Column names are database identifiers: this is only a sanity cap. */
const MAX_NAME = 200;

const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : undefined);
const name = (v: unknown): string | undefined => (typeof v === "string" && v !== "" && v.length <= MAX_NAME ? v : undefined);

/** Tolerant reading of a stored / imported chart object: unknown keys and bad values are dropped; null when nothing is left. */
export function normalizeChart(raw: unknown): ChartConfig | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const out: ChartConfig = {};
  const type = oneOf(o.type, CHART_TYPES);
  if (type) out.type = type;
  const x = name(o.x);
  if (x) out.x = x;
  const y = name(o.y);
  if (y) out.y = y;
  const series = name(o.series);
  if (series) out.series = series;
  const agg = oneOf(o.agg, CHART_AGGS);
  if (agg) out.agg = agg;
  const bucket = oneOf(o.bucket, CHART_BUCKETS);
  if (bucket) out.bucket = bucket;
  const sort = oneOf(o.sort, CHART_SORTS);
  if (sort) out.sort = sort;
  if (typeof o.top === "number" && Number.isInteger(o.top) && o.top >= 0 && o.top <= MAX_TOP) out.top = o.top;
  const nulls = oneOf(o.nulls, ["show", "skip"] as const);
  if (nulls) out.nulls = nulls;
  return Object.keys(out).length ? out : null;
}

/** Same settings? (key order does not matter) */
export function sameChart(a: ChartConfig | null | undefined, b: ChartConfig | null | undefined): boolean {
  return JSON.stringify(canonical(a ?? null)) === JSON.stringify(canonical(b ?? null));
}

function canonical(c: ChartConfig | null): unknown {
  if (!c) return null;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(c).sort()) {
    const v = (c as Record<string, unknown>)[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}
