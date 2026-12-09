// ERD diagram (v0.24, board Z): the entry points, kept small for the initial bundle — the diagram tab itself
// (erdPane.ts) is loaded on first use. Opened from the explorer (a database / schema › Show diagram, a table ›
// Show diagram from here, several selected tables › Show diagram [with related]), ⌥⌘U (the explorer's selection,
// else the active tab's database) and ⌘K (Show diagram, Show diagram from table…, recent diagrams).
import { store } from "./state";
import { dataHost, isSqlDriver } from "./dataTools";
import { guardOpen, reportOpenFailure } from "./dialogs";
import { toast } from "./toast";
import { openPalette } from "./palette";
import type { PaletteItem } from "./palette";
import { shortcutLabel } from "./keymap";
import { recentDiagrams } from "./erdStore";
import type { SchemaNode } from "../types";

export interface TableRef {
  schema: string;
  name: string;
}

export type DiagramScope =
  | { kind: "database" }
  | { kind: "schema"; schema: string }
  /** Picked tables (explorer multi-selection); `related`: plus every table one FK hop away. */
  | { kind: "tables"; tables: TableRef[]; related?: boolean }
  /** Start from one table (its related tables level by level). */
  | { kind: "focus"; table: TableRef };

export interface DiagramRequest {
  connId: string;
  /** The real database name (the connection's default included); null = the default. */
  database: string | null;
  scope: DiagramScope;
}

/** Stable id of a scope (tab identity, saved layouts). */
export function scopeId(s: DiagramScope): string {
  switch (s.kind) {
    case "database":
      return "db";
    case "schema":
      return "schema:" + s.schema;
    case "tables":
      return (s.related ? "related:" : "tables:") + JSON.stringify(s.tables.map((t) => [t.schema, t.name]).sort());
    case "focus":
      return "focus:" + JSON.stringify([s.table.schema, s.table.name]);
  }
}

/** Parses a scope id back (recent diagrams); null when it isn't one. */
export function parseScopeId(id: string): DiagramScope | null {
  try {
    if (id === "db") return { kind: "database" };
    if (id.startsWith("schema:")) return { kind: "schema", schema: id.slice(7) };
    if (id.startsWith("tables:") || id.startsWith("related:")) {
      const related = id.startsWith("related:");
      const list = JSON.parse(id.slice(related ? 8 : 7)) as [string, string][];
      return { kind: "tables", tables: list.map(([schema, name]) => ({ schema, name })), related };
    }
    if (id.startsWith("focus:")) {
      const [schema, name] = JSON.parse(id.slice(6)) as [string, string];
      return { kind: "focus", table: { schema, name } };
    }
  } catch {
    return null;
  }
  return null;
}

/** What a diagram tab exposes to this module without loading it. */
interface DiagramTab {
  readonly kind: string;
  readonly diagramKey?: string;
}

export const diagramKey = (r: DiagramRequest): string => JSON.stringify([r.connId, r.database ?? "", scopeId(r.scope)]);

/** Opens (or focuses) the diagram tab. */
export function openDiagram(req: DiagramRequest): void {
  const e = store.conns.get(req.connId);
  if (!e) return;
  if (!isSqlDriver(e.config.driver)) {
    toast("Diagrams work with PostgreSQL, MySQL, SQLite and SQL Server data sources", "info");
    return;
  }
  const h = dataHost();
  const key = diagramKey(req);
  const open = h.tabs().find((p) => (p as DiagramTab).kind === "diagram" && (p as DiagramTab).diagramKey === key);
  if (open) {
    h.activate(open);
    return;
  }
  void guardOpen("diagram" + key, () =>
    import("./erdPane")
      .then(({ ErdPane }) => h.addTab(new ErdPane(req)))
      .catch((error) => reportOpenFailure("The diagram", error)),
  );
}

