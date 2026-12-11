// Saved queries (v0.25, board AE): the library's data model — the document stored in the user's workspace
// (`saved_queries.json`), tolerant reading of it, names / folders, search and the rows of the drawer. Pure (no DOM,
// no I/O): the storage calls are in savedStore.ts. Nothing here runs SQL: a saved query only runs through the normal
// console run path (savedRun.ts → console), with its production confirmation and the pre-run guard.
import type { ParamKind } from "./params";
import { normalizeChart } from "./chartConfig";
import type { ChartConfig } from "./chartConfig";

export type SqlEngine = "postgres" | "mysql" | "sqlite" | "mssql";
export const ENGINES: SqlEngine[] = ["postgres", "mysql", "sqlite", "mssql"];
export const ENGINE_NAMES: Record<SqlEngine, string> = { postgres: "PostgreSQL", mysql: "MySQL / MariaDB", sqlite: "SQLite", mssql: "SQL Server" };
/** Short names for chips ("any PG"). */
export const ENGINE_SHORT: Record<SqlEngine, string> = { postgres: "PG", mysql: "MySQL", sqlite: "SQLite", mssql: "SQL Server" };

/** Where a saved query may run: one data source, any data source of an engine, or any SQL data source. */
export type SavedScope = { kind: "source"; connId: string; name: string } | { kind: "engine"; engine: SqlEngine } | { kind: "any" };

export interface SavedParam {
  /** The token as written in the SQL: `:from_date`, `?1`, `$1`. */
  key: string;
  kind: ParamKind;
  /** The default as typed: a value, or a relative date (`today-30d`). */
  default: string;
  defaultNull: boolean;
}

export interface SavedLastRun {
  at: number;
  connId: string;
  connName: string;
  rows: number | null;
  ms: number | null;
  ok: boolean;
}

export interface SavedQuery {
  id: string;
  name: string;
  /** "Finance/Refunds" ("" = top level). */
  folder: string;
  scope: SavedScope;
  description: string;
  tags: string[];
  sql: string;
  params: SavedParam[];
  /** Ask for the values on every run (else it runs straight away with the defaults). */
  ask: boolean;
  star: boolean;
  chart: ChartConfig | null;
  createdAt: number;
  updatedAt: number;
  lastRun: SavedLastRun | null;
}

export interface Library {
  v: 1;
  queries: SavedQuery[];
  /** Folders without a query in them (the others exist through their queries). */
  folders: string[];
}

export const MAX_QUERIES = 5000;
export const MAX_NAME = 200;
export const MAX_SQL = 1_000_000;
export const MAX_TAGS = 20;
export const MAX_PARAMS = 100;
const MAX_FOLDER = 200;
const MAX_TAG = 40;
const MAX_DESC = 2000;
/** Control characters and line / paragraph separators (anything that could end a `--` comment line). */
const CTRL = new RegExp("[\\u0000-\\u001f\\u007f" + String.fromCharCode(0x2028, 0x2029, 0x85) + "]", "g");
const CTRL_COMMA = new RegExp(CTRL.source.slice(0, -1) + ",]", "g");

export const emptyLibrary = (): Library => ({ v: 1, queries: [], folders: [] });

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** "Finance / Refunds/" → "Finance/Refunds"; empty segments dropped, each segment trimmed. */
export function folderPath(raw: string): string {
  return raw
    .split("/")
    .map((s) => s.replace(CTRL, " ").trim())
    .filter((s) => s !== "")
    .join("/")
    .slice(0, MAX_FOLDER);
}

/** A value for a one-line `--` header: control characters and line / paragraph separators become spaces. */
export function oneLine(s: string): string {
  return s.replace(CTRL, " ").replace(/ {2,}/g, " ").trim();
}

export function cleanTags(raw: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of raw) {
    const c = t.replace(CTRL_COMMA, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TAG);
    if (c && !out.some((x) => x.toLowerCase() === c.toLowerCase())) out.push(c);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

function readScope(v: unknown): SavedScope {
  if (typeof v === "object" && v !== null) {
    const o = v as Record<string, unknown>;
    if (o.kind === "source" && typeof o.connId === "string" && o.connId) return { kind: "source", connId: o.connId, name: str(o.name, MAX_NAME) };
    if (o.kind === "engine" && ENGINES.includes(o.engine as SqlEngine)) return { kind: "engine", engine: o.engine as SqlEngine };
  }
  return { kind: "any" };
}

function readParams(v: unknown): SavedParam[] {
  if (!Array.isArray(v)) return [];
  const out: SavedParam[] = [];
  for (const x of v.slice(0, MAX_PARAMS)) {
    if (typeof x !== "object" || x === null) continue;
    const p = x as Record<string, unknown>;
    if (typeof p.key !== "string" || !/^(?::[A-Za-z_][A-Za-z0-9_]*|[?$]\d+)$/.test(p.key) || out.some((o) => o.key === p.key)) continue;
    const kind: ParamKind = p.kind === "number" || p.kind === "date" ? p.kind : "text";
    out.push({ key: p.key, kind, default: str(p.default, 10_000), defaultNull: p.defaultNull === true });
  }
  return out;
}

function readLast(v: unknown): SavedLastRun | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  const at = num(o.at);
  if (at === null || typeof o.connId !== "string") return null;
  return { at, connId: o.connId, connName: str(o.connName, MAX_NAME), rows: num(o.rows), ms: num(o.ms), ok: o.ok !== false };
}

