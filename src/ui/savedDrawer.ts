// Saved queries (v0.25, board AE): the library drawer beside the console (bookmark button, ⇧⌘L), like History:
// search over names, tags, descriptions and SQL; Favourites, Recently run, then the folders. A row shows where the
// query may run, a ★ for favourites and a chart mark when a chart is saved with it. Click for details, double-click
// to run, ⋯ for edit, rename, duplicate, move, export, delete (with Undo). Rows never run anything by themselves.
import { clear, debounce, errMsg, h, icon } from "./dom";
import { showMenu } from "./menu";
import { promptDialog } from "./prompt";
import { highlightSql } from "./sqlHighlight";
import { buildView, duplicateQuery, findByName, folderPath, patchQuery, relativeTime, removeQueries, upsertQuery } from "./savedModel";
import type { Library, SavedQuery, ViewRow } from "./savedModel";
import { runsHere, scopeChip } from "./savedRules";
import type { ConnLite, RunMode } from "./savedRules";
import { lastRunText } from "./savedRun";
import { SAVED_CHANGED, loadLibrary, mutateLibrary, newId, peekLibrary } from "./savedStore";
import { formatBinding, shortcutLabel } from "./keymap";
import { toast } from "./toast";
import { preferences } from "../platform";
import "../styles/saved.css";

export interface DrawerHost {
  conns(): ConnLite[];
  currentConnId(): string | null;
  run(q: SavedQuery, mode: RunMode): void;
  openInConsole(q: SavedQuery): void;
  edit(q: SavedQuery): void;
  exportQueries(queries: SavedQuery[], label: string): void;
  importFiles(): void;
  /** The drawer's own ✕ / Escape. */
  close(): void;
}

const COLLAPSED_KEY = "dt.saved.collapsed";
const CHART_MARK = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 20V11M11 20V5M17 20v-6"/></svg>';

