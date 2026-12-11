// Schema compare (board AA): the compare tab — pick & run (two schemas of the same engine, compare / ignore
// options, saved comparisons), the differences (tree by kind, side-by-side canonical DDL), the migration script
// (direction, ticks — risky steps unticked —, transaction / online / pre-check options, Copy, Save .sql…, Open in
// console) and "out of date" after DDL ran. Loaded on first use (thin hooks in app.ts / explorer.ts).
// Only catalog queries run here (`schema_snapshot`); the script never runs: it opens in a console, where the
// production confirmation applies.
import "../styles/compare.css";
import { api } from "../api";
import { clear, copyText, errMsg, h, icon } from "./dom";
import type { TabPane } from "./tabs";
import { store } from "./state";
import { toast } from "./toast";
import { dataBadge } from "./icons";
import { prodOptions } from "./prodSafety";
import { consoleDb, dataHost, isSqlDriver, sessionFor } from "./dataTools";
import { guardOpen, reportOpenFailure } from "./dialogs";
import { preferences, save } from "../platform";
import { displayPath } from "../webClient";
import type { CompareLabels, CompareOptions, ComparePart, CompareResult, DiffObject, MigrationChange, MigrationScript, SchemaSnapshot, ScriptOptions } from "./compareTypes";
import type { CompareProfile, CompareSide, DiffRow, Filter } from "./compareDiff";
import { PROFILES_KEY, counts, lastRunText, lineDiff, parseProfiles, requiresText, setTick, statusText, tree } from "./compareDiff";

export interface CompareRequest {
  source?: CompareSide;
  target?: CompareSide;
  /** A saved profile's id: its pair and options, run at once. */
  profile?: string;
}

const PARTS: [ComparePart, string, keyof CompareOptions][] = [
  ["tables", "Tables & columns", "tables"],
  ["indexes", "Indexes", "indexes"],
  ["constraints", "Constraints", "constraints"],
  ["views", "Views", "views"],
  ["routines", "Functions & procedures", "routines"],
  ["sequences", "Sequences", "sequences"],
  ["triggers", "Triggers", "triggers"],
];

const WHAT: [keyof CompareOptions, string, string][] = [
  ["tables", "Tables", ""],
  ["columns", "Columns", ""],
  ["indexes", "Indexes", ""],
  ["constraints", "Constraints", "PK, unique, check, FK"],
  ["views", "Views", ""],
  ["routines", "Functions & procedures", ""],
  ["sequences", "Sequences", ""],
  ["triggers", "Triggers", ""],
];

const IGNORE: [keyof CompareOptions | "owners", string][] = [
  ["ignoreWhitespace", "Whitespace and comments in view / function bodies"],
  ["owners", "Owners and grants"],
  ["ignoreCollation", "Collation"],
  ["ignoreOrder", "Column order"],
  ["ignoreNames", "Constraint and index names (match by definition)"],
];

const DEFAULTS: CompareOptions = {
  tables: true,
  columns: true,
  indexes: true,
  constraints: true,
  views: true,
  routines: true,
  sequences: true,
  triggers: true,
  ignoreWhitespace: true,
  ignoreCollation: false,
  ignoreOrder: true,
  ignoreNames: false,
};

const ENGINE_NOTE: Record<string, string> = {
  postgres: "PostgreSQL: also compares identity / default expressions and partition keys. Extensions, roles, enum types and data are not compared.",
  mysql: "MySQL / MariaDB: schema = database. Compares engine (InnoDB), collation and AUTO_INCREMENT columns; not the AUTO_INCREMENT counter.",
  sqlite: "SQLite: schema = main or an attached database. Tables, views and triggers are compared by their SQL text; no functions or sequences exist.",
  mssql: "SQL Server: compares identity, computed columns, defaults, clustered / nonclustered keys and module bodies. Names the engine generated are matched by definition.",
};

const DIALECT: Record<string, string> = { postgres: "PostgreSQL", mysql: "MySQL", mssql: "SQL Server", sqlite: "SQLite" };

// ------------------------------------------------------------------ profiles

export function loadProfiles(): CompareProfile[] {
  try {
    return parseProfiles(preferences.getItem(PROFILES_KEY));
  } catch {
    return [];
  }
}

function saveProfiles(list: CompareProfile[]): void {
  try {
    preferences.setItem(PROFILES_KEY, JSON.stringify(list));
  } catch {
    toast("Couldn’t save the comparison profile", "error");
  }
}

// ------------------------------------------------------------------ opening

/** Opens a compare tab (a saved profile's tab is focused when open). */
export function openCompare(req: CompareRequest = {}): void {
  const h0 = dataHost();
  if (req.profile) {
    const open = h0.tabs().find((p) => p instanceof ComparePane && p.profileId === req.profile);
    if (open) {
      h0.activate(open);
      return;
    }
  }
  void guardOpen("compare", async () => {
    try {
      h0.addTab(new ComparePane(req));
    } catch (e) {
      reportOpenFailure("Schema compare", e);
    }
  });
}

type Scene = "setup" | "diff" | "migrate";
type StepState = "todo" | "run" | "ok" | "fail" | "skip";
interface Step {
  part: ComparePart;
  label: string;
  state: StepState;
  meta: string;
}

const sqlConns = () => store.list().filter((e) => isSqlDriver(e.config.driver));

function sideName(s: CompareSide | null): string {
  return (s && store.conns.get(s.connId)?.config.name) ?? "—";
}

function sidePath(s: CompareSide): string {
  const d = store.conns.get(s.connId)?.config.driver;
  if (d === "mysql") return s.schema;
  return [s.database, s.schema].filter(Boolean).join(".");
}

export class ComparePane implements TabPane {
  readonly kind = "compare" as const;
  readonly el: HTMLElement;
  readonly controls = h("div", { class: "cmp-controls" });
  readonly tabIcon = { icon: "layers", cls: "tt-compare" };
  title = "Schema compare";
  connId: string;
  database: string | null = null;
  profileId: string | null;