/** Tolerant reading of the stored document: anything unusable is dropped, never thrown. */
export function parseLibrary(raw: unknown, now = 0): Library {
  const lib = emptyLibrary();
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return lib;
  const o = raw as Record<string, unknown>;
  const ids = new Set<string>();
  if (Array.isArray(o.queries)) {
    for (const x of o.queries.slice(0, MAX_QUERIES)) {
      if (typeof x !== "object" || x === null) continue;
      const q = x as Record<string, unknown>;
      const id = str(q.id, 100);
      const name = str(q.name, MAX_NAME).trim();
      const sql = str(q.sql, MAX_SQL);
      if (!id || ids.has(id) || !name || sql.trim() === "") continue;
      ids.add(id);
      lib.queries.push({
        id,
        name,
        folder: folderPath(str(q.folder, MAX_FOLDER)),
        scope: readScope(q.scope),
        description: str(q.description, MAX_DESC),
        tags: cleanTags(Array.isArray(q.tags) ? q.tags.filter((t): t is string => typeof t === "string") : []),
        sql,
        params: readParams(q.params),
        ask: q.ask !== false,
        star: q.star === true,
        chart: normalizeChart(q.chart),
        createdAt: num(q.createdAt) ?? now,
        updatedAt: num(q.updatedAt) ?? now,
        lastRun: readLast(q.lastRun),
      });
    }
  }
  if (Array.isArray(o.folders)) lib.folders = [...new Set(o.folders.filter((f): f is string => typeof f === "string").map(folderPath).filter(Boolean))].slice(0, 500);
  return lib;
}

// ---------------------------------------------------------------- names

const nameKey = (s: string): string => s.trim().toLowerCase();

/** The query with this name in this folder (case-insensitive), ignoring `exceptId`. */
export function findByName(lib: Library, name: string, folder: string, exceptId: string | null = null): SavedQuery | null {
  const k = nameKey(name);
  const f = folderPath(folder).toLowerCase();
  return lib.queries.find((q) => q.id !== exceptId && nameKey(q.name) === k && q.folder.toLowerCase() === f) ?? null;
}

/** "Name", else "Name (2)", "Name (3)"… the first free one in the folder. */
export function uniqueName(lib: Library, name: string, folder: string, exceptId: string | null = null): string {
  if (!findByName(lib, name, folder, exceptId)) return name;
  for (let n = 2; ; n++) {
    const c = `${name} (${n})`;
    if (!findByName(lib, c, folder, exceptId)) return c;
  }
}

// ---------------------------------------------------------------- changes (each returns a new library)

export function upsertQuery(lib: Library, q: SavedQuery): Library {
  const i = lib.queries.findIndex((x) => x.id === q.id);
  const queries = i >= 0 ? lib.queries.map((x, k) => (k === i ? q : x)) : [...lib.queries, q];
  return { ...lib, queries: queries.slice(0, MAX_QUERIES) };
}

export function removeQueries(lib: Library, ids: readonly string[]): Library {
  const gone = new Set(ids);
  return { ...lib, queries: lib.queries.filter((q) => !gone.has(q.id)) };
}

export function patchQuery(lib: Library, id: string, patch: Partial<SavedQuery>): Library {
  return { ...lib, queries: lib.queries.map((q) => (q.id === id ? { ...q, ...patch } : q)) };
}

export function duplicateQuery(lib: Library, id: string, newId: string, now: number): { lib: Library; copy: SavedQuery | null } {
  const q = lib.queries.find((x) => x.id === id);
  if (!q) return { lib, copy: null };
  const copy: SavedQuery = { ...q, id: newId, name: uniqueName(lib, q.name, q.folder), star: false, createdAt: now, updatedAt: now, lastRun: null };
  return { lib: upsertQuery(lib, copy), copy };
}

