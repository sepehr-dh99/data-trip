// Quick charts (v0.25, board AE): the Chart view of a result — loaded lazily from the grid's "Chart" button (and when
// a saved query that has a chart runs). A settings panel at the right (type with the automatic suggestion, X / Y /
// series, aggregation, date bucket, sort, top N, NULL handling), the chart in the middle (hand-written SVG, hover
// tooltips), and a floating toolbar (row count, Grid | Chart, Copy ▾ PNG / SVG / data, Export…, Save chart). All the
// maths is in chartModel.ts / chartSvg.ts; this file is the DOM around it.
import type { Cell, ColumnMeta, Driver } from "../types";
import { CHART_AGGS } from "./chartConfig";
import type { ChartAgg, ChartBucket, ChartConfig, ChartNulls, ChartSort, ChartType } from "./chartConfig";
import { autoNote, chartData, chartDataTsv, chartTitle, layoutChart, resolveChart, typeProblem, fmtNum, LOAD_ALL_CAP } from "./chartModel";
import type { ChartData, ChartLayout, Hit, Resolved } from "./chartModel";
import { copyPng, copySvg, pngHint, saveImage, withToast } from "./chartExport";
import type { ChartImageSource } from "./chartExport";
import { chartScreenSvg, paint, chartTheme } from "./chartSvg";
import type { ChartBg } from "./chartSvg";
import { clear, copyText, errMsg, h } from "./dom";
import { fileStem } from "./savedModel";
import { canReloadForChart } from "./savedRules";
import { toast } from "./toast";
import "../styles/saved.css";

export interface ChartSource {
  columns: ColumnMeta[];
  rows: Cell[][];
  truncated: boolean;
  /** Row count of the whole result when known. */
  total: number | null;
  elapsedMs: number;
}

/** What the chart needs from the console that owns the result. */
export interface ChartHost {
  source(): ChartSource;
  /** "Payment Production · ran 14:06". */
  subtitle(): string;
  /** The statement and dialect "Load all" would run again; null when it can't (cross-source, Redis, Kafka). */
  reloadable(): { sql: string; driver: Driver } | null;
  /** Loads up to `cap` rows; null when it could not. */
  loadAll(cap: number): Promise<ChartSource | null>;
  showGrid(): void;
  exportResult(): void;
  /** The saved query this result came from, if any. */
  saved(): { id: string; name: string } | null;
  /** Stores the chart with the saved query (or opens Save query with the chart attached); true when it was stored. */
  saveChart(cfg: ChartConfig): Promise<boolean>;
  /** The settings changed (the console remembers them while the result lives). */
  changed(cfg: ChartConfig | null): void;
}

const TYPES: { t: ChartType; label: string; svg: string }[] = [
  { t: "bar", label: "Bar", svg: '<path d="M5 20V11M11 20V5M17 20v-6M3 20h18"/>' },
  { t: "line", label: "Line", svg: '<path d="M3 17l5-6 4 3 6-8 3 3"/>' },
  { t: "area", label: "Area", svg: '<path d="M3 20v-6l5-5 4 3 8-7v15z" fill="currentColor" fill-opacity=".35"/>' },
  { t: "pie", label: "Pie", svg: '<circle cx="12" cy="12" r="8"/><path d="M12 4v8h8"/>' },
  { t: "scatter", label: "Scatter", svg: '<circle cx="6" cy="16" r="1.8" fill="currentColor"/><circle cx="10" cy="11" r="1.8" fill="currentColor"/><circle cx="15" cy="13" r="1.8" fill="currentColor"/><circle cx="18" cy="6" r="1.8" fill="currentColor"/>' },
  { t: "number", label: "Number", svg: '<path d="M9 4L7 20M17 4l-2 16M4 9h16M3 15h16"/>' },
];
const SVGNS = "http://www.w3.org/2000/svg";

function seg<T extends string | number>(label: string, opts: [T, string][], cur: T, on: (v: T) => void): HTMLElement {
  return h(
    "div",
    { class: "seg qc-seg", role: "radiogroup", "aria-label": label },
    opts.map(([v, text]) =>
      h("button", { class: "seg-btn" + (v === cur ? " on" : ""), type: "button", role: "radio", "aria-checked": String(v === cur), onclick: () => on(v) }, text),
    ),
  );
}

