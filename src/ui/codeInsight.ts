// v0.25 (board AB · smarter SQL editor): code insight in SQL consoles, the CodeMirror side. Loaded lazily by
// console.ts (dynamic import; nothing here is in the initial bundle). It plugs one extension into the console's
// editor (SqlEditor.setInsight):
// - completion: FK-aware JOINs with the ON condition, alias-aware columns with types / keys, schema-qualified tables
//   (the pure logic is insightCore.ts; the statement is re-parsed only at the caret's statement, on demand);
// - inspections: debounced after typing, statement by statement with a cache by statement text (only edited
//   statements are parsed again), on the cached schema of the data source — no server round trip per keystroke;
//   underlines, problem card with quick fixes (text edits only — never runs SQL), scrollbar ticks, problem chips and
//   the problems list;
// - hover cards, go to declaration (⌘/Ctrl-click, F12: explorer or DDL — a setting), rename alias.
// Schema data: the explorer's introspection (per data source, already cached), table statistics through
// tableStats.ts (cached with a TTL; asked once per data source), column comments through `table_extras` only when a
// card / completion detail shows a column (cached per table until the schema is refreshed).
import { Decoration, EditorView, ViewPlugin, hoverTooltip, keymap, showTooltip } from "@codemirror/view";
import type { DecorationSet, Tooltip, ViewUpdate } from "@codemirror/view";
import { EditorState, Prec, StateEffect, StateField } from "@codemirror/state";
import type { ChangeDesc, Extension } from "@codemirror/state";
import { acceptCompletion, autocompletion, completionStatus, pickedCompletion, selectedCompletion, startCompletion } from "@codemirror/autocomplete";
import type { Completion, CompletionContext, CompletionResult, CompletionSection } from "@codemirror/autocomplete";
import { api } from "../api";
import type { Driver, SchemaNode, TableKind } from "../types";
import type { SqlEditor } from "./editor";
import type { ConsoleHost } from "./console";
import { clear, h } from "./dom";
import { store } from "./state";
import { getSettings, onSettingsChange, updateSettings } from "./settings";
import { formatBinding, matchAction, shortcutLabel } from "./keymap";
import { openTableSql } from "./sqlTemplates";
import { toast } from "./toast";
import { getTableStats, peekTableStats } from "./tableStats";
import { showDdl } from "./dataActions";
import { openSettings } from "./dialogs";
import { promptDialog } from "./prompt";
import { isProduction } from "./perfSettings";
import { INSPECTIONS, readInsight, starThreshold } from "./insightSettings";
import type { InsightSettings, InspectionId, Severity } from "./insightSettings";
import { cursorContext, parseStatement } from "./sqlScope";
import type { Parsed } from "./sqlScope";
import * as core from "./insightCore";

/** What the console is bound to. */
export interface InsightSource {
  connId: string;
  /** The console's database (null = the data source's default). */
  database: string | null;
  /** The real database name (for Refresh schema, DDL, the explorer). */
  dbName: string | null;
  driver: Driver;
  schemas: SchemaNode[];
  defaultSchema: string | null;
}

export interface TableTarget {
  connId: string;
  database: string | null;
  schema: string;
  table: string;
  kind: TableKind;
  column?: string;
}

/** What the console is bound to (its own schema choice, else null). */
export interface ConsoleBinding {
  connId: string;
  database: string | null;
  schema: string | null;
}

export interface InsightContext {
  editor: SqlEditor;
  host: Pick<ConsoleHost, "revealInExplorer" | "openConsole">;
  binding: () => ConsoleBinding;
}

export type InsightCommand = "goToDeclaration" | "quickFix" | "applyQuickFix" | "renameAlias" | "showProblems";

export interface InsightHandle {
  /** The console's schema / binding changed: recompute the catalog and inspect again. */
  refresh(): void;
  /** Palette / menu commands on the caret ("goToDeclaration" | "quickFix" | "showProblems"). */
  command(id: string): void;
  destroy(): void;
}

const SQL_DRIVERS = new Set<Driver>(["postgres", "mysql", "sqlite", "mssql"]);
/** Larger documents are not inspected (completion and hover still work). */
const MAX_LINT_CHARS = 400_000;
const MAX_LINT_STMTS = 600;
const LINT_DELAY_MS = 400;

// ---- module caches (per data source, shared by all consoles)
const loadedAt = new Map<string, number>();
const commentCache = new Map<string, Promise<Record<string, string>>>();
const statsAsked = new Map<string, number>();
store.onSchema((id) => {
  loadedAt.set(id, Date.now());
  for (const k of [...commentCache.keys()]) if (k.startsWith(id + "\u0000")) commentCache.delete(k);
});

const APPLY_KEY = (): string => formatBinding("Alt-Shift-Enter");
const RENAME_KEY = (): string => formatBinding("Shift-F6");
const isMac = (): boolean => document.documentElement.classList.contains("mac");
const clickLabel = (): string => (isMac() ? "⌘-click" : "Ctrl-click");

/** Column comments of a table (table_extras on the explorer's session of that database), cached. */
function columnComments(src: InsightSource, schema: string, table: string): Promise<Record<string, string>> {
  const key = [src.connId, src.database ?? "", schema, table].join("\u0000");
  let p = commentCache.get(key);
  if (!p) {
    const e = store.conns.get(src.connId);
    const sess = !e ? null : src.database === null || src.database === e.defaultDb ? e.session : (e.dbs.get(src.database)?.session ?? null);
    p = sess ? api.tableExtras(sess.sessionId, schema, table).then((x) => x.comments ?? {}, () => ({})) : Promise.resolve({});
    commentCache.set(key, p);
  }
  return p;
}

// ------------------------------------------------------------------ problems state

interface LintFix {
  label: string;
  refresh: boolean;
  edits: core.Edit[];
}

interface LintProblem {
  id: InspectionId;
  sev: Severity;
  from: number;
  to: number;
  message: string;
  more: string;
  fixes: LintFix[];
}

const setProblems = StateEffect.define<LintProblem[]>();

function mapProblem(p: LintProblem, ch: ChangeDesc): LintProblem {
  return {
    ...p,
    from: ch.mapPos(p.from, 1),
    to: Math.max(ch.mapPos(p.from, 1), ch.mapPos(p.to, -1)),
    fixes: p.fixes.map((f) => ({ ...f, edits: f.edits.map((e) => ({ from: ch.mapPos(e.from, -1), to: Math.max(ch.mapPos(e.from, -1), ch.mapPos(e.to, 1)), insert: e.insert })) })),
  };
}

const MARKS = {
  error: Decoration.mark({ class: "cm-ins-error" }),
  warn: Decoration.mark({ class: "cm-ins-warn" }),
  weak: Decoration.mark({ class: "cm-ins-hint" }),
  faded: Decoration.mark({ class: "cm-ins-faded" }),
};

