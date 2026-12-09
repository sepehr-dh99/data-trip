import { api } from "../api";
import type { HistoryEntry } from "../types";
import { clear, debounce, errMsg, h, icon } from "./dom";
import { getSettings } from "./settings";
import type { Comparison } from "./perfHistory";

// v0.24: slow marks / runs comparison (perfHistory.ts) load with the panel's first refresh — not in the initial bundle
type PerfHistory = typeof import("./perfHistory");
let perfHistory: PerfHistory | null = null;
const loadPerfHistory = async (): Promise<PerfHistory> => (perfHistory ??= await import("./perfHistory"));
import "../styles/perf.css";

/** Window event fired after history entries were deleted elsewhere (Settings › Clear history): panels refresh. */
export const HISTORY_CHANGED = "dt-history-changed";

export interface HistoryHost {
  insert(sql: string): void;
  run(sql: string): void;
  /** The drawer's own close button / Escape. */
  close(): void;
  /** v0.24: Explain from an entry's runs comparison (inserted into the active console, plan view). */
  explain?(sql: string): void;
}

function when(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : d.toLocaleDateString([], { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export class HistoryPanel {
  readonly el: HTMLElement;
  private list: HTMLElement;
  private search: HTMLInputElement;
  private scopeBtn: HTMLButtonElement;
  private connId: string | null = null;
  private connName = "";
  private allScope = false;
  private visible = false;
  private seq = 0;
  /** v0.24: Slow only filter, the expanded entry and runs per fingerprint (newest first). */
  private slowOnly = false;
  private openId: number | null = null;
  private runs = new Map<string, HistoryEntry[]>();
  private items: HistoryEntry[] = [];
  private slowBtn: HTMLButtonElement;

  constructor(private host: HistoryHost) {
    this.search = h("input", { type: "search", placeholder: "Search history", "aria-label": "Search history", spellcheck: false, oninput: debounce(() => void this.refresh(), 180) });
    this.scopeBtn = h("button", { class: "scope-chip", type: "button", title: "Toggle between this connection and all connections", onclick: () => {
      this.allScope = !this.allScope;
      this.updateScope();
      void this.refresh();
    } });
    this.list = h("div", { class: "hist-list", role: "list" });
    this.slowBtn = h("button", { class: "scope-chip hist-slow-btn", type: "button", "aria-pressed": "false", title: "Only runs above the slow mark (Settings › Performance)", onclick: () => {
      this.slowOnly = !this.slowOnly;
      this.slowBtn.classList.toggle("on", this.slowOnly);
      this.slowBtn.setAttribute("aria-pressed", String(this.slowOnly));
      void this.refresh();
    } }, "Slow only");
    this.el = h(
      "aside",
      { class: "history-drawer", "aria-label": "Query history", "aria-hidden": "true", inert: true },
      h(
        "div",
        { class: "drawer-head" },
        h("div", { class: "drawer-title" }, icon("clock", 15), "History"),
        this.slowBtn,
        this.scopeBtn,
        h("button", { class: "icon-btn", type: "button", title: "Close history", "aria-label": "Close history", onclick: () => this.host.close() }, icon("x", 14)),
      ),
      h("label", { class: "side-search drawer-search" }, icon("search", 13), this.search),
      this.list,
    );
    this.el.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        this.host.close();
      }
    });
    this.updateScope();
    window.addEventListener(HISTORY_CHANGED, () => void this.refresh());
  }

  private updateScope(): void {
    this.scopeBtn.textContent = this.allScope || !this.connId ? "All connections" : this.connName || "This connection";
  }

  setConnection(id: string | null, name: string): void {
    if (id === this.connId) return;
    this.connId = id;
    this.connName = name;
    this.updateScope();
    if (this.visible) void this.refresh();
  }

  toggle(): boolean {
    this.visible = !this.visible;
    this.el.classList.toggle("open", this.visible);
    this.el.setAttribute("aria-hidden", String(!this.visible));
    if (this.visible) this.el.removeAttribute("inert");
    else this.el.setAttribute("inert", "");
    if (this.visible) {
      void this.refresh();
      this.search.focus({ preventScroll: true });
    }
    return this.visible;
  }

  isOpen(): boolean {
    return this.visible;
  }

  async refresh(): Promise<void> {
    if (!this.visible) return;
    const my = ++this.seq;
    this.runs.clear();
    try {
      const q = this.search.value.trim();
      const conn = this.allScope ? null : this.connId;
      const [items] = await Promise.all([
        this.slowOnly ? api.slowHistory(conn, q === "" ? null : q, getSettings().performance.slowMs, 200) : api.listHistory(conn, q === "" ? null : q, 200),
        loadPerfHistory(),
      ]);
      if (my !== this.seq) return;
      this.items = items;
      this.render(items);
      void this.loadRuns(items, my);
    } catch (e) {
      clear(this.list);
      this.list.appendChild(h("div", { class: "empty-note err" }, errMsg(e)));
    }
  }

  /** v0.24: opens the drawer's list on one entry (My slow queries, the status pill's slow chip) and expands it. */
  reveal(entryId: number): void {
    this.openId = entryId;
    if (!this.items.some((e) => e.id === entryId)) this.slowOnly = false;
    this.slowBtn.classList.toggle("on", this.slowOnly);
    void this.refresh().then(() => this.list.querySelector(".hist-item.open")?.scrollIntoView({ block: "nearest" }));
  }

  /** Runs of the fingerprints of slow entries (and the expanded one) — local history only, at most 12 lookups. */
  private async loadRuns(items: HistoryEntry[], my: number): Promise<void> {
    const { isSlow } = await loadPerfHistory();
    const slowMs = getSettings().performance.slowMs;
    const want = new Map<string, HistoryEntry>();
    for (const e of items) {
      if (!e.fingerprint || this.runs.has(e.fingerprint)) continue;
      if (isSlow(e.elapsedMs, slowMs) || e.id === this.openId) want.set(e.fingerprint, e);
    }
    let changed = false;
    for (const e of [...want.values()].slice(0, 12)) {
      try {
        this.runs.set(e.fingerprint as string, await api.historyRuns(this.allScope ? null : e.connectionId, e.sql, 200));
        changed = true;
      } catch {
        /* the comparison is optional */
      }
    }
    if (changed && my === this.seq) this.render(this.items);
  }

  private comparison(ph: PerfHistory, e: HistoryEntry): Comparison | null {
    const { compareRun, earlierRuns } = ph;
    const runs = e.fingerprint ? this.runs.get(e.fingerprint) : undefined;
    return runs ? compareRun(e.elapsedMs, earlierRuns(e, runs), getSettings().performance.regression) : null;
  }

  private compareView(ph: PerfHistory, e: HistoryEntry): HTMLElement {
    const { compareNote, compareRun, earlierRuns, fmtMs, runBars } = ph;
    const st = getSettings().performance;
    const runs = e.fingerprint ? this.runs.get(e.fingerprint) : undefined;
    if (!runs) return h("div", { class: "hist-cmp" }, h("div", { class: "hist-cmp-note" }, e.fingerprint ? "Loading the runs of this query…" : "This entry was recorded before runs were compared."));
    const cmp = compareRun(e.elapsedMs, earlierRuns(e, runs), st.regression);
    const chart = runBars(runs, e.id, new Date(), 12);
    const total = runs.filter((r) => r.id <= e.id).length;
    const bars = chart.bars.map((b) => h("div", { class: "hist-bar" + (b.current ? " cur" + (cmp.regression ? " reg" : "") : "") + (b.failed ? " failed" : ""), title: `${b.label} · ${fmtMs(b.ms)}${b.failed ? " · failed" : ""}`, style: `height:${Math.max(4, Math.round(b.h * 70))}px` }));
    const med = chart.medianH === null ? null : h("div", { class: "hist-med", style: `bottom:${Math.round(chart.medianH * 70)}px` }, h("span", null, `median ${fmtMs(chart.medianMs as number)}`));
    let all: HTMLElement | null = null;
    const allBtn = h("button", { class: "btn sm", type: "button", onclick: (ev: Event) => {
      ev.stopPropagation();
      if (all) {
        all.remove();
        all = null;
        return;
      }
      all = h("div", { class: "hist-runs mono" }, runs.map((r) => h("span", { class: r.id === e.id ? "cur" : "" }, `${new Date(r.executedAt).toLocaleString()} · ${fmtMs(r.elapsedMs)}${r.ok ? (r.rows !== null ? ` · ${r.rows.toLocaleString()} rows` : "") : " · failed"}`)));
      box.appendChild(all);
    } }, "All runs");
    const stop = (f: () => void) => (ev: Event): void => {
      ev.stopPropagation();
      f();
    };
    const box = h(
      "div",
      { class: "hist-cmp", onclick: (ev: Event) => ev.stopPropagation(), ondblclick: (ev: Event) => ev.stopPropagation() },
      h("div", { class: "hist-cmp-title" }, `Runs of this query · ${total} run${total === 1 ? "" : "s"}${cmp.medianMs !== null ? `, median ${fmtMs(cmp.medianMs)}` : ""}`),
      h("div", { class: "hist-chart" }, med, ...bars),
      h("div", { class: "hist-days" }, chart.bars.map((b) => h("span", null, b.label))),
      h("div", { class: "hist-cmp-note" }, compareNote(e.elapsedMs, st.slowMs, st.regression, cmp, runs.filter((r) => r.id <= e.id && r.ok).map((r) => r.rows))),
      h(
        "div",
        { class: "hist-cmp-acts" },
        this.host.explain ? h("button", { class: "btn sm primary", type: "button", onclick: stop(() => this.host.explain?.(e.sql)) }, "Explain") : null,
        h("button", { class: "btn sm", type: "button", onclick: stop(() => this.host.insert(e.sql)) }, "Open in console"),
        allBtn,
      ),
    );
    return box;
  }

  private render(items: HistoryEntry[]): void {
    clear(this.list);
    // refresh() loads it before the first render
    const ph = perfHistory as PerfHistory;
    const { fmtMs, isSlow, regressionText } = ph;
    if (items.length === 0) {
      this.list.appendChild(h("div", { class: "empty-note" }, this.slowOnly ? `No runs above ${fmtMs(getSettings().performance.slowMs)}.` : "No queries yet. Run something and it will show up here."));
      return;
    }
    const slowMs = getSettings().performance.slowMs;
    const frag = document.createDocumentFragment();
    for (const it of items) {
      // v0.24: slow mark (Settings › Performance), regression against the median of earlier runs, runs comparison
      const slow = isSlow(it.elapsedMs, slowMs);
      const reg = it.ok && slow ? regressionText(this.comparison(ph, it) ?? { medianMs: null, factor: null, regression: false, baseline: 0 }) : null;
      const open = this.openId === it.id;
      const cmpBtn = it.fingerprint
        ? h("button", { class: "hist-cmp-btn", type: "button", title: "Compare with earlier runs of this query", "aria-expanded": String(open), onclick: (ev: Event) => {
            ev.stopPropagation();
            this.openId = open ? null : it.id;
            if (!open && it.fingerprint && !this.runs.has(it.fingerprint)) void this.loadRuns([it], this.seq);
            this.render(this.items);
          } }, open ? "Runs ▴" : "Runs ▾")
        : null;
      const row = h(
        "div",
        { class: "hist-item" + (it.ok ? "" : " bad") + (open ? " open" : ""), tabindex: "0", role: "listitem", title: it.error ?? "Click to insert, double-click to run" },
        h(
          "div",
          { class: "hist-meta" },
          h("span", { class: "hist-dot " + (it.ok ? "ok" : "err") }),
          h("span", { class: "hist-when" }, when(it.executedAt)),
          h("span", { class: "spacer" }),
          slow ? h("span", { class: "hist-slow" }, "slow") : null,
          h("span", { class: "hist-stats" + (slow ? " slow" : "") }, (it.ok && it.rows !== null ? `${it.rows.toLocaleString()} rows · ` : "") + (it.elapsedMs >= 1000 ? fmtMs(it.elapsedMs) : `${it.elapsedMs} ms`)),
          cmpBtn,
        ),
        h("div", { class: "hist-sql" }, it.sql.trim()),
        reg ? h("div", { class: "hist-reg" }, `↑ ${reg}`) : null,
        it.ok ? null : h("div", { class: "hist-err" }, it.error ?? "Error"),
        open ? this.compareView(ph, it) : null,
      );
      // Only the first click of a double-click inserts; the double-click then runs.
      row.addEventListener("click", (e) => {
        if (e.detail <= 1) this.host.insert(it.sql);
      });
      row.addEventListener("dblclick", () => this.host.run(it.sql));
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter") this.host.insert(it.sql);
      });
      frag.appendChild(row);
    }
    this.list.appendChild(frag);
  }
}
