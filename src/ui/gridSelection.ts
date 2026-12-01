// v0.20: result-grid selection painting, copy text and double-click decisions (pure logic; grid.ts renders them,
// node tests in scripts/test-grid-editor.mjs).
//
// The selection is one rectangle (anchor → head, in display rows × columns). What is painted is exactly that
// rectangle: a cell range tints only its cells (and dims up the row numbers of its rows); only a selection that spans
// every column — row numbers clicked, ⌘A, or a range dragged across all columns — paints whole rows.
import type { Cell } from "../types";

export interface GridPos {
  r: number;
  c: number;
}

export interface SelRect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

export function selRect(anchor: GridPos | null, head: GridPos | null): SelRect | null {
  if (!anchor || !head) return null;
  return {
    r0: Math.min(anchor.r, head.r),
    r1: Math.max(anchor.r, head.r),
    c0: Math.min(anchor.c, head.c),
    c1: Math.max(anchor.c, head.c),
  };
}

/**
 * Arrow / Tab / Page / Home / End keys: the head moves by (dr, dc), clamped to the grid; `extend` (Shift) keeps the
 * anchor (a range grows / shrinks from it), otherwise the selection collapses onto the new head.
 */
export function moveSelection(anchor: GridPos | null, head: GridPos | null, dr: number, dc: number, extend: boolean, nrows: number, ncols: number): { anchor: GridPos; head: GridPos } {
  const base = head ?? { r: 0, c: 0 };
  const nh = {
    r: Math.max(0, Math.min(nrows - 1, base.r + dr)),
    c: Math.max(0, Math.min(ncols - 1, base.c + dc)),
  };
  return { anchor: extend && anchor ? anchor : nh, head: nh };
}

/** Every column of the result is selected (row-number selection, ⌘A, a range across all columns). */
export function spansAllColumns(sel: SelRect | null, ncols: number): boolean {
  return !!sel && ncols > 0 && sel.c0 <= 0 && sel.c1 >= ncols - 1;
}

export interface RowPaint {
  /** Whole-row band (`.g-row.rowsel`) — only when every column is selected. */
  band: boolean;
  /** First / last row of the band (rounded corners). */
  top: boolean;
  bottom: boolean;
  /** The row holds selected cells but not all of them: only the row number is marked (`.g-row.rowhint`). */
  hint: boolean;
}

const NO_ROW: RowPaint = { band: false, top: false, bottom: false, hint: false };

/** How display row `i` is painted for the selection `sel` of a grid with `ncols` columns. */
export function rowPaint(sel: SelRect | null, i: number, ncols: number): RowPaint {
  if (!sel || i < sel.r0 || i > sel.r1) return NO_ROW;
  if (spansAllColumns(sel, ncols)) return { band: true, top: i === sel.r0, bottom: i === sel.r1, hint: false };
  return { band: false, top: false, bottom: false, hint: true };
}

/**
 * How cell (display row `i`, column `c`) is painted: `sel` = range tint (cells of a multi-cell selection that is not a
 * whole-row band — the band already tints them), `cur` = the head cell's ring.
 */
export function cellPaint(sel: SelRect | null, head: GridPos | null, i: number, c: number, ncols: number): { sel: boolean; cur: boolean } {
  if (!sel || i < sel.r0 || i > sel.r1 || c < sel.c0 || c > sel.c1) return { sel: false, cur: false };
  const multi = sel.r0 !== sel.r1 || sel.c0 !== sel.c1;
  return { sel: multi && !spansAllColumns(sel, ncols), cur: !!head && head.r === i && head.c === c };
}

/** The `.g-row` class list for a row (base flags + selection paint). */
export function rowClass(isNew: boolean, isDel: boolean, p: RowPaint): string {
  return (
    "g-row" +
    (isNew ? " new" : "") +
    (isDel ? " del" : "") +
    (p.band ? " rowsel" + (p.top ? " r0" : "") + (p.bottom ? " r1" : "") : "") +
    (p.hint ? " rowhint" : "")
  );
}

/** Tab-separated text of the selected cells (rows in display order, the selected columns only), as Copy puts it. */
export function selectionTsv(sel: SelRect, columns: readonly string[], cell: (displayRow: number, c: number) => Cell, withHeader: boolean): string {
  const q = (s: string): string => (/[\t\n\r"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
  const lines: string[] = [];
  if (withHeader) {
    const hd: string[] = [];
    for (let c = sel.c0; c <= sel.c1; c++) hd.push(q(columns[c]));
    lines.push(hd.join("\t"));
  }
  for (let r = sel.r0; r <= sel.r1; r++) {
    const out: string[] = [];
    for (let c = sel.c0; c <= sel.c1; c++) {
      const v = cell(r, c);
      out.push(v === null ? "" : q(String(v)));
    }
    lines.push(out.join("\t"));
  }
  return lines.join("\n");
}

/**
 * v0.20: what the second press of a double-click on a cell does. Decided on the press itself (`mousedown` with
 * `detail` 2) instead of waiting for `dblclick`: the browser only sends `dblclick` when it can pair the presses with
 * the same node, which a grid re-render between them used to break.
 * - "none": not a cell (row number, outside the rows) or not the second press;
 * - "viewer": long / JSON / binary value → the value viewer (also on read-only results);
 * - "edit": start the inline editor (a read-only result shows its reason instead, as before).
 */
export function doubleClickAction(clickCount: number, pos: GridPos | null, wantsViewer: boolean): "none" | "viewer" | "edit" {
  if (clickCount !== 2 || !pos || pos.c < 0 || pos.r < 0) return "none";
  return wantsViewer ? "viewer" : "edit";
}

/**
 * v0.20: row elements for the visible window [first, last] — the rows already shown keep their element (a selection
 * change, an edit or a refresh never moves a row to another element, so the cell under the pointer stays the same
 * node between the two presses of a double-click); rows leaving the window free theirs, new rows take freed / pooled
 * ones. Returns the display rows to release and those that need an element.
 */
export function windowDiff(active: Iterable<number>, first: number, last: number): { release: number[]; need: number[] } {
  const release: number[] = [];
  const have = new Set<number>();
  for (const i of active) {
    if (i < first || i > last) release.push(i);
    else have.add(i);
  }
  const need: number[] = [];
  for (let i = first; i <= last; i++) if (!have.has(i)) need.push(i);
  return { release, need };
}
