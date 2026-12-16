// Board AF (explorer tree): the pure part of the explorer's tree behaviour — no DOM, no I/O, so it is unit-tested
// (scripts/test-tree.mjs). Click / key state machine, pinned (sticky) ancestor header, indent-guide run, row estimates.
// Contract: CONTRACT.md "v0.26 — explorer tree (board AF)".

/** One flattened row as far as these helpers care. */
export interface TreeRow {
  depth: number;
}

// ------------------------------------------------------------------ click / key state machine

/** What a mouse click on a row does. `none` = nothing at all (no repaint). */
export type ClickAction = "select" | "toggle" | "none";

export interface ClickCtx {
  /** The row has children (shows a chevron). */
  expandable: boolean;
  /** Tables / views: click selects only, the chevron expands (board AF "click behaviour"). */
  selectOnly: boolean;
  /** The click landed on the chevron. */
  onTwisty: boolean;
  /** MouseEvent.detail: 1 = first click, 2 = the second click of a double-click… */
  detail: number;
}

/**
 * Containers (data sources, databases, schemas, folders, group headers) keep click-to-toggle; the second click of a
 * double-click is ignored, so a double-click never bounces them. Tables and views only select on click: the chevron
 * expands, so the first click of a double-click never moves the rows under the pointer. A chevron always toggles.
 */
export function clickAction(c: ClickCtx): ClickAction {
  if (!c.expandable) return "select";
  if (c.onTwisty) return "toggle";
  if (c.selectOnly) return "select";
  return c.detail > 1 ? "none" : "toggle";
}

export type NavKey = "ArrowDown" | "ArrowUp" | "ArrowRight" | "ArrowLeft" | "Enter";

export type NavCmd =
  | { cmd: "select"; idx: number }
  | { cmd: "toggle" }
  /** ↵: open the row (tables: open data; keys / topics: open them; containers toggle). */
  | { cmd: "activate" }
  | { cmd: "none" };

export interface NavCtx {
  idx: number;
  count: number;
  expandable: boolean;
  open: boolean;
  /** Index of the parent row (-1 = none) and of the first child (-1 = none). */
  parent: number;
  child: number;
}

/**
 * ↑ ↓ move the selection; → expands, on an open row selects its first child; ← collapses, on a closed (or leaf) row
 * selects the parent; ↵ activates. Expansion is never touched by ↵ on a row that has its own open action.
 */
export function navCommand(key: NavKey, c: NavCtx): NavCmd {
  switch (key) {
    case "ArrowDown":
      return { cmd: "select", idx: Math.min(c.count - 1, c.idx + 1) };
    case "ArrowUp":
      return { cmd: "select", idx: Math.max(0, c.idx - 1) };
    case "ArrowRight":
      if (c.expandable && !c.open) return { cmd: "toggle" };
      if (c.open && c.child >= 0) return { cmd: "select", idx: c.child };
      return { cmd: "none" };
    case "ArrowLeft":
      if (c.expandable && c.open) return { cmd: "toggle" };
      if (c.parent >= 0) return { cmd: "select", idx: c.parent };
      return { cmd: "none" };
    default:
      return { cmd: "activate" };
  }
}

// ------------------------------------------------------------------ tree structure

/** Parent index of every row (-1 for roots), from the depths of the flattened tree. O(n). */
export function parentIndexes(rows: readonly TreeRow[]): Int32Array {
  const out = new Int32Array(rows.length);
  const stack: number[] = [];
  for (let i = 0; i < rows.length; i++) {
    const d = rows[i].depth;
    while (stack.length > d) stack.pop();
    out[i] = d > 0 && stack.length >= d ? stack[d - 1] : -1;
    stack[d] = i;
  }
  return out;
}

/** The ancestors of row `i`, outermost first. */
export function ancestorsOf(parents: Int32Array, i: number): number[] {
  const out: number[] = [];
  for (let p = parents[i]; p >= 0; p = parents[p]) out.push(p);
  return out.reverse();
}

// ------------------------------------------------------------------ indent guides

/** The run of rows whose parent-level guide is drawn brighter: the selected row's siblings and their descendants. */
export interface GuideRun {
  /** Guide level (0 = the guide of the outermost ancestor). */
  lvl: number;
  /** First row of the run is `a + 1`, the last is `b` (a = the parent row). */
  a: number;
  b: number;
}

export function activeRun(rows: readonly TreeRow[], sel: number): GuideRun | null {
  if (sel < 0 || sel >= rows.length) return null;
  const d = rows[sel].depth;
  if (d === 0) return null;
  let a = sel;
  while (a > 0 && rows[a].depth >= d) a--;
  let b = sel;
  while (b + 1 < rows.length && rows[b + 1].depth > d - 1) b++;
  return { lvl: d - 1, a, b };
}

/** x (px, inside the indent span) of the guide of ancestor level `lvl`: the centre of that level's chevron. */
export function guideX(lvl: number, compact: boolean): number {
  if (compact) return lvl * 12 + 6;
  return lvl === 0 ? 7 : 16 + (lvl - 1) * 14 + 7;
}

