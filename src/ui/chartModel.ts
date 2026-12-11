// Quick charts (v0.25, board AE): from the rows of a result to a chart. Pure (no DOM): column kinds, the automatic
// suggestion (date + number → line, text + number → bars, two numbers → scatter, one value → number), grouping /
// aggregation (top N + "Others", NULL as "(null)", date buckets), and the geometry of every chart type. Rendering
// lives in chartSvg.ts; everything here is plain numbers and strings so it can be tested and exported unchanged.
import type { Cell, ColumnMeta } from "../types";
import type { ChartAgg, ChartBucket, ChartConfig, ChartNulls, ChartSort, ChartType } from "./chartConfig";
import { kindOfType } from "./params";

export type ColKind = "date" | "num" | "cat";

export interface DataCol {
  name: string;
  typeName: string;
  kind: ColKind;
}

export interface ChartData {
  cols: DataCol[];
  rows: Cell[][];
  /** The statement has more rows than were loaded. */
  truncated: boolean;
  /** Row count of the whole result when known ("of 8,214"). */
  total: number | null;
}

/** Most distinct series a chart keeps before the rest fold into "Others". */
export const MAX_SERIES = 5;
/** Default "Show top N" categories. */
export const DEFAULT_TOP = 8;
/** "Load all" never loads more rows than this (owner-approved). */
export const LOAD_ALL_CAP = 50_000;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}/;
const SAMPLE = 200;

