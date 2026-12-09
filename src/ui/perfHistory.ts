// v0.24 (board AC): slow runs and regressions of the local query history, the pure part. Runs of one normalized query
// share a fingerprint (backend `query_fingerprint`: literals → ?, IN lists folded, case / whitespace normalized).
// Nothing here talks to a database. Node tests: scripts/test-perf.mjs.
import type { HistoryEntry } from "../types";

/** Earlier runs a regression needs. */
export const MIN_BASELINE = 3;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function isSlow(elapsedMs: number, slowMs: number): boolean {
  return elapsedMs >= slowMs;
}

export interface Comparison {
  /** Median of the earlier successful runs (ms), null with fewer than MIN_BASELINE. */
  medianMs: number | null;
  /** This run ÷ median. */
  factor: number | null;
  /** factor ≥ the regression setting (needs MIN_BASELINE earlier runs). */
  regression: boolean;
  /** Earlier successful runs used. */
  baseline: number;
}

/**
 * Compares one run with the earlier successful runs of the same normalized query (`earlier`: any order, the run itself
 * excluded). Failed / cancelled runs are never a baseline.
 */
export function compareRun(elapsedMs: number, earlier: HistoryEntry[], factorSetting: number): Comparison {
  const base = earlier.filter((e) => e.ok).map((e) => e.elapsedMs);
  if (base.length < MIN_BASELINE) return { medianMs: null, factor: null, regression: false, baseline: base.length };
  const med = median(base) as number;
  const factor = med > 0 ? elapsedMs / med : null;
  return { medianMs: med, factor, regression: factor !== null && factor >= factorSetting, baseline: base.length };
}

/**
 * The runs of one entry's query, given `runs` of its fingerprint newest first (history_runs): the entry itself and the
 * runs before it (by id).
 */
export function earlierRuns(entry: HistoryEntry, runs: HistoryEntry[]): HistoryEntry[] {
  return runs.filter((r) => r.id < entry.id);
}

/**
 * After a console run: which `history_runs` entry is the run that just finished (the newest successful one with the
 * same elapsed time, among the first few), and the earlier ones. null when not found (another tab ran it meanwhile…).
 */
export function splitJustRun(runs: HistoryEntry[], elapsedMs: number): { run: HistoryEntry; earlier: HistoryEntry[] } | null {
  const i = runs.slice(0, 5).findIndex((r) => r.ok && r.elapsedMs === elapsedMs);
  if (i < 0) return null;
  return { run: runs[i], earlier: runs.slice(i + 1) };
}

