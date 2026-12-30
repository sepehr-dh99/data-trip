// Virtualized result grid: fixed row height, windowed rendering, client-side sort/filter,
// range selection, TSV copy and (optionally) pending cell edits.
import type { Cell, ColumnMeta, Driver, QueryResult, RowEdit } from "../types";
import type { EditContext } from "./sqlutil";
import { clear, copyText, debounce, h, icon } from "./dom";
import { showMenu } from "./menu";
import type { MenuItem } from "./menu";
import { formatBinding, matchAction, shortcutLabel } from "./keymap";
import {
  COPY_FORMATS, DEFAULT_COPY_CHOICES, LARGE_COPY_CELLS, PREVIEW_ROWS, copiedMessage, copyFormatName, extract, partialNote, previewText, selectionSize,
  splitQualified, tableRef, updateUnavailable, withNamesFormat,
} from "./extractors";
import type { CopyColumn, CopyFormat, CopyInput } from "./extractors";
import { getSettings, onSettingsChange, updateSettings } from "./settings";
import type { PageSize } from "./settings";
import { toast } from "./toast";
import type { ValueViewer, ViewerCell } from "./valueViewer";
import { wantsViewer } from "./valueFormat";
import { USE_DEFAULT, columnDefault, isBoolType, isUuidType, newUuid, nowValue, toggled } from "./rowEdits";
import type { KeyedRows } from "./rowEdits";
import { cellPaint, doubleClickAction, moveSelection, rowClass, rowPaint, selRect, windowDiff } from "./gridSelection";

const ROW_H = 34;
const RN_MIN = 44;
/** Empty space under the last row so it can scroll clear of the floating result pill. */
const BOTTOM_PAD = 68;
const OVERSCAN = 8;
const NUMERIC_TYPE = /int|serial|numeric|decimal|float|double|real|number|money|bit\b/i;
const TEMPORAL_TYPE = /date|time|interval/i;
const IS_MAC = /Mac/.test(navigator.userAgent);
const MODK = IS_MAC ? "⌘" : "Ctrl+";
const BOOL_TYPE = /^(bool|boolean)$/i;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Server-side paging of the shown result (the grid never runs SQL itself; the console does, on the callbacks). */
export interface PagingState {
  /** Zero-based offset of the first loaded row. */
  offset: number;
  /** Rows per page; 0 = all rows (no paging). */
  pageSize: number;
  /** More rows exist after this page. */
  hasMore: boolean;
  /** Total row count when known. */
  total: number | null;
  /** false: pager shown but disabled (see disabledReason). */
  enabled: boolean;
  disabledReason?: string;
}

export interface GridCallbacks {
  onSubmit(edits: RowEdit[]): Promise<void>;
  onLoadMore(): void;
  /** `fromMenu`: opened from the cell context menu (start on the selection scope). */
  onExport(fromMenu?: boolean): void;
  /**
   * Header click. Return true when the click was handled (server-side sort) so the grid skips
   * its own client-side sort. `append` is true for shift-click.
   */
  onHeaderSort?(column: string, append: boolean): boolean;
  /** "Filter by this value" for result column `c`: null = the result has no filter bar, `why` = not this column. */
  filterBy?(c: number): { run: (v: Cell) => void } | { why: string } | null;
  /** v0.25: the "Chart" button of the result pill (Quick charts; the console loads the chart view lazily). */
  onChart?(): void;
}

/** Presentation tweaks for read-only uses of the grid (Redis key viewer / console). */
export interface GridOptions {
  hideExport?: boolean;
  hideReadOnlyChip?: boolean;
  /** Context menu with the copy actions only. */
  plainMenu?: boolean;
  /** Stretch the last column over the free width. */
  fillLast?: boolean;
  /** Replaces the "N rows" text of the result pill. */
  countLabel?: (shown: number, total: number, truncated: boolean) => string;
  loadMoreLabel?: string;
  loadMoreTitle?: string;
  /** Minimum width (px) per column, by index. */
  minWidths?: number[];
}

/** v0.17: a grid's view state (result-grid hibernation). */
export interface GridViewState {
  top: number;
  left: number;
  anchor: { r: number; c: number } | null;
  head: { r: number; c: number } | null;
  widths: number[];
  baseWidths: number[];
  sortCol: number;
  sortDir: 1 | -1;
  filter: string;
  meta: string;
  viewer: boolean;
}

interface InsertRow {
  cells: Cell[];
  touched: Set<number>;
}

interface Pos {
  r: number;
  c: number;
}

type RowEl = HTMLDivElement & { _ri?: number; _wv?: number; _cells?: HTMLDivElement[]; _rn?: HTMLDivElement };

/** v0.21: grids by element and the one used last (the palette's "Copy selection as…" acts on it). */
const gridOf = new WeakMap<HTMLElement, ResultGrid>();
let lastUsed: ResultGrid | null = null;
/** v0.21: the Copy as format picked last in this session (✓ in the submenu, the preview's first format). */
let lastCopyAs: CopyFormat | null = null;

/** v0.21: the visible result grid inside `root` (the one used last when several are visible), or null. */
export function visibleGrid(root: ParentNode): ResultGrid | null {
  const found: ResultGrid[] = [];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(".grid"))) {
    const g = gridOf.get(el);
    if (g && el.getClientRects().length > 0) found.push(g);
  }
  if (lastUsed && found.includes(lastUsed)) return lastUsed;
  return found[0] ?? null;
}

interface CopyPreviewEl {
  el: HTMLElement;
  title: HTMLElement;
  meta: HTMLElement;
  tableWrap: HTMLElement;
  table: HTMLElement;
  copy: HTMLButtonElement;
  text: HTMLElement;
  note: HTMLElement;
}

export class ResultGrid {
  readonly el: HTMLElement;
  private cb: GridCallbacks;
  private opts: GridOptions = {};
  private baseWidths: number[] = [];
  private btnExport!: HTMLButtonElement;
  /** v0.21: toolbar chip "⌘C copies as: … ▾". */
  private copyChip!: HTMLButtonElement;
  private pillWrap!: HTMLElement;
  /** v0.21: the Copy as preview panel at the bottom of the result (null = closed). */
  private preview: CopyPreviewEl | null = null;
  private previewFormat: CopyFormat | null = null;
  private previewTimer = 0;
  private previewCopiedTimer = 0;
  // paging
  private paging: PagingState | null = null;
  private pageCb: ((offset: number, pageSize: number) => void) | null = null;
  private countCb: (() => void) | null = null;
  private pagerEl!: HTMLElement;
  private pgFirst!: HTMLButtonElement;
  private pgPrev!: HTMLButtonElement;
  private pgNext!: HTMLButtonElement;
  private pgLast!: HTMLButtonElement;
  private pgRange!: HTMLElement;
  private pgTotal!: HTMLElement;
  private pgCount!: HTMLButtonElement;
  private pgSize!: HTMLButtonElement;
  private pgPage!: HTMLElement;
  private offSettings: (() => void) | null = null;
  /** v0.17: disconnected by destroy() (result-grid hibernation). */
  private resizeObs: ResizeObserver | null = null;
  /** v0.17: last scroll position seen (a hidden console's grid has no layout, so scrollTop reads 0 there). */
  private seenScroll = { top: 0, left: 0 };
  private lastMaxCol = 0;
  private kinds: ("num" | "date" | "bool" | "key" | "text")[] = [];

  // data
  private cols: ColumnMeta[] = [];
  private rows: Cell[][] = [];
  private truncated = false;
  private maxRows = 0;
  private widths: number[] = [];
  private numeric: boolean[] = [];
  private order: number[] = [];
  private rnW = RN_MIN;
  // view state
  private sortCol = -1;
  private sortDir: 1 | -1 = 1;
  /** Server-side sort marks (ORDER BY items, lower-case names); null = client-side sorting. */
  private serverSort: { name: string; dir: "asc" | "desc" }[] | null = null;
  private filter = "";
  private anchor: Pos | null = null;
  private head: Pos | null = null;
  private dragging = false;
  // editing
  private ctx: EditContext | null = null;
  private reason = "";
  private overrides = new Map<number, Map<number, Cell | typeof USE_DEFAULT>>();
  private inserts: InsertRow[] = [];
  private deleted = new Set<number>();
  private editor: HTMLInputElement | null = null;
  /** v0.16: the cell value viewer docked right of the grid (created on first open). */
  private viewer: ValueViewer | null = null;
  private viewerLoad: Promise<void> | null = null;
  private submitting = false;

  // dom
  private pill: HTMLElement;
  private filterInput: HTMLInputElement;
  private filterWrap: HTMLElement;
  private countEl: HTMLElement;
  private metaEl: HTMLElement;
  private meta = "";
  private btnLoadMore: HTMLButtonElement;
  private roChip: HTMLElement;
  private btnAdd: HTMLButtonElement;
  private pendGroup: HTMLElement;
  private btnSubmit: HTMLButtonElement;
  private btnRevert: HTMLButtonElement;
  private btnDelete: HTMLButtonElement;
  private btnNull: HTMLButtonElement;
  private pendingEl: HTMLElement;
  private scroller: HTMLElement;
  private headEl: HTMLElement;
  private cornerEl: HTMLElement;
  private colCls: string[] = [];
  private body: HTMLElement;
  private active = new Map<number, RowEl>();
  private pool: RowEl[] = [];
  private widthVersion = 0;
  private raf = 0;
  private poolColCount = -1;

