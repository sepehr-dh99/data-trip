//! Normalized-query fingerprints of the query history (v0.24, board AC): runs of "the same query" with other
//! literal values compare against each other (slow-run regressions, My slow queries). Pure, std only:
//! `rustc --edition 2021 --test src/query_fingerprint.rs`.
//!
//! Rules (dialect-agnostic, conservative: two texts get the same fingerprint only when they differ in literal
//! values, letter case, whitespace, comments or the length of an IN / VALUES list):
//! * comments (`--` to the end of the line, `/* … */`, nested) and whitespace are dropped; tokens are joined by
//!   one space (none after `(` / before `)` `,` / around `.`); a trailing `;` is dropped;
//! * literals become `?`: '…' strings (with `E` / `N` / `X` / `B` / `U&` prefixes), `$tag$…$tag$` bodies, numbers
//!   (with a sign that follows an operator, `(` or `,`), TRUE / FALSE; parameters too (`$1`, `?`,
//!   `:name`, `@p0`, `?1`);
//! * words are lower-cased; quoted names ("…", `…`, […]) are kept exactly;
//! * `IN (?, ?, …)` becomes `in (?)`; `VALUES (…), (…)` keeps the first tuple when all tuples are alike;
//! * DataTrip's own paging wrapper (`SELECT * FROM (<q>) AS _dt_page …`) is replaced by `<q>`, so the pages of
//!   a result and the run itself are one query.

#[derive(Clone, Debug, PartialEq, Eq)]
enum Tok {
    Word(String),
    Quoted(String),
    Lit,
    Punct(String),
}

fn is_word_start(c: char) -> bool {
    c.is_alphabetic() || c == '_'
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '$'
}

/// Index just after a quoted run starting at `i` (the opening `q`), with `qq` doubling as the escape (and `\`
/// escaping the next character in PostgreSQL `E'…'` strings).
fn quoted_end(cs: &[char], i: usize, close: char, backslash: bool) -> usize {
    let mut j = i + 1;
    while j < cs.len() {
        if backslash && cs[j] == '\\' {
            j += 2;
            continue;
        }
        if cs[j] == close {
            if j + 1 < cs.len() && cs[j + 1] == close {
                j += 2;
                continue;
            }
            return j + 1;
        }
        j += 1;
    }
    cs.len()
}

/// `$tag$` opening at `i` → the tag's length, else None.
fn dollar_tag(cs: &[char], i: usize) -> Option<usize> {
    let mut j = i + 1;
    while j < cs.len() && (cs[j].is_alphanumeric() || cs[j] == '_') {
        if j == i + 1 && cs[j].is_ascii_digit() {
            return None;
        }
        j += 1;
    }
    if j < cs.len() && cs[j] == '$' {
        Some(j + 1 - i)
    } else {
        None
    }
}

