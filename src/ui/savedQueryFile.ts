// Saved queries (v0.25, board AE): the .sql file format. A saved query exports as a plain .sql file whose header is
// SQL comments (name, folder, runs-on, description, tags, parameters with defaults, chart), so the file runs
// unchanged in psql or any SQL tool, diffs well in git, and DataTrip reads the header back on import. Several queries
// may share one file (a folder / "all" export): each starts with its own header. Pure (no DOM, no I/O); gated.
//
//   -- @datatrip saved-query 1
//   -- name: Refunds per reason
//   -- folder: Finance/Refunds
//   -- runs-on: postgresql
//   -- description: Refund count and amount per reason.
//   -- tags: refunds, finance
//   -- param :from_date date default=today-30d
//   -- param :status text default='refunded'
//   -- chart: {"type":"bar","x":"reason","y":"refunds"}
//   -- @end
//   SELECT …
//
// Safety of what is written: every header line is ONE comment line (control characters and line / paragraph
// separators in a name, tag or default are replaced by spaces, so a hostile value can't end the comment and put SQL
// on the next line), and the SQL body is written byte for byte — except that a body containing a line that looks
// like a DataTrip header is refused (it would split into two queries when the file is read back).
import { normalizeChart } from "./chartConfig";
import type { ChartConfig } from "./chartConfig";
import { sameChart } from "./chartConfig";
import { cleanTags, ENGINES, folderPath, oneLine } from "./savedModel";
import type { SavedParam, SavedQuery, SavedScope, SqlEngine, Library } from "./savedModel";
import { findByName } from "./savedModel";
import type { ParamKind } from "./params";

export const FORMAT_VERSION = 1;
const START = `-- @datatrip saved-query ${FORMAT_VERSION}`;
const START_RE = /^--[ \t]*@datatrip[ \t]+saved-query[ \t]+(\d+)[ \t]*$/;
const END_RE = /^--[ \t]*@end[ \t]*$/;
/** Anything a reader could take for the start of a header (the body of an exported query may not contain it). */
const LOOKS_LIKE_START = /^[ \t]*--[ \t]*@datatrip/i;
const KEY_RE = /^--[ \t]*([A-Za-z][A-Za-z-]*)[ \t]*:[ \t]?(.*)$/;
const PARAM_RE = /^--[ \t]*param[ \t]+(\S+)[ \t]+(text|number|date)(?:[ \t]+default=(.*))?$/;
const NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const BARE_RE = /^[A-Za-z0-9_.+:-]+$/;
const PARAM_KEY_RE = /^(?::[A-Za-z_][A-Za-z0-9_]*|[?$]\d+)$/;
const ENGINE_ALIASES: Record<string, SqlEngine | "any"> = {
  postgresql: "postgres",
  postgres: "postgres",
  pg: "postgres",
  mysql: "mysql",
  mariadb: "mysql",
  sqlite: "sqlite",
  mssql: "mssql",
  sqlserver: "mssql",
  "sql server": "mssql",
  any: "any",
};
const ENGINE_FILE: Record<SqlEngine, string> = { postgres: "postgresql", mysql: "mysql", sqlite: "sqlite", mssql: "mssql" };

const normEol = (t: string): string => t.replace(/^﻿/, "").replace(/\r\n?/g, "\n");

/** The SQL as it is written to / read from a file: LF line ends, no leading blank lines, no trailing whitespace. */
export function canonicalSql(sql: string): string {
  return normEol(sql).replace(/^(?:[ \t]*\n)+/, "").trimEnd();
}

/** True when `sql` has something to run: not only comments, whitespace and semicolons. */
export function hasStatement(sql: string): boolean {
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i];
    const d = sql[i + 1];
    if (c === "-" && d === "-") i = skipLine(sql, i);
    else if (c === "#") i = skipLine(sql, i);
    else if (c === "/" && d === "*") {
      const e = sql.indexOf("*/", i + 2);
      i = e < 0 ? n : e + 2;
    } else if (/[\s;]/.test(c)) i++;
    else return true;
  }
  return false;
}

function skipLine(s: string, i: number): number {
  const e = s.indexOf("\n", i);
  return e < 0 ? s.length : e + 1;
}

// ---------------------------------------------------------------- writing

export interface ExportOptions {
  /** The engine of a data source (a file doesn't know your data sources): null = unknown → "any". */
  engineOf(connId: string): SqlEngine | null;
}

export interface ExportResult {
  text: string;
  written: string[];
  skipped: { name: string; reason: string }[];
}

function defaultText(p: SavedParam): string {
  if (p.defaultNull) return "NULL";
  const v = oneLine(p.default);
  if (v === "") return "";
  const bare = (p.kind === "number" ? NUMBER_RE.test(v) : p.kind === "date" && BARE_RE.test(v)) && v.toUpperCase() !== "NULL";
  return bare ? v : `'${v.replace(/'/g, "''")}'`;
}

