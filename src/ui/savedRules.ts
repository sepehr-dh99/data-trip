// Saved queries (v0.25, board AE): the decisions that say WHICH SQL runs and WITH WHAT. Pure (no DOM, no I/O); gated
// at 100 % line + branch coverage (scripts/sql-coverage.json).
//
// A saved query never runs by itself and never runs outside the console's run path. This module decides:
//  - which data sources a query may run on (its scope) and which one is preselected,
//  - which parameters its SQL has (the same scanner as the console's parameter popover) and the value each starts
//    with (the saved default, relative dates resolved) — values only ever become SQL through `substituteParams`
//    (params.ts: quoted per dialect, validated), never by string concatenation here,
//  - whether the run can go ahead without asking, and
//  - whether a chart may reload its statement for "Load all" (only one read-only SELECT, the paging rule).
import { splitStatements } from "../sqlsplit";
import type { Driver } from "../types";
import { positionalCount, scanParams, validateParam } from "./params";
import type { ParamInfo, ParamKind, ParamValue } from "./params";
import { ENGINE_SHORT } from "./savedModel";
import type { SavedParam, SavedQuery, SavedScope, SqlEngine } from "./savedModel";
import { isPageable, splitOptionsFor } from "./sqlutil";

/** A data source as far as these rules need to know it. */
export interface ConnLite {
  id: string;
  name: string;
  driver: Driver;
}

/** The SQL engine of a driver (null for Redis / Kafka: no saved queries there). */
export function engineOf(d: Driver): SqlEngine | null {
  return d === "postgres" || d === "mysql" || d === "sqlite" || d === "mssql" ? d : null;
}

// ---------------------------------------------------------------- scope

export function scopeAllows(scope: SavedScope, c: ConnLite): boolean {
  if (engineOf(c.driver) === null) return false;
  if (scope.kind === "source") return c.id === scope.connId;
  if (scope.kind === "engine") return c.driver === scope.engine;
  return true;
}

export function candidateSources(scope: SavedScope, conns: readonly ConnLite[]): ConnLite[] {
  return conns.filter((c) => scopeAllows(scope, c));
}

/**
 * The data source a run starts with: the console's own source when the query may run there, else the one it ran on
 * last time, else the only / first candidate. null = no data source can run it.
 */
export function defaultSource(scope: SavedScope, conns: readonly ConnLite[], currentId: string | null, lastId: string | null): ConnLite | null {
  const ok = candidateSources(scope, conns);
  return ok.find((c) => c.id === currentId) ?? ok.find((c) => c.id === lastId) ?? ok[0] ?? null;
}

/** The scope chip of a row: "this source", "any PG", "any source", or the data source's name. */
export function scopeChip(scope: SavedScope, currentId: string | null): string {
  if (scope.kind === "any") return "any source";
  if (scope.kind === "engine") return `any ${ENGINE_SHORT[scope.engine]}`;
  return scope.connId === currentId ? "this source" : scope.name || "a data source";
}

/** True when the query can run on the data source the console shows ("Runs here"). */
export function runsHere(q: SavedQuery, currentId: string | null, conns: readonly ConnLite[]): boolean {
  const cur = conns.find((c) => c.id === currentId);
  // without a current SQL data source nothing is filtered out
  return cur ? scopeAllows(q.scope, cur) : true;
}

// ---------------------------------------------------------------- parameters

export interface ScannedParam {
  key: string;
  style: "named" | "positional" | "numbered";
}

/** The statements of a saved query as the console splits them (the console's own options). */
export function statementsOf(sql: string, driver: Driver): string[] {
  return splitStatements(sql, splitOptionsFor(driver)).map((s) => s.text);
}

/** Distinct parameters in first-appearance order, numbered across statements exactly as a console run numbers them. */
export function scanKeys(sql: string, driver: Driver): ScannedParam[] {
  const out: ScannedParam[] = [];
  let q = 0;
  for (const stmt of statementsOf(sql, driver)) {
    const tokens = scanParams(stmt, driver, q);
    q += positionalCount(tokens);
    for (const t of tokens) if (!out.some((o) => o.key === t.key)) out.push({ key: t.key, style: t.style });
  }
  return out;
}

/**
 * The saved parameter list for a SQL text: one entry per parameter it has, keeping what was saved for a key (kind and
 * default) and giving a new one the kind of the column it's compared with (`kinds`) or text.
 */
export function syncParams(sql: string, driver: Driver, existing: readonly SavedParam[], kinds: Readonly<Record<string, ParamKind>> = {}): SavedParam[] {
  return scanKeys(sql, driver).map((k) => existing.find((p) => p.key === k.key) ?? { key: k.key, kind: kinds[k.key] ?? "text", default: "", defaultNull: false });
}

