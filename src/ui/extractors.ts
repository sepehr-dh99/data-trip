// v0.21 (board Y "Copy as"): the result grid's copy formats — pure text builders for exactly the selected cells.
// No DOM; grid.ts collects the selection (rows in display order × the selected columns, typed cell values) and these
// functions turn it into Tab-separated text, CSV, JSON, a Markdown / HTML table, SQL INSERT / UPDATE statements, a
// WHERE clause or an IN list. Node tests: node scripts/test-extractors.mjs.
import type { Cell, Driver } from "../types";
import { uniqueNames } from "./exportFormat";
import { selectionTsv } from "./gridSelection";
import { quoteIfNeeded } from "./sqlutil";
import { isBinaryType } from "./valueFormat";

export type CopyFormat = "tsv" | "csv" | "json" | "md" | "insert" | "update" | "where" | "in" | "html";

export interface CopyFormatInfo {
  id: CopyFormat;
  /** Menu / toast / preview name ("Copied 4 rows as WHERE clause"). */
  name: string;
  /** Right-aligned hint in the Copy as submenu. */
  hint: string;
  /** Builds SQL (needs a SQL dialect: not offered for Redis / Kafka results). */
  sql: boolean;
}

/** The Copy as submenu, in the board's order. */
export const COPY_FORMATS: readonly CopyFormatInfo[] = [
  { id: "tsv", name: "Tab-separated", hint: "", sql: false },
  { id: "csv", name: "CSV", hint: "", sql: false },
  { id: "json", name: "JSON", hint: "", sql: false },
  { id: "md", name: "Markdown table", hint: "", sql: false },
  { id: "insert", name: "SQL INSERT", hint: "", sql: true },
  { id: "update", name: "SQL UPDATE", hint: "needs key", sql: true },
  { id: "where", name: "WHERE clause", hint: "", sql: true },
  { id: "in", name: "IN list", hint: "", sql: true },
  { id: "html", name: "HTML table", hint: "", sql: false },
];

/** What plain ⌘C may produce (Settings `grid.copyFormat`, the toolbar chip): every format but UPDATE (needs a key). */
export const DEFAULT_COPY_CHOICES: readonly CopyFormatInfo[] = COPY_FORMATS.filter((f) => f.id !== "update");

export function copyFormatName(f: CopyFormat): string {
  return COPY_FORMATS.find((x) => x.id === f)?.name ?? f;
}

/** A stored default copy format, else "tsv" (today's behaviour). UPDATE is never a default. */
export function defaultCopyFormat(v: unknown): CopyFormat {
  return DEFAULT_COPY_CHOICES.some((f) => f.id === v) ? (v as CopyFormat) : "tsv";
}

/**
 * "Copy with column names" (⇧⌘C): Tab-separated with a header row when the default is TSV; CSV, JSON, Markdown,
 * HTML, INSERT and WHERE already carry the column names, so they stay; an IN list has none → TSV with a header.
 */
export function withNamesFormat(def: CopyFormat): { format: CopyFormat; header: boolean } {
  if (def === "tsv" || def === "in" || def === "update") return { format: "tsv", header: true };
  return { format: def, header: false };
}

export interface CopyColumn {
  /** Result column name. */
  name: string;
  typeName: string;
  /**
   * The table column behind it (editable results): a name, null for a computed column (left out of INSERT / UPDATE),
   * undefined when unknown (the result name is used).
   */
  source?: string | null;
}

export interface CopyKey {
  /** Key columns of the result's table (`name` = table column). */
  columns: CopyColumn[];
  /** Per selected row: its key values (the row as loaded, before pending edits). */
  rows: Cell[][];
}

export interface CopyInput {
  /** The selected columns. */
  columns: CopyColumn[];
  /** The selected rows (display order) × the selected columns. */
  rows: Cell[][];
  /** SQL dialect of the result's connection. */
  driver: Driver;
  /** INSERT / UPDATE target, schema-qualified and quoted as needed; null / undefined → the `<table>` placeholder. */
  table?: string | null;
  /** Key columns and values (UPDATE); null = the result has no known key. */
  key?: CopyKey | null;
  /** Tab-separated only: a header row ("Copy with column names"). */
  header?: boolean;
}