  private scene: Scene = "setup";
  private src: CompareSide | null;
  private tgt: CompareSide | null;
  private opts: CompareOptions = { ...DEFAULTS };
  private script: ScriptOptions = { transaction: true, online: false, prechecks: true };
  private saveProfile = false;
  private profileName = "";
  private phase: "ready" | "running" | "error" = "ready";
  private steps: { src: Step[]; tgt: Step[] } = { src: [], tgt: [] };
  private parts: { src: SchemaSnapshot[]; tgt: SchemaSnapshot[] } = { src: [], tgt: [] };
  private failures: { side: "src" | "tgt"; part: ComparePart; message: string }[] = [];
  private skipped = new Set<ComparePart>();
  private seq = 0;
  private result: CompareResult | null = null;
  private reverse: CompareResult | null = null;
  private comparedAt = 0;
  private prevDiffIds: string[] | null = null;
  private stale: string | null = null;
  // differences
  private filter: Filter = "all";
  private showEqual = false;
  private query = "";
  private sel: string | null = null;
  // migration
  private dir: "fwd" | "rev" = "fwd";
  private ticked = new Set<string>();
  private scriptOut: MigrationScript | null = null;
  private scriptErr: string | null = null;
  private scriptTimer = 0;
  private scriptSeq = 0;
  private copied = false;

  private body = h("div", { class: "cmp-body" });

  constructor(req: CompareRequest) {
    const prof = req.profile ? loadProfiles().find((p) => p.id === req.profile) : undefined;
    this.profileId = prof?.id ?? null;
    const sel = !prof && !req.source && !req.target ? dataHost().selectedTarget() : null;
    const selConn = sel ? store.conns.get(sel.connId) : undefined;
    const fromSel: CompareSide | null =
      sel && selConn && isSqlDriver(selConn.config.driver) ? { connId: sel.connId, database: sel.database, schema: selConn.config.driver === "mysql" ? (sel.database ?? "") : selConn.config.driver === "sqlite" ? "main" : (sel.schema ?? "") } : null;
    this.src = prof?.source ?? req.source ?? fromSel;
    this.tgt = prof?.target ?? req.target ?? null;
    if (prof?.options) this.opts = { ...DEFAULTS, ...(prof.options as Partial<CompareOptions>) };
    this.connId = (this.tgt ?? this.src)?.connId ?? sqlConns()[0]?.config.id ?? "";
    this.el = h("div", { class: "cmp-pane" }, this.body);
    this.retitle();
    this.render();
    if (prof) void this.run();
  }

  // ------------------------------------------------------------------ TabPane

  get effectiveDatabase(): string | null {
    return this.database;
  }
  get isRunning(): boolean {
    return this.phase === "running";
  }
  focus(): void {}
  async dispose(): Promise<void> {
    this.seq++;
    window.clearTimeout(this.scriptTimer);
  }
  dropSession(): void {}
  updateSchema(): void {
    // the explorer was refreshed (DDL ran, or Refresh): the comparison may be out of date
    if (!this.result) return;
    const hit = [this.src, this.tgt].find((s) => s && s.connId === this.connId) ?? [this.src, this.tgt].find(Boolean);
    this.stale = `${sideName(hit ?? null)} may have changed after this comparison`;
    if (this.scene !== "setup") this.render();
  }
  async switchDatabase(): Promise<void> {
    toast("Pick the databases on the compare tab’s setup", "info");
  }
  async switchConnection(): Promise<void> {}
  currentSchemaName(): string | null {
    return this.tgt?.schema ?? null;
  }
  async setDefaultSchema(): Promise<void> {}

  private retitle(): void {
    const n = (s: CompareSide | null) => sideName(s);
    this.title = this.src && this.tgt ? `${n(this.src)} → ${n(this.tgt)}` : "Schema compare";
    this.connId = (this.tgt ?? this.src)?.connId ?? this.connId;
    this.database = this.tgt?.database ?? null;
  }

  // ------------------------------------------------------------------ rendering

  private render(): void {
    clear(this.body);
    clear(this.controls);
    const chip = (label: string, on: boolean, go: () => void) =>
      h("button", { class: "cmp-chip" + (on ? " on" : ""), type: "button", onclick: go }, label);
    if (this.result) {
      this.controls.append(
        chip("Setup", this.scene === "setup", () => this.go("setup")),
        chip("Differences", this.scene === "diff", () => this.go("diff")),
        chip("Migration script", this.scene === "migrate", () => this.go("migrate")),
      );
    }
    if (this.scene === "setup") this.renderSetup();
    else if (this.scene === "diff") this.renderDiff();
    else this.renderMigrate();
  }

  private go(s: Scene): void {
    this.scene = s;
    if (s === "migrate") this.refreshScript(0);
    this.render();
  }

  // ------------------------------------------------------------------ setup

  private engineOf(s: CompareSide | null): string | null {
    return s ? (store.conns.get(s.connId)?.config.driver ?? null) : null;
  }

  private problem(): string {
    if (!this.src || !this.tgt) return "Pick a data source and a schema on both sides";
    const se = store.conns.get(this.src.connId);
    const te = store.conns.get(this.tgt.connId);
    if (!se || !te) return "A data source no longer exists";
    if (se.config.driver !== te.config.driver) return `${te.config.name} is ${DIALECT[te.config.driver] ?? te.config.driver}; ${se.config.name} is ${DIALECT[se.config.driver] ?? se.config.driver}. Schema compare needs the same engine on both sides.`;
    if (this.src.connId === this.tgt.connId && (this.src.database ?? "") === (this.tgt.database ?? "") && this.src.schema === this.tgt.schema) return "Pick two different data sources, or two different schemas.";
    if (!this.src.schema || !this.tgt.schema) return "Pick a schema on both sides";
    return "";
  }

