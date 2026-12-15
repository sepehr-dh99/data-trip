// SQL statement splitter: splits on `;` while respecting quotes, comments and dollar-quoted bodies.
// 0.7.0: with a dialect, compound bodies stay whole (a `;` inside an open BEGIN … END block never ends a statement:
// MySQL / MariaDB routines, triggers and events, SQLite triggers, PostgreSQL BEGIN ATOMIC, T-SQL blocks) and the MySQL
// client command `DELIMITER x` is honoured; SQL Server: a `GO` line ends the statement, and a module (CREATE / ALTER
// PROCEDURE, FUNCTION, TRIGGER) runs to the next GO line or the end (CONTRACT.md "0.7.0 — compound statements"; the same rules as
// crates/datatrip-core/src/script_split.rs, shared corpus scripts/fixtures/split-corpus.txt).
// v0.22: with `blankLines` (the console's options, `splitOptionsFor`), a run of blank lines also separates two
// statements when the text after it clearly starts a new statement and the text before it is complete (CONTRACT.md
// "v0.22 — blank lines separate statements"). The rules only ever decline to split when in doubt.

export interface Statement {
  /** Trimmed statement text (without the terminating `;`). */
  text: string;
  /** Offset of the first character of `text` in the source (a leading comment counts). */
  start: number;
  /** Offset just past the last character of `text`. */
  end: number;
  /** Offset just past the terminating `;` (equals `end` when there is none). */
  endWithTerminator: number;
  /** v0.20: offset of the first token that is not a comment (where the editor's run ▶ goes). */
  contentStart: number;
  /** v0.20: ended by a `;` (false for a last statement without one, and v0.22 for one ended by blank lines). */
  terminated: boolean;
  /**
   * v0.22 (for `resplitStatements`): the text before this offset decided the statement and the boundary after it
   * (`endWithTerminator` for a `;`; past the first token(s) of the next statement for blank lines; length + 1 for the
   * last statement).
   */
  decidedBy: number;
  /**
   * (for `resplitStatements`): scanner state carried past this statement's terminator — 0.7.0: the active MySQL
   * client `DELIMITER` when it isn't `;` ("" = neutral; always for blank-line boundaries). Open BEGIN … END blocks
   * never cross a boundary: a `;` inside one doesn't end the statement.
   */
  carry: string;
}

/** v0.22: dialect of the blank-line rules (statement keywords, BEGIN blocks, GO, DELIMITER). */
export type SplitDialect = "postgres" | "mysql" | "sqlite" | "mssql";

export interface SplitOptions {
  /** Treat [..] as a quoted identifier (SQL Server, SQLite). Default true. */
  brackets?: boolean;
  /** v0.22: `]]` inside [..] is an escaped `]` (SQL Server; SQLite's [names] have no escape). Default true. */
  bracketEscapes?: boolean;
  /** Recognise PostgreSQL $tag$ ... $tag$ bodies. Default true. */
  dollarQuotes?: boolean;
  /** Treat backslash as an escape inside '...' strings (MySQL). Default false. */
  backslashEscapes?: boolean;
  /** v0.20: `#` starts a line comment (MySQL). Default false. */
  hashComments?: boolean;
  /**
   * v0.22: `--` starts a comment only when whitespace / a control character / the end of the text follows it
   * (MySQL, MariaDB: `SELECT 5--1` is 5 minus -1). Default false.
   */
  dashCommentSpace?: boolean;
  /** v0.22: block comments nest (`/* a /* b *\/ still comment *\/`: PostgreSQL, SQL Server; not MySQL, SQLite). Default true. */
  nestedComments?: boolean;
  /** v0.22: blank lines separate statements when the text after them clearly starts one (console). Default false. */
  blankLines?: boolean;
  /** v0.22: dialect for the blank-line rules; absent = generic (the most conservative rules). */
  dialect?: SplitDialect;
}

