// ERD diagram (v0.24, board Z): saved layouts. Per data source + database + scope (the whole database, a
// schema, picked tables, a start table) the card positions, collapsed cards, zoom / pan and the view toggles are
// kept in DataTrip's local preferences — never in the database. "Use on <other data source>…" copies one over;
// the palette lists the recent ones.
import { preferences } from "../platform";

export interface SavedLayout {
  v: 1;
  /** Table key → top-left corner. */
  pos: Record<string, [number, number]>;
  collapsed: string[];
  zoom: number;
  panX: number;
  panY: number;
  cols?: "all" | "keys" | "names";
  color?: boolean;
  group?: boolean;
  /** A card was dragged: new tables are placed beside the layout instead of laying everything out again. */
  moved?: boolean;
  savedAt: number;
}

export interface RecentDiagram {
  connId: string;
  database: string | null;
  scope: string;
  label: string;
  tables: number;
  at: number;
}

const RECENT_KEY = "dt.erd.recent";
const MAX_RECENT = 12;

const layoutKey = (connId: string, database: string | null, scope: string): string => "dt.erd.layout." + JSON.stringify([connId, database ?? "", scope]);

function read<T>(key: string): T | null {
  try {
    const raw = preferences.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    preferences.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadLayout(connId: string, database: string | null, scope: string): SavedLayout | null {
  const l = read<SavedLayout>(layoutKey(connId, database, scope));
  return l && l.v === 1 && l.pos && typeof l.pos === "object" ? l : null;
}

/** Saves the layout (and remembers the diagram as recent); false when storage is full / unavailable. */
export function saveLayout(connId: string, database: string | null, scope: string, layout: SavedLayout, recent?: { label: string; tables: number }): boolean {
  const ok = write(layoutKey(connId, database, scope), layout);
  if (ok && recent) {
    const list = recentDiagrams().filter((r) => !(r.connId === connId && r.database === database && r.scope === scope));
    list.unshift({ connId, database, scope, label: recent.label, tables: recent.tables, at: layout.savedAt });
    write(RECENT_KEY, list.slice(0, MAX_RECENT));
  }
  return ok;
}

/** Back to the auto layout: the saved positions are forgotten (toggles kept). */
export function clearPositions(connId: string, database: string | null, scope: string): void {
  const l = loadLayout(connId, database, scope);
  if (l) write(layoutKey(connId, database, scope), { ...l, pos: {}, moved: false, savedAt: Date.now() });
}

export function recentDiagrams(): RecentDiagram[] {
  const v = read<RecentDiagram[]>(RECENT_KEY);
  return Array.isArray(v) ? v.filter((r) => r && typeof r.connId === "string" && typeof r.scope === "string") : [];
}
