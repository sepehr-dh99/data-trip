// ERD diagram (v0.24, board Z): the drawn diagram as a standalone SVG document (Export › SVG, and the source of
// the PNG export, which rasterizes it). What you see, without toolbar, legend and minimap: frames, lines with
// their crow's-foot marks, cards with markers, names and types. Text uses the system UI / monospace fonts
// (nothing is embedded). No DOM; tests: scripts/test-erd.mjs.
import type { EdgeGeom } from "./erdGeom";
import { CARD_W, HEAD_H, ROW_H } from "./erdGeom";

export interface SvgRow {
  /** PK / UQ / IX marker ("" = none). */
  k1: string;
  /** FK marker ("" = none). */
  k2: string;
  name: string;
  type: string;
  nullable: boolean;
}

export interface SvgCard {
  x: number;
  y: number;
  h: number;
  prefix: string;
  name: string;
  /** Schema color (null = color by schema off). */
  color: string | null;
  rows: SvgRow[];
  /** "+ 4 more columns" (keys only). */
  note: string;
  /** "6 cols" on collapsed / names-only cards. */
  meta: string;
}

export interface SvgFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  color: string | null;
}

export interface SvgOpts {
  transparent: boolean;
  /** Margin around the content. */
  pad?: number;
}

const FONT = "Inter, -apple-system, 'Segoe UI', system-ui, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const K1_COLOR: Record<string, string> = { PK: "#ffc56b", UQ: "#d9a6ff", IX: "#8e8e96" };

export const xml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Cuts text to about `px` wide (`cw` px per character), with an ellipsis. */
export function fit(s: string, px: number, cw: number): string {
  const n = Math.max(1, Math.floor(px / cw));
  return s.length > n ? s.slice(0, Math.max(1, n - 1)) + "…" : s;
}

/** The SVG document and its size (content bounds + margin). */
export function diagramSvg(cards: SvgCard[], edges: { geom: EdgeGeom }[], frames: SvgFrame[], o: SvgOpts): { svg: string; width: number; height: number } {
  const pad = o.pad ?? 40;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of cards) {
    x0 = Math.min(x0, c.x);
    y0 = Math.min(y0, c.y);
    x1 = Math.max(x1, c.x + CARD_W);
    y1 = Math.max(y1, c.y + c.h);
  }
  for (const f of frames) {
    x0 = Math.min(x0, f.x);
    y0 = Math.min(y0, f.y - 22);
    x1 = Math.max(x1, f.x + f.w);
    y1 = Math.max(y1, f.y + f.h);
  }
  if (!Number.isFinite(x0)) {
    x0 = y0 = 0;
    x1 = y1 = 100;
  }
  const ox = pad - x0;
  const oy = pad - y0;
  const width = Math.ceil(x1 - x0 + pad * 2);
  const height = Math.ceil(y1 - y0 + pad * 2);
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${xml(FONT)}">`);
  if (!o.transparent) out.push(`<rect width="${width}" height="${height}" fill="#141418"/>`);
  out.push(`<g transform="translate(${ox} ${oy})">`);
  for (const f of frames) {
    const c = f.color;
    out.push(
      `<rect x="${f.x}" y="${f.y}" width="${f.w}" height="${f.h}" rx="18" fill="${c ?? "#ffffff"}" fill-opacity="${c ? 0.06 : 0.025}" stroke="${c ?? "#ffffff"}" stroke-opacity="${c ? 0.3 : 0.1}"/>`,
      `<text x="${f.x + 12}" y="${f.y - 8}" font-size="12" font-weight="600" fill="${c ?? "#a6a6ae"}">${xml(f.label)}</text>`,
    );
  }
  for (const e of edges) {
    const g = e.geom;
    out.push(`<path d="${g.d}" fill="none" stroke="#c8c8d7" stroke-opacity="0.55" stroke-width="1.3"/>`);
    out.push(`<path d="${g.marks}" fill="none" stroke="#c8c8d7" stroke-opacity="0.8" stroke-width="1.5" stroke-linecap="round"/>`);
    for (const [cx, cy] of g.circles) out.push(`<circle cx="${cx}" cy="${cy}" r="3.2" fill="#1c1b22" stroke="#c8c8d7" stroke-opacity="0.8" stroke-width="1.5"/>`);
  }
  for (const c of cards) {
    const head = c.color ?? "#8e8e96";
    out.push(`<g transform="translate(${c.x} ${c.y})">`);
    out.push(`<rect width="${CARD_W}" height="${c.h}" rx="10" fill="#222128" stroke="#ffffff" stroke-opacity="0.1"/>`);
    out.push(`<path d="M0 10a10 10 0 0 1 10-10h${CARD_W - 20}a10 10 0 0 1 10 10v${HEAD_H - 10}h-${CARD_W}z" fill="${c.color ?? "#2c2b34"}" fill-opacity="${c.color ? 0.16 : 1}"/>`);
    if (c.color) out.push(`<rect x="0" y="4" width="3" height="${HEAD_H - 8}" fill="${c.color}"/>`);
    const meta = c.meta ? `<tspan fill="#6e6e76" font-weight="400" font-size="10.5"> ${xml(c.meta)}</tspan>` : "";
    const title = fit(c.prefix + c.name, CARD_W - 44 - (c.meta ? c.meta.length * 6 : 0), 7);
    const cut = title.length < c.prefix.length ? 0 : c.prefix.length;
    out.push(
      `<text x="24" y="18" font-size="12" font-weight="600" fill="#f2f2f5"><tspan fill="#8e8e96" font-weight="400">${xml(title.slice(0, cut))}</tspan>${xml(title.slice(cut))}${meta}</text>`,
      `<text x="9" y="18" font-size="11" fill="${head}">▦</text>`,
    );
    c.rows.forEach((r, i) => {
      const y = HEAD_H + i * ROW_H + 13;
      const type = fit(r.type + (r.nullable ? "?" : ""), 70, 6.2);
      out.push(
        `<text y="${y}" font-family="${xml(MONO)}" font-size="11">` +
          (r.k1 ? `<tspan x="6" font-size="8.5" font-weight="700" fill="${K1_COLOR[r.k1] ?? "#8e8e96"}">${r.k1}</tspan>` : "") +
          (r.k2 ? `<tspan x="23" font-size="8.5" font-weight="700" fill="#8fb4ff">${r.k2}</tspan>` : "") +
          `<tspan x="40" fill="${r.nullable ? "#a6a6ae" : "#e8e8ec"}">${xml(fit(r.name, CARD_W - 48 - type.length * 6.2, 6.6))}</tspan>` +
          `<tspan x="${CARD_W - 8}" text-anchor="end" font-size="10.5" fill="#6e6e76">${xml(type)}</tspan></text>`,
      );
    });
    if (c.note) out.push(`<text x="27" y="${HEAD_H + c.rows.length * ROW_H + 13}" font-size="10.5" fill="#6e6e76">${xml(c.note)}</text>`);
    out.push("</g>");
  }
  out.push("</g></svg>");
  return { svg: out.join("\n") + "\n", width, height };
}