function runsOn(scope: SavedScope, o: ExportOptions): string {
  if (scope.kind === "engine") return ENGINE_FILE[scope.engine];
  if (scope.kind === "source") {
    const e = o.engineOf(scope.connId);
    return e ? ENGINE_FILE[e] : "any";
  }
  return "any";
}

/** JSON on one line: the separators JSON allows in strings (U+2028, U+2029, U+0085) are escaped. */
function jsonOneLine(v: unknown): string {
  let s = JSON.stringify(v);
  for (const c of [0x2028, 0x2029, 0x85]) s = s.split(String.fromCharCode(c)).join("\\u" + c.toString(16).padStart(4, "0"));
  return s;
}

/** The header lines of one query (without the SQL). */
export function headerLines(q: SavedQuery, o: ExportOptions): string[] {
  const out = [START, `-- name: ${oneLine(q.name)}`];
  const folder = oneLine(folderPath(q.folder));
  if (folder) out.push(`-- folder: ${folder}`);
  out.push(`-- runs-on: ${runsOn(q.scope, o)}`);
  const desc = oneLine(q.description);
  if (desc) out.push(`-- description: ${desc}`);
  const tags = cleanTags(q.tags);
  if (tags.length) out.push(`-- tags: ${tags.join(", ")}`);
  if (q.star) out.push("-- favourite: yes");
  if (!q.ask) out.push("-- ask: no");
  for (const p of q.params) {
    const d = defaultText(p);
    out.push(`-- param ${p.key} ${p.kind}${d === "" ? "" : ` default=${d}`}`);
  }
  if (q.chart) out.push(`-- chart: ${jsonOneLine(q.chart)}`);
  out.push("-- @end");
  return out;
}

/** Why a query can't be written to a file ("" = it can). */
export function exportProblem(q: SavedQuery): string {
  const sql = canonicalSql(q.sql);
  if (sql === "") return "It has no SQL.";
  if (sql.split("\n").some((l) => LOOKS_LIKE_START.test(l))) return "Its SQL contains a line that looks like a DataTrip header (-- @datatrip …).";
  if (oneLine(q.name) === "") return "It has no name.";
  return "";
}

/** One file's text for the queries (each with its header); queries that can't be written are reported, not written. */
export function exportFile(queries: readonly SavedQuery[], o: ExportOptions): ExportResult {
  const parts: string[] = [];
  const written: string[] = [];
  const skipped: ExportResult["skipped"] = [];
  for (const q of queries) {
    const why = exportProblem(q);
    if (why) {
      skipped.push({ name: q.name, reason: why });
      continue;
    }
    parts.push([...headerLines(q, o), canonicalSql(q.sql)].join("\n") + "\n");
    written.push(q.id);
  }
  return { text: parts.join("\n"), written, skipped };
}

// ---------------------------------------------------------------- reading

export interface FileQuery {
  name: string;
  folder: string;
  /** From the header; "any" when the header says so, names no engine or is missing. */
  runsOn: SqlEngine | "any";
  description: string;
  tags: string[];
  params: SavedParam[];
  chart: ChartConfig | null;
  star: boolean;
  ask: boolean;
  sql: string;
  /** Read from a header (false: a plain .sql file, defaults apply). */
  headered: boolean;
  hasStatement: boolean;
  notes: string[];
}

export interface ParsedFile {
  queries: FileQuery[];
  /** Text before the first header was not part of any query. */
  skippedText: boolean;
}

