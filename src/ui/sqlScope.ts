// v0.25 (board AB · smarter SQL editor): the statement scope resolver. A tolerant tokenizer and structure parser for
// ONE statement — it works on half-typed text and never throws: CTEs, FROM / JOIN / UPDATE / DELETE / INSERT table
// references with their aliases, derived tables and subqueries as nested scopes (set operations as sibling parts),
// select items, GROUP BY items, column references, clauses, and what is being typed at a position (completion
// context). Pure (no DOM, no I/O); consumers: insightCore.ts. Node tests: scripts/test-insight.mjs (coverage-gated).
import type { Driver } from "../types";
import { maskCode } from "./params";

export type TokKind = "word" | "qident" | "string" | "number" | "param" | "op" | "punct";

export interface Tok {
  k: TokKind;
  text: string;
  /** Identifier value: a word as written, a quoted identifier without its quotes (doubled quotes undone). */
  value: string;
  /** Upper-case text of a word ("" for every other kind). */
  up: string;
  from: number;
  to: number;
  /** Parenthesis depth around the token ("(" and ")" carry the depth outside them). */
  depth: number;
}

const WORD_START = /[A-Za-z_\u0080-\uffff]/;
const WORD_CHAR = /[A-Za-z0-9_$\u0080-\uffff]/;
const OPS = ["->>", "#>>", "::", "<>", "!=", "<=", ">=", "||", "->", "#>", "@>", "<@", "&&", ":=", "=>"];

/** Tokens of `sql` (comments dropped; strings, quoted names and dollar-quoted bodies are single tokens). */
export function lex(sql: string, driver: Driver): Tok[] {
  const m = maskCode(sql, driver);
  const n = m.length;
  const pg = driver === "postgres";
  const my = driver === "mysql";
  const ms = driver === "mssql";
  const brackets = ms || driver === "sqlite";
  const out: Tok[] = [];
  let depth = 0;
  let i = 0;
  const push = (k: TokKind, from: number, to: number, value = sql.slice(from, to)): void => {
    const text = sql.slice(from, to);
    let d = depth;
    if (text === "(") depth++;
    else if (text === ")") d = depth = Math.max(0, depth - 1);
    out.push({ k, text, value, up: k === "word" ? text.toUpperCase() : "", from, to, depth: d });
  };
  const closeAt = (q: string, from: number): number => {
    const e = m.indexOf(q, from);
    return e < 0 ? n : e + q.length;
  };
  while (i < n) {
    const c = m[i];
    const s = i;
    if (/\s/.test(c)) {
      i++;
    } else if (c === "'" || (c === '"' && my)) {
      i = closeAt(c, i + 1);
      push("string", s, i);
    } else if (c === '"' || c === "`" || (c === "[" && brackets)) {
      const q = c === "[" ? "]" : c;
      i = closeAt(q, i + 1);
      const closed = i - s >= 2 && sql[i - 1] === q;
      push("qident", s, i, sql.slice(s + 1, closed ? i - 1 : i).split(q + q).join(q));
    } else if (WORD_START.test(c) || (c === "#" && ms)) {
      let k = i + 1;
      while (k < n && (WORD_CHAR.test(m[k]) || (ms && m[k] === "#"))) k++;
      if (k - i === 1 && m[k] === "'" && /[NnEeXxBb]/.test(c)) {
        // N'…', E'…', X'…', B'…'
        i = closeAt("'", k + 1);
        push("string", s, i);
      } else {
        i = k;
        push("word", s, i);
      }
    } else if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(m[i + 1] ?? ""))) {
      i += (/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(m.slice(i, i + 64)) as RegExpExecArray)[0].length;
      push("number", s, i);
    } else if (pg && c === "$" && /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.test(m.slice(i, i + 80))) {
      const tag = (/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(m.slice(i, i + 80)) as RegExpExecArray)[0];
      i = closeAt(tag, i + tag.length);
      push("string", s, i);
    } else if ((pg && c === "$" && /[0-9]/.test(m[i + 1] ?? "")) || (c === ":" && WORD_START.test(m[i + 1] ?? "")) || (c === "?" && !pg) || (c === "@" && (my || ms))) {
      i++;
      while (i < n && (WORD_CHAR.test(m[i]) || m[i] === "@")) i++;
      push("param", s, i);
    } else if ("(),;.".includes(c)) {
      i++;
      push("punct", s, i);
    } else {
      const op = OPS.find((o) => m.startsWith(o, i));
      i += op ? op.length : 1;
      push("op", s, i);
    }
  }
  return out;
}