export const TABLE_PLACEHOLDER = "<table>";

// ---------------------------------------------------------------- values

const NUMERIC_TYPE = /int|serial|numeric|decimal|float|double|real|number|money/i;
const NUM_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const HEX_TEXT = /^0x[0-9a-fA-F]*$/;

function isNumericType(typeName: string): boolean {
  return NUMERIC_TYPE.test(typeName) && !/interval|point/i.test(typeName);
}

/** Plain text of a cell for CSV / Markdown / HTML (NULL → ""). */
function plain(v: Cell): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "true" : "false";
  return String(v);
}

/** A string literal in `driver`'s SQL: '' doubling; MySQL also escapes backslashes; SQL Server N'' for non-ASCII. */
export function sqlString(s: string, driver: Driver): string {
  if (driver === "mysql") return "'" + s.replace(/\\/g, "\\\\").replace(/'/g, "''") + "'";
  if (driver === "mssql") return (/[^\x00-\x7f]/.test(s) ? "N'" : "'") + s.replace(/'/g, "''") + "'";
  return "'" + s.replace(/'/g, "''") + "'";
}

/** A binary literal from hex digits (no 0x): PostgreSQL '\x…'::bytea, MySQL / SQLite X'…', SQL Server 0x…. */
export function hexLiteral(hex: string, driver: Driver): string {
  const h = hex.toLowerCase();
  switch (driver) {
    case "postgres":
      return "'\\x" + h + "'::bytea";
    case "mssql":
      return "0x" + h;
    case "mysql":
    case "sqlite":
      return "X'" + h + "'";
    default:
      return "'0x" + h + "'";
  }
}

/**
 * A typed cell as a SQL literal: NULL; numbers (and numeric text of numeric columns) raw; booleans TRUE / FALSE
 * (SQL Server 1 / 0); binary ("0x…" of a binary column) as a hex literal; everything else (dates, JSON, text) a
 * quoted string.
 */
export function sqlLiteral(v: Cell, typeName: string, driver: Driver): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "boolean") return driver === "mssql" ? (v ? "1" : "0") : v ? "TRUE" : "FALSE";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : sqlString(String(v), driver);
  const t = v.trim();
  if (isNumericType(typeName) && NUM_TEXT.test(t)) return t;
  if (isBinaryType(typeName) && HEX_TEXT.test(v)) return hexLiteral(v.slice(2), driver);
  return sqlString(v, driver);
}

/** Significant digits of a decimal text (sign, exponent, dot, leading and trailing zeros left out). */
function significantDigits(t: string): number {
  const mant = t.replace(/^[+-]/, "").replace(/[eE].*$/, "").replace(".", "");
  const d = mant.replace(/^0+/, "").replace(/0+$/, "");
  return d.length;
}

/**
 * A cell as a JSON value: NULL → null, booleans, numbers as numbers — numeric text of numeric columns too, unless
 * it would lose precision in JavaScript (integers beyond 2^53, more than 15 significant digits): then a string.
 */
export function jsonValue(v: Cell, typeName: string): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : JSON.stringify(String(v));
  const t = v.trim();
  if (isNumericType(typeName) && NUM_TEXT.test(t)) {
    const n = Number(t);
    if (Number.isFinite(n)) {
      const integer = /^[+-]?\d+$/.test(t);
      if (integer ? Number.isSafeInteger(n) : significantDigits(t) <= 15) return String(n);
    }
  }
  return JSON.stringify(v);
}

// ---------------------------------------------------------------- identifiers

function colIdent(c: CopyColumn, driver: Driver): string {
  return quoteIfNeeded(driver, c.source ?? c.name);
}

