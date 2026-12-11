// Saved queries & quick charts (v0.25, board AE): the lazily loaded entry point. The shell (app.ts) imports this on
// first use — the bookmark button, ⌥⌘S, ⇧⌘L, ⌘K, a result's Save chart — so none of it is in the initial bundle.
import type { ChartConfig } from "./chartConfig";
import type { ConsolePane } from "./console";
import { saveContext } from "./consoleSaved";
import type { PaletteItem } from "./palette";
import { SavedDrawer } from "./savedDrawer";
import { openSaveDialog, saveChartOn } from "./savedDialog";
import { exportQueries, importQueries } from "./savedFiles";
import { savedPaletteItems } from "./savedPalette";
import { openSavedInConsole, runSavedQuery } from "./savedRun";
import type { ConnLite, RunMode } from "./savedRules";
import type { SavedQuery } from "./savedModel";
import { loadLibrary } from "./savedStore";
import { toast } from "./toast";
import { store } from "./state";
import { errMsg } from "./dom";

/** What the shell offers the saved-query features. */
export interface SavedHost {
  currentConnId(): string | null;
  activeConsole(): ConsolePane | null;
  openConsole(connId: string, opts: { sql: string; title?: string }): Promise<ConsolePane | null>;
  /** The drawer closed itself (✕ / Escape): the shell un-presses its button. */
  drawerClosed(): void;
}

export interface SavedController {
  readonly drawerEl: HTMLElement;
  isOpen(): boolean;
  /** A menu / palette / key command (`savedQueries`, `saveQuery`, `importSavedQueries`, `exportSavedQueries`). */
  command(id: string): void;
  /** A result's "Save chart with …" / "Save query with chart…". */
  saveChart(req: { savedId: string | null; chart: ChartConfig; sql: string; console: ConsolePane }): Promise<boolean>;
  paletteItems(): Promise<PaletteItem[]>;
  connectionChanged(): void;
}

export function createSaved(app: SavedHost): SavedController {
  const host = { ...app, conns: (): ConnLite[] => store.list().map((e) => ({ id: e.config.id, name: e.config.name, driver: e.config.driver })) };
  const runHost = { conns: () => host.conns(), currentConnId: () => host.currentConnId(), openConsole: (id: string, o: { sql: string; title?: string }) => host.openConsole(id, o) };
  const filesHost = { conns: () => host.conns(), currentConnId: () => host.currentConnId() };
  const guard = (p: Promise<void>): void => void p.catch((e) => toast(errMsg(e), "error"));
  const drawer: SavedDrawer = new SavedDrawer({
    ...filesHost,
    run: (q, mode) => guard(runSavedQuery(runHost, q, mode)),
    openInConsole: (q) => guard(openSavedInConsole(runHost, q)),
    edit: (q) => guard(edit(q)),
    exportQueries: (qs, label) => guard(exportQueries(filesHost, qs, label)),
    importFiles: () => guard(importQueries(filesHost)),
    close: () => {
      if (drawer.isOpen()) drawer.toggle();
      host.drawerClosed();
    },
  });
  /** ⌥⌘S: Save query for the active console. */
  const saveQuery = async (): Promise<void> => {
    const c = host.activeConsole();
    if (!c) {
      toast("Open a console first", "info");
      return;
    }
    const ctx = saveContext(c);
    if (ctx.lineBased) {
      toast("Saved queries are for SQL data sources (PostgreSQL, MySQL, SQLite, SQL Server)", "info");
      return;
    }
    if (!ctx.text.trim()) {
      toast("The console is empty: write a statement first", "info");
      return;
    }
    await openSaveDialog({ connId: ctx.connId, statement: ctx.statement, text: ctx.text, chart: null }, host.conns());
  };
  const edit = async (q: SavedQuery): Promise<void> => {
    await openSaveDialog({ connId: host.currentConnId() ?? "", statement: null, text: q.sql, chart: null, edit: q }, host.conns());
  };
  const command = (id: string): void => {
    if (id === "savedQueries") drawer.toggle();
    else if (id === "saveQuery") guard(saveQuery());
    else if (id === "importSavedQueries") guard(importQueries(filesHost));
    else if (id === "exportSavedQueries") guard(loadLibrary().then((lib) => exportQueries(filesHost, lib.queries, "all")));
  };
  return {
    drawerEl: drawer.el,
    isOpen: () => drawer.isOpen(),
    connectionChanged: () => drawer.connectionChanged(),
    command,
    async saveChart(req) {
      const conns = host.conns();
      if (req.savedId) {
        const lib = await loadLibrary();
        if (lib.queries.some((q) => q.id === req.savedId)) return (await saveChartOn(req.savedId, req.chart)) !== null;
        toast("That saved query was deleted: saving the chart as a new query", "info");
      }
      const ctx = saveContext(req.console);
      const saved = await openSaveDialog({ connId: ctx.connId, statement: null, text: req.sql, sql: req.sql, chart: req.chart, name: req.console.title }, conns);
      return saved !== null;
    },
    async paletteItems() {
      const lib = await loadLibrary();
      return savedPaletteItems(lib, { conns: () => host.conns(), currentConnId: () => host.currentConnId(), run: (q: SavedQuery, mode: RunMode) => guard(runSavedQuery(runHost, q, mode)), openInConsole: (q) => guard(openSavedInConsole(runHost, q)) }, command);
    },
  };
}