// ------------------------------------------------------------------ structure

export type ClauseName =
  | "select"
  | "from"
  | "on"
  | "where"
  | "group"
  | "having"
  | "order"
  | "limit"
  | "set"
  | "returning"
  | "values"
  | "into"
  | "update"
  | "delete"
  | "using"
  | "other";

export interface NamePart {
  value: string;
  quoted: boolean;
  from: number;
  to: number;
}

export interface TableRef {
  kind: "table" | "subquery" | "function" | "group";
  /** Name parts of a table (schema.table, db.schema.table) or function; empty for parenthesized items. */
  parts: NamePart[];
  alias: NamePart | null;
  /** Where the alias text starts when removed with it (end of the name / closing parenthesis). */
  aliasCut: number;
  /** `alias (c1, c2)` column aliases. */
  colAliases: string[];
  from: number;
  to: number;
  sub: Scope | null;
  /** JOIN keywords before the item ("LEFT JOIN"); "" for the first item and comma lists. */
  join: string;
  natural: boolean;
  /** JOIN … USING (columns). */
  using: string[];
}

export interface ColRef {
  /** Qualifier parts then the column (or "*" with `star`). */
  parts: NamePart[];
  star: boolean;
  from: number;
  to: number;
  clause: ClauseName;
  /** UPDATE … SET <this> = … (names a column of the target). */
  setTarget: boolean;
}

export interface SelectItem {
  from: number;
  to: number;
  /** End of the expression (before `[AS] alias`). */
  exprTo: number;
  alias: NamePart | null;
  /** The expression is one column reference. */
  ref: ColRef | null;
  /** `*` or `alias.*`. */
  star: boolean;
}

export interface GroupItem {
  from: number;
  to: number;
  /** Normalized text (spaces collapsed; unquoted words upper-cased). */
  norm: string;
  /** `GROUP BY 2` */
  ordinal: number | null;
}

export interface Clause {
  name: ClauseName;
  /** Start of the keyword(s). */
  at: number;
}

export interface Cte {
  name: NamePart;
  cols: string[];
  sub: Scope | null;
  from: number;
  to: number;
}

export interface Scope {
  kind: "select" | "update" | "delete" | "insert" | "other";
  from: number;
  to: number;
  parent: Scope | null;
  /** A part after UNION / INTERSECT / EXCEPT (its parent is the first part). */
  setPart: boolean;
  /** The statement has set operations (first part). */
  hasSetOps: boolean;
  ctes: Cte[];
  tables: TableRef[];
  /** UPDATE / DELETE targets naming an alias of a FROM item (`DELETE a FROM t a`, `UPDATE a SET … FROM t a`). */
  targetNames: NamePart[];
  /** UPDATE / DELETE / INSERT target. */
  target: TableRef | null;
  cols: ColRef[];
  clauses: Clause[];
  items: SelectItem[];
  /** GROUP BY items (null = no GROUP BY). */
  group: GroupItem[] | null;
  /** End of the GROUP BY list. */
  groupEnd: number;
  hasLimit: boolean;
  hasWhere: boolean;
  /** UPDATE / DELETE: where a WHERE clause goes (before RETURNING / ORDER BY / LIMIT / OPTION, else the end). */
  whereAt: number;
  /** INSERT: the column list group after the target (token range of "(" … ")"), else null. */
  insertCols: { from: number; to: number } | null;
}

export interface Parsed {
  text: string;
  driver: Driver;
  toks: Tok[];
  root: Scope;
  /** Every scope (CTE bodies, subqueries, set-operation parts), root first. */
  scopes: Scope[];
}

