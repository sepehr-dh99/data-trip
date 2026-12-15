// Board AF: where "Reveal active console in the tree" goes — which rows to open and which row to select. Pure (no DOM,
// no I/O) and loaded on first use, so it stays out of the initial bundle.
import type { SchemaNode } from "../types";

export interface RevealTarget {
  connId: string;
  database: string;
  schema: string | null;
  table: string;
}

export type RevealPlan = { ok: true; keys: string[]; want: string } | { ok: false; reason: "not-in-tree" };

/**
 * Keys to expand (data source, database, schema, Tables / Views / Materialized views) and the table row to select.
 * `schemas` = the database's introspected schemas; `single` = the data source has no schema level (MySQL, SQLite).
 */
export function planReveal(t: RevealTarget, schemas: readonly SchemaNode[], single: boolean): RevealPlan {
  const sc = (t.schema ? schemas.find((s) => s.name === t.schema) : undefined) ?? (single ? schemas[0] : undefined);
  const tb = sc?.tables.find((x) => x.name === t.table);
  if (!sc || !tb) return { ok: false, reason: "not-in-tree" };
  const folder = tb.kind === "view" ? "views" : tb.kind === "materialized" ? "mviews" : "tables";
  const id = t.connId;
  const keys = ["c:" + id, `d:${id}:${t.database}`, `f:${id}:${t.database}:${sc.name}:${folder}`];
  if (!single) keys.splice(2, 0, `s:${id}:${t.database}:${sc.name}`);
  return { ok: true, keys, want: `t:${id}:${t.database}:${sc.name}:${tb.name}` };
}