/** ⌥⌘U: the explorer's selected schema / table, else the active tab's database. */
export function openDiagramFromContext(): void {
  const h = dataHost();
  const sel = h.selectedTarget();
  const selConn = sel ? store.conns.get(sel.connId) : undefined;
  if (sel && selConn && isSqlDriver(selConn.config.driver)) {
    const flat = selConn.config.driver === "mysql" || selConn.config.driver === "sqlite";
    if (sel.kind === "table" && sel.name && sel.schema) openDiagram({ connId: sel.connId, database: sel.database, scope: { kind: "focus", table: { schema: sel.schema, name: sel.name } } });
    else if (sel.schema && !flat) openDiagram({ connId: sel.connId, database: sel.database, scope: { kind: "schema", schema: sel.schema } });
    else openDiagram({ connId: sel.connId, database: sel.database, scope: { kind: "database" } });
    return;
  }
  const a = h.activeContext();
  const e = a ? store.conns.get(a.connId) : undefined;
  if (a && e && isSqlDriver(e.config.driver)) {
    openDiagram({ connId: a.connId, database: a.database ?? e.defaultDb, scope: { kind: "database" } });
    return;
  }
  toast("Select a database, schema or table of a SQL data source first", "info");
}

/** Connected SQL sources' loaded databases: (connection, database, schemas). */
function loadedDatabases(): { connId: string; name: string; database: string | null; schemas: SchemaNode[] }[] {
  const out: { connId: string; name: string; database: string | null; schemas: SchemaNode[] }[] = [];
  for (const e of store.list()) {
    if (e.status !== "connected" || !isSqlDriver(e.config.driver)) continue;
    out.push({ connId: e.config.id, name: e.config.name, database: e.defaultDb, schemas: e.schemas });
    for (const d of e.dbs.values()) if (d.status === "ready" && d.name !== e.defaultDb) out.push({ connId: e.config.id, name: e.config.name, database: d.name, schemas: d.schemas });
  }
  return out;
}

/** ⌘K › Show diagram from table…: a palette of the loaded tables; the pick opens the diagram from it. */
export function pickDiagramStart(): void {
  const items: PaletteItem[] = [];
  let n = 0;
  for (const d of loadedDatabases()) {
    for (const s of d.schemas) {
      for (const t of s.tables) {
        if (t.kind !== "table" || ++n > 5000) continue;
        const path = [d.database, s.name].filter((x, i, a) => x && (i === 0 || x !== a[0])).join(".");
        items.push({ group: "Tables", label: t.name, icon: "table", detail: `${path} · ${d.name}`, run: () => openDiagram({ connId: d.connId, database: d.database, scope: { kind: "focus", table: { schema: s.name, name: t.name } } }) });
      }
    }
  }
  if (!items.length) {
    toast("Connect a SQL data source first (its tables are listed here once loaded)", "info");
    return;
  }
  // the palette closes itself before running an item: open the table picker on the next turn
  window.setTimeout(() => openPalette(items, "Start the diagram from table…"), 0);
}

/** ⌘K entries: Show diagram (the current database first), Show diagram from table…, recent diagrams. */
export function diagramPaletteItems(current: { connId: string; database: string | null } | null): PaletteItem[] {
  const out: PaletteItem[] = [];
  const dbs = loadedDatabases();
  const label = (d: { name: string; database: string | null }): string => `${d.name}${d.database ? " › " + d.database : ""}`;
  const cur = current ? dbs.find((d) => d.connId === current.connId && (d.database === current.database || (!current.database && d.database === store.conns.get(d.connId)?.defaultDb))) : undefined;
  const ordered = cur ? [cur, ...dbs.filter((d) => d !== cur)] : dbs;
  ordered.slice(0, 4).forEach((d, i) =>
    out.push({
      group: "Actions",
      label: "Show diagram",
      icon: "diagram",
      detail: label(d),
      hint: i === 0 && cur ? shortcutLabel("showDiagram") : "",
      keywords: "erd entity relationship diagram schema foreign keys relations er model",
      run: () => openDiagram({ connId: d.connId, database: d.database, scope: { kind: "database" } }),
    }),
  );
  out.push({ group: "Actions", label: "Show diagram from table…", icon: "diagram", detail: "pick a start table", keywords: "erd entity relationship diagram related tables start focus", run: () => pickDiagramStart() });
  for (const r of recentDiagrams()) {
    const e = store.conns.get(r.connId);
    if (!e) continue;
    const scope = parseScopeId(r.scope);
    if (!scope) continue;
    out.push({
      group: "Recent diagrams",
      label: r.label,
      icon: "diagram",
      detail: `${e.config.name} · ${r.tables} table${r.tables === 1 ? "" : "s"} · saved layout`,
      keywords: "erd diagram recent layout",
      run: () => openDiagram({ connId: r.connId, database: r.database, scope }),
    });
  }
  return out;
}