/** Words that never name a column or an alias. */
const RESERVED = new Set(
  (
    "ALL AND ANY ARRAY AS ASC BETWEEN BOTH BY CASE CAST CHECK COLLATE CONSTRAINT CREATE CROSS CURRENT_DATE CURRENT_TIME " +
    "CURRENT_TIMESTAMP CURRENT_USER DEFAULT DELETE DESC DISTINCT ELSE END EXCEPT EXISTS FALSE FETCH FOR FROM FULL GROUP " +
    "HAVING ILIKE IN INNER INSERT INTERSECT INTERVAL INTO IS JOIN LATERAL LEADING LEFT LIKE LIMIT LOCALTIME LOCALTIMESTAMP " +
    "MINUS NATURAL NOT NULL OFFSET ON OR ORDER OUTER OUTPUT OVER RETURNING RIGHT SELECT SESSION_USER SET SIMILAR SOME " +
    "STRAIGHT_JOIN TABLE THEN TO TOP TRAILING TRUE UNION UNIQUE UNKNOWN UPDATE USING VALUES WHEN WHERE WINDOW WITH " +
    "APPLY OPTION QUALIFY ZONE"
  ).split(" "),
);
/** Words after a table reference that are not its alias. */
const NOT_ALIAS = new Set(["USE", "FORCE", "IGNORE", "TABLESAMPLE", "PARTITION"]);
const JOIN_WORDS = new Set(["NATURAL", "INNER", "LEFT", "RIGHT", "FULL", "CROSS", "OUTER"]);
const SET_OPS = new Set(["UNION", "INTERSECT", "EXCEPT", "MINUS"]);

/** A word or quoted name that can be an identifier. */
export function isIdent(t: Tok | undefined): t is Tok {
  return !!t && (t.k === "qident" || (t.k === "word" && !RESERVED.has(t.up)));
}

const part = (t: Tok): NamePart => ({ value: t.value, quoted: t.k === "qident", from: t.from, to: t.to });

interface Ctx {
  text: string;
  driver: Driver;
  t: Tok[];
  /** Index of the matching ")" of each "(" (-1 = unclosed). */
  match: number[];
  scopes: Scope[];
}

function newScope(from: number, to: number, parent: Scope | null): Scope {
  return {
    kind: "other",
    from,
    to,
    parent,
    setPart: false,
    hasSetOps: false,
    ctes: [],
    tables: [],
    targetNames: [],
    target: null,
    cols: [],
    clauses: [],
    items: [],
    group: null,
    groupEnd: -1,
    hasLimit: false,
    hasWhere: false,
    whereAt: -1,
    insertCols: null,
  };
}

/** Parses one statement (any text; nothing is validated). */
export function parseStatement(text: string, driver: Driver): Parsed {
  const t = lex(text, driver);
  const match = t.map(() => -1);
  const stack: number[] = [];
  t.forEach((tk, i) => {
    if (tk.text === "(") stack.push(i);
    else if (tk.text === ")" && stack.length) match[stack.pop() as number] = i;
  });
  const c: Ctx = { text, driver, t, match, scopes: [] };
  const root = parseRange(c, 0, t.length, null, 0, text.length);
  return { text, driver, toks: t, root, scopes: c.scopes };
}

/** End (exclusive token index) of the group opened at `i`: its ")" or, unclosed, `limit`. */
const groupEnd = (c: Ctx, i: number, limit: number): number => (c.match[i] < 0 ? limit : Math.min(c.match[i], limit));

function parseRange(c: Ctx, a: number, b: number, parent: Scope | null, from: number, to: number): Scope {
  const t = c.t;
  const sc = newScope(from, to, parent);
  c.scopes.push(sc);
  let i = a;
  // ---- WITH name [(cols)] AS [NOT] [MATERIALIZED] ( body ) [, …]
  if (t[i]?.up === "WITH") {
    i++;
    if (t[i]?.up === "RECURSIVE") i++;
    while (i < b && isIdent(t[i])) {
      const cte: Cte = { name: part(t[i]), cols: [], sub: null, from: t[i].from, to: t[i].to };
      sc.ctes.push(cte);
      i++;
      if (t[i]?.text === "(") {
        const e = groupEnd(c, i, b);
        for (let k = i + 1; k < e; k++) if (isIdent(t[k])) cte.cols.push(t[k].value);
        i = e + 1;
      }
      while (i < b && t[i].text !== "(" && t[i].text !== ",") i++;
      if (i < b && t[i].text === "(") {
        const e = groupEnd(c, i, b);
        cte.sub = parseRange(c, i + 1, e, sc, t[i].to, e < t.length ? t[e].from : c.text.length);
        cte.to = e < t.length ? t[e].to : c.text.length;
        i = e + 1;
      }
      if (t[i]?.text !== ",") break;
      i++;
    }
  }
  // ---- set operations: the first part is this scope, the others are sibling parts
  const base = i < b ? t[i].depth : 0;
  let end = b;
  for (let k = i; k < b; k++) {
    if (t[k].depth === base && SET_OPS.has(t[k].up)) {
      if (end === b) end = k;
      sc.hasSetOps = true;
      let s = k + 1;
      while (s < b && (t[s].up === "ALL" || t[s].up === "DISTINCT")) s++;
      let e = s;
      while (e < b && !(t[e].depth === base && SET_OPS.has(t[e].up))) e++;
      const p = parseRange(c, s, e, sc, s < t.length ? t[s].from : c.text.length, e < t.length ? t[e].from : to);
      p.setPart = true;
      k = e - 1;
    }
  }
  structure(c, sc, i, end, base);
  return sc;
}