  private sideCard(which: "src" | "tgt"): HTMLElement {
    const side = which === "src" ? this.src : this.tgt;
    const other = which === "src" ? this.tgt : this.src;
    const e = side ? store.conns.get(side.connId) : undefined;
    const prob = this.problem();
    const err = which === "tgt" && side && other && prob && !prob.startsWith("Pick a") ? prob : "";
    const prod = e ? prodOptions(e.config) : null;
    const set = (s: CompareSide | null) => {
      if (which === "src") this.src = s;
      else this.tgt = s;
      this.retitle();
      this.render();
    };
    const otherEngine = this.engineOf(other);
    const connSel = h("select", { class: "cmp-select", "aria-label": "Data source" }, h("option", { value: "" }, "Pick a data source…"));
    for (const c of sqlConns()) {
      const bad = otherEngine !== null && c.config.driver !== otherEngine;
      connSel.append(h("option", { value: c.config.id, selected: side?.connId === c.config.id }, `${c.config.name} · ${DIALECT[c.config.driver] ?? c.config.driver}${bad ? " (different engine)" : ""}`));
    }
    connSel.onchange = () => void this.pickConn(which, connSel.value);
    const flat = e?.config.driver === "mysql";
    const dbs = e ? [e.defaultDb, ...e.databases.map((d) => d.name)].filter((x, i, a): x is string => !!x && a.indexOf(x) === i) : [];
    const dbSel = h("select", { class: "cmp-select mono", "aria-label": "Database", disabled: !e || e.config.driver === "sqlite" });
    for (const d of dbs) dbSel.append(h("option", { value: d, selected: (side?.database ?? e?.defaultDb) === d }, d));
    if (e?.config.driver === "sqlite") dbSel.append(h("option", { value: "" }, "main"));
    dbSel.onchange = () => void this.pickDb(which, dbSel.value);
    const schemas = side && e ? store.schemasFor(side.connId, side.database === e.defaultDb ? null : side.database).map((s) => s.name) : [];
    const schSel = h("select", { class: "cmp-select mono", "aria-label": "Schema", disabled: !e || flat });
    if (flat) schSel.append(h("option", { value: side?.schema ?? "" }, "—"));
    else for (const s of schemas.length ? schemas : side?.schema ? [side.schema] : []) schSel.append(h("option", { value: s, selected: side?.schema === s }, s));
    schSel.onchange = () => side && set({ ...side, schema: schSel.value });
    return h(
      "div",
      { class: `cmp-side ${which}${err ? " bad" : ""}${which === "tgt" && prod ? " prod" : ""}` },
      h(
        "div",
        { class: "cmp-side-head" },
        h("span", { class: "cmp-tag" }, which === "src" ? "SOURCE" : "TARGET"),
        h("span", { class: "cmp-role" }, which === "src" ? "how it should be" : "what the script would change"),
        e ? dataBadge(e.config, "cmp-badge", 10) : null,
        prod ? h("span", { class: "cmp-prod" }, "PROD") : null,
      ),
      h("label", { class: "cmp-field" }, "Data source", connSel),
      h("div", { class: "cmp-row2" }, h("label", { class: "cmp-field" }, "Database", dbSel), h("label", { class: "cmp-field" }, flat ? "Schema (= database in MySQL)" : "Schema", schSel)),
      err ? h("div", { class: "cmp-err", role: "alert" }, err) : null,
    );
  }

  private async pickConn(which: "src" | "tgt", id: string): Promise<void> {
    if (!id) {
      if (which === "src") this.src = null;
      else this.tgt = null;
      this.render();
      return;
    }
    if (!(await dataHost().ensureConnected(id))) return;
    const e = store.conns.get(id);
    if (!e) return;
    const db = e.defaultDb;
    const s: CompareSide = { connId: id, database: db, schema: this.defaultSchema(id, db) };
    if (which === "src") this.src = s;
    else this.tgt = s;
    this.retitle();
    this.render();
  }

  private defaultSchema(id: string, db: string | null): string {
    const e = store.conns.get(id);
    if (!e) return "";
    if (e.config.driver === "mysql") return db ?? "";
    if (e.config.driver === "sqlite") return "main";
    const schemas = store.schemasFor(id, db === e.defaultDb ? null : db).map((s) => s.name);
    const def = store.defaultSchemaFor(id, db === e.defaultDb ? null : db);
    return def && schemas.includes(def) ? def : (schemas[0] ?? def ?? "");
  }

  private async pickDb(which: "src" | "tgt", db: string): Promise<void> {
    const side = which === "src" ? this.src : this.tgt;
    if (!side) return;
    const e = store.conns.get(side.connId);
    if (e && db && db !== e.defaultDb) await store.ensureDb(side.connId, db);
    const s: CompareSide = { connId: side.connId, database: db || null, schema: this.defaultSchema(side.connId, db || null) };
    if (which === "src") this.src = s;
    else this.tgt = s;
    this.retitle();
    this.render();
  }

  private unsupportedPart(part: keyof CompareOptions): string {
    const d = this.engineOf(this.src ?? this.tgt);
    if (d === "sqlite" && (part === "routines" || part === "sequences")) return "not in SQLite";
    if (d === "mysql" && part === "sequences") return "not in MySQL";
    return "";
  }