export function addFolder(lib: Library, path: string): Library {
  const p = folderPath(path);
  return p && !lib.folders.includes(p) ? { ...lib, folders: [...lib.folders, p] } : lib;
}

// ---------------------------------------------------------------- search and view

export function matchesTerm(q: SavedQuery, term: string): boolean {
  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${q.name}\n${q.tags.join(" ")}\n${q.description}\n${q.folder}\n${q.sql}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

export type ViewRow =
  | { kind: "head"; label: string; meta: string }
  | { kind: "folder"; path: string; name: string; depth: number; count: number; open: boolean }
  | { kind: "item"; q: SavedQuery; depth: number; section: "fav" | "rec" | "folder" | "result" };

export interface ViewOptions {
  term: string;
  /** Hides queries that can't run on the current data source ("Runs here"). */
  here: ((q: SavedQuery) => boolean) | null;
  collapsed: ReadonlySet<string>;
}

export interface View {
  rows: ViewRow[];
  /** Queries shown (after search / scope). */
  shown: number;
  total: number;
}

const byName = (a: SavedQuery, b: SavedQuery): number => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || (a.id < b.id ? -1 : 1);

/** The drawer's rows: search results, or Favourites, Recently run, then the folders. */
export function buildView(lib: Library, o: ViewOptions): View {
  const visible = lib.queries.filter((q) => (o.here ? o.here(q) : true));
  const term = o.term.trim();
  const rows: ViewRow[] = [];
  if (term) {
    const hits = visible.filter((q) => matchesTerm(q, term)).sort(byName);
    if (hits.length) rows.push({ kind: "head", label: "Results", meta: `${hits.length} of ${lib.queries.length}` });
    for (const q of hits) rows.push({ kind: "item", q, depth: 0, section: "result" });
    return { rows, shown: hits.length, total: lib.queries.length };
  }
  const favs = visible.filter((q) => q.star).sort(byName);
  if (favs.length) {
    rows.push({ kind: "head", label: "Favourites", meta: "" });
    for (const q of favs) rows.push({ kind: "item", q, depth: 0, section: "fav" });
  }
  const recent = visible
    .filter((q) => q.lastRun)
    .sort((a, b) => (b.lastRun as SavedLastRun).at - (a.lastRun as SavedLastRun).at)
    .slice(0, 3);
  if (recent.length) {
    rows.push({ kind: "head", label: "Recently run", meta: "" });
    for (const q of recent) rows.push({ kind: "item", q, depth: 0, section: "rec" });
  }
  if (visible.length || lib.folders.length) {
    rows.push({ kind: "head", label: "Folders", meta: o.here ? "runs here" : "all sources" });
    const paths = new Set<string>(lib.folders);
    for (const q of visible) if (q.folder) paths.add(q.folder);
    // every ancestor of a folder is a folder
    for (const p of [...paths]) {
      const parts = p.split("/");
      for (let i = 1; i < parts.length; i++) paths.add(parts.slice(0, i).join("/"));
    }
    const children = (parent: string): string[] =>
      [...paths]
        .filter((p) => (parent === "" ? !p.includes("/") : p.startsWith(parent + "/") && !p.slice(parent.length + 1).includes("/")))
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    const countIn = (p: string): number => visible.filter((q) => q.folder === p || q.folder.startsWith(p + "/")).length;
    const walk = (parent: string, depth: number): void => {
      for (const p of children(parent)) {
        const open = !o.collapsed.has(p);
        rows.push({ kind: "folder", path: p, name: p.slice(p.lastIndexOf("/") + 1), depth, count: countIn(p), open });
        if (!open) continue;
        walk(p, depth + 1);
        for (const q of visible.filter((x) => x.folder === p).sort(byName)) rows.push({ kind: "item", q, depth: depth + 1, section: "folder" });
      }
    };
    walk("", 0);
    for (const q of visible.filter((x) => x.folder === "").sort(byName)) rows.push({ kind: "item", q, depth: 0, section: "folder" });
  }
  return { rows, shown: visible.length, total: lib.queries.length };
}

/** "10 min ago", "2 h ago", "yesterday", "3 d ago", "last week", "2 weeks ago", else the date. */
export function relativeTime(at: number, now: number): string {
  const min = Math.max(0, Math.round((now - at) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} h ago`;
  const d = Math.round(hr / 24);
  if (d === 1) return "yesterday";
  if (d < 7) return `${d} d ago`;
  if (d < 14) return "last week";
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  return new Date(at).toISOString().slice(0, 10);
}

/** Name for the file of a query ("Refunds per reason" → "refunds-per-reason"). */
export function fileStem(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return s || "query";
}