/** "8.1 s", "27.4 s", "41 ms", "2.1 min", "1.2 h". */
export function fmtMs(ms: number): string {
  if (ms >= 3_600_000) return `${(ms / 3_600_000).toFixed(1)} h`;
  if (ms >= 60_000) return `${(ms / 60_000).toFixed(1)} min`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(ms >= 10_000 ? 1 : 2).replace(/\.?0+$/, "")} s`;
  return `${ms >= 10 ? Math.round(ms) : +ms.toFixed(2)} ms`;
}

/** "3.4×". */
export function fmtFactor(f: number): string {
  return `${f >= 10 ? Math.round(f) : f.toFixed(1)}×`;
}

/** History line under a slow entry: "3.4× slower than usual (8.1 s)". */
export function regressionText(c: Comparison): string | null {
  if (!c.regression || c.factor === null || c.medianMs === null) return null;
  return `${fmtFactor(c.factor)} slower than usual (${fmtMs(c.medianMs)})`;
}

/** Status pill chip after a run: "slow · 3.4×" (regression), "slow" (only above the threshold), else null. */
export function pillChip(elapsedMs: number, slowMs: number, c: Comparison | null): string | null {
  if (c && c.regression && c.factor !== null) return `slow · ${fmtFactor(c.factor)}`;
  return isSlow(elapsedMs, slowMs) ? "slow" : null;
}

/** The note under the runs chart. */
export function compareNote(elapsedMs: number, slowMs: number, factorSetting: number, c: Comparison, rows: (number | null)[]): string {
  if (c.medianMs === null) return `Needs ${MIN_BASELINE}+ earlier successful runs of this query to compare (${c.baseline} so far). Matched by normalized text: literals → ?, IN lists folded, case and spaces ignored.`;
  if (c.regression) {
    const known = rows.filter((r): r is number => r !== null);
    const lo = Math.min(...known);
    const hi = Math.max(...known);
    const steady = known.length >= 2 && hi <= lo * 1.5 + 10;
    return `Matched by normalized text (literals → ?, IN lists folded, case and spaces ignored). Flagged because this run is ≥ ${factorSetting}× the median of the earlier runs (needs ${MIN_BASELINE}+).${steady ? ` Rows are similar (${lo.toLocaleString("en-US")}–${hi.toLocaleString("en-US")}), so the data didn't grow — the plan or the server did.` : ""}`;
  }
  const f = c.factor === null ? "" : `${fmtFactor(c.factor)} the median`;
  return isSlow(elapsedMs, slowMs)
    ? `Slow (above ${fmtMs(slowMs)}) but steady: ${f} — under the ${factorSetting}× regression mark, so no flag.`
    : `${f ? f.charAt(0).toUpperCase() + f.slice(1) : "As usual"} — nothing unusual.`;
}

/** Bars of the runs chart, oldest first (at most `max`, the newest ones). */
export interface RunBar {
  label: string;
  ms: number;
  /** 0–1 of the tallest bar. */
  h: number;
  current: boolean;
  failed: boolean;
}

export function runBars(runs: HistoryEntry[], currentId: number, now: Date, max = 12): { bars: RunBar[]; medianH: number | null; medianMs: number | null } {
  const list = runs.filter((r) => r.id <= currentId).slice(0, max).reverse();
  const top = Math.max(1, ...list.map((r) => r.elapsedMs));
  const before = list.filter((r) => r.id !== currentId && r.ok).map((r) => r.elapsedMs);
  const med = before.length >= MIN_BASELINE ? (median(before) as number) : null;
  return {
    bars: list.map((r) => ({ label: dayLabel(r.executedAt, now), ms: r.elapsedMs, h: r.elapsedMs / top, current: r.id === currentId, failed: !r.ok })),
    medianH: med === null ? null : med / top,
    medianMs: med,
  };
}

/** "today", "Dec 4". */
export function dayLabel(iso: string, now: Date): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  if (d.toDateString() === now.toDateString()) return "today";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** One row of "My slow queries". */
export interface SlowGroup {
  fingerprint: string;
  /** The newest slow run's SQL (Open in console). */
  sql: string;
  lastId: number;
  runs: number;
  medianMs: number;
  worstMs: number;
  lastAt: string;
  /** "3.4× slower", "stable", "canceled once"… */
  trend: string;
  tone: "r" | "w" | "n";
}

/**
 * Groups history entries (slow runs and their siblings) by fingerprint; a group is listed when at least one run is
 * slow. Runs / median / worst over all its runs; trend from the newest run against the earlier ones.
 */
export function slowGroups(entries: HistoryEntry[], slowMs: number, factorSetting: number): SlowGroup[] {
  const by = new Map<string, HistoryEntry[]>();
  for (const e of entries) {
    const fp = e.fingerprint ?? null;
    if (fp === null || fp === "") continue;
    const list = by.get(fp) ?? [];
    if (!list.some((x) => x.id === e.id)) list.push(e);
    by.set(fp, list);
  }
  const out: SlowGroup[] = [];
  for (const [fp, list] of by) {
    const slow = list.filter((e) => isSlow(e.elapsedMs, slowMs));
    if (!slow.length) continue;
    list.sort((a, b) => b.id - a.id);
    const newest = list[0];
    const ok = list.filter((e) => e.ok).map((e) => e.elapsedMs);
    const failed = list.filter((e) => !e.ok).length;
    const cmp = compareRun(newest.elapsedMs, list.slice(1), factorSetting);
    let trend = "stable";
    let tone: SlowGroup["tone"] = "n";
    if (newest.ok && cmp.regression && cmp.factor !== null) {
      trend = `${fmtFactor(cmp.factor)} slower`;
      tone = "r";
    } else if (failed > 0) {
      trend = failed === 1 ? "canceled once" : `failed ${failed}×`;
      tone = "w";
    } else if (cmp.medianMs === null) trend = list.length === 1 ? "first run" : "few runs";
    const newestSlow = slow.reduce((a, b) => (b.id > a.id ? b : a));
    out.push({
      fingerprint: fp,
      sql: newestSlow.sql,
      lastId: newest.id,
      runs: list.length,
      medianMs: median(ok.length ? ok : list.map((e) => e.elapsedMs)) as number,
      worstMs: Math.max(...list.map((e) => e.elapsedMs)),
      lastAt: newest.executedAt,
      trend,
      tone,
    });
  }
  return out.sort((a, b) => b.lastId - a.lastId);
}

const KEYWORDS = new Set(
  "select from where and or not in is null like ilike between join inner left right full outer cross on using group by order having limit offset fetch union all distinct as insert into values update set delete returning with case when then else end exists asc desc count sum min max avg top".split(" "),
);

/** A fingerprint for display: SQL keywords upper-cased (quoted names and the rest as stored). */
export function displayFingerprint(fp: string): string {
  return fp.replace(/"[^"]*"|`[^`]*`|\[[^\]]*\]|\b[a-z_]+\b/g, (w) => (KEYWORDS.has(w) ? w.toUpperCase() : w));
}

/** Toast / system notification after a run that ended while its tab wasn't shown (runs over 30 s). */
export function finishedNotice(tab: string, elapsedMs: number, rows: number | null, error: string | null): { title: string; body: string } | null {
  if (elapsedMs < 30_000) return null;
  const t = fmtMs(elapsedMs);
  if (error !== null) return { title: `${tab} failed after ${t}`, body: error.slice(0, 160) };
  return { title: `${tab} finished after ${t}`, body: rows === null ? "Click to open." : `${rows.toLocaleString("en-US")} rows. Click to open.` };
}

/** "0:14", "1:12", "12:04", "1:02:03" for the Still running timer. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
