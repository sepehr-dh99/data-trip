// A reference SQL tokenizer per dialect, written independently of src/ (docs/sql-safety-ts.md). The SQL
// tests use it to prove that what the UI generates tokenizes the way the server reads it: a substituted parameter is
// exactly one string / number literal, a value never leaks into code, comments and quoted names stay closed.
//
// It follows the servers' lexical rules (PostgreSQL with standard_conforming_strings = on; MySQL / MariaDB default
// sql_mode, i.e. backslash escapes on, "…" is a string; SQL Server QUOTED_IDENTIFIER ON; SQLite), only as far as the
// generated SQL needs: strings, quoted identifiers, comments, numbers, words, punctuation.

/** @typedef {{ t: "ws"|"comment"|"str"|"hex"|"ident"|"num"|"word"|"param"|"punct", text: string, from: number, to: number, prefix?: string, open?: boolean }} Tok */

const WORD = /[A-Za-z_\u0080-￿]/;
const WORDC = /[A-Za-z0-9_$\u0080-￿]/;

/**
 * @param {string} sql
 * @param {"postgres"|"mysql"|"mariadb"|"mssql"|"sqlite"} dialect
 * @returns {Tok[]}
 */
export function lexRef(sql, dialect) {
  const d = dialect === "mariadb" ? "mysql" : dialect;
  const out = [];
  const n = sql.length;
  let i = 0;
  const push = (t, from, to, extra = {}) => out.push({ t, text: sql.slice(from, to), from, to, ...extra });
  /** quoted run from `i` (the opening quote) with `close`; doubled close = escaped; `bs` = backslash escapes */
  const quoted = (open, close, bs) => {
    let k = open + 1;
    while (k < n) {
      if (bs && sql[k] === "\\") {
        k += 2;
        continue;
      }
      if (sql[k] === close) {
        if (sql[k + 1] === close && !(d === "sqlite" && close === "]")) {
          k += 2;
          continue;
        }
        return { end: k + 1, open: false };
      }
      k++;
    }
    return { end: n, open: true };
  };
  while (i < n) {
    const c = sql[i];
    const nx = sql[i + 1] ?? "";
    if (/\s/.test(c)) {
      let k = i;
      while (k < n && /\s/.test(sql[k])) k++;
      push("ws", i, k);
      i = k;
      continue;
    }
    if (c === "-" && nx === "-" && (d !== "mysql" || i + 2 >= n || /[\s\x00-\x1f]/.test(sql[i + 2]))) {
      let k = sql.indexOf("\n", i);
      if (k < 0) k = n;
      push("comment", i, k);
      i = k;
      continue;
    }
    if (d === "mysql" && c === "#") {
      let k = sql.indexOf("\n", i);
      if (k < 0) k = n;
      push("comment", i, k);
      i = k;
      continue;
    }
    if (c === "/" && nx === "*") {
      const nest = d === "postgres" || d === "mssql";
      let depth = 1;
      let k = i + 2;
      while (k < n && depth > 0) {
        if (nest && sql[k] === "/" && sql[k + 1] === "*") {
          depth++;
          k += 2;
        } else if (sql[k] === "*" && sql[k + 1] === "/") {
          depth--;
          k += 2;
        } else k++;
      }
      push("comment", i, k, { open: depth > 0 });
      i = k;
      continue;
    }
    // prefixed strings: E'…' (PG, backslash escapes), N'…' (MSSQL / MySQL / PG), X'…' (hex), B'…', U&'…'
    const prevWord = i > 0 && WORDC.test(sql[i - 1]);
    if (!prevWord && /[EeNnXxBb]/.test(c) && nx === "'") {
      const p = c.toUpperCase();
      const bs = (p === "E" && d === "postgres") || (p === "N" && d === "mysql");
      const q = quoted(i + 1, "'", bs);
      push(p === "X" && (d === "mysql" || d === "sqlite") ? "hex" : "str", i, q.end, { prefix: p, open: q.open });
      i = q.end;
      continue;
    }
    if (c === "'") {
      const q = quoted(i, "'", d === "mysql");
      push("str", i, q.end, { prefix: "", open: q.open });
      i = q.end;
      continue;
    }
    if (c === '"') {
      const q = quoted(i, '"', d === "mysql");
      push(d === "mysql" ? "str" : "ident", i, q.end, { prefix: "", open: q.open });
      i = q.end;
      continue;
    }
    if (c === "`" && (d === "mysql" || d === "sqlite")) {
      const q = quoted(i, "`", false);
      push("ident", i, q.end, { open: q.open });
      i = q.end;
      continue;
    }
    if (c === "[" && (d === "mssql" || d === "sqlite")) {
      const q = quoted(i, "]", false);
      push("ident", i, q.end, { open: q.open });
      i = q.end;
      continue;
    }
    if (c === "$" && d === "postgres" && !prevWord) {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 80));
      if (m) {
        const e = sql.indexOf(m[0], i + m[0].length);
        const end = e < 0 ? n : e + m[0].length;
        push("str", i, end, { prefix: "$", open: e < 0 });
        i = end;
        continue;
      }
      const p = /^\$\d+/.exec(sql.slice(i));
      if (p) {
        push("param", i, i + p[0].length);
        i += p[0].length;
        continue;
      }
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(nx))) {
      const m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(sql.slice(i));
      push("num", i, i + m[0].length);
      i += m[0].length;
      continue;
    }
    if (WORD.test(c)) {
      let k = i + 1;
      while (k < n && WORDC.test(sql[k])) k++;
      push("word", i, k);
      i = k;
      continue;
    }
    if ((c === "?" && d !== "postgres") || (c === ":" && /[A-Za-z_]/.test(nx) && sql[i - 1] !== ":")) {
      let k = i + 1;
      while (k < n && /[A-Za-z0-9_]/.test(sql[k])) k++;
      push("param", i, k);
      i = k;
      continue;
    }
    push("punct", i, i + 1);
    i++;
  }
  return out;
}

