// v0.24 (board AC): table statistics cache, the pure part (no I/O): map keys per dialect, lookups for table references,
// and the TTL cache with in-flight de-duplication. `tableStats.ts` wires it to the backend (`table_stats`) and the
// explorer's sessions. Shared API for the pre-run guard (perfGuard.ts) and the SQL editor (board AB): see CONTRACT.md
// "v0.24 — table statistics".
import type { Driver, TableStat } from "../types";

/** "schema.table" (see statKey) → statistics. */
export type StatsMap = Map<string, TableStat>;

/** Cached statistics are re-read after this long (and on every schema refresh of the data source). */
export const TABLE_STATS_TTL_MS = 10 * 60_000;

/** Names are case-insensitive in the catalog lookups of MySQL (as DataTrip treats them), SQL Server and SQLite. */
function folds(driver: Driver): boolean {
  return driver !== "postgres";
}

/**
 * Map key of a table: `schema + "." + table` as the catalog spells them; lower-cased for MySQL / MariaDB, SQL Server
 * and SQLite (case-insensitive names). PostgreSQL keeps the catalog spelling: fold an unquoted reference with
 * `identKey` first. Dots inside names are kept (the key is only ever built by this function).
 */
export function statKey(driver: Driver, schema: string, table: string): string {
  const k = `${schema}.${table}`;
  return folds(driver) ? k.toLowerCase() : k;
}

/** How the server resolves one identifier as written: PostgreSQL folds unquoted names to lower case. */
export function identKey(driver: Driver, ident: string, quoted: boolean): string {
  return driver === "postgres" && !quoted ? ident.toLowerCase() : ident;
}

/** Unknown (null) rows count as larger than any number: a lookup that merges two entries stays conservative. */
function larger(a: TableStat, b: TableStat): TableStat {
  if (a.rows === null) return a;
  if (b.rows === null) return b;
  return b.rows > a.rows ? b : a;
}

/** The map of a `table_stats` reply. Two tables with one key (names differing only in case): the larger one wins. */
export function buildStatsMap(driver: Driver, stats: TableStat[]): StatsMap {
  const m: StatsMap = new Map();
  for (const s of stats) {
    const k = statKey(driver, s.schema, s.name);
    const old = m.get(k);
    m.set(k, old ? larger(old, s) : s);
  }
  return m;
}

/** A table reference of a statement: schema as written (null = unqualified) and table, both already `identKey`-ed. */
export interface TableRef {
  schema: string | null;
  table: string;
}

/**
 * The statistics of a referenced table: qualified → that schema; unqualified → the default schema (PostgreSQL
 * search_path head / SQL Server default schema / MySQL database / SQLite main), else the only table of that name in
 * any schema. undefined = unknown (not in the map, or ambiguous).
 */
export function findStat(map: StatsMap, driver: Driver, ref: TableRef, defaultSchema: string | null): TableStat | undefined {
  if (ref.schema !== null) return map.get(statKey(driver, ref.schema, ref.table));
  if (defaultSchema !== null) {
    const hit = map.get(statKey(driver, defaultSchema, ref.table));
    if (hit) return hit;
  }
  const want = folds(driver) ? ref.table.toLowerCase() : ref.table;
  let found: TableStat | undefined;
  for (const s of map.values()) {
    const name = folds(driver) ? s.name.toLowerCase() : s.name;
    if (name !== want) continue;
    if (found) return undefined;
    found = s;
  }
  return found;
}

interface Entry {
  at: number;
  map: StatsMap;
}

/**
 * Statistics per (connection, database) with a TTL. `get` shares one in-flight request per key; an `invalidate`
 * while a request is in flight drops its result (it may describe the schema before the refresh). Failures are not
 * cached.
 */
export class StatsCache {
  private entries = new Map<string, Entry>();
  private pending = new Map<string, Promise<StatsMap>>();
  private gen = new Map<string, number>();

  private fetch: (connectionId: string, database: string | null) => Promise<{ driver: Driver; stats: TableStat[] }>;
  private now: () => number;
  private ttl: number;

  constructor(fetch: (connectionId: string, database: string | null) => Promise<{ driver: Driver; stats: TableStat[] }>, now: () => number = () => Date.now(), ttl: number = TABLE_STATS_TTL_MS) {
    this.fetch = fetch;
    this.now = now;
    this.ttl = ttl;
  }

  private key(connectionId: string, database: string | null): string {
    return `${connectionId}\u0000${database ?? ""}`;
  }

  /** The cached map when it is still fresh, else undefined (never fetches). */
  peek(connectionId: string, database: string | null): StatsMap | undefined {
    const e = this.entries.get(this.key(connectionId, database));
    return e && this.now() - e.at < this.ttl ? e.map : undefined;
  }

  get(connectionId: string, database: string | null): Promise<StatsMap> {
    const k = this.key(connectionId, database);
    const fresh = this.peek(connectionId, database);
    if (fresh) return Promise.resolve(fresh);
    const inflight = this.pending.get(k);
    if (inflight) return inflight;
    const g = this.gen.get(connectionId) ?? 0;
    const p = this.fetch(connectionId, database).then(
      (r) => {
        const map = buildStatsMap(r.driver, r.stats);
        if (this.pending.get(k) === p) this.pending.delete(k);
        if ((this.gen.get(connectionId) ?? 0) === g) this.entries.set(k, { at: this.now(), map });
        return map;
      },
      (e: unknown) => {
        if (this.pending.get(k) === p) this.pending.delete(k);
        throw e;
      },
    );
    this.pending.set(k, p);
    return p;
  }

  /** Drops the cached statistics of one connection (schema refresh, reconnect), or of all with no argument. */
  invalidate(connectionId?: string): void {
    if (connectionId === undefined) {
      for (const c of new Set([...this.entries.keys(), ...this.pending.keys()].map((k) => k.split("\u0000")[0]))) this.bump(c);
      this.entries.clear();
      this.pending.clear();
      return;
    }
    this.bump(connectionId);
    for (const k of [...this.entries.keys()]) if (k.startsWith(connectionId + "\u0000")) this.entries.delete(k);
    for (const k of [...this.pending.keys()]) if (k.startsWith(connectionId + "\u0000")) this.pending.delete(k);
  }

  private bump(connectionId: string): void {
    this.gen.set(connectionId, (this.gen.get(connectionId) ?? 0) + 1);
  }
}
