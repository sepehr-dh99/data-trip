// Saved queries & quick charts (v0.25, board AE): the console's side of both features, kept out of console.ts so the
// initial web bundle doesn't carry it (console.ts loads this module on first use). These are functions over a
// ConsolePane; they reach a few of its private members through `Access` (TypeScript-only privacy: the pane's own code
// stays the one place that runs statements — a saved query still goes through `runAll`, so the production
// confirmation, the risky-statement check and the pre-run guard all apply).
import { api } from "../api";
import type { SessionInfo } from "../types";
import type { ChartConfig } from "./chartConfig";
import type { ChartHost, ChartSource } from "./chartPane";
import type { ConsoleHost, ConsolePane, ResultItem, StatusInfo } from "./console";
import { errMsg } from "./dom";
import type { SqlEditor } from "./editor";
import type { ParamValue } from "./params";
import { store } from "./state";
import { toast } from "./toast";
import type { Driver } from "../types";

/** The private members of a ConsolePane this module uses (the same objects, typed). */
interface Access {
  items: ResultItem[];
  status: StatusInfo;
  alive: boolean;
  running: boolean;
  host: ConsoleHost;
  editor: SqlEditor;
  connId: string;
  title: string;
  driver: Driver;
  isLineBased: boolean;
  paramMemory: { remember: boolean; values: Record<string, ParamValue>; at: number } | null;
  sv: { preset: Record<string, ParamValue> | null; chart: ChartConfig | null; ref: { id: string; name: string } } | null;
  runAll(): Promise<void>;
  setRunning(on: boolean, text: string): void;
  ensureSession(): Promise<SessionInfo>;
  exportItem(it: ResultItem, fromMenu: boolean): void;
}

const A = (p: ConsolePane): Access => p as unknown as Access;

/** What Save query (⌥⌘S) needs: the statement at the cursor (with its lines) and the whole console. */
export function saveContext(pane: ConsolePane): { connId: string; title: string; text: string; statement: { text: string; fromLine: number; toLine: number } | null; lineBased: boolean } {
  const c = A(pane);
  const doc = c.editor.cmView.state.doc;
  const r = c.editor.getSelectionOrStatementAtCursor();
  const statement = r ? { text: r.text.trim(), fromLine: doc.lineAt(r.from).number, toLine: doc.lineAt(Math.min(r.to, doc.length)).number } : null;
  return { connId: c.connId, title: c.title, text: c.editor.getText(), statement, lineBased: c.isLineBased };
}

/**
 * Runs a saved query like Run all would — the normal run path — with the parameter values chosen in the run prompt
 * (no second popover). Nothing runs unless the user pressed Run. `chart`: the saved chart the result opens on.
 */
export async function runSaved(pane: ConsolePane, ref: { id: string; name: string }, values: Record<string, ParamValue> | null, chart: ChartConfig | null): Promise<{ ok: boolean; rows: number | null; ms: number | null }> {
  const c = A(pane);
  c.sv = { preset: values, chart, ref };
  const before = c.items.length;
  try {
    await pane.runAll();
  } finally {
    c.sv = null;
  }
  const last = c.items[c.items.length - 1];
  const ok = c.items.length > before && last !== undefined && last.kind !== "err";
  // "Edit parameters" starts from the values just used
  if (values && Object.keys(values).length) c.paramMemory = { remember: false, values, at: Date.now() };
  return { ok, rows: ok ? c.status.rows : null, ms: ok ? c.status.elapsedMs : null };
}

/** A result that came from a saved query is marked, and its saved chart opens over it. */
export function afterSaved(pane: ConsolePane, it: ResultItem | undefined, lastStatement: boolean): void {
  const c = A(pane);
  if (!c.sv || !it || it.kind !== "rows") return;
  it.saved = c.sv.ref;
  if (lastStatement && c.sv.chart) {
    const cfg = c.sv.chart;
    c.sv.chart = null;
    void openChart(pane, it, cfg);
  }
}

/** The chart is part of the grid's DOM: a hibernating grid drops it, and it is built again when the grid wakes. */
export function sleepChart(it: ResultItem): void {
  if (!it.chart) return;
  it.chartOpen = it.chart.isVisible;
  it.chart.dispose();
  it.chart = undefined;
}

/** The Chart view of a result (the chart code loads on first use). "Grid" in its toolbar goes back. */
export async function openChart(pane: ConsolePane, it: ResultItem, cfg: ChartConfig | null = null): Promise<void> {
  const c = A(pane);
  if (!it.last || !it.grid || it.chartLoading || it.last.columns.length === 0) return;
  if (it.chart) {
    it.chart.show();
    return;
  }
  it.chartLoading = true;
  let mod: typeof import("./chartPane");
  try {
    mod = await import("./chartPane");
  } catch (e) {
    toast(`Couldn't open the chart: ${errMsg(e)}`, "error");
    return;
  } finally {
    it.chartLoading = false;
  }
  if (!c.alive || !it.grid || it.chart) return;
  const view = new mod.ChartPane(chartHost(pane, it), cfg ?? it.chartCfg ?? null);
  it.chart = view;
  it.chartOpen = true;
  it.chartCfg = view.config();
  view.el.classList.add("g-overlay");
  it.grid.el.append(view.el);
}

function chartHost(pane: ConsolePane, it: ResultItem): ChartHost {
  const c = A(pane);
  return {
    source: (): ChartSource => {
      const r = it.last as NonNullable<ResultItem["last"]>;
      return { columns: r.columns, rows: r.rows, truncated: r.truncated || it.paging?.hasMore === true, total: it.paging?.total ?? null, elapsedMs: r.elapsedMs };
    },
    subtitle: () => {
      const t = new Date(it.ranAt ?? Date.now());
      return `${store.conns.get(c.connId)?.config.name ?? "data source"} · ran ${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
    },
    reloadable: () => (it.fed || c.isLineBased ? null : { sql: it.sql, driver: c.driver }),
    loadAll: (cap) => loadAll(pane, it, cap),
    showGrid: () => it.chart?.hide(),
    exportResult: () => c.exportItem(it, false),
    saved: () => it.saved ?? null,
    saveChart: async (chart) => (c.host.saveChart ? c.host.saveChart({ savedId: it.saved?.id ?? null, chart, sql: it.params?.original ?? it.sql, console: pane }) : false),
    changed: (cfg) => {
      it.chartCfg = cfg;
    },
  };
}

/** "Load all" in a chart: the statement runs again with a larger row limit (the chart only offers it for one read-only SELECT). */
async function loadAll(pane: ConsolePane, it: ResultItem, cap: number): Promise<ChartSource | null> {
  const c = A(pane);
  if (c.running) {
    toast("Wait for the running statement to finish", "info");
    return null;
  }
  c.setRunning(true, "Loading rows for the chart…");
  try {
    const sess = await c.ensureSession();
    const res = await api.execute(sess.sessionId, it.sql, cap);
    return { columns: res.columns, rows: res.rows, truncated: res.truncated, total: it.paging?.total ?? null, elapsedMs: res.elapsedMs };
  } finally {
    if (c.alive) c.setRunning(false, "Done");
  }
}