/** `schema.table` for INSERT / UPDATE, each part quoted only when needed (SQLite's "main" is left out). */
export function tableRef(driver: Driver, schema: string | null, table: string): string {
  const s = schema && !(driver === "sqlite" && schema.toLowerCase() === "main") ? quoteIfNeeded(driver, schema) + "." : "";
  return s + quoteIfNeeded(driver, table);
}

/** Splits a dialect-quoted qualified name (`"public"."orders"`, `` `db`.`t` ``, `[dbo].[t]`) into its parts. */
export function splitQualified(q: string): string[] {
  const parts: string[] = [];
  let i = 0;
  while (i < q.length) {
    const ch = q[i];
    if (ch === "." || ch === " ") {
      i++;
      continue;
    }
    const close = ch === '"' ? '"' : ch === "`" ? "`" : ch === "[" ? "]" : "";
    if (close) {
      let out = "";
      let j = i + 1;
      while (j < q.length) {
        if (q[j] === close) {
          if (q[j + 1] === close) {
            out += close;
            j += 2;
            continue;
          }
          break;
        }
        out += q[j];
        j++;
      }
      parts.push(out);
      i = j + 1;
    } else {
      let j = i;
      while (j < q.length && q[j] !== ".") j++;
      parts.push(q.slice(i, j).trim());
      i = j;
    }
  }
  return parts;
}

// ---------------------------------------------------------------- formats