function buildDeco(list: LintProblem[], len: number): DecorationSet {
  const out = [];
  for (const p of list) {
    const from = Math.min(p.from, len);
    const to = Math.min(p.to, len);
    if (to <= from) continue;
    out.push((p.sev === "weak" && p.id === "unused" ? MARKS.faded : MARKS[p.sev]).range(from, to));
  }
  return Decoration.set(out, true);
}

const problemField = StateField.define<{ list: LintProblem[]; deco: DecorationSet }>({
  create: () => ({ list: [], deco: Decoration.none }),
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setProblems)) return { list: e.value, deco: buildDeco(e.value, tr.state.doc.length) };
    if (!tr.docChanged) return v;
    return { list: v.list.map((p) => mapProblem(p, tr.changes)), deco: v.deco.map(tr.changes) };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
});

const problemsAt = (state: EditorState, pos: number): LintProblem[] => state.field(problemField).list.filter((p) => p.from <= pos && pos <= p.to);

// ---- problem card (a tooltip)

interface CardState {
  p: LintProblem;
  tip: Tooltip;
}
const setCard = StateEffect.define<CardState | null>();
const cardField = StateField.define<CardState | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setCard)) return e.value;
    if (v && tr.docChanged) return null;
    if (v && tr.selection) {
      const head = tr.state.selection.main.head;
      if (head < v.p.from || head > v.p.to) return null;
    }
    return v;
  },
  provide: (f) => showTooltip.from(f, (v) => (v ? v.tip : null)),
});

// ---- go-to link under the pointer (⌘ / Ctrl held)
const setLink = StateEffect.define<{ from: number; to: number } | null>();
const LINK = Decoration.mark({ class: "cm-ins-link" });
const linkField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setLink)) return e.value ? Decoration.set([LINK.range(e.value.from, e.value.to)]) : Decoration.none;
    return tr.docChanged ? Decoration.none : v;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// ------------------------------------------------------------------ controller

const SEV_NAME: Record<Severity, string> = { error: "Error", warn: "Warning", weak: "Hint" };
const SEV_ICON: Record<Severity, string> = { error: "✕", warn: "!", weak: "i" };

interface SymHit {
  sym: core.Sym;
  start: number;
  parsed: Parsed;
}

interface InsCompletion extends Completion {
  ins: core.CompItem;
}

/** ⇥ on a JOIN suggestion: insert, then select the ON condition. */
let tabAccept = false;

class Insight implements InsightHandle {
  view: EditorView | null = null;
  private cat: core.Catalog | null = null;
  private catKey: unknown[] = [];
  private catVersion = 0;
  private lintSig = "";
  private lintCache = new Map<string, core.Problem[]>();
  private parseCache = new Map<string, Parsed>();
  private timer = 0;
  private offSettings: () => void;
  private listOpen = false;
  private pill: HTMLElement | null = null;
  private listEl: HTMLElement | null = null;
  private ticksEl: HTMLElement | null = null;
  readonly extension: Extension;

  constructor(readonly ctx: InsightContext) {
    this.offSettings = onSettingsChange(() => this.relintSoon(0));
    this.extension = this.buildExtension();
  }

  // ---------------------------------------------------------------- data

  source(): InsightSource | null {
    const b = this.ctx.binding();
    const e = store.conns.get(b.connId);
    if (!e || !SQL_DRIVERS.has(e.config.driver)) return null;
    return {
      connId: b.connId,
      database: b.database,
      dbName: b.database ?? e.defaultDb,
      driver: e.config.driver,
      schemas: store.schemasFor(b.connId, b.database),
      defaultSchema: b.schema ?? store.defaultSchemaFor(b.connId, b.database),
    };
  }

  catalog(): core.Catalog | null {
    const src = this.source();
    if (!src) return null;
    const stats = peekTableStats(src.connId, src.database) ?? null;
    if (!stats) this.askStats(src);
    const key = [src.schemas, src.defaultSchema, stats, src.driver];
    if (!this.cat || key.some((k, i) => k !== this.catKey[i])) {
      this.cat = core.buildCatalog(src.driver, src.schemas, src.defaultSchema, stats);
      this.catKey = key;
      this.catVersion++;
      if (src.schemas.length && !loadedAt.has(src.connId)) loadedAt.set(src.connId, Date.now());
    }
    return this.cat;
  }

  /** Row estimates: asked once per data source / database (the cache in tableStats.ts keeps them 10 min). */
  private askStats(src: InsightSource): void {
    const key = src.connId + "\u0000" + (src.database ?? "");
    const e = store.conns.get(src.connId);
    if (e?.status !== "connected" || Date.now() - (statsAsked.get(key) ?? 0) < 60_000) return;
    statsAsked.set(key, Date.now());
    getTableStats(src.connId, src.database).then(
      () => this.relintSoon(0),
      () => undefined,
    );
  }

  private parse(text: string, driver: Driver): Parsed {
    const k = driver + "\u0000" + text;
    let p = this.parseCache.get(k);
    if (!p) {
      p = parseStatement(text, driver);
      if (this.parseCache.size > 40) this.parseCache.clear();
      this.parseCache.set(k, p);
    }
    return p;
  }

  private schemaAge(src: InsightSource): string {
    const t = loadedAt.get(src.connId);
    return t ? core.ago(new Date(t).toISOString(), Date.now()) : "";
  }

  private dbLabel(src: InsightSource): string {
    return src.dbName ?? store.conns.get(src.connId)?.config.name ?? "the data source";
  }

  // ---------------------------------------------------------------- lint

  refresh(): void {
    this.relintSoon(30);
  }

