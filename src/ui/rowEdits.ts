// Row edits of the result grid (pure logic; node tests in scripts/test-grid-editor.mjs):
// - after Submit the statement runs again, and without an ORDER BY the server may return the rows in another order
//   (PostgreSQL stores an updated row as a new version, so it comes back last or on another page). The rows that were
//   shown keep their place: matched by primary key, and read by key when the reload no longer holds them.
// - the cell menu's values: Set Now, Set Default, Generate UUID, Toggle, and the condition of Filter by this value.
import type { Cell, Driver, RowEdit } from "../types";
import { stringLiteral } from "./params";
import { cellLiteral } from "./prodSafety";
import { buildFilteredSql, parseFilterable, quoteIdent, quoteIfNeeded } from "./sqlutil";

/** The rows a grid shows and where their primary key is. */
export interface KeyedRows {
  rows: Cell[][];
  pk: string[];
  pkIdx: number[];
  /** Column types by name (for literals). */
  types: Record<string, string>;
}

const idOf = (key: Cell[]): string => JSON.stringify(key);
const keyOf = (row: Cell[], pkIdx: number[]): Cell[] => pkIdx.map((i) => row[i]);

/** True when the statement is a simple SELECT without an ORDER BY: the row order is the server's whim. */
export function keepsRowOrder(sql: string, driver: Driver): boolean {
  return parseFilterable(sql, driver)?.order === "";
}

/** Keys of the shown rows, in order, as they are once `edits` ran (deleted rows left out, changed keys applied). */
export function keysAfterEdits(shown: KeyedRows, edits: RowEdit[]): Cell[][] {
  const byKey = new Map<string, RowEdit>();
  for (const e of edits) if (e.kind !== "insert") byKey.set(idOf(shown.pk.map((k) => e.key[k])), e);
  const out: Cell[][] = [];
  for (const row of shown.rows) {
    const key = keyOf(row, shown.pkIdx);
    const e = byKey.get(idOf(key));
    // deleted, or a key only the server knows now (set to its default)
    if (e?.kind === "delete" || e?.defaults?.some((c) => shown.pk.includes(c))) continue;
    out.push(e ? shown.pk.map((k, j) => (k in e.changes ? e.changes[k] : key[j])) : key);
  }
  return out;
}

/** The keys without a row in `rows`. */
export function missingKeys(keys: Cell[][], rows: Cell[][], pkIdx: number[]): Cell[][] {
  const have = new Set(rows.map((r) => idOf(keyOf(r, pkIdx))));
  return keys.filter((k) => !have.has(idOf(k)));
}

/** `rows` in the order of `keys`; rows with other keys (inserted, moved onto the page) follow in their own order. */
export function keepRowOrder(keys: Cell[][], rows: Cell[][], pkIdx: number[]): Cell[][] {
  const place = new Map(keys.map((k, i) => [idOf(k), i]));
  const at = rows.map((row, i) => ({ row, p: place.get(idOf(keyOf(row, pkIdx))) ?? keys.length + i }));
  return at.sort((a, b) => a.p - b.p).map((x) => x.row);
}

/**
 * The statement narrowed to the rows with `keys`. Its WHERE stays, so a row the edit moved out of the filter is not
 * brought back; LIMIT / OFFSET go. null = nothing to read or not a simple SELECT.
 */
export function rowsByKeySql(sql: string, driver: Driver, shown: KeyedRows, keys: Cell[][]): string | null {
  const p = parseFilterable(sql, driver);
  const usable = keys.filter((k) => !k.includes(null));
  if (!p || usable.length === 0) return null;
  const one = (key: Cell[]): string => "(" + shown.pk.map((k, j) => `${quoteIdent(driver, k)} = ${cellLiteral(key[j], shown.types[k] ?? "", driver)}`).join(" AND ") + ")";
  const cond = `(${usable.map(one).join(" OR ")})`;
  return buildFilteredSql({ ...p, tail: "" }, p.where ? `(${p.where}) AND ${cond}` : cond, "");
}

/**
 * "Set Now" for a column of `type`, or null when the type holds no date / time. Columns without a time zone get this
 * computer's clock; zone-aware ones the exact instant in UTC, which is how the sessions show them (MySQL TIMESTAMP is
 * converted from the session's time zone, UTC here, so its text must be UTC as well). `inUtc`: UTC in every column.
 */