fn lex(sql: &str) -> Vec<Tok> {
    let cs: Vec<char> = sql.chars().collect();
    let mut out: Vec<Tok> = Vec::new();
    let mut i = 0;
    while i < cs.len() {
        let c = cs[i];
        let next = cs.get(i + 1).copied();
        if c.is_whitespace() {
            i += 1;
        } else if c == '-' && next == Some('-') {
            while i < cs.len() && cs[i] != '\n' {
                i += 1;
            }
        } else if c == '/' && next == Some('*') {
            let mut depth = 0;
            while i < cs.len() {
                if cs[i] == '/' && cs.get(i + 1) == Some(&'*') {
                    depth += 1;
                    i += 2;
                } else if cs[i] == '*' && cs.get(i + 1) == Some(&'/') {
                    depth -= 1;
                    i += 2;
                    if depth == 0 {
                        break;
                    }
                } else {
                    i += 1;
                }
            }
        } else if c == '\'' {
            i = quoted_end(&cs, i, '\'', false);
            out.push(Tok::Lit);
        } else if c == '"' || c == '`' || c == '[' {
            let close = match c {
                '[' => ']',
                x => x,
            };
            let end = quoted_end(&cs, i, close, false);
            out.push(Tok::Quoted(cs[i..end].iter().collect()));
            i = end;
        } else if c == '$' {
            if let Some(n) = dollar_tag(&cs, i) {
                let tag: Vec<char> = cs[i..i + n].to_vec();
                let mut j = i + n;
                while j < cs.len() && !cs[j..].starts_with(&tag) {
                    j += 1;
                }
                i = (j + n).min(cs.len());
                out.push(Tok::Lit);
            } else if next.is_some_and(|d| d.is_ascii_digit()) {
                i += 1;
                while i < cs.len() && cs[i].is_ascii_digit() {
                    i += 1;
                }
                out.push(Tok::Lit);
            } else {
                out.push(Tok::Punct("$".into()));
                i += 1;
            }
        } else if c.is_ascii_digit() || (c == '.' && next.is_some_and(|d| d.is_ascii_digit())) {
            i += 1;
            if c == '0' && matches!(next, Some('x') | Some('X')) {
                i += 1;
                while i < cs.len() && cs[i].is_ascii_hexdigit() {
                    i += 1;
                }
            } else {
                while i < cs.len() && (cs[i].is_ascii_digit() || cs[i] == '.') {
                    i += 1;
                }
                if i < cs.len()
                    && (cs[i] == 'e' || cs[i] == 'E')
                    && cs
                        .get(i + 1)
                        .is_some_and(|d| d.is_ascii_digit() || *d == '+' || *d == '-')
                {
                    i += 2;
                    while i < cs.len() && cs[i].is_ascii_digit() {
                        i += 1;
                    }
                }
            }
            out.push(Tok::Lit);
        } else if (c == '?' || c == '@') && next.is_some_and(|d| is_word_char(d) && d != '$') {
            // ?1 (SQLite), @p0 / @name (SQL Server parameters and variables)
            i += 1;
            while i < cs.len() && is_word_char(cs[i]) {
                i += 1;
            }
            out.push(Tok::Lit);
        } else if c == '?' {
            i += 1;
            out.push(Tok::Lit);
        } else if c == ':'
            && next.is_some_and(is_word_start)
            && !matches!(out.last(), Some(Tok::Punct(p)) if p == ":")
            && !(i > 0 && cs[i - 1] == ':')
        {
            i += 1;
            while i < cs.len() && is_word_char(cs[i]) {
                i += 1;
            }
            out.push(Tok::Lit);
        } else if is_word_start(c) {
            let start = i;
            while i < cs.len() && is_word_char(cs[i]) {
                i += 1;
            }
            let w: String = cs[start..i].iter().collect::<String>().to_lowercase();
            if i < cs.len() && cs[i] == '\'' && matches!(w.as_str(), "e" | "n" | "x" | "b" | "u") {
                i = quoted_end(&cs, i, '\'', w == "e");
                out.push(Tok::Lit);
            } else if w == "u" && i + 1 < cs.len() && cs[i] == '&' && cs[i + 1] == '\'' {
                i = quoted_end(&cs, i + 1, '\'', false);
                out.push(Tok::Lit);
            } else if w == "true" || w == "false" {
                out.push(Tok::Lit);
            } else {
                out.push(Tok::Word(w));
            }
        } else {
            // Two-character operators stay together so `::` / `<=` / `||` read as one token.
            let two: String = cs[i..(i + 2).min(cs.len())].iter().collect();
            if matches!(
                two.as_str(),
                "::" | "<=" | ">=" | "<>" | "!=" | "||" | "->" | "=>" | ":="
            ) {
                out.push(Tok::Punct(two));
                i += 2;
            } else {
                out.push(Tok::Punct(c.to_string()));
                i += 1;
            }
        }
    }
    out
}

fn is_p(t: Option<&Tok>, s: &str) -> bool {
    matches!(t, Some(Tok::Punct(p)) if p == s)
}

fn is_w(t: Option<&Tok>, s: &str) -> bool {
    matches!(t, Some(Tok::Word(w)) if w == s)
}