  private renderSetup(): void {
    const sides = h(
      "div",
      { class: "cmp-sides" },
      this.sideCard("src"),
      h(
        "div",
        { class: "cmp-swap" },
        h("button", { class: "cmp-swap-btn", type: "button", "aria-label": "Swap source and target", onclick: () => ((([this.src, this.tgt] = [this.tgt, this.src]), this.retitle(), this.render())) }, "⇄"),
        h("span", null, "swap"),
      ),
      this.sideCard("tgt"),
    );
    this.body.append(sides);
    const box = (cls: string, title: string, ...kids: (Node | null)[]) => h("div", { class: "cmp-box " + cls }, h("div", { class: "cmp-box-title" }, title), ...kids);
    if (this.phase === "ready") {
      const what = h("div", { class: "cmp-grid" });
      for (const [k, label, note] of WHAT) {
        const na = this.unsupportedPart(k);
        const cb = h("input", { type: "checkbox", checked: !na && this.opts[k], disabled: !!na, onchange: () => (this.opts = { ...this.opts, [k]: cb.checked }) });
        what.append(h("label", { class: "check" + (na ? " na" : ""), title: na }, cb, h("span", { class: "cmp-grow" }, label), h("span", { class: "cmp-note" }, na || note)));
      }
      const ign = h("div", { class: "cmp-list" });
      for (const [k, label] of IGNORE) {
        if (k === "owners") {
          ign.append(h("label", { class: "check na", title: "Owners and grants are never compared" }, h("input", { type: "checkbox", checked: true, disabled: true }), h("span", null, label)));
          continue;
        }
        const cb = h("input", { type: "checkbox", checked: this.opts[k], onchange: () => (this.opts = { ...this.opts, [k]: cb.checked }) });
        ign.append(h("label", { class: "check" }, cb, h("span", null, label)));
      }
      const eng = this.engineOf(this.src ?? this.tgt);
      this.body.append(h("div", { class: "cmp-opts" }, box("what", "Compare", what), box("ignore", "Ignore", ign)), h("div", { class: "cmp-engine-note" }, eng ? ENGINE_NOTE[eng] : "Two data sources of the same engine, or two schemas in one."));
    } else {
      const prog = h("div", { class: "cmp-progress" });
      for (const which of ["src", "tgt"] as const) {
        const side = which === "src" ? this.src : this.tgt;
        const e = side ? store.conns.get(side.connId) : undefined;
        const steps = this.steps[which];
        const card = h(
          "div",
          { class: "cmp-box" },
          h("div", { class: "cmp-prog-head" }, h("b", null, sideName(side)), e && !!prodOptions(e.config) ? h("span", { class: "cmp-prod" }, "PROD") : null, h("span", { class: "cmp-grow" }), h("span", { class: "cmp-note" }, which === "src" ? "source" : "target")),
        );
        for (const s of steps) {
          const g = { todo: "·", run: "◌", ok: "✓", fail: "✕", skip: "·" }[s.state];
          card.append(h("div", { class: "cmp-step " + s.state }, h("span", { class: "cmp-step-g" }, g), h("span", { class: "cmp-step-l" }, s.label), h("span", { class: "cmp-bar" }, h("i", { style: `width:${s.state === "ok" ? 100 : s.state === "run" ? 50 : s.state === "fail" ? 36 : 0}%` })), h("span", { class: "cmp-step-m" }, s.meta)));
        }
        prog.append(card);
      }
      this.body.append(prog);
      if (this.phase === "error" && this.failures.length) {
        const f = this.failures[0];
        const label = PARTS.find((p) => p[0] === f.part)?.[1] ?? f.part;
        const who = sideName(f.side === "src" ? this.src : this.tgt);
        this.body.append(
          h(
            "div",
            { class: "cmp-alert", role: "alert" },
            h("span", { class: "cmp-alert-ico" }, "!"),
            h(
              "div",
              { class: "cmp-grow" },
              h("b", null, `Couldn’t read ${label.toLowerCase()} from ${who}`),
              h("div", { class: "mono cmp-alert-msg" }, f.message),
              h("div", null, `Everything else was read. Retry, or compare without ${label.toLowerCase()} — they will show as “not compared”.`),
            ),
            h("button", { class: "btn sm", type: "button", onclick: () => void this.retry() }, "Retry"),
            h("button", { class: "btn sm", type: "button", onclick: () => void this.skipFailed() }, `Compare without ${label.toLowerCase()}`),
          ),
        );
      }
    }
    this.body.append(h("div", { class: "cmp-grow" }));
    if (this.phase === "ready") {
      const profiles = loadProfiles();
      if (profiles.length) {
        const row = h("div", { class: "cmp-saved" }, h("span", { class: "cmp-note" }, "Saved comparisons"));
        for (const p of profiles) {
          const b = h("button", { class: "cmp-saved-chip", type: "button", title: `${sideName(p.source)} → ${sideName(p.target)} · ${sidePath(p.target)}`, onclick: () => this.useProfile(p) }, h("span", { class: "cmp-play" }, "▶"), p.name, h("span", { class: "cmp-note" }, lastRunText(p, Date.now())));
          b.oncontextmenu = (ev: MouseEvent) => {
            ev.preventDefault();
            saveProfiles(loadProfiles().filter((x) => x.id !== p.id));
            toast(`Removed the comparison “${p.name}”`, "info");
            this.render();
          };
          row.append(b);
        }
        this.body.append(row);
      }
    }
    const prob = this.problem();
    const saveCb = h("input", { type: "checkbox", checked: this.saveProfile, onchange: () => ((this.saveProfile = saveCb.checked), this.render()) });
    if (!this.profileName && this.src && this.tgt) this.profileName = `${sideName(this.src).replace(/^Payment /, "")} → ${sideName(this.tgt).replace(/^Payment /, "")} · ${this.tgt.schema}`;
    const nameIn = h("input", { class: "cmp-input", "aria-label": "Profile name", value: this.profileName, oninput: () => (this.profileName = nameIn.value) });
    const running = this.phase === "running";
    this.body.append(
      h(
        "div",
        { class: "cmp-foot" },
        this.phase === "ready" ? h("label", { class: "check" }, saveCb, h("span", null, "Save as comparison profile")) : null,
        this.phase === "ready" && this.saveProfile ? nameIn : null,
        h("span", { class: "cmp-grow" }),
        h("span", { class: "cmp-note" }, prob && this.phase === "ready" ? (prob.startsWith("Pick a data") ? prob : "Fix the target to compare") : running ? "Reading both catalogs in parallel · read-only" : this.phase === "error" ? "Read failed" : "Reads the catalog only · nothing changes"),
        running ? h("button", { class: "btn", type: "button", onclick: () => this.cancel() }, "Cancel") : null,
        !running ? h("button", { class: "btn primary", type: "button", disabled: !!prob, onclick: () => void this.run() }, "Compare") : null,
      ),
    );
  }

  private useProfile(p: CompareProfile): void {
    this.profileId = p.id;
    this.src = p.source;
    this.tgt = p.target;
    if (p.options) this.opts = { ...DEFAULTS, ...(p.options as Partial<CompareOptions>) };
    this.retitle();
    void this.run();
  }

  private cancel(): void {
    this.seq++;
    this.phase = "ready";
    this.render();
  }

  // ------------------------------------------------------------------ reading

  private wanted(): ComparePart[] {
    const o = this.opts;
    return PARTS.filter(([p, , k]) => (p === "tables" ? o.tables || o.columns : o[k]) && !this.unsupportedPart(k) && !this.skipped.has(p)).map(([p]) => p);
  }

  async run(): Promise<void> {
    const prob = this.problem();
    if (prob) {
      toast(prob, "info");
      return;
    }
    if (this.saveProfile && this.src && this.tgt) {
      const list = loadProfiles();
      const id = this.profileId ?? `p${Date.now().toString(36)}`;
      const p: CompareProfile = { id, name: this.profileName.trim() || "Comparison", source: this.src, target: this.tgt, options: { ...this.opts }, palette: true, lastAt: null, lastCount: null };
      saveProfiles([...list.filter((x) => x.id !== id), p]);
      this.profileId = id;
      this.saveProfile = false;
    }
    this.prevDiffIds = this.result ? this.result.comparison.objects.filter((o) => o.status !== "equal").map((o) => o.id) : null;
    this.skipped.clear();
    this.parts = { src: [], tgt: [] };
    this.failures = [];
    const parts = this.wanted();
    const mk = (): Step[] => parts.map((p) => ({ part: p, label: PARTS.find((x) => x[0] === p)?.[1] ?? p, state: "todo", meta: "" }));
    this.steps = { src: mk(), tgt: mk() };
    this.phase = "running";
    this.scene = "setup";
    this.render();
    const my = ++this.seq;
    await Promise.all([this.readSide("src", parts, my), this.readSide("tgt", parts, my)]);
    if (my !== this.seq) return;
    if (this.failures.length) {
      this.phase = "error";
      this.render();
      return;
    }
    await this.compareNow(my);
  }

