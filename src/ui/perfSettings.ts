// v0.24 (board AC): Settings › Performance and the per-data-source performance flags, the pure part. The shape is
// owned by the frontend (settings.json `performance`; ConnectionConfig.performance next to `production`).
import type { ConnectionConfig, PerformanceOptions } from "../types";

export type WarnRows = 100_000 | 1_000_000 | 10_000_000;
export type StillAfter = 3 | 5 | 10 | 30;
export type SlowMs = 1000 | 2000 | 5000 | 10_000;
export type RegressionFactor = 2 | 3 | 5;

export const WARN_ROWS: WarnRows[] = [100_000, 1_000_000, 10_000_000];
export const STILL_AFTER: StillAfter[] = [3, 5, 10, 30];
export const SLOW_MS: SlowMs[] = [1000, 2000, 5000, 10_000];
export const REGRESSION: RegressionFactor[] = [2, 3, 5];

export interface PerfSettings {
  /** Warn before statements that scan many rows (pre-run guard). */
  warn: boolean;
  /** Warn above this many rows read (planner estimate). */
  warnRows: WarnRows;
  /**
   * Check SELECT too (off, the default: only UPDATE and DELETE). A console SELECT already fetches only the first 500
   * rows, so it isn't warned about unless the user turns this on. Stored as `selectGuard`: the earlier `checkSelect`
   * key (on by default in 0.7.0) is dropped, so every install starts with it off.
   */
  selectGuard: boolean;
  /** "Still running" card after this many seconds. */
  stillAfter: StillAfter;
  /** Poll what a long run waits on (every 2 s, on a second session). */
  showWait: boolean;
  /** Toast / system notification when a run over 30 s ends in a tab that isn't shown. */
  notify: boolean;
  /** History marks runs from this many milliseconds as slow. */
  slowMs: SlowMs;
  /** Regression flag at this factor of the median of 3+ earlier runs. */
  regression: RegressionFactor;
  /** Production data sources: 10× stricter warning threshold, Still running after 3 s. */
  prodStrict: boolean;
}

/** The owner's approved defaults (board AC caption). */
export function defaultPerfSettings(): PerfSettings {
  return { warn: true, warnRows: 1_000_000, selectGuard: false, stillAfter: 5, showWait: true, notify: true, slowMs: 2000, regression: 3, prodStrict: true };
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const bool = (v: unknown, d: boolean): boolean => (typeof v === "boolean" ? v : d);
function oneOf<T extends number>(v: unknown, allowed: readonly T[], d: T): T {
  return allowed.includes(v as T) ? (v as T) : d;
}

/** Tolerant merge of a stored `performance` object (unknown keys dropped, bad values → defaults). */
export function mergePerfSettings(raw: unknown): PerfSettings {
  const d = defaultPerfSettings();
  if (!isObj(raw)) return d;
  return {
    warn: bool(raw.warn, d.warn),
    warnRows: oneOf(raw.warnRows, WARN_ROWS, d.warnRows),
    selectGuard: bool(raw.selectGuard, d.selectGuard),
    stillAfter: oneOf(raw.stillAfter, STILL_AFTER, d.stillAfter),
    showWait: bool(raw.showWait, d.showWait),
    notify: bool(raw.notify, d.notify),
    slowMs: oneOf(raw.slowMs, SLOW_MS, d.slowMs),
    regression: oneOf(raw.regression, REGRESSION, d.regression),
    prodStrict: bool(raw.prodStrict, d.prodStrict),
  };
}

/** Per data source (ConnectionConfig.performance; null = defaults): warning, live wait, insights. */
export function sourceFlags(c: ConnectionConfig | null | undefined): Required<PerformanceOptions> {
  const p = c?.performance;
  const sqlite = c?.driver === "sqlite";
  return {
    warn: p?.warn !== false,
    // a file on this computer: nothing to wait on, no server statistics
    wait: !sqlite && p?.wait !== false,
    insights: !sqlite && p?.insights === true,
  };
}

/** Is the data source marked as production (ConnectionConfig.production.enabled)? */
export function isProduction(c: ConnectionConfig | null | undefined): boolean {
  return c?.production?.enabled === true;
}

/** Rows a plan may read before the pre-run warning (production: 10× stricter when that setting is on). */
export function warnThreshold(s: PerfSettings, production: boolean): number {
  return production && s.prodStrict ? s.warnRows / 10 : s.warnRows;
}

/** Seconds before "Still running" (production with stricter thresholds: at most 3 s). */
export function stillAfterSeconds(s: PerfSettings, production: boolean): number {
  return production && s.prodStrict ? Math.min(3, s.stillAfter) : s.stillAfter;
}

/** "1M", "100k", "10M". */
export function rowsLabel(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${+(n / 1000).toFixed(1)}k`;
  return String(n);
}