/** Tokens of [i, end) at depth `base`: clauses, table references, items; then the column references. */
function structure(c: Ctx, sc: Scope, i: number, end: number, base: number): void {
  const t = c.t;
  const head = t[i]?.depth === base ? t[i].up : "";
  sc.kind = head === "SELECT" ? "select" : head === "UPDATE" ? "update" : head === "DELETE" ? "delete" : head === "INSERT" || head === "REPLACE" ? "insert" : "other";
  // INSERT … SELECT, CREATE VIEW … AS SELECT, EXPLAIN SELECT: the SELECT is a scope of its own
  let cut = end;
  if (sc.kind === "other" || sc.kind === "insert") {
    for (let k = i + 1; k < end; k++) {
      if (t[k].depth === base && (t[k].up === "SELECT" || (t[k].up === "WITH" && sc.kind === "other"))) {
        cut = k;
        break;
      }
      if (t[k].text === "(") k = groupEnd(c, k, end);
    }
  }
  // subqueries: "(" followed by SELECT / WITH, at any depth
  const childAt = new Map<number, number>();
  for (let k = i; k < cut; k++) {
    if (t[k].text === "(" && (t[k + 1]?.up === "SELECT" || t[k + 1]?.up === "WITH")) {
      const e = groupEnd(c, k, cut);
      parseRange(c, k + 1, e, sc, t[k].to, e < t.length ? t[e].from : c.text.length);
      childAt.set(k, e);
      k = e;
    }
  }
  if (cut < end) parseRange(c, cut, end, sc, t[cut].from, sc.to);
  if (sc.kind === "other") return;
  end = cut;
  const subAt = (k: number): Scope => c.scopes.find((s) => s.parent === sc && !s.setPart && s.from === t[k].to) as Scope;
  const consumed = new Set<number>();
  const itemClauses = new Set<ClauseName>(["from", "update", "delete", "using", "into"]);
  const joinClauses = new Set<ClauseName>(["from", "on", "update", "using"]);
  let clause = "other" as ClauseName;
  let cur = null as TableRef | null;
  let expect = false;
  let join = "";
  let natural = false;
  const deleteNames: NamePart[] = [];
  let selStart = -1;
  const selBounds: [number, number][] = [];
  let grpStart = -1;
  const grpBounds: [number, number][] = [];
  const closeList = (k: number): void => {
    if (selStart >= 0 && selStart < k) selBounds.push([selStart, k]);
    if (grpStart >= 0 && grpStart < k) grpBounds.push([grpStart, k]);
    selStart = grpStart = -1;
  };
  const enter = (name: ClauseName, at: number): void => {
    clause = name;
    sc.clauses.push({ name, at });
    expect = itemClauses.has(name);
    cur = null;
  };
  const stops = new Set(["RETURNING", "ORDER", "LIMIT", "OPTION"]);
  for (let k = i; k < end; k++) {
    const tk = t[k];
    if (tk.depth !== base) continue;
    const up = tk.up;
    const next = t[k + 1];
    // ---- clause keywords
    let kw: ClauseName | null = null;
    let len = 1;
    if (up === "SELECT") kw = "select";
    else if (up === "FROM" && t[k - 1]?.up !== "DISTINCT") kw = "from";
    else if (up === "WHERE") kw = "where";
    else if ((up === "GROUP" || up === "ORDER") && next?.up === "BY") {
      kw = up === "GROUP" ? "group" : "order";
      len = 2;
    } else if (up === "HAVING") kw = "having";
    else if (up === "LIMIT" || up === "OFFSET" || up === "FETCH") kw = "limit";
    else if (up === "SET" && sc.kind === "update") kw = "set";
    else if (up === "RETURNING" || up === "OUTPUT") kw = "returning";
    else if (up === "VALUES" && sc.kind === "insert") kw = "values";
    else if (up === "INTO") kw = sc.kind === "insert" ? "into" : "other";
    else if (up === "UPDATE" && k === i) kw = "update";
    else if (up === "DELETE" && k === i) kw = "delete";
    else if (up === "ON" && t[k - 1]?.up !== "DISTINCT") kw = sc.kind === "insert" ? "other" : "on";
    else if (up === "USING" && next?.text !== "(") kw = "using";
    else if (up === "FOR" || up === "OPTION" || up === "WINDOW") kw = "other";
    if (kw) {
      closeList(k);
      if (kw === "from" && clause === "delete") sc.targetNames.push(...deleteNames.splice(0));
      if (kw === "where") sc.hasWhere = true;
      if (kw === "limit") sc.hasLimit = true;
      if (sc.whereAt < 0 && (sc.kind === "update" || sc.kind === "delete") && (stops.has(up) || kw === "limit")) sc.whereAt = tk.from;
      enter(kw, tk.from);
      if (kw === "select") {
        // DISTINCT / ALL / DISTINCT ON (…) / TOP n / TOP (n) [PERCENT] [WITH TIES]
        let s = k + 1;
        for (;;) {
          const w = t[s];
          if (w?.up === "DISTINCT" || w?.up === "ALL" || w?.up === "PERCENT") s++;
          else if (w?.up === "ON" && t[s + 1]?.text === "(") s = groupEnd(c, s + 1, end) + 1;
          else if (w?.up === "TOP") {
            sc.hasLimit = true;
            s = t[s + 1]?.text === "(" ? groupEnd(c, s + 1, end) + 1 : s + 2;
          } else if (w?.up === "WITH" && t[s + 1]?.up === "TIES") s += 2;
          else break;
        }
        selStart = s;
        k = s - 1;
      } else if (kw === "group") grpStart = k + 2;
      k += len - 1;
      continue;
    }
    // ---- JOIN keywords
    if (joinClauses.has(clause) && !(next?.text === "(" && (up === "LEFT" || up === "RIGHT")) && (JOIN_WORDS.has(up) || up === "JOIN" || up === "STRAIGHT_JOIN" || (up === "APPLY" && JOIN_WORDS.has(t[k - 1].up)))) {
      if (clause !== "from") enter("from", tk.from);
      if (up === "NATURAL") natural = true;
      join = join ? join + " " + tk.text : tk.text;
      if (!JOIN_WORDS.has(up)) {
        expect = true;
        cur = null;
      }
      continue;
    }
    if (clause === "select" || clause === "group") {
      if (tk.text === ",") {
        if (clause === "select") {
          if (selStart < k) selBounds.push([selStart, k]);
          selStart = k + 1;
        } else {
          if (grpStart < k) grpBounds.push([grpStart, k]);
          grpStart = k + 1;
        }
      }
      if (tk.text === "(") k = groupEnd(c, k, end);
      continue;
    }
    if (clause === "delete") {
      if (isIdent(tk)) {
        deleteNames.push(part(tk));
        consumed.add(k);
      }
      continue;
    }
    if (clause === "on" && tk.text === ",") {
      enter("from", tk.from);
      continue;
    }
    if (clause === "from" && up === "USING" && cur) {
      // JOIN … USING (columns)
      const e = groupEnd(c, k + 1, end);
      for (let s = k + 2; s < e; s++) {
        if (isIdent(t[s])) {
          (cur as TableRef).using.push(t[s].value);
          consumed.add(s);
        }
      }
      k = e;
      continue;
    }
    if (!itemClauses.has(clause)) {
      if (tk.text === "(") k = groupEnd(c, k, end);
      continue;
    }
    // ---- table references (FROM / JOIN / UPDATE / DELETE FROM / USING / INTO)
    if (tk.text === ",") {
      expect = true;
      cur = null;
      join = "";
      natural = false;
      continue;
    }
    if (expect) {
      const mk = (kind: TableRef["kind"], parts: NamePart[], e: number): TableRef => {
        const r: TableRef = { kind, parts, alias: null, aliasCut: t[e].to, colAliases: [], from: tk.from, to: t[e].to, sub: null, join, natural, using: [] };
        sc.tables.push(r);
        join = "";
        natural = false;
        expect = false;
        return r;
      };
      if (tk.text === "(") {
        const last = Math.min(groupEnd(c, k, end), end - 1);
        const sub = childAt.has(k) ? subAt(k) : null;
        cur = mk(sub ? "subquery" : "group", [], last);
        cur.sub = sub;
        k = last;
      } else if (isIdent(tk)) {
        const parts = [part(tk)];
        consumed.add(k);
        let e = k;
        while (t[e + 1]?.text === "." && isIdent(t[e + 2])) {
          parts.push(part(t[e + 2]));
          consumed.add(e + 2);
          e += 2;
        }
        if (t[e + 1]?.text === "(" && clause !== "into") {
          e = Math.min(groupEnd(c, e + 1, end), end - 1);
          cur = mk("function", parts, e);
        } else cur = mk("table", parts, e);
        if (clause === "into" && !sc.target) {
          sc.target = cur;
          if (t[e + 1]?.text === "(") {
            const g = groupEnd(c, e + 1, end);
            sc.insertCols = { from: t[e + 1].from, to: g < t.length ? t[g].from : c.text.length };
            for (let s = e + 2; s < g; s++) consumed.add(s);
            e = g;
          }
        }
        k = e;
      }
      continue;
    }
    // (an item clause that expects no item has one: `cur` is set)
    const r = cur as TableRef;
    // alias, column aliases, table hints
    if (NOT_ALIAS.has(up)) {
      while (k + 1 < end && t[k + 1].text !== "(" && t[k + 1].text !== "," && t[k + 1].depth === base) k++;
    } else if (up === "AS" && isIdent(next)) {
      r.alias = part(next);
      r.to = next.to;
      consumed.add(k + 1);
      k++;
    } else if (isIdent(tk) && !r.alias) {
      r.alias = part(tk);
      r.to = tk.to;
      consumed.add(k);
    } else if (tk.text === "(") {
      const e = groupEnd(c, k, end);
      if (r.alias && r.colAliases.length === 0 && t[k - 1].to === r.alias.to) {
        for (let s = k + 1; s < e; s++) {
          if (isIdent(t[s])) {
            r.colAliases.push(t[s].value);
            consumed.add(s);
          }
        }
      }
      k = e;
    }
  }
  closeList(end);
  // ---- targets
  if (sc.kind === "delete" && deleteNames.length) {
    // DELETE t WHERE … (SQL Server, no FROM): the names are tables
    for (const n of deleteNames) {
      sc.tables.push({ kind: "table", parts: [n], alias: null, aliasCut: n.to, colAliases: [], from: n.from, to: n.to, sub: null, join: "", natural: false, using: [] });
    }
  }
  if (sc.kind === "update" || sc.kind === "delete") {
    const first = sc.tables[0] ?? null;
    // UPDATE a SET … FROM t a (SQL Server): the first item names an alias of a later one
    const other = first && first.parts.length === 1 && !first.alias ? sc.tables.find((x) => x !== first && x.alias && sameName(x.alias, first.parts[0])) : undefined;
    if (sc.kind === "update" && first && other) {
      sc.tables.splice(0, 1);
      sc.targetNames.push(first.parts[0]);
      sc.target = other;
    } else {
      const want = sc.targetNames[0];
      sc.target = (want ? sc.tables.find((x) => (x.alias ? sameName(x.alias, want) : sameName(x.parts[x.parts.length - 1], want))) : undefined) ?? first;
    }
    if (sc.whereAt < 0) sc.whereAt = t[end - 1].to;
  }
  // ---- select items, GROUP BY
  for (const [s, e] of selBounds) sc.items.push(selectItem(t, s, e));
  if (sc.clauses.some((x) => x.name === "group")) {
    sc.group = grpBounds.map(([s, e]) => groupItem(t, s, e));
    sc.groupEnd = grpBounds.length ? t[grpBounds[grpBounds.length - 1][1] - 1].to : -1;
  }
  // ---- column references
  for (const it of sc.items) if (it.alias) consumed.add(t.findIndex((x) => x.from === (it.alias as NamePart).from));
  for (let k = i; k < end; k++) {
    const ce = childAt.get(k);
    if (ce !== undefined) {
      k = ce;
      continue;
    }
    const tk = t[k];
    if (consumed.has(k) || !isIdent(tk) || t[k - 1]?.text === ".") continue;
    const parts = [part(tk)];
    let e = k;
    let star = false;
    while (!star && t[e + 1]?.text === "." && (isIdent(t[e + 2]) || t[e + 2]?.text === "*")) {
      star = t[e + 2].text === "*";
      parts.push(part(t[e + 2]));
      e += 2;
    }
    const prev = t[k - 1];
    const next = t[e + 1];
    const skip = next?.text === "(" || prev?.text === "::" || prev?.up === "AS" || (next?.k === "string" && parts.length === 1) || (next?.up === "FROM" && tk.depth > base);
    const cl = clauseAt(sc, tk.from);
    // in FROM / JOIN lists only the arguments of table functions are expressions (not hints like WITH (NOLOCK))
    const inList = itemClauses.has(cl) && !sc.tables.some((r) => r.kind === "function" && r.from <= tk.from && tk.to <= r.to);
    if (!skip && !inList) {
      sc.cols.push({ parts, star, from: tk.from, to: t[e].to, clause: cl, setTarget: cl === "set" && next?.text === "=" && tk.depth === base && (prev?.up === "SET" || prev?.text === ",") });
    }
    k = e;
  }
  for (const it of sc.items) it.ref = it.star ? null : (sc.cols.find((x) => x.from === it.from && x.to === it.exprTo && !x.star) ?? null);
}