  private async readSide(which: "src" | "tgt", parts: ComparePart[], my: number): Promise<void> {
    const side = (which === "src" ? this.src : this.tgt) as CompareSide;
    let sid: string;
    try {
      sid = (await sessionFor(side.connId, side.database)).sessionId;
    } catch (e) {
      for (const p of parts) this.failures.push({ side: which, part: p, message: errMsg(e) });
      for (const s of this.steps[which]) s.state = "fail";
      return;
    }
    for (const part of parts) {
      if (my !== this.seq) return;
      const step = this.steps[which].find((s) => s.part === part) as Step;
      step.state = "run";
      step.meta = "reading…";
      this.renderIfSetup();
      try {
        const snap = await api.schemaSnapshot(sid, side.schema, [part]);
        if (my !== this.seq) return;
        const err = snap.errors.find((x) => x.part === part);
        if (err) {
          step.state = "fail";
          step.meta = "couldn’t be read";
          this.failures.push({ side: which, part, message: err.message });
          snap.errors = [];
        } else {
          step.state = "ok";
          step.meta = this.partMeta(part, snap);
        }
        this.parts[which].push(snap);
      } catch (e) {
        step.state = "fail";
        step.meta = "couldn’t be read";
        this.failures.push({ side: which, part, message: errMsg(e) });
      }
      this.renderIfSetup();
    }
  }

  private partMeta(part: ComparePart, s: SchemaSnapshot): string {
    const n = (x: number, w: string) => `${x} ${w}${x === 1 ? "" : "s"}`;
    switch (part) {
      case "tables":
        return n(s.tables.length, "table");
      case "indexes":
        return String(s.tables.reduce((a, t) => a + t.indexes.length, 0));
      case "views":
        return String(s.views.length);
      case "routines":
        return String(s.routines.length);
      case "sequences":
        return String(s.sequences.length);
      case "triggers":
        return String(s.triggers.length);
      default:
        return "✓";
    }
  }

  private renderIfSetup(): void {
    if (this.scene === "setup") this.render();
  }

  private async retry(): Promise<void> {
    const failed = [...new Set(this.failures.map((f) => f.part))];
    const sides = [...new Set(this.failures.map((f) => f.side))];
    this.failures = [];
    this.phase = "running";
    const my = ++this.seq;
    for (const w of sides) this.parts[w] = this.parts[w].filter((p) => !p.parts.length || !failed.some((f) => p.parts.includes(f)));
    this.render();
    await Promise.all(sides.map((w) => this.readSide(w, failed, my)));
    if (my !== this.seq) return;
    if (this.failures.length) {
      this.phase = "error";
      this.render();
      return;
    }
    await this.compareNow(my);
  }

  private async skipFailed(): Promise<void> {
    for (const f of this.failures) this.skipped.add(f.part);
    this.failures = [];
    const my = ++this.seq;
    await this.compareNow(my);
  }

  private labels(fwd: boolean): CompareLabels {
    const s = (fwd ? this.src : this.tgt) as CompareSide;
    const t = (fwd ? this.tgt : this.src) as CompareSide;
    const now = new Date();
    const pad = (x: number) => String(x).padStart(2, "0");
    return {
      source: `${sideName(s)} · ${sidePath(s)}`,
      target: `${sideName(t)} · ${sidePath(t)}`,
      sourceName: sideName(s),
      targetName: sideName(t),
      generatedAt: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    };
  }

  private async compareNow(my: number): Promise<void> {
    try {
      const r = await api.schemaCompare(this.parts.src, this.parts.tgt, this.opts, this.script, this.labels(true));
      if (my !== this.seq) return;
      this.result = r;
      this.reverse = null;
      this.ticked = new Set(r.selection);
      this.dir = "fwd";
      this.comparedAt = Date.now();
      this.stale = null;
      this.phase = "ready";
      this.scene = "diff";
      const diffs = r.comparison.objects.filter((o) => o.status !== "equal");
      this.sel = diffs[0]?.id ?? null;
      this.scriptOut = null;
      if (this.profileId) {
        const list = loadProfiles();
        const p = list.find((x) => x.id === this.profileId);
        if (p) {
          p.lastAt = this.comparedAt;
          p.lastCount = diffs.length;
          saveProfiles(list);
        }
      }
      this.render();
    } catch (e) {
      if (my !== this.seq) return;
      this.phase = "ready";
      this.render();
      toast(`Compare failed: ${errMsg(e)}`, "error");
    }
  }

  // ------------------------------------------------------------------ differences

  private pairHeader(): HTMLElement {
    const t = this.tgt as CompareSide;
    const te = store.conns.get(t.connId);
    const n = this.result?.comparison.objects.length ?? 0;
    const time = new Date(this.comparedAt).toTimeString().slice(0, 5);
    return h(
      "div",
      { class: "cmp-pair" },
      h("span", { class: "cmp-dot src", title: "Source" }),
      h("b", null, sideName(this.src)),
      h("span", { class: "cmp-note" }, "→"),
      h("span", { class: "cmp-dot tgt", title: "Target" }),
      h("b", null, sideName(this.tgt)),
      te && !!prodOptions(te.config) ? h("span", { class: "cmp-prod" }, "PROD") : null,
      h("span", { class: "mono cmp-path" }, sidePath(t)),
      h("span", { class: "cmp-note" }, `compared ${time} · ${n} objects`),
      h("span", { class: "cmp-grow" }),
      h("button", { class: "btn sm", type: "button", onclick: () => void this.run() }, "↻ Re-compare"),
      this.scene === "diff" ? h("button", { class: "btn sm primary", type: "button", onclick: () => this.go("migrate") }, "Migration script →") : null,
    );
  }

