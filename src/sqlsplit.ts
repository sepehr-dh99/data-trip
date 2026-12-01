// SQL statement splitter: splits on `;` while respecting quotes, comments and dollar-quoted bodies.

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
  /** v0.20: ended by a `;` (false only for a last statement without one). */
  terminated: boolean;
}

export interface SplitOptions {
  /** Treat [..] as a quoted identifier (SQL Server, SQLite). Default true. */
  brackets?: boolean;
  /** Recognise PostgreSQL $tag$ ... $tag$ bodies. Default true. */
  dollarQuotes?: boolean;
  /** Treat backslash as an escape inside '...' strings (MySQL). Default false. */
  backslashEscapes?: boolean;
  /** v0.20: `#` starts a line comment (MySQL). Default false. */
  hashComments?: boolean;
}

const isIdentChar = (c: string): boolean => /[A-Za-z0-9_$\u0080-\uffff]/.test(c);
const isSpace = (c: string): boolean => c === " " || c === "\n" || c === "\t" || c === "\r" || /\s/.test(c);

/**
 * Scans `sql` from `from` (offset 0, or just past a top-level `;`: the scanner is in its neutral state there) and
 * calls `emit` for every statement; `emit` returning false stops the scan.
 */
function scan(sql: string, from: number, opts: SplitOptions, emit: (s: Statement) => boolean): void {
  const brackets = opts.brackets !== false;
  const dollar = opts.dollarQuotes !== false;
  const backslash = opts.backslashEscapes === true;
  const hash = opts.hashComments === true;
  const n = sql.length;
  let i = from;
  let start = -1; // first non-whitespace char of the current statement
  let content = -1; // first non-comment token of the current statement (-1: none yet)
  let stop = false;

  const push = (endExclusive: number, endWithTerm: number, terminated: boolean): void => {
    if (start >= 0 && content >= 0) {
      let e = endExclusive;
      while (e > start && isSpace(sql[e - 1])) e--;
      if (!emit({ text: sql.slice(start, e), start, end: e, endWithTerminator: endWithTerm, contentStart: content, terminated })) stop = true;
    }
    start = -1;
    content = -1;
  };

  const mark = (pos: number, isContent: boolean): void => {
    if (start < 0) start = pos;
    if (isContent && content < 0) content = pos;
  };

  while (i < n && !stop) {
    const ch = sql[i];
    const next = i + 1 < n ? sql[i + 1] : "";

    if (ch === ";") {
      push(i, i + 1, true);
      i++;
      continue;
    }
    if (isSpace(ch)) {
      i++;
      continue;
    }
    // line comment (`#` too in MySQL)
    if ((ch === "-" && next === "-") || (ch === "#" && hash)) {
      mark(i, false);
      while (i < n && sql[i] !== "\n") i++;
      continue;
    }
    // block comment (nesting allowed, as in PostgreSQL)
    if (ch === "/" && next === "*") {
      mark(i, false);
      let depth = 1;
      i += 2;
      while (i < n && depth > 0) {
        if (sql[i] === "/" && sql[i + 1] === "*") {
          depth++;
          i += 2;
        } else if (sql[i] === "*" && sql[i + 1] === "/") {
          depth--;
          i += 2;
        } else i++;
      }
      continue;
    }
    mark(i, true);
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch;
      // MySQL: backslash escapes in '...' and "..."; PostgreSQL: only in E'...' strings.
      const prev = i > 0 ? sql[i - 1] : "";
      const esc =
        (backslash && q !== "`") ||
        (dollar && q === "'" && (prev === "E" || prev === "e") && (i < 2 || !isIdentChar(sql[i - 2])));
      i++;
      while (i < n) {
        const c = sql[i];
        if (esc && c === "\\") {
          i += 2;
          continue;
        }
        if (c === q) {
          if (sql[i + 1] === q) {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "[" && brackets) {
      i++;
      while (i < n) {
        if (sql[i] === "]") {
          if (sql[i + 1] === "]") {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "$" && dollar && (i === 0 || !isIdentChar(sql[i - 1]))) {
      const m = /^\$([A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/.exec(sql.slice(i, i + 80));
      if (m) {
        const tag = m[0];
        const close = sql.indexOf(tag, i + tag.length);
        i = close < 0 ? n : close + tag.length;
        continue;
      }
    }
    i++;
  }
  if (!stop) push(n, n, false);
}

export function splitStatements(sql: string, opts: SplitOptions = {}): Statement[] {
  const out: Statement[] = [];
  scan(sql, 0, opts, (s) => {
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
 * v0.20: `splitStatements(sql, opts)` after an edit, re-scanning only what the edit can affect: statements ended by a
 * `;` before the change are kept, the scan restarts after the last of them and stops as soon as it ends a statement
 * at a `;` that, shifted back, ended one of `prev` after the change (the rest is the same text in the same state).
 * `prev` must be the split of the old text with the same options.
 */
export function resplitStatements(prev: Statement[], sql: string, ch: SplitChange, opts: SplitOptions = {}): Statement[] {
  const delta = ch.toB - ch.toA;
  // keep: statements whose terminator lies before the change
  let keep = 0;
  {
    let lo = 0;
    let hi = prev.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (prev[mid].endWithTerminator <= ch.fromA) lo = mid + 1;
      else hi = mid;
    }
    keep = lo;
    while (keep > 0 && !prev[keep - 1].terminated) keep--;
  }
  const out = prev.slice(0, keep);
  const resume = keep > 0 ? prev[keep - 1].endWithTerminator : 0;
  // old statements after the change, by the end of their terminator (old offsets)
  const findOld = (oldEnd: number): number => {
    let lo = keep;
    let hi = prev.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (prev[mid].endWithTerminator < oldEnd) lo = mid + 1;
      else hi = mid;
    }
    return lo < prev.length && prev[lo].endWithTerminator === oldEnd && prev[lo].terminated ? lo : -1;
  };
  let synced = -1;
  scan(sql, resume, opts, (s) => {
    out.push(s);
    if (s.terminated && s.endWithTerminator >= ch.toB) {
      const k = findOld(s.endWithTerminator - delta);
      if (k >= 0 && prev[k].endWithTerminator >= ch.toA) {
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
      });
    }
  }
  return out;
}


/**
 * Statement under the cursor: the one containing `pos` (terminator included); in a gap, the
 * closest preceding statement, else the following one.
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