export class ChartPane {
  readonly el: HTMLElement;
  private cfg: ChartConfig;
  private src: ChartSource;
  private data: ChartData;
  private res!: Resolved;
  private lay: ChartLayout | null = null;
  private bg: ChartBg = "dark";
  private hover = -1;
  private busy = false;
  private savedNow = false;
  private plot = h("div", { class: "qc-plot" });
  private head = h("div", { class: "qc-head" });
  private banner = h("div", { class: "qc-banner", hidden: true });
  private legend = h("div", { class: "qc-legend" });
  private side = h("aside", { class: "qc-side", "aria-label": "Chart settings" });
  private bar = h("div", { class: "qc-bar", role: "toolbar", "aria-label": "Result" });
  private flash = h("div", { class: "qc-flash", role: "status", hidden: true });
  private tip = h("div", { class: "qc-tip", role: "tooltip", hidden: true });
  private hoverG: SVGGElement | null = null;
  private popover: HTMLElement | null = null;
  private ro: ResizeObserver | null = null;
  private raf = 0;
  private timer = 0;
  private visible = true;

  constructor(private host: ChartHost, initial: ChartConfig | null) {
    this.cfg = { ...(initial ?? {}) };
    this.src = host.source();
    this.data = this.makeData();
    const main = h("div", { class: "qc-main" }, this.head, this.banner, this.legend, this.plot, this.bar, this.flash);
    this.el = h("div", { class: "qc", role: "region", "aria-label": "Chart" }, main, this.side);
    this.plot.append(this.tip);
    this.plot.addEventListener("pointermove", (e) => this.onMove(e));
    this.plot.addEventListener("pointerleave", () => this.setHover(-1));
    this.ro = new ResizeObserver(() => {
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.draw(), 60);
    });
    this.ro.observe(this.plot);
    this.el.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.popover) {
        e.stopPropagation();
        this.closePopover();
      }
    });
    this.renderAll();
  }

  private makeData(): ChartData {
    return chartData(this.src.columns, this.src.rows, this.src.truncated, this.src.total);
  }

  config(): ChartConfig | null {
    return Object.keys(this.cfg).length ? { ...this.cfg } : null;
  }

  get isVisible(): boolean {
    return this.visible;
  }

  show(): void {
    this.visible = true;
    this.el.hidden = false;
    this.refresh();
  }

  hide(): void {
    this.visible = false;
    this.closePopover();
    this.el.hidden = true;
  }

  /** The result changed (Load more, a new page, re-run): chart the rows it has now. */
  refresh(): void {
    this.src = this.host.source();
    this.data = this.makeData();
    this.renderAll();
  }

  dispose(): void {
    this.ro?.disconnect();
    window.clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
    this.closePopover();
    this.el.remove();
  }

  // ---------------------------------------------------------------- state changes

  private set(patch: Partial<ChartConfig>, drop: (keyof ChartConfig)[] = []): void {
    const next: ChartConfig = { ...this.cfg, ...patch };
    for (const k of drop) delete next[k];
    for (const k of Object.keys(next) as (keyof ChartConfig)[]) if (next[k] === undefined) delete next[k];
    this.cfg = next;
    this.savedNow = false;
    this.hover = -1;
    this.host.changed(this.config());
    this.renderAll();
  }

  private pickType(t: ChartType): void {
    // switching to / from scatter forgets X and Y (they mean different columns); the suggested type is "auto" again
    const crossing = t === "scatter" || this.res.type === "scatter";
    const drop: (keyof ChartConfig)[] = crossing ? ["x", "y", "series"] : [];
    if (t === this.res.suggested) this.set({}, ["type", ...drop]);
    else this.set({ type: t }, drop);
  }

  // ---------------------------------------------------------------- rendering

  private renderAll(): void {
    this.res = resolveChart(this.data, this.cfg);
    this.renderHead();
    this.renderSide();
    this.renderBar();
    this.draw();
  }

  private renderHead(): void {
    clear(this.head);
    const d = this.data;
    const noNums = !d.cols.some((c) => c.kind === "num");
    this.head.append(h("span", { class: "qc-title" }, d.rows.length ? chartTitle(d, this.res) : "Chart"), h("span", { class: "qc-sub" }, this.host.subtitle()));
    this.noNums = noNums;
  }
  private noNums = false;

  private draw(): void {
    if (!this.visible) return;
    const d = this.data;
    const w = Math.max(360, Math.floor(this.plot.clientWidth || 720));
    const hgt = Math.max(220, Math.floor(this.plot.clientHeight || 330));
    clear(this.legend);
    this.hoverG = null;
    this.plot.querySelector("svg, .qc-empty")?.remove();
    if (d.rows.length === 0) {
      this.lay = null;
      this.banner.hidden = true;
      this.plot.prepend(
        h("div", { class: "qc-empty" }, h("span", { class: "qc-empty-ico", "aria-hidden": "true" }, "▁▃▅"), h("div", { class: "qc-empty-title" }, "No rows to chart"), h("div", { class: "qc-empty-sub" }, "The statement returned 0 rows. The chart settings are kept and the chart comes back when a run returns rows.")),
      );
      return;
    }
    this.lay = layoutChart(d, this.res, { w, h: hgt });
    const lay = this.lay;
    const theme = chartTheme("dark");
    for (const l of lay.legend) this.legend.append(h("span", { class: "qc-leg" }, h("span", { class: "qc-sw", style: `background:${paint(theme, l.color)}` }), l.name));
    this.plot.insertAdjacentHTML("afterbegin", chartScreenSvg(lay, this.title()));
    this.renderBanner(lay);
    this.plot.classList.toggle("busy", this.busy);
  }

  private title(): string {
    return chartTitle(this.data, this.res);
  }

  private renderBanner(lay: ChartLayout): void {
    clear(this.banner);
    const parts: (Node | string)[] = [];
    if (this.noNums) parts.push(`No numeric column in this result, so Y counts rows per ${this.res.x}. `);
    if (lay.banner) parts.push(lay.banner);
    this.banner.hidden = parts.length === 0;
    this.banner.append(...parts);
    if (this.data.truncated && this.canLoadAll() && lay.banner) {
      this.banner.append(" ", h("button", { class: "btn xs qc-loadall", type: "button", disabled: this.busy, onclick: () => void this.loadAll() }, this.busy ? "Loading…" : "Load all"));
    }
  }

  /** Only one read-only SELECT is run again (the paging rule: no writes, no side effects, no several statements). */
  private canLoadAll(): boolean {
    const r = this.host.reloadable();
    return r !== null && canReloadForChart(r.sql, r.driver);
  }

  private async loadAll(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.say(`Running… the chart updates when rows arrive`);
    this.draw();
    try {
      const next = await this.host.loadAll(LOAD_ALL_CAP);
      if (next) {
        this.src = next;
        this.data = this.makeData();
        if (next.truncated) toast(`Loaded the first ${next.rows.length.toLocaleString("en-US")} rows — the chart stops at ${LOAD_ALL_CAP.toLocaleString("en-US")}. Aggregate in SQL for more.`, "info");
      }
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      this.busy = false;
      this.say("");
      this.renderAll();
    }
  }

  private say(text: string): void {
    this.flash.hidden = text === "";
    this.flash.textContent = text;
  }

  // ---------------------------------------------------------------- hover

  private onMove(e: PointerEvent): void {
    if (!this.lay) return;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => {
      const r = this.plot.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const hits = this.lay?.hits ?? [];
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < hits.length; i++) {
        const t = hits[i];
        if (x < t.x || x > t.x + t.w || y < t.y || y > t.y + t.h) continue;
        const dd = Math.abs(t.x + t.w / 2 - x) + Math.abs(t.y + t.h / 2 - y);
        if (dd < bestD) {
          bestD = dd;
          best = i;
        }
      }
      this.setHover(best);
    });
  }

  private setHover(i: number): void {
    if (i === this.hover) return;
    this.hover = i;
    this.hoverG?.remove();
    this.hoverG = null;
    const hit: Hit | undefined = i >= 0 ? this.lay?.hits[i] : undefined;
    if (!hit || !this.lay) {
      this.tip.hidden = true;
      return;
    }
    const svg = this.plot.querySelector("svg");
    const theme = chartTheme("dark");
    if (svg && (hit.rule || hit.dots)) {
      const g = document.createElementNS(SVGNS, "g");
      g.setAttribute("pointer-events", "none");
      if (hit.rule) g.append(this.path(hit.rule, "none", "rgba(255,255,255,.35)", 1, "3 3"));
      if (hit.dots) g.append(this.path(hit.dots.d, theme.ring, paint(theme, hit.dots.color), 2));
      svg.append(g);
      this.hoverG = g;
    }
    clear(this.tip);
    this.tip.append(h("div", { class: "qc-tip-title" }, hit.tip.title));
    for (const row of hit.tip.rows) {
      this.tip.append(h("div", { class: "qc-tip-row" }, h("span", { class: "qc-sw", style: `background:${row.color === -2 ? "transparent" : paint(theme, row.color)}` }), h("span", { class: "qc-tip-name" }, row.name), h("span", { class: "spacer" }), h("span", { class: "qc-tip-v" }, row.v)));
    }
    this.tip.hidden = false;
    this.tip.style.left = Math.max(0, Math.min(hit.tip.x, this.lay.size.w - 170)) + "px";
    this.tip.style.top = Math.max(0, hit.tip.y) + "px";
  }

  private path(d: string, fill: string, stroke: string, w: number, dash?: string): SVGPathElement {
    const p = document.createElementNS(SVGNS, "path");
    p.setAttribute("d", d);
    p.setAttribute("fill", fill);
    p.setAttribute("stroke", stroke);
    p.setAttribute("stroke-width", String(w));
    if (dash) p.setAttribute("stroke-dasharray", dash);
    return p;
  }

  // ---------------------------------------------------------------- settings panel

  private renderSide(): void {
    clear(this.side);
    const { data: d, res: r } = this;
    const typeBtns = TYPES.map((t) => {
      const problem = typeProblem(d, r, t.t);
      const on = r.type === t.t;
      const ico = h("span", { class: "ico", "aria-hidden": "true" });
      ico.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${t.svg}</svg>`;
      return h(
        "button",
        { class: "qc-type" + (on ? " on" : "") + (problem ? " no" : ""), type: "button", title: problem || t.label, "aria-pressed": String(on), "aria-disabled": problem ? "true" : undefined, onclick: () => !problem && this.pickType(t.t) },
        ico,
        t.label,
        r.suggested === t.t ? h("span", { class: "qc-auto" }, "auto") : null,
      );
    });
    this.side.append(h("div", { class: "qc-field" }, h("span", { class: "qc-label" }, "Chart"), h("div", { class: "qc-types" }, typeBtns), h("span", { class: "qc-note" }, autoNote(r))));
    const nums = d.cols.filter((c) => c.kind === "num");
    const cols = (list: typeof d.cols): [string, string][] => list.map((c) => [c.name, c.name]);
    const select = (label: string, note: string, value: string, options: [string, string][], on: (v: string) => void, disabled = false): HTMLElement => {
      const sel = h("select", { class: "input qc-select", "aria-label": label, disabled, onchange: () => on(sel.value) }, options.map(([v, t]) => h("option", { value: v, selected: v === value }, t)));
      const type = d.cols.find((c) => c.name === value)?.typeName;
      return h("div", { class: "qc-field" }, h("span", { class: "qc-label" }, label, note ? h("span", { class: "qc-label-note" }, note) : null), sel, type ? h("span", { class: "qc-type-name mono" }, type) : null);
    };
    const field = (label: string, note: string, control: HTMLElement): HTMLElement => h("div", { class: "qc-field" }, h("span", { class: "qc-label" }, label, note ? h("span", { class: "qc-label-note" }, note) : null), control);
    if (r.type === "number") {
      this.side.append(select("Value", "", r.y, cols(nums), (v) => this.set({ y: v })));
    } else if (r.type === "scatter") {
      this.side.append(select("X", "numeric", r.x, cols(nums), (v) => this.set({ x: v })), select("Y", "numeric", r.y, cols(nums), (v) => this.set({ y: v })));
      const cats = d.cols.filter((c) => c.kind === "cat");
      this.side.append(select("Color by", "≤ 5 values", r.series || "-", [["-", "none"], ...cols(cats)], (v) => this.set({ series: v })));
    } else {
      const xs = r.type === "bar" || r.type === "pie" ? d.cols.filter((c) => c.kind !== "num") : d.cols;
      const isDate = r.xCol?.kind === "date";
      this.side.append(select("X", isDate ? "date" : "category", r.x, cols(xs), (v) => this.set({ x: v })));
      if (isDate) this.side.append(field("Bucket", "auto = day, week or month by span", seg<ChartBucket>("Date bucket", [["auto", "Auto"], ["day", "Day"], ["week", "Week"], ["month", "Month"]], r.bucket, (v) => this.set({ bucket: v }))));
      this.side.append(
        nums.length
          ? select("Y", "combined per X with", r.y, cols(nums), (v) => this.set({ y: v }))
          : field("Y", "no numeric column → count", h("span", { class: "qc-pick-static mono" }, "count(*)")),
      );
      if (nums.length) this.side.append(field("Combine with", "", seg<ChartAgg>("Aggregation", CHART_AGGS.map((a): [ChartAgg, string] => [a, a === "avg" ? "Avg" : a[0].toUpperCase() + a.slice(1)]), r.agg, (v) => this.set({ agg: v }))));
      if (r.type !== "pie") {
        const others = d.cols.filter((c) => c.kind === "cat" && c.name !== r.x);
        this.side.append(select(r.type === "line" ? "Series" : "Stack by", others.length ? "" : "no other text column", r.series || "-", [["-", "none"], ...cols(others)], (v) => this.set({ series: v }), others.length === 0));
      }
      if (!isDate) {
        this.side.append(field("Sort", "", seg<ChartSort>("Sort", [["desc", "Largest first"], ["asc", "Smallest"], ["x", "A–Z"]], r.sort, (v) => this.set({ sort: v }))));
        this.side.append(field("Show", r.type === "pie" ? "pie: at most 5 + Others" : "", seg<number>("Show", [[5, "Top 5"], [8, "Top 8"], [0, "All"]], r.top, (v) => this.set({ top: v }))));
      }
      this.side.append(field("NULL values", "", seg<ChartNulls>("NULL values", [["show", "As (null)"], ["skip", "Skip"]], r.nulls, (v) => this.set({ nulls: v }))));
    }
  }

  // ---------------------------------------------------------------- toolbar

  private image(): ChartImageSource | null {
    if (!this.lay) return null;
    return { layout: this.lay, title: this.title(), subtitle: this.host.subtitle(), bg: this.bg, base: fileStem(this.host.saved()?.name ?? this.title()) };
  }

  private renderBar(): void {
    clear(this.bar);
    const n = this.data.rows.length;
    const total = this.data.total;
    const meta = [total !== null && this.data.truncated ? `of ${fmtNum(total)}` : "", `${this.src.elapsedMs.toLocaleString("en-US")} ms`].filter(Boolean).join(" · ");
    const saved = this.host.saved();
    const label = this.savedNow ? "Saved ✓" : saved ? `Save chart with “${saved.name.length > 28 ? saved.name.slice(0, 27) + "…" : saved.name}”` : "Save query with chart…";
    const copyBtn = h("button", { class: "btn sm qc-copy", type: "button", "aria-haspopup": "menu", "aria-expanded": String(this.popover !== null), onclick: () => this.togglePopover(copyBtn) }, "Copy ▾");
    this.bar.append(
      h("span", { class: "qc-stat" }, h("span", { class: "qc-dot", "aria-hidden": "true" }), `${fmtNum(n)} ${n === 1 ? "row" : "rows"}`),
      h("span", { class: "qc-meta" }, meta),
      seg<"grid" | "chart">("Result view", [["grid", "Grid"], ["chart", "Chart"]], "chart", (v) => v === "grid" && this.host.showGrid()),
      copyBtn,
      h("button", { class: "btn sm", type: "button", onclick: () => this.host.exportResult() }, "Export…"),
      h("button", { class: "btn sm qc-save" + (this.savedNow ? " done" : ""), type: "button", disabled: n === 0, onclick: () => void this.saveChart() }, label),
    );
  }

  private async saveChart(): Promise<void> {
    const cfg: ChartConfig = { ...this.cfg };
    // what is on screen becomes the saved chart, whole: the automatic choices are written down too
    const r = this.res;
    cfg.type = r.type;
    if (r.type !== "number") cfg.x = r.x;
    if (r.y) cfg.y = r.y;
    if (r.series) cfg.series = r.series;
    try {
      const ok = await this.host.saveChart(cfg);
      if (ok) {
        this.savedNow = true;
        this.renderBar();
        const s = this.host.saved();
        this.flashMsg(s ? `Chart saved with “${s.name}”: it opens as this chart the next time it runs` : "Query saved with its chart");
      }
    } catch (e) {
      toast(errMsg(e), "error");
    }
  }

  private flashMsg(text: string): void {
    this.say("✓ " + text);
    window.setTimeout(() => this.say(""), 3200);
  }

  // ---------------------------------------------------------------- copy menu

  private togglePopover(anchor: HTMLElement): void {
    if (this.popover) return this.closePopover();
    const src = this.image();
    if (!src || !this.lay) return;
    const items: { label: string; hint: string; run: () => void }[] = [
      { label: "Copy chart as PNG", hint: pngHint(src), run: () => void withToast(copyPng(this.image() as ChartImageSource).then(() => `Copied PNG · ${this.bgName()} background`), "Copied") },
      { label: "Copy chart as SVG", hint: "vector", run: () => void withToast(copySvg(this.image() as ChartImageSource).then(() => `Copied SVG · ${this.bgName()} background`), "Copied") },
      {
        label: "Copy chart data",
        hint: `TSV · ${chartDataTsv(this.data, this.res).rows} rows`,
        run: () => void withToast(copyText(chartDataTsv(this.data, this.res).text).then(() => "Copied data"), "Copied"),
      },
      { label: "Save image…", hint: "PNG / SVG", run: () => this.askFormat() },
    ];
    const note = h("div", { class: "qc-pop-note" });
    const bgSeg = h("div", { class: "qc-pop-bg" });
    const paintBg = (): void => {
      clear(bgSeg);
      bgSeg.append(h("span", null, "Background"), seg<ChartBg>("Image background", [["dark", "Dark"], ["light", "Light"], ["none", "None"]], this.bg, (v) => {
        this.bg = v;
        paintBg();
      }));
      note.textContent = this.bg === "dark" ? "As on screen." : this.bg === "light" ? "White background with the light steps of the same palette, for docs and slides." : "Transparent PNG / SVG; text stays light, so use it on dark slides.";
    };
    paintBg();
    const menu = h(
      "div",
      { class: "qc-pop", role: "menu" },
      items.map((it) => h("button", { class: "qc-pop-item", type: "button", role: "menuitem", onclick: () => { this.closePopover(); it.run(); } }, it.label, h("span", { class: "spacer" }), h("span", { class: "qc-pop-hint" }, it.hint))),
      h("div", { class: "qc-pop-sep" }),
      bgSeg,
      note,
    );
    anchor.parentElement?.append(menu);
    menu.style.left = anchor.offsetLeft - 40 + "px";
    this.popover = menu;
    anchor.setAttribute("aria-expanded", "true");
    const away = (e: PointerEvent): void => {
      if (e.target instanceof Node && !menu.contains(e.target) && !anchor.contains(e.target)) this.closePopover();
    };
    window.setTimeout(() => window.addEventListener("pointerdown", away, true), 0);
    this.popAway = away;
    (menu.querySelector(".qc-pop-item") as HTMLElement | null)?.focus();
  }
  private popAway: ((e: PointerEvent) => void) | null = null;

  private bgName(): string {
    return this.bg === "light" ? "light" : this.bg === "none" ? "transparent" : "dark";
  }

  private closePopover(): void {
    if (this.popAway) window.removeEventListener("pointerdown", this.popAway, true);
    this.popAway = null;
    this.popover?.remove();
    this.popover = null;
    this.bar.querySelector(".qc-copy")?.setAttribute("aria-expanded", "false");
  }

  private askFormat(): void {
    const src = this.image();
    if (!src) return;
    const pop = h("div", { class: "qc-pop qc-pop-fmt", role: "menu" });
    const away = (e: PointerEvent): void => {
      if (e.target instanceof Node && pop.contains(e.target)) return;
      close();
    };
    const close = (): void => {
      window.removeEventListener("pointerdown", away, true);
      pop.remove();
    };
    for (const f of ["png", "svg"] as const) {
      pop.append(h("button", { class: "qc-pop-item", type: "button", role: "menuitem", onclick: () => { close(); void withToast(saveImage(this.image() as ChartImageSource, f), "Saved"); } }, f === "png" ? "PNG image" : "SVG (vector)"));
    }
    this.bar.append(pop);
    pop.style.right = "12px";
    window.setTimeout(() => window.addEventListener("pointerdown", away, true), 0);
  }
}