  private banner(): HTMLElement | null {
    const r = this.result;
    if (!r) return null;
    if (this.stale)
      return h(
        "div",
        { class: "cmp-banner warn", role: "status" },
        h("span", { class: "cmp-bdot" }),
        h("div", { class: "cmp-grow" }, h("b", null, this.stale), h("div", null, `The list below is from ${new Date(this.comparedAt).toTimeString().slice(0, 5)}.`)),
        h("button", { class: "btn sm primary", type: "button", onclick: () => void this.run() }, "Re-compare now"),
      );
    if (this.prevDiffIds) {
      const now = new Set(r.comparison.objects.filter((o) => o.status !== "equal").map((o) => o.id));
      const resolved = this.prevDiffIds.filter((id) => !now.has(id)).length;
      return h(
        "div",
        { class: "cmp-banner ok", role: "status" },
        h("span", { class: "cmp-bdot" }),
        h("div", { class: "cmp-grow" }, h("b", null, `Re-compared at ${new Date(this.comparedAt).toTimeString().slice(0, 5)} · ${resolved} resolved, ${now.size} left`), now.size ? h("div", null, "What is left is what you chose not to change (or what changed since).") : null),
      );
    }
    return null;
  }

  private renderDiff(): void {
    const r = this.result as CompareResult;
    const objs = r.comparison.objects;
    const c = counts(objs);
    const srcN = sideName(this.src);
    const tgtN = sideName(this.tgt);
    this.body.append(this.pairHeader());
    const bn = this.banner();
    if (bn) this.body.append(bn);
    const filters = h("div", { class: "cmp-filters" });
    for (const [f, label, glyph] of [["all", "All", ""], ["source", `Only in ${srcN}`, "+"], ["target", `Only in ${tgtN}`, "−"], ["different", "Different", "≠"]] as [Filter, string, string][]) {
      filters.append(h("button", { class: "cmp-chip" + (this.filter === f ? " on" : ""), type: "button", onclick: () => ((this.filter = f), this.render()) }, glyph ? h("b", { class: "g-" + f }, glyph) : null, label, h("span", { class: "cmp-note" }, String(c[f]))));
    }
    const eq = h("input", { type: "checkbox", role: "switch", checked: this.showEqual, onchange: () => ((this.showEqual = eq.checked), this.render()) });
    const q = h("input", { type: "search", placeholder: "Filter objects", "aria-label": "Filter objects", value: this.query });
    q.oninput = () => {
      this.query = q.value;
      this.renderTree(treeEl);
    };
    filters.append(h("label", { class: "check cmp-eq" }, eq, h("span", null, `Show equal (${c.equal})`)), h("span", { class: "cmp-grow" }), h("label", { class: "cmp-find" }, icon("search", 12), q));
    this.body.append(filters);
    if (r.comparison.notCompared.length) this.body.append(h("div", { class: "cmp-notcmp" }, `Not compared: ${r.comparison.notCompared.join(", ")}`));
    if (c.all === 0 && !this.showEqual) {
      const sch = sidePath(this.tgt as CompareSide);
      this.body.append(
        h(
          "div",
          { class: "cmp-same" },
          h("span", { class: "cmp-same-ico" }, "✓"),
          h("div", { class: "cmp-same-title" }, "The schemas match"),
          h("div", { class: "cmp-note" }, `All ${objs.length} objects in ${sch} are the same in ${srcN} and ${tgtN} (ignoring whitespace, comments, owners and grants).`),
        ),
      );
      return;
    }
    const treeEl = h("div", { class: "cmp-tree" });
    const detail = h("div", { class: "cmp-detail" });
    this.renderTree(treeEl);
    this.renderDetail(detail);
    this.body.append(h("div", { class: "cmp-split" }, treeEl, detail));
  }

  private visible(): DiffObject[] {
    const r = this.result as CompareResult;
    return tree(r.comparison.objects, this.filter, this.query, this.showEqual).flatMap((g) => g.objects);
  }

  private renderTree(el: HTMLElement): void {
    clear(el);
    const r = this.result as CompareResult;
    const groups = tree(r.comparison.objects, this.filter, this.query, this.showEqual);
    if (!groups.length) {
      el.append(h("div", { class: "cmp-empty" }, "No differences match this filter."));
      return;
    }
    const glyph: Record<string, string> = { source: "+", target: "−", different: "≠", equal: "=" };
    for (const g of groups) {
      const n = g.objects.length - g.equal;
      el.append(h("div", { class: "cmp-group" }, h("span", { class: "cmp-grow" }, g.label), h("span", null, `${n}${g.equal ? ` + ${g.equal} equal` : ""}`)));
      for (const o of g.objects) {
        const sel = this.sel === o.id;
        const meta = o.status === "equal" ? "equal" : o.details.length && o.status === "different" ? `${o.details.length} change${o.details.length === 1 ? "" : "s"}` : o.status === "source" ? "new" : o.status === "target" ? "only in target" : "";
        el.append(
          h(
            "button",
            { class: "cmp-obj" + (sel ? " on" : "") + (o.status === "equal" ? " eq" : ""), type: "button", onclick: () => ((this.sel = o.id), this.render()) },
            h("span", { class: "cmp-g st-" + o.status }, glyph[o.status]),
            h("span", { class: "mono cmp-oname" }, o.table ? `${o.table}.${o.name}` : o.name),
            h("span", { class: "cmp-note" }, meta),
          ),
        );
        if (sel && o.status === "different")
          for (const d of o.details) el.append(h("button", { class: "cmp-obj sub", type: "button", onclick: () => ((this.sel = o.id), this.render()) }, h("span", { class: "cmp-g st-" + (d.glyph === "+" ? "source" : d.glyph === "-" ? "target" : "different") }, d.glyph === "-" ? "−" : d.glyph === "~" ? "≠" : "+"), h("span", { class: "mono cmp-oname" }, d.label)));
      }
    }
  }

