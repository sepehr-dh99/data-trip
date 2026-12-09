// ERD diagram (v0.24, board Z): a read-only tab drawing a database / schema / set of tables as cards and
// crow's-foot lines. Columns and keys come from the explorer's introspection, foreign keys (with their rules) and
// indexes from the relations catalog (backend schema_relations). Drag cards, pan, zoom, fit, minimap; columns
// All / Keys / Names; color and group by schema; start from a table and add related tables level by level; click a
// column to trace its FK path, hover a line for its details (Copy JOIN); export PNG / SVG / Mermaid / DBML /
// PlantUML. The layout is saved locally per data source + database + scope. Nothing here changes the database:
// Edit table… opens the table designer, which shows its SQL before anything runs.
// Loaded on first use (erdOpen.ts).
import "../styles/erd.css";
import { api } from "../api";
import type { RelationFk, RelationIndex, RelationPart, SchemaNode } from "../types";
import { clear, copyText, errMsg, h, icon } from "./dom";
import type { TabPane } from "./tabs";
import { store } from "./state";
import { toast } from "./toast";
import { showMenu } from "./menu";
import { matchAction, shortcutLabel } from "./keymap";
import { dataBadge } from "./icons";
import { prodOptions, prodTagClass } from "./prodSafety";
import type { DbTarget } from "./dataTools";
import { consoleDb, dataHost, isSqlDriver, sessionFor } from "./dataTools";
import { openDesigner, showDdl } from "./dataActions";
import { openTableSql } from "./sqlTemplates";
import { pushRecent } from "./prefs";
import { isDesktop, save } from "../platform";
import { displayPath } from "../webClient";
import type { ErdFk, ErdModel, Levels } from "./erdModel";
import {
  KEYS_ONLY_OVER,
  PICK_START_OVER,
  buildModel,
  cardinalityText,
  colKey,
  displayName,
  distances,
  fkPath,
  indexText,
  keyParts,
  neighbors,
  suggestStarts,
  tableKey,
  unindexedFks,
  visibleFks,
  visibleTables,
  withRelated,
} from "./erdModel";
import type { LEdge, LNode, Pos } from "./erdLayout";
import { layeredLayout } from "./erdLayout";
import type { ColsMode } from "./erdGeom";
import { CARD_W, cardHeight, cardRows, edgeGeom, rowY } from "./erdGeom";
import type { SvgCard, SvgFrame } from "./erdSvg";
import { diagramSvg } from "./erdSvg";
import type { TextFormat } from "./erdExport";
import { TEXT_EXT, exportText } from "./erdExport";
import { joinSql } from "./erdSql";
import type { SavedLayout } from "./erdStore";
import { clearPositions, loadLayout, saveLayout } from "./erdStore";
import type { DiagramRequest } from "./erdOpen";
import { diagramKey, scopeId } from "./erdOpen";

const SCHEMA_COLORS = ["#8fb4ff", "#ffc56b", "#6ee08f", "#d9a6ff", "#ff9aab", "#7fd8d8", "#f0a36e", "#b4c2ff", "#e3e37a", "#a0e0b8"];
const ZOOMS = [0.1, 0.15, 0.2, 0.25, 0.33, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 2];
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2;
/** Table list rows shown without a filter (per schema) / with one. */
const LIST_PER_SCHEMA = 60;
const LIST_FILTERED = 300;

type ExportFormat = "png" | "svg" | TextFormat;
const FORMAT_LABEL: Record<ExportFormat, string> = { png: "PNG", svg: "SVG", mermaid: "Mermaid", dbml: "DBML", plantuml: "PlantUML" };

type StepState = "todo" | "run" | "ok" | "fail";
interface Step {
  label: string;
  state: StepState;
  meta: string;
}

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));
const hhmm = (t: number): string => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const plural = (n: number, one: string, many = one + "s"): string => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const SVGNS = "http://www.w3.org/2000/svg";

function toHex(bytes: Uint8Array): string {
  const tab: string[] = [];
  for (let i = 0; i < 256; i++) tab.push(i.toString(16).padStart(2, "0"));
  const out: string[] = new Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = tab[bytes[i]];
  return out.join("");
}

export class ErdPane implements TabPane {
  readonly kind = "diagram" as const;
  readonly el: HTMLElement;
  readonly controls: HTMLElement = h("div", { class: "cap-controls erd-controls" });
  readonly tabIcon = { icon: "diagram", cls: "tt-diagram" };
  readonly diagramKey: string;
  title: string;
  connId: string;
  database: string | null;

  private req: DiagramRequest;
  private scope: string;
  private seq = 0;
  private sid: string | null = null;
  private status: "loading" | "ready" | "error" = "loading";
  private loadError = "";
  private steps: Step[] = [];
  private t0 = 0;
  private schemas: SchemaNode[] = [];
  private fkList: RelationFk[] | null = null;
  private ixList: RelationIndex[] | null = null;
  private partErrors = new Map<RelationPart, string>();
  private m: ErdModel | null = null;

  // what is drawn
  private base: string[] = [];
  private focusKey: string | null = null;
  private levels: Levels = 1;
  private added = new Set<string>();
  private removed = new Set<string>();
  private drawAll = false;
  private visible: string[] = [];
  private visibleSet = new Set<string>();
  private fksShown: ErdFk[] = [];
  private lastVisible = "";

  // layout and view
  private pos = new Map<string, Pos>();
  private heights = new Map<string, number>();
  private collapsed = new Set<string>();
  private moved = false;
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private fitPending = true;
  private savedAt: number | null = null;
  private saveTimer = 0;
  private cols: ColsMode = "all";
  private colsChosen = false;
  private color = true;
  private group = false;

  // interaction
  private find = "";
  private selT: string | null = null;
  private selCol: string | null = null;
  private hoverEdge: string | null = null;
  private pinned = false;
  private hintUnindexed = false;
  private tipTimer = 0;
  private sideOpen = false;
  private listQuery = "";
  private exportOpen = false;
  private fmt: ExportFormat = "mermaid";
  private exTypes = true;
  private exScale2 = true;
  private exTransparent = false;

  // DOM
  private canvas = h("div", { class: "erd-canvas", tabindex: "0", "aria-label": "Diagram" });
  private world = h("div", { class: "erd-world" });
  private framesEl = h("div", { class: "erd-frames" });
  private edgesSvg = document.createElementNS(SVGNS, "svg") as SVGSVGElement;
  private cardsEl = h("div", { class: "erd-cards" });
  private overlay = h("div", { class: "erd-overlay" });
  private banner = h("div", { class: "erd-banners" });
  private tip = h("div", { class: "erd-tip", role: "tooltip", hidden: true });
  private mini = h("div", { class: "erd-mini", "aria-label": "Minimap", hidden: true });
  private miniView = h("span", { class: "erd-mini-view" });
  private zoomLabel = h("span", { class: "erd-zoom-label" });
  private legend: HTMLElement;
  private side = h("aside", { class: "erd-side", "aria-label": "Tables", hidden: true });
  private exportEl = h("aside", { class: "erd-export", "aria-label": "Export diagram", hidden: true });
  private findInput: HTMLInputElement;
  private segBtns = new Map<ColsMode, HTMLButtonElement>();
  private btnColor: HTMLButtonElement;
  private btnGroup: HTMLButtonElement;
  private btnTables: HTMLButtonElement;
  private btnExport: HTMLButtonElement;
  private scopeEl = h("span", { class: "erd-scope" });
  private countEl = h("button", { class: "erd-count", type: "button" });
  private savedEl = h("span", { class: "erd-saved" });
  private cardEls = new Map<string, HTMLElement>();
  private edgeEls = new Map<string, SVGGElement>();
  private edgesOf = new Map<string, ErdFk[]>();