  relintSoon(ms: number = LINT_DELAY_MS): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.lint(), ms);
  }

  lint(): void {
    const view = this.view;
    if (!view) return;
    const src = this.source();
    const s = readInsight(getSettings().insight);
    const cat = this.catalog();
    if (!src || view.state.doc.length > MAX_LINT_CHARS) {
      view.dispatch({ effects: setProblems.of([]) });
      return;
    }
    const enabled = {} as Record<InspectionId, boolean>;
    for (const id of INSPECTIONS) enabled[id] = s.inspections[id].on;
    const o: core.InspectOpts = { enabled, starRows: starThreshold(s, isProduction(store.conns.get(src.connId)?.config)), dbLabel: this.dbLabel(src), schemaAge: this.schemaAge(src), now: Date.now() };
    const sig = JSON.stringify([this.catVersion, enabled, o.starRows, o.dbLabel, src.driver]);
    if (sig !== this.lintSig) {
      this.lintSig = sig;
      this.lintCache.clear();
    }
    const out: LintProblem[] = [];
    const next = new Map<string, core.Problem[]>();
    for (const st of this.ctx.editor.sqlStatements.slice(0, MAX_LINT_STMTS)) {
      const ps = this.lintCache.get(st.text) ?? core.inspect(cat, parseStatement(st.text, src.driver), o);
      next.set(st.text, ps);
      for (const p of ps) {
        out.push({ id: p.id, sev: s.inspections[p.id].severity, from: p.from + st.start, to: p.to + st.start, message: p.message, more: p.more, fixes: p.fixes.map((f) => ({ label: f.label, refresh: f.refresh, edits: f.edits.map((e) => ({ from: e.from + st.start, to: e.to + st.start, insert: e.insert })) })) });
      }
    }
    this.lintCache = next;
    view.dispatch({ effects: setProblems.of(out) });
  }

  // ---------------------------------------------------------------- quick fixes

  openCard(view: EditorView, p: LintProblem, focus: boolean): void {
    const tip: Tooltip = { pos: p.from, above: false, create: (v) => ({ dom: this.renderCard(v, p, focus) }) };
    view.dispatch({ effects: setCard.of({ p, tip }) });
  }

  private renderCard(view: EditorView, p: LintProblem, focus: boolean): HTMLElement {
    const name = core.INSPECTION_NAMES[p.id];
    const close = (): void => {
      view.dispatch({ effects: setCard.of(null) });
      view.focus();
    };
    const fixBtns = p.fixes.map((f, i) =>
      h(
        "button",
        { class: "ins-fix" + (i === 0 ? " first" : ""), type: "button", role: "menuitem", onclick: () => void this.applyFix(view, p, f) },
        h("span", { class: "ins-fix-ic" }, f.refresh ? "⟳" : "✎"),
        h("span", { class: "ins-fix-label" }, f.label),
        h("span", { class: "ins-key" }, i === 0 ? APPLY_KEY() : ""),
      ),
    );
    const off = h(
      "button",
      {
        class: "ins-fix off",
        type: "button",
        role: "menuitem",
        onclick: () => {
          updateInsight((x) => (x.inspections[p.id].on = false));
          toast(`“${name}” turned off · Settings › Code insight`, "info");
          close();
        },
      },
      h("span", { class: "ins-fix-ic" }, "⊘"),
      h("span", { class: "ins-fix-label" }, `Turn off “${name}”`),
    );
    const menu = h(
      "div",
      { class: "ins-fixes", role: "menu", "aria-label": "Quick fixes" },
      h("div", { class: "ins-fixhead" }, h("span", null, "Quick fixes"), h("span", { class: "ins-key" }, shortcutLabel("quickFix"))),
      fixBtns.length ? fixBtns : h("div", { class: "ins-nofix" }, "No automatic fix — edit the statement, or"),
      h("div", { class: "ins-sep" }),
      off,
    );
    const dom = h(
      "div",
      { class: "ins-card", role: "dialog", "aria-label": "Problem" },
      h(
        "div",
        { class: "ins-card-head" },
        h("span", { class: "ins-sev " + p.sev }, SEV_ICON[p.sev]),
        h("div", { class: "ins-card-text" }, h("div", { class: "ins-msg" }, p.message), p.more ? h("div", { class: "ins-more" }, p.more) : null, h("div", { class: "ins-insp" }, `${SEV_NAME[p.sev]} · ${name}`)),
      ),
      menu,
    );
    const btns = [...fixBtns, off];
    dom.addEventListener("keydown", (e: KeyboardEvent) => {
      const i = btns.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        btns[(i + (e.key === "ArrowDown" ? 1 : btns.length - 1)) % btns.length].focus();
      }
    });
    if (focus) requestAnimationFrame(() => btns[0].focus());
    return dom;
  }

  async applyFix(view: EditorView, p: LintProblem, f: LintFix): Promise<void> {
    view.dispatch({ effects: setCard.of(null) });
    if (f.refresh) {
      await this.refreshSchema(p);
      return;
    }
    const changes = [...f.edits].sort((a, b) => a.from - b.from).map((e) => ({ from: e.from, to: e.to, insert: e.insert }));
    view.dispatch({ changes, userEvent: "input.quickfix", scrollIntoView: true });
    view.focus();
    toast(`Applied: ${f.label}`, "info");
    this.relintSoon(0);
  }

  /** "Refresh schema of …": re-introspects the console's database, inspects again, says whether the problem stays. */
  private async refreshSchema(p: LintProblem): Promise<void> {
    const src = this.source();
    if (!src) return;
    const label = this.dbLabel(src);
    try {
      if (src.dbName) await store.refreshDb(src.connId, src.dbName);
      else await store.refresh(src.connId);
    } catch (e) {
      toast(`Couldn't refresh the schema of ${label}: ${e instanceof Error ? e.message : String(e)}`, "error");
      return;
    }
    this.lint();
    const stays = this.view?.state.field(problemField).list.some((x) => x.message === p.message);
    toast(stays ? `Schema of ${label} refreshed — still no match, so the problem stays.` : `Schema of ${label} refreshed — the problem is gone.`, "info");
  }

  // ---------------------------------------------------------------- symbols

  symbolAt(state: EditorState, pos: number): SymHit | null {
    const src = this.source();
    const cat = this.catalog();
    if (!src || !cat) return null;
    const st = this.ctx.editor.statementRangeAt(pos);
    if (!st || pos < st.from || pos > st.to) return null;
    const text = state.sliceDoc(st.from, st.to);
    const parsed = this.parse(text, src.driver);
    const sym = core.symbolAt(cat, parsed, pos - st.from);
    return sym ? { sym, start: st.from, parsed } : null;
  }

  private target(t: core.CatTable, column?: string): TableTarget | null {
    const src = this.source();
    return src ? { connId: src.connId, database: src.dbName, schema: t.schema, table: t.name, kind: t.kind, column } : null;
  }

  private ddl(t: core.CatTable): void {
    const x = this.target(t);
    if (x) showDdl({ connId: x.connId, database: x.database, schema: x.schema, name: x.table, kind: x.kind });
  }

  goTo(view: EditorView, hit: SymHit, column?: { table: core.CatTable; name: string }): void {
    const s = hit.sym;
    if (s.kind === "cte") {
      view.dispatch({ selection: { anchor: hit.start + s.cte.name.from }, scrollIntoView: true });
      view.focus();
      return;
    }
    const table = column ? column.table : s.kind === "alias" ? s.table : s.table;
    if (!table) {
      toast("Its table isn't in the loaded schema", "info");
      return;
    }
    const colName = column ? column.name : s.kind === "column" ? s.column.name : undefined;
    if (readInsight(getSettings().insight).goTo === "ddl") {
      this.ddl(table);
      return;
    }
    const t = this.target(table, colName) as TableTarget;
    const key = `t:${t.connId}:${t.database}:${t.schema}:${t.table}`;
    const folder = t.kind === "view" ? "views" : t.kind === "materialized" ? "mviews" : "tables";
    const keys = ["c:" + t.connId, `d:${t.connId}:${t.database}`, `s:${t.connId}:${t.database}:${t.schema}`, `f:${t.connId}:${t.database}:${t.schema}:${folder}`, ...(t.column ? [key, key + ":cols"] : [])];
    const ok = this.ctx.host.revealInExplorer?.(keys, t.column ? `${key}:col:${t.column}` : key) ?? false;
    if (!ok) {
      toast(`${table.name} isn't shown in the explorer (filtered or hidden) — opening its DDL`, "info");
      this.ddl(table);
      return;
    }
    const src = this.source() as InsightSource;
    const where = [store.conns.get(src.connId)?.config.name, src.dbName, table.schema].filter(Boolean).join(" › ");
    const ddlKey = shortcutLabel("showDdl");
    toast(`Revealed ${colName ? table.name + "." + colName : table.name} in the explorer — ${where}.${ddlKey ? ` Show DDL with ${ddlKey}.` : ""}`, "info");
  }

  async renameAlias(view: EditorView, hit: SymHit): Promise<void> {
    const s = hit.sym;
    if (s.kind !== "alias") return;
    const old = view.state.sliceDoc(hit.start, hit.start + hit.parsed.text.length);
    const name = await promptDialog("Rename alias", "New alias", (s.ref.alias as { value: string }).value, "Rename");
    if (name === null) return;
    if (view.state.sliceDoc(hit.start, hit.start + hit.parsed.text.length) !== old) {
      toast("The statement changed — try again", "info");
      return;
    }
    const edits = core.renameAlias(hit.parsed, s.scope, s.ref, name.trim());
    if (!edits) {
      toast(`“${name.trim()}” can't be used: not a plain name, a reserved word, or already an alias in this statement`, "error");
      return;
    }
    view.dispatch({ changes: edits.map((e) => ({ from: e.from + hit.start, to: e.to + hit.start, insert: e.insert })), userEvent: "input.rename" });
    view.focus();
  }

  // ---------------------------------------------------------------- hover cards

  private renderHover(view: EditorView, hit: SymHit | null, probs: LintProblem[]): HTMLElement {
    const dom = h("div", { class: "ins-hover" });
    for (const p of probs) {
      dom.appendChild(
        h(
          "button",
          { class: "ins-hover-prob", type: "button", onclick: () => this.openCard(view, p, true) },
          h("span", { class: "ins-sev " + p.sev }, SEV_ICON[p.sev]),
          h("span", { class: "ins-hover-msg" }, p.message),
          h("span", { class: "ins-key" }, shortcutLabel("quickFix") || "fixes"),
        ),
      );
    }
    if (!hit) return dom;
    const cat = this.catalog() as core.Catalog;
    const src = this.source() as InsightSource;
    const s = hit.sym;
    let card: core.Card;
    const actions: [string, string, () => void][] = [];
    const go = (): void => this.goTo(view, hit);
    let commentSlot: HTMLElement | null = null;
    if (s.kind === "table") {
      const where = [store.conns.get(src.connId)?.config.name, src.dbName].filter(Boolean).join(" › ");
      card = core.tableCard(cat, s.table, where, Date.now());
      actions.push(["Go to declaration", clickLabel(), go], ["Show DDL", shortcutLabel("showDdl"), () => this.ddl(s.table)]);
      if (this.ctx.host.openConsole) actions.push(["Open data", "", () => this.ctx.host.openConsole?.(src.connId, { sql: openTableSql(src.driver, s.table.schema, s.table.name), run: true, title: s.table.name, table: s.table.name, database: src.database, schema: s.table.schema })]);
    } else if (s.kind === "column") {
      card = core.columnCard(s.table, s.column, s.via);
      const fk = s.column.fk;
      if (fk) {
        const ref = fk.refCols[fk.cols.indexOf(s.column.name)];
        actions.push([`Go to ${fk.to.name}.${ref}`, "", () => this.goTo(view, hit, { table: fk.to, name: ref })]);
      }
      actions.push(["Go to column", clickLabel(), go]);
      commentSlot = h("div", { class: "ins-hc-comment", hidden: true });
      const slot = commentSlot;
      void columnComments(src, s.table.schema, s.table.name).then((c) => {
        const text = c[s.column.name];
        if (text) {
          slot.textContent = text;
          slot.hidden = false;
        }
      });
    } else if (s.kind === "alias") {
      card = core.aliasCard(cat, s, view.state.doc.lineAt(hit.start + s.defAt).number);
      if (s.table) actions.push([`Go to ${s.table.name}`, clickLabel(), go]);
      actions.push(["Rename alias", RENAME_KEY(), () => void this.renameAlias(view, hit)]);
    } else {
      card = { icon: "W", tone: "alias", title: s.cte.name.value, kind: `common table expression · line ${view.state.doc.lineAt(hit.start + s.cte.from).number}`, comment: "", rows: s.cte.cols.length ? [{ k: "Columns", v: s.cte.cols.join(", "), tone: "plain" }] : [] };
      actions.push(["Go to definition", clickLabel(), go]);
    }
    dom.appendChild(
      h(
        "div",
        { class: "ins-hc" },
        h("div", { class: "ins-hc-head" }, h("span", { class: "ins-hc-ic " + card.tone }, card.icon), h("span", { class: "ins-hc-title" }, card.title), h("span", { class: "ins-hc-kind" }, card.kind)),
        commentSlot ?? (card.comment ? h("div", { class: "ins-hc-comment" }, card.comment) : null),
        card.rows.length ? h("div", { class: "ins-hc-rows" }, card.rows.map((r) => h("div", { class: "ins-hc-row" }, h("span", { class: "ins-hc-k" }, r.k), h("span", { class: "ins-hc-v " + r.tone }, r.v)))) : null,
        h(
          "div",
          { class: "ins-hc-actions" },
          actions.map(([label, key, fn]) => h("button", { class: "ins-pill", type: "button", onclick: fn }, label, key ? h("span", { class: "ins-key" }, key) : null)),
        ),
      ),
    );
    return dom;
  }

  // ---------------------------------------------------------------- completion

  private complete(ctx: CompletionContext): CompletionResult | null {
    const src = this.source();
    const cat = this.catalog();
    if (!src) return null;
    // schema not loaded into the catalog yet: the editor's plain column names (from the console's completion schema)
    if (!cat || !cat.tables.length) return this.ctx.editor.plainColumnCompletion(ctx);
    const st = this.ctx.editor.statementRangeAt(ctx.pos);
    if (!st) return this.ctx.editor.plainColumnCompletion(ctx);
    const text = ctx.state.sliceDoc(st.from, Math.max(st.to, ctx.pos));
    const s = readInsight(getSettings().insight);
    const parsed = this.parse(text, src.driver);
    const res = core.completeAt(cat, parsed, ctx.pos - st.from, { fkJoins: s.fkJoins, details: s.details, qualify: s.qualify, alias: s.alias });
    // a column position whose tables the catalog can't resolve (created since the schema loaded, another database…)
    if (!res) return cursorContext(parsed, ctx.pos - st.from).kind === "column" ? this.ctx.editor.plainColumnCompletion(ctx) : null;
    const from = res.from + st.from;
    // typed without asking: only after JOIN / FROM / "." when nothing is typed yet, else once a word starts
    if (!ctx.explicit && from === ctx.pos) {
      const before = ctx.state.sliceDoc(Math.max(0, ctx.pos - 1), ctx.pos);
      if (res.items[0].type === "property" && before !== ".") return null;
    }
    const sections = new Map<string, CompletionSection>();
    const sectionOf = (it: core.CompItem): CompletionSection => {
      let sec = sections.get(it.section);
      if (!sec) {
        const note = it.note;
        sec = { name: it.section, rank: it.rank, header: (x) => h("div", { class: "ins-sechead" }, h("span", null, x.name), note ? h("span", { class: "ins-secnote" }, note) : null) };
        sections.set(it.section, sec);
      }
      return sec;
    };
    const options: InsCompletion[] = res.items.map((it) => ({
      label: it.label,
      detail: it.detail || undefined,
      type: it.type,
      boost: it.boost,
      section: sectionOf(it),
      ins: it,
      info: it.info ? () => this.renderInfo(it.info as core.InfoModel) : undefined,
      apply: (view: EditorView, c: Completion, f: number, t: number) => {
        const sel = tabAccept && it.onAt >= 0 ? { anchor: f + it.onAt, head: f + it.apply.length } : { anchor: f + it.apply.length };
        view.dispatch({ changes: { from: f, to: t, insert: it.apply }, selection: sel, userEvent: "input.complete", annotations: pickedCompletion.of(c), scrollIntoView: true });
        if (it.reopen) window.setTimeout(() => startCompletion(view), 0);
      },
    }));
    return { from, options, validFor: /^[\w$]*$/ };
  }

  private renderInfo(m: core.InfoModel): HTMLElement {
    const comment = h("div", { class: "ins-info-comment", hidden: !m.comment }, m.comment);
    const dom = h(
      "div",
      { class: "ins-info" },
      h("div", { class: "ins-info-title" }, m.title),
      m.rows.map((r) => h("div", { class: "ins-info-row" }, h("span", { class: "ins-info-k" }, r.k), h("span", { class: "ins-hc-v " + r.tone }, r.v))),
      comment,
    );
    const src = this.source();
    const c = m.commentOf;
    if (c && src) {
      void columnComments(src, c.schema, c.table).then((x) => {
        if (x[c.column]) {
          comment.textContent = x[c.column];
          comment.hidden = false;
        }
      });
    }
    return dom;
  }

  // ---------------------------------------------------------------- commands

  command(id: string): void {
    this.run(this.ctx.editor.cmView, id as InsightCommand);
  }

  /** Runs a keyboard / palette command at the caret; false = nothing to do there. */
  private run(view: EditorView, id: InsightCommand | "showDdl"): boolean {
    const pos = view.state.selection.main.head;
    if (id === "showProblems") {
      this.toggleList(view);
      return true;
    }
    if (id === "quickFix" || id === "applyQuickFix") {
      const p = problemsAt(view.state, pos)[0];
      if (!p) {
        if (id === "quickFix") toast("No problem at the caret", "info");
        return id === "quickFix";
      }
      if (id === "quickFix" || !p.fixes.length) this.openCard(view, p, true);
      else void this.applyFix(view, p, p.fixes[0]);
      return true;
    }
    const hit = this.symbolAt(view.state, pos) ?? (pos > 0 ? this.symbolAt(view.state, pos - 1) : null);
    if (id === "showDdl") {
      const t = hit && (hit.sym.kind === "table" || hit.sym.kind === "column" ? hit.sym.table : hit.sym.kind === "alias" ? hit.sym.table : null);
      if (!t) return false;
      this.ddl(t);
      return true;
    }
    if (!hit) {
      toast(id === "renameAlias" ? "Put the caret on a table alias to rename it" : "Nothing to go to at the caret", "info");
      return true;
    }
    if (id === "renameAlias") {
      if (hit.sym.kind === "alias") void this.renameAlias(view, hit);
      else toast("Put the caret on a table alias to rename it", "info");
    } else this.goTo(view, hit);
    return true;
  }

  // ---------------------------------------------------------------- overlays: ticks, problem chips, problems list

  private drawOverlays(view: EditorView): void {
    const list = view.state.field(problemField).list;
    const pill = this.pill;
    if (!pill) return;
    const n = { error: 0, warn: 0, weak: 0 };
    for (const p of list) n[p.sev]++;
    clear(pill);
    const open = (): void => this.toggleList(view);
    const chip = (cls: string, text: string): HTMLElement => h("button", { class: "ins-chip " + cls, type: "button", title: "Problems", onclick: open }, text);
    if (n.error) pill.appendChild(chip("error", `✕ ${n.error}`));
    if (n.warn) pill.appendChild(chip("warn", `! ${n.warn}`));
    if (n.weak) pill.appendChild(chip("weak", `i ${n.weak}`));
    if (!list.length) pill.appendChild(chip("ok", "✓ No problems"));
    pill.hidden = !this.source() || INSPECTIONS.every((id) => !readInsight(getSettings().insight).inspections[id].on);
    if (this.listOpen) this.renderList(view);
    view.requestMeasure({
      read: (v) => {
        const h0 = v.scrollDOM.clientHeight;
        const total = Math.max(v.contentHeight, 1);
        return list.map((p) => ({ top: Math.min(h0 - 4, Math.round((v.lineBlockAt(Math.min(p.from, v.state.doc.length)).top / total) * h0)), sev: p.sev, p }));
      },
      write: (ticks) => {
        const el = this.ticksEl;
        if (!el) return;
        clear(el);
        for (const t of ticks) el.appendChild(h("span", { class: "ins-tick " + t.sev, style: `top:${t.top}px`, title: t.p.message, onclick: () => this.goToProblem(view, t.p) }));
      },
    });
  }

  private goToProblem(view: EditorView, p: LintProblem): void {
    this.listOpen = false;
    this.listEl?.remove();
    this.listEl = null;
    view.dispatch({ selection: { anchor: p.from }, scrollIntoView: true });
    view.focus();
    const cur = view.state.field(problemField).list.find((x) => x.from === p.from && x.message === p.message);
    if (cur) this.openCard(view, cur, false);
  }

  private toggleList(view: EditorView): void {
    this.listOpen = !this.listOpen;
    if (this.listOpen) this.renderList(view);
    else {
      this.listEl?.remove();
      this.listEl = null;
    }
  }

  private renderList(view: EditorView): void {
    const src = this.source();
    const list = [...view.state.field(problemField).list].sort((a, b) => a.from - b.from);
    const age = src ? this.schemaAge(src) : "";
    const sub = `${list.length} in this console` + (src ? ` · schema of ${this.dbLabel(src)}${age ? " loaded " + age : " not loaded yet"}` : "");
    const close = (): void => this.toggleList(view);
    const el = h(
      "div",
      { class: "ins-list", role: "dialog", "aria-label": "Problems" },
      h(
        "div",
        { class: "ins-list-head" },
        h("b", null, "Problems"),
        h("span", { class: "ins-list-sub" }, sub),
        h("span", { class: "spacer" }),
        h("button", { class: "ins-pill", type: "button", onclick: () => openSettings("insight") }, "Configure…"),
        h("button", { class: "ins-x", type: "button", "aria-label": "Close", onclick: close }, "✕"),
      ),
      h(
        "div",
        { class: "ins-list-rows" },
        list.length
          ? list.map((p) =>
              h(
                "button",
                { class: "ins-list-row", type: "button", onclick: () => this.goToProblem(view, p) },
                h("span", { class: "ins-sev " + p.sev }, SEV_ICON[p.sev]),
                h("span", { class: "ins-list-msg" }, p.message),
                h("span", { class: "ins-list-where" }, "line " + view.state.doc.lineAt(Math.min(p.from, view.state.doc.length)).number),
              ),
            )
          : h("div", { class: "ins-list-empty" }, "No problems — every inspection passes."),
      ),
    );
    el.addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        view.focus();
      }
    });
    if (this.listEl) this.listEl.replaceWith(el);
    else view.dom.appendChild(el);
    this.listEl = el;
  }

  // ---------------------------------------------------------------- the extension

  private buildExtension(): Extension {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const ctl = this;
    const insightData = [{ autocomplete: (cx: CompletionContext) => ctl.complete(cx) }];
    const plugin = ViewPlugin.fromClass(
      class {
        constructor(readonly view: EditorView) {
          ctl.view = view;
          ctl.pill = h("div", { class: "ins-pillbox", role: "status", "aria-label": "Problems" });
          ctl.ticksEl = h("div", { class: "ins-ticks", "aria-hidden": "true" });
          view.dom.append(ctl.ticksEl, ctl.pill);
          ctl.relintSoon(60);
        }
        update(u: ViewUpdate): void {
          if (u.docChanged) ctl.relintSoon();
          const changed = u.transactions.some((tr) => tr.effects.some((e) => e.is(setProblems)));
          if (changed || u.geometryChanged) ctl.drawOverlays(u.view);
          if (completionStatus(u.state) === "active") footer(u.view);
        }
        destroy(): void {
          if (ctl.view === this.view) ctl.view = null;
          ctl.pill?.remove();
          ctl.ticksEl?.remove();
          ctl.listEl?.remove();
          ctl.pill = ctl.ticksEl = ctl.listEl = null;
          ctl.listOpen = false;
          window.clearTimeout(ctl.timer);
        }
      },
    );
    const hover = hoverTooltip(
      (view, pos) => {
        const hit = ctl.symbolAt(view.state, pos);
        const probs = problemsAt(view.state, pos);
        if (!hit && !probs.length) return null;
        const from = hit ? hit.start + hit.sym.from : probs[0].from;
        const to = hit ? hit.start + hit.sym.to : probs[0].to;
        return { pos: from, end: to, above: true, create: (v) => ({ dom: ctl.renderHover(v, hit, probs) }) };
      },
      { hoverTime: 350 },
    );
    const modKey = (e: MouseEvent | KeyboardEvent): boolean => (isMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && !e.shiftKey;
    const events = EditorView.domEventHandlers({
      mousedown(e, view) {
        if (e.button !== 0 || !modKey(e)) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        const hit = pos === null ? null : ctl.symbolAt(view.state, pos);
        if (!hit) return false;
        e.preventDefault();
        ctl.goTo(view, hit);
        return true;
      },
      mousemove(e, view) {
        if (!modKey(e)) {
          if (view.state.field(linkField).size) view.dispatch({ effects: setLink.of(null) });
          return false;
        }
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        const hit = pos === null ? null : ctl.symbolAt(view.state, pos);
        const want = hit ? { from: hit.start + hit.sym.from, to: hit.start + hit.sym.to } : null;
        const cur = view.state.field(linkField);
        let same = false;
        cur.between(0, view.state.doc.length, (f, t) => {
          same = !!want && f === want.from && t === want.to;
        });
        if (!same && (want || cur.size)) view.dispatch({ effects: setLink.of(want) });
        return false;
      },
      mouseleave(_e, view) {
        if (view.state.field(linkField).size) view.dispatch({ effects: setLink.of(null) });
        return false;
      },
      keyup(_e, view) {
        if (view.state.field(linkField).size) view.dispatch({ effects: setLink.of(null) });
        return false;
      },
      click(e, view) {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !view.state.selection.main.empty) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        const p = pos === null ? undefined : problemsAt(view.state, pos)[0];
        if (p) ctl.openCard(view, p, false);
        return false;
      },
      keydown(e, view) {
        // ⌥⇧↵ (apply the first fix) and ⇧F6 (rename alias) are fixed editor keys; the others follow the keymap
        const fixed = !e.metaKey && !e.ctrlKey && e.shiftKey ? (e.altKey && e.key === "Enter" ? "applyQuickFix" : !e.altKey && e.key === "F6" ? "renameAlias" : null) : null;
        const a = fixed ?? matchAction(e);
        if (a === "goToDeclaration" || a === "quickFix" || a === "applyQuickFix" || a === "renameAlias" || a === "showDdl") {
          if (!ctl.run(view, a)) return false;
          e.preventDefault();
          return true;
        }
        return false;
      },
    });
    const tab = Prec.highest(
      keymap.of([
        {
          key: "Tab",
          run: (view) => {
            if (completionStatus(view.state) !== "active") return false;
            const c = selectedCompletion(view.state) as InsCompletion | null;
            if (!c?.ins || c.ins.onAt < 0) return false;
            tabAccept = true;
            try {
              return acceptCompletion(view);
            } finally {
              tabAccept = false;
            }
          },
        },
      ]),
    );
    return [
      problemField,
      cardField,
      linkField,
      plugin,
      hover,
      Prec.high(events),
      tab,
      // One source function and one data object for the editor's whole life: CodeMirror matches a finished query to
      // its source by identity, so a new function per call dropped every result and re-queried forever (only the
      // language's keywords were ever listed).
      EditorState.languageData.of(() => insightData),
      autocompletion({
        addToOptions: [
          { render: (c) => badge((c as InsCompletion).ins), position: 20 },
          { render: (c) => extra((c as InsCompletion).ins), position: 60 },
        ],
      }),
      THEME,
    ];
  }

  destroy(): void {
    window.clearTimeout(this.timer);
    this.offSettings();
    this.ctx.editor.setInsight(null);
  }
}