/// A sign right before a literal is part of it when the token before the sign can't end an operand.
fn fold_signs(toks: Vec<Tok>) -> Vec<Tok> {
    let mut out: Vec<Tok> = Vec::with_capacity(toks.len());
    for t in toks {
        if t == Tok::Lit && (is_p(out.last(), "-") || is_p(out.last(), "+")) {
            let before = out.len().checked_sub(2).and_then(|k| out.get(k));
            let operand_end =
                matches!(before, Some(Tok::Quoted(_)) | Some(Tok::Lit)) || is_p(before, ")");
            let word_operand = matches!(before, Some(Tok::Word(_)));
            if !operand_end && !word_operand {
                out.pop();
            }
        }
        out.push(t);
    }
    out
}

/// Index of the `)` matching the `(` at `open`, if any.
fn close_of(t: &[Tok], open: usize) -> Option<usize> {
    let mut depth = 0usize;
    for (k, x) in t.iter().enumerate().skip(open) {
        if is_p(Some(x), "(") {
            depth += 1;
        } else if is_p(Some(x), ")") {
            depth -= 1;
            if depth == 0 {
                return Some(k);
            }
        }
    }
    None
}

/// `in (?, ?, …)` → `in (?)`; `values (…), (…)` with alike tuples → the first tuple.
fn fold_lists(t: Vec<Tok>) -> Vec<Tok> {
    let mut out: Vec<Tok> = Vec::with_capacity(t.len());
    let mut i = 0;
    while i < t.len() {
        let tok = &t[i];
        if is_w(Some(tok), "in") && is_p(t.get(i + 1), "(") {
            if let Some(end) = close_of(&t, i + 1) {
                let inner = &t[i + 2..end];
                let all_lits = !inner.is_empty()
                    && inner.iter().enumerate().all(|(k, x)| {
                        if k % 2 == 0 {
                            *x == Tok::Lit
                        } else {
                            is_p(Some(x), ",")
                        }
                    });
                if all_lits && inner.len() % 2 == 1 {
                    out.extend([
                        tok.clone(),
                        Tok::Punct("(".into()),
                        Tok::Lit,
                        Tok::Punct(")".into()),
                    ]);
                    i = end + 1;
                    continue;
                }
            }
        }
        if is_w(Some(tok), "values") && is_p(t.get(i + 1), "(") {
            if let Some(first_end) = close_of(&t, i + 1) {
                let first = &t[i + 1..=first_end];
                let mut j = first_end + 1;
                while is_p(t.get(j), ",") && t.get(j + 1..j + 1 + first.len()) == Some(first) {
                    j += 1 + first.len();
                }
                out.push(tok.clone());
                out.extend(first.iter().cloned());
                i = j;
                continue;
            }
        }
        out.push(tok.clone());
        i += 1;
    }
    out
}

/// DataTrip's paging wrapper around a statement → the statement's tokens.
fn unwrap_paging(t: Vec<Tok>) -> Vec<Tok> {
    let head = is_w(t.first(), "select")
        && is_p(t.get(1), "*")
        && is_w(t.get(2), "from")
        && is_p(t.get(3), "(");
    if head {
        if let Some(end) = close_of(&t, 3) {
            if is_w(t.get(end + 1), "as") && is_w(t.get(end + 2), "_dt_page") {
                return t[4..end].to_vec();
            }
        }
    }
    t
}

fn text(t: &Tok) -> &str {
    match t {
        Tok::Word(w) => w,
        Tok::Quoted(q) => q,
        Tok::Lit => "?",
        Tok::Punct(p) => p,
    }
}

/// The normalized text of a statement (see the module rules); equal for runs of the same query.
pub fn fingerprint(sql: &str) -> String {
    let mut t = fold_lists(fold_signs(lex(sql)));
    while is_p(t.last(), ";") {
        t.pop();
    }
    let t = unwrap_paging(t);
    let mut out = String::new();
    for (k, tok) in t.iter().enumerate() {
        let s = text(tok);
        if k > 0 {
            let prev = text(&t[k - 1]);
            let tight = prev == "(" || prev == "." || s == ")" || s == "," || s == "." || s == "::";
            let tight = tight || prev == "::";
            if !tight {
                out.push(' ');
            }
        }
        out.push_str(s);
    }
    out
}

#[cfg(test)]
#[path = "query_fingerprint_tests.rs"]
mod tests;