/** "adhoc-refund-check.sql" → "adhoc refund check". */
export function nameFromFile(file: string): string {
  const base = file.slice(Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\")) + 1).replace(/\.(sql|txt)$/i, "");
  return oneLine(base.replace(/[-_]+/g, " ")) || "Imported query";
}

function readValue(raw: string): { text: string; quoted: boolean } {
  const v = raw.trim();
  if (v.startsWith("'")) {
    let out = "";
    let i = 1;
    while (i < v.length) {
      if (v[i] === "'") {
        if (v[i + 1] === "'") {
          out += "'";
          i += 2;
          continue;
        }
        break;
      }
      out += v[i++];
    }
    return { text: out, quoted: true };
  }
  return { text: v, quoted: false };
}

function readParam(m: RegExpExecArray, notes: string[], seen: Set<string>): SavedParam | null {
  const key = m[1];
  if (!PARAM_KEY_RE.test(key)) {
    notes.push(`Parameter “${oneLine(key).slice(0, 40)}” ignored: not a :name, ?N or $N.`);
    return null;
  }
  if (seen.has(key)) return null;
  seen.add(key);
  const kind = m[2] as ParamKind;
  if (m[3] === undefined) return { key, kind, default: "", defaultNull: false };
  const v = readValue(m[3]);
  const isNull = !v.quoted && v.text.toUpperCase() === "NULL";
  return { key, kind, default: isNull ? "" : v.text, defaultNull: isNull };
}

/** A header block: the lines between the start line (exclusive) and its @end line, or null when it isn't a valid one. */
function headerEnd(lines: string[], start: number): number {
  for (let j = start + 1; j < lines.length; j++) {
    if (END_RE.test(lines[j])) return j;
    if (!lines[j].startsWith("--")) return -1;
  }
  return -1;
}

function readHeader(lines: string[], version: number): Omit<FileQuery, "sql" | "headered" | "hasStatement"> {
  const notes: string[] = [];
  if (version > FORMAT_VERSION) notes.push(`Written by a newer DataTrip (format ${version}): some settings may be ignored.`);
  const q = { name: "", folder: "", runsOn: "any" as SqlEngine | "any", description: "", tags: [] as string[], params: [] as SavedParam[], chart: null as ChartConfig | null, star: false, ask: true, notes };
  const seen = new Set<string>();
  for (const line of lines) {
    const pm = PARAM_RE.exec(line);
    if (pm) {
      const p = readParam(pm, notes, seen);
      if (p) q.params.push(p);
      continue;
    }
    const km = KEY_RE.exec(line);
    if (!km) continue;
    const key = km[1].toLowerCase();
    const val = km[2].trim();
    if (key === "name") q.name = oneLine(val);
    else if (key === "folder") q.folder = folderPath(val);
    else if (key === "runs-on") {
      const e = ENGINE_ALIASES[val.toLowerCase()];
      if (e) q.runsOn = e;
      else if (val !== "") notes.push(`“${oneLine(val).slice(0, 40)}” is not a known engine: it runs on any data source.`);
    } else if (key === "description") q.description = val;
    else if (key === "tags") q.tags = cleanTags(val.split(","));
    else if (key === "favourite" || key === "favorite") q.star = /^(yes|true|1)$/i.test(val);
    else if (key === "ask") q.ask = !/^(no|false|never|0)$/i.test(val);
    else if (key === "chart") {
      try {
        q.chart = normalizeChart(JSON.parse(val));
      } catch {
        notes.push("The chart settings could not be read and were left out.");
      }
    }
  }
  return q;
}

/** Reads a .sql file: headed queries (one or several), or a plain file as one query named after the file. */
export function parseSavedFile(text: string, fileName: string): ParsedFile {
  const lines = normEol(text).split("\n");
  const starts: { at: number; end: number; version: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = START_RE.exec(lines[i]);
    if (!m) continue;
    const end = headerEnd(lines, i);
    if (end < 0) continue;
    starts.push({ at: i, end, version: Number(m[1]) });
    i = end;
  }
  if (starts.length === 0) {
    const sql = canonicalSql(text);
    return {
      queries: [{ name: nameFromFile(fileName), folder: "", runsOn: "any", description: "", tags: [], params: [], chart: null, star: false, ask: true, sql, headered: false, hasStatement: hasStatement(sql), notes: [] }],
      skippedText: false,
    };
  }
  const queries: FileQuery[] = [];
  starts.forEach((s, k) => {
    const next = k + 1 < starts.length ? starts[k + 1].at : lines.length;
    const sql = canonicalSql(lines.slice(s.end + 1, next).join("\n"));
    const head = readHeader(lines.slice(s.at + 1, s.end), s.version);
    queries.push({ ...head, name: head.name || nameFromFile(fileName), sql, headered: true, hasStatement: hasStatement(sql) });
  });
  const before = lines.slice(0, starts[0].at).join("\n");
  return { queries, skippedText: before.trim() !== "" };
}

// ---------------------------------------------------------------- import

export type ImportStatus = "new" | "identical" | "changed" | "empty";

/** What importing `f` into folder `folder` would do against the library. */
export function classifyImport(lib: Library, f: FileQuery, folder: string): ImportStatus {
  if (!f.hasStatement) return "empty";
  const ex = findByName(lib, f.name, folder);
  if (!ex) return "new";
  return canonicalSql(ex.sql) === f.sql && ex.description === f.description && sameStrings(ex.tags, f.tags) && sameParams(ex.params, f.params) && sameChart(ex.chart, f.chart) ? "identical" : "changed";
}

const sameStrings = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const sameParams = (a: SavedParam[], b: SavedParam[]): boolean => a.length === b.length && a.every((p, i) => p.key === b[i].key && p.kind === b[i].kind && p.default === b[i].default && p.defaultNull === b[i].defaultNull);

/** The scope an imported query gets: its header's engine, else `fallback` (a plain file: "this data source"). */
export function importScope(f: FileQuery, fallback: SavedScope): SavedScope {
  if (!f.headered) return fallback;
  return f.runsOn === "any" ? { kind: "any" } : { kind: "engine", engine: f.runsOn };
}

/** The saved query an import creates (the caller supplies the id and time). */
export function importedQuery(f: FileQuery, o: { id: string; now: number; folder: string; scope: SavedScope; name?: string }): SavedQuery {
  return {
    id: o.id,
    name: o.name ?? f.name,
    folder: o.folder,
    scope: o.scope,
    description: f.description,
    tags: f.tags,
    sql: f.sql,
    params: f.params,
    ask: f.ask,
    star: f.star,
    chart: f.chart,
    createdAt: o.now,
    updatedAt: o.now,
    lastRun: null,
  };
}

/** Engines named in files (for tests / docs). */
export const FILE_ENGINES: readonly SqlEngine[] = ENGINES;