export function toNumber(c: Cell): number | null {
  if (typeof c === "number") return Number.isFinite(c) ? c : null;
  if (typeof c === "boolean") return c ? 1 : 0;
  if (typeof c === "string" && c.trim() !== "") {
    const n = Number(c);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** "YYYY-MM-DD" of a date / timestamp cell, or null. */
export function dayOf(c: Cell): string | null {
  return typeof c === "string" && ISO_DAY.test(c) ? c.slice(0, 10) : null;
}

/** Column kinds from the type names, checked against the first values (a `time` or `year` column is not a date axis). */
export function dataColumns(columns: ColumnMeta[], rows: Cell[][]): DataCol[] {
  return columns.map((c, i) => {
    const sample: Cell[] = [];
    for (let r = 0; r < rows.length && sample.length < SAMPLE; r++) if (rows[r][i] !== null && rows[r][i] !== undefined) sample.push(rows[r][i]);
    const k = kindOfType(c.typeName);
    let kind: ColKind = "cat";
    if (k === "date") kind = sample.every((v) => dayOf(v) !== null) ? "date" : sample.every((v) => typeof v === "number") ? "num" : "cat";
    else if (k === "number") kind = sample.every((v) => toNumber(v) !== null && typeof v !== "boolean") ? "num" : "cat";
    return { name: c.name, typeName: c.typeName, kind };
  });
}

export function chartData(columns: ColumnMeta[], rows: Cell[][], truncated: boolean, total: number | null): ChartData {
  return { cols: dataColumns(columns, rows), rows, truncated, total };
}

// ---------------------------------------------------------------- suggestion and resolution

export interface Suggestion {
  type: ChartType;
  x: string;
  y: string;
  series: string;
}

/** The rule set of the board's caption. */
export function suggestChart(d: ChartData): Suggestion {
  const nums = d.cols.filter((c) => c.kind === "num");
  const date = d.cols.find((c) => c.kind === "date");
  const cat = d.cols.find((c) => c.kind === "cat");
  if (d.rows.length === 1 && d.cols.length === 1 && nums.length === 1) return { type: "number", x: "", y: nums[0].name, series: "" };
  if (date && nums.length) return { type: "line", x: date.name, y: nums[nums.length - 1].name, series: "" };
  if (nums.length >= 2 && d.rows.length > 30) return { type: "scatter", x: nums[0].name, y: nums[1].name, series: d.cols.find((c) => c.kind === "cat" && distinct(d, c.name) <= MAX_SERIES)?.name ?? "" };
  if (cat && nums.length) return { type: "bar", x: cat.name, y: nums[0].name, series: "" };
  return { type: "bar", x: d.cols[0]?.name ?? "", y: "", series: "" };
}

function distinct(d: ChartData, name: string): number {
  const i = d.cols.findIndex((c) => c.name === name);
  const seen = new Set<Cell>();
  for (const r of d.rows) {
    seen.add(r[i]);
    if (seen.size > MAX_SERIES) break;
  }
  return seen.size;
}

export interface Resolved {
  type: ChartType;
  suggested: ChartType;
  /** The user picked the type (not the automatic one). */
  picked: boolean;
  x: string;
  y: string;
  series: string;
  agg: ChartAgg;
  bucket: ChartBucket;
  sort: ChartSort;
  top: number;
  nulls: ChartNulls;
  xCol: DataCol | null;
  yCol: DataCol | null;
}

/** Saved settings applied to this result: settings that don't fit its columns fall back to the automatic ones. */
export function resolveChart(d: ChartData, cfg: ChartConfig | null): Resolved {
  const c = cfg ?? {};
  const sg = suggestChart(d);
  const col = (n: string | undefined): DataCol | null => d.cols.find((k) => k.name === n) ?? null;
  const nums = d.cols.filter((k) => k.kind === "num");
  let type = c.type ?? sg.type;
  if ((type === "scatter" && nums.length < 2) || (type === "number" && nums.length === 0)) type = sg.type;
  let x = col(c.x) ? (c.x as string) : sg.x;
  let y = col(c.y) ? (c.y as string) : sg.y;
  const kindOf = (n: string): ColKind | undefined => col(n)?.kind;
  if (type === "scatter") {
    if (kindOf(x) !== "num") x = nums[0].name;
    if (kindOf(y) !== "num" || y === x) y = (nums.find((k) => k.name !== x) ?? nums[0]).name;
  } else if (type === "number") {
    if (kindOf(y) !== "num") y = nums[0].name;
    x = "";
  } else {
    if (!col(x) || ((type === "bar" || type === "pie") && kindOf(x) === "num")) x = (d.cols.find((k) => k.kind === "date" || k.kind === "cat") ?? d.cols[0])?.name ?? "";
    if (y && kindOf(y) !== "num") y = nums[0]?.name ?? "";
  }
  // "-" = the user switched the suggested split off
  let series = c.series === "-" ? "" : c.series !== undefined && col(c.series) ? c.series : type === sg.type ? sg.series : "";
  if (series === x || series === y || type === "pie" || type === "number") series = "";
  const xCol = col(x);
  return {
    type,
    suggested: sg.type,
    picked: c.type !== undefined && c.type !== sg.type,
    x,
    y,
    series,
    agg: c.agg ?? "sum",
    bucket: c.bucket ?? "auto",
    sort: c.sort ?? (xCol && xCol.kind === "cat" ? "desc" : "x"),
    top: c.top ?? DEFAULT_TOP,
    nulls: c.nulls ?? "show",
    xCol,
    yCol: y ? col(y) : null,
  };
}

/** Why a chart type can't be used for this result ("" = it can). */
export function typeProblem(d: ChartData, r: Resolved, t: ChartType): string {
  const nums = d.cols.filter((k) => k.kind === "num").length;
  const single = d.rows.length === 1 && d.cols.length === 1;
  if (single && t !== "number") return "One value: a chart of one mark says less than the number.";
  if (t === "number") return nums > 0 ? "" : "Needs a numeric column.";
  if (t === "scatter") return nums >= 2 ? "" : "Needs two numeric columns.";
  if (t === "line" || t === "area") return r.xCol && (r.xCol.kind === "date" || r.xCol.kind === "num") ? "" : "X is a category: lines would imply an order. Use bars.";
  if (t === "pie") return r.series ? "Pie shows one series. Remove the split." : r.xCol && r.xCol.kind === "date" ? "Time goes on an axis, not in slices." : "";
  return "";
}

// ---------------------------------------------------------------- aggregation

export function bucketOf(day: string, b: "day" | "week" | "month"): string {
  if (b === "month") return day.slice(0, 7);
  if (b === "week") {
    const d = new Date(day + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  }
  return day;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtDay(key: string, b: "day" | "week" | "month"): string {
  if (b === "month") return `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
  const s = `${MONTHS[Number(key.slice(5, 7)) - 1]} ${Number(key.slice(8, 10))}`;
  return b === "week" ? "wk of " + s : s;
}

/** The bucket "Auto" picks: days up to about two months, weeks up to about a year, months beyond. */
export function autoBucket(days: string[]): "day" | "week" | "month" {
  if (days.length === 0) return "day";
  let lo = days[0];
  let hi = days[0];
  for (const x of days) {
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  const span = (Date.parse(hi + "T00:00:00Z") - Date.parse(lo + "T00:00:00Z")) / 86_400_000;
  return span <= 62 ? "day" : span <= 400 ? "week" : "month";
}

export interface SeriesData {
  name: string;
  color: number;
  /** Palette index; -1 = grey (Others / null). */
  vals: number[];
}

export interface Aggregated {
  cats: string[];
  label(key: string): string;
  series: SeriesData[];
  nullRows: number;
  otherN: number;
  bucket: "day" | "week" | "month" | "";
  isDate: boolean;
  /** Per-series name of what is measured ("sum(amount)" / "count"). */
  measure: string;
}

const NULL_KEY = "(null)";
const OTHERS = "Others";

function applyAgg(vals: number[], count: number, agg: ChartAgg): number {
  if (vals.length === 0) return agg === "count" ? count : 0;
  if (agg === "count") return count;
  if (agg === "avg") return vals.reduce((p, q) => p + q, 0) / vals.length;
  if (agg === "min") return Math.min(...vals);
  if (agg === "max") return Math.max(...vals);
  return vals.reduce((p, q) => p + q, 0);
}

/** Groups the rows by X (and series) and aggregates Y. */
export function aggregate(d: ChartData, r: Resolved): Aggregated {
  const xi = d.cols.findIndex((c) => c.name === r.x);
  const yi = r.y ? d.cols.findIndex((c) => c.name === r.y) : -1;
  const si = r.series ? d.cols.findIndex((c) => c.name === r.series) : -1;
  const isDate = r.xCol?.kind === "date";
  const agg: ChartAgg = yi >= 0 ? r.agg : "count";
  let bucket: "day" | "week" | "month" | "" = "";
  if (isDate) {
    if (r.bucket === "auto") bucket = autoBucket(d.rows.map((row) => dayOf(row[xi])).filter((x): x is string => x !== null));
    else bucket = r.bucket;
  }
  // group → series → { numbers, rows }
  const groups = new Map<string, Map<string, { vals: number[]; n: number }>>();
  const sTotals = new Map<string, number>();
  let nullRows = 0;
  for (const row of d.rows) {
    const rawX = row[xi];
    const rawS = si >= 0 ? row[si] : "";
    const xNull = rawX === null || rawX === undefined || (isDate && dayOf(rawX) === null);
    const sNull = si >= 0 && (rawS === null || rawS === undefined);
    if (xNull || sNull) {
      nullRows++;
      if (r.nulls === "skip") continue;
    }
    let xk = xNull ? NULL_KEY : isDate ? bucketOf(dayOf(rawX) as string, bucket as "day") : String(rawX);
    const sk = sNull ? NULL_KEY : si >= 0 ? String(rawS) : "";
    if (xNull) xk = NULL_KEY;
    let g = groups.get(xk);
    if (!g) groups.set(xk, (g = new Map()));
    let cell = g.get(sk);
    if (!cell) g.set(sk, (cell = { vals: [], n: 0 }));
    cell.n++;
    if (yi >= 0) {
      const v = toNumber(row[yi]);
      if (v !== null) cell.vals.push(v);
    }
    sTotals.set(sk, (sTotals.get(sk) ?? 0) + (yi >= 0 ? (toNumber(row[yi]) ?? 0) : 1));
  }
  // series: the biggest MAX_SERIES - 1 keep their name, the rest fold into "Others" (grey)
  let sNames = [...sTotals.keys()];
  sNames.sort((a, b) => (a === NULL_KEY ? 1 : 0) - (b === NULL_KEY ? 1 : 0) || (sTotals.get(b) as number) - (sTotals.get(a) as number) || (a < b ? -1 : a > b ? 1 : 0));
  const folded = new Set<string>();
  if (sNames.length > MAX_SERIES) {
    for (const n of sNames.slice(MAX_SERIES - 1)) if (n !== NULL_KEY) folded.add(n);
    sNames = [...sNames.slice(0, MAX_SERIES - 1).filter((n) => n !== NULL_KEY), ...(folded.size ? [OTHERS] : []), ...sNames.filter((n) => n === NULL_KEY)];
  }
  const cellOf = (xk: string, s: string): number => {
    const g = groups.get(xk);
    if (!g) return 0;
    const members = s === OTHERS && folded.size ? [...folded] : [s];
    const vals: number[] = [];
    let n = 0;
    for (const m of members) {
      const c = g.get(m);
      if (c) {
        vals.push(...c.vals);
        n += c.n;
      }
    }
    return n === 0 ? 0 : applyAgg(vals, n, agg);
  };
  let cats = [...groups.keys()];
  const total = (k: string): number => sNames.reduce((p, s) => p + cellOf(k, s), 0);
  if (isDate) cats.sort();
  else if (r.sort === "desc") cats.sort((a, b) => total(b) - total(a) || (a < b ? -1 : a > b ? 1 : 0));
  else if (r.sort === "asc") cats.sort((a, b) => total(a) - total(b) || (a < b ? -1 : a > b ? 1 : 0));
  else cats.sort();
  if (cats.includes(NULL_KEY)) cats = cats.filter((k) => k !== NULL_KEY).concat([NULL_KEY]);
  let otherCats: string[] = [];
  const top = r.type === "pie" ? Math.min(r.top || 99, 5) : r.top;
  if (!isDate && top > 0 && cats.length > top + 1) {
    const hasNull = cats.includes(NULL_KEY);
    const real = cats.filter((k) => k !== NULL_KEY);
    otherCats = real.slice(top);
    cats = [...real.slice(0, top), OTHERS, ...(hasNull ? [NULL_KEY] : [])];
  }
  const measure = yi >= 0 ? `${agg}(${r.y})` : "count";
  const series: SeriesData[] = sNames.map((s, i) => ({
    name: si >= 0 ? s : measure,
    color: s === NULL_KEY || s === OTHERS ? -1 : i,
    vals: cats.map((k) => {
      if (k === OTHERS && otherCats.length) return otherCats.reduce((p, oc) => p + cellOf(oc, s), 0);
      return cellOf(k, s);
    }),
  }));
  return { cats, label: (k) => (isDate && k !== NULL_KEY ? fmtDay(k, bucket as "day") : k), series, nullRows, otherN: otherCats.length, bucket, isDate, measure };
}

// ---------------------------------------------------------------- numbers

export function fmtNum(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  if (Math.round(v) === v) return v.toLocaleString("en-US");
  return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/** 12 400 → "12k", 1 500 000 → "1.5M". */
export function shortNum(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
  if (a >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (a >= 1e3) return (v / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, "") + "k";
  return String(Math.round(v * 100) / 100);
}

/** About four "nice" ticks from 0 up to (at least) `max`. */
export function niceTicks(max: number): number[] {
  if (!(max > 0) || !Number.isFinite(max)) return [0, 1];
  const raw = max / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
  const out: number[] = [];
  for (let i = 0; i * step <= max + step * 0.001; i++) out.push(Math.round(i * step * 1e6) / 1e6);
  if (out[out.length - 1] < max) out.push(Math.round((out[out.length - 1] + step) * 1e6) / 1e6);
  return out;
}

// ---------------------------------------------------------------- layout

export interface Size {
  w: number;
  h: number;
}

export interface Mark {
  d: string;
  /** Palette index (-1 = grey, -2 = none, -3 = ink). */
  fill: number;
  fillOpacity: number;
  stroke: number | "ring";
  strokeWidth: number;
  /** Scatter mode with one tiny segment per point: `stroke-linecap: round` dots. */
  dots?: boolean;
}

export interface Label {
  x: number;
  y: number;
  t: string;
  anchor: "start" | "middle" | "end";
  /** Role decides the color: axis / value (bright) / muted / cat (greyed Others, null) / title. */
  role: "axis" | "value" | "muted" | "cat" | "grey" | "title" | "slice";
  size: number;
  weight: number;
  color?: number;
}

export interface Tip {
  x: number;
  y: number;
  title: string;
  rows: { name: string; v: string; color: number }[];
}

export interface Hit {
  x: number;
  y: number;
  w: number;
  h: number;
  tip: Tip;
  /** Vertical rule drawn through the hovered category (line / area). */
  rule?: string;
  /** Rings drawn on the hovered points: path and color (-3 = ink). */
  dots?: { d: string; color: number };
}

export interface ChartLayout {
  size: Size;
  grid: string;
  base: string;
  marks: Mark[];
  labels: Label[];
  legend: { name: string; color: number }[];
  hits: Hit[];
  banner: string;
  number: { label: string; value: string; sub: string } | null;
  /** Rows (or groups) the chart is made from, for the Copy data row count. */
  points: number;
}

const blank = (size: Size): ChartLayout => ({ size, grid: "", base: "", marks: [], labels: [], legend: [], hits: [], banner: "", number: null, points: 0 });
const f1 = (n: number): string => String(Math.round(n * 10) / 10);

/** Truncates a label to what fits `maxChars` characters. */
export function fitLabel(t: string, maxChars: number): string {
  const chars = Array.from(t);
  return chars.length <= maxChars ? t : chars.slice(0, Math.max(1, maxChars - 1)).join("") + "…";
}

function nullBanner(d: ChartData, r: Resolved, a: Aggregated): string {
  if (!a.nullRows) return "";
  const what = r.xCol && !r.series ? r.x : r.series || r.x;
  const n = a.nullRows;
  return r.nulls === "skip" ? `${n} row${n === 1 ? "" : "s"} with NULL skipped.` : `${n} row${n === 1 ? "" : "s"} with NULL ${what} shown as “(null)”.`;
}

function limitBanner(d: ChartData): string {
  if (!d.truncated) return "";
  const got = d.rows.length.toLocaleString("en-US");
  const of = d.total !== null ? `, of ${d.total.toLocaleString("en-US")}` : "";
  return `Charted from the ${got} rows loaded so far${of}. Load all to chart everything (up to ${LOAD_ALL_CAP.toLocaleString("en-US")} rows), or aggregate in SQL.`;
}

/** The geometry of the chart for `size`. Hover decorations come with each hit (nothing is re-laid-out on hover). */
export function layoutChart(d: ChartData, r: Resolved, size: Size): ChartLayout {
  if (r.type === "number") return layoutNumber(d, r, size);
  if (r.type === "scatter") return layoutScatter(d, r, size);
  const a = aggregate(d, r);
  const out = blank(size);
  out.points = a.cats.length;
  const banners = [nullBanner(d, r, a)];
  if (a.otherN) banners.push(`Others = ${a.otherN} smaller categories.`);
  banners.push(limitBanner(d));
  out.banner = banners.filter(Boolean).join(" ");
  if (a.series.length > 1) a.series.forEach((s) => out.legend.push({ name: s.name, color: s.color }));
  if (a.cats.length === 0) return out;
  return r.type === "pie" ? layoutPie(a, r, out) : layoutAxes(a, r, out);
}

function layoutNumber(d: ChartData, r: Resolved, size: Size): ChartLayout {
  const out = blank(size);
  const yi = d.cols.findIndex((c) => c.name === r.y);
  let sum = 0;
  for (const row of d.rows) sum += toNumber(row[yi]) ?? 0;
  const n = d.rows.length;
  out.number = { label: r.y + (n > 1 ? ` · sum of ${n.toLocaleString("en-US")} rows` : ""), value: fmtNum(sum), sub: n === 1 && d.cols.length === 1 ? "1 row × 1 column → shown as a number" : "Sum over all loaded rows" };
  out.points = 1;
  out.banner = limitBanner(d);
  return out;
}

function layoutScatter(d: ChartData, r: Resolved, size: Size): ChartLayout {
  const out = blank(size);
  const xi = d.cols.findIndex((c) => c.name === r.x);
  const yi = d.cols.findIndex((c) => c.name === r.y);
  const si = r.series ? d.cols.findIndex((c) => c.name === r.series) : -1;
  const pts: { x: number; y: number; s: string; row: number }[] = [];
  let skipped = 0;
  d.rows.forEach((row, i) => {
    const x = toNumber(row[xi]);
    const y = toNumber(row[yi]);
    if (x === null || y === null) {
      skipped++;
      return;
    }
    pts.push({ x, y, s: si >= 0 ? String(row[si] ?? NULL_KEY) : "", row: i });
  });
  out.points = pts.length;
  const x0 = 56;
  const x1 = size.w - 16;
  const y0 = 12;
  const y1 = size.h - 34;
  const maxX = pts.reduce((m, p) => Math.max(m, p.x), 0);
  const maxY = pts.reduce((m, p) => Math.max(m, p.y), 0);
  const xt = niceTicks(maxX);
  const yt = niceTicks(maxY);
  const X = (v: number): number => x0 + (v / xt[xt.length - 1]) * (x1 - x0);
  const Y = (v: number): number => y1 - (v / yt[yt.length - 1]) * (y1 - y0);
  for (const v of yt) {
    out.grid += `M${x0} ${f1(Y(v))}H${x1}`;
    out.labels.push({ x: x0 - 8, y: Y(v) + 4, t: shortNum(v), anchor: "end", role: "axis", size: 11, weight: 400 });
  }
  for (const v of xt) out.labels.push({ x: X(v), y: y1 + 18, t: shortNum(v), anchor: "middle", role: "axis", size: 11, weight: 400 });
  out.base = `M${x0} ${y1}H${x1}M${x0} ${y0}V${y1}`;
  out.labels.push({ x: x1, y: y1 + 30, t: fitLabel(r.x, 40) + " →", anchor: "end", role: "muted", size: 11, weight: 400 });
  out.labels.push({ x: x0 + 6, y: y0 + 8, t: "↑ " + fitLabel(r.y, 40), anchor: "start", role: "muted", size: 11, weight: 400 });
  const names = si >= 0 ? [...new Set(pts.map((p) => p.s))].slice(0, MAX_SERIES) : [""];
  const compact = pts.length > 4000;
  names.forEach((n, i) => {
    let path = "";
    for (const p of pts) {
      if (si >= 0 && p.s !== n) continue;
      const cx = X(p.x);
      const cy = Y(p.y);
      path += compact ? `M${f1(cx)} ${f1(cy)}h0` : `M${f1(cx - 4.5)} ${f1(cy)}a4.5 4.5 0 1 0 9 0a4.5 4.5 0 1 0 -9 0Z`;
    }
    out.marks.push(compact ? { d: path, fill: -2, fillOpacity: 1, stroke: i, strokeWidth: 7, dots: true } : { d: path, fill: i, fillOpacity: 0.9, stroke: "ring", strokeWidth: 1.5 });
    if (si >= 0) out.legend.push({ name: n, color: i });
  });
  // hover targets: at most ~1500 points
  const stride = Math.max(1, Math.ceil(pts.length / 1500));
  pts.forEach((p, i) => {
    if (i % stride) return;
    const cx = X(p.x);
    const cy = Y(p.y);
    const color = Math.max(0, names.indexOf(p.s));
    out.hits.push({
      x: cx - 6,
      y: cy - 6,
      w: 12,
      h: 12,
      tip: { x: Math.min(cx + 12, size.w - 190), y: Math.max(cy - 60, 0), title: si >= 0 ? p.s : `row ${p.row + 1}`, rows: [{ name: r.x, v: fmtNum(p.x), color }, { name: r.y, v: fmtNum(p.y), color }] },
      dots: { d: `M${f1(cx - 5)} ${f1(cy)}a5 5 0 1 0 10 0a5 5 0 1 0 -10 0`, color: -3 },
    });
  });
  out.banner = [skipped ? `${skipped.toLocaleString("en-US")} row${skipped === 1 ? "" : "s"} without a number skipped.` : "", limitBanner(d)].filter(Boolean).join(" ");
  return out;
}

function layoutPie(a: Aggregated, r: Resolved, out: ChartLayout): ChartLayout {
  const { w, h } = out.size;
  const vals = a.cats.map((_, i) => a.series.reduce((p, s) => p + s.vals[i], 0));
  const total = vals.reduce((p, q) => p + q, 0) || 1;
  const R = Math.min(140, (h - 30) / 2);
  const r0 = R * 0.56;
  const cx = Math.min(200, R + 20);
  const cy = h / 2;
  const pt = (rad: number, ang: number): string => `${f1(cx + rad * Math.cos(ang))} ${f1(cy + rad * Math.sin(ang))}`;
  let ang = -Math.PI / 2;
  const lx = cx + R + 40;
  a.cats.forEach((k, i) => {
    const sweep = (vals[i] / total) * Math.PI * 2;
    const next = ang + sweep;
    const color = k === OTHERS || k === NULL_KEY ? -1 : i;
    // a single full slice is two half arcs (an arc whose end is its start draws nothing)
    if (sweep >= Math.PI * 2 - 1e-6) {
      out.marks.push({ d: `M${pt(R, ang)}A${R} ${R} 0 1 1 ${pt(R, ang + Math.PI)}A${R} ${R} 0 1 1 ${pt(R, ang + 2 * Math.PI)}ZM${pt(r0, ang)}A${r0} ${r0} 0 1 0 ${pt(r0, ang + Math.PI)}A${r0} ${r0} 0 1 0 ${pt(r0, ang + 2 * Math.PI)}Z`, fill: color, fillOpacity: 1, stroke: "ring", strokeWidth: 2 });
    } else if (sweep > 0) {
      const big = sweep > Math.PI ? 1 : 0;
      out.marks.push({ d: `M${pt(R, ang)}A${R} ${R} 0 ${big} 1 ${pt(R, next)}L${pt(r0, next)}A${r0} ${r0} 0 ${big} 0 ${pt(r0, ang)}Z`, fill: color, fillOpacity: 1, stroke: "ring", strokeWidth: 2 });
    }
    const ly = 50 + i * 28;
    const pct = Math.round((vals[i] / total) * 1000) / 10 + "%";
    out.labels.push({ x: lx, y: ly + 4, t: "■", anchor: "start", role: "slice", size: 13, weight: 400, color });
    out.labels.push({ x: lx + 20, y: ly + 4, t: fitLabel(a.label(k), 22), anchor: "start", role: "value", size: 12.5, weight: 400 });
    out.labels.push({ x: Math.min(w - 70, lx + 230), y: ly + 4, t: shortNum(vals[i]), anchor: "end", role: "value", size: 12.5, weight: 400 });
    out.labels.push({ x: Math.min(w - 8, lx + 290), y: ly + 4, t: pct, anchor: "end", role: "muted", size: 12.5, weight: 400 });
    out.hits.push({ x: lx - 4, y: ly - 14, w: Math.max(0, w - lx), h: 26, tip: { x: lx, y: Math.min(h - 70, 50 + a.cats.length * 28 + 6), title: a.label(k), rows: [{ name: r.y ? `${r.agg}(${r.y})` : "count", v: fmtNum(vals[i]) + " · " + pct, color }] } });
    ang = next;
  });
  out.labels.push({ x: cx, y: cy - 2, t: shortNum(total), anchor: "middle", role: "title", size: 22, weight: 600 });
  out.labels.push({ x: cx, y: cy + 18, t: "total " + (r.y || "rows"), anchor: "middle", role: "muted", size: 11, weight: 400 });
  return out;
}

function layoutAxes(a: Aggregated, r: Resolved, out: ChartLayout): ChartLayout {
  const { w, h } = out.size;
  const n = a.cats.length;
  const stacked = r.type === "bar" || r.type === "area";
  const totals = a.cats.map((_, i) => (stacked ? a.series.reduce((p, s) => p + s.vals[i], 0) : Math.max(...a.series.map((s) => s.vals[i]))));
  const top = niceTicks(Math.max(0, ...totals));
  const hi = top[top.length - 1] || 1;
  const horiz = r.type === "bar" && !a.isDate && (n > 6 || a.cats.some((k) => Array.from(a.label(k)).length > 10));
  const greyCat = (k: string): boolean => k === OTHERS || k === NULL_KEY;
  const tipFor = (i: number, x: number, y: number): Tip => ({
    x,
    y,
    title: a.label(a.cats[i]),
    rows: a.series.map((s) => ({ name: s.name, v: fmtNum(s.vals[i]), color: s.color })).concat(a.series.length > 1 ? [{ name: "total", v: fmtNum(a.series.reduce((p, s) => p + s.vals[i], 0)), color: -2 }] : []),
  });
  if (horiz) {
    const x0 = 150;
    const x1 = w - 56;
    const y0 = 4;
    const y1 = h - 26;
    const rowH = (y1 - y0) / n;
    const bh = Math.max(2, Math.min(22, rowH - 6));
    const X = (v: number): number => x0 + (v / hi) * (x1 - x0);
    for (const v of top) {
      out.grid += `M${f1(X(v))} ${y0}V${y1}`;
      out.labels.push({ x: X(v), y: y1 + 16, t: shortNum(v), anchor: "middle", role: "axis", size: 11, weight: 400 });
    }
    out.base = `M${x0} ${y0}V${y1}`;
    const paths = a.series.map(() => "");
    let grey = "";
    a.cats.forEach((k, i) => {
      const yc = y0 + rowH * i + (rowH - bh) / 2;
      let acc = 0;
      a.series.forEach((s, j) => {
        const v = s.vals[i];
        if (!v) return;
        const xa = X(acc);
        const xb = X(acc + v) - (j < a.series.length - 1 ? 2 : 0);
        const rad = Math.max(0, Math.min(4, (xb - xa) / 2, bh / 2));
        const d = `M${f1(xa)} ${f1(yc)}H${f1(xb - rad)}a${rad} ${rad} 0 0 1 ${rad} ${rad}V${f1(yc + bh - rad)}a${rad} ${rad} 0 0 1 ${-rad} ${rad}H${f1(xa)}Z`;
        if (greyCat(k)) grey += d;
        else paths[j] += d;
        acc += v;
      });
      out.labels.push({ x: x0 - 10, y: yc + bh / 2 + 4, t: fitLabel(a.label(k), 20), anchor: "end", role: greyCat(k) ? "grey" : "cat", size: 11.5, weight: 400 });
      out.labels.push({ x: X(totals[i]) + 6, y: yc + bh / 2 + 4, t: shortNum(totals[i]), anchor: "start", role: "value", size: 11, weight: 400 });
      out.hits.push({ x: 0, y: y0 + rowH * i, w, h: rowH, tip: tipFor(i, Math.min(X(totals[i]) + 60, w - 190), y0 + rowH * i) });
    });
    paths.forEach((d, j) => out.marks.push({ d, fill: a.series[j].color, fillOpacity: 1, stroke: -2, strokeWidth: 0 }));
    out.marks.push({ d: grey, fill: -1, fillOpacity: 1, stroke: -2, strokeWidth: 0 });
    return out;
  }
  const x0 = 60;
  const x1 = w - (a.series.length > 1 && r.type === "line" ? 100 : 16);
  const y0 = 10;
  const y1 = h - 34;
  const Y = (v: number): number => y1 - (v / hi) * (y1 - y0);
  for (const v of top) {
    out.grid += `M${x0} ${f1(Y(v))}H${x1}`;
    out.labels.push({ x: x0 - 8, y: Y(v) + 4, t: shortNum(v), anchor: "end", role: "axis", size: 11, weight: 400 });
  }
  out.base = `M${x0} ${y1}H${x1}`;
  const band = (x1 - x0) / n;
  const XC = (i: number): number => (r.type === "bar" ? x0 + band * i + band / 2 : x0 + (n === 1 ? (x1 - x0) / 2 : ((x1 - x0) * i) / (n - 1)));
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((x1 - x0) / 80))));
  a.cats.forEach((k, i) => {
    if (i % every && i !== n - 1) return;
    if (i === n - 1 && i % every && (n - 1) % every < every / 2) return;
    out.labels.push({ x: XC(i), y: y1 + 18, t: fitLabel(a.label(k), 14), anchor: "middle", role: greyCat(k) ? "grey" : "axis", size: 11, weight: 400 });
  });
  if (r.type === "bar") {
    const bw = Math.max(2, Math.min(48, band * 0.62));
    const paths = a.series.map(() => "");
    let grey = "";
    a.cats.forEach((k, i) => {
      let acc = 0;
      a.series.forEach((s, j) => {
        const v = s.vals[i];
        if (!v) return;
        const xl = XC(i) - bw / 2;
        const yb = Y(acc) - (acc ? 2 : 0);
        const yt = Y(acc + v);
        const rad = Math.max(0, Math.min(4, bw / 2, (yb - yt) / 2));
        const dd = `M${f1(xl)} ${f1(yb)}V${f1(yt + rad)}a${rad} ${rad} 0 0 1 ${rad} ${-rad}H${f1(xl + bw - rad)}a${rad} ${rad} 0 0 1 ${rad} ${rad}V${f1(yb)}Z`;
        if (greyCat(k)) grey += dd;
        else paths[j] += dd;
        acc += v;
      });
      if (n <= 12) out.labels.push({ x: XC(i), y: Y(totals[i]) - 6, t: shortNum(totals[i]), anchor: "middle", role: "value", size: 11, weight: 400 });
      const tx = XC(i) + band / 2 + 6;
      out.hits.push({ x: XC(i) - band / 2, y: y0, w: band, h: y1 - y0, tip: tipFor(i, tx > w - 190 ? XC(i) - band / 2 - 186 : tx, 20) });
    });
    paths.forEach((d, j) => out.marks.push({ d, fill: a.series[j].color, fillOpacity: 1, stroke: -2, strokeWidth: 0 }));
    out.marks.push({ d: grey, fill: -1, fillOpacity: 1, stroke: -2, strokeWidth: 0 });
    return out;
  }
  let below = a.cats.map(() => 0);
  a.series.forEach((s) => {
    const base = below.slice();
    const topv = s.vals.map((v, i) => (r.type === "area" ? base[i] : 0) + v);
    const line = topv.map((v, i) => (i ? "L" : "M") + f1(XC(i)) + " " + f1(Y(v))).join("");
    if (r.type === "area") {
      const back = base.map((_, i) => "L" + f1(XC(n - 1 - i)) + " " + f1(Y(base[n - 1 - i]))).join("");
      out.marks.push({ d: line + back + "Z", fill: s.color, fillOpacity: a.series.length > 1 ? 0.55 : 0.22, stroke: s.color, strokeWidth: 2 });
      below = topv;
    } else out.marks.push({ d: line, fill: -2, fillOpacity: 1, stroke: s.color, strokeWidth: 2 });
    if (a.series.length > 1 && r.type === "line") out.labels.push({ x: x1 + 6, y: Y(topv[n - 1]) + 4, t: fitLabel(s.name, 12), anchor: "start", role: "muted", size: 11, weight: 400, color: s.color });
  });
  const step = n === 1 ? x1 - x0 : (x1 - x0) / (n - 1);
  a.cats.forEach((_, i) => {
    let acc = 0;
    let dots = "";
    a.series.forEach((s) => {
      acc = (r.type === "area" ? acc : 0) + s.vals[i];
      dots += `M${f1(XC(i) - 4)} ${f1(Y(acc))}a4 4 0 1 0 8 0a4 4 0 1 0 -8 0`;
    });
    const tx = XC(i) + 14;
    out.hits.push({ x: XC(i) - step / 2, y: y0, w: step, h: y1 - y0, rule: `M${f1(XC(i))} ${y0}V${y1}`, dots: { d: dots, color: a.series.length === 1 ? a.series[0].color : -3 }, tip: tipFor(i, tx > w - 190 ? XC(i) - 184 : tx, 20) });
  });
  return out;
}

// ---------------------------------------------------------------- text parts of the view

/** "sum(amount) by day, per method". */
export function chartTitle(d: ChartData, r: Resolved): string {
  if (r.type === "number") return r.y;
  if (r.type === "scatter") return `${r.y} vs ${r.x}`;
  const measure = r.yCol ? `${r.agg}(${r.y})` : "count(*)";
  const by = r.xCol?.kind === "date" ? (r.bucket === "auto" ? autoBucket(d.rows.map((row) => dayOf(row[d.cols.findIndex((c) => c.name === r.x)])).filter((x): x is string => x !== null)) : r.bucket) : r.x;
  return `${measure} by ${by}${r.series ? ", per " + r.series : ""}`;
}

/** Why the type is what it is ("Suggested from the columns: a date and numbers"). */
export function autoNote(r: Resolved): string {
  if (r.picked) return "Picked by you · the “auto” type goes back";
  const why = r.type === "line" ? "a date and numbers" : r.type === "bar" ? (r.yCol ? "text and a number" : "text only, so rows are counted") : r.type === "scatter" ? "two numbers" : r.type === "number" ? "a single value" : "your choice";
  return "Suggested from the columns: " + why;
}

/** What the chart plots as tab-separated text (header line first) — "Copy chart data". */
export function chartDataTsv(d: ChartData, r: Resolved): { text: string; rows: number } {
  const cell = (s: string): string => s.replace(/[\t\r\n]+/g, " ");
  if (r.type === "scatter" || r.type === "number") {
    const idx = (n: string): number => d.cols.findIndex((c) => c.name === n);
    const names = r.type === "number" ? [r.y] : [r.x, r.y, ...(r.series ? [r.series] : [])];
    const cols = names.map(idx);
    const lines = [names.map(cell).join("\t")];
    for (const row of d.rows) lines.push(cols.map((i) => (row[i] === null || row[i] === undefined ? "" : cell(String(row[i])))).join("\t"));
    return { text: lines.join("\n") + "\n", rows: d.rows.length };
  }
  const a = aggregate(d, r);
  const lines = [[cell(r.x), ...a.series.map((s) => cell(s.name))].join("\t")];
  a.cats.forEach((k, i) => lines.push([cell(k), ...a.series.map((s) => String(Math.round(s.vals[i] * 1e6) / 1e6))].join("\t")));
  return { text: lines.join("\n") + "\n", rows: a.cats.length };
}

/** Marks that carry a palette index ≥ 0 etc. are resolved in chartSvg.ts. */
export const NULL_LABEL = NULL_KEY;
export const OTHERS_LABEL = OTHERS;
