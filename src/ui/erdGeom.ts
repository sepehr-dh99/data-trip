// ERD diagram (v0.24, board Z): card and line geometry shared by the live diagram (erdPane.ts) and the SVG / PNG
// export (erdSvg.ts) — card sizes, the y of a column row, and the crow's-foot lines: a bezier from the child's FK
// columns to the parent's referenced columns, a bracket for multi-column keys, a loop for self-references; the
// child end is "many" (crow's foot) or "one" (unique FK, bar) and always optional (circle), the parent end is
// "exactly one" (two bars) or "zero or one" (bar + circle, nullable FK). No DOM.
import type { ErdColumn, ErdTable } from "./erdModel";

export const CARD_W = 200;
export const HEAD_H = 28;
export const ROW_H = 18;
const PAD_B = 6;

export type ColsMode = "all" | "keys" | "names";

/** The rows a card shows, and how many columns the keys-only mode hides ("+ n more columns"). */
export function cardRows(t: ErdTable, mode: ColsMode, collapsed: boolean): { rows: ErdColumn[]; hidden: number } {
  if (collapsed || mode === "names") return { rows: [], hidden: 0 };
  if (mode === "keys") {
    const rows = t.cols.filter((c) => c.pk || c.fk || c.uq);
    return { rows, hidden: t.cols.length - rows.length };
  }
  return { rows: t.cols, hidden: 0 };
}

export function cardHeight(rows: number, hidden: number): number {
  return HEAD_H + rows * ROW_H + (hidden ? ROW_H : 0) + PAD_B;
}

/** Vertical center of a column row (index -1 = not shown: the header). */
export function rowY(top: number, index: number): number {
  return index < 0 ? top + HEAD_H / 2 : top + HEAD_H + index * ROW_H + ROW_H / 2;
}

export interface EdgeGeom {
  /** The line. */
  d: string;
  /** Brackets, crow's foot and bars. */
  marks: string;
  /** Optional-end circles [cx, cy] (r = 3.2). */
  circles: [number, number][];
  /** A point on the middle of the line (tooltip anchor). */
  mx: number;
  my: number;
}

const r1 = (n: number): number => Math.round(n * 10) / 10;

/**
 * Line from the child card (top-left `a`, FK column centers `ays`) to the parent card (`b`, referenced column
 * centers `bys`).
 */
export function edgeGeom(f: { self: boolean; unique: boolean; nullable: boolean }, a: { x: number; y: number }, ays: number[], b: { x: number; y: number }, bys: number[], w = CARD_W): EdgeGeom {
  const ya = (Math.min(...ays) + Math.max(...ays)) / 2;
  const yb = (Math.min(...bys) + Math.max(...bys)) / 2;
  let xa: number;
  let xb: number;
  let sa: number;
  let sb: number;
  let ctl: number;
  if (f.self) {
    xa = a.x + w;
    xb = xa;
    sa = 1;
    sb = 1;
    ctl = 46;
  } else if (a.x + w <= b.x) {
    xa = a.x + w;
    xb = b.x;
    sa = 1;
    sb = -1;
    ctl = Math.max(24, (xb - xa) / 2);
  } else if (b.x + w <= a.x) {
    xa = a.x;
    xb = b.x + w;
    sa = -1;
    sb = 1;
    ctl = Math.max(24, (xa - xb) / 2);
  } else {
    // overlapping columns: both ends leave on the left
    xa = a.x;
    xb = b.x;
    sa = -1;
    sb = -1;
    ctl = 50;
  }
  let marks = "";
  // multi-column keys: a bracket over the columns
  const bracket = (x: number, s: number, ys: number[]): number => {
    if (ys.length < 2) return x;
    marks += `M${r1(x)} ${r1(Math.min(...ys))}h${s * 5}V${r1(Math.max(...ys))}h${-s * 5}`;
    return x + s * 5;
  };
  const ax = bracket(xa, sa, ays);
  const bx = bracket(xb, sb, bys);
  const d = `M${r1(ax)} ${r1(ya)}C${r1(ax + sa * ctl)} ${r1(ya)} ${r1(bx + sb * ctl)} ${r1(yb)} ${r1(bx)} ${r1(yb)}`;
  const bar = (x: number, y: number): string => `M${r1(x)} ${r1(y - 5)}V${r1(y + 5)}`;
  const circles: [number, number][] = [];
  // child end: one (unique FK) or many (crow's foot); optional
  if (f.unique) {
    marks += bar(ax + sa * 7, ya);
    circles.push([r1(ax + sa * 14), r1(ya)]);
  } else {
    const p = ax + sa * 12;
    marks += `M${r1(p)} ${r1(ya)}L${r1(ax)} ${r1(ya - 5.5)}M${r1(p)} ${r1(ya)}L${r1(ax)} ${r1(ya + 5.5)}`;
    circles.push([r1(ax + sa * 17), r1(ya)]);
  }
  // parent end: exactly one, or zero or one when the FK is nullable
  marks += bar(bx + sb * 6, yb);
  if (f.nullable) circles.push([r1(bx + sb * 13.5), r1(yb)]);
  else marks += bar(bx + sb * 11, yb);
  const mx = (ax + 3 * (ax + sa * ctl) + 3 * (bx + sb * ctl) + bx) / 8;
  return { d, marks, circles, mx: r1(mx), my: r1((ya + yb) / 2) };
}
