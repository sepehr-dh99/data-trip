// v0.21: results under statements (board Y, scene "Results under statements") — pure logic, no DOM and no
// CodeMirror: where a statement's inline result block goes, how blocks follow edits (relocation, fade on edit,
// removal when the statement is gone), and the texts of a block (title, meta, footer). editor.ts draws the blocks
// as CodeMirror block widgets, inlineView.ts builds their DOM, console.ts ties them to the result tabs.
// Node tests: scripts/test-inline-results.mjs.

/** Where a console shows its results: the result panel (as before v0.21) or a block under each statement. */
export type ResultsMode = "panel" | "under";

export const RESULTS_MODES: readonly ResultsMode[] = ["panel", "under"];

/** Settings › Console › "Rows shown inline" choices. */
export const INLINE_ROW_CHOICES: readonly number[] = [5, 10, 20, 50];
export const DEFAULT_INLINE_ROWS = 10;

export function parseResultsMode(v: unknown): ResultsMode | null {
  return v === "panel" || v === "under" ? v : null;
}

/** A statement of the editor: [from, to) and its text (as the splitter / run gutter reports it). */
export interface StmtSpan {
  from: number;
  to: number;
  text: string;
  /** First token that is not a comment (a leading comment alone does not make a range belong to the statement). */
  content?: number;
}

/** An inline block's anchor: the statement it belongs to (document offsets), the text that ran, faded or not. */
export interface InlineAnchor {
  key: number;
  from: number;
  to: number;
  /** The statement text when it was run (compared, whitespace-insensitively, after edits). */
  sql: string;
  /** The statement was edited since it ran: the block is faded until it runs again. */
  stale: boolean;
}

/** A changed range of a transaction, in the coordinates of the document before the change. */
export interface ChangedRange {
  fromA: number;
  toA: number;
}

/** Maps a position of the old document into the new one (CodeMirror's `ChangeDesc.mapPos`). */
export type MapPos = (pos: number, assoc: -1 | 1) => number;

/** Whitespace-insensitive form of a statement (reformatting alone does not fade a block). */
export function normSql(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Did an edit touch [from, to] (the statement itself, its first or last character included)? */
export function touches(changes: readonly ChangedRange[], from: number, to: number): boolean {
  for (const c of changes) if (c.fromA <= to && c.toA >= from) return true;
  return false;
}

/**
 * The statement a mapped anchor [from, to] belongs to now: the first whose code (from its first token that is not a
 * comment) overlaps the range; -1 when none does (deleted, commented out — the text is then only a leading comment of
 * the next statement). `stmts` are sorted and do not overlap.
 */
export function statementFor(stmts: readonly StmtSpan[], from: number, to: number): number {
  // binary search: first statement ending at or after `from`
  let lo = 0;
  let hi = stmts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (stmts[mid].to < from) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < stmts.length; i++) {
    const s = stmts[i];
    if (s.from > to) break;
    if (s.to >= from && (s.content ?? s.from) <= to) return i;
  }
  return -1;
}

/**
 * Follows the anchors through an edit. Each anchor is mapped (start forward, end backward, so text typed right before
 * or after a statement stays outside) and then snapped to the statement it now belongs to:
 * - nothing left of it (the range collapsed: deleted or replaced as a whole), or no statement there any more
 *   (deleted, commented out) → the anchor is dropped (its block disappears);
 * - otherwise it takes that statement's range, and is stale when the statement's text differs from what ran
 *   (whitespace ignored; undoing the edit makes it fresh again).
 * Anchors the edit did not touch and whose statement did not change keep their object (cheap equality checks).
 */
export function relocateAnchors<T extends InlineAnchor>(anchors: readonly T[], stmts: readonly StmtSpan[], changes: readonly ChangedRange[], map: MapPos): T[] {
  const out: T[] = [];
  for (const a of anchors) {
    const from = map(a.from, 1);
    const to = map(a.to, -1);
    if (to <= from && a.to > a.from) continue;
    const i = statementFor(stmts, from, Math.max(from, to));
    if (i < 0) continue;
    const s = stmts[i];
    const touched = touches(changes, a.from, a.to);
    if (!touched && s.from === from && s.to === to) {
      out.push(from === a.from && to === a.to ? a : { ...a, from, to });
      continue;
    }
    const stale = normSql(s.text) !== normSql(a.sql);
    if (s.from === a.from && s.to === a.to && stale === a.stale) out.push(a);
    else out.push({ ...a, from: s.from, to: s.to, stale });
  }
  return out;
}

/**
 * The existing anchor of the statement [from, to] (re-running a statement replaces its block): the one with exactly
 * that range, else the first overlapping it; null when there is none.
 */