  private renderDetail(el: HTMLElement): void {
    const r = this.result as CompareResult;
    const o = r.comparison.objects.find((x) => x.id === this.sel);
    if (!o) {
      el.append(h("div", { class: "cmp-empty" }, "Pick an object"));
      return;
    }
    const srcN = sideName(this.src);
    const tgtN = sideName(this.tgt);
    const vis = this.visible().filter((x) => x.status !== "equal");
    const move = (k: number) => {
      const i = vis.findIndex((x) => x.id === this.sel);
      const n = vis[(i + k + vis.length) % vis.length];
      if (n) {
        this.sel = n.id;
        this.render();
      }
    };
    el.append(
      h(
        "div",
        { class: "cmp-dhead" },
        h(
          "div",
          { class: "cmp-dline" },
          h("span", { class: "cmp-kind" }, o.kind),
          h("span", { class: "mono cmp-dname" }, o.table ? `${o.table}.${o.name}` : o.name),
          h("span", { class: "cmp-pill st-" + o.status }, statusText(o.status, srcN, tgtN)),
          h("span", { class: "cmp-grow" }),
          h("button", { class: "btn xs", type: "button", onclick: () => move(-1), "aria-label": "Previous difference" }, "↑"),
          h("button", { class: "btn xs", type: "button", onclick: () => move(1) }, "Next difference ↓"),
        ),
        o.details.length ? h("div", { class: "cmp-chips" }, ...o.details.map((d) => h("span", { class: "mono cmp-dchip st-" + (d.glyph === "+" ? "source" : d.glyph === "-" ? "target" : "different") }, h("b", null, d.glyph === "-" ? "−" : d.glyph === "~" ? "≠" : "+"), d.label, d.detail ? h("span", { class: "cmp-note" }, d.detail) : null))) : null,
      ),
    );
    if (o.status === "equal") {
      el.append(h("div", { class: "cmp-empty" }, "Identical in both · nothing to change"));
      return;
    }
    el.append(h("div", { class: "cmp-cols" }, h("span", { class: "src" }, srcN, h("span", { class: "cmp-note" }, " · source")), h("span", { class: "tgt" }, tgtN, h("span", { class: "cmp-note" }, " · target"))));
    const rows: DiffRow[] = o.source.length && o.target.length ? lineDiff(o.source, o.target) : [];
    const grid = h("div", { class: "cmp-ddl mono" });
    const cell = (n: number, segs: { t: string; hl: boolean }[], cls: string) => [h("span", { class: "cmp-ln " + cls }, n ? String(n) : ""), h("span", { class: "cmp-code " + cls }, ...segs.map((s) => (s.hl ? h("mark", null, s.t) : document.createTextNode(s.t))))];
    if (rows.length) {
      for (const row of rows) {
        const lc = row.kind === "=" ? "" : row.kind === "l" ? "add" : row.kind === "~" ? "chg" : "none";
        const rc = row.kind === "=" ? "" : row.kind === "r" ? "del" : row.kind === "~" ? "chg" : "none";
        grid.append(...cell(row.ln, row.l, lc), ...cell(row.rn, row.r, rc));
      }
    } else {
      const left = o.source.length > 0;
      const only = left ? o.source : o.target;
      only.forEach((t, i) => {
        const note = i === 0 ? [{ t: `Not in ${left ? tgtN : srcN}`, hl: false }] : [];
        if (left) grid.append(...cell(i + 1, [{ t, hl: false }], "add"), ...cell(0, note, "none muted"));
        else grid.append(...cell(0, note, "none muted"), ...cell(i + 1, [{ t, hl: false }], "del"));
      });
    }
    el.append(grid);
  }

  // ------------------------------------------------------------------ migration

  private current(): CompareResult | null {
    return this.dir === "fwd" ? this.result : this.reverse;
  }

  private async setDir(d: "fwd" | "rev"): Promise<void> {
    if (d === this.dir) return;
    this.dir = d;
    this.copied = false;
    if (d === "rev" && !this.reverse) {
      try {
        this.reverse = await api.schemaCompare(this.parts.tgt, this.parts.src, this.opts, this.script, this.labels(false));
      } catch (e) {
        toast(`Couldn’t plan the reverse direction: ${errMsg(e)}`, "error");
        this.dir = "fwd";
        return;
      }
    }
    this.ticked = new Set((this.current() as CompareResult).selection);
    this.scriptOut = null;
    this.refreshScript(0);
    this.render();
  }

  private refreshScript(delay = 120): void {
    window.clearTimeout(this.scriptTimer);
    this.scriptTimer = window.setTimeout(() => void this.loadScript(), delay);
  }

  private async loadScript(): Promise<void> {
    const cur = this.current();
    if (!cur) return;
    const my = ++this.scriptSeq;
    const fwd = this.dir === "fwd";
    try {
      const s = await api.schemaMigration(fwd ? this.parts.src : this.parts.tgt, fwd ? this.parts.tgt : this.parts.src, this.opts, this.script, this.labels(fwd), [...this.ticked]);
      if (my !== this.scriptSeq) return;
      this.scriptOut = s;
      this.scriptErr = null;
    } catch (e) {
      if (my !== this.scriptSeq) return;
      this.scriptErr = errMsg(e);
    }
    if (this.scene === "migrate") this.render();
  }

  private targetSide(): CompareSide {
    return (this.dir === "fwd" ? this.tgt : this.src) as CompareSide;
  }