  constructor(req: DiagramRequest) {
    this.req = req;
    this.connId = req.connId;
    this.database = consoleDb(req.connId, req.database);
    this.diagramKey = diagramKey(req);
    this.scope = scopeId(req.scope);
    this.title = this.scopeTitle() + " — Diagram";
    const e = store.conns.get(req.connId);
    this.edgesSvg.setAttribute("class", "erd-edges");
    this.edgesSvg.setAttribute("width", "1");
    this.edgesSvg.setAttribute("height", "1");
    this.findInput = h("input", {
      type: "search",
      placeholder: "Find table",
      "aria-label": "Find table",
      spellcheck: false,
      oninput: () => {
        this.find = this.findInput.value.trim().toLowerCase();
        this.paintState();
      },
      onkeydown: (ev: KeyboardEvent) => {
        if (ev.key === "Enter") this.centerOnFind();
        if (ev.key === "Escape" && this.findInput.value) {
          ev.stopPropagation();
          this.findInput.value = "";
          this.find = "";
          this.paintState();
        }
      },
    });
    const seg = h("div", { class: "seg erd-seg", role: "radiogroup", "aria-label": "Columns" });
    for (const [mode, label] of [["all", "All"], ["keys", "Keys"], ["names", "Names"]] as [ColsMode, string][]) {
      const b = h("button", { class: "seg-btn", type: "button", role: "radio", onclick: () => this.setCols(mode) }, label);
      this.segBtns.set(mode, b);
      seg.appendChild(b);
    }
    const pill = (label: (string | Node)[], onclick: () => void, title: string): HTMLButtonElement => h("button", { class: "erd-pill", type: "button", title, onclick }, ...label);
    this.btnColor = pill([h("span", { class: "erd-dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")), "Color"], () => this.toggleColor(), "Color cards by schema");
    this.btnGroup = pill(["▢ Group"], () => this.toggleGroup(), "Group cards into schema frames");
    this.btnTables = pill(["☰ Tables"], () => this.toggleSide(), "Table list: start from a table, pick tables");
    this.btnExport = pill(["Export ▾"], () => this.toggleExport(), "Export the diagram and manage its layout");
    const prod = prodOptions(e?.config);
    const bar = h(
      "div",
      { class: "erd-bar" },
      h(
        "div",
        { class: "erd-src" },
        e ? dataBadge(e.config, "erd-badge", 11) : null,
        h("span", { class: "erd-conn" }, e?.config.name ?? ""),
        prod ? h("span", { class: "badge-tag prod-tag " + prodTagClass(prod.color) }, "PROD") : null,
        req.database ? h("span", { class: "erd-crumb-sep" }, "›") : null,
        req.database ? h("span", { class: "erd-db" }, req.database) : null,
        h("span", { class: "erd-crumb-sep" }, "›"),
        this.scopeEl,
      ),
      h("div", { class: "spacer" }),
      h("label", { class: "erd-find" }, icon("search", 12), this.findInput),
      seg,
      this.btnColor,
      this.btnGroup,
      this.btnTables,
      pill(["Auto layout"], () => this.autoLayout(), "Lay the cards out again (forgets moved positions)"),
      this.btnExport,
    );
    this.legend = h(
      "div",
      { class: "erd-legend", "aria-hidden": "true" },
      h("span", null, h("b", { class: "k-pk" }, "PK"), " primary"),
      h("span", null, h("b", { class: "k-fk" }, "FK"), " foreign"),
      h("span", null, h("b", { class: "k-uq" }, "UQ"), " unique"),
      h("span", null, h("b", { class: "k-ix" }, "IX"), " indexed"),
      h("span", null, h("span", { class: "mono" }, "?"), " nullable"),
      this.legendGlyph(false),
      h("span", null, "one → many"),
      this.legendGlyph(true),
      h("span", null, "optional"),
    );
    const zoomBar = h(
      "div",
      { class: "erd-zoom" },
      h("button", { class: "erd-zbtn", type: "button", "aria-label": "Zoom out", onclick: () => this.stepZoom(-1) }, "−"),
      this.zoomLabel,
      h("button", { class: "erd-zbtn", type: "button", "aria-label": "Zoom in", onclick: () => this.stepZoom(1) }, "+"),
      h("button", { class: "erd-fit", type: "button", onclick: () => this.fit(true) }, "Fit"),
    );
    this.mini.appendChild(this.miniView);
    this.world.append(this.framesEl, this.edgesSvg, this.cardsEl);
    this.canvas.append(this.world, this.banner, this.overlay, this.legend, h("div", { class: "erd-corner" }, this.mini, zoomBar), this.tip);
    this.el = h("div", { class: "erd-pane" }, bar, h("div", { class: "erd-main" }, this.side, this.canvas, this.exportEl));
    this.controls.append(this.countEl, h("span", { class: "erd-sep", "aria-hidden": "true" }), this.savedEl);
    this.countEl.addEventListener("click", () => {
      if (!this.m || !unindexedFks(this.fksShown).length) return;
      this.hintUnindexed = !this.hintUnindexed;
      this.paintState();
    });
    this.wire();
    this.syncToolbar();
    this.renderControls();
    void this.load();
  }

  // ------------------------------------------------------------------ TabPane

  get effectiveDatabase(): string | null {
    return this.req.database ?? store.conns.get(this.connId)?.defaultDb ?? null;
  }
  get isRunning(): boolean {
    return this.status === "loading";
  }
  focus(): void {
    this.canvas.focus({ preventScroll: true });
    if (this.fitPending && this.status === "ready") requestAnimationFrame(() => this.fit(false));
  }
  async dispose(): Promise<void> {
    window.clearTimeout(this.saveTimer);
    this.flushSave();
  }
  dropSession(): void {}
  updateSchema(): void {
    // the explorer was refreshed: read the catalog again, keep the layout
    if (this.status === "ready") void this.load(["indexes", "foreignKeys"], false);
  }
  async switchDatabase(): Promise<void> {
    toast("A diagram shows one database — open Show diagram on another one", "info");
  }
  async switchConnection(): Promise<void> {}
  currentSchemaName(): string | null {
    const s = this.req.scope;
    if (s.kind === "schema") return s.schema;
    if (s.kind === "focus") return s.table.schema;
    return store.defaultSchemaFor(this.connId, this.database);
  }
  async setDefaultSchema(): Promise<void> {}

  // ------------------------------------------------------------------ naming

  private scopeTitle(): string {
    const s = this.req.scope;
    const e = store.conns.get(this.req.connId);
    switch (s.kind) {
      case "database":
        return this.req.database ?? e?.defaultDb ?? e?.config.name ?? "Database";
      case "schema":
        return s.schema;
      case "tables":
        return s.tables.length === 1 ? s.tables[0].name + (s.related ? " + related" : "") : `${s.tables.length} tables${s.related ? " + related" : ""}`;
      case "focus":
        return s.table.name + " + related";
    }
  }

  private driver(): "postgres" | "mysql" | "mssql" | "sqlite" {
    const d = store.conns.get(this.connId)?.config.driver;
    return d === "mysql" || d === "mssql" || d === "sqlite" ? d : "postgres";
  }

  private sourceLabel(): string {
    const e = store.conns.get(this.connId);
    return `${e?.config.name ?? ""}${this.req.database ? " › " + this.req.database : ""}`;
  }

  // ------------------------------------------------------------------ loading

  private initSteps(full: boolean): void {
    const prev = this.steps;
    const keep = (i: number): Step | undefined => (full ? undefined : prev[i]);
    this.steps = [
      keep(0) ?? { label: "Columns", state: "todo", meta: "" },
      keep(1) ?? { label: "Primary keys", state: "todo", meta: "" },
      { label: "Indexes", state: "todo", meta: "" },
      { label: "Foreign keys", state: "todo", meta: "" },
      { label: "ON DELETE / ON UPDATE rules", state: "todo", meta: "" },
    ];
  }

  /** Reads the catalog: `full` also takes the columns from the explorer and restores the saved layout. */
  private async load(parts: RelationPart[] = ["indexes", "foreignKeys"], full = true): Promise<void> {
    const my = ++this.seq;
    const quiet = !full && this.status === "ready";
    if (!quiet) {
      this.status = "loading";
      this.initSteps(full);
      this.t0 = performance.now();
      this.renderOverlay();
    }
    try {
      const s = await sessionFor(this.connId, this.req.database);
      if (my !== this.seq) return;
      this.sid = s.sessionId;
      const e = store.conns.get(this.connId);
      const dbArg = this.req.database && this.req.database !== e?.defaultDb ? this.req.database : null;
      this.schemas = store.schemasFor(this.connId, dbArg);
      const tables = this.schemas.flatMap((x) => x.tables.filter((t) => t.kind === "table"));
      this.steps[0] = { label: "Columns", state: "ok", meta: `${plural(tables.length, "table")} · ${plural(tables.reduce((a, t) => a + t.columns.length, 0), "column")}` };
      this.steps[1] = { label: "Primary keys", state: "ok", meta: String(tables.filter((t) => t.primaryKey.length).length) };
      if (!quiet) this.renderOverlay();
      for (const p of parts) {
        const si = p === "indexes" ? 2 : 3;
        this.steps[si].state = "run";
        this.steps[si].meta = "reading…";
        if (!quiet) this.renderOverlay();
        const r = await api.schemaRelations(s.sessionId, [p]);
        if (my !== this.seq) return;
        const err = r.errors.find((x) => x.part === p);
        if (p === "indexes") this.ixList = err ? null : r.indexes;
        else this.fkList = err ? null : r.foreignKeys;
        if (err) this.partErrors.set(p, err.message);
        else this.partErrors.delete(p);
        this.steps[si] = { ...this.steps[si], state: err ? "fail" : "ok", meta: err ? "couldn’t be read" : String((p === "indexes" ? r.indexes : r.foreignKeys)?.length ?? 0) };
        if (p === "foreignKeys") this.steps[4] = { ...this.steps[4], state: err ? "fail" : "ok", meta: "" };
        if (!quiet) this.renderOverlay();
      }
      for (const st of this.steps) if (st.state === "todo") st.state = "ok";
      this.m = buildModel(this.driver(), this.schemas, { foreignKeys: this.fkList, indexes: this.ixList });
      if (full) this.initScope();
      this.status = "ready";
      this.renderAll(false);
      if (full && this.fitPending) requestAnimationFrame(() => this.fit(false));
    } catch (err) {
      if (my !== this.seq) return;
      this.status = "error";
      this.loadError = errMsg(err);
      this.renderAll(false);
    }
  }

  private cancelLoad(): void {
    if (this.status !== "loading") return;
    this.seq++;
    if (this.sid) void api.cancel(this.sid).catch(() => undefined);
    this.status = "error";
    this.loadError = "Cancelled — nothing was read.";
    this.renderAll(false);
  }

  /** What the scope draws, plus the saved layout. */
  private initScope(): void {
    const m = this.m!;
    const s = this.req.scope;
    this.base = [];
    this.focusKey = null;
    if (s.kind === "database") this.base = [...m.order];
    else if (s.kind === "schema") this.base = m.order.filter((k) => m.tables.get(k)!.schema === s.schema);
    else if (s.kind === "tables") {
      const picked = s.tables.map((t) => tableKey(t.schema, t.name)).filter((k) => m.tables.has(k));
      this.base = s.related ? withRelated(m, picked) : picked;
    } else {
      const k = tableKey(s.table.schema, s.table.name);
      if (m.tables.has(k)) {
        this.focusKey = k;
        this.sideOpen = true;
      } else this.base = [];
    }
    if (!this.focusKey && this.base.length > PICK_START_OVER) this.sideOpen = true;
    const saved = loadLayout(this.connId, this.req.database, this.scope);
    if (saved) {
      for (const [k, p] of Object.entries(saved.pos)) if (m.tables.has(k) && Array.isArray(p)) this.pos.set(k, { x: Number(p[0]) || 0, y: Number(p[1]) || 0 });
      this.collapsed = new Set(saved.collapsed.filter((k) => m.tables.has(k)));
      if (saved.cols) {
        this.cols = saved.cols;
        this.colsChosen = true;
      }
      if (typeof saved.color === "boolean") this.color = saved.color;
      if (typeof saved.group === "boolean") this.group = saved.group;
      this.moved = !!saved.moved;
      if (this.pos.size && Number.isFinite(saved.zoom)) {
        this.zoom = clamp(saved.zoom, MIN_ZOOM, MAX_ZOOM);
        this.panX = saved.panX;
        this.panY = saved.panY;
        this.fitPending = false;
      }
      this.savedAt = saved.savedAt;
    }
  }