export function findAnchor(anchors: readonly InlineAnchor[], from: number, to: number): InlineAnchor | null {
  let hit: InlineAnchor | null = null;
  for (const a of anchors) {
    if (a.from === from && a.to === to) return a;
    if (!hit && a.from < to && a.to > from) hit = a;
  }
  return hit;
}

/**
 * Where the blocks go: after the last line of their statement (`lineEndAt(pos)` = end of the line holding `pos`),
 * sorted by position, then by statement start (statements sharing a line keep their order).
 */
export function blockPositions(anchors: readonly InlineAnchor[], lineEndAt: (pos: number) => number): { key: number; pos: number }[] {
  return anchors
    .map((a) => ({ key: a.key, pos: lineEndAt(a.to), from: a.from }))
    .sort((x, y) => x.pos - y.pos || x.from - y.from)
    .map(({ key, pos }) => ({ key, pos }));
}

// ---------------------------------------------------------------- texts

const n = (v: number): string => v.toLocaleString("en-US");
const rowsWord = (v: number): string => (v === 1 ? "row" : "rows");

/** "14 ms" / "1.24 s". */
export function fmtMs(ms: number): string {
  const v = Math.max(0, Math.round(ms));
  return v >= 1000 ? (v / 1000).toFixed(2) + " s" : v + " ms";
}

/** What the rows of a result look like for its inline block. */
export interface RowCounts {
  /** Rows in the block (the first `inlineRows` of the loaded ones). */
  shown: number;
  /** Rows the result holds (its first page when paged). */
  loaded: number;
  /** More rows exist than were loaded (row limit hit, or a next page). */
  more: boolean;
  /** Total from Count rows, when known. */
  total: number | null;
}

/** Header meta of a result with rows: "3 rows · 14 ms", "500+ rows · 1.20 s", "12,431 rows · 9 ms" (counted). */
export function rowsMeta(c: RowCounts, elapsedMs: number): string {
  const count = c.total !== null ? n(c.total) : n(c.loaded) + (c.more ? "+" : "");
  const num = c.total !== null ? c.total : c.loaded;
  return `${count} ${rowsWord(c.more && c.total === null ? 2 : num)} · ${fmtMs(elapsedMs)}`;
}

/** Footer: "All 3 rows shown" / "Showing 10 of 500+ rows — Open in results for more" / "No rows". */
export function rowsFooter(c: RowCounts): string {
  const total = c.total !== null ? c.total : c.loaded;
  if (c.loaded === 0 && !c.more && (c.total === null || c.total === 0)) return "No rows";
  if (c.shown >= total && (c.total !== null || !c.more)) return total === 1 ? "1 row shown" : `All ${n(total)} rows shown`;
  const of = n(total) + (c.total === null && c.more ? "+" : "");
  return `Showing ${n(c.shown)} of ${of} rows — Open in results for more`;
}