  private renderMigrate(): void {
    const cur = this.current() as CompareResult;
    const srcN = sideName(this.src);
    const tgtN = sideName(this.tgt);
    const dialect = DIALECT[this.engineOf(this.tgt) ?? ""] ?? "";
    const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Direction" });
    for (const [d, label] of [["fwd", `Make ${tgtN} like ${srcN}`], ["rev", `Make ${srcN} like ${tgtN}`]] as ["fwd" | "rev", string][])
      seg.append(h("button", { class: "seg-btn" + (this.dir === d ? " on" : ""), type: "button", role: "radio", "aria-checked": String(this.dir === d), onclick: () => void this.setDir(d) }, label));
    this.body.append(h("div", { class: "cmp-mbar" }, seg, h("span", { class: "cmp-grow" }), h("span", { class: "cmp-note" }, dialect)));
    const list = h("div", { class: "cmp-changes" });
    const safe = cur.changes.filter((c) => c.risk === 0);
    const risky = cur.changes.filter((c) => c.risk > 0);
    const item = (c: MigrationChange) => {
      const na = c.unsupported;
      const on = !na && this.ticked.has(c.id);
      const cb = h("input", { type: "checkbox", "aria-label": "Include", checked: on, disabled: !!na });
      cb.onchange = () => {
        this.ticked = setTick(cur.changes, this.ticked, c.id, cb.checked);
        this.copied = false;
        this.refreshScript();
        this.render();
      };
      const note = na ? `n/a — ${na}` : [c.note, requiresText(cur.changes, c)].filter(Boolean).join(" ");
      return h(
        "div",
        { class: `cmp-ch r${c.risk}${on ? " on" : ""}${na ? " na" : ""}` },
        cb,
        h("div", { class: "cmp-grow" }, h("div", { class: "cmp-ch-l" }, h("b", { class: "g" + (c.glyph === "-" ? "-" : c.glyph === "~" ? "~" : "+") }, c.glyph === "-" ? "−" : c.glyph === "~" ? "≠" : "+"), c.label), note ? h("div", { class: "cmp-ch-n" }, note) : null),
      );
    };
    list.append(h("div", { class: "cmp-group" }, h("span", { class: "cmp-grow" }, "Changes"), h("span", null, `${safe.filter((c) => this.ticked.has(c.id)).length} of ${safe.length} ticked`)));
    safe.forEach((c) => list.append(item(c)));
    if (risky.length) {
      list.append(h("div", { class: "cmp-group risky" }, h("span", { class: "cmp-grow" }, "⚠ Needs review · unticked by default"), h("span", null, `${risky.filter((c) => this.ticked.has(c.id)).length} of ${risky.length}`)));
      risky.forEach((c) => list.append(item(c)));
    }
    if (!cur.changes.length) list.append(h("div", { class: "cmp-empty" }, "Nothing to change in this direction."));
    const d = this.engineOf(this.tgt);
    const opt = (k: keyof ScriptOptions, label: string, note: string, disabled: boolean) => {
      const cb = h("input", { type: "checkbox", checked: this.script[k] && !disabled, disabled });
      cb.onchange = () => {
        this.script = { ...this.script, [k]: cb.checked };
        this.copied = false;
        this.refreshScript(0);
      };
      return h("label", { class: "check" + (disabled ? " na" : "") }, cb, h("span", null, label, h("span", { class: "cmp-note" }, " " + note)));
    };
    const onlineNote = { postgres: "— CONCURRENTLY; FKs NOT VALID + VALIDATE", mysql: "— ALGORITHM=INPLACE, LOCK=NONE", mssql: "— ONLINE = ON (Enterprise)", sqlite: "— n/a in SQLite" }[d ?? "postgres"] ?? "";
    const opts = h(
      "div",
      { class: "cmp-sopts" },
      opt("transaction", "One transaction", d === "mysql" ? "— not possible in MySQL" : "— a failure undoes everything", d === "mysql"),
      opt("online", "Online index builds", onlineNote, d === "sqlite"),
      opt("prechecks", "Pre-checks", "— read-only counts for risky steps", false),
    );
    const s = this.scriptOut;
    const lines = h("div", { class: "cmp-script mono" });
    if (s) s.lines.forEach((l, i) => lines.append(h("div", { class: "cmp-sl k-" + l.kind }, h("span", { class: "cmp-ln" }, String(i + 1)), h("span", { class: "cmp-code" }, l.text))));
    else lines.append(h("div", { class: "cmp-empty" }, this.scriptErr ?? "Writing the script…"));
    const tgt = this.targetSide();
    const te = store.conns.get(tgt.connId);
    const prod = te ? !!prodOptions(te.config) : false;
    const meta = s ? `${s.statementCount} statement${s.statementCount === 1 ? "" : "s"}${s.precheckCount ? ` + ${s.precheckCount} pre-check${s.precheckCount === 1 ? "" : "s"}` : ""} · ${dialect}` : "";
    const skipped = s?.skipped.length ? h("div", { class: "cmp-ch-n warn" }, `${s.skipped.length} ticked change${s.skipped.length === 1 ? " is" : "s are"} left out: a change they need isn’t ticked.`) : null;
    this.body.append(
      h(
        "div",
        { class: "cmp-msplit" },
        h("div", { class: "cmp-mleft" }, list, opts),
        h(
          "div",
          { class: "cmp-mright" },
          h(
            "div",
            { class: "cmp-shead" },
            h("b", null, "Script"),
            h("span", { class: "cmp-note" }, meta),
            s && s.risky ? h("span", { class: "cmp-risk" }, `${s.risky} risky step${s.risky === 1 ? "" : "s"}`) : null,
            h("span", { class: "cmp-grow" }),
            h("button", { class: "btn sm", type: "button", disabled: !s, onclick: () => void this.copyScript() }, this.copied ? "Copied ✓" : "Copy"),
            h("button", { class: "btn sm", type: "button", disabled: !s, onclick: () => void this.saveScript() }, "Save .sql…"),
            h("button", { class: "btn sm primary", type: "button", disabled: !s || !s.statementCount, onclick: () => this.openInConsole() }, "Open in console"),
          ),
          skipped,
          lines,
          h("div", { class: "cmp-sfoot" }, `Nothing runs from this tab. Open in console puts the script in a new console on ${sideName(tgt)}${prod ? " — under the PRODUCTION bar, where Run asks for confirmation." : "."}${d === "mysql" || d === "sqlite" ? " Trigger and routine bodies with several statements: run the saved .sql with Run SQL file… (the console splits at every ;)." : ""}`),
        ),
      ),
    );
  }

  private async copyScript(): Promise<void> {
    if (!this.scriptOut) return;
    await copyText(this.scriptOut.text);
    this.copied = true;
    this.render();
  }

  private async saveScript(): Promise<void> {
    if (!this.scriptOut) return;
    try {
      const path = await save({ title: "Save migration script", defaultPath: "migration.sql", filters: [{ name: "SQL", extensions: ["sql"] }], purpose: "sql" });
      if (!path) return;
      await api.writeTextFile(path, this.scriptOut.text + "\n");
      toast(`Saved ${displayPath(path)}`, "ok");
    } catch (e) {
      toast(`Save failed: ${errMsg(e)}`, "error");
    }
  }

  /** The script in a new console on the target (never run from here). */
  private openInConsole(): void {
    if (!this.scriptOut) return;
    const t = this.targetSide();
    const e = store.conns.get(t.connId);
    const schema = e?.config.driver === "mysql" || e?.config.driver === "sqlite" ? null : t.schema;
    dataHost().openConsole(t.connId, { sql: this.scriptOut.text + "\n", database: consoleDb(t.connId, t.database), schema, title: "migration.sql" });
  }
}