export function nowValue(type: string, driver: Driver, at: Date, inUtc = false): string | null {
  const t = type.trim().toLowerCase();
  const m = /^(date|time|timetz|datetime|datetime2|smalldatetime|datetimeoffset|timestamp|timestamptz)(?:\s*\(\d+\))?( with(?:out)? time zone)?$/.exec(t);
  if (!m || (driver === "mssql" && m[1] === "timestamp")) return null;
  const zoned = m[1].endsWith("tz") || m[1] === "datetimeoffset" || m[2] === " with time zone";
  const utc = inUtc || zoned || (driver === "mysql" && m[1] === "timestamp");
  const iso = (utc ? at : new Date(at.getTime() - at.getTimezoneOffset() * 60_000)).toISOString();
  const date = iso.slice(0, 10);
  if (m[1] === "date") return date;
  const time = iso.slice(11, 19) + (zoned ? (driver === "mssql" ? "+00:00" : "+00") : "");
  return m[1].startsWith("time") && !m[1].startsWith("timestamp") ? time : date + (driver === "mssql" ? "T" : " ") + time;
}

/** Pending cell value "the column's default" (sent as RowEdit.defaults; the grid shows DEFAULT). */
export const USE_DEFAULT = Symbol("DEFAULT");

/**
 * What "Set Default" writes into an existing row, or why it can't. SQLite has no DEFAULT in UPDATE: constant defaults
 * are written as their value, expressions are refused.
 */
export function columnDefault(driver: Driver, def: string | null | undefined, at = new Date()): { value: Cell | typeof USE_DEFAULT } | { why: string } {
  if (def === null || def === undefined) return { why: "This column has no default" };
  if (driver !== "sqlite") return { value: USE_DEFAULT };
  const t = def.trim();
  if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(t)) {
    const n = Number(t);
    return { value: /^[-+]?\d+$/.test(t) && !Number.isSafeInteger(n) ? t : n };
  }
  if (/^'(?:[^']|'')*'$/.test(t)) return { value: t.slice(1, -1).replace(/''/g, "'") };
  if (/^"(?:[^"]|"")*"$/.test(t)) return { value: t.slice(1, -1).replace(/""/g, '"') };
  const iso = at.toISOString();
  const words = new Map<string, Cell>([
    ["null", null],
    ["true", 1],
    ["false", 0],
    ["current_timestamp", iso.slice(0, 19).replace("T", " ")],
    ["current_date", iso.slice(0, 10)],
    ["current_time", iso.slice(11, 19)],
  ]);
  const value = words.get(t.toLowerCase());
  return value !== undefined ? { value } : { why: "SQLite can't apply an expression default to an existing row" };
}

/** uuid / uniqueidentifier columns, and the char(36) MySQL and SQLite schemas use for them. */
export function isUuidType(type: string): boolean {
  return /^(?:uuid|guid|uniqueidentifier|char\(36\))$/i.test(type.trim());
}

/** A random (version 4) UUID. Not crypto.randomUUID: browsers only have that on https pages. */
export function newUuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function isBoolType(type: string): boolean {
  return /^(?:bool|boolean|bit|tinyint\(1\))$/i.test(type.trim());
}

/** The opposite boolean in the form the server returned it (NULL → true); undefined = not a boolean value. */
export function toggled(v: Cell, driver: Driver): Cell | undefined {
  if (v === null) return driver === "postgres" || driver === "mssql" ? true : 1;
  if (typeof v === "boolean") return !v;
  const s = String(v);
  return s === "1" ? 0 : s === "0" ? 1 : undefined;
}

/** `where` narrowed to the rows whose `column` holds `v` ("Filter by this value"). */
export function whereWithValue(where: string, driver: Driver, column: string, v: Cell, type: string): string {
  // PostgreSQL compares real = 1.1 as double precision, which never matches; a quoted literal takes the column's type
  const lit = driver === "postgres" && /^(?:real|float4)$/i.test(type) ? stringLiteral(String(v), driver) : cellLiteral(v, type, driver);
  const cond = quoteIfNeeded(driver, column) + (v === null ? " IS NULL" : ` = ${lit}`);
  const w = where.trim();
  if (!w || w === cond) return cond;
  if (/\bor\b/i.test(w)) return `(${w}) AND ${cond}`;
  return w.endsWith(` AND ${cond}`) ? w : `${w} AND ${cond}`;
}