// ------------------------------------------------------------------ pinned (sticky) ancestor header

/** One row of the pinned header: a real row, or the middle of a long path folded into one muted line. */
export type PinItem = { row: number } | { path: number[] };

/** At most this many rows are pinned. */
export const PIN_MAX = 3;

/** Three or fewer ancestors are pinned as they are; more → first, the middle as one path line, nearest parent. */
export function pinLayout(chain: readonly number[]): PinItem[] {
  if (chain.length <= PIN_MAX) return chain.map((row) => ({ row }));
  return [{ row: chain[0] }, { path: chain.slice(1, -1) }, { row: chain[chain.length - 1] }];
}

/**
 * The pinned header for a tree scrolled to `scrollTop` (rows of `rowH` px). The header shows the ancestors of the first
 * row that stays visible below it, so the context of what you look at is never scrolled away. `skip` rows (user
 * folders) never pin. Empty when nothing the header would show has scrolled out of view (so no header at the top).
 */
export function pinnedHeader(parents: Int32Array, count: number, scrollTop: number, rowH: number, skip: (i: number) => boolean, rowAt?: (y: number) => number): PinItem[] {
  if (count === 0 || scrollTop <= 0) return [];
  const first = Math.min(count - 1, rowAt ? rowAt(scrollTop) : Math.floor(scrollTop / rowH));
  const chainOf = (i: number): number[] => ancestorsOf(parents, i).filter((a) => !skip(a));
  let k = 0;
  let layout: PinItem[] = [];
  for (let iter = 0; iter < 4; iter++) {
    const below = Math.min(count - 1, first + k);
    const chain = chainOf(below);
    // Something must really be scrolled out: the outermost pinned ancestor is above the first visible row.
    layout = chain.length > 0 && chain[0] < first ? pinLayout(chain) : [];
    if (layout.length === k) break;
    k = layout.length;
  }
  return layout;
}

// ------------------------------------------------------------------ row offsets

/** Extra height of a separator row (see separatorRows): the line sits in the middle of it. */
export const SEP_GAP = 12;

/** Which rows get a separator line above them: every top-level folder after the first row, and the first top-level
 *  row that follows a folder's block (an ungrouped connection after a folder otherwise reads as the folder's child). */
export function separatorRows(rows: readonly (TreeRow & { folder: boolean })[]): boolean[] {
  const out = new Array<boolean>(rows.length).fill(false);
  let prevTopFolder = false;
  let seenTop = false;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.depth !== 0) continue;
    out[i] = seenTop && (r.folder || prevTopFolder);
    prevTopFolder = r.folder;
    seenTop = true;
  }
  return out;
}

/** Top offset of each of `count` rows plus the total height last; `sep(i)` rows are `gap` taller. */
export function rowTops(count: number, rowH: number, gap: number, sep: (i: number) => boolean): number[] {
  const out = new Array<number>(count + 1);
  out[0] = 0;
  for (let i = 0; i < count; i++) out[i + 1] = out[i] + rowH + (sep(i) ? gap : 0);
  return out;
}

/** The row containing offset `y` in `tops` (rowTops), clamped to [0, rows - 1]; 0 when there are no rows. */
export function rowAtOffset(tops: readonly number[], y: number): number {
  const rows = tops.length - 1;
  if (rows <= 0 || y <= 0) return 0;
  let lo = 0;
  let hi = rows - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tops[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Number of rows a header layout occupies. */
export const pinHeight = (layout: readonly PinItem[]): number => layout.length;

// ------------------------------------------------------------------ labels

/** "~83M", "~118k", "~8.4k", "~950": a muted row estimate. "" when unknown (null / negative / not a number). */
export function formatRowEstimate(rows: number | null | undefined): string {
  if (rows === null || rows === undefined || !Number.isFinite(rows) || rows < 0) return "";
  const n = Math.round(rows);
  if (n < 1000) return `~${n}`;
  const units: [number, string][] = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "k"],
  ];
  for (let i = 0; i < units.length; i++) {
    const [size, u] = units[i];
    if (n < size) continue;
    const v = n / size;
    // 999.6k reads as ~1M, not "~1000k".
    if (Math.round(v) >= 1000 && i > 0) return `~1${units[i - 1][1]}`;
    return `~${v < 10 ? String(Math.round(v * 10) / 10) : String(Math.round(v))}${u}`;
  }
  return `~${n}`;
}

/** "PostgreSQL 16.2" from a server version string; `label` (the driver's name) is used when the string has none. */
export function shortVersion(label: string, raw: string): string {
  const s = raw.trim();
  const m = s.match(/^([A-Za-z][A-Za-z ]*?)\s*v?(\d+(?:\.\d+){0,2})/);
  if (m) return `${m[1].trim()} ${m[2]}`;
  const v = s.match(/\d+(?:\.\d+){0,2}/);
  return v ? `${label} ${v[0]}` : "";
}