function selectItem(t: Tok[], s: number, e: number): SelectItem {
  let exprEnd = e;
  let alias: NamePart | null = null;
  const last = t[e - 1];
  if (e - s >= 2 && isIdent(last)) {
    const before = t[e - 2];
    if (before.up === "AS") {
      alias = part(last);
      exprEnd = e - 2;
    } else if (before.k !== "op" && before.text !== "." && before.k !== "param" && !(before.k === "word" && RESERVED.has(before.up) && before.up !== "END")) {
      alias = part(last);
      exprEnd = e - 1;
    }
  }
  const lastExpr = t[Math.max(s, exprEnd - 1)];
  const star = t[s].text === "*" ? exprEnd - s === 1 : lastExpr.text === "*" && t[exprEnd - 2]?.text === ".";
  return { from: t[s].from, to: last.to, exprTo: lastExpr.to, alias, ref: null, star };
}

function groupItem(t: Tok[], s: number, e: number): GroupItem {
  const norm = t
    .slice(s, e)
    .map((x) => (x.k === "word" ? x.up : x.k === "qident" ? `"${x.value}"` : x.text))
    .join(" ");
  const ordinal = e - s === 1 && t[s].k === "number" && /^\d+$/.test(t[s].text) ? Number(t[s].text) : null;
  return { from: t[s].from, to: t[e - 1].to, norm, ordinal };
}