function badge(it: core.CompItem | undefined): Node | null {
  return it?.badge ? h("span", { class: "ins-badge " + it.badge.toLowerCase() }, it.badge) : null;
}

function extra(it: core.CompItem | undefined): Node | null {
  return it?.extra ? h("span", { class: "ins-extra" }, it.extra) : null;
}

/** The hint line under the completion list (JOIN suggestions: ⇥ selects the ON condition). */
function footer(view: EditorView): void {
  view.requestMeasure({
    read: () => {
      const c = selectedCompletion(view.state) as InsCompletion | null;
      return c?.ins ? (c.ins.onAt >= 0 || c.ins.section === "Other tables" ? "join" : "list") : null;
    },
    write: (kind) => {
      const box = view.dom.querySelector(".cm-tooltip-autocomplete");
      if (!box) return;
      let foot = box.querySelector<HTMLElement>(":scope > .ins-foot");
      if (!kind) {
        foot?.remove();
        return;
      }
      if (!foot) {
        foot = h("div", { class: "ins-foot" });
        box.appendChild(foot);
      }
      const mac = isMac();
      const enter = mac ? "↵" : "Enter";
      const tab = mac ? "⇥" : "Tab";
      const space = mac ? "⌃Space" : "Ctrl+Space";
      foot.textContent = kind === "join" ? `${enter} insert   ${tab} insert, caret after ON   ${space} all tables` : `${enter} insert   ↑↓ move   ${space} more`;
    },
  });
}