/** Tokens without whitespace and comments. */
export function significant(toks) {
  return toks.filter((t) => t.t !== "ws" && t.t !== "comment");
}

const SIMPLE_ESC = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", Z: "\x1a", 0: "\0" };

/**
 * The value of a string literal token as the server reads it.
 * @param {Tok} tok
 * @param {string} dialect
 */
export function decodeString(tok, dialect) {
  const d = dialect === "mariadb" ? "mysql" : dialect;
  const body = tok.text.slice(tok.prefix ? 2 : 1, -1);
  const bs = d === "mysql" ? tok.prefix !== "X" : tok.prefix === "E" && d === "postgres";
  let out = "";
  for (let k = 0; k < body.length; k++) {
    const ch = body[k];
    if (bs && ch === "\\") {
      const e = body[k + 1];
      k++;
      if (d === "mysql" && (e === "%" || e === "_")) out += "\\" + e;
      else out += SIMPLE_ESC[e] ?? e;
      continue;
    }
    if (ch === "'" && body[k + 1] === "'") {
      out += "'";
      k++;
      continue;
    }
    out += ch;
  }
  return out;
}

/** The bytes of a hex literal token (`X'…'`) read as UTF-8. */
export function decodeHex(tok) {
  const hex = tok.text.slice(2, -1);
  const bytes = new Uint8Array(hex.length / 2);
  for (let k = 0; k < bytes.length; k++) bytes[k] = parseInt(hex.slice(k * 2, k * 2 + 2), 16);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/**
 * The value of a literal as written by the UI (`'…'`, `E'…'`, `N'…'`, `_utf8mb4 X'…'`): null when the text is not
 * exactly one literal (plus the MySQL charset introducer).
 */
export function literalValue(text, dialect) {
  const toks = lexRef(text, dialect);
  const sig = significant(toks);
  if (toks.some((t) => t.t === "comment" || t.open)) return null;
  if (sig.length === 1 && sig[0].t === "str" && sig[0].prefix !== "$") return decodeString(sig[0], dialect);
  if (sig.length === 2 && sig[0].t === "word" && /^_utf8mb4$/i.test(sig[0].text) && sig[1].t === "hex") return decodeHex(sig[1]);
  return null;
}