/** Normalized text of [from, to) of the statement (the GroupItem.norm form). */
export function normRange(p: Parsed, from: number, to: number): string {
  return p.toks
    .filter((x) => x.from >= from && x.to <= to)
    .map((x) => (x.k === "word" ? x.up : x.k === "qident" ? `"${x.value}"` : x.text))
    .join(" ");
}

/** Same identifier, the way unquoted names compare (case-insensitive) — quoted ones exactly. */
export function sameName(a: NamePart, b: NamePart): boolean {
  return a.quoted || b.quoted ? a.value === b.value : a.value.toLowerCase() === b.value.toLowerCase();
}

/** The clause holding `pos` in a scope ("other" before the first). */
export function clauseAt(sc: Scope, pos: number): ClauseName {
  let out: ClauseName = "other";
  for (const c of sc.clauses) if (c.at <= pos) out = c.name;
  return out;
}

/** The innermost scope holding `pos`. */
export function scopeAt(p: Parsed, pos: number): Scope {
  let best = p.root;
  for (const s of p.scopes) if (s.from <= pos && pos <= s.to && s.to - s.from <= best.to - best.from) best = s;
  return best;
}

/** A table reference named `name` (its alias, else its last name part) in the scope or an enclosing one. */
export function findRef(sc: Scope, name: NamePart): { ref: TableRef; scope: Scope } | null {
  for (let s: Scope | null = sc; s; s = s.setPart ? (s.parent as Scope).parent : s.parent) {
    for (const r of s.tables) {
      const n = r.alias ?? (r.parts.length ? r.parts[r.parts.length - 1] : null);
      if (n && sameName(n, name)) return { ref: r, scope: s };
    }
  }
  return null;
}