function readCollapsed(): Set<string> {
  try {
    const v = JSON.parse(preferences.getItem(COLLAPSED_KEY) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export class SavedDrawer {
  readonly el: HTMLElement;
  private list = h("div", { class: "sd-list", role: "tree", "aria-label": "Saved queries" });
  private search: HTMLInputElement;
  private scopeBtn: HTMLButtonElement;
  private count = h("span", { class: "sd-count" });
  private toastEl = h("div", { class: "sd-toast", role: "status", hidden: true });
  private visible = false;
  private here = false;
  private selId: string | null = null;
  private collapsed = readCollapsed();
  private lib: Library = peekLibrary() ?? { v: 1, queries: [], folders: [] };
  private seq = 0;
  private undo: SavedQuery[] | null = null;
  private toastTimer = 0;

  constructor(private host: DrawerHost) {
    this.search = h("input", { type: "search", placeholder: "Search name, tag, SQL", "aria-label": "Search saved queries", spellcheck: false, oninput: debounce(() => this.render(), 120) });
    this.scopeBtn = h("button", { class: "scope-chip", type: "button", title: "Which queries to list", onclick: () => {
      this.here = !this.here;
      this.render();
    } });
    this.el = h(
      "aside",
      { class: "saved-drawer", "aria-label": "Saved queries", "aria-hidden": "true", inert: true },
      h(
        "div",
        { class: "sd-head" },
        h("div", { class: "sd-title" }, icon("bookmark", 15), "Saved queries"),
        this.count,
        h("div", { class: "spacer" }),
        h("button", { class: "btn sm", type: "button", onclick: () => this.host.importFiles() }, "Import…"),
        h("button", { class: "btn sm", type: "button", onclick: () => this.host.exportQueries(this.lib.queries, "all") }, "Export…"),
        h("button", { class: "icon-btn", type: "button", title: "Close saved queries", "aria-label": "Close saved queries", onclick: () => this.host.close() }, icon("x", 14)),
      ),
      h("div", { class: "sd-search" }, h("label", { class: "side-search drawer-search" }, icon("search", 13), this.search), this.scopeBtn),
      this.list,
      this.toastEl,
    );
    this.el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        this.host.close();
      }
    });
    window.addEventListener(SAVED_CHANGED, () => {
      if (this.visible) void this.refresh();
    });
  }

  isOpen(): boolean {
    return this.visible;
  }

  toggle(): boolean {
    this.visible = !this.visible;
    this.el.classList.toggle("open", this.visible);
    this.el.setAttribute("aria-hidden", String(!this.visible));
    if (this.visible) {
      this.el.removeAttribute("inert");
      this.render();
      void this.refresh();
      this.search.focus({ preventScroll: true });
    } else this.el.setAttribute("inert", "");
    return this.visible;
  }

  /** Shows the drawer with `id` selected (after a save). */
  reveal(id: string): void {
    this.selId = id;
    this.search.value = "";
    if (!this.visible) this.toggle();
    else void this.refresh();
  }

  async refresh(): Promise<void> {
    const my = ++this.seq;
    try {
      const lib = await loadLibrary();
      if (my !== this.seq) return;
      this.lib = lib;
      this.render();
    } catch (e) {
      clear(this.list);
      this.list.append(h("div", { class: "empty-note err" }, `Couldn't read the saved queries: ${errMsg(e)}`));
    }
  }

  /** The data source the shell shows changed: "Runs here" follows it. */
  connectionChanged(): void {
    if (this.visible) this.render();
  }

  // ---------------------------------------------------------------- rendering

  private render(): void {
    const conns = this.host.conns();
    const cur = this.host.currentConnId();
    const here = (q: SavedQuery): boolean => runsHere(q, cur, conns);
    const term = this.search.value.trim();
    const view = buildView(this.lib, { term, here: this.here ? here : null, collapsed: this.collapsed });
    this.count.textContent = this.lib.queries.length ? String(this.lib.queries.length) : "";
    this.scopeBtn.textContent = (this.here ? "Runs here" : "All sources") + " ▾";
    clear(this.list);
    const frag = document.createDocumentFragment();
    for (const r of view.rows) frag.append(this.row(r, here, cur));
    this.list.append(frag);
    if (view.shown === 0) this.list.append(this.empty(term));
    // a query that went away is no longer selected
    if (this.selId && !this.lib.queries.some((q) => q.id === this.selId)) this.selId = null;
  }

  private empty(term: string): HTMLElement {
    const none = this.lib.queries.length === 0;
    return h(
      "div",
      { class: "sd-empty" },
      h("span", { class: "sd-empty-ico" }, icon("bookmark", 15)),
      h("div", { class: "sd-empty-title" }, none ? "No saved queries yet" : term ? `Nothing matches “${term}”` : "Nothing runs here"),
      h(
        "div",
        { class: "sd-empty-sub" },
        none
          ? `Put the cursor in a statement and press ${shortcutLabel("saveQuery") || "⌥⌘S"}, or import a folder of .sql files.`
          : term
            ? "Search looks at names, tags, descriptions and SQL" + (this.here ? " of queries that run here. Try “All sources”." : ".")
            : "None of the saved queries can run on this data source. Try “All sources”.",
      ),
    );
  }

  private row(r: ViewRow, here: (q: SavedQuery) => boolean, cur: string | null): Node {
    if (r.kind === "head") return h("div", { class: "sd-head-row", role: "presentation" }, r.label, r.meta ? h("span", { class: "meta" }, r.meta) : null);
    if (r.kind === "folder") {
      const el = h(
        "div",
        { class: "sd-item sd-folder", role: "treeitem", "aria-expanded": String(r.open), tabindex: "0", style: `--pad:${4 + r.depth * 16}px`, onclick: () => this.toggleFolder(r.path), onkeydown: (e: KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            this.toggleFolder(r.path);
          }
        } },
        h("span", { class: "sd-chev" }, r.open ? "▾" : "▸"),
        h("span", { class: "sd-ico" }, icon("folder", 13)),
        h("span", { class: "sd-name" }, r.name),
        h("span", { class: "sd-count-n" }, String(r.count)),
      );
      return el;
    }
    const q = r.q;
    const ok = here(q);
    const sel = this.selId === q.id;
    const curName = this.host.conns().find((c) => c.id === cur)?.name ?? "this data source";
    const pad = 4 + r.depth * 16 + (r.section === "folder" ? 14 : 0);
    const showFolder = r.section === "result";
    const el = h(
      "div",
      {
        class: "sd-item" + (sel ? " on" : "") + (ok ? "" : " off"),
        role: "treeitem",
        "aria-selected": String(sel),
        tabindex: "0",
        title: ok ? `${q.name}${q.description ? " — " + q.description : ""}` : `Saved for ${q.scope.kind === "source" ? q.scope.name : q.scope.kind === "engine" ? q.scope.engine : "other sources"}: can’t run on ${curName}`,
        style: `--pad:${pad}px`,
        onclick: (e: MouseEvent) => {
          if (e.detail <= 1) this.select(q.id);
        },
        ondblclick: () => this.host.run(q, "ask"),
        onkeydown: (e: KeyboardEvent) => this.onKey(e, q),
      },
      h("span", { class: "sd-chev" }),
      h("span", { class: "sd-ico" }, "≡"),
      h("span", { class: "sd-name" }, q.name),
      q.star ? h("span", { class: "sd-star", title: "Favourite" }, "★") : null,
      q.chart ? h("span", { class: "sd-chart", title: "Saved with a chart", innerHTML: CHART_MARK }) : null,
      h("div", { class: "spacer" }),
      h("span", { class: "sd-scope" + (ok ? "" : " warn") }, showFolder ? q.folder.replace(/\//g, " / ") : scopeChip(q.scope, cur)),
      showFolder ? null : h("span", { class: "sd-when" }, q.lastRun ? relativeTime(q.lastRun.at, Date.now()) : ""),
    );
    if (!sel) return el;
    const wrap = document.createDocumentFragment();
    wrap.append(el, this.card(q));
    return wrap;
  }

  private toggleFolder(path: string): void {
    if (this.collapsed.has(path)) this.collapsed.delete(path);
    else this.collapsed.add(path);
    try {
      preferences.setItem(COLLAPSED_KEY, JSON.stringify([...this.collapsed]));
    } catch {
      /* the folder state is a convenience */
    }
    this.render();
  }

  private select(id: string): void {
    this.selId = this.selId === id ? null : id;
    this.render();
  }

  private onKey(e: KeyboardEvent, q: SavedQuery): void {
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.altKey) this.host.openInConsole(q);
      else this.host.run(q, e.metaKey || e.ctrlKey ? "defaults" : "ask");
    } else if (e.key === " ") {
      e.preventDefault();
      this.select(q.id);
    } else if (e.key === "F2") {
      e.preventDefault();
      void this.rename(q);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      void this.remove(q);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") {
      e.preventDefault();
      void this.duplicate(q);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const rows = [...this.list.querySelectorAll<HTMLElement>(".sd-item")];
      const i = rows.indexOf(e.currentTarget as HTMLElement);
      rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
    }
  }

  private card(q: SavedQuery): HTMLElement {
    const sql = h("div", { class: "sd-sql" });
    const lines = highlightSql(q.sql.split("\n").slice(0, 6).join("\n"));
    lines.forEach((segs) => {
      const line = h("div", null);
      for (const s of segs) line.append(s.c === "ws" ? document.createTextNode(s.t) : h("span", { class: "syn-" + s.c }, s.t));
      if (!segs.length) line.textContent = "​";
      sql.append(line);
    });
    if (q.sql.split("\n").length > 6) sql.append(h("div", { class: "syn-cmt" }, "…"));
    const more = h("button", { class: "btn sm", type: "button", "aria-label": "More", "aria-haspopup": "menu", style: "width:30px;padding:0", onclick: () => this.menu(q, more) }, "⋯");
    return h(
      "div",
      { class: "sd-card" },
      q.description ? h("div", { class: "sd-card-desc" }, q.description) : null,
      sql,
      h("div", { class: "sd-params" }, (q.params.length ? q.params.map((p) => p.key) : ["no parameters"]).map((p) => h("span", { class: "sd-param" }, p))),
      q.tags.length ? h("div", { class: "sd-last" }, q.tags.map((t) => "#" + t).join("  ")) : null,
      h("div", { class: "sd-last" }, lastRunText(q)),
      h("div", { class: "sd-actions" }, h("button", { class: "btn primary sm", type: "button", onclick: () => this.host.run(q, "ask") }, "▶ Run…"), h("button", { class: "btn sm", type: "button", onclick: () => this.host.openInConsole(q) }, "Open in console"), h("div", { class: "spacer" }), more),
    );
  }

  private menu(q: SavedQuery, anchor: HTMLElement): void {
    const r = anchor.getBoundingClientRect();
    const mod = formatBinding("Mod-Enter");
    showMenu(
      r.right - 210,
      r.top - 6,
      [
        { label: "Run…", hint: "↵", onClick: () => this.host.run(q, "ask") },
        { label: "Run with defaults", hint: mod, onClick: () => this.host.run(q, "defaults") },
        { label: "Open in console", hint: formatBinding("Alt-Enter"), onClick: () => this.host.openInConsole(q) },
        { sep: true },
        { label: "Edit…", onClick: () => this.host.edit(q) },
        { label: "Rename", hint: "F2", onClick: () => void this.rename(q) },
        { label: "Duplicate", hint: formatBinding("Mod-D"), onClick: () => void this.duplicate(q) },
        { label: q.star ? "Remove from favourites" : "Add to favourites", onClick: () => void this.patch(q, { star: !q.star }) },
        { label: "Move to folder…", onClick: () => void this.move(q) },
        { label: "Export as .sql…", onClick: () => this.host.exportQueries([q], q.name) },
        { sep: true },
        { label: "Delete", hint: "⌫", danger: true, onClick: () => void this.remove(q) },
      ],
      { above: true, minWidth: 210 },
    );
  }

  // ---------------------------------------------------------------- changes

  private async patch(q: SavedQuery, change: Partial<SavedQuery>): Promise<void> {
    try {
      await mutateLibrary((lib) => patchQuery(lib, q.id, { ...change, updatedAt: Date.now() }));
    } catch (e) {
      toast(`Couldn't save: ${errMsg(e)}`, "error");
    }
  }

  private async rename(q: SavedQuery): Promise<void> {
    const v = await promptDialog("Rename saved query", "Name", q.name, "Rename", [], {
      icon: "bookmark",
      validate: (x) => (findByName(this.lib, x, q.folder, q.id) ? `“${x}” already exists in this folder.` : null),
    });
    if (v && v !== q.name) await this.patch(q, { name: v.slice(0, 200) });
  }

  private async move(q: SavedQuery): Promise<void> {
    const folders = [...new Set([...this.lib.folders, ...this.lib.queries.map((x) => x.folder).filter(Boolean)])].sort();
    const v = await promptDialog("Move to folder", "Folder", q.folder || "/", "Move", folders, { icon: "folder", hint: "Use / for the top level, Finance/Refunds for a sub-folder." });
    if (v === null) return;
    const f = folderPath(v);
    if (f === q.folder) return;
    if (findByName(this.lib, q.name, f, q.id)) {
      toast(`“${q.name}” already exists in ${f || "the top level"}`, "error");
      return;
    }
    await this.patch(q, { folder: f });
  }

  private async duplicate(q: SavedQuery): Promise<void> {
    let copy: SavedQuery | null = null;
    try {
      await mutateLibrary((lib) => {
        const d = duplicateQuery(lib, q.id, newId(), Date.now());
        copy = d.copy;
        return d.copy ? d.lib : null;
      });
      if (copy) {
        this.selId = (copy as SavedQuery).id;
        this.render();
      }
    } catch (e) {
      toast(`Couldn't save: ${errMsg(e)}`, "error");
    }
  }

  private async remove(q: SavedQuery): Promise<void> {
    try {
      await mutateLibrary((lib) => removeQueries(lib, [q.id]));
    } catch (e) {
      toast(`Couldn't delete: ${errMsg(e)}`, "error");
      return;
    }
    this.selId = null;
    this.undo = [q];
    this.say(`Deleted “${q.name}”${q.chart ? " and its chart" : ""}`);
  }

  private say(text: string): void {
    window.clearTimeout(this.toastTimer);
    clear(this.toastEl);
    this.toastEl.hidden = false;
    this.toastEl.append(text, h("button", { type: "button", onclick: () => void this.restore() }, "Undo"));
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.hidden = true;
      this.undo = null;
    }, 9000);
  }

  private async restore(): Promise<void> {
    const back = this.undo;
    if (!back) return;
    this.undo = null;
    this.toastEl.hidden = true;
    try {
      await mutateLibrary((lib) => back.reduce((l, q) => (l.queries.some((x) => x.id === q.id) ? l : upsertQuery(l, q)), lib));
    } catch (e) {
      toast(`Couldn't restore: ${errMsg(e)}`, "error");
    }
  }
}
