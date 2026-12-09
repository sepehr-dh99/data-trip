// v0.24 (board AC): table statistics for the pre-run guard and the SQL editor (board AB). Row estimates, sizes and
// last analyze per table, read with the backend's read-only `table_stats` on the explorer's session of that database,
// cached per (connection, database) for TABLE_STATS_TTL_MS and dropped whenever the data source's schema is refreshed.
// API contract: CONTRACT.md "v0.24 — table statistics".
import { api } from "../api";
import type { TableStat } from "../types";
import { store } from "./state";
import { StatsCache } from "./tableStatsCore";
import type { StatsMap } from "./tableStatsCore";

export { TABLE_STATS_TTL_MS, buildStatsMap, findStat, identKey, statKey } from "./tableStatsCore";
export type { StatsMap, TableRef } from "./tableStatsCore";
export type { TableStat };

const SQL_DRIVERS = new Set(["postgres", "mysql", "mssql", "sqlite"]);

const cache = new StatsCache(async (connectionId, database) => {
  const e = store.conns.get(connectionId);
  if (!e) throw new Error("Unknown data source");
  const driver = e.config.driver;
  if (!SQL_DRIVERS.has(driver)) throw new Error("Table statistics are only available for SQL data sources");
  if (e.status !== "connected" || !e.session) throw new Error(`${e.config.name} is not connected`);
  let sid = e.session.sessionId;
  if (database !== null && database !== e.defaultDb && driver !== "sqlite") {
    await store.ensureDb(connectionId, database);
    const s = e.dbs.get(database)?.session;
    if (!s) throw new Error(`Database ${database} is not available`);
    sid = s.sessionId;
  }
  return { driver, stats: await api.tableStats(sid, null) };
});

// Statistics describe the schema of their time: a refresh (explorer Refresh, DDL run in a console, reconnect) drops them.
store.onSchema((id) => cache.invalidate(id));

/**
 * Statistics of every table of (connection, database) — null = the connection's default database. Keys: `statKey`
 * ("schema.table", lower-cased except on PostgreSQL). Uses the cache while fresh; rejects when the data source is not
 * connected or the server refuses (callers treat that as "unknown").
 */
export function getTableStats(connectionId: string, database: string | null): Promise<StatsMap> {
  return cache.get(connectionId, database);
}

/** The cached map when fresh, else undefined. Never sends anything (safe in render / completion paths). */
export function peekTableStats(connectionId: string, database: string | null): StatsMap | undefined {
  return cache.peek(connectionId, database);
}

/** Drops cached statistics (one connection, or all). */
export function invalidateTableStats(connectionId?: string): void {
  cache.invalidate(connectionId);
}