/** A CTE named `name` visible from the scope. */
export function findCte(sc: Scope, name: NamePart): Cte | null {
  for (let s: Scope | null = sc; s; s = s.parent) {
    const hit = s.ctes.find((c) => sameName(c.name, name));
    if (hit) return hit;
  }
  return null;
}

/** Output column names of a scope (select items: alias, else the column name); null when a `*` or an unnamed expression hides them. */
export function outputColumns(sc: Scope): string[] | null {
  const out: string[] = [];
  for (const it of sc.items) {
    if (it.star) return null;
    if (it.alias) out.push(it.alias.value);
    else if (it.ref) out.push(it.ref.parts[it.ref.parts.length - 1].value);
    else return null;
  }
  return out;
}

// ------------------------------------------------------------------ what is being typed

export type CursorKind = "table" | "join" | "column" | "member" | "insertCols" | "none";

export interface CursorCtx {
  kind: CursorKind;
  scope: Scope;
  /** Start of the word being typed (its opening quote included). */
  from: number;
  /** The word typed so far (without a quote). */
  prefix: string;
  quoted: boolean;
  /** `member`: the dotted parts before the word. */
  qualifier: NamePart[];
  /** `join`: the JOIN keywords as typed ("LEFT JOIN"). */
  joinKw: string;
}