const THEME = EditorView.baseTheme({
  ".cm-ins-error": { textDecoration: "underline wavy var(--danger, #ff453a)", textDecorationSkipInk: "none", textUnderlineOffset: "3px" },
  ".cm-ins-warn": { textDecoration: "underline wavy var(--warn, #ff9f0a)", textDecorationSkipInk: "none", textUnderlineOffset: "3px" },
  ".cm-ins-hint": { textDecoration: "underline dotted var(--text-3)", textUnderlineOffset: "3px" },
  ".cm-ins-faded": { opacity: "0.45" },
  ".cm-ins-link": { color: "var(--accent-text)", textDecoration: "underline solid var(--accent)", cursor: "pointer" },
  ".ins-ticks": { position: "absolute", top: "0", right: "2px", bottom: "0", width: "8px", pointerEvents: "none", zIndex: "3" },
  ".ins-tick": { position: "absolute", right: "0", width: "8px", height: "3px", borderRadius: "2px", pointerEvents: "auto", cursor: "pointer" },
  ".ins-tick.error": { background: "var(--danger, #ff453a)" },
  ".ins-tick.warn": { background: "var(--warn, #ff9f0a)" },
  ".ins-tick.weak": { background: "var(--text-3)" },
  ".ins-pillbox": { position: "absolute", right: "16px", bottom: "8px", zIndex: "4", display: "flex", gap: "4px", padding: "3px", borderRadius: "999px", background: "var(--menu-bg)", backdropFilter: "var(--float-blur)", boxShadow: "var(--float-shadow)" },
  ".ins-chip": { height: "22px", padding: "0 9px", border: "0", borderRadius: "999px", fontSize: "11.5px", fontWeight: "600", fontFamily: "var(--font-ui)", cursor: "pointer" },
  ".ins-chip.error": { background: "rgba(255,69,58,.18)", color: "#ff8f87" },
  ".ins-chip.warn": { background: "rgba(255,159,10,.18)", color: "var(--warn-text, #ffc56b)" },
  ".ins-chip.weak": { background: "rgba(142,142,150,.2)", color: "var(--text-2)" },
  ".ins-chip.ok": { background: "rgba(48,209,88,.14)", color: "var(--ok-text, #6ee08f)", fontWeight: "500" },
  ".ins-list": { position: "absolute", right: "16px", bottom: "40px", zIndex: "6", width: "min(560px, calc(100% - 32px))", borderRadius: "14px", background: "var(--solid-pop, #2c2b32)", boxShadow: "var(--float-shadow), 0 18px 50px rgba(0,0,0,.45)", fontFamily: "var(--font-ui)", fontSize: "12.5px", color: "var(--text)", overflow: "hidden" },
  ".ins-list-head": { display: "flex", alignItems: "center", gap: "8px", padding: "10px 12px 8px" },
  ".ins-list-head .spacer": { flex: "1" },
  ".ins-list-sub": { fontSize: "11.5px", color: "var(--text-3)" },
  ".ins-list-rows": { padding: "0 6px 6px", maxHeight: "260px", overflow: "auto" },
  ".ins-list-row": { width: "100%", display: "flex", alignItems: "center", gap: "9px", height: "28px", padding: "0 8px", border: "0", borderRadius: "8px", background: "transparent", color: "var(--text)", textAlign: "left", font: "inherit", cursor: "pointer" },
  ".ins-list-row:hover, .ins-list-row:focus-visible": { background: "var(--hover, rgba(255,255,255,.08))" },
  ".ins-list-msg": { flex: "1", minWidth: "0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  ".ins-list-where": { fontSize: "11px", color: "var(--text-3)" },
  ".ins-list-empty": { padding: "14px 8px", color: "var(--text-3)", textAlign: "center" },
  ".ins-x": { width: "24px", height: "24px", border: "0", borderRadius: "50%", background: "transparent", color: "var(--text-3)", cursor: "pointer" },
  ".ins-sev": { width: "16px", height: "16px", flex: "none", borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: "9px", fontWeight: "700", color: "#fff", background: "#6e6e76" },
  ".ins-sev.error": { background: "var(--danger, #ff453a)" },
  ".ins-sev.warn": { background: "var(--warn, #ff9f0a)", color: "#1a1a1e" },
  ".ins-pill": { height: "24px", padding: "0 10px", border: "0", borderRadius: "999px", background: "var(--fill, rgba(118,118,128,.24))", color: "var(--text)", fontSize: "12px", fontFamily: "var(--font-ui)", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "5px" },
  ".ins-pill:hover": { background: "var(--fill-hover, rgba(118,118,128,.34))" },
  ".ins-key": { fontSize: "11px", color: "var(--text-3)", marginLeft: "auto" },
  ".ins-pill .ins-key": { marginLeft: "3px" },
  ".ins-card": { width: "420px", maxWidth: "calc(100vw - 32px)", fontFamily: "var(--font-ui)", fontSize: "12.5px" },
  ".ins-card-head": { display: "flex", gap: "9px", padding: "11px 12px 8px" },
  ".ins-card-head .ins-sev": { width: "18px", height: "18px", fontSize: "10px" },
  ".ins-card-text": { flex: "1", minWidth: "0" },
  ".ins-msg": { fontWeight: "600", lineHeight: "18px" },
  ".ins-more": { fontSize: "11.5px", color: "var(--text-2)", lineHeight: "17px", marginTop: "2px" },
  ".ins-insp": { fontSize: "10.5px", color: "var(--text-4, var(--text-3))", marginTop: "4px" },
  ".ins-fixes": { padding: "4px 6px 6px", borderTop: "1px solid var(--hair, rgba(255,255,255,.07))" },
  ".ins-fixhead": { height: "22px", display: "flex", alignItems: "center", padding: "0 8px", fontSize: "10.5px", fontWeight: "600", letterSpacing: ".05em", textTransform: "uppercase", color: "var(--text-3)" },
  ".ins-fixhead .ins-key": { textTransform: "none", letterSpacing: "0", fontWeight: "500" },
  ".ins-fix": { width: "100%", display: "flex", alignItems: "center", gap: "8px", height: "28px", padding: "0 8px", border: "0", borderRadius: "8px", background: "transparent", color: "var(--text)", textAlign: "left", font: "inherit", cursor: "pointer" },
  ".ins-fix.first, .ins-fix:hover, .ins-fix:focus-visible": { background: "var(--hover, rgba(255,255,255,.1))", outline: "none" },
  ".ins-fix.off": { color: "var(--text-2)" },
  ".ins-fix-ic": { width: "14px", color: "var(--warn-text, #ffc56b)" },
  ".ins-fix.off .ins-fix-ic": { color: "var(--text-3)" },
  ".ins-nofix": { padding: "4px 8px", fontSize: "11.5px", color: "var(--text-3)" },
  ".ins-sep": { height: "1px", margin: "4px 8px", background: "var(--hair, rgba(255,255,255,.07))" },
  ".ins-hover": { width: "440px", maxWidth: "calc(100vw - 32px)", fontFamily: "var(--font-ui)", fontSize: "12px" },
  ".ins-hover-prob": { width: "100%", display: "flex", alignItems: "center", gap: "8px", padding: "8px 12px", border: "0", borderBottom: "1px solid var(--hair, rgba(255,255,255,.07))", background: "transparent", color: "var(--text)", font: "inherit", textAlign: "left", cursor: "pointer" },
  ".ins-hover-msg": { flex: "1", minWidth: "0" },
  ".ins-hc-head": { display: "flex", alignItems: "center", gap: "9px", padding: "11px 12px 6px" },
  ".ins-hc-ic": { minWidth: "20px", height: "20px", padding: "0 3px", boxSizing: "border-box", borderRadius: "5px", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: "10px", fontWeight: "700", color: "#8fb4ff", background: "rgba(143,180,255,.18)" },
  ".ins-hc-ic.pk": { color: "#ffc56b", background: "rgba(255,197,107,.2)" },
  ".ins-hc-ic.col, .ins-hc-ic.alias": { color: "var(--text)", background: "rgba(255,255,255,.12)" },
  ".ins-hc-title": { fontFamily: "var(--font-mono)", fontWeight: "600", fontSize: "12.5px" },
  ".ins-hc-kind": { fontSize: "11.5px", color: "var(--text-3)", minWidth: "0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  ".ins-hc-comment": { padding: "0 12px 8px 41px", color: "var(--text-2)", lineHeight: "17px" },
  ".ins-hc-rows": { padding: "6px 12px 10px 41px", display: "flex", flexDirection: "column", gap: "3px", borderTop: "1px solid var(--hair, rgba(255,255,255,.06))" },
  ".ins-hc-row": { display: "flex", gap: "10px", lineHeight: "18px" },
  ".ins-hc-k": { width: "96px", flex: "none", color: "var(--text-3)" },
  ".ins-hc-v": { minWidth: "0", overflowWrap: "anywhere" },
  ".ins-hc-v.type": { color: "#8fb4ff" },
  ".ins-hc-v.num": { color: "var(--warn-text, #ffc56b)" },
  ".ins-hc-v.dim": { color: "var(--text-2)" },
  ".ins-hc-actions": { display: "flex", flexWrap: "wrap", gap: "6px", padding: "8px 12px", borderTop: "1px solid var(--hair, rgba(255,255,255,.07))", background: "rgba(255,255,255,.02)" },
  ".ins-sechead": { display: "flex", alignItems: "center", gap: "6px", padding: "4px 10px 2px", fontFamily: "var(--font-ui)", fontSize: "10.5px", fontWeight: "600", letterSpacing: ".05em", textTransform: "uppercase", color: "var(--text-3)" },
  ".ins-secnote": { marginLeft: "auto", textTransform: "none", letterSpacing: "0", fontWeight: "500", color: "var(--text-4, var(--text-3))" },
  ".ins-badge": { height: "15px", padding: "0 4px", marginRight: "6px", borderRadius: "4px", display: "inline-flex", alignItems: "center", fontFamily: "var(--font-ui)", fontSize: "9.5px", fontWeight: "600", verticalAlign: "1px" },
  ".ins-badge.pk": { color: "#ffc56b", background: "rgba(255,197,107,.22)" },
  ".ins-badge.fk": { color: "#8fb4ff", background: "rgba(143,180,255,.2)" },
  ".ins-extra": { color: "var(--text-3)", whiteSpace: "pre" },
  ".ins-foot": { display: "flex", height: "24px", alignItems: "center", padding: "2px 12px 0", borderTop: "1px solid var(--hair, rgba(255,255,255,.07))", fontFamily: "var(--font-ui)", fontSize: "11px", color: "var(--text-3)", whiteSpace: "pre" },
  ".ins-info": { width: "268px", padding: "10px 12px", display: "flex", flexDirection: "column", gap: "5px", fontFamily: "var(--font-ui)", fontSize: "12px", lineHeight: "17px", whiteSpace: "normal" },
  ".ins-info-title": { fontFamily: "var(--font-mono)", fontWeight: "600" },
  ".ins-info-row": { display: "flex", gap: "8px" },
  ".ins-info-k": { width: "62px", flex: "none", color: "var(--text-3)" },
  ".ins-info-comment": { color: "var(--text-2)", paddingTop: "4px", borderTop: "1px solid var(--hair, rgba(255,255,255,.07))" },
});

/** Changes Settings › Code insight (stored merged). */
function updateInsight(mut: (x: InsightSettings) => void): void {
  updateSettings((s) => {
    const x = structuredClone(readInsight(s.insight));
    mut(x);
    s.insight = x;
  });
}

/** Plugs code insight into a console's editor. */
export function attachInsight(editor: SqlEditor, host: InsightContext["host"], binding: () => ConsoleBinding): InsightHandle {
  const ins = new Insight({ editor, host, binding });
  editor.setInsight(ins.extension);
  return ins;
}

// Settings › Code insight lives in this chunk too (the settings dialog loads it on open).
export { buildInsightSettings } from "./insightSettingsUi";