const isIdentChar = (c: string): boolean => /[A-Za-z0-9_$\u0080-￿]/.test(c);
const isSpace = (c: string): boolean => c === " " || c === "\n" || c === "\t" || c === "\r" || /\s/.test(c);
const isDigit = (c: string): boolean => c >= "0" && c <= "9";
/** isIdentChar && !isSpace, by char code (the hot loop of words). */
const isWordCode = (c: number): boolean =>
  (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95 || c === 36 || (c >= 0x80 && !isSpace(String.fromCharCode(c)));

// ---------------------------------------------------------------- v0.22: blank-line rules (keyword tables)

const words = (s: string): Set<string> => new Set(s.split(/\s+/).filter(Boolean));

/** Keywords that start a statement after blank lines, per dialect (anything else never splits). */
const COMMON_START = "SELECT WITH INSERT UPDATE DELETE CREATE ALTER DROP VALUES BEGIN COMMIT ROLLBACK SAVEPOINT RELEASE EXPLAIN";
const START: Record<SplitDialect | "generic", Set<string>> = {
  postgres: words(
    `${COMMON_START} MERGE TRUNCATE GRANT REVOKE COMMENT ANALYZE VACUUM SET SHOW START CALL EXECUTE PREPARE DEALLOCATE
     DECLARE COPY LOCK REINDEX CLUSTER REFRESH LISTEN NOTIFY UNLISTEN RESET DISCARD CHECKPOINT DO`,
  ),
  mysql: words(
    `${COMMON_START} REPLACE TRUNCATE GRANT REVOKE DESCRIBE ANALYZE OPTIMIZE SET SHOW USE START CALL EXECUTE PREPARE
     DEALLOCATE DECLARE LOCK UNLOCK DELIMITER`,
  ),
  sqlite: words(`${COMMON_START} REPLACE ANALYZE VACUUM PRAGMA ATTACH DETACH REINDEX`),
  mssql: words(
    `${COMMON_START} MERGE TRUNCATE GRANT REVOKE DENY SET USE SAVE EXEC EXECUTE DECLARE PRINT RAISERROR THROW DBCC
     WAITFOR IF WHILE`,
  ),
  generic: words(`${COMMON_START} TRUNCATE GRANT REVOKE SET`),
};

/** A statement whose last token is one of these continues after blank lines. */
const CONT_WORDS = words(
  `UNION INTERSECT EXCEPT MINUS ALL DISTINCT AS AND OR NOT XOR ON USING JOIN INNER LEFT RIGHT FULL OUTER CROSS NATURAL
   LATERAL APPLY STRAIGHT_JOIN FROM WHERE SET SELECT INTO VALUES VALUE BY THEN ELSE WHEN IN IS LIKE ILIKE BETWEEN
   RETURNING WITH RECURSIVE TABLE OVER PARTITION WINDOW LIMIT OFFSET HAVING GROUP ORDER CASE FOR EACH OF AFTER BEFORE
   INSTEAD DO ANY SOME EXISTS ESCAPE SIMILAR REGEXP RLIKE GLOB MATCH AT COLLATE INTERVAL TOP NULLS CHARACTER TO ADD
   MODIFY CHANGE RENAME CONSTRAINT REFERENCES PRIMARY UNIQUE CREATE ALTER TRUNCATE GRANT REVOKE DENY INSERT REPLACE
   MERGE DELETE EXPLAIN COPY DECLARE CURSOR CALL EXEC EXECUTE DESCRIBE SHOW USE LOCK COMMENT PRAGMA ATTACH DETACH
   REFRESH PREPARE DEALLOCATE RELEASE BULK IF ELSIF ELSEIF WHILE RETURN RETURNS DIV MOD TEMP TEMPORARY MATERIALIZED
   VIEW FETCH FILTER WITHIN OUTPUT DISTINCTROW`,
);

/** What ALTER / DROP must be followed by to start a statement (else it is an action: DROP COLUMN, ALTER c TYPE…). */
const OBJECT_KINDS = words(
  `TABLE VIEW INDEX SEQUENCE SCHEMA DATABASE FUNCTION PROCEDURE PROC TRIGGER TYPE USER ROLE DOMAIN EXTENSION
   MATERIALIZED SERVER EVENT LOGIN COLLATION CONVERSION AGGREGATE OPERATOR POLICY PUBLICATION SUBSCRIPTION RULE
   STATISTICS TABLESPACE TEXT LANGUAGE OWNED TEMPORARY SYNONYM ASSEMBLY CERTIFICATE CREDENTIAL ACCESS CAST TRANSFORM
   PACKAGE`,
);
/** CREATE / ALTER of these never split: their body may be bare statements (MySQL, T-SQL, PostgreSQL rules). */
const ROUTINE_KINDS = words("TRIGGER FUNCTION PROCEDURE PROC EVENT RULE PACKAGE");
/** Heads whose statement runs on into a body (T-SQL / MySQL control flow, MERGE): never split. */
const NO_SPLIT_HEADS = words("MERGE IF WHILE ELSE ELSEIF ELSIF LOOP REPEAT");
/** The statement under a WITH's CTE list. */
const MAIN_VERBS = words("SELECT INSERT UPDATE DELETE MERGE VALUES TABLE");
/** What EXPLAIN explains. */
const EXPLAINABLE = words("SELECT WITH INSERT UPDATE DELETE MERGE VALUES TABLE EXECUTE CREATE DECLARE REPLACE");
/** What completes `INSERT INTO t [(…)]`. */
const INSERT_BODY = words("VALUES VALUE SELECT WITH TABLE SET EXEC EXECUTE");
/** `INSERT INTO t (SELECT …)`: a parenthesized body. */
const PAREN_BODY = words("SELECT WITH VALUES TABLE");
/** After these heads a SET continues the statement (UPDATE … SET, MySQL INSERT … SET, ALTER … SET, MERGE). */
const SET_HEADS = words("UPDATE INSERT REPLACE MERGE ALTER CREATE");
/** MySQL: CREATE TABLE t [(…)] [AS] query — these continue a CREATE TABLE even after its column list. */
const MYSQL_CTAS = words("SELECT WITH VALUES TABLE REPLACE");
/** BEGIN followed by these is a transaction, not a block. */
const TXN_WORDS = words("TRANSACTION TRAN WORK DEFERRED IMMEDIATE EXCLUSIVE ISOLATION READ DISTRIBUTED DIALOG CONVERSATION");
/** END followed by these does not close a BEGIN / CASE we counted. */
const END_NOT_CLOSER = words("IF LOOP WHILE REPEAT FOR CONVERSATION");
/** MySQL: a word after END that is not a label (END BEGIN / END END / END CASE …). */
const NOT_LABEL = words("BEGIN END CASE");
/** SQL Server modules: their body runs to the end of the batch (the next GO line). */
const MS_MODULES = words("PROC PROCEDURE FUNCTION TRIGGER");
/** Block stack entries: an open BEGIN … END block / an open CASE … END. */
const B = 1;
const C = 0;
/** `WITH <x> AS`: x is not a CTE name. */
const WITH_NOT_NAME = words("ORDINALITY TIME NO CHECK GRANT ROLLUP TIES CUBE LOCAL CASCADED HOLD DATA");

/** Token kinds: word (keyword or bare name), name (quoted name, or a word after `.`), str (string / dollar body), num, punct. */
type Kind = "w" | "name" | "str" | "num" | "p";
interface Tok {
  kind: Kind;
  /** Upper-cased word (kind "w"), the character (kind "p"), else "". */
  up: string;
  end: number;
}

/**
 * Scans `sql` from `from` (offset 0, or a boundary of an earlier split: just past a `;` with that statement's
 * `carry`, or the start of a statement that followed blank lines with carry 0) and calls `emit` for every statement
 * with the offset where the scan of the next one begins; `emit` returning false stops the scan.
 */
function scan(
  sql: string,
  from: number,
  carryIn: string,
  opts: SplitOptions,
  emit: (s: Statement, next: number) => boolean,
): void {
  const brackets = opts.brackets !== false;
  const dollar = opts.dollarQuotes !== false;
  const backslash = opts.backslashEscapes === true;
  const hash = opts.hashComments === true;
  const bracketEsc = opts.bracketEscapes !== false;
  const dashSpace = opts.dashCommentSpace === true;
  const nested = opts.nestedComments !== false;
  const smart = opts.blankLines === true;
  const dialect = opts.dialect;
  /** 0.7.0: token analysis (blocks, DELIMITER) — with a dialect or the blank-line rules. */
  const track = smart || dialect !== undefined;
  const startSet = START[dialect ?? "generic"];
  const n = sql.length;
  let i = from;
  let start = -1; // first non-whitespace char of the current statement
  let content = -1; // first non-comment token of the current statement (-1: none yet)
  let stop = false;
  /** Furthest char examined + 1 (n + 1: the end of the text was). */
  let look = from;

  // ---- token state (track only). Carried past a boundary: an active MySQL client DELIMITER (≠ `;`).
  let delimiter = carryIn === "" ? ";" : carryIn;
  /** Open BEGIN … END blocks (B) and CASE … END (C) of this statement, innermost last. */
  const stack: number[] = [];
  let blocks = 0; // B entries in `stack`: a `;` inside one is part of the statement
  let paren = 0;
  let head = ""; // first keyword of the statement ("?" when it starts otherwise; the explained / main one later)
  let pend = false; // the head is incomplete (WITH before its main query, INSERT before its body, …)
  let noSplit = false; // never split this statement (routines, control flow, MERGE, ALTER DEFAULT PRIVILEGES)
  let routine = false;
  let kind = 0; // CREATE / ALTER object: 0 not yet, 1 table, 2 view, 3 other, 4 table with its query / LIKE
  let sawUpdate = false;
  let words = 0; // top-level words so far
  let lastKind: Kind | "" = "";
  let lastUp = "";
  let prevUp = ""; // the token before the last one: a word or punctuation ("" otherwise)
  let openTop = false; // the last token was a `(` that opened depth 1
  let beginPend = false; // a BEGIN waiting for the next token (block or transaction?)
  let beginColon = false; // that BEGIN followed a `label:`
  let endPend = false; // an END waiting for the next token (END IF / LOOP … don't close)
  let labelPend = false; // MySQL: `END label` — closes the block when the statement ends right after the label
  let msModule = false; // SQL Server: CREATE / ALTER PROCEDURE … — `;` never ends it (only GO or the end)
  let cand = -1; // a blank-line run after content: where it starts …
  let candB = -1; // … and the first non-whitespace after it

  const reset = (): void => {
    paren = 0;
    stack.length = 0;
    blocks = 0;
    labelPend = false;
    head = "";
    pend = false;
    noSplit = false;
    routine = false;
    kind = 0;
    sawUpdate = false;
    words = 0;
    lastKind = "";
    lastUp = "";
    prevUp = "";
    openTop = false;
    beginPend = false;
    endPend = false;
    msModule = false;
    cand = -1;
  };

  const push = (endExclusive: number, endWithTerm: number, terminated: boolean, decidedBy: number, next: number): void => {
    if (start >= 0 && content >= 0) {
      let e = endExclusive;
      while (e > start && isSpace(sql[e - 1])) e--;
      const carry = terminated && delimiter !== ";" ? delimiter : "";
      const s: Statement = { text: sql.slice(start, e), start, end: e, endWithTerminator: endWithTerm, contentStart: content, terminated, decidedBy, carry };
      if (!emit(s, next)) stop = true;
    }
    start = -1;
    content = -1;
  };

  const mark = (pos: number, isContent: boolean): void => {
    if (start < 0) start = pos;
    if (isContent && content < 0) content = pos;
  };

  /** End of the token at `p` (a content character) and its kind. */
  const readToken = (p: number): Tok => {
    const ch = sql[p];
    let end = p + 1;
    let kd: Kind = "p";
    let up = "";
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      // MySQL: backslash escapes in '...' and "..."; PostgreSQL: only in E'...' strings.
      const prev = p > 0 ? sql[p - 1] : "";
      const esc =
        (backslash && q !== "`") ||
        (dollar && q === "'" && (prev === "E" || prev === "e") && (p < 2 || !isIdentChar(sql[p - 2])));
      let j = p + 1;
      while (j < n) {
        const c = sql[j];
        if (esc && c === "\\") {
          j += 2;
          continue;
        }
        if (c === q) {
          if (sql[j + 1] === q) {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      end = j;
      kd = q === "'" ? "str" : "name";
    } else if (ch === "[" && brackets) {
      let j = p + 1;
      while (j < n) {
        if (sql[j] === "]") {
          if (bracketEsc && sql[j + 1] === "]") {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      end = j;
      kd = "name";
    } else {
      const m = ch === "$" && dollar && (p === 0 || !isIdentChar(sql[p - 1])) ? /^\$([A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/.exec(sql.slice(p, p + 80)) : null;
      if (m) {
        const tag = m[0];
        const close = sql.indexOf(tag, p + tag.length);
        end = close < 0 ? n : close + tag.length;
        kd = "str";
      } else if (isIdentChar(ch)) {
        // a word, a number (digits, letters, dots: 1.5e3, 0x1F) or a `$1` parameter
        const num = isDigit(ch) || ch === "$";
        const d0 = delimiter === ";" ? -1 : delimiter.charCodeAt(0);
        let j = p + 1;
        while (j < n) {
          const c = sql.charCodeAt(j);
          if (!(isWordCode(c) || (num && c === 46))) break;
          if (c === d0) {
            // a word ends where the MySQL client delimiter starts (`END$$`)
            if (j + delimiter.length > look) look = j + delimiter.length;
            if (sql.startsWith(delimiter, j)) break;
          }
          j++;
        }
        end = j;
        if (num) kd = "num";
        else {
          kd = "w";
          if (track) up = sql.slice(p, j).toUpperCase();
        }
      } else up = ch;
    }
    // the char at `end` was looked at to end a word / a doubled quote (n + 1: the end of the text)
    if (end + 1 > look) look = end + 1;
    return { kind: kd, up, end };
  };

  /** The next `count` tokens from `p` (whitespace and comments skipped; stops at a `;` or the end). */
  const peek = (p: number, count: number): Tok[] => {
    const out: Tok[] = [];
    let j = p;
    while (out.length < count) {
      while (j < n && isSpace(sql[j])) j++;
      if (j >= n) {
        look = n + 1;
        break;
      }
      const c = sql[j];
      const d = j + 1 < n ? sql[j + 1] : "";
      if (lineComment(j)) {
        while (j < n && sql[j] !== "\n") j++;
        continue;
      }
      if (c === "/" && d === "*") {
        j = skipBlockComment(j);
        continue;
      }
      if (c === ";") {
        if (j + 1 > look) look = j + 1;
        break;
      }
      const t = readToken(j);
      out.push(t);
      j = t.end;
    }
    return out;
  };

  /** A line comment starts at `p`: `--` (MySQL: only before whitespace / a control character / the end) or `#` (MySQL). */
  const lineComment = (p: number): boolean => {
    const c = sql[p];
    if (c === "#") return hash;
    if (c !== "-" || sql[p + 1] !== "-") return false;
    return !dashSpace || p + 2 >= n || sql.charCodeAt(p + 2) <= 32 || isSpace(sql[p + 2]);
  };

  /** End of the block comment at `p` (nested `/* … *\/` only where the dialect nests them). */
  const skipBlockComment = (p: number): number => {
    let depth = 1;
    let j = p + 2;
    while (j < n && depth > 0) {
      if (nested && sql[j] === "/" && sql[j + 1] === "*") {
        depth++;
        j += 2;
      } else if (sql[j] === "*" && sql[j + 1] === "/") {
        depth--;
        j += 2;
      } else j++;
    }
    return j;
  };

  const atLineStart = (p: number): boolean => {
    let j = p - 1;
    while (j >= 0 && (sql[j] === " " || sql[j] === "\t" || sql[j] === "\r")) j--;
    return j < 0 || sql[j] === "\n";
  };

  const popTo = (kind: number): void => {
    stack.pop();
    if (kind === B) blocks--;
  };

  /**
   * A pending BEGIN / END (and MySQL `END label`) decided by the token that follows it (null: the statement's
   * terminator — `;`, the client delimiter — or the end of the text).
   */
  const resolve = (t: Tok | null): void => {
    const w = t && t.kind === "w" ? t.up : "";
    const top = stack.length > 0 ? stack[stack.length - 1] : -1;
    if (labelPend) {
      labelPend = false;
      if (t === null && top === B) popTo(B);
    }
    if (beginPend) {
      beginPend = false;
      const txn = t === null || TXN_WORDS.has(w);
      let isBlock: boolean;
      if (dialect === "postgres") isBlock = w === "ATOMIC";
      else if (dialect === "mysql") isBlock = !txn && (routine || blocks > 0 || beginColon || w === "NOT");
      else if (dialect === "sqlite") isBlock = !txn && (routine || blocks > 0);
      else isBlock = !txn;
      if (isBlock) {
        stack.push(B);
        blocks++;
      }
    }
    if (endPend) {
      endPend = false;
      // END CASE closes a CASE; END IF / LOOP / … close nothing we counted; END closes the innermost CASE or BEGIN
      if (w === "CASE") {
        if (top === C) popTo(C);
      } else if (END_NOT_CLOSER.has(w)) {
        // nothing
      } else if (top === C) popTo(C);
      else if (top === B) {
        // END is not reserved in MySQL / SQLite (`SELECT start, end FROM t`): there it closes a block only right
        // before the terminator (MySQL: or `END label` + terminator); unclosed blocks keep the text together
        if (dialect === "sqlite") {
          if (t === null) popTo(B);
        } else if (dialect === "mysql") {
          if (t === null) popTo(B);
          else if ((t.kind === "w" && !NOT_LABEL.has(w)) || t.kind === "name") labelPend = true;
        } else popTo(B);
      }
    }
  };

  const initHead = (w: string): void => {
    head = w;
    pend = w === "WITH" || w === "INSERT" || w === "REPLACE" || w === "UPDATE" || w === "EXPLAIN";
    if (NO_SPLIT_HEADS.has(w)) noSplit = true;
    if (w === "UPDATE") sawUpdate = true;
  };

  /** A top-level word after the head. */
  const headWord = (w: string): void => {
    if (w === "UPDATE") sawUpdate = true;
    if (w === "WITH" && lastKind === "w" && (lastUp === "AS" || lastUp === "FOR") && !(head === "WITH" && pend)) {
      initHead(w); // CREATE … AS WITH …, PREPARE p AS WITH …, DECLARE c CURSOR FOR WITH …: a CTE list again
      return;
    }
    if (head === "WITH" && pend) {
      if (MAIN_VERBS.has(w)) initHead(w);
    } else if (head === "EXPLAIN" && pend) {
      if (EXPLAINABLE.has(w)) initHead(w);
    } else if ((head === "INSERT" || head === "REPLACE") && pend) {
      if (w === "WITH") initHead(w);
      else if (INSERT_BODY.has(w)) pend = false;
    } else if (head === "UPDATE" && pend) {
      if (w === "SET") pend = false;
    } else if (head === "CREATE" || head === "ALTER") {
      if (kind === 0) {
        if (head === "ALTER" && words === 2 && w === "DEFAULT") noSplit = true; // ALTER DEFAULT PRIVILEGES … GRANT
        if (ROUTINE_KINDS.has(w)) {
          routine = true;
          msModule = dialect === "mssql" && MS_MODULES.has(w);
          noSplit = true;
          kind = 3;
        } else if (w === "TABLE") {
          kind = 1;
          if (head === "CREATE") pend = true; // until its column list, AS or LIKE
        } else if (w === "VIEW") {
          kind = 2;
          if (head === "CREATE") pend = true; // until AS
        } else if (OBJECT_KINDS.has(w) && w !== "MATERIALIZED" && w !== "TEMPORARY") kind = 3;
      } else if (head === "CREATE" && kind === 1 && (w === "LIKE" || PAREN_BODY.has(w))) {
        kind = 4; // a table with its query (CREATE TABLE t [(…)] [AS] SELECT …) or LIKE: complete
        pend = false;
      } else if (pend && head === "CREATE" && w === "AS") pend = false;
    } else if (head === "DECLARE") {
      if (w === "CURSOR") pend = true;
      else if (w === "FOR") pend = false;
    }
  };

  /** Applies a content token to the current statement's state. */
  const apply = (t: Tok, p: number): void => {
    const first = lastKind === "";
    const dotted = lastKind === "p" && lastUp === ".";
    const top = paren === 0;
    let kd: Kind = t.kind;
    if (kd === "w" && dotted) kd = "name"; // schema.order: a name, not a keyword
    let opened = false;
    if (kd === "p") {
      if (t.up === "(") {
        paren++;
        opened = paren === 1;
        if (opened && pend && head === "CREATE" && kind === 1) pend = false; // CREATE TABLE t (…)
      } else if (t.up === ")") {
        if (paren > 0) paren--;
      }
      if (first) head = "?";
    } else if (kd === "w") {
      const w = t.up;
      if (w === "BEGIN") {
        beginPend = true;
        beginColon = lastKind === "p" && lastUp === ":";
      } else if (w === "END") endPend = true;
      else if (w === "CASE" && !(lastKind === "w" && lastUp === "END")) stack.push(C);
      if (top) {
        words++;
        if (first) initHead(w);
        else headWord(w);
      } else if (paren === 1 && openTop && pend && (head === "INSERT" || head === "REPLACE") && PAREN_BODY.has(w)) {
        pend = false; // INSERT INTO t (SELECT …)
      }
    } else {
      if (first) head = "?";
    }
    openTop = opened;
    prevUp = lastUp;
    lastKind = kd;
    lastUp = kd === "w" || kd === "p" ? t.up : "";
  };

  /** The statement so far ends in something that needs more (a comma, an operator, AND, UNION ALL, AS, …). */
  const continues = (): boolean => {
    if (lastKind === "p") {
      // `*` after RETURNING / SELECT / `.` / `,` is a wildcard (RETURNING *, t.*), else multiplication
      if (lastUp === "*") return !(prevUp === "." || prevUp === "," || prevUp === "(" || CONT_WORDS.has(prevUp));
      return !(lastUp === ")" || lastUp === "]" || lastUp === "}" || lastUp === "?");
    }
    if (lastKind !== "w") return false;
    if (lastUp === "VALUES" && prevUp === "DEFAULT") return false; // INSERT INTO t DEFAULT VALUES
    if (lastUp === "KEY") return prevUp === "DUPLICATE" || prevUp === "NO"; // ON DUPLICATE KEY | FOR NO KEY ↵ UPDATE
    if (lastUp === "TRY") return prevUp === "END"; // SQL Server: END TRY ↵ BEGIN CATCH
    if (lastUp === "ON" && (head === "SET" || head === "PRAGMA" || prevUp === "=")) return false; // SET NOCOUNT ON
    return CONT_WORDS.has(lastUp);
  };

  /**
   * MySQL: the word at `p` (`t`) is the client command `DELIMITER x` — first on its line, with an argument on that
   * line. Returns the end of the argument x (its first whitespace-separated token), or -1.
   */
  const delimiterCommand = (t: Tok, p: number): number => {
    if (dialect !== "mysql" || t.kind !== "w" || t.up !== "DELIMITER" || !atLineStart(p)) return -1;
    let j = t.end;
    while (j < n && (sql[j] === " " || sql[j] === "\t")) j++;
    let k = j;
    while (k < n && !isSpace(sql[k])) k++;
    if (k + 1 > look) look = k + 1;
    return k > j && j > t.end ? k : -1;
  };

  /** `t` (at `p`, the start of the text after blank lines) clearly starts a new statement. */
  const startsStatement = (t: Tok, p: number): boolean => {
    if (t.kind !== "w" || !startSet.has(t.up)) return false;
    const w = t.up;
    if (w === "DELIMITER") return delimiterCommand(t, p) >= 0;
    if (dialect === "mysql" && head === "CREATE" && kind === 1 && MYSQL_CTAS.has(w)) return false;
    switch (w) {
      case "WITH": {
        // WITH name AS / WITH name (cols) / WITH RECURSIVE — not WITH (NOLOCK), WITH TIME ZONE, WITH CHECK OPTION, …
        const [a, b] = peek(t.end, 2);
        if (!a) return false;
        if (a.kind === "w" && a.up === "RECURSIVE") return true;
        if (!((a.kind === "w" && !WITH_NOT_NAME.has(a.up)) || a.kind === "name")) return false;
        return !!b && ((b.kind === "w" && b.up === "AS") || (b.kind === "p" && b.up === "("));
      }
      case "SET":
        return !SET_HEADS.has(head) && !sawUpdate;
      case "DROP": {
        const [a] = peek(t.end, 1);
        return !!a && a.kind === "w" && OBJECT_KINDS.has(a.up);
      }
      case "ALTER": {
        const [a, b] = peek(t.end, 2);
        if (!a || a.kind !== "w") return false;
        if (a.up === "DEFAULT") return !!b && b.kind === "w" && b.up === "PRIVILEGES";
        return OBJECT_KINDS.has(a.up) || a.up === "SYSTEM" || a.up === "FOREIGN" || a.up === "LARGE";
      }
      case "REPLACE": {
        const [a] = peek(t.end, 1);
        return !!a && !(a.kind === "p" && a.up === "(");
      }
      case "START": {
        const [a] = peek(t.end, 1);
        return !!a && a.kind === "w" && a.up === "TRANSACTION";
      }
      case "SAVE": {
        const [a] = peek(t.end, 1);
        return !!a && a.kind === "w" && (a.up === "TRAN" || a.up === "TRANSACTION");
      }
      case "COMMENT": {
        const [a] = peek(t.end, 1);
        return !!a && a.kind === "w" && a.up === "ON";
      }
      case "USE": {
        const [a] = peek(t.end, 1);
        return !!a && !(a.kind === "w" && (a.up === "INDEX" || a.up === "KEY"));
      }
      case "LOCK": {
        const [a] = peek(t.end, 1);
        return !!a && !(a.kind === "w" && a.up === "IN");
      }
      case "IF": // SQL Server IF …, not DROP TABLE ↵ IF EXISTS / DROP COLUMN ↵ IF EXISTS
        return !(lastKind === "w" && (OBJECT_KINDS.has(lastUp) || lastUp === "COLUMN" || lastUp === "CONSTRAINT"));
      case "ANALYZE": // not VACUUM [FULL | FREEZE | VERBOSE] ↵ ANALYZE
        return !(lastKind === "w" && (lastUp === "VACUUM" || lastUp === "FREEZE" || lastUp === "VERBOSE"));
      case "DO": {
        // PostgreSQL DO $$ … $$ / DO LANGUAGE x — not ON CONFLICT … DO UPDATE, DO INSTEAD
        const [a] = peek(t.end, 1);
        return !!a && (a.kind === "str" || (a.kind === "w" && a.up === "LANGUAGE"));
      }
    }
    return true;
  };

  while (i < n && !stop) {
    const ch = sql[i];
    const next = i + 1 < n ? sql[i + 1] : "";

    if (delimiter !== ";") {
      // MySQL client delimiter (`DELIMITER $$`): it always ends the statement, `;` is ordinary text
      if (i + delimiter.length > look) look = i + delimiter.length;
      if (sql.startsWith(delimiter, i)) {
        resolve(null);
        const e = i + delimiter.length;
        push(i, e, true, look, e);
        reset();
        i = e;
        continue;
      }
    } else if (ch === ";") {
      if (track) resolve(null);
      if (blocks === 0 && !msModule) {
        if (i + 1 > look) look = i + 1;
        push(i, i + 1, true, Math.max(i + 1, look), i + 1);
        if (track) reset();
        i++;
        continue;
      }
      // inside a BEGIN … END block / a SQL Server module: the `;` is part of the statement (a token below)
    }
    if (isSpace(ch)) {
      let j = i;
      let lines = 0;
      while (j < n && isSpace(sql[j])) {
        if (sql[j] === "\n") lines++;
        j++;
      }
      if (smart && lines >= 2 && content >= 0 && cand < 0) {
        cand = i;
        candB = j;
      }
      i = j;
      continue;
    }
    // line comment (`#` too in MySQL)
    if (lineComment(i)) {
      mark(i, false);
      while (i < n && sql[i] !== "\n") i++;
      continue;
    }
    // block comment (nested in PostgreSQL and SQL Server)
    if (ch === "/" && next === "*") {
      mark(i, false);
      i = skipBlockComment(i);
      continue;
    }
    const t = readToken(i);
    if (dialect === "mssql" && t.kind === "w" && t.up === "GO" && atLineStart(i)) {
      // SQL Server `GO` / `GO n` alone on its line: ends the statement (batch), part of none
      let eol = sql.indexOf("\n", t.end);
      if (eol < 0) eol = n;
      const rest = sql.slice(t.end, eol);
      if (eol + 1 > look) look = eol + 1;
      if (rest === "" || (isSpace(rest[0]) && /^[0-9]*$/.test(rest.trim()))) {
        resolve(null);
        push(i, eol, true, look, eol);
        reset();
        i = eol;
        continue;
      }
    }
    if (track) {
      resolve(t);
      if (cand >= 0) {
        const split = paren === 0 && stack.length === 0 && delimiter === ";" && !noSplit && !pend && !continues() && startsStatement(t, i);
        if (split) {
          push(cand, cand, false, look, candB);
          if (stop) break;
          reset();
          start = candB;
        }
        cand = -1;
      }
      if (content < 0) {
        const k = delimiterCommand(t, i);
        if (k >= 0) {
          // `DELIMITER x`: a client command, part of no statement (nor are the comments before it); the rest of
          // its line is ignored
          let j = t.end;
          while (sql[j] === " " || sql[j] === "\t") j++;
          delimiter = sql.slice(j, k);
          let e = k;
          while (e < n && sql[e] !== "\n") e++;
          if (e + 1 > look) look = e + 1;
          start = -1;
          i = e;
          continue;
        }
      }
      mark(i, true);
      apply(t, i);
    } else mark(i, true);
    i = t.end;
  }
  if (!stop) {
    look = n + 1;
    push(n, n, false, n + 1, n);
  }
}

export function splitStatements(sql: string, opts: SplitOptions = {}): Statement[] {
  const out: Statement[] = [];
  scan(sql, 0, "", opts, (s) => {
    out.push(s);
    return true;
  });
  return out;
}

/** One edit, as one span: [fromA, toA) of the old text became [fromB, toB) of the new one (same prefix: fromA = fromB). */
export interface SplitChange {
  fromA: number;
  toA: number;
  fromB: number;
  toB: number;
}

/**
 * v0.20: `splitStatements(sql, opts)` after an edit, re-scanning only what the edit can affect. v0.22: statements
 * whose text and following boundary were decided before the change (`decidedBy`) are kept; the scan restarts at the
 * boundary after the last of them (past its `;` with its `carry`, or at the start of the statement after blank lines)
 * and stops as soon as it reaches, after the change, a boundary that (shifted back) was one of `prev`'s with the same
 * state — the rest is the same text in the same state. `prev` must be the split of the old text with the same options.
 */
export function resplitStatements(prev: Statement[], sql: string, ch: SplitChange, opts: SplitOptions = {}): Statement[] {
  const delta = ch.toB - ch.toA;
  /** Where the scan after prev[k] begins (-1: none — the last statement without a `;`). */
  const boundary = (k: number): number => (prev[k].terminated ? prev[k].endWithTerminator : k + 1 < prev.length ? prev[k + 1].start : -1);
  const stateAfter = (k: number): string => (prev[k].terminated ? prev[k].carry : "");
  // keep: statements decided by the text before the change (statements before the change, then walk back)
  let keep = 0;
  {
    let lo = 0;
    let hi = prev.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (prev[mid].start < ch.fromA) lo = mid + 1;
      else hi = mid;
    }
    keep = lo;
    while (keep > 0 && (prev[keep - 1].decidedBy > ch.fromA || boundary(keep - 1) < 0)) keep--;
  }
  const out = prev.slice(0, keep);
  const resume = keep > 0 ? boundary(keep - 1) : 0;
  const carryIn = keep > 0 ? stateAfter(keep - 1) : "";
  /** The old statement whose boundary is at old offset `oldPos` with state `state`, or -1. */
  const findOld = (oldPos: number, state: string): number => {
    let lo = keep;
    let hi = prev.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const b = boundary(mid);
      if (b >= 0 && b < oldPos) lo = mid + 1;
      else hi = mid;
    }
    return lo < prev.length && boundary(lo) === oldPos && stateAfter(lo) === state ? lo : -1;
  };
  let synced = -1;
  scan(sql, resume, carryIn, opts, (s, next) => {
    out.push(s);
    if (next >= ch.toB && (s.terminated || next < sql.length)) {
      const k = findOld(next - delta, s.terminated ? s.carry : "");
      if (k >= 0) {
        synced = k;
        return false;
      }
    }
    return true;
  });
  if (synced >= 0) {
    for (let k = synced + 1; k < prev.length; k++) {
      const p = prev[k];
      out.push({
        text: p.text,
        start: p.start + delta,
        end: p.end + delta,
        endWithTerminator: p.endWithTerminator + delta,
        contentStart: p.contentStart + delta,
        terminated: p.terminated,
        decidedBy: p.decidedBy + delta,
        carry: p.carry,
      });
    }
  }
  return out;
}

/**
 * Statement under the cursor: the one containing `pos` (terminator included); in a gap (blank lines or comments
 * between statements, after a `;`), the closest preceding statement, else the following one.
 */
export function statementAt(sql: string, pos: number, opts: SplitOptions = {}): Statement | null {
  const all = splitStatements(sql, opts);
  if (all.length === 0) return null;
  let prev: Statement | null = null;
  for (const s of all) {
    if (pos >= s.start && pos <= s.endWithTerminator) return s;
    if (s.endWithTerminator < pos) prev = s;
    else return prev ?? s;
  }
  return prev;
}