const TABLE_AFTER = new Set(["FROM", "UPDATE", "INTO", "TABLE", "ONLY", "LATERAL", "USING", "TRUNCATE"]);

/** What the caret at `pos` completes. */
export function cursorContext(p: Parsed, pos: number): CursorCtx {
  const t = p.toks;
  const scope = scopeAt(p, pos);
  const none: CursorCtx = { kind: "none", scope, from: pos, prefix: "", quoted: false, qualifier: [], joinKw: "" };
  const at = t.findIndex((x) => x.from < pos && pos <= x.to);
  let from = pos;
  let prefix = "";
  let quoted = false;
  if (at >= 0) {
    const tk = t[at];
    if (tk.k === "word" || tk.k === "qident") {
      from = tk.from;
      quoted = tk.k === "qident";
      prefix = p.text.slice(tk.from + (quoted ? 1 : 0), pos);
      if (quoted && pos === tk.to && tk.to - tk.from >= 2 && /["`\]]$/.test(tk.text)) return none;
    } else if (tk.to > pos || tk.k === "string" || tk.k === "number" || tk.k === "param") return none;
  } else {
    // inside a comment (masked away) — the text before the caret isn't white space
    const prevTok = [...t].reverse().find((x) => x.to <= pos);
    const gap = p.text.slice(prevTok ? prevTok.to : 0, pos);
    if (/\S/.test(gap)) return none;
  }
  let pi = -1;
  for (let k = 0; k < t.length && t[k].to <= from; k++) pi = k;
  const prev = t[pi];
  const base = { ...none, from, prefix, quoted };
  if (prev?.text === ".") {
    const qualifier: NamePart[] = [];
    let k = pi - 1;
    while (t[k]?.k === "word" || t[k]?.k === "qident") {
      qualifier.unshift(part(t[k]));
      if (t[k - 1]?.text !== ".") break;
      k -= 2;
    }
    return qualifier.length ? { ...base, kind: "member", qualifier } : none;
  }
  if (prev && (prev.up === "JOIN" || prev.up === "STRAIGHT_JOIN" || prev.up === "APPLY")) {
    let k = pi;
    while (JOIN_WORDS.has(t[k - 1]?.up ?? "")) k--;
    return { ...base, kind: "join", joinKw: t.slice(k, pi + 1).map((x) => x.text).join(" ") };
  }
  const clause = clauseAt(scope, from);
  if (prev && (TABLE_AFTER.has(prev.up) || (prev.text === "," && (clause === "from" || clause === "update" || clause === "using")))) {
    if (prev.text === "," && t[pi].depth !== (t.find((x) => x.from >= scope.from) as Tok).depth) return none;
    return { ...base, kind: "table" };
  }
  if (scope.insertCols && from > scope.insertCols.from && from <= scope.insertCols.to) return { ...base, kind: "insertCols" };
  if (["select", "where", "on", "group", "having", "order", "set", "returning"].includes(clause)) return { ...base, kind: "column" };
  return none;
}