const csvField = (s: string): string => (/[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
const mdCell = (s: string): string => s.replace(/\|/g, "\\|").replace(/\r\n|\r|\n/g, "<br>");
const htmlEsc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function unique(list: string[]): string[] {
  return [...new Set(list)];
}

function tsv(i: CopyInput): string {
  if (!i.columns.length || !i.rows.length) return "";
  const sel = { r0: 0, r1: i.rows.length - 1, c0: 0, c1: i.columns.length - 1 };
  return selectionTsv(sel, i.columns.map((c) => c.name), (r, c) => i.rows[r][c], i.header === true);
}

function csv(i: CopyInput): string {
  const lines = [i.columns.map((c) => csvField(c.name)).join(",")];
  for (const r of i.rows) lines.push(i.columns.map((_, k) => csvField(plain(r[k]))).join(","));
  return lines.join("\n");
}

function json(i: CopyInput): string {
  if (!i.rows.length) return "[]";
  const keys = uniqueNames(i.columns.map((c) => c.name)).map((n) => JSON.stringify(n));
  const items = i.rows.map((r) => "  {" + i.columns.map((c, k) => keys[k] + ": " + jsonValue(r[k], c.typeName)).join(", ") + "}");
  return "[\n" + items.join(",\n") + "\n]";
}

function markdown(i: CopyInput): string {
  if (!i.columns.length) return "";
  const lines = ["| " + i.columns.map((c) => mdCell(c.name)).join(" | ") + " |", "|" + i.columns.map(() => " --- |").join("")];
  for (const r of i.rows) lines.push("| " + i.columns.map((_, k) => mdCell(plain(r[k]))).join(" | ") + " |");
  return lines.join("\n");
}

function html(i: CopyInput): string {
  const lines = ["<table>", "  <tr>" + i.columns.map((c) => "<th>" + htmlEsc(c.name) + "</th>").join("") + "</tr>"];
  for (const r of i.rows) lines.push("  <tr>" + i.columns.map((_, k) => "<td>" + htmlEsc(plain(r[k])) + "</td>").join("") + "</tr>");
  lines.push("</table>");
  return lines.join("\n");
}

function lits(i: CopyInput): string[][] {
  return i.rows.map((r) => i.columns.map((c, k) => sqlLiteral(r[k], c.typeName, i.driver)));
}

/**
 * True for a binary cell the backend cut at 4096 bytes (`0x…` + "…", CONTRACT.md "Values on the wire"): written back
 * it would store the wrong bytes, so INSERT / UPDATE leave its row out.
 */
export function truncatedBinary(v: Cell, typeName: string): boolean {
  return typeof v === "string" && isBinaryType(typeName) && /^0x[0-9a-fA-F]*…$/.test(v);
}

function insert(i: CopyInput): string {
  const table = i.table || TABLE_PLACEHOLDER;
  // A known table: computed columns (no table column behind them) cannot be inserted.
  const cols = i.columns.map((c, k) => ({ c, k })).filter((x) => x.c.source !== null);
  if (!cols.length) return `-- None of the selected columns is a column of ${table}.`;
  const names = cols.map((x) => colIdent(x.c, i.driver)).join(", ");
  return i.rows
    .map((r, ri) => {
      const cut = cols.find((x) => truncatedBinary(r[x.k], x.c.typeName));
      if (cut) return `-- Row ${ri + 1} left out: ${cut.c.name} holds binary data shortened for display (over 4096 bytes).`;
      return `INSERT INTO ${table} (${names}) VALUES (${cols.map((x) => sqlLiteral(r[x.k], x.c.typeName, i.driver)).join(", ")});`;
    })
    .join("\n");
}

/** `a = 1 AND b IS NULL` for one row. */
function conjunction(names: string[], values: Cell[], literals: string[]): string {
  return names.map((n, k) => (values[k] === null || values[k] === undefined ? `${n} IS NULL` : `${n} = ${literals[k]}`)).join(" AND ");
}

/** Why SQL UPDATE is not available (no key), or null. */
export function updateUnavailable(i: Pick<CopyInput, "key">): string | null {
  if (!i.key || !i.key.columns.length) return "The result has no known key columns (a simple SELECT of one table with its primary key).";
  return null;
}

function update(i: CopyInput): string {
  const why = updateUnavailable(i);
  if (why || !i.key) return "-- SQL UPDATE needs a key: " + why;
  const key = i.key;
  const keyNames = new Set(key.columns.map((c) => (c.source ?? c.name).toLowerCase()));
  const set = i.columns.map((c, k) => ({ c, k })).filter((x) => x.c.source !== null && !keyNames.has((x.c.source ?? x.c.name).toLowerCase()));
  if (!set.length) {
    return `-- Select at least one column besides the key (${key.columns.map((c) => c.source ?? c.name).join(", ")}) to build UPDATE statements.`;
  }
  const table = i.table || TABLE_PLACEHOLDER;
  const keyIdents = key.columns.map((c) => colIdent(c, i.driver));
  const keyText = key.columns.map((c) => c.source ?? c.name).join(", ");
  return i.rows
    .map((r, ri) => {
      const kv = key.rows[ri] ?? [];
      // Every key column needs a value: `key IS NULL` (a missing value or a NULL in a unique key) could match many rows.
      if (key.columns.some((_, k) => kv[k] === null || kv[k] === undefined)) return `-- Row ${ri + 1} left out: no value for its key (${keyText}).`;
      const cut = set.find((x) => truncatedBinary(r[x.k], x.c.typeName));
      if (cut) return `-- Row ${ri + 1} left out: ${cut.c.name} holds binary data shortened for display (over 4096 bytes).`;
      const kl = key.columns.map((c, k) => sqlLiteral(kv[k], c.typeName, i.driver));
      const assign = set.map((x) => `${colIdent(x.c, i.driver)} = ${sqlLiteral(r[x.k], x.c.typeName, i.driver)}`).join(", ");
      return `UPDATE ${table} SET ${assign} WHERE ${conjunction(keyIdents, kv, kl)};`;
    })
    .join("\n");
}

/**
 * WHERE clause: one column → `WHERE col = v` (one distinct value) / `WHERE col IN (…)`, NULL → `col IS NULL`
 * (`(col IN (…) OR col IS NULL)` when there are both); several columns → `WHERE a = 1 AND b = 'x'` per row, rows
 * joined with `\n   OR ` in parentheses.
 */
function where(i: CopyInput): string {
  if (!i.columns.length || !i.rows.length) return "";
  const names = i.columns.map((c) => colIdent(c, i.driver));
  const L = lits(i);
  if (names.length === 1) {
    const n = names[0];
    const vals = unique(L.filter((_, r) => i.rows[r][0] !== null && i.rows[r][0] !== undefined).map((l) => l[0]));
    const hasNull = i.rows.some((r) => r[0] === null || r[0] === undefined);
    if (!vals.length) return `WHERE ${n} IS NULL`;
    const cond = vals.length === 1 ? `${n} = ${vals[0]}` : `${n} IN (${vals.join(", ")})`;
    return hasNull ? `WHERE (${cond} OR ${n} IS NULL)` : `WHERE ${cond}`;
  }
  const conds = unique(i.rows.map((r, k) => conjunction(names, r, L[k])));
  return conds.length === 1 ? "WHERE " + conds[0] : "WHERE " + conds.map((c) => "(" + c + ")").join("\n   OR ");
}

/** IN list: `(v1, v2)`; several columns → tuples `((1, 'a'), (2, 'b'))`. Repeated values are listed once. */
function inList(i: CopyInput): string {
  if (!i.columns.length || !i.rows.length) return "()";
  const items = unique(lits(i).map((r) => (r.length === 1 ? r[0] : "(" + r.join(", ") + ")")));
  return "(" + items.join(", ") + ")";
}

/** The text `format` puts on the clipboard for the selection `input`. */
export function extract(format: CopyFormat, input: CopyInput): string {
  switch (format) {
    case "tsv":
      return tsv(input);
    case "csv":
      return csv(input);
    case "json":
      return json(input);
    case "md":
      return markdown(input);
    case "insert":
      return insert(input);
    case "update":
      return update(input);
    case "where":
      return where(input);
    case "in":
      return inList(input);
    case "html":
      return html(input);
  }
  return "";
}

// ---------------------------------------------------------------- preview / labels

/** Rows the preview panel builds at most (copying is never capped). */
export const PREVIEW_ROWS = 200;
/** Lines / characters the preview panel shows at most. */
export const PREVIEW_LINES = 200;
export const PREVIEW_CHARS = 100_000;
/** Above this many cells a copy says first that it may take a moment. */
export const LARGE_COPY_CELLS = 100_000;

export interface CopyPreview {
  text: string;
  /** The preview shows only part of what Copy puts on the clipboard. */
  partial: boolean;
}

/** The preview panel's text: the format applied to at most PREVIEW_ROWS rows, cut at PREVIEW_LINES lines. */
export function previewText(format: CopyFormat, input: CopyInput): CopyPreview {
  const n = input.rows.length;
  const capped = n > PREVIEW_ROWS;
  const sub: CopyInput = capped
    ? { ...input, rows: input.rows.slice(0, PREVIEW_ROWS), key: input.key ? { columns: input.key.columns, rows: input.key.rows.slice(0, PREVIEW_ROWS) } : input.key }
    : input;
  let text = extract(format, sub);
  let partial = capped;
  const lines = text.split("\n");
  if (lines.length > PREVIEW_LINES) {
    text = lines.slice(0, PREVIEW_LINES).join("\n");
    partial = true;
  }
  if (text.length > PREVIEW_CHARS) {
    text = text.slice(0, PREVIEW_CHARS);
    partial = true;
  }
  return { text, partial };
}

const plural = (n: number, one: string, many = one + "s"): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** "4 rows × 1 column" (preview meta). */
export function selectionSize(rows: number, columns: number): string {
  return `${plural(rows, "row")} × ${plural(columns, "column")}`;
}

/** "Copied 4 rows as WHERE clause". */
export function copiedMessage(rows: number, format: CopyFormat): string {
  return `Copied ${plural(rows, "row")} as ${copyFormatName(format)}`;
}

/** The preview's note when it shows only part: "Preview shows the first 200 rows · Copy copies all 1,234". */
export function partialNote(rows: number): string {
  return rows > PREVIEW_ROWS
    ? `Preview shows the first ${PREVIEW_ROWS.toLocaleString("en-US")} rows · Copy copies all ${rows.toLocaleString("en-US")}`
    : "Preview is shortened · Copy copies everything";
}