const RELATIVE = /^today(?:([+-])(\d{1,5})([dw]))?$/i;
const pad = (n: number): string => String(n).padStart(2, "0");

/** A relative date (`today`, `today-30d`, `today+1w`) as YYYY-MM-DD in the user's calendar day; null when it isn't one. */
export function relativeDate(text: string, now: Date): string | null {
  const m = RELATIVE.exec(text.trim());
  if (!m) return null;
  const days = m[1] ? Number(m[2]) * (m[3].toLowerCase() === "w" ? 7 : 1) * (m[1] === "-" ? -1 : 1) : 0;
  // noon, so a daylight-saving change can't move the day
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The value a parameter starts a run with: its saved default (a date default may be relative). */
export function defaultValue(p: SavedParam, now: Date): ParamValue {
  if (p.defaultNull) return { kind: p.kind, value: "", isNull: true };
  const rel = p.kind === "date" ? relativeDate(p.default, now) : null;
  return { kind: p.kind, value: rel ?? p.default, isNull: false };
}

/** Short text under a default in the prompt: "today − 30d" for a relative one, else "default". */
export function defaultTag(p: SavedParam): string {
  if (p.defaultNull) return "default NULL";
  const m = p.kind === "date" ? RELATIVE.exec(p.default.trim()) : null;
  if (!m) return "default";
  return m[1] ? `today ${m[1] === "-" ? "−" : "+"} ${m[2]}${m[3].toLowerCase()}` : "today";
}

export interface ParamRow {
  key: string;
  label: string;
  hint: string;
  columnType: string;
  kind: ParamKind;
  value: ParamValue;
  tag: string;
}

/**
 * The prompt's rows: every parameter the SQL has, with the saved default (or the column's kind and an empty value).
 * `infos` are the console's descriptions (column / type hints) when metadata is known.
 */
export function paramRows(sql: string, driver: Driver, saved: readonly SavedParam[], infos: readonly ParamInfo[], now: Date): ParamRow[] {
  return scanKeys(sql, driver).map((k) => {
    const info = infos.find((i) => i.key === k.key);
    const p = saved.find((s) => s.key === k.key);
    const kind: ParamKind = p ? p.kind : info ? info.kind : "text";
    const value: ParamValue = p ? defaultValue(p, now) : { kind, value: "", isNull: false };
    return { key: k.key, label: info ? info.label : k.style === "positional" ? `? #${k.key.slice(1)}` : k.key, hint: info?.hint ?? "", columnType: info?.columnType ?? "", kind, value, tag: p ? defaultTag(p) : "" };
  });
}

/** The first parameter whose value can't be used (the prompt shows it), else null. */
export function firstInvalid(rows: readonly ParamRow[], values: Readonly<Record<string, ParamValue>>): { key: string; message: string } | null {
  for (const r of rows) {
    const message = validateParam(values[r.key] ?? r.value, r.columnType);
    if (message) return { key: r.key, message };
  }
  return null;
}

/** The values to run with: the rows' own, with the user's `overrides` on top. */
export function valuesOf(rows: readonly ParamRow[], overrides: Readonly<Record<string, ParamValue>> = {}): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {};
  for (const r of rows) out[r.key] = overrides[r.key] ?? r.value;
  return out;
}

// ---------------------------------------------------------------- the run plan

export type RunMode = "ask" | "defaults";

export interface RunPlan {
  /** The preselected data source (null = none can run it). */
  source: ConnLite | null;
  candidates: ConnLite[];
  /** The prompt is needed (else run at once with `values`). */
  prompt: boolean;
  why: "" | "no-source" | "invalid" | "asks";
}

/**
 * Whether a run can start without a prompt. `rows` are the parameters of the preselected source's dialect.
 *  - ↵ (mode "ask") asks when the query is saved with "Ask for values on every run" and has parameters,
 *  - ⌘↵ (mode "defaults") never asks for the sake of asking,
 *  - both ask when a value can't be used, and when no data source is preselected but several could run it.
 */
export function planRun(q: SavedQuery, conns: readonly ConnLite[], currentId: string | null, rows: readonly ParamRow[], mode: RunMode): RunPlan {
  const candidates = candidateSources(q.scope, conns);
  const source = defaultSource(q.scope, conns, currentId, q.lastRun?.connId ?? null);
  if (!source) return { source, candidates, prompt: true, why: "no-source" };
  if (firstInvalid(rows, {})) return { source, candidates, prompt: true, why: "invalid" };
  if (mode === "ask" && q.ask && rows.length > 0) return { source, candidates, prompt: true, why: "asks" };
  return { source, candidates, prompt: false, why: "" };
}

// ---------------------------------------------------------------- charts

/** "Load all" for a chart runs the result's statement again: only when it is one read-only SELECT (the paging rule). */
export function canReloadForChart(sql: string, driver: Driver): boolean {
  return isPageable(driver, sql);
}