/** The verb of a data-changing statement ("Updated", "Inserted", "Deleted", "Merged"), null for anything else. */
export function dmlVerb(sql: string): string | null {
  const head = sql.replace(/^(?:\s+|--[^\n]*(?:\n|$)|#[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/, "");
  // WITH … UPDATE / INSERT / DELETE: the statement's own verb comes after the CTEs; look for the last top-level one
  const kw = /^([A-Za-z]+)/.exec(head)?.[1]?.toLowerCase();
  const verbs: Record<string, string> = { update: "Updated", insert: "Inserted", delete: "Deleted", merge: "Merged", replace: "Inserted", upsert: "Inserted" };
  if (kw && verbs[kw]) return verbs[kw];
  if (kw === "with") {
    const m = /\)\s*(update|insert|delete|merge)\b[^()]*$/i.exec(head.replace(/'(?:[^']|'')*'/g, "''"));
    if (m) return verbs[m[1].toLowerCase()];
  }
  return null;
}

/** Header meta of a statement without rows: "Updated 3 rows" (DML), "Done · 4 ms" otherwise. */
export function okMeta(sql: string, affected: number | null, elapsedMs: number): string {
  const verb = dmlVerb(sql);
  if (verb && affected !== null) return `${verb} ${n(affected)} ${rowsWord(affected)}`;
  return `Done · ${fmtMs(elapsedMs)}`;
}

/** Body of a statement without rows: "3 rows affected" / "Statement executed". */
export function okBody(affected: number | null): string {
  return affected !== null ? `${n(affected)} ${rowsWord(affected)} affected` : "Statement executed";
}

/** Header meta of a failed statement: "after 6 ms" (null: time unknown). */
export function errorMeta(elapsedMs: number | null): string {
  return elapsedMs === null ? "" : `after ${fmtMs(elapsedMs)}`;
}

const unquote = (s: string): string => s.replace(/^[`"[]|[`"\]]$/g, "");

/** The last part of a (possibly qualified, quoted) name: `public."Orders"` → Orders. */
function baseName(ref: string): string {
  const parts = ref.match(/"(?:[^"]|"")+"|`[^`]+`|\[[^\]]+\]|[^.\s]+/g) ?? [ref];
  return unquote(parts[parts.length - 1]).replace(/""/g, '"');
}

const NAME = String.raw`((?:(?:"(?:[^"]|"")+"|\x60[^\x60]+\x60|\[[^\]]+\]|[A-Za-z_][\w$#]*)\.){0,3}(?:"(?:[^"]|"")+"|\x60[^\x60]+\x60|\[[^\]]+\]|[A-Za-z_][\w$#]*))`;

/**
 * Title of a block: the table a SELECT reads (its first FROM table), the table a DML statement changes, the command of
 * a Redis / Kafka line ("GET"), else "Result".
 */
export function inlineTitle(sql: string, lineBased = false): string {
  if (lineBased) {
    const w = /^\s*(\S+)(?:\s+(\S+))?/.exec(sql);
    if (!w) return "Reply";
    const cmd = w[1].toUpperCase();
    return w[2] && /^(consume|produce|describe)$/i.test(w[1]) ? `${w[1].toLowerCase()} ${w[2]}` : cmd;
  }
  const code = sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:[^']|'')*'/g, "''");
  const head = /^\s*([A-Za-z]+)/.exec(code)?.[1]?.toLowerCase() ?? "";
  let m: RegExpExecArray | null = null;
  if (head === "update") m = new RegExp(String.raw`^\s*update\s+(?:only\s+)?` + NAME, "i").exec(code);
  else if (head === "insert" || head === "replace") m = new RegExp(String.raw`^\s*(?:insert|replace)\s+(?:ignore\s+)?into\s+` + NAME, "i").exec(code);
  else if (head === "delete") m = new RegExp(String.raw`^\s*delete\s+(?:from\s+)?` + NAME, "i").exec(code);
  else if (head === "select" || head === "with" || head === "table" || head === "values") {
    if (head === "table") m = new RegExp(String.raw`^\s*table\s+` + NAME, "i").exec(code);
    else {
      // the first FROM at parenthesis depth 0 of the main query (after any CTEs)
      let depth = 0;
      for (let i = 0; i < code.length; i++) {
        const ch = code[i];
        if (ch === "(") depth++;
        else if (ch === ")") depth = Math.max(0, depth - 1);
        else if (depth === 0 && (ch === "f" || ch === "F") && /^from\b/i.test(code.slice(i, i + 5)) && (i === 0 || !/[\w$]/.test(code[i - 1]))) {
          const r = new RegExp(String.raw`^from\s+` + NAME, "i").exec(code.slice(i));
          if (r) m = r;
          break;
        }
      }
    }
  }
  if (m && m[1] && !/^(select|lateral|unnest|generate_series|json_table|dual)$/i.test(baseName(m[1]))) return baseName(m[1]);
  return "Result";
}

// ---------------------------------------------------------------- cells

const NUMERIC_TYPE = /int|serial|numeric|decimal|float|double|real|number|money|bit\b/i;
const TEMPORAL_TYPE = /date|time|interval/i;
const BOOL_TYPE = /^(bool|boolean)$/i;

/** Value-color class of a column, as the main grid colors it (keys, numbers, dates, booleans, text). */
export function columnKind(name: string, typeName: string): "num" | "date" | "bool" | "key" | "text" {
  if (/^(id|uuid|guid|pk)$|(_|^)(id|uuid|guid|key)$|[a-z]Id$/.test(name)) return "key";
  if (BOOL_TYPE.test(typeName)) return "bool";
  if (NUMERIC_TYPE.test(typeName)) return "num";
  if (TEMPORAL_TYPE.test(typeName)) return "date";
  return "text";
}

/** Right-aligned (numeric) column. */
export function isNumericType(typeName: string): boolean {
  return NUMERIC_TYPE.test(typeName);
}

/** A cell as the inline grid shows it: NULL text, long values cut (the cell itself ellipsizes the rest). */
export function cellLabel(v: null | boolean | number | string, nullText: string, max = 200): string {
  if (v === null) return nullText;
  const s = String(v);
  const one = s.length > max ? s.slice(0, max) + "…" : s;
  return one.replace(/[\r\n\t]+/g, " ");
}