  // ------------------------------------------------------------------ derived state

  private bigPrompt(): boolean {
    return !!this.m && !this.focusKey && !this.drawAll && this.base.length > PICK_START_OVER;
  }

  private effCols(): ColsMode {
    return this.colsChosen ? this.cols : this.visible.length > KEYS_ONLY_OVER ? "keys" : this.cols;
  }

  private computeVisible(): void {
    const m = this.m!;
    this.visible = this.bigPrompt() ? [] : visibleTables(m, { base: this.base, focus: this.focusKey, levels: this.levels, added: this.added, removed: this.removed });
    this.visibleSet = new Set(this.visible);
    this.fksShown = visibleFks(m, this.visibleSet);
    this.edgesOf = new Map();
    for (const f of this.fksShown) {
      for (const k of f.self ? [f.from] : [f.from, f.to]) {
        const l = this.edgesOf.get(k) ?? [];
        l.push(f);
        this.edgesOf.set(k, l);
      }
    }
    const mode = this.effCols();
    for (const k of this.visible) {
      const r = cardRows(m.tables.get(k)!, mode, this.collapsed.has(k));
      this.heights.set(k, cardHeight(r.rows.length, r.hidden));
    }
  }

  private color0(schema: string): string | null {
    if (!this.color || !this.m) return null;
    const i = this.m.schemas.indexOf(schema);
    return SCHEMA_COLORS[(i < 0 ? 0 : i) % SCHEMA_COLORS.length];
  }

  /** Positions for every drawn card: a full auto layout, or (after cards were moved) only the new ones beside. */
  private ensurePositions(relayout: boolean): void {
    const missing = this.visible.filter((k) => !this.pos.has(k));
    const sig = this.visible.join("\u0002");
    const changed = sig !== this.lastVisible;
    this.lastVisible = sig;
    if (!this.visible.length) return;
    if (relayout || (!this.moved && (changed || missing.length))) {
      const pos = layeredLayout(this.nodes(this.visible), this.edges(), { group: this.group });
      for (const [k, p] of pos) this.pos.set(k, p);
      this.fitPending = true;
      return;
    }
    if (!missing.length) return;
    const placed = this.visible.filter((k) => this.pos.has(k));
    let x0 = 0;
    let y0 = 0;
    if (placed.length) {
      x0 = Math.max(...placed.map((k) => this.pos.get(k)!.x + CARD_W)) + 120;
      y0 = Math.min(...placed.map((k) => this.pos.get(k)!.y));
    }
    const miss = new Set(missing);
    const pos = layeredLayout(this.nodes(missing), this.edges().filter((e) => miss.has(e.from) && miss.has(e.to)), { group: this.group });
    for (const [k, p] of pos) this.pos.set(k, { x: p.x + x0, y: p.y + y0 });
  }

  private nodes(keys: string[]): LNode[] {
    return keys.map((k) => ({ id: k, w: CARD_W, h: this.heights.get(k) ?? 60, group: this.m!.tables.get(k)!.schema }));
  }

  private edges(): LEdge[] {
    return this.fksShown.map((f) => ({ from: f.from, to: f.to }));
  }

  // ------------------------------------------------------------------ rendering

  /** Everything (data, visibility or mode changed). */
  private renderAll(relayout: boolean): void {
    this.tip.hidden = true;
    if (this.status !== "ready" || !this.m) {
      clear(this.cardsEl);
      clear(this.framesEl);
      clear(this.edgesSvg);
      this.cardEls.clear();
      this.edgeEls.clear();
      this.renderOverlay();
      this.renderBanner();
      this.renderControls();
      this.renderSide();
      this.renderExport();
      this.syncToolbar();
      this.mini.hidden = true;
      return;
    }
    this.computeVisible();
    this.ensurePositions(relayout);
    this.renderCards();
    this.renderEdges();
    this.renderFrames();
    this.renderOverlay();
    this.renderBanner();
    this.renderControls();
    this.renderSide();
    this.renderExport();
    this.syncToolbar();
    this.paintState();
    if (this.fitPending && this.canvas.isConnected && this.canvas.clientWidth > 0) this.fit(false);
    else this.applyView();
  }

  private renderCards(): void {
    const m = this.m!;
    clear(this.cardsEl);
    this.cardEls.clear();
    const mode = this.effCols();
    const ds = store.defaultSchemaFor(this.connId, this.database);
    const partial = this.visible.length < m.order.length;
    for (const k of this.visible) {
      const t = m.tables.get(k)!;
      const p = this.pos.get(k)!;
      const col = this.color0(t.schema);
      const collapsed = this.collapsed.has(k);
      const { rows, hidden } = cardRows(t, mode, collapsed);
      const dn = displayName(m, k, ds);
      const hiddenNb = partial ? neighbors(m, k).filter((n) => !this.visibleSet.has(n)) : [];
      const head = h(
        "div",
        { class: "erd-head", title: `${t.schema}.${t.name}${t.comment ? " — " + t.comment : ""}\nDrag to move · double-click to open data · right-click for more` },
        h("span", { class: "erd-tico", "aria-hidden": "true" }, "▦"),
        h("span", { class: "erd-tname" }, dn.prefix ? h("span", { class: "erd-prefix" }, dn.prefix) : null, dn.name),
        hiddenNb.length
          ? h("button", { class: "erd-more", type: "button", "data-act": "more", title: "Add " + hiddenNb.map((n) => m.tables.get(n)!.name).join(", ") }, "+" + hiddenNb.length)
          : null,
        collapsed || mode === "names" ? h("span", { class: "erd-meta" }, plural(t.cols.length, "col")) : null,
        h("button", { class: "erd-chev", type: "button", "data-act": "toggle", "aria-label": collapsed ? "Expand" : "Collapse" }, collapsed ? "▸" : "▾"),
      );
      const card = h("div", { class: "erd-card", "data-key": k, style: `left:${p.x}px;top:${p.y}px;width:${CARD_W}px` }, head);
      if (col) card.style.setProperty("--sc", col);
      else card.classList.add("plain");
      for (const c of rows) {
        const k1 = c.pk ? "PK" : c.uq && m.indexesKnown ? "UQ" : c.ix && m.indexesKnown ? "IX" : "";
        card.appendChild(
          h(
            "div",
            { class: "erd-row mono" + (c.nullable ? " null" : ""), "data-col": c.name, title: `${c.name} ${c.type}${c.nullable ? "" : " NOT NULL"}` },
            h("span", { class: "k1 k-" + k1.toLowerCase() }, k1),
            h("span", { class: "k2" }, c.fk ? "FK" : ""),
            h("span", { class: "cn" }, c.name),
            h("span", { class: "ct" }, c.short + (c.nullable ? "?" : "")),
          ),
        );
      }
      if (hidden) card.appendChild(h("div", { class: "erd-hidden" }, `+ ${plural(hidden, "more column")}`));
      this.cardsEl.appendChild(card);
      this.cardEls.set(k, card);
    }
  }

  /** Row centers of `cols` on a card (the header when a column isn't shown). */
  private colYs(key: string, cols: string[]): number[] {
    const m = this.m!;
    const t = m.tables.get(key)!;
    const { rows } = cardRows(t, this.effCols(), this.collapsed.has(key));
    const p = this.pos.get(key)!;
    return cols.map((c) => rowY(p.y, rows.findIndex((r) => r.name === c)));
  }

  private geomOf(f: ErdFk): ReturnType<typeof edgeGeom> {
    return edgeGeom(f, this.pos.get(f.from)!, this.colYs(f.from, f.cols), this.pos.get(f.to)!, this.colYs(f.to, f.refCols));
  }

  private edgeMarkup(f: ErdFk): string {
    const g = this.geomOf(f);
    const circles = g.circles.map(([x, y]) => `<circle class="c" cx="${x}" cy="${y}" r="3.2"/>`).join("");
    return `<path class="l" d="${g.d}"/><path class="mk" d="${g.marks}"/>${circles}<path class="hit" d="${g.d}"/>`;
  }

  private renderEdges(): void {
    clear(this.edgesSvg);
    this.edgeEls.clear();
    for (const f of this.fksShown) {
      const g = document.createElementNS(SVGNS, "g") as SVGGElement;
      g.setAttribute("class", "erd-edge");
      g.dataset.id = f.id;
      g.innerHTML = this.edgeMarkup(f);
      this.edgesSvg.appendChild(g);
      this.edgeEls.set(f.id, g);
    }
  }

  private updateEdgesOf(key: string): void {
    for (const f of this.edgesOf.get(key) ?? []) {
      const g = this.edgeEls.get(f.id);
      if (g) g.innerHTML = this.edgeMarkup(f);
    }
  }

  private frames(): SvgFrame[] {
    if (!this.group || !this.m) return [];
    const out: SvgFrame[] = [];
    for (const s of this.m.schemas) {
      const keys = this.visible.filter((k) => this.m!.tables.get(k)!.schema === s);
      if (!keys.length) continue;
      const b = this.bounds(keys);
      out.push({ x: b.x0 - 16, y: b.y0 - 16, w: b.x1 - b.x0 + 32, h: b.y1 - b.y0 + 32, label: `${s} · ${keys.length}`, color: this.color0(s) });
    }
    return out;
  }

  private renderFrames(): void {
    clear(this.framesEl);
    for (const f of this.frames()) {
      const el = h("div", { class: "erd-frame" + (f.color ? "" : " plain"), style: `left:${f.x}px;top:${f.y}px;width:${f.w}px;height:${f.h}px` }, h("span", { class: "erd-frame-label" }, f.label));
      if (f.color) el.style.setProperty("--sc", f.color);
      this.framesEl.appendChild(el);
    }
  }

