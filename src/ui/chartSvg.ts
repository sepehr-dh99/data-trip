// Quick charts (v0.25, board AE): a ChartLayout as an SVG document. The same markup is shown on screen and written
// by Copy chart as SVG / PNG, so what is copied is what is seen. No dependencies; every text from the data is
// escaped (a category named `</text><script>` is only text). Pure (no DOM).
import type { ChartLayout, Label, Mark, Size } from "./chartModel";

export type ChartBg = "dark" | "light" | "none";

export interface ChartTheme {
  /** Page color behind the chart ("" = transparent). */
  bg: string;
  /** Series colors. */
  pal: string[];
  grey: string;
  ink: string;
  text: string;
  muted: string;
  axis: string;
  grid: string;
  base: string;
  /** The ring around dots and slices (the panel color). */
  ring: string;
}

const DARK: ChartTheme = { bg: "#18171d", pal: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b"], grey: "#6e6e76", ink: "#f2f2f5", text: "#e8e8ec", muted: "#9a9aa2", axis: "#9a9aa2", grid: "rgba(255,255,255,.07)", base: "rgba(255,255,255,.22)", ring: "#18171d" };
/** The light steps of the same palette (docs and slides). */
const LIGHT: ChartTheme = { bg: "#ffffff", pal: ["#1f6fc9", "#c4500f", "#008a73", "#a56d00", "#c2306f"], grey: "#9a9aa2", ink: "#16161a", text: "#26262c", muted: "#6a6a72", axis: "#6a6a72", grid: "rgba(0,0,0,.08)", base: "rgba(0,0,0,.28)", ring: "#ffffff" };

export function chartTheme(bg: ChartBg): ChartTheme {
  if (bg === "light") return LIGHT;
  // "None": transparent, text stays light (for dark slides)
  return bg === "none" ? { ...DARK, bg: "" } : DARK;
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;"));
}

/** Palette index → color (-1 grey, -2 none, -3 ink). */
export function paint(t: ChartTheme, i: number): string {
  if (i === -1) return t.grey;
  if (i === -2) return "none";
  if (i === -3) return t.ink;
  return t.pal[i % t.pal.length];
}

function mark(t: ChartTheme, m: Mark): string {
  if (!m.d) return "";
  const stroke = m.stroke === "ring" ? t.ring : paint(t, m.stroke);
  const fill = paint(t, m.fill);
  const dots = m.dots ? ' stroke-linecap="round"' : "";
  return `<path d="${m.d}" fill="${fill}" fill-opacity="${m.fillOpacity}" stroke="${stroke}" stroke-width="${m.strokeWidth}" stroke-linejoin="round"${dots}/>`;
}

function label(t: ChartTheme, l: Label): string {
  const fill = l.role === "axis" ? t.axis : l.role === "muted" ? t.muted : l.role === "grey" ? t.grey : l.role === "title" ? t.ink : l.role === "slice" ? paint(t, l.color ?? 0) : l.role === "cat" ? t.text : t.text;
  const fill2 = l.color !== undefined && l.role === "muted" ? paint(t, l.color) : fill;
  return `<text x="${l.x}" y="${l.y}" text-anchor="${l.anchor}" font-size="${l.size}" font-weight="${l.weight}" fill="${fill2}">${esc(l.t)}</text>`;
}

/** The chart's drawing (no wrapper): grid, marks, labels. `number` charts are drawn too. */
export function chartInner(l: ChartLayout, t: ChartTheme): string {
  const parts: string[] = [];
  if (l.grid) parts.push(`<path d="${l.grid}" stroke="${t.grid}" stroke-width="1" fill="none"/>`);
  if (l.base) parts.push(`<path d="${l.base}" stroke="${t.base}" stroke-width="1" fill="none"/>`);
  for (const m of l.marks) parts.push(mark(t, m));
  for (const x of l.labels) parts.push(label(t, x));
  if (l.number) {
    const { w, h } = l.size;
    const cx = w / 2;
    const cy = h / 2;
    parts.push(
      `<text x="${cx}" y="${cy - 34}" text-anchor="middle" font-size="12.5" fill="${t.muted}">${esc(l.number.label)}</text>`,
      `<text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="46" font-weight="600" fill="${t.ink}">${esc(l.number.value)}</text>`,
      `<text x="${cx}" y="${cy + 40}" text-anchor="middle" font-size="12" fill="${t.muted}">${esc(l.number.sub)}</text>`,
    );
  }
  return parts.join("");
}

export interface SvgOptions {
  title: string;
  subtitle: string;
  bg: ChartBg;
  /** Draw the title, subtitle and legend above the chart (exports) — on screen the view has its own header. */
  header: boolean;
}

const FONT = "Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** A complete, standalone SVG document. */
export function chartDocument(l: ChartLayout, o: SvgOptions): { svg: string; width: number; height: number } {
  const t = chartTheme(o.bg);
  const pad = o.header ? 20 : 0;
  const head = o.header ? 58 + (l.legend.length ? 22 : 0) : 0;
  const { w, h } = l.size;
  const width = w + pad * 2;
  const height = h + head + pad * 2;
  const legend = o.header
    ? l.legend
        .map((e, i) => {
          const x = pad + i * 130;
          return `<rect x="${x}" y="${pad + 62}" width="10" height="10" rx="3" fill="${paint(t, e.color)}"/><text x="${x + 16}" y="${pad + 71}" font-size="11.5" fill="${t.text}">${esc(e.name.length > 16 ? e.name.slice(0, 15) + "…" : e.name)}</text>`;
        })
        .join("")
    : "";
  const header = o.header ? `<text x="${pad}" y="${pad + 16}" font-size="15" font-weight="600" fill="${t.ink}">${esc(o.title)}</text><text x="${pad}" y="${pad + 36}" font-size="11.5" fill="${t.muted}">${esc(o.subtitle)}</text>${legend}` : "";
  const bg = t.bg ? `<rect width="${width}" height="${height}" fill="${t.bg}"/>` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${esc(FONT)}" role="img" aria-label="${esc(o.title)}">${bg}${header}<g transform="translate(${pad} ${pad + head})">${chartInner(l, t)}</g></svg>`;
  return { svg, width, height };
}

/** The chart on screen: the same drawing in a plain `<svg>` that fills its box. */
export function chartScreenSvg(l: ChartLayout, title: string): string {
  const { w, h } = l.size;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="${esc(FONT)}" role="img" aria-label="${esc(title)}" class="qc-svg">${chartInner(l, chartTheme("dark"))}</svg>`;
}

/** PNG pixel size for a given scale, kept inside what canvases can draw. */
export function pngScale(size: Size, want = 2): number {
  return Math.min(want, 16000 / size.w, 16000 / size.h, Math.sqrt(120e6 / (size.w * size.h)));
}