  constructor(cb: GridCallbacks) {
    this.cb = cb;
    this.filterInput = h("input", {
      class: "pill-input",
      type: "search",
      placeholder: "Filter rows",
      "aria-label": "Filter rows",
      spellcheck: false,
      oninput: debounce(() => {
        this.filter = this.filterInput.value.trim().toLowerCase();
        this.rebuildOrder();
      }, 140),
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          this.filterInput.value = "";
          this.filter = "";
          this.rebuildOrder();
          this.filterWrap.classList.remove("open");
          this.focus();
        } else if (e.key === "Enter" || e.key === "ArrowDown") {
          e.preventDefault();
          this.focus();
        }
      },
      onblur: () => {
        if (!this.filterInput.value) this.filterWrap.classList.remove("open");
      },
    });
    const filterBtn = h(
      "button",
      {
        class: "pill-icon",
        type: "button",
        title: "Filter rows",
        "aria-label": "Filter rows",
        onclick: () => {
          const open = !this.filterWrap.classList.contains("open") || !this.filterInput.value;
          this.filterWrap.classList.add("open");
          if (open) this.filterInput.focus();
        },
      },
      icon("search", 14),
    );
    this.filterWrap = h("div", { class: "pill-filter" }, filterBtn, this.filterInput);
    this.countEl = h("span", { class: "pill-count" });
    this.metaEl = h("span", { class: "pill-meta", "aria-live": "polite" });
    this.btnLoadMore = h("button", { class: "pill-link", type: "button", onclick: () => this.cb.onLoadMore() }, "Load more");
    this.roChip = h("span", { class: "pill-chip" }, "read-only");
    const btn = (label: string, fn: () => void, cls = "", title = label): HTMLButtonElement => h("button", { class: "pill-btn " + cls, type: "button", title, onclick: fn }, label);
    const btnExport = btn("Export", () => this.cb.onExport(), "", `Export result… (${MODK}⇧E)`);
    this.btnExport = btnExport;
    // v0.21: "⌘C copies as: Tab-separated ▾" — what plain Copy produces (Settings grid.copyFormat)
    this.copyChip = h(
      "button",
      { class: "pill-btn g-copyfmt", type: "button", "aria-haspopup": "menu", onclick: () => this.openCopyFormatMenu() },
      h("span", { class: "cf-key" }, formatBinding("Mod-C")),
      h("span", { class: "cf-lead" }, " copies as:"),
      h("b", { class: "cf-name" }),
      h("span", { class: "cf-caret", "aria-hidden": "true" }, "▾"),
    );
    this.btnAdd = btn("+ Row", () => this.addRow(), "", "Add a row");
    this.pendingEl = h("span", { class: "pill-pending" });
    this.btnRevert = btn("Revert", () => this.revert(), "", "Discard pending changes");
    this.btnDelete = btn("Delete row", () => this.deleteSelected(), "", "Mark selected rows for deletion (again to undo)");
    this.btnNull = btn("Set NULL", () => this.nullSelected(), "", "Set selected cells to NULL");
    this.btnSubmit = btn("Submit", () => void this.submit(), "accent", `Write pending changes to the database (${MODK}S)`);
    this.pendGroup = h("div", { class: "pill-group pending" }, h("span", { class: "pill-sep", "aria-hidden": "true" }), this.pendingEl, this.btnRevert, this.btnDelete, this.btnNull, this.btnSubmit);
    const pg = (label: string, glyph: string, fn: () => void): HTMLButtonElement =>
      h("button", { class: "pg-btn", type: "button", title: label, "aria-label": label, onclick: fn }, glyph);
    this.pgFirst = pg("First page", "|◀", () => this.gotoPage("first"));
    this.pgPrev = pg("Previous page", "◀", () => this.gotoPage("prev"));
    this.pgNext = pg("Next page", "▶", () => this.gotoPage("next"));
    this.pgLast = pg("Last page", "▶|", () => this.gotoPage("last"));
    this.pgRange = h("b", { class: "pg-range" });
    this.pgTotal = h("span", { class: "pg-total" });
    this.pgCount = h("button", { class: "pg-count", type: "button", title: "Count the total rows (runs COUNT(*))", onclick: () => this.countCb?.() }, "Count rows");
    this.pgPage = h("span", { class: "pg-page" });
    this.pgSize = h("button", { class: "pg-size", type: "button", "aria-haspopup": "menu", onclick: () => this.openPageSizeMenu() });
    this.pagerEl = h(
      "div",
      { class: "pill-group pager", role: "group", "aria-label": "Pages", hidden: true },
      h("div", { class: "pg-nav" }, this.pgFirst, this.pgPrev, h("span", { class: "pg-info" }, this.pgRange, this.pgTotal), this.pgCount, this.pgNext, this.pgLast),
      this.pgPage,
      this.pgSize,
    );
    this.pill = h(
      "div",
      { class: "float-pill g-pill", role: "toolbar", "aria-label": "Result" },
      h("span", { class: "pill-stat" }, h("span", { class: "pill-dot", "aria-hidden": "true" }), this.countEl),
      this.pagerEl,
      this.metaEl,
      this.btnLoadMore,
      this.roChip,
      this.filterWrap,
      h("div", { class: "pill-group" }, this.copyChip, btn("Chart", () => this.cb.onChart?.()), btnExport, this.btnAdd),
      this.pendGroup,
    );
    this.cornerEl = h("div", { class: "g-corner" });
    this.headEl = h("div", { class: "g-head", role: "row" });
    const headBar = h("div", { class: "g-headbar" }, this.cornerEl, h("div", { class: "g-headclip" }, this.headEl));
    this.body = h("div", { class: "g-body" });
    this.scroller = h("div", { class: "g-scroll", tabindex: "0", role: "grid", "aria-label": "Result rows" }, this.body);
    this.pillWrap = h("div", { class: "pill-wrap" }, this.pill);
    this.el = h("div", { class: "grid" }, headBar, this.scroller, this.pillWrap);
    gridOf.set(this.el, this);
    this.scroller.addEventListener("focus", () => (lastUsed = this));

    this.scroller.addEventListener(
      "scroll",
      () => {
        const x = this.scroller.scrollLeft;
        this.seenScroll = { top: this.scroller.scrollTop, left: x };
        this.headEl.style.transform = x ? `translate3d(${-x}px,0,0)` : "";
        this.scroller.classList.toggle("hs", x > 0);
        this.schedule();
      },
      { passive: true },
    );
    this.scroller.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    // v0.20: double-click = the second press (mousedown detail 2), not `dblclick` — see onMouseDown
    this.scroller.addEventListener("mousedown", (e) => this.onMouseDown(e));
    this.scroller.addEventListener("keydown", (e) => this.onKey(e));
    this.scroller.addEventListener("contextmenu", (e) => this.onContextMenu(e));
    this.resizeObs = new ResizeObserver(() => {
      this.fitLast();
      this.schedule();
    });
    this.resizeObs.observe(this.scroller);
    this.lastMaxCol = getSettings().results.maxColWidth;
    let seen = false;
    this.offSettings = onSettingsChange(() => {
      if (this.el.isConnected) seen = true;
      else if (seen) return this.destroy();
      this.onSettings();
    });
  }

  /** Stops listening to settings changes (called automatically once the grid has left the document). */
  destroy(): void {
    this.offSettings?.();
    this.offSettings = null;
  }

  /** v0.17: tears the grid down for good (hibernation): listeners, observer, frame, value viewer, DOM. */
  dispose(): void {
    this.destroy();
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    this.cancelEdit();
    if (this.viewer?.open) this.viewer.close();
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.clearTimeout(this.flashTimer);
    window.clearTimeout(this.previewTimer);
    window.clearTimeout(this.previewCopiedTimer);
    if (lastUsed === this) lastUsed = null;
    this.active.clear();
    this.pool = [];
    this.el.remove();
    this.el.replaceChildren();
  }

  private onSettings(): void {
    const max = getSettings().results.maxColWidth;
    if (max !== this.lastMaxCol && this.cols.length) {
      this.lastMaxCol = max;
      this.widths = this.cols.map((c, i) => Math.max(this.autoWidth(c, i), this.opts.minWidths?.[i] ?? 0));
      this.baseWidths = [...this.widths];
      this.buildHeader();
      this.fitLast();
      this.body.style.width = this.totalW() + "px";
      this.headEl.style.width = this.totalW() - this.rnW + "px";
    }
    this.lastMaxCol = max;
    this.schedule();
    this.updateBar();
  }

  // ---------------------------------------------------------------- paging

  /** Shows (or with null, hides) the pager. The console owns the SQL: it calls this after every page it loads. */
  setPaging(p: PagingState | null): void {
    this.paging = p;
    if (p) this.rnW = Math.max(RN_MIN, String(p.offset + this.rows.length).length * 7 + 22);
    this.cornerEl.style.width = this.rnW + "px";
    this.body.style.width = this.totalW() + "px";
    this.headEl.style.width = this.totalW() - this.rnW + "px";
    this.schedule();
    this.updateBar();
  }

  /** `cb(offset, pageSize)`: a page was requested (pageSize 0 = all rows; a size change comes with offset 0). */
  onPage(cb: (offset: number, pageSize: number) => void): void {
    this.pageCb = cb;
  }

  /** "Count rows" was clicked: run the COUNT(*) and report it through setPaging({ total }). */
  onCountRows(cb: () => void): void {
    this.countCb = cb;
  }

  private gotoPage(where: "first" | "prev" | "next" | "last"): void {
    const p = this.paging;
    if (!p || !p.enabled || p.pageSize <= 0) return;
    let off = p.offset;
    if (where === "first") off = 0;
    else if (where === "prev") off = Math.max(0, p.offset - p.pageSize);
    else if (where === "next") off = p.offset + p.pageSize;
    else if (p.total !== null) off = Math.max(0, Math.ceil(p.total / p.pageSize) - 1) * p.pageSize;
    if (off !== p.offset) this.pageCb?.(off, p.pageSize);
  }

  private openPageSizeMenu(): void {
    const p = this.paging;
    if (!p) return;
    const r = this.pgSize.getBoundingClientRect();
    const items = ([100, 500, 1000, 0] as PageSize[]).map((n) => ({
      label: n === 0 ? "All (careful)" : n.toLocaleString(),
      checked: p.pageSize === n,
      onClick: () => {
        updateSettings((s) => {
          s.results.pageSize = n;
        });
        if (n !== p.pageSize) this.pageCb?.(0, n);
      },
    }));
    showMenu(r.left, r.top - 6, items, { above: true, minWidth: Math.max(150, r.width) });
  }

  private updatePager(): void {
    const p = this.paging;
    this.pagerEl.hidden = !p;
    this.countEl.hidden = !!p;
    if (!p) return;
    const n = this.rows.length;
    const fmtN = (x: number): string => x.toLocaleString();
    const first = n === 0 ? 0 : p.offset + 1;
    const last = p.offset + n;
    const all = p.pageSize <= 0;
    this.pgRange.textContent = n === 0 ? "0 rows" : first === last ? fmtN(first) : `${fmtN(first)}–${fmtN(last)}`;
    const unknown = p.total === null && p.hasMore;
    this.pgTotal.textContent = all && p.total === null ? "" : n === 0 && p.offset === 0 ? "" : ` of ${p.total !== null ? fmtN(p.total) : fmtN(last) + (p.hasMore ? "+" : "")}`;
    this.pgCount.hidden = !(unknown && p.enabled && !all);
    const off = !p.enabled || all;
    const canNext = !off && (p.total !== null ? p.offset + p.pageSize < p.total : p.hasMore);
    const canPrev = !off && p.offset > 0;
    this.pgFirst.disabled = this.pgPrev.disabled = !canPrev;
    this.pgNext.disabled = !canNext;
    this.pgLast.disabled = !canNext || p.total === null;
    const pages = p.total !== null && p.pageSize > 0 ? Math.max(1, Math.ceil(p.total / p.pageSize)) : null;
    const page = p.pageSize > 0 ? Math.floor(p.offset / p.pageSize) + 1 : 1;
    this.pgPage.textContent = all ? "" : `Page ${page} of ${pages !== null ? fmtN(pages) : "?"}`;
    this.pgSize.textContent = (all ? "All" : fmtN(p.pageSize)) + " / page ▾";
    this.pagerEl.title = !p.enabled && p.disabledReason ? p.disabledReason : "";
    this.pagerEl.classList.toggle("off", !p.enabled);
  }

  /** Read-only presentation tweaks; call before setResult. */
  setOptions(o: GridOptions): void {
    this.opts = o;
    this.btnExport.hidden = o.hideExport === true;
    this.copyChip.hidden = o.plainMenu === true;
    if (o.loadMoreLabel) this.btnLoadMore.textContent = o.loadMoreLabel;
    this.updateBar();
  }

  /** With fillLast: the last column takes whatever width the others leave free. */
  private fitLast(): void {
    if (!this.opts.fillLast || this.cols.length === 0) return;
    const last = this.cols.length - 1;
    let others = this.rnW;
    for (let i = 0; i < last; i++) others += this.widths[i];
    const avail = this.scroller.clientWidth - others - 2;
    const w = Math.max(this.baseWidths[last] ?? this.widths[last], avail);
    if (w === this.widths[last]) return;
    this.widths[last] = w;
    const hc = this.headEl.children[last] as HTMLElement | undefined;
    if (hc) hc.style.width = w + "px";
    this.widthVersion++;
    this.body.style.width = this.totalW() + "px";
    this.headEl.style.width = this.totalW() - this.rnW + "px";
  }

  /** Timing / server text shown next to the row count, e.g. "15 ms · PostgreSQL 16.2". */
  setMeta(text: string): void {
    this.meta = text;
    if (!this.flashTimer) this.metaEl.textContent = text;
  }

  // ---------------------------------------------------------------- data in

  setResult(res: QueryResult, ctx: EditContext | null, reason: string, maxRows: number): void {
    this.cols = res.columns;
    this.rows = res.rows;
    this.truncated = res.truncated;
    this.maxRows = maxRows;
    this.ctx = ctx;
    this.reason = reason;
    this.overrides.clear();
    this.inserts = [];
    this.deleted.clear();
    this.anchor = this.head = null;
    this.cancelEdit();
    this.closePreview();
    this.submitting = false;
    this.numeric = this.cols.map((c) => NUMERIC_TYPE.test(c.typeName));
    this.colCls = this.cols.map((c, i) => (this.numeric[i] ? " num" : TEMPORAL_TYPE.test(c.typeName) ? " t" : ""));
    this.kinds = this.cols.map((c, i) => this.kindOf(c, i));
    this.rnW = Math.max(RN_MIN, String((this.paging ? this.paging.offset : 0) + this.rows.length).length * 7 + 22);
    const keep = this.widths.length === this.cols.length && this.sortCol >= 0 ? this.sortCol : -1;
    this.widths = this.cols.map((c, i) => Math.max(this.autoWidth(c, i), this.opts.minWidths?.[i] ?? 0));
    this.baseWidths = [...this.widths];
    this.sortCol = keep;
    if (keep < 0) this.sortDir = 1;
    this.poolColCount = -1;
    this.buildHeader();
    this.fitLast();
    this.rebuildOrder();
    this.scroller.scrollTop = 0;
    this.scroller.scrollLeft = 0;
    this.seenScroll = { top: 0, left: 0 };
    this.headEl.style.transform = "";
    this.scroller.classList.remove("hs");
    this.updateBar();
  }

  /** The loaded rows with their primary key (null = the result can't be edited). */
  keyedRows(): KeyedRows | null {
    const ctx = this.ctx;
    return ctx ? { rows: this.rows, pk: ctx.pk, pkIdx: ctx.pkIdx, types: ctx.types } : null;
  }

  hasPending(): boolean {
    return this.pendingCount() > 0;
  }

  /** v0.17: what a rebuilt grid needs to look the same (hibernation): scroll, selection, widths, sort, filter. */
  viewState(): GridViewState {
    return {
      top: this.scroller.clientHeight > 0 ? this.scroller.scrollTop : this.seenScroll.top,
      left: this.scroller.clientHeight > 0 ? this.scroller.scrollLeft : this.seenScroll.left,
      anchor: this.anchor ? { ...this.anchor } : null,
      head: this.head ? { ...this.head } : null,
      widths: [...this.widths],
      baseWidths: [...this.baseWidths],
      sortCol: this.sortCol,
      sortDir: this.sortDir,
      filter: this.filterInput.value,
      meta: this.meta,
      viewer: this.viewer?.open === true,
    };
  }

  /** v0.17: applies a `viewState()` of the same result (after setResult / setPaging / setServerSort). */
  restoreView(s: GridViewState): void {
    if (s.widths.length === this.cols.length && this.cols.length > 0) {
      this.widths = [...s.widths];
      this.baseWidths = s.baseWidths.length === this.cols.length ? [...s.baseWidths] : [...s.widths];
      this.widthVersion++;
    }
    this.sortCol = !this.serverSort && s.sortCol < this.cols.length ? s.sortCol : -1;
    this.sortDir = s.sortDir;
    this.filterInput.value = s.filter;
    this.filter = s.filter.trim().toLowerCase();
    this.anchor = s.anchor ? { ...s.anchor } : null;
    this.head = s.head ? { ...s.head } : null;
    if (s.meta) this.setMeta(s.meta);
    this.buildHeader();
    this.fitLast();
    this.rebuildOrder();
    const apply = (): void => {
      this.scroller.scrollTop = s.top;
      this.scroller.scrollLeft = s.left;
    };
    this.seenScroll = { top: s.top, left: s.left };
    apply();
    // not laid out yet when the console was still hidden: once more on the next frame
    requestAnimationFrame(apply);
    if (s.viewer && this.head) this.openValueViewer();
  }

  focus(): void {
    this.scroller.focus({ preventScroll: true });
  }

  /** Value-color class of a column: keys (primary key / id-like names), numbers, dates, booleans or plain text. */
  private kindOf(c: ColumnMeta, i: number): "num" | "date" | "bool" | "key" | "text" {
    const pk = !!this.ctx && this.ctx.colMap[i] !== null && this.ctx.pk.includes(this.ctx.colMap[i] as string);
    if (pk || /^(id|uuid|guid|pk)$|(_|^)(id|uuid|guid|key)$|[a-z]Id$/.test(c.name)) return "key";
    if (BOOL_TYPE.test(c.typeName)) return "bool";
    if (this.numeric[i]) return "num";
    if (TEMPORAL_TYPE.test(c.typeName)) return "date";
    return "text";
  }

  private autoWidth(c: ColumnMeta, i: number): number {
    let len = c.name.length + 3;
    const n = Math.min(this.rows.length, 60);
    for (let r = 0; r < n; r++) {
      const v = this.rows[r][i];
      const l = v === null ? getSettings().results.nullText.length : String(v).length;
      if (l > len) len = l;
    }
    return Math.max(80, Math.min(getSettings().results.maxColWidth, Math.round(len * (this.numeric[i] ? 7.6 : 7.9) + (this.numeric[i] ? 34 : 26))));
  }

  private totalW(): number {
    let t = this.rnW;
    for (const w of this.widths) t += w;
    return t;
  }

  // ---------------------------------------------------------------- cell access

  private n(): number {
    return this.rows.length;
  }

  private getCell(ri: number, c: number): Cell {
    const n = this.n();
    if (ri >= n) return this.inserts[ri - n].cells[c];
    const o = this.overrides.get(ri);
    if (o && o.has(c)) {
      const v = o.get(c) as Cell | typeof USE_DEFAULT;
      return v === USE_DEFAULT ? "DEFAULT" : v;
    }
    return this.rows[ri][c];
  }

  private fmt(v: Cell): string {
    if (v === null) return getSettings().results.nullText;
    if (typeof v === "string") return v.length > 400 ? v.slice(0, 400) + "…" : v;
    return String(v);
  }

  private pendingCount(): number {
    return this.overrides.size + this.inserts.length + this.deleted.size;
  }

  private editable(): boolean {
    return this.ctx !== null;
  }

  private cellEditable(ri: number, c: number): boolean {
    if (!this.ctx || this.ctx.colMap[c] === null) return false;
    return !this.deleted.has(ri);
  }

  // ---------------------------------------------------------------- order (filter + sort)

  private rebuildOrder(): void {
    const n = this.n();
    let idx: number[] = [];
    if (this.filter) {
      const f = this.filter;
      for (let i = 0; i < n; i++) {
        const row = this.rows[i];
        for (let c = 0; c < row.length; c++) {
          const v = this.getCell(i, c);
          if (v !== null && String(v).toLowerCase().includes(f)) {
            idx.push(i);
            break;
          }
        }
      }
    } else {
      idx = new Array<number>(n);
      for (let i = 0; i < n; i++) idx[i] = i;
    }
    if (this.sortCol >= 0) {
      const c = this.sortCol;
      const dir = this.sortDir;
      const num = this.numeric[c];
      const rows = this.rows;
      const keys = new Map<number, Cell>();
      for (const i of idx) keys.set(i, this.getCell(i, c));
      idx.sort((a, b) => {
        const x = keys.get(a) as Cell;
        const y = keys.get(b) as Cell;
        if (x === null || y === null) return x === y ? a - b : x === null ? 1 : -1;
        let d: number;
        if (typeof x === "number" && typeof y === "number") d = x - y;
        else if (num && !isNaN(Number(x)) && !isNaN(Number(y))) d = Number(x) - Number(y);
        else if (typeof x === "boolean" || typeof y === "boolean") d = Number(x) - Number(y);
        else d = collator.compare(String(x), String(y));
        return d === 0 ? a - b : d * dir;
      });
      void rows;
    }
    for (let k = 0; k < this.inserts.length; k++) idx.push(n + k);
    this.order = idx;
    this.body.style.height = idx.length * ROW_H + BOTTOM_PAD + "px";
    this.body.style.width = this.totalW() + "px";
    this.headEl.style.width = this.totalW() - this.rnW + "px";
    this.clampSelection();
    this.updateBar();
    this.schedule();
  }

  private clampSelection(): void {
    const last = this.order.length - 1;
    if (last < 0 || !this.anchor || !this.head) {
      if (last < 0) this.anchor = this.head = null;
      return;
    }
    this.anchor = { r: Math.min(this.anchor.r, last), c: this.anchor.c };
    this.head = { r: Math.min(this.head.r, last), c: this.head.c };
  }

  // ---------------------------------------------------------------- header

  private buildHeader(): void {
    clear(this.headEl);
    this.cornerEl.style.width = this.rnW + "px";
    this.cols.forEach((col, i) => {
      const isPk = !!this.ctx && this.ctx.colMap[i] !== null && this.ctx.pk.includes(this.ctx.colMap[i] as string);
      const sortMark = h("span", { class: "g-sort" });
      const hc = h(
        "div",
        { class: "g-hc" + (this.numeric[i] ? " num" : ""), role: "columnheader", style: `width:${this.widths[i]}px`, title: `${col.name} — ${col.typeName}${isPk ? " · primary key" : ""}\n${this.serverSort ? "Click to sort (ASC, DESC, off) · Shift+click to add a column" : "Click to sort"}` },
        h("div", { class: "g-hc-main" }, isPk ? icon("key", 11) : null, h("span", { class: "g-hc-name" }, col.name), h("span", { class: "g-hc-type" }, col.typeName), sortMark),
      );
      (hc as HTMLElement & { _sort?: HTMLElement })._sort = sortMark;
      hc.addEventListener("click", (e) => {
        if ((e.target as HTMLElement).classList.contains("g-rs")) return;
        if (this.cb.onHeaderSort?.(col.name, e.shiftKey)) return;
        this.toggleSort(i);
      });
      const rs = h("div", { class: "g-rs" });
      rs.addEventListener("pointerdown", (e) => this.startResize(e, i, hc));
      hc.appendChild(rs);
      this.headEl.appendChild(hc);
    });
    this.updateSortMarks();
  }

  private updateSortMarks(): void {
    const cells = this.headEl.querySelectorAll<HTMLElement>(".g-hc");
    cells.forEach((hc, i) => {
      const m = (hc as HTMLElement & { _sort?: HTMLElement })._sort;
      if (!m) return;
      if (this.serverSort) {
        const k = this.serverSort.findIndex((x) => x.name === this.cols[i]?.name.toLowerCase());
        const mark = k >= 0 ? this.serverSort[k] : null;
        m.textContent = mark ? (mark.dir === "asc" ? "▲" : "▼") + (this.serverSort.length > 1 ? String(k + 1) : "") : "";
        hc.classList.toggle("sorted", mark !== null);
        return;
      }
      m.textContent = i === this.sortCol ? (this.sortDir === 1 ? "▲" : "▼") : "";
      hc.classList.toggle("sorted", i === this.sortCol);
    });
  }

  /**
   * Switches the header to server-side sorting (marks mirror the statement's ORDER BY) or, with
   * null, back to client-side sorting of the loaded rows.
   */
  setServerSort(marks: { name: string; dir: "asc" | "desc" }[] | null): void {
    const was = this.serverSort !== null;
    this.serverSort = marks;
    if (marks !== null && this.sortCol >= 0) {
      this.sortCol = -1;
      this.sortDir = 1;
      this.rebuildOrder();
    }
    if (was !== (marks !== null)) this.buildHeader();
    else this.updateSortMarks();
  }

  private toggleSort(c: number): void {
    if (this.sortCol !== c) {
      this.sortCol = c;
      this.sortDir = 1;
    } else if (this.sortDir === 1) this.sortDir = -1;
    else this.sortCol = -1;
    this.updateSortMarks();
    this.rebuildOrder();
  }

  private startResize(e: PointerEvent, i: number, hc: HTMLElement): void {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = this.widths[i];
    const move = (ev: PointerEvent): void => {
      this.widths[i] = Math.max(48, Math.min(1200, startW + ev.clientX - startX));
      this.baseWidths[i] = this.widths[i];
      hc.style.width = this.widths[i] + "px";
      this.widthVersion++;
      this.body.style.width = this.totalW() + "px";
      this.headEl.style.width = this.totalW() - this.rnW + "px";
      this.schedule();
    };
    const up = (): void => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("resizing-col");
    };
    document.body.classList.add("resizing-col");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  // ---------------------------------------------------------------- rendering

  private schedule(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  private makeRow(): RowEl {
    const row = h("div", { class: "g-row", role: "row" }) as RowEl;
    const rn = h("div", { class: "g-rn" });
    row.appendChild(rn);
    row._rn = rn;
    row._cells = [];
    for (let c = 0; c < this.cols.length; c++) {
      const cell = h("div", { class: "g-cell", role: "gridcell" });
      row._cells.push(cell);
      row.appendChild(cell);
    }
    return row;
  }

  private selRect(): { r0: number; r1: number; c0: number; c1: number } | null {
    return selRect(this.anchor, this.head);
  }

  private render(): void {
    const total = this.order.length;
    const viewH = this.scroller.clientHeight;
    const top = this.scroller.scrollTop;
    const first = Math.max(0, Math.floor(top / ROW_H) - OVERSCAN);
    const last = Math.min(total - 1, Math.ceil((top + viewH) / ROW_H) + OVERSCAN);
    if (this.poolColCount !== this.cols.length) {
      this.pool = [];
      this.poolColCount = this.cols.length;
      clear(this.body);
      this.active.clear();
    }
    // v0.20: a row keeps its element while it stays in the window. (Before, every selection change sent all rows
    // back to the pool and took them out again in reverse order, so the cell under the pointer became another node
    // between the presses of a double-click and the browser dropped the dblclick.)
    const { release, need } = windowDiff(this.active.keys(), first, last);
    for (const i of release) {
      const r = this.active.get(i) as RowEl;
      this.active.delete(i);
      r.style.display = "none";
      this.pool.push(r);
    }
    for (const i of need) {
      let row = this.pool.pop();
      if (!row) {
        row = this.makeRow();
        this.body.appendChild(row);
      }
      this.active.set(i, row);
    }
    const sel = this.selRect();
    const cur = this.head;
    const n = this.n();
    const ncol = this.cols.length;
    const tw = this.totalW() + "px";
    for (let i = first; i <= last; i++) {
      const row = this.active.get(i) as RowEl;
      row.style.display = "";
      row.style.top = i * ROW_H + "px";
      row.style.width = tw;
      const ri = this.order[i];
      const isNew = ri >= n;
      const isDel = this.deleted.has(ri);
      // v0.20: whole-row band only when every column is selected; a cell range paints just its cells
      const rp = rowPaint(sel, i, ncol);
      const rc = rowClass(isNew, isDel, rp);
      if (row.className !== rc) row.className = rc;
      const rn = row._rn as HTMLDivElement;
      rn.style.width = this.rnW + "px";
      const rnText = isNew ? "+" : String(ri + 1 + (this.paging ? this.paging.offset : 0));
      if (rn.textContent !== rnText) rn.textContent = rnText;
      const ov = this.overrides.get(ri);
      const cells = row._cells as HTMLDivElement[];
      for (let c = 0; c < ncol; c++) {
        const cell = cells[c];
        const v = this.getCell(ri, c);
        let cls = "g-cell" + this.colCls[c];
        if (v === null || ov?.get(c) === USE_DEFAULT) cls += " null";
        else cls += typeof v === "boolean" ? " k-bool" : " k-" + this.kinds[c];
        if (ov && ov.has(c)) cls += " dirty";
        else if (isNew && this.inserts[ri - n].touched.has(c)) cls += " dirty";
        if (rp.band || rp.hint) {
          const cp = cellPaint(sel, cur, i, c, ncol);
          if (cp.sel) cls += " sel";
          if (cp.cur) cls += " cur";
        }
        if (cell.className !== cls) cell.className = cls;
        cell.style.width = this.widths[c] + "px";
        const text = this.fmt(v);
        if (cell.textContent !== text) cell.textContent = text;
      }
    }
    if (this.editor) this.positionEditor();
  }

  // ---------------------------------------------------------------- selection & pointer

  private hit(e: MouseEvent): Pos | null {
    const rect = this.body.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const x = e.clientX - rect.left;
    if (this.order.length === 0) return null;
    let r = Math.floor(y / ROW_H);
    r = Math.max(0, Math.min(this.order.length - 1, r));
    // The row-number gutter is sticky: compare against viewport-relative x.
    const gutterX = e.clientX - this.scroller.getBoundingClientRect().left;
    if (gutterX < this.rnW) return { r, c: -1 };
    let acc = this.rnW;
    for (let c = 0; c < this.widths.length; c++) {
      acc += this.widths[c];
      if (x < acc) return { r, c };
    }
    return { r, c: this.widths.length - 1 };
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest(".g-head") || t.closest(".g-edit")) return;
    if (!t.closest(".g-body")) return;
    this.commitEdit();
    const p = this.hit(e);
    if (!p) return;
    this.scroller.focus({ preventScroll: true });
    const last = this.cols.length - 1;
    if (p.c < 0) {
      // row number: select whole row(s)
      if (e.shiftKey && this.anchor) this.head = { r: p.r, c: last };
      else {
        this.anchor = { r: p.r, c: 0 };
        this.head = { r: p.r, c: last };
      }
      this.dragMode = "row";
    } else {
      if (e.shiftKey && this.anchor) this.head = p;
      else this.anchor = this.head = p;
      this.dragMode = "cell";
    }
    this.dragging = true;
    this.schedule();
    this.updateBar();
    const move = (ev: PointerEvent): void => {
      if (!this.dragging) return;
      const q = this.hit(ev);
      if (!q) return;
      const nh = this.dragMode === "row" ? { r: q.r, c: last } : { r: q.r, c: Math.max(0, q.c) };
      if (!this.head || nh.r !== this.head.r || nh.c !== this.head.c) {
        this.head = nh;
        this.schedule();
      }
    };
    const up = (): void => {
      this.dragging = false;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  private dragMode: "cell" | "row" = "cell";

  private selectAll(): void {
    if (this.order.length === 0) return;
    this.anchor = { r: 0, c: 0 };
    this.head = { r: this.order.length - 1, c: this.cols.length - 1 };
    this.schedule();
    this.updateBar();
  }

  private move(dr: number, dc: number, extend: boolean): void {
    if (this.order.length === 0 || this.cols.length === 0) return;
    const m = moveSelection(this.anchor, this.head, dr, dc, extend, this.order.length, this.cols.length);
    const nh = m.head;
    this.anchor = m.anchor;
    this.head = nh;
    this.scrollTo(nh);
    this.schedule();
    this.updateBar();
  }

  private scrollTo(p: Pos): void {
    const s = this.scroller;
    const top = p.r * ROW_H;
    if (top < s.scrollTop) s.scrollTop = top;
    else if (top + ROW_H > s.scrollTop + s.clientHeight - BOTTOM_PAD) s.scrollTop = top + ROW_H - (s.clientHeight - BOTTOM_PAD);
    let left = this.rnW;
    for (let c = 0; c < p.c; c++) left += this.widths[c];
    const right = left + this.widths[p.c];
    if (left - this.rnW < s.scrollLeft) s.scrollLeft = left - this.rnW;
    else if (right > s.scrollLeft + s.clientWidth) s.scrollLeft = right - s.clientWidth;
  }

  private onKey(e: KeyboardEvent): void {
    if (this.editor) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key;
    if (mod && e.shiftKey && (k === "e" || k === "E")) {
      e.preventDefault();
      if (this.opts.hideExport !== true) this.cb.onExport(false);
    } else if (matchAction(e) === "copyWithHeaders") {
      // v0.21: "Copy with column names" (keymap, default ⇧⌘C)
      e.preventDefault();
      void this.copyWithNames();
    } else if (mod && (k === "a" || k === "A")) {
      e.preventDefault();
      this.selectAll();
    } else if (mod && !e.shiftKey && !e.altKey && (k === "c" || k === "C")) {
      e.preventDefault();
      void this.copyDefault();
    } else if (mod && (k === "s" || k === "S")) {
      e.preventDefault();
      void this.submit();
    } else if (k === "ArrowDown") (e.preventDefault(), this.move(1, 0, e.shiftKey));
    else if (k === "ArrowUp") (e.preventDefault(), this.move(-1, 0, e.shiftKey));
    else if (k === "ArrowLeft") (e.preventDefault(), this.move(0, -1, e.shiftKey));
    else if (k === "ArrowRight") (e.preventDefault(), this.move(0, 1, e.shiftKey));
    else if (k === "Tab") (e.preventDefault(), this.move(0, e.shiftKey ? -1 : 1, false));
    else if (k === "PageDown") (e.preventDefault(), this.move(Math.floor(this.scroller.clientHeight / ROW_H) - 1, 0, e.shiftKey));
    else if (k === "PageUp") (e.preventDefault(), this.move(-(Math.floor(this.scroller.clientHeight / ROW_H) - 1), 0, e.shiftKey));
    else if (k === "Home") (e.preventDefault(), this.move(mod ? -1e9 : 0, -1e9, e.shiftKey));
    else if (k === "End") (e.preventDefault(), this.move(mod ? 1e9 : 0, 1e9, e.shiftKey));
    else if (k === "Enter" && e.shiftKey && !mod) {
      e.preventDefault();
      this.openValueViewer();
    } else if (k === "Enter" || k === "F2") {
      if (this.head) {
        e.preventDefault();
        this.startEdit(this.head);
      }
    } else if (k === "Escape" && this.viewer?.open) {
      e.preventDefault();
      this.viewer.close();
    } else if (k === "Escape" && this.preview) {
      e.preventDefault();
      this.closePreview();
    }
  }

  private exportInfo: { driver: Driver; tableName: string | null } | null = null;

  /** Dialect and detected table, used by "Copy as" (SQL INSERT). */
  setExportInfo(driver: Driver, tableName: string | null): void {
    this.exportInfo = { driver, tableName };
  }

  /** Loaded rows in display order (filter / sort / pending edits applied) and the multi-cell selection. */
  exportSnapshot(): { columns: string[]; rows: Cell[][]; selection: { columns: string[]; rows: Cell[][] } | null } {
    const columns = this.cols.map((c) => c.name);
    const rows = this.order.map((ri) => columns.map((_, c) => this.getCell(ri, c)));
    const sel = this.selRect();
    let selection: { columns: string[]; rows: Cell[][] } | null = null;
    if (sel && (sel.r1 > sel.r0 || sel.c1 > sel.c0)) {
      selection = { columns: columns.slice(sel.c0, sel.c1 + 1), rows: rows.slice(sel.r0, sel.r1 + 1).map((r) => r.slice(sel.c0, sel.c1 + 1)) };
    }
    return { columns, rows, selection };
  }

  // ---------------------------------------------------------------- copy (v0.21: Copy as, board Y)

  /** The plain-copy format: Settings `grid.copyFormat` (Redis / Kafka / key viewer grids: always Tab-separated). */
  private defaultFormat(): CopyFormat {
    return this.opts.plainMenu ? "tsv" : getSettings().grid.copyFormat;
  }

  /** The selection as typed values (rows in display order × the selected columns), its dialect, table and key. */
  private copyInput(header = false, maxRows = Infinity): CopyInput | null {
    const sel = this.selRect();
    if (!sel || this.order.length === 0) return null;
    const r1 = Math.min(sel.r1, sel.r0 + maxRows - 1);
    const ctx = this.ctx;
    const columns: CopyColumn[] = [];
    for (let c = sel.c0; c <= sel.c1; c++) columns.push({ name: this.cols[c].name, typeName: this.cols[c].typeName, source: ctx ? ctx.colMap[c] : undefined });
    const n = this.n();
    const rows: Cell[][] = [];
    const keyRows: Cell[][] = [];
    const keyed = !!ctx && ctx.pk.length > 0 && ctx.pkIdx.length === ctx.pk.length && ctx.pkIdx.every((i) => i >= 0 && i < this.cols.length);
    for (let r = sel.r0; r <= r1; r++) {
      const ri = this.order[r];
      const out: Cell[] = [];
      for (let c = sel.c0; c <= sel.c1; c++) out.push(this.getCell(ri, c));
      rows.push(out);
      // the row's key as loaded (a pending edit of a key cell must not retarget the UPDATE)
      if (keyed && ctx) keyRows.push(ctx.pkIdx.map((i) => (ri < n ? this.rows[ri][i] : this.getCell(ri, i))));
    }
    const key = keyed && ctx ? { columns: ctx.pk.map((k, j) => ({ name: k, typeName: this.cols[ctx.pkIdx[j]].typeName, source: k })), rows: keyRows } : null;
    return { columns, rows, driver: this.exportInfo?.driver ?? "postgres", table: this.copyTable(), key, header };
  }

  /** INSERT / UPDATE target: the editable result's table, else the table of a simple SELECT; null = unknown. */
  private copyTable(): string | null {
    const d = this.exportInfo?.driver ?? "postgres";
    if (this.ctx) return tableRef(d, this.ctx.schema, this.ctx.table);
    const q = this.exportInfo?.tableName;
    if (!q) return null;
    const parts = splitQualified(q);
    if (!parts.length) return null;
    return tableRef(d, parts.length > 1 ? parts[parts.length - 2] : null, parts[parts.length - 1]);
  }

  /** Why SQL UPDATE is unavailable for this result (no key), or null. */
  private updateReason(): string | null {
    const ctx = this.ctx;
    const keyed = !!ctx && ctx.pk.length > 0 && ctx.pkIdx.every((i) => i >= 0);
    const why = updateUnavailable({ key: keyed && ctx ? { columns: ctx.pk.map((k) => ({ name: k, typeName: "" })), rows: [] } : null });
    return why && this.reason ? `${why} ${this.reason}.` : why;
  }

  /**
   * Copies the selection as `format`. `how`: "flash" (⌘C: the result pill says what was copied; TSV keeps today's
   * "Copied N cells"), "toast" (a menu pick / the preview's Copy: "Copied N rows as <format>").
   */
  private async copyAsFormat(format: CopyFormat, header: boolean, how: "flash" | "toast"): Promise<boolean> {
    const sel = this.selRect();
    if (!sel) return false;
    if (format === "update") {
      const why = this.updateReason();
      if (why) {
        toast(why, "info");
        return false;
      }
    }
    const nrows = sel.r1 - sel.r0 + 1;
    const cells = nrows * (sel.c1 - sel.c0 + 1);
    if (cells > LARGE_COPY_CELLS) {
      // never capped, but say why it takes a moment (and let the toast paint first)
      toast(`Copying ${cells.toLocaleString()} cells as ${copyFormatName(format)}…`, "info");
      await new Promise((r) => window.setTimeout(r, 30));
    }
    const input = this.copyInput(header);
    if (!input) return false;
    await copyText(extract(format, input));
    if (how === "toast") toast(copiedMessage(nrows, format), "ok");
    else if (format === "tsv") this.flash(`Copied ${cells.toLocaleString()} cell${cells === 1 ? "" : "s"}`);
    else this.flash(copiedMessage(nrows, format));
    return true;
  }

  /** ⌘C / Copy: the default format ("⌘C copies as"). */
  private copyDefault(): Promise<boolean> {
    return this.copyAsFormat(this.defaultFormat(), false, "flash");
  }

  /** ⇧⌘C / Copy with column names. */
  private copyWithNames(): Promise<boolean> {
    const w = withNamesFormat(this.defaultFormat());
    return this.copyAsFormat(w.format, w.header, "flash");
  }

  /** The Copy as entries (submenu of the cell menu, or the palette's menu). */
  private copyAsItems(): MenuItem[] {
    const plain = this.opts.plainMenu === true;
    const why = this.updateReason();
    return COPY_FORMATS.filter((f) => !plain || !f.sql).map((f): MenuItem => {
      const off = f.id === "update" && !!why;
      return {
        label: f.name,
        checked: lastCopyAs === f.id,
        hint: off ? "no key" : f.hint,
        disabled: off,
        title: off ? why ?? undefined : undefined,
        onActive: () => this.showPreview(f.id),
        onClick: () => {
          lastCopyAs = f.id;
          if (this.preview) this.showPreview(f.id);
          void this.copyAsFormat(f.id, false, "toast");
        },
      };
    });
  }

  /** Copy, Copy with column names, Copy as ▸ — the top of the cell menu. */
  private copyMenuItems(): MenuItem[] {
    return [
      { label: "Copy", icon: "copy", hint: formatBinding("Mod-C"), onClick: () => void this.copyDefault() },
      { label: "Copy with column names", icon: "copy", hint: shortcutLabel("copyWithHeaders"), onClick: () => void this.copyWithNames() },
      { label: "Copy as", icon: "copy", submenu: this.copyAsItems() },
    ];
  }

  /** Palette "Copy selection as…": the formats as a menu at the selection (false = nothing selected). */
  openCopyAsMenu(): boolean {
    const sel = this.selRect();
    if (!sel) {
      toast("Select cells in the result first", "info");
      return false;
    }
    this.focus();
    const host = this.scroller.getBoundingClientRect();
    const rowTop = host.top + (sel.r0 * ROW_H - this.scroller.scrollTop);
    const y = Math.max(host.top + 8, Math.min(rowTop + ROW_H, host.bottom - 40));
    showMenu(host.left + Math.min(this.rnW + 24, host.width / 2), y, this.copyAsItems(), { minWidth: 236, onClose: () => this.focus() });
    return true;
  }

  private openCopyFormatMenu(): void {
    const r = this.copyChip.getBoundingClientRect();
    const cur = getSettings().grid.copyFormat;
    const items: MenuItem[] = DEFAULT_COPY_CHOICES.map((f) => ({
      label: f.name,
      checked: f.id === cur,
      onClick: () => updateSettings((s) => (s.grid.copyFormat = f.id)),
    }));
    showMenu(r.right - 210, r.top - 6, items, { above: true, width: 210, className: "copyfmt-menu" });
  }

  private syncCopyChip(): void {
    const f = getSettings().grid.copyFormat;
    const name = this.copyChip.querySelector(".cf-name");
    if (name && name.textContent !== copyFormatName(f)) name.textContent = copyFormatName(f);
    const key = this.copyChip.querySelector(".cf-key");
    const label = formatBinding("Mod-C");
    if (key && key.textContent !== label) key.textContent = label;
    this.copyChip.title = `${label} copies the selected cells as ${copyFormatName(f)} — click to change`;
    this.copyChip.setAttribute("aria-label", `${label} copies as ${copyFormatName(f)}. Change the default copy format`);
  }

  // ---------------------------------------------------------------- Copy as preview (v0.21)

  /** Shows (or switches) the preview panel at the bottom of the result for `format`. */
  private showPreview(format: CopyFormat): void {
    this.previewFormat = format;
    if (!this.preview) {
      const title = h("b", { class: "gp-title" });
      const meta = h("span", { class: "gp-meta" });
      const table = h("span", { class: "gp-table mono" });
      const tableWrap = h("span", { class: "gp-table-wrap" }, h("span", { class: "gp-table-label" }, "Table"), table);
      const copy = h("button", { class: "pill-btn accent gp-copy", type: "button", onclick: () => void this.copyFromPreview() }, "Copy");
      const close = h("button", { class: "gp-x", type: "button", title: "Close preview", "aria-label": "Close preview", onclick: () => this.closePreview() }, "✕");
      const text = h("pre", { class: "gp-text mono", tabindex: "0", "aria-label": "Copy preview text" });
      const note = h("div", { class: "gp-note" });
      const el = h(
        "div",
        { class: "g-preview", role: "region", "aria-label": "Copy preview" },
        h("div", { class: "gp-head" }, title, meta, h("span", { class: "gp-spacer" }), tableWrap, copy, close),
        text,
        note,
      );
      this.preview = { el, title, meta, tableWrap, table, copy, text, note };
      this.el.insertBefore(el, this.pillWrap);
      this.el.classList.add("has-preview");
    }
    this.renderPreview();
  }

  private renderPreview(): void {
    const p = this.preview;
    const f = this.previewFormat;
    if (!p || !f) return;
    const sel = this.selRect();
    // the preview never builds more rows than it can show (copying always takes the whole selection)
    const input = this.copyInput(false, PREVIEW_ROWS + 1);
    if (!sel || !input) {
      this.closePreview();
      return;
    }
    const total = sel.r1 - sel.r0 + 1;
    p.title.textContent = `Preview · ${copyFormatName(f)}`;
    p.meta.textContent = selectionSize(total, input.columns.length);
    const sqlTable = f === "insert" || f === "update";
    p.tableWrap.hidden = !sqlTable;
    p.table.textContent = input.table ?? "<table>";
    p.tableWrap.title = input.table ? "Taken from the query" : "Unknown table: replace <table> after pasting";
    const why = f === "update" ? this.updateReason() : null;
    p.copy.disabled = !!why;
    p.copy.title = why ?? "";
    const pv = previewText(f, input);
    p.text.textContent = pv.text;
    p.note.textContent = pv.partial ? partialNote(total) : "";
    p.note.hidden = !pv.partial;
    if (!this.previewCopiedTimer) p.copy.textContent = "Copy";
    this.pillWrap.style.bottom = p.el.offsetHeight + 16 + "px";
  }

  private async copyFromPreview(): Promise<void> {
    const f = this.previewFormat;
    if (!f || !this.preview) return;
    if (!(await this.copyAsFormat(f, false, "toast"))) return;
    lastCopyAs = f;
    const btn = this.preview?.copy;
    if (!btn) return;
    btn.textContent = "Copied ✓";
    window.clearTimeout(this.previewCopiedTimer);
    this.previewCopiedTimer = window.setTimeout(() => {
      this.previewCopiedTimer = 0;
      if (this.preview) this.preview.copy.textContent = "Copy";
    }, 1600);
  }

  /** The selection changed: the open preview follows it (debounced). */
  private schedulePreview(): void {
    if (!this.preview) return;
    window.clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(() => this.renderPreview(), 60);
  }

  private closePreview(): void {
    window.clearTimeout(this.previewTimer);
    this.previewFormat = null;
    if (!this.preview) return;
    this.preview.el.remove();
    this.preview = null;
    this.el.classList.remove("has-preview");
    this.pillWrap.style.bottom = "";
  }

  private flashTimer = 0;
  private flash(msg: string): void {
    this.metaEl.textContent = msg;
    this.metaEl.classList.add("flash");
    window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => {
      this.flashTimer = 0;
      this.metaEl.classList.remove("flash");
      this.metaEl.textContent = this.meta;
    }, 1600);
  }

  // ---------------------------------------------------------------- context menu

  private onContextMenu(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    if (!t.closest(".g-body") || t.closest(".g-edit")) return;
    e.preventDefault();
    this.commitEdit();
    const p = this.hit(e);
    if (!p) return;
    const sel = this.selRect();
    const inside = !!sel && p.r >= sel.r0 && p.r <= sel.r1 && (p.c < 0 || (p.c >= sel.c0 && p.c <= sel.c1));
    if (!inside) {
      const last = this.cols.length - 1;
      if (p.c < 0) {
        this.anchor = { r: p.r, c: 0 };
        this.head = { r: p.r, c: last };
      } else this.anchor = this.head = p;
      this.schedule();
      this.updateBar();
    }
    const editable = this.editable();
    const cell = this.head;
    const ri = cell ? this.order[cell.r] : undefined;
    const canEditCell = editable && !!cell && ri !== undefined && this.cellEditable(ri, cell.c);
    const anyDeleted = (() => {
      const s2 = this.selRect();
      if (!s2) return false;
      for (let r = s2.r0; r <= s2.r1; r++) if (this.deleted.has(this.order[r])) return true;
      return false;
    })();
    if (this.opts.plainMenu) {
      showMenu(e.clientX, e.clientY, this.copyMenuItems(), { minWidth: 230 });
      return;
    }
    const changed = this.pendingCells().length;
    showMenu(e.clientX, e.clientY, [
      ...this.copyMenuItems(),
      { sep: true },
      { label: "Export…", icon: "download", hint: MODK + "⇧E", onClick: () => this.cb.onExport(true) },
      { sep: true },
      { label: "Open value", icon: "view", hint: "⇧↵", disabled: !cell || cell.c < 0, onClick: () => this.openValueViewer() },
      { label: "Edit cell", icon: "pencil", hint: "↵", disabled: !canEditCell, onClick: () => cell && this.startEdit(cell) },
      ...(changed ? [{ label: changed > 1 ? "Revert cells" : "Revert cell", icon: "undo", onClick: () => this.revertCells() }] : []),
      { label: "Set NULL", icon: "x", disabled: !editable, onClick: () => this.nullSelected() },
      ...this.columnItems(p),
      ...this.filterItems(p),
      { sep: true },
      { label: anyDeleted ? "Restore row" : "Delete row", icon: anyDeleted ? "undo" : "minus", danger: !anyDeleted, disabled: !editable, onClick: () => this.deleteSelected() },
      { label: "Duplicate row", icon: "copy", disabled: !editable, title: "Copies the selected rows as new rows, without the primary key", onClick: () => this.duplicateSelected() },
      { label: "Add row", icon: "plus", disabled: !editable, onClick: () => this.addRow() },
    ], { minWidth: 230 });
  }

  // ---------------------------------------------------------------- editing

  /**
   * v0.20: the second press of a double-click on a cell starts the inline editor (long / JSON / binary values: the
   * value viewer), on the press itself. `dblclick` is only sent when the browser pairs the presses and releases with
   * the same node; the first press re-rendered the grid (selection), which moved / replaced that node, so the first
   * double-click after selecting a cell was often lost and only Enter opened the editor.
   */
  private onMouseDown(e: MouseEvent): void {
    if (e.button !== 0 || e.detail !== 2) return;
    const t = e.target as HTMLElement;
    if (!t.closest(".g-body") || t.closest(".g-edit")) return;
    const p = this.hit(e);
    const ri = p && p.c >= 0 ? this.order[p.r] : undefined;
    const viewer = !!p && ri !== undefined && wantsViewer(this.cols[p.c]?.typeName ?? "", this.getCell(ri, p.c));
    const act = doubleClickAction(e.detail, ri === undefined ? null : p, viewer);
    if (act === "none" || !p) return;
    // the press's default action (focus the grid) would otherwise run after us and blur the inline editor
    e.preventDefault();
    this.dragging = false;
    if (act === "viewer") {
      this.anchor = this.head = p;
      this.schedule();
      this.openValueViewer();
      return;
    }
    this.startEdit(p);
  }

  // ---------------------------------------------------------------- value viewer (v0.16)

  /** Opens the value viewer on the selected cell (⇧↵, double-click on long values, "Open value"). */
  openValueViewer(): void {
    this.commitEdit();
    // The viewer's code loads the first time it is asked for.
    if (this.viewer) return this.showViewer();
    void (this.viewerLoad ??= import("./valueViewer").then(({ ValueViewer }) => {
      this.viewer ??= new ValueViewer({
        current: () => this.viewerCell(),
        save: (ri, c, text) => {
          if (!this.cellEditable(ri, c)) return;
          const orig = this.getCell(ri, c);
          if (orig !== null && String(orig) === text) return;
          this.setCell(ri, c, this.parseValue(c, text, orig));
          this.flash("Saved to the grid — Submit to write it");
        },
        closed: () => {
          this.el.classList.remove("vv-open");
          this.schedule();
        },
        focusGrid: () => this.focus(),
      });
      if (!this.viewer.el.isConnected) this.el.appendChild(this.viewer.el);
      this.showViewer();
    }));
  }

  private showViewer(): void {
    if (!this.viewer) return;
    if (!this.head && this.order.length && this.cols.length) this.anchor = this.head = { r: 0, c: 0 };
    this.el.classList.add("vv-open");
    this.viewer.show();
    this.schedule();
  }

  private viewerCell(): ViewerCell | null {
    const p = this.head;
    if (!p || p.c < 0 || p.c >= this.cols.length) return null;
    const ri = this.order[p.r];
    if (ri === undefined) return null;
    const n = this.n();
    let rowLabel = ri >= n ? "new row" : `row ${ri + 1 + (this.paging ? this.paging.offset : 0)}`;
    const ctx = this.ctx;
    if (ctx && ri < n && ctx.pk.length === 1 && ctx.pkIdx[0] !== undefined) rowLabel += ` · ${ctx.pk[0]} ${String(this.rows[ri][ctx.pkIdx[0]])}`;
    const editable = this.editable() && this.cellEditable(ri, p.c);
    const reason = !this.editable() ? this.reason || "Read-only result" : this.deleted.has(ri) ? "Row is marked for deletion" : "Computed column is read-only";
    return { ri, c: p.c, column: this.cols[p.c].name, typeName: this.cols[p.c].typeName, value: this.getCell(ri, p.c), editable, reason, rowLabel };
  }

  private startEdit(p: Pos): void {
    this.commitEdit();
    if (!this.editable()) {
      this.flash(this.reason || "Read-only result");
      return;
    }
    const ri = this.order[p.r];
    if (ri === undefined || !this.cellEditable(ri, p.c)) {
      this.flash(this.deleted.has(ri) ? "Row is marked for deletion" : "Computed column is read-only");
      return;
    }
    const v = this.getCell(ri, p.c);
    const input = h("input", { class: "g-edit", type: "text", spellcheck: false });
    input.value = v === null ? "" : String(v);
    input.placeholder = v === null ? "NULL" : "";
    input.dataset.r = String(p.r);
    input.dataset.c = String(p.c);
    input.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (ev.key === "Enter") {
        ev.preventDefault();
        this.commitEdit();
        this.move(1, 0, false);
        this.focus();
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        this.cancelEdit();
        this.focus();
      } else if (ev.key === "Tab") {
        ev.preventDefault();
        this.commitEdit();
        this.move(0, ev.shiftKey ? -1 : 1, false);
        this.focus();
      }
    });
    input.addEventListener("blur", () => this.commitEdit());
    input.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    this.editor = input;
    this.anchor = this.head = p;
    this.body.appendChild(input);
    this.positionEditor();
    input.focus();
    input.select();
    this.schedule();
  }

  private positionEditor(): void {
    const ed = this.editor;
    if (!ed) return;
    const r = Number(ed.dataset.r);
    const c = Number(ed.dataset.c);
    let left = this.rnW;
    for (let i = 0; i < c; i++) left += this.widths[i];
    ed.style.top = r * ROW_H + "px";
    ed.style.left = left + "px";
    ed.style.width = this.widths[c] + "px";
    ed.style.height = ROW_H + "px";
  }

  private cancelEdit(): void {
    const ed = this.editor;
    if (!ed) return;
    this.editor = null;
    ed.remove();
  }

  private parseValue(c: number, text: string, orig: Cell): Cell {
    if (text === "" && orig === null) return null;
    const type = this.cols[c].typeName;
    if (/^null$/i.test(text) && orig === null) return null;
    if (BOOL_TYPE.test(type)) {
      if (/^(true|t|1)$/i.test(text)) return true;
      if (/^(false|f|0)$/i.test(text)) return false;
    }
    if (NUMERIC_TYPE.test(type) && /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(text.trim())) {
      const num = Number(text);
      if (Number.isSafeInteger(num) || String(num) === text.trim()) return num;
    }
    return text;
  }

  private commitEdit(): void {
    const ed = this.editor;
    if (!ed) return;
    this.editor = null;
    const r = Number(ed.dataset.r);
    const c = Number(ed.dataset.c);
    const text = ed.value;
    ed.remove();
    const ri = this.order[r];
    if (ri === undefined) return;
    const orig = this.getCell(ri, c);
    if (orig !== null && String(orig) === text) return;
    this.setCell(ri, c, this.parseValue(c, text, orig));
  }

  private setCell(ri: number, c: number, v: Cell): void {
    const n = this.n();
    if (ri >= n) {
      const ins = this.inserts[ri - n];
      ins.cells[c] = v;
      ins.touched.add(c);
    } else {
      let o = this.overrides.get(ri);
      if (this.rows[ri][c] === v) {
        if (o) {
          o.delete(c);
          if (o.size === 0) this.overrides.delete(ri);
        }
      } else {
        if (!o) this.overrides.set(ri, (o = new Map()));
        o.set(c, v);
      }
    }
    if (this.sortCol === c || this.filter) this.rebuildOrder();
    this.updateBar();
    this.schedule();
  }

  private addRow(): void {
    if (!this.editable()) return;
    this.commitEdit();
    this.showInserts([{ cells: this.cols.map(() => null), touched: new Set() }]);
  }

  /** New rows with the values of the selected ones; the primary key is left out (the database fills it, or the user). */
  private duplicateSelected(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    this.commitEdit();
    const n = this.n();
    const copies = this.selectedRows().map((ri): InsertRow => {
      const row: InsertRow = { cells: this.cols.map(() => null), touched: new Set() };
      ctx.colMap.forEach((name, c) => {
        if (name === null || ctx.pk.includes(name)) return;
        // left out = the column's default
        if (ri >= n ? !this.inserts[ri - n].touched.has(c) : this.overrides.get(ri)?.get(c) === USE_DEFAULT) return;
        row.cells[c] = this.getCell(ri, c);
        row.touched.add(c);
      });
      return row;
    });
    if (copies.length) this.showInserts(copies);
  }

  /** Adds pending new rows and selects the first one. */
  private showInserts(added: InsertRow[]): void {
    this.inserts.push(...added);
    this.rebuildOrder();
    const r = this.order.length - added.length;
    const c = Math.max(0, (this.ctx as EditContext).colMap.findIndex((x) => x !== null));
    this.anchor = this.head = { r, c };
    this.scroller.scrollTop = this.scroller.scrollHeight;
    this.scrollTo(this.head);
    this.schedule();
    this.focus();
  }

  private deleteSelected(): void {
    const sel = this.selRect();
    if (!sel || !this.editable()) return;
    this.commitEdit();
    const n = this.n();
    const ris: number[] = [];
    for (let r = sel.r0; r <= sel.r1; r++) ris.push(this.order[r]);
    const existing = ris.filter((x) => x < n);
    const newIdx = ris.filter((x) => x >= n).map((x) => x - n).sort((a, b) => b - a);
    for (const k of newIdx) this.inserts.splice(k, 1);
    if (existing.length) {
      const allDeleted = existing.every((x) => this.deleted.has(x));
      for (const x of existing) {
        if (allDeleted) this.deleted.delete(x);
        else {
          this.deleted.add(x);
          this.overrides.delete(x);
        }
      }
    }
    this.rebuildOrder();
  }

  private nullSelected(): void {
    const sel = this.selRect();
    if (!sel || !this.editable()) return;
    this.commitEdit();
    for (const ri of this.selectedRows()) for (let c = sel.c0; c <= sel.c1; c++) if (this.cellEditable(ri, c)) this.setCell(ri, c, null);
  }

  /**
   * The selected rows by index. Loops that change cells must take them up front: with a filter or a sort every change
   * can re-order the shown rows, and the next display row would be another one than the user selected.
   */
  private selectedRows(): number[] {
    const sel = this.selRect();
    return sel ? this.order.slice(sel.r0, sel.r1 + 1) : [];
  }

  /** Menu items for the clicked column; each writes that column in every selected row. */
  private columnItems(p: Pos): MenuItem[] {
    const ctx = this.ctx;
    const name = ctx?.colMap[p.c];
    if (!ctx || !name || !this.exportInfo) return [];
    const driver = this.exportInfo.driver;
    const type = ctx.types[name] ?? "";
    const ri = this.order[p.r];
    const disabled = !this.cellEditable(ri, p.c);
    const items: MenuItem[] = [];

    const def = columnDefault(driver, ctx.defaults[name]);
    const text = ctx.defaults[name] ?? "";
    // a new row gets its default by leaving the column out, whatever it is
    const why = "why" in def && !(ri >= this.n() && text) ? def.why : null;
    items.push({
      label: "Set Default",
      icon: "refresh",
      hint: text.length > 28 ? text.slice(0, 27) + "…" : text,
      title: why ?? (text ? `DEFAULT ${text}` : undefined),
      disabled: disabled || why !== null,
      onClick: () => this.defaultSelected(p.c),
    });
    const at = new Date();
    const now = nowValue(type, driver, at);
    if (now !== null) {
      items.push({ label: "Set Now", icon: "clock", hint: now, disabled, onClick: () => this.fillColumn(p.c, this.constant(() => nowValue(type, driver, new Date()))) });
      const utc = nowValue(type, driver, at, true);
      if (utc !== null && utc !== now) items.push({ label: "Set Now (UTC)", icon: "clock", hint: utc, disabled, onClick: () => this.fillColumn(p.c, this.constant(() => nowValue(type, driver, new Date(), true))) });
    }
    if (isUuidType(type)) items.push({ label: "Generate UUID", icon: "key", disabled, onClick: () => this.fillColumn(p.c, () => newUuid()) });
    if (isBoolType(type)) items.push({ label: "Toggle true / false", icon: "check", disabled, onClick: () => this.fillColumn(p.c, (v) => toggled(v, driver)) });
    return items;
  }

  /** One value for every row of a fill. */
  private constant(make: () => Cell): () => Cell {
    const v = make();
    return () => v;
  }

  /** Sets column `c` of the selected rows to `value(current)` (undefined = leave the cell). */
  private fillColumn(c: number, value: (v: Cell) => Cell | undefined): void {
    this.commitEdit();
    for (const ri of this.selectedRows()) {
      if (!this.cellEditable(ri, c)) continue;
      const v = value(this.getCell(ri, c));
      if (v !== undefined) this.setCell(ri, c, v);
    }
  }

  private defaultSelected(c: number): void {
    const name = this.ctx?.colMap[c];
    if (!name || !this.exportInfo) return;
    const def = columnDefault(this.exportInfo.driver, this.ctx?.defaults[name]);
    this.commitEdit();
    for (const ri of this.selectedRows()) {
      if (!this.cellEditable(ri, c)) continue;
      if (ri >= this.n()) this.clearPending(ri, c);
      else if ("why" in def) continue;
      else if (def.value !== USE_DEFAULT) this.setCell(ri, c, def.value);
      else {
        const o = this.overrides.get(ri) ?? new Map<number, Cell | typeof USE_DEFAULT>();
        this.overrides.set(ri, o.set(c, USE_DEFAULT));
      }
    }
    this.rebuildOrder();
  }

  private filterItems(p: Pos): MenuItem[] {
    const f = p.c >= 0 ? this.cb.filterBy?.(p.c) : null;
    if (!f) return [];
    const v = this.getCell(this.order[p.r], p.c);
    const why = "why" in f ? f.why : null;
    return [{ sep: true }, { label: "Filter by this value", icon: "filter", disabled: why !== null, title: why ?? undefined, onClick: () => "run" in f && f.run(v) }];
  }

  /** Selected cells with a pending change, as [row, column]. */
  private pendingCells(): [number, number][] {
    const sel = this.selRect();
    const out: [number, number][] = [];
    if (!sel) return out;
    const n = this.n();
    for (const ri of this.selectedRows()) {
      const changed = ri >= n ? this.inserts[ri - n].touched : this.overrides.get(ri);
      for (let c = sel.c0; c <= sel.c1; c++) if (changed?.has(c)) out.push([ri, c]);
    }
    return out;
  }

  private clearPending(ri: number, c: number): void {
    const n = this.n();
    if (ri >= n) {
      this.inserts[ri - n].cells[c] = null;
      this.inserts[ri - n].touched.delete(c);
      return;
    }
    const o = this.overrides.get(ri);
    o?.delete(c);
    if (o?.size === 0) this.overrides.delete(ri);
  }

  private revertCells(): void {
    for (const [ri, c] of this.pendingCells()) this.clearPending(ri, c);
    this.rebuildOrder();
  }

  private revert(): void {
    this.cancelEdit();
    this.overrides.clear();
    this.inserts = [];
    this.deleted.clear();
    this.rebuildOrder();
  }

  buildEdits(): RowEdit[] {
    const ctx = this.ctx;
    if (!ctx) return [];
    const edits: RowEdit[] = [];
    const n = this.n();
    const keyOf = (ri: number): { key: Record<string, Cell>; types: Record<string, string> } => {
      const key: Record<string, Cell> = {};
      const types: Record<string, string> = {};
      ctx.pk.forEach((k, j) => {
        key[k] = this.rows[ri][ctx.pkIdx[j]];
        types[k] = ctx.types[k] ?? "";
      });
      return { key, types };
    };
    for (const [ri, o] of this.overrides) {
      if (this.deleted.has(ri) || ri >= n) continue;
      const { key, types } = keyOf(ri);
      const changes: Record<string, Cell> = {};
      const defaults: string[] = [];
      for (const [c, v] of o) {
        const name = ctx.colMap[c];
        if (name === null) continue;
        if (v === USE_DEFAULT) {
          defaults.push(name);
          continue;
        }
        changes[name] = v;
        types[name] = ctx.types[name] ?? "";
      }
      if (Object.keys(changes).length || defaults.length) edits.push({ kind: "update", schema: ctx.schema, table: ctx.table, key, changes, columnTypes: types, ...(defaults.length ? { defaults } : {}) });
    }
    for (const ins of this.inserts) {
      const changes: Record<string, Cell> = {};
      const types: Record<string, string> = {};
      for (const c of ins.touched) {
        const name = ctx.colMap[c];
        if (name === null) continue;
        changes[name] = ins.cells[c];
        types[name] = ctx.types[name] ?? "";
      }
      edits.push({ kind: "insert", schema: ctx.schema, table: ctx.table, key: {}, changes, columnTypes: types });
    }
    for (const ri of this.deleted) {
      const { key, types } = keyOf(ri);
      edits.push({ kind: "delete", schema: ctx.schema, table: ctx.table, key, changes: {}, columnTypes: types });
    }
    return edits;
  }

  private async submit(): Promise<void> {
    if (this.submitting || !this.hasPending()) return;
    this.commitEdit();
    const edits = this.buildEdits();
    if (edits.length === 0) return;
    this.submitting = true;
    this.updateBar();
    try {
      await this.cb.onSubmit(edits);
    } finally {
      this.submitting = false;
      this.updateBar();
    }
  }

  // ---------------------------------------------------------------- toolbar state

  private updateBar(): void {
    this.updatePager();
    this.viewer?.update();
    const total = this.rows.length + this.inserts.length;
    const shown = this.order.length;
    this.countEl.textContent = this.opts.countLabel
      ? this.opts.countLabel(shown, total, this.truncated)
      : shown === total
        ? `${total.toLocaleString()} row${total === 1 ? "" : "s"}`
        : `${shown.toLocaleString()} of ${total.toLocaleString()} rows`;
    const editable = this.editable();
    const pending = this.pendingCount();
    this.btnAdd.hidden = !editable;
    this.roChip.hidden = editable || this.opts.hideReadOnlyChip === true;
    this.roChip.title = this.reason || "This result can't be edited";
    this.btnLoadMore.hidden = !this.truncated;
    this.btnLoadMore.title = this.opts.loadMoreTitle ?? `Showing the first ${this.maxRows.toLocaleString()} rows — load ${(this.maxRows * 2).toLocaleString()}`;
    this.pendGroup.hidden = !editable || pending === 0;
    this.pill.classList.toggle("has-pending", editable && pending > 0);
    this.btnSubmit.disabled = pending === 0 || this.submitting;
    this.btnRevert.disabled = pending === 0 || this.submitting;
    this.btnDelete.disabled = !this.selRect();
    this.btnNull.disabled = !this.selRect();
    this.pendingEl.textContent = pending ? `${pending} pending` : "";
    if (this.filter) this.filterWrap.classList.add("open");
    this.syncCopyChip();
    this.schedulePreview();
  }
}