  private bounds(keys: string[]): { x0: number; y0: number; x1: number; y1: number } {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const k of keys) {
      const p = this.pos.get(k);
      if (!p) continue;
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x + CARD_W);
      y1 = Math.max(y1, p.y + (this.heights.get(k) ?? 60));
    }
    return Number.isFinite(x0) ? { x0, y0, x1, y1 } : { x0: 0, y0: 0, x1: 800, y1: 500 };
  }

  /** Dimming, selection, the FK path, find and hovered / hinted lines (classes only, no rebuild). */
  private paintState(): void {
    if (!this.m) return;
    const m = this.m;
    const ps = this.selCol ? fkPath(m, this.selCol.split("\u0001")[0], this.selCol.split("\u0001")[1]) : null;
    const hot = new Set<string>();
    const related = new Set<string>();
    if (this.selT) {
      related.add(this.selT);
      for (const f of this.edgesOf.get(this.selT) ?? []) {
        related.add(f.from);
        related.add(f.to);
        hot.add(f.id);
      }
    }
    const unindexed = this.hintUnindexed ? new Set(unindexedFks(this.fksShown).map((f) => f.id)) : null;
    if (unindexed) for (const id of unindexed) hot.add(id);
    if (this.hoverEdge) hot.add(this.hoverEdge);
    const q = this.find;
    for (const [k, el] of this.cardEls) {
      const t = m.tables.get(k)!;
      const found = !!q && t.name.toLowerCase().includes(q);
      let dim = false;
      if (ps) dim = !t.cols.some((c) => ps.cols.has(colKey(k, c.name)));
      else if (this.selT) dim = !related.has(k);
      else if (unindexed) dim = !this.fksShown.some((f) => unindexed.has(f.id) && (f.from === k || f.to === k));
      else if (q) dim = !found;
      el.classList.toggle("dim", dim);
      el.classList.toggle("sel", this.selT === k || found);
      for (const row of el.querySelectorAll<HTMLElement>(".erd-row")) {
        const ck = colKey(k, row.dataset.col ?? "");
        row.classList.toggle("path", !!ps && ps.cols.has(ck));
        row.classList.toggle("picked", this.selCol === ck);
      }
    }
    for (const [id, g] of this.edgeEls) {
      const f = this.fksShown.find((x) => x.id === id)!;
      const inPath = !!ps && ps.edges.has(id);
      const isHot = inPath || hot.has(id);
      const dim = (!!ps && !inPath) || (!!this.selT && !hot.has(id)) || (!!unindexed && !unindexed.has(id)) || (!!q && !ps && !this.selT && !m.tables.get(f.from)!.name.toLowerCase().includes(q) && !m.tables.get(f.to)!.name.toLowerCase().includes(q));
      g.classList.toggle("hot", isHot);
      g.classList.toggle("dim", dim && !isHot);
      g.classList.toggle("warn", !!unindexed && unindexed.has(id));
    }
    this.renderControls();
  }

  private renderControls(): void {
    const m = this.m;
    if (this.status === "loading") this.countEl.textContent = "loading…";
    else if (!m || this.status === "error") this.countEl.textContent = "";
    else {
      const n = unindexedFks(this.fksShown).length;
      this.countEl.textContent = `${plural(this.visible.length, "table")} · ${plural(this.fksShown.length, "relation")}${n ? ` · ⚠ ${n} without index` : ""}`;
      this.countEl.title = n ? "Foreign keys whose columns have no index: deleting / updating a parent row scans the child table. Click to highlight them." : "";
      this.countEl.classList.toggle("on", this.hintUnindexed);
      this.countEl.disabled = !n;
    }
    this.savedEl.textContent = this.savedAt ? `Layout saved · ${hhmm(this.savedAt)}` : "Read-only";
    this.savedEl.title = this.savedAt ? "Positions, collapsed cards and zoom are kept in DataTrip’s app data (never in the database)" : "The diagram never changes the database";
  }

  private syncToolbar(): void {
    const mode = this.m ? this.effCols() : this.cols;
    for (const [k, b] of this.segBtns) {
      b.classList.toggle("on", k === mode);
      b.setAttribute("aria-checked", String(k === mode));
    }
    const press = (b: HTMLButtonElement, on: boolean): void => {
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    };
    press(this.btnColor, this.color);
    press(this.btnGroup, this.group);
    press(this.btnTables, this.sideOpen);
    press(this.btnExport, this.exportOpen);
    this.side.hidden = !this.sideOpen || this.status !== "ready";
    this.exportEl.hidden = !this.exportOpen || this.status !== "ready";
    this.legend.hidden = this.exportOpen;
    const m = this.m;
    let scope = "";
    if (this.focusKey && m) scope = "from " + m.tables.get(this.focusKey)!.name;
    else {
      const s = this.req.scope;
      if (s.kind === "database") scope = m ? (m.schemas.length === 1 ? m.schemas[0] : plural(m.schemas.length, "schema")) : "database";
      else if (s.kind === "schema") scope = s.schema;
      else if (s.kind === "tables") scope = `${plural(s.tables.length, "selected table")}${s.related ? " + related" : ""}`;
      else scope = s.table.name;
    }
    this.scopeEl.textContent = scope;
    this.scopeEl.title = this.focusKey && m ? `Tables within ${this.levels === "all" ? "any number of" : this.levels} FK hop${this.levels === 1 ? "" : "s"} of ${m.tables.get(this.focusKey)!.name}` : m ? `Schemas ${m.schemas.join(", ")}` : "";
  }

  private renderBanner(): void {
    clear(this.banner);
    if (this.status === "error") {
      this.banner.appendChild(this.bannerEl("err", "The diagram couldn’t be read.", this.loadError, () => void this.load()));
      return;
    }
    if (this.status !== "ready" || !this.m) return;
    const m = this.m;
    const fkErr = this.partErrors.get("foreignKeys");
    const ixErr = this.partErrors.get("indexes");
    const failed = [...this.partErrors.keys()];
    if (fkErr) this.banner.appendChild(this.bannerEl("warn", "Foreign keys couldn’t be read", `(${fkErr}). Lines are missing; tables and keys are complete.`, () => void this.load(failed, false)));
    if (ixErr) this.banner.appendChild(this.bannerEl("warn", "Indexes couldn’t be read", `(${ixErr}). UQ / IX markers are missing; tables, keys and lines are complete.`, () => void this.load(failed, false)));
    if (m.fksKnown && m.fks.length === 0 && m.order.length > 0) {
      this.banner.appendChild(
        this.bannerEl("info", `No foreign keys in ${this.sourceLabel()}.`, `The ${plural(m.order.length, "table")} are laid out in a grid. DataTrip only draws declared constraints — it never guesses links from column names.`, null),
      );
    }
    if (m.order.length === 0) this.banner.appendChild(this.bannerEl("info", `No tables in ${this.sourceLabel()}.`, "Tables appear here once the database has some (Refresh in the explorer).", null));
  }

  private bannerEl(kind: "info" | "warn" | "err", title: string, text: string, retry: (() => void) | null): HTMLElement {
    return h(
      "div",
      { class: "erd-banner " + kind, role: "status" },
      h("span", { class: "erd-dot", "aria-hidden": "true" }),
      h("div", { class: "erd-banner-text" }, h("b", null, title), " ", h("span", null, text)),
      retry ? h("button", { class: "btn sm", type: "button", onclick: retry }, "Retry") : null,
    );
  }

  private renderOverlay(): void {
    clear(this.overlay);
    this.overlay.hidden = true;
    if (this.status === "loading") {
      this.overlay.hidden = false;
      const done = this.steps.filter((s) => s.state === "ok" || s.state === "fail").length;
      const glyph: Record<StepState, string> = { todo: "·", run: "◌", ok: "✓", fail: "✕" };
      const db = this.req.database ?? store.conns.get(this.connId)?.config.name ?? "the database";
      this.overlay.appendChild(
        h(
          "div",
          { class: "erd-load", role: "status" },
          h("div", { class: "erd-load-title" }, `Reading the catalog of ${db}…`),
          ...this.steps.map((s) => h("div", { class: "erd-step " + s.state }, h("span", { class: "g" }, glyph[s.state]), h("span", { class: "l" }, s.label), h("span", { class: "m" }, s.meta))),
          h("div", { class: "erd-bar-track" }, h("div", { class: "erd-bar-fill", style: `width:${Math.round((done / this.steps.length) * 100)}%` })),
          h(
            "div",
            { class: "erd-load-foot" },
            h("span", null, `Read-only catalog queries · ${((performance.now() - this.t0) / 1000).toFixed(1)} s`),
            h("button", { class: "btn sm", type: "button", onclick: () => this.cancelLoad() }, "Cancel"),
          ),
        ),
      );
      return;
    }
    if (this.status === "ready" && this.bigPrompt()) {
      const m = this.m!;
      this.overlay.hidden = false;
      const picks = suggestStarts(m, this.base);
      const ds = store.defaultSchemaFor(this.connId, this.database);
      this.overlay.appendChild(
        h(
          "div",
          { class: "erd-big" },
          h("div", { class: "erd-big-title" }, `${this.base.length.toLocaleString()} tables is a lot to draw at once`),
          h("div", { class: "erd-big-text" }, "Start from one table and add its related tables level by level, or tick tables in the list. You can still draw everything — cards then show key columns only."),
          h(
            "div",
            { class: "erd-big-picks" },
            ...picks.map((k) => {
              const t = m.tables.get(k)!;
              const rel = m.byTable.get(k)?.length ?? 0;
              const dn = displayName(m, k, ds);
              return h(
                "button",
                { class: "erd-big-pick", type: "button", onclick: () => this.setFocus(k) },
                h("span", { class: "mono" }, dn.prefix + dn.name),
                h("span", { class: "m" }, `${plural(t.cols.length, "column")} · ${plural(rel, "relation")}`),
              );
            }),
          ),
          h(
            "div",
            { class: "erd-big-actions" },
            h("button", { class: "btn sm", type: "button", onclick: () => this.drawEverything() }, `Draw all ${this.base.length.toLocaleString()} (keys only)`),
            picks.length ? h("button", { class: "btn sm primary", type: "button", onclick: () => this.setFocus(picks[0]) }, `Start from ${m.tables.get(picks[0])!.name}`) : null,
          ),
        ),
      );
    }
  }

  private legendGlyph(optional: boolean): SVGSVGElement {
    const s = document.createElementNS(SVGNS, "svg") as SVGSVGElement;
    s.setAttribute("width", "34");
    s.setAttribute("height", "12");
    s.setAttribute("viewBox", "0 0 34 12");
    s.innerHTML = optional
      ? '<path d="M2 6h22M26 6h6M5 1v10" stroke="currentColor" stroke-width="1.3" fill="none"/><circle cx="10.5" cy="6" r="3" fill="#2a2930" stroke="currentColor" stroke-width="1.3"/><path d="M28 1v10" stroke="currentColor" stroke-width="1.3"/>'
      : '<path d="M2 6h30M26 6l6-5M26 6l6 5M5 1v10M9 1v10" stroke="currentColor" stroke-width="1.3" fill="none"/>';
    return s;
  }

  // ------------------------------------------------------------------ view

  private applyView(): void {
    this.world.style.transform = `translate(${this.panX}px,${this.panY}px) scale(${this.zoom})`;
    const g = 22 * this.zoom;
    this.canvas.style.backgroundSize = `${g}px ${g}px`;
    this.canvas.style.backgroundPosition = `${this.panX}px ${this.panY}px`;
    this.zoomLabel.textContent = Math.round(this.zoom * 100) + "%";
    this.renderMini();
  }

  private viewSize(): { w: number; hgt: number } {
    return { w: this.canvas.clientWidth, hgt: this.canvas.clientHeight };
  }

  /** Zoom to show every card (at most 100 %). */
  fit(user: boolean): void {
    if (!this.m || !this.visible.length) {
      this.applyView();
      return;
    }
    const { w, hgt } = this.viewSize();
    if (w <= 0 || hgt <= 0) {
      this.fitPending = true;
      return;
    }
    this.fitPending = false;
    const b = this.bounds(this.visible);
    const fr = this.group ? 40 : 0;
    const padT = 20 + this.banner.childElementCount * 52 + fr;
    const padB = 60;
    const z = clamp(Math.min(1, (w - 48 - fr * 2) / (b.x1 - b.x0), (hgt - padT - padB) / (b.y1 - b.y0)), MIN_ZOOM, MAX_ZOOM);
    this.zoom = z;
    this.panX = Math.round((w - (b.x1 - b.x0) * z) / 2 - b.x0 * z);
    this.panY = Math.round(padT + (hgt - padT - padB - (b.y1 - b.y0) * z) / 2 - b.y0 * z);
    this.applyView();
    if (user) this.saveSoon();
  }

  private setZoom(nz: number, cx?: number, cy?: number): void {
    const z = clamp(nz, MIN_ZOOM, MAX_ZOOM);
    const { w, hgt } = this.viewSize();
    const x = cx ?? w / 2;
    const y = cy ?? hgt / 2;
    this.panX = Math.round(x - ((x - this.panX) * z) / this.zoom);
    this.panY = Math.round(y - ((y - this.panY) * z) / this.zoom);
    this.zoom = z;
    this.fitPending = false;
    this.applyView();
    this.saveSoon();
  }

  private stepZoom(dir: 1 | -1): void {
    const z = this.zoom;
    const next = dir > 0 ? ZOOMS.find((x) => x > z + 0.001) ?? MAX_ZOOM : [...ZOOMS].reverse().find((x) => x < z - 0.001) ?? MIN_ZOOM;
    this.setZoom(next);
  }

  private renderMini(): void {
    if (!this.m || !this.visible.length || this.status !== "ready") {
      this.mini.hidden = true;
      return;
    }
    const { w, hgt } = this.viewSize();
    const b = this.bounds(this.visible);
    const sx0 = this.panX + b.x0 * this.zoom;
    const sy0 = this.panY + b.y0 * this.zoom;
    const sx1 = this.panX + b.x1 * this.zoom;
    const sy1 = this.panY + b.y1 * this.zoom;
    const over = sx0 < 0 || sy0 < 0 || sx1 > w || sy1 > hgt - 48;
    this.mini.hidden = !over;
    if (!over) return;
    const mmW = 168;
    const ww = b.x1 - b.x0 + 80;
    const wh = b.y1 - b.y0 + 80;
    const mmH = Math.max(60, Math.min(120, Math.round(wh * (mmW / ww))));
    const k = Math.min(mmW / ww, mmH / wh);
    const ox = b.x0 - 40;
    const oy = b.y0 - 40;
    this.miniK = { k, ox, oy };
    this.mini.style.width = mmW + "px";
    this.mini.style.height = mmH + "px";
    for (const el of [...this.mini.querySelectorAll(".erd-mini-card")]) el.remove();
    const frag = document.createDocumentFragment();
    for (const key of this.visible) {
      const p = this.pos.get(key)!;
      const s = h("span", { class: "erd-mini-card", style: `left:${(p.x - ox) * k}px;top:${(p.y - oy) * k}px;width:${CARD_W * k}px;height:${(this.heights.get(key) ?? 60) * k}px` });
      const c = this.color0(this.m.tables.get(key)!.schema);
      if (c) s.style.background = c;
      frag.appendChild(s);
    }
    this.mini.insertBefore(frag, this.miniView);
    const vx = (-this.panX / this.zoom - ox) * k;
    const vy = (-this.panY / this.zoom - oy) * k;
    Object.assign(this.miniView.style, { left: clamp(vx, -4, mmW) + "px", top: clamp(vy, -4, mmH) + "px", width: clamp((w / this.zoom) * k, 6, mmW + 8) + "px", height: clamp((hgt / this.zoom) * k, 6, mmH + 8) + "px" });
  }
  private miniK = { k: 1, ox: 0, oy: 0 };

  /** Minimap click / drag: centers the view there. */
  private miniGoto(ev: MouseEvent): void {
    const r = this.mini.getBoundingClientRect();
    const { k, ox, oy } = this.miniK;
    const wx = (ev.clientX - r.left) / k + ox;
    const wy = (ev.clientY - r.top) / k + oy;
    const { w, hgt } = this.viewSize();
    this.panX = Math.round(w / 2 - wx * this.zoom);
    this.panY = Math.round(hgt / 2 - wy * this.zoom);
    this.applyView();
    this.saveSoon();
  }

  private centerOn(key: string): void {
    const p = this.pos.get(key);
    if (!p) return;
    const { w, hgt } = this.viewSize();
    this.panX = Math.round(w / 2 - (p.x + CARD_W / 2) * this.zoom);
    this.panY = Math.round(hgt / 2 - (p.y + (this.heights.get(key) ?? 60) / 2) * this.zoom);
    this.applyView();
  }

  private centerOnFind(): void {
    if (!this.m || !this.find) return;
    const k = this.visible.find((x) => this.m!.tables.get(x)!.name.toLowerCase().includes(this.find));
    if (k) this.centerOn(k);
    else toast(`No table on the diagram matches “${this.find}”`, "info");
  }

  // ------------------------------------------------------------------ events

  private wire(): void {
    // cards: drag by the header, click selects, double-click opens the data; rows trace the FK path
    this.cardsEl.addEventListener("mousedown", (ev) => {
      if (ev.button !== 0) return;
      const t = ev.target as HTMLElement;
      const card = t.closest<HTMLElement>(".erd-card");
      if (!card) return;
      ev.stopPropagation();
      this.canvas.focus({ preventScroll: true });
      const key = card.dataset.key!;
      const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
      if (act) return;
      if (t.closest(".erd-head")) this.startDrag(ev, key, card);
    });
    this.cardsEl.addEventListener("click", (ev) => {
      const t = ev.target as HTMLElement;
      const card = t.closest<HTMLElement>(".erd-card");
      if (!card) return;
      ev.stopPropagation();
      const key = card.dataset.key!;
      const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
      if (act === "toggle") return this.toggleCollapsed(key);
      if (act === "more") return this.addNeighbours(key);
      const row = t.closest<HTMLElement>(".erd-row");
      if (row) {
        const ck = colKey(key, row.dataset.col ?? "");
        this.selCol = this.selCol === ck ? null : ck;
        this.selT = null;
        this.hintUnindexed = false;
        this.paintState();
      }
    });
    this.cardsEl.addEventListener("dblclick", (ev) => {
      const t = ev.target as HTMLElement;
      const card = t.closest<HTMLElement>(".erd-card");
      if (!card || t.closest("[data-act]") || !t.closest(".erd-head")) return;
      this.openData(card.dataset.key!);
    });
    this.cardsEl.addEventListener("contextmenu", (ev) => {
      const card = (ev.target as HTMLElement).closest<HTMLElement>(".erd-card");
      if (!card) return;
      ev.preventDefault();
      ev.stopPropagation();
      const key = card.dataset.key!;
      this.selT = key;
      this.selCol = null;
      this.paintState();
      this.cardMenu(ev, key);
    });
    // lines: hover shows the details, click pins them
    this.edgesSvg.addEventListener("mouseover", (ev) => {
      const g = (ev.target as Element).closest?.("g.erd-edge") as SVGGElement | null;
      if (!g || !(ev.target as Element).classList.contains("hit")) return;
      if (this.pinned && this.hoverEdge !== g.dataset.id) return;
      this.showTip(g.dataset.id!);
    });
    this.edgesSvg.addEventListener("mouseout", (ev) => {
      if (!(ev.target as Element).classList?.contains("hit")) return;
      this.hideTipSoon();
    });
    this.edgesSvg.addEventListener("mousedown", (ev) => ev.stopPropagation());
    this.edgesSvg.addEventListener("click", (ev) => {
      const g = (ev.target as Element).closest?.("g.erd-edge") as SVGGElement | null;
      if (!g) return;
      ev.stopPropagation();
      this.pinned = true;
      this.showTip(g.dataset.id!);
    });
    this.tip.addEventListener("mouseenter", () => window.clearTimeout(this.tipTimer));
    this.tip.addEventListener("mouseleave", () => this.hideTipSoon());
    this.tip.addEventListener("mousedown", (ev) => ev.stopPropagation());
    // background: pan; a click without moving clears the selection
    this.canvas.addEventListener("mousedown", (ev) => {
      if (ev.button !== 0) return;
      const t = ev.target as HTMLElement;
      if (t.closest(".erd-overlay:not([hidden]) > *, .erd-banner, .erd-corner, .erd-legend, .erd-tip")) return;
      this.startPan(ev);
    });
    this.canvas.addEventListener(
      "wheel",
      (ev) => {
        if (this.status !== "ready") return;
        ev.preventDefault();
        const r = this.canvas.getBoundingClientRect();
        if (ev.ctrlKey || ev.metaKey) this.setZoom(this.zoom * Math.exp(-ev.deltaY * 0.01), ev.clientX - r.left, ev.clientY - r.top);
        else {
          this.panX -= ev.deltaX;
          this.panY -= ev.deltaY;
          this.fitPending = false;
          this.applyView();
          this.saveSoon();
        }
      },
      { passive: false },
    );
    this.mini.addEventListener("mousedown", (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      this.miniGoto(ev);
      const move = (e: MouseEvent): void => this.miniGoto(e);
      const up = (): void => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", up);
      };
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    });
    this.el.addEventListener("keydown", (ev) => this.onKey(ev));
    new ResizeObserver(() => {
      if (this.status !== "ready") return;
      if (this.fitPending) this.fit(false);
      else this.renderMini();
    }).observe(this.canvas);
  }

  private onKey(ev: KeyboardEvent): void {
    const typing = (ev.target as HTMLElement).closest?.("input, textarea") !== null;
    if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === "f") {
      ev.preventDefault();
      ev.stopPropagation();
      this.findInput.focus();
      this.findInput.select();
      return;
    }
    if (typing) return;
    if (ev.key === "Escape") {
      if (this.selT || this.selCol || this.hoverEdge || this.hintUnindexed) {
        ev.stopPropagation();
        this.clearSelection();
      } else if (this.exportOpen) {
        ev.stopPropagation();
        this.toggleExport();
      }
      return;
    }
    if (matchAction(ev) === "showDdl" && this.selT) {
      ev.preventDefault();
      ev.stopPropagation();
      showDdl(this.target(this.selT));
    }
  }

  private clearSelection(): void {
    this.selT = null;
    this.selCol = null;
    this.hoverEdge = null;
    this.pinned = false;
    this.hintUnindexed = false;
    this.tip.hidden = true;
    this.paintState();
  }

  private startDrag(ev: MouseEvent, key: string, card: HTMLElement): void {
    ev.preventDefault();
    const start = this.pos.get(key)!;
    const sx = ev.clientX;
    const sy = ev.clientY;
    let moved = false;
    this.tip.hidden = true;
    const move = (e: MouseEvent): void => {
      const dx = (e.clientX - sx) / this.zoom;
      const dy = (e.clientY - sy) / this.zoom;
      if (!moved && Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) < 4) return;
      if (!moved) card.classList.add("dragging");
      moved = true;
      const p = { x: Math.round(start.x + dx), y: Math.round(start.y + dy) };
      this.pos.set(key, p);
      card.style.left = p.x + "px";
      card.style.top = p.y + "px";
      this.updateEdgesOf(key);
      if (this.group) this.renderFrames();
    };
    const up = (): void => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      card.classList.remove("dragging");
      if (moved) {
        this.moved = true;
        this.renderMini();
        this.saveSoon();
      } else {
        this.selT = this.selT === key ? null : key;
        this.selCol = null;
        this.hintUnindexed = false;
        this.paintState();
      }
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }

  private startPan(ev: MouseEvent): void {
    const sx = ev.clientX;
    const sy = ev.clientY;
    const px = this.panX;
    const py = this.panY;
    let moved = false;
    this.canvas.focus({ preventScroll: true });
    const move = (e: MouseEvent): void => {
      if (!moved && Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) < 3) return;
      moved = true;
      this.canvas.classList.add("panning");
      this.panX = px + e.clientX - sx;
      this.panY = py + e.clientY - sy;
      this.fitPending = false;
      this.applyView();
    };
    const up = (): void => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      this.canvas.classList.remove("panning");
      if (moved) this.saveSoon();
      else if (this.selT || this.selCol || this.hoverEdge || this.hintUnindexed) this.clearSelection();
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }

  // ------------------------------------------------------------------ the relation tooltip

  private showTip(id: string): void {
    window.clearTimeout(this.tipTimer);
    const m = this.m;
    const f = this.fksShown.find((x) => x.id === id);
    if (!m || !f) return;
    this.hoverEdge = id;
    const child = m.tables.get(f.from)!;
    const parent = m.tables.get(f.to)!;
    const ix = indexText(m, f);
    const g = this.geomOf(f);
    const joinBtn = h("button", { class: "btn xs", type: "button" }, "Copy JOIN");
    joinBtn.addEventListener("click", () => {
      const sql = joinSql(m.driver, { schema: child.schema, table: child.name, cols: f.cols, refSchema: parent.schema, refTable: parent.name, refCols: f.refCols });
      void copyText(sql).then(() => {
        joinBtn.textContent = "Copied ✓";
        toast(`Copied: ${sql}`, "ok");
      });
    });
    clear(this.tip);
    this.tip.append(
      h("div", { class: "erd-tip-name mono" }, f.name),
      h("div", { class: "erd-tip-path mono" }, `${child.schema}.${child.name} (${f.cols.join(", ")})`, h("br"), `→ ${parent.schema}.${parent.name} (${f.refCols.join(", ")})`),
      h(
        "div",
        { class: "erd-tip-grid" },
        h("span", null, "Cardinality"),
        h("span", null, cardinalityText(m, f)),
        h("span", null, "On delete"),
        h("span", { class: f.onDelete === "CASCADE" ? "warn" : "" }, f.onDelete),
        h("span", null, "On update"),
        h("span", { class: f.onUpdate === "CASCADE" ? "warn" : "" }, f.onUpdate),
        h("span", null, "Index"),
        h("span", { class: ix.ok === true ? "ok" : ix.ok === false ? "warn" : "muted" }, ix.text),
      ),
      h("div", { class: "erd-tip-actions" }, joinBtn, h("button", { class: "btn xs", type: "button", onclick: () => showDdl(this.target(f.from)) }, "Show DDL")),
    );
    this.tip.hidden = false;
    const { w, hgt } = this.viewSize();
    let tx = this.panX + g.mx * this.zoom + 14;
    let ty = this.panY + g.my * this.zoom - 20;
    const tw = this.tip.offsetWidth || 300;
    const th = this.tip.offsetHeight || 200;
    if (tx + tw + 10 > w) tx = this.panX + g.mx * this.zoom - tw - 14;
    tx = clamp(tx, 8, Math.max(8, w - tw - 8));
    ty = clamp(ty, 8, Math.max(8, hgt - th - 8));
    this.tip.style.left = tx + "px";
    this.tip.style.top = ty + "px";
    this.paintState();
  }

  private hideTipSoon(): void {
    if (this.pinned) return;
    window.clearTimeout(this.tipTimer);
    this.tipTimer = window.setTimeout(() => {
      if (this.pinned) return;
      this.tip.hidden = true;
      if (this.hoverEdge) {
        this.hoverEdge = null;
        this.paintState();
      }
    }, 220);
  }

  // ------------------------------------------------------------------ card actions

  private target(key: string): DbTarget {
    const { schema, name } = keyParts(key);
    return { connId: this.connId, database: this.effectiveDatabase, schema, name, kind: "table" };
  }

  private openData(key: string): void {
    const { schema, name } = keyParts(key);
    const e = store.conns.get(this.connId);
    if (!e) return;
    pushRecent(this.connId, { db: this.effectiveDatabase, schema, name, kind: "table" });
    dataHost().openConsole(this.connId, { sql: openTableSql(e.config.driver, schema, name), database: this.database, schema, title: name, run: true, table: name });
  }

  private cardMenu(ev: MouseEvent, key: string): void {
    const m = this.m!;
    const t = m.tables.get(key)!;
    const e = store.conns.get(this.connId);
    const collapsed = this.collapsed.has(key);
    const q = `${t.schema}.${t.name}`;
    showMenu(
      ev.clientX,
      ev.clientY,
      [
        { label: `Table · ${q}`, disabled: true },
        { label: "Open data", icon: "table", hint: "double-click", onClick: () => this.openData(key) },
        { label: "Show DDL", icon: "view", hint: shortcutLabel("showDdl"), onClick: () => showDdl(this.target(key)) },
        { label: "Edit table…", icon: "pencil", hint: "designer", onClick: () => openDesigner(this.target(key), false) },
        { label: "Copy name", icon: "copy", onClick: () => void copyText(e?.config.driver === "sqlite" || e?.config.driver === "mysql" ? t.name : q).then(() => toast(`Copied ${q}`, "ok")) },
        { sep: true },
        {
          label: "Select related tables",
          icon: "link",
          onClick: () => {
            this.selT = key;
            this.selCol = null;
            this.paintState();
          },
        },
        { label: "Show only this and related", icon: "diagram", onClick: () => this.setFocus(key) },
        { label: collapsed ? "Expand card" : "Collapse card", icon: "chevron", onClick: () => this.toggleCollapsed(key) },
        { label: "Hide from diagram", icon: "x", danger: true, onClick: () => this.hideTable(key) },
      ],
      { minWidth: 236 },
    );
  }

  private toggleCollapsed(key: string): void {
    if (this.collapsed.has(key)) this.collapsed.delete(key);
    else this.collapsed.add(key);
    this.refreshCards();
    this.saveSoon();
  }

  /** Card contents / heights changed, positions stay. */
  private refreshCards(): void {
    if (!this.m) return;
    this.computeVisible();
    this.renderCards();
    this.renderEdges();
    this.renderFrames();
    this.syncToolbar();
    this.paintState();
    this.applyView();
  }

  private addNeighbours(key: string): void {
    const m = this.m!;
    for (const n of neighbors(m, key)) {
      if (!this.visibleSet.has(n)) {
        this.added.add(n);
        this.removed.delete(n);
      }
    }
    this.renderAll(false);
  }

  private hideTable(key: string): void {
    this.removed.add(key);
    this.added.delete(key);
    if (this.selT === key) this.selT = null;
    this.selCol = null;
    this.renderAll(false);
  }

  private setFocus(key: string | null): void {
    this.focusKey = key;
    this.added.clear();
    this.removed.clear();
    this.selT = null;
    this.selCol = null;
    if (key) this.sideOpen = true;
    // a new start table is a new picture: lay it out afresh
    this.moved = false;
    this.renderAll(true);
    this.fit(false);
  }

  private drawEverything(): void {
    this.drawAll = true;
    if (!this.colsChosen) this.cols = "keys";
    this.renderAll(true);
    this.fit(false);
  }

  // ------------------------------------------------------------------ toolbar actions

  private setCols(mode: ColsMode): void {
    this.cols = mode;
    this.colsChosen = true;
    if (!this.m) return this.syncToolbar();
    if (!this.moved) {
      this.renderAll(true);
      this.fit(false);
    } else this.refreshCards();
    this.saveSoon();
  }

  private toggleColor(): void {
    this.color = !this.color;
    if (this.m) this.refreshCards();
    else this.syncToolbar();
    this.saveSoon();
  }

  private toggleGroup(): void {
    this.group = !this.group;
    if (!this.m) return this.syncToolbar();
    // a layout nobody moved follows the grouping; moved cards stay where they are (Auto layout regroups them)
    this.renderAll(!this.moved);
    if (!this.moved) this.fit(false);
    this.saveSoon();
  }

  private autoLayout(): void {
    if (!this.m) return;
    this.moved = false;
    this.renderAll(true);
    this.fit(false);
    this.saveNow();
    toast(`Auto layout applied · saved for ${this.sourceLabel()}`, "ok");
  }

  private toggleSide(): void {
    this.sideOpen = !this.sideOpen;
    this.syncToolbar();
    this.renderSide();
  }

  private toggleExport(): void {
    this.exportOpen = !this.exportOpen;
    this.syncToolbar();
    this.renderExport();
  }

  // ------------------------------------------------------------------ table list (large schemas)

  private renderSide(): void {
    clear(this.side);
    if (!this.sideOpen || !this.m || this.status !== "ready") return;
    const m = this.m;
    const ds = store.defaultSchemaFor(this.connId, this.database);
    const dist = this.focusKey ? distances(m, this.focusKey) : null;
    const levelSeg = h("div", { class: "seg erd-levels", role: "radiogroup", "aria-label": "Related levels" });
    for (const lv of [0, 1, 2, 3, "all"] as Levels[]) {
      const on = this.levels === lv;
      levelSeg.appendChild(
        h(
          "button",
          {
            class: "seg-btn" + (on ? " on" : ""),
            type: "button",
            role: "radio",
            "aria-checked": String(on),
            disabled: !this.focusKey,
            onclick: () => {
              this.levels = lv;
              this.added.clear();
              this.removed.clear();
              this.renderAll(!this.moved);
              this.fit(false);
            },
          },
          lv === "all" ? "All" : String(lv),
        ),
      );
    }
    const filter = h("input", {
      type: "search",
      placeholder: "Filter tables",
      "aria-label": "Filter tables",
      spellcheck: false,
      value: this.listQuery,
      oninput: () => {
        this.listQuery = filter.value.trim().toLowerCase();
        this.renderSideList(list, dist);
      },
    });
    const focusName = this.focusKey ? displayName(m, this.focusKey, ds) : null;
    const list = h("div", { class: "erd-side-list" });
    this.side.append(
      h(
        "div",
        { class: "erd-side-head" },
        h(
          "div",
          { class: "erd-side-line" },
          h("span", { class: "erd-side-label" }, "Start from"),
          focusName
            ? h("span", { class: "erd-start mono" }, focusName.prefix + focusName.name, h("button", { class: "erd-start-x", type: "button", "aria-label": "Show the whole scope again", title: "Back to the whole scope", onclick: () => this.setFocus(null) }, "×"))
            : h("span", { class: "erd-start none" }, "pick a table ⌖"),
        ),
        h("div", { class: "erd-side-line" }, h("span", { class: "erd-side-label grow" }, "Related"), levelSeg),
        h("label", { class: "erd-find wide" }, icon("search", 12), filter),
      ),
      list,
      h("div", { class: "erd-side-foot" }, `${this.visible.length.toLocaleString()} of ${plural(m.order.length, "table")} on the diagram · ${plural(this.fksShown.length, "relation")}`),
    );
    this.renderSideList(list, dist);
  }

  private renderSideList(list: HTMLElement, dist: Map<string, number> | null): void {
    const m = this.m!;
    clear(list);
    const q = this.listQuery;
    let shown = 0;
    for (const s of m.schemas) {
      const all = m.order.filter((k) => m.tables.get(k)!.schema === s);
      const hits = q ? all.filter((k) => m.tables.get(k)!.name.toLowerCase().includes(q)) : all;
      if (!hits.length) continue;
      const color = this.color0(s);
      list.appendChild(h("div", { class: "erd-side-group" }, h("span", { class: "erd-sdot", style: color ? `background:${color}` : "" }), h("span", { class: "n" }, s), h("span", { class: "m" }, plural(all.length, "table"))));
      const cap = q ? Math.max(0, LIST_FILTERED - shown) : LIST_PER_SCHEMA;
      for (const k of hits.slice(0, cap)) {
        shown++;
        const t = m.tables.get(k)!;
        const on = this.visibleSet.has(k);
        const d = dist?.get(k);
        const isStart = k === this.focusKey;
        list.appendChild(
          h(
            "div",
            { class: "erd-side-row" + (isStart ? " start" : "") },
            h(
              "button",
              {
                class: "dd-chk solo erd-chk" + (on ? " on" : ""),
                type: "button",
                role: "checkbox",
                "aria-checked": String(on),
                "aria-label": "Show on diagram",
                onclick: () => this.toggleVisible(k, on),
              },
              h("span", { class: "dd-box", "aria-hidden": "true" }),
            ),
            h("span", { class: "erd-side-name mono" + (on ? "" : " off"), title: `${t.schema}.${t.name}` }, t.name),
            h("span", { class: "erd-side-dist" + (isStart ? " start" : "") }, isStart ? "start" : d !== undefined ? `${d} hop${d === 1 ? "" : "s"}` : dist ? "—" : ""),
            h("button", { class: "erd-side-focus", type: "button", title: "Start from this table", "aria-label": `Start from ${t.name}`, onclick: () => this.setFocus(k) }, "⌖"),
          ),
        );
      }
      if (hits.length > cap) list.appendChild(h("div", { class: "erd-side-note" }, `+ ${(hits.length - cap).toLocaleString()} more — type to filter`));
    }
    if (!list.childElementCount) list.appendChild(h("div", { class: "erd-side-note" }, "No table matches"));
  }

  private toggleVisible(key: string, on: boolean): void {
    if (on) {
      this.removed.add(key);
      this.added.delete(key);
    } else {
      this.added.add(key);
      this.removed.delete(key);
      // ticking a table in a big scope starts drawing (only what is ticked)
      if (this.bigPrompt()) {
        this.drawAll = true;
        this.base = [];
      }
    }
    this.renderAll(false);
  }

  // ------------------------------------------------------------------ export

  private exportBase(): string {
    const name = this.scopeTitle().replace(/[^\p{L}\p{N}_.-]+/gu, "_") || "diagram";
    return `${name}-diagram`;
  }

  /** The drawn diagram as an SVG document. */
  private svgDoc(): { svg: string; width: number; height: number } {
    const m = this.m!;
    const mode = this.effCols();
    const ds = store.defaultSchemaFor(this.connId, this.database);
    const cards: SvgCard[] = this.visible.map((k) => {
      const t = m.tables.get(k)!;
      const p = this.pos.get(k)!;
      const collapsed = this.collapsed.has(k);
      const { rows, hidden } = cardRows(t, mode, collapsed);
      const dn = displayName(m, k, ds);
      return {
        x: p.x,
        y: p.y,
        h: this.heights.get(k) ?? 60,
        prefix: dn.prefix,
        name: dn.name,
        color: this.color0(t.schema),
        rows: rows.map((c) => ({ k1: c.pk ? "PK" : c.uq && m.indexesKnown ? "UQ" : c.ix && m.indexesKnown ? "IX" : "", k2: c.fk ? "FK" : "", name: c.name, type: c.short, nullable: c.nullable })),
        note: hidden ? `+ ${plural(hidden, "more column")}` : "",
        meta: collapsed || mode === "names" ? plural(t.cols.length, "col") : "",
      };
    });
    return diagramSvg(cards, this.fksShown.map((f) => ({ geom: this.geomOf(f) })), this.frames(), { transparent: this.exTransparent });
  }

  private textExport(): string {
    const fmt = this.fmt as TextFormat;
    return exportText(fmt, this.m!, this.visible, this.fksShown, { cols: this.effCols(), types: this.exTypes, defaultSchema: store.defaultSchemaFor(this.connId, this.database) });
  }

  private async pngBlob(): Promise<{ blob: Blob; scale: number; width: number; height: number }> {
    const { svg, width, height } = this.svgDoc();
    const want = this.exScale2 ? 2 : 1;
    const scale = Math.min(want, 16000 / width, 16000 / height, Math.sqrt(120e6 / (width * height)));
    const img = new Image();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This system can't draw images");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The image is too large to draw"))), "image/png"));
    return { blob, scale, width: canvas.width, height: canvas.height };
  }

  private renderExport(): void {
    clear(this.exportEl);
    if (!this.exportOpen || !this.m || this.status !== "ready") return;
    const isText = this.fmt !== "png" && this.fmt !== "svg";
    const fmts = h("div", { class: "erd-fmts", role: "radiogroup", "aria-label": "Format" });
    for (const f of ["png", "svg", "mermaid", "dbml", "plantuml"] as ExportFormat[]) {
      fmts.appendChild(
        h(
          "button",
          {
            class: "erd-fmt" + (f === this.fmt ? " on" : ""),
            type: "button",
            role: "radio",
            "aria-checked": String(f === this.fmt),
            onclick: () => {
              this.fmt = f;
              this.renderExport();
            },
          },
          FORMAT_LABEL[f],
        ),
      );
    }
    const opt = (label: string, on: boolean, set: (v: boolean) => void): HTMLElement =>
      h(
        "button",
        {
          class: "dd-chk" + (on ? " on" : ""),
          type: "button",
          role: "checkbox",
          "aria-checked": String(on),
          onclick: () => {
            set(!on);
            this.renderExport();
          },
        },
        h("span", { class: "dd-box", "aria-hidden": "true" }),
        label,
      );
    const opts = h(
      "div",
      { class: "erd-exopts" },
      ...(isText
        ? [opt("Column types", this.exTypes, (v) => (this.exTypes = v))]
        : [opt("2× resolution", this.exScale2, (v) => (this.exScale2 = v)), opt("Transparent background", this.exTransparent, (v) => (this.exTransparent = v))]),
    );
    let preview: HTMLElement;
    let note: string;
    if (isText) {
      preview = h("pre", { class: "erd-expre mono" }, this.textExport());
      note =
        this.fmt === "mermaid"
          ? "Mermaid types can’t contain commas, so numeric(12,2) is written as numeric. Tables outside the default schema are prefixed (billing_invoices)."
          : this.fmt === "dbml"
            ? "Schema-qualified tables, composite keys as index blocks, ON DELETE / ON UPDATE as ref settings. Opens in dbdiagram.io."
            : "Crow’s-foot (IE) notation, one package per schema; * marks NOT NULL.";
    } else {
      const doc = this.svgDoc();
      const img = h("img", { class: "erd-exthumb", alt: "Preview of the exported diagram", src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(doc.svg) });
      const sc = this.exScale2 ? 2 : 1;
      const meta = this.fmt === "svg" ? `vector · ${plural(this.visible.length, "table")}` : `${Math.round(doc.width * sc).toLocaleString("en-US")} × ${Math.round(doc.height * sc).toLocaleString("en-US")} px`;
      preview = h("div", { class: "erd-eximg" + (this.exTransparent ? " checker" : "") }, img, h("span", { class: "erd-eximg-meta" }, meta));
      note = this.fmt === "png" ? "What you see, without the toolbar, legend and minimap. Copy image puts it on the clipboard." : "Vector, with selectable text — good for docs and wikis.";
    }
    const ext = this.fmt === "png" ? "png" : this.fmt === "svg" ? "svg" : TEXT_EXT[this.fmt];
    const copyBtn = h("button", { class: "btn sm", type: "button", onclick: () => void this.doCopy(copyBtn) }, isText ? "Copy" : this.fmt === "png" ? "Copy image" : "Copy SVG");
    const e = store.conns.get(this.connId);
    const others = store.list().filter((x) => x.config.id !== this.connId && isSqlDriver(x.config.driver));
    const sameDriver = others.filter((x) => x.config.driver === e?.config.driver);
    const useOn = (sameDriver.length ? sameDriver : others).slice(0, 12);
    const useLabel = useOn.length === 1 ? `Use on ${useOn[0].config.name}…` : "Use on another data source…";
    const useBtn = h("button", { class: "btn xs", type: "button", disabled: !useOn.length || !this.savedAt, title: this.savedAt ? "" : "Move a card or zoom first: there is no saved layout yet" }, useLabel);
    useBtn.addEventListener("click", () => {
      const r = useBtn.getBoundingClientRect();
      showMenu(
        r.left,
        r.bottom + 4,
        useOn.map((x) => ({ label: x.config.name, icon: "database", onClick: () => this.copyLayoutTo(x.config.id) })),
        { minWidth: Math.max(200, r.width) },
      );
    });
    this.exportEl.append(
      h("div", { class: "erd-ex-head" }, h("b", null, "Export diagram"), h("span", null, `${plural(this.visible.length, "table")} · ${plural(this.fksShown.length, "relation")}`)),
      fmts,
      opts,
      preview,
      h("div", { class: "erd-ex-note" }, note),
      h("div", { class: "erd-ex-actions" }, copyBtn, h("button", { class: "btn sm primary", type: "button", onclick: () => void this.doSave() }, `Save .${ext}…`)),
      h(
        "div",
        { class: "erd-layoutbox" },
        h("div", { class: "erd-lb-head" }, h("b", null, "Layout"), h("span", { class: this.savedAt ? "ok" : "muted" }, this.savedAt ? `● saved ${hhmm(this.savedAt)}` : "auto layout · not saved yet")),
        h("div", { class: "erd-lb-text" }, `Positions of ${plural(this.pos.size, "card")}, collapsed cards and zoom for ${this.sourceLabel()}. Kept in DataTrip’s app data, never in the database.`),
        h("div", { class: "erd-lb-actions" }, h("button", { class: "btn xs", type: "button", onclick: () => this.resetLayout() }, "Reset to auto layout"), useBtn),
      ),
    );
  }

  private async doCopy(btn: HTMLButtonElement): Promise<void> {
    try {
      if (this.fmt === "png") {
        const blobP = this.pngBlob().then((r) => r.blob);
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blobP })]);
      } else await copyText(this.fmt === "svg" ? this.svgDoc().svg : this.textExport());
      btn.textContent = "Copied ✓";
      window.setTimeout(() => this.renderExport(), 1600);
    } catch (err) {
      toast(`Copy failed: ${errMsg(err)}`, "error");
    }
  }

  private async doSave(): Promise<void> {
    const fmt = this.fmt;
    const ext = fmt === "png" ? "png" : fmt === "svg" ? "svg" : TEXT_EXT[fmt];
    const file = `${this.exportBase()}.${ext}`;
    try {
      if (fmt === "png" && !isDesktop()) {
        // the browser saves it itself
        const { blob } = await this.pngBlob();
        const url = URL.createObjectURL(blob);
        const a = h("a", { href: url, download: file });
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
        toast(`Downloaded ${file}`, "ok");
        return;
      }
      const path = await save({ title: "Export diagram", defaultPath: file, filters: [{ name: FORMAT_LABEL[fmt], extensions: [ext] }], purpose: "output" });
      if (!path) return;
      if (fmt === "png") {
        const { blob, width, height } = await this.pngBlob();
        await api.writeBinaryFile(path, toHex(new Uint8Array(await blob.arrayBuffer())));
        toast(`Saved ${displayPath(path)} · ${width.toLocaleString("en-US")} × ${height.toLocaleString("en-US")} px`, "ok");
      } else {
        await api.writeTextFile(path, fmt === "svg" ? this.svgDoc().svg : this.textExport());
        toast(`Saved ${displayPath(path)}`, "ok");
      }
    } catch (err) {
      toast(`Export failed: ${errMsg(err)}`, "error");
    }
  }

  // ------------------------------------------------------------------ layout persistence

  private snapshotLayout(): SavedLayout {
    const pos: Record<string, [number, number]> = {};
    for (const [k, p] of this.pos) pos[k] = [p.x, p.y];
    return { v: 1, pos, collapsed: [...this.collapsed], zoom: this.zoom, panX: this.panX, panY: this.panY, cols: this.colsChosen ? this.cols : undefined, color: this.color, group: this.group, moved: this.moved, savedAt: Date.now() };
  }

  private saveSoon(): void {
    if (!this.m || this.status !== "ready") return;
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.saveNow(), 700);
    this.dirtySave = true;
  }
  private dirtySave = false;

  private flushSave(): void {
    if (this.dirtySave) this.saveNow();
  }

  private saveNow(): void {
    window.clearTimeout(this.saveTimer);
    this.dirtySave = false;
    if (!this.m) return;
    const l = this.snapshotLayout();
    if (saveLayout(this.connId, this.req.database, this.scope, l, { label: this.scopeTitle(), tables: this.visible.length })) {
      this.savedAt = l.savedAt;
      this.renderControls();
      if (this.exportOpen) this.renderExport();
    }
  }

  private resetLayout(): void {
    clearPositions(this.connId, this.req.database, this.scope);
    this.autoLayout();
  }

  /** "Use on <other data source>…": the same database name there (else its default), same scope. */
  private copyLayoutTo(connId: string): void {
    const other = store.conns.get(connId);
    if (!other) return;
    const db = this.req.database && (other.databases.some((d) => d.name === this.req.database) || other.config.database === this.req.database || !other.defaultDb) ? this.req.database : other.defaultDb;
    const l = this.snapshotLayout();
    if (!saveLayout(connId, db, this.scope, l, { label: this.scopeTitle(), tables: this.visible.length })) {
      toast("The layout couldn’t be saved (storage full?)", "error");
      return;
    }
    const theirs = store.schemasFor(connId, db && db !== other.defaultDb ? db : null);
    const where = `${other.config.name}${db ? " › " + db : ""}`;
    if (theirs.length) {
      const keys = new Set(theirs.flatMap((s) => s.tables.map((t) => tableKey(s.name, t.name))));
      const matched = Object.keys(l.pos).filter((k) => keys.has(k)).length;
      toast(`Layout copied to ${where} (${matched} of ${plural(Object.keys(l.pos).length, "table")} matched)`, "ok");
    } else toast(`Layout copied to ${where} · used when its diagram opens`, "ok");
  }
}
