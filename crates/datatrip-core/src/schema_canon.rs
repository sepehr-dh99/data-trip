//! Schema compare (board AA): the canonical DDL — one clause per line, no alignment padding, so a side-by-side
//! diff only lights up real changes — and the lexical helpers the comparison and the migration script share
//! (identifier quoting, a small SQL lexer that knows each engine's strings / quoted names / comments, removing
//! or replacing a schema qualifier outside strings, the whitespace- and case-insensitive comparison key).
//! Pure and coverage-gated (docs/sql-safety.md): every identifier written here goes through [`ident`].

use crate::ddlgen::pg_ident;
use crate::schema_model::{
    Check, Column, Dialect, ForeignKey, Index, Key, Routine, Sequence, Table, Trigger, View,
};

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

/// SQLite keywords (sqlite.org/lang_keywords.html): written in double quotes as names.
const SQLITE_KEYWORDS: &[&str] = &[
    "abort",
    "action",
    "add",
    "after",
    "all",
    "alter",
    "always",
    "analyze",
    "and",
    "as",
    "asc",
    "attach",
    "autoincrement",
    "before",
    "begin",
    "between",
    "by",
    "cascade",
    "case",
    "cast",
    "check",
    "collate",
    "column",
    "commit",
    "conflict",
    "constraint",
    "create",
    "cross",
    "current",
    "current_date",
    "current_time",
    "current_timestamp",
    "database",
    "default",
    "deferrable",
    "deferred",
    "delete",
    "desc",
    "detach",
    "distinct",
    "do",
    "drop",
    "each",
    "else",
    "end",
    "escape",
    "except",
    "exclude",
    "exclusive",
    "exists",
    "explain",
    "fail",
    "filter",
    "first",
    "following",
    "for",
    "foreign",
    "from",
    "full",
    "generated",
    "glob",
    "group",
    "groups",
    "having",
    "if",
    "ignore",
    "immediate",
    "in",
    "index",
    "indexed",
    "initially",
    "inner",
    "insert",
    "instead",
    "intersect",
    "into",
    "is",
    "isnull",
    "join",
    "key",
    "last",
    "left",
    "like",
    "limit",
    "match",
    "materialized",
    "natural",
    "no",
    "not",
    "nothing",
    "notnull",
    "null",
    "nulls",
    "of",
    "offset",
    "on",
    "or",
    "order",
    "others",
    "outer",
    "over",
    "partition",
    "plan",
    "pragma",
    "preceding",
    "primary",
    "query",
    "raise",
    "range",
    "recursive",
    "references",
    "regexp",
    "reindex",
    "release",
    "rename",
    "replace",
    "restrict",
    "returning",
    "right",
    "rollback",
    "row",
    "rows",
    "savepoint",
    "select",
    "set",
    "table",
    "temp",
    "temporary",
    "then",
    "ties",
    "to",
    "transaction",
    "trigger",
    "unbounded",
    "union",
    "unique",
    "update",
    "using",
    "vacuum",
    "values",
    "view",
    "virtual",
    "when",
    "where",
    "window",
    "with",
    "without",
];

fn simple_lower(name: &str) -> bool {
    let mut cs = name.chars();
    matches!(cs.next(), Some(c) if c.is_ascii_lowercase() || c == '_')
        && cs.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}

/// An identifier as the engine needs it: PostgreSQL / SQLite bare when simple lower-case and not a keyword
/// (else `"…"`), MySQL always `` `…` ``, SQL Server always `[…]`.
pub fn ident(d: Dialect, name: &str) -> String {
    match d {
        Dialect::Postgres => pg_ident(name),
        Dialect::Mysql => format!("`{}`", name.replace('`', "``")),
        Dialect::Mssql => format!("[{}]", name.replace(']', "]]")),
        Dialect::Sqlite => {
            if simple_lower(name) && !SQLITE_KEYWORDS.contains(&name) {
                name.to_string()
            } else {
                format!("\"{}\"", name.replace('"', "\"\""))
            }
        }
    }
}

/// `schema.name` when a schema is given, else the quoted name.
pub fn qname(d: Dialect, schema: Option<&str>, name: &str) -> String {
    match schema {
        Some(s) => format!("{}.{}", ident(d, s), ident(d, name)),
        None => ident(d, name),
    }
}

/// A string literal (MySQL doubles backslashes too; SQL Server `N'…'`).
pub fn string_lit(d: Dialect, s: &str) -> String {
    match d {
        Dialect::Mysql => format!("'{}'", s.replace('\\', "\\\\").replace('\'', "''")),
        Dialect::Mssql => format!("N'{}'", s.replace('\'', "''")),
        _ => format!("'{}'", s.replace('\'', "''")),
    }
}

// ---------------------------------------------------------------------------
// Lexer
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Word,
    /// Quoted identifier (`"…"`, `` `…` ``, `[…]`).
    Ident,
    Str,
    Num,
    Punct,
    Space,
    Comment,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Tok<'a> {
    pub kind: Kind,
    pub text: &'a str,
}

fn quoted_end(b: &[u8], open: usize, close: u8, backslash: bool, doubling: bool) -> usize {
    let mut j = open + 1;
    while j < b.len() {
        let c = b[j];
        if backslash && c == b'\\' {
            j += 2;
            continue;
        }
        if c == close {
            if doubling && b.get(j + 1) == Some(&close) {
                j += 2;
                continue;
            }
            return j + 1;
        }
        j += 1;
    }
    b.len()
}

/// `$tag$` at `i` (PostgreSQL): the tag's length.
fn dollar_tag(b: &[u8], i: usize) -> Option<usize> {
    let mut j = i + 1;
    while j < b.len() {
        let c = b[j];
        if c == b'$' {
            return Some(j + 1 - i);
        }
        let ok = c.is_ascii_alphabetic() || c == b'_' || (j > i + 1 && c.is_ascii_digit());
        if !ok {
            return None;
        }
        j += 1;
    }
    None
}

fn word_byte(d: Dialect, c: u8, first: bool) -> bool {
    c.is_ascii_alphabetic()
        || c == b'_'
        || c >= 0x80
        || (!first && (c.is_ascii_digit() || c == b'$'))
        || (d == Dialect::Mssql && (c == b'@' || c == b'#'))
}

/// Tokens of `sql` (whitespace and comments included, so the texts concatenate back to `sql`).
pub fn lex(d: Dialect, sql: &str) -> Vec<Tok<'_>> {
    let b = sql.as_bytes();
    let n = b.len();
    let mut out = Vec::new();
    let mut i = 0;
    while i < n {
        let c = b[i];
        let next = b.get(i + 1).copied();
        let start = i;
        let kind = if c.is_ascii_whitespace() {
            while i < n && b[i].is_ascii_whitespace() {
                i += 1;
            }
            Kind::Space
        } else if (c == b'-' && next == Some(b'-')) || (c == b'#' && d == Dialect::Mysql) {
            while i < n && b[i] != b'\n' {
                i += 1;
            }
            Kind::Comment
        } else if c == b'/' && next == Some(b'*') {
            let nested = matches!(d, Dialect::Postgres | Dialect::Mssql);
            let mut depth = 0usize;
            while i < n {
                if b[i] == b'/' && b.get(i + 1) == Some(&b'*') && (nested || depth == 0) {
                    depth += 1;
                    i += 2;
                } else if b[i] == b'*' && b.get(i + 1) == Some(&b'/') {
                    depth -= 1;
                    i += 2;
                    if depth == 0 {
                        break;
                    }
                } else {
                    i += 1;
                }
            }
            Kind::Comment
        } else if c == b'\'' {
            i = quoted_end(b, i, b'\'', d == Dialect::Mysql, true);
            Kind::Str
        } else if matches!(c, b'E' | b'e') && next == Some(b'\'') && d == Dialect::Postgres {
            i = quoted_end(b, i + 1, b'\'', true, true);
            Kind::Str
        } else if matches!(c, b'N' | b'n') && next == Some(b'\'') && d == Dialect::Mssql {
            i = quoted_end(b, i + 1, b'\'', false, true);
            Kind::Str
        } else if let Some(len) = (c == b'$' && d == Dialect::Postgres)
            .then(|| dollar_tag(b, i))
            .flatten()
        {
            let tag = &b[i..i + len];
            let mut j = i + len;
            i = n;
            while j + len <= n {
                if &b[j..j + len] == tag {
                    i = j + len;
                    break;
                }
                j += 1;
            }
            Kind::Str
        } else if c == b'"' {
            if d == Dialect::Mysql {
                i = quoted_end(b, i, b'"', true, true);
                Kind::Str
            } else {
                i = quoted_end(b, i, b'"', false, true);
                Kind::Ident
            }
        } else if c == b'`' && matches!(d, Dialect::Mysql | Dialect::Sqlite) {
            i = quoted_end(b, i, b'`', false, true);
            Kind::Ident
        } else if c == b'[' && matches!(d, Dialect::Mssql | Dialect::Sqlite) {
            i = quoted_end(b, i, b']', false, d == Dialect::Mssql);
            Kind::Ident
        } else if word_byte(d, c, true) {
            while i < n && word_byte(d, b[i], false) {
                i += 1;
            }
            Kind::Word
        } else if c.is_ascii_digit() {
            while i < n && (b[i].is_ascii_alphanumeric() || b[i] == b'.') {
                i += 1;
            }
            Kind::Num
        } else {
            i += 1;
            Kind::Punct
        };
        out.push(Tok {
            kind,
            text: &sql[start..i],
        });
    }
    out
}

/// The name a Word / Ident token stands for (quotes removed, doubled quotes undone).
pub fn ident_value(t: &Tok) -> String {
    if t.kind != Kind::Ident || t.text.len() < 2 {
        return t.text.to_string();
    }
    let open = t.text.as_bytes()[0];
    let inner = &t.text[1..t.text.len() - 1];
    match open {
        b'[' => inner.replace("]]", "]"),
        b'`' => inner.replace("``", "`"),
        _ => inner.replace("\"\"", "\""),
    }
}

/// Is the Word / Ident token the name `name`? PostgreSQL folds bare words to lower case; the other engines
/// compare names case-insensitively.
fn names(d: Dialect, t: &Tok, name: &str) -> bool {
    match t.kind {
        Kind::Word if d == Dialect::Postgres => t.text.to_lowercase() == name,
        Kind::Word => t.text.eq_ignore_ascii_case(name),
        Kind::Ident if d == Dialect::Postgres => ident_value(t) == name,
        Kind::Ident => ident_value(t).eq_ignore_ascii_case(name),
        _ => false,
    }
}

fn is_name(t: &Tok) -> bool {
    matches!(t.kind, Kind::Word | Kind::Ident)
}

/// PostgreSQL `'schema.name'::regclass` (pg_get_expr writes sequences that way): the literal's text with the
/// schema replaced (`to` = None removes it); None when the literal names another schema.
fn regclass_literal(text: &str, from: &str, to: Option<&str>) -> Option<String> {
    let inner = text.strip_prefix('\'')?.strip_suffix('\'')?;
    let toks = lex(Dialect::Postgres, inner);
    let first = toks.first()?;
    if !(names(Dialect::Postgres, first, from) && toks.get(1)?.text == ".") {
        return None;
    }
    let rest: String = toks[2..].iter().map(|t| t.text).collect();
    let lead = to.map(|s| format!("{}.", pg_ident(s))).unwrap_or_default();
    Some(format!(
        "'{}'",
        format!("{}{}", lead, rest).replace('\'', "''")
    ))
}

/// Replaces the schema qualifier `from.` of names outside strings and comments by `to.` (None: removes it).
/// A name already qualified by something else (`db.from.x`) is left alone, as are other schemas.
pub fn requalify(d: Dialect, sql: &str, from: &str, to: Option<&str>) -> String {
    if to == Some(from) {
        return sql.to_string();
    }
    let toks = lex(d, sql);
    let mut out = String::with_capacity(sql.len());
    let mut i = 0;
    while i < toks.len() {
        let t = toks[i];
        let prev_dot = i > 0 && toks[i - 1].text == ".";
        let qualifies = is_name(&t)
            && !prev_dot
            && names(d, &t, from)
            && toks.get(i + 1).is_some_and(|x| x.text == ".")
            && toks.get(i + 2).is_some_and(is_name);
        if qualifies {
            if let Some(s) = to {
                out.push_str(&ident(d, s));
                out.push('.');
            }
            i += 2;
            continue;
        }
        let regclass = d == Dialect::Postgres
            && t.kind == Kind::Str
            && toks.get(i + 1).is_some_and(|x| x.text == ":")
            && toks.get(i + 2).is_some_and(|x| x.text == ":")
            && toks
                .get(i + 3)
                .is_some_and(|x| x.text.eq_ignore_ascii_case("regclass"));
        match regclass
            .then(|| regclass_literal(t.text, from, to))
            .flatten()
        {
            Some(lit) => out.push_str(&lit),
            None => out.push_str(t.text),
        }
        i += 1;
    }
    out
}

/// Comparison key: comments and whitespace dropped, bare words upper-cased, quoted names that are simple
/// written bare (PostgreSQL: only lower-case ones), one space between tokens.
pub fn norm(d: Dialect, sql: &str) -> String {
    let mut parts: Vec<String> = Vec::new();
    for t in lex(d, sql) {
        match t.kind {
            Kind::Space | Kind::Comment => {}
            Kind::Word => parts.push(t.text.to_uppercase()),
            Kind::Ident => {
                let v = ident_value(&t);
                let simple = !v.is_empty()
                    && v.chars()
                        .next()
                        .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
                    && v.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
                if simple && (d != Dialect::Postgres || simple_lower(&v)) {
                    parts.push(v.to_uppercase());
                } else {
                    parts.push(t.text.to_string());
                }
            }
            _ => parts.push(t.text.to_string()),
        }
    }
    parts.join(" ")
}

/// Whitespace runs outside strings collapsed to one space (a line break kept after a `--` comment), trimmed.
pub fn collapse(d: Dialect, sql: &str) -> String {
    let mut out = String::new();
    let mut after_line_comment = false;
    for t in lex(d, sql) {
        if t.kind == Kind::Space {
            out.push(if after_line_comment { '\n' } else { ' ' });
        } else {
            out.push_str(t.text);
        }
        after_line_comment = t.kind == Kind::Comment && !t.text.starts_with("/*");
    }
    out.trim().to_string()
}

/// Top-level comma-separated items of a parenthesised list's inside, trimmed.
pub fn split_items(d: Dialect, body: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut depth = 0i32;
    let mut cur = String::new();
    for t in lex(d, body) {
        if t.kind == Kind::Punct {
            match t.text {
                "(" => depth += 1,
                ")" => depth -= 1,
                "," if depth == 0 => {
                    out.push(cur.trim().to_string());
                    cur.clear();
                    continue;
                }
                _ => {}
            }
        }
        cur.push_str(t.text);
    }
    if !cur.trim().is_empty() {
        out.push(cur.trim().to_string());
    }
    out
}

/// Trailing `;` and whitespace removed.
pub fn strip_semicolon(s: &str) -> &str {
    let t = s.trim_end();
    t.strip_suffix(';').unwrap_or(t).trim_end()
}

/// The text with one `;` at the end.
pub fn terminated(s: &str) -> String {
    format!("{};", strip_semicolon(s))
}

/// Lines with trailing whitespace removed (blank leading / trailing lines dropped).
pub fn lines_of(s: &str) -> Vec<String> {
    let v: Vec<String> = s.lines().map(|l| l.trim_end().to_string()).collect();
    let first = v.iter().position(|l| !l.is_empty()).unwrap_or(v.len());
    let last = v
        .iter()
        .rposition(|l| !l.is_empty())
        .map_or(first, |p| p + 1);
    v[first..last].to_vec()
}

// ---------------------------------------------------------------------------
// SQLite CREATE TABLE text
// ---------------------------------------------------------------------------

/// A SQLite CREATE TABLE text taken apart: the name token's byte range, the items inside the parentheses and
/// what follows them (`WITHOUT ROWID`, `STRICT`).
#[derive(Debug, Clone, PartialEq)]
pub struct SqliteTable {
    pub name_start: usize,
    pub name_end: usize,
    pub items: Vec<String>,
    pub options: String,
}

/// Item kinds of a CREATE TABLE list that are table constraints (the others are column definitions).
pub fn is_table_constraint(item: &str) -> bool {
    let first = item
        .split(|c: char| c.is_whitespace() || c == '(')
        .next()
        .unwrap_or("")
        .to_ascii_uppercase();
    matches!(
        first.as_str(),
        "CONSTRAINT" | "PRIMARY" | "UNIQUE" | "CHECK" | "FOREIGN"
    )
}

pub fn sqlite_parse_table(sql: &str) -> Option<SqliteTable> {
    let d = Dialect::Sqlite;
    let toks = lex(d, sql);
    let mut pos = 0usize;
    let mut offsets = Vec::with_capacity(toks.len());
    for t in &toks {
        offsets.push(pos);
        pos += t.text.len();
    }
    let sig: Vec<usize> = (0..toks.len())
        .filter(|&i| !matches!(toks[i].kind, Kind::Space | Kind::Comment))
        .collect();
    // CREATE [TEMP] TABLE [IF NOT EXISTS] [schema.]name (
    let mut k = 0;
    let word = |k: usize, w: &str| {
        sig.get(k)
            .is_some_and(|&i| toks[i].kind == Kind::Word && toks[i].text.eq_ignore_ascii_case(w))
    };
    if !word(k, "CREATE") {
        return None;
    }
    k += 1;
    if word(k, "TEMP") || word(k, "TEMPORARY") {
        k += 1;
    }
    if !word(k, "TABLE") {
        return None;
    }
    k += 1;
    if word(k, "IF") && word(k + 1, "NOT") && word(k + 2, "EXISTS") {
        k += 3;
    }
    let name_start = offsets[*sig.get(k)?];
    if sig.get(k + 1).is_some_and(|&i| toks[i].text == ".") {
        k += 2;
    }
    let name_i = *sig.get(k)?;
    if !is_name(&toks[name_i]) {
        return None;
    }
    let name_end = offsets[name_i] + toks[name_i].text.len();
    let open = *sig.get(k + 1)?;
    if toks[open].text != "(" {
        return None;
    }
    let mut depth = 0;
    let mut close = None;
    for &i in &sig[k + 1..] {
        match toks[i].text {
            "(" => depth += 1,
            ")" => {
                depth -= 1;
                if depth == 0 {
                    close = Some(i);
                    break;
                }
            }
            _ => {}
        }
    }
    let close = close?;
    let body = &sql[offsets[open] + 1..offsets[close]];
    let options = collapse(d, strip_semicolon(&sql[offsets[close] + 1..]));
    Some(SqliteTable {
        name_start,
        name_end,
        items: split_items(d, body),
        options,
    })
}

/// The CREATE TABLE text with the table's (possibly qualified) name replaced by `new_name` (already quoted).
pub fn sqlite_rename_create(sql: &str, new_name: &str) -> Option<String> {
    let p = sqlite_parse_table(sql)?;
    Some(format!(
        "{}{}{}",
        &sql[..p.name_start],
        new_name,
        &sql[p.name_end..]
    ))
}

/// The column name an item of a CREATE TABLE list defines and the rest of its definition.
pub fn sqlite_column_item(item: &str) -> (String, String) {
    let toks = lex(Dialect::Sqlite, item);
    match toks.first() {
        Some(t) if is_name(t) => (ident_value(t), item[t.text.len()..].trim().to_string()),
        _ => (item.to_string(), String::new()),
    }
}

// ---------------------------------------------------------------------------
// SQL Server module texts (views, routines, triggers)
// ---------------------------------------------------------------------------

/// `CREATE [OR ALTER] <KIND> <name>` at the start of a module text: (KIND upper-cased, byte offset just past
/// the name). Leading comments / whitespace are skipped.
pub fn ms_module_head(def: &str) -> Option<(String, usize)> {
    let toks = lex(Dialect::Mssql, def);
    let mut pos = 0usize;
    let mut sig: Vec<(usize, Tok)> = Vec::new();
    for t in toks {
        if !matches!(t.kind, Kind::Space | Kind::Comment) {
            sig.push((pos, t));
        }
        pos += t.text.len();
    }
    let is = |k: usize, w: &str| {
        sig.get(k)
            .is_some_and(|(_, t)| t.kind == Kind::Word && t.text.eq_ignore_ascii_case(w))
    };
    if !is(0, "CREATE") {
        return None;
    }
    let mut k = 1;
    if is(k, "OR") && is(k + 1, "ALTER") {
        k += 2;
    }
    let kind = sig.get(k)?.1.text.to_ascii_uppercase();
    if !matches!(
        kind.as_str(),
        "VIEW" | "FUNCTION" | "PROC" | "PROCEDURE" | "TRIGGER"
    ) {
        return None;
    }
    k += 1;
    let mut end = None;
    while let Some((p, t)) = sig.get(k) {
        if !is_name(t) {
            break;
        }
        end = Some(p + t.text.len());
        if sig.get(k + 1).is_some_and(|(_, x)| x.text == ".") {
            k += 2;
        } else {
            break;
        }
    }
    let kind = if kind == "PROC" {
        "PROCEDURE".to_string()
    } else {
        kind
    };
    Some((kind, end?))
}

/// A SQL Server module text with its head rewritten to `<create> <KIND> [schema].[name]` and the rest's
/// `from` schema qualifiers replaced by `to` (None: removed). Texts that don't start like a module are
/// only requalified.
pub fn ms_module(
    def: &str,
    create: &str,
    schema: Option<&str>,
    name: &str,
    from: &str,
    to: Option<&str>,
) -> String {
    let d = Dialect::Mssql;
    match ms_module_head(def) {
        Some((kind, end)) => format!(
            "{} {} {}{}",
            create,
            kind,
            qname(d, schema, name),
            requalify(d, &def[end..], from, to)
        ),
        None => requalify(d, def, from, to),
    }
}

// ---------------------------------------------------------------------------
// Canonical DDL
// ---------------------------------------------------------------------------

/// How one side's objects are written.
#[derive(Debug, Clone, Copy)]
pub struct Canon<'a> {
    pub dialect: Dialect,
    /// The side's own schema (its qualifiers are dropped from expressions and bodies).
    pub schema: &'a str,
    /// Schema to qualify table names with (both sides have the same schema name), else unqualified.
    pub qualify: Option<&'a str>,
    pub ignore_names: bool,
    pub ignore_collation: bool,
}

impl Canon<'_> {
    fn q(&self, name: &str) -> String {
        qname(self.dialect, self.qualify, name)
    }

    fn id(&self, name: &str) -> String {
        ident(self.dialect, name)
    }

    /// Server text with the own schema's qualifiers removed.
    pub fn local(&self, sql: &str) -> String {
        requalify(self.dialect, sql, self.schema, None)
    }

    /// `CONSTRAINT name ` unless names are ignored or the engine named it.
    fn named(&self, name: &str, auto: bool) -> String {
        if self.ignore_names || auto || name.is_empty() {
            String::new()
        } else {
            format!("CONSTRAINT {} ", self.id(name))
        }
    }

    fn col_list(&self, cols: &[String], suffixes: &[String]) -> String {
        cols.iter()
            .enumerate()
            .map(|(i, c)| {
                let name = if c.starts_with('(') {
                    c.clone()
                } else {
                    self.id(c)
                };
                format!(
                    "{}{}",
                    name,
                    suffixes.get(i).map(String::as_str).unwrap_or("")
                )
            })
            .collect::<Vec<_>>()
            .join(", ")
    }

    fn ref_name(&self, schema: &str, table: &str) -> String {
        if schema == self.schema || schema.is_empty() {
            self.q(table)
        } else {
            qname(self.dialect, Some(schema), table)
        }
    }

    /// One column definition (after the name).
    pub fn column_def(&self, c: &Column) -> String {
        let d = self.dialect;
        if d == Dialect::Sqlite {
            return collapse(d, c.definition.as_deref().unwrap_or(&c.type_name));
        }
        let mut s = c.type_name.clone();
        let coll = c.collation.as_ref().filter(|_| !self.ignore_collation);
        if d == Dialect::Mssql {
            if let Some(g) = &c.generated {
                return format!(
                    "AS {}{}",
                    self.local(g),
                    if c.generated_stored { " PERSISTED" } else { "" }
                );
            }
            if let Some(x) = coll {
                s.push_str(&format!(" COLLATE {}", x));
            }
            if let Some(idn) = &c.identity {
                s.push_str(&format!(" IDENTITY({})", idn));
            }
            s.push_str(if c.nullable { " NULL" } else { " NOT NULL" });
            if let Some(df) = &c.default {
                s.push_str(&format!(" DEFAULT {}", self.local(df)));
            }
            return s;
        }
        if let Some(x) = coll {
            let name = if d == Dialect::Postgres {
                pg_ident(x)
            } else {
                x.clone()
            };
            s.push_str(&format!(" COLLATE {}", name));
        }
        if d == Dialect::Mysql {
            if let Some(g) = &c.generated {
                s.push_str(&format!(
                    " GENERATED ALWAYS AS ({}) {}",
                    self.local(g),
                    if c.generated_stored {
                        "STORED"
                    } else {
                        "VIRTUAL"
                    }
                ));
            }
            if !c.nullable {
                s.push_str(" NOT NULL");
            }
            if let Some(df) = &c.default {
                s.push_str(&format!(" DEFAULT {}", self.local(df)));
            }
            if let Some(u) = &c.on_update {
                s.push_str(&format!(" ON UPDATE {}", u));
            }
            if c.identity.is_some() {
                s.push_str(" AUTO_INCREMENT");
            }
            return s;
        }
        // PostgreSQL
        if let Some(idn) = &c.identity {
            return format!("{} GENERATED {} AS IDENTITY", s, idn);
        }
        if let Some(g) = &c.generated {
            return format!("{} GENERATED ALWAYS AS ({}) STORED", s, self.local(g));
        }
        if !c.nullable {
            s.push_str(" NOT NULL");
        }
        if let Some(df) = &c.default {
            s.push_str(&format!(" DEFAULT {}", self.local(df)));
        }
        s
    }

    pub fn column_line(&self, c: &Column) -> String {
        format!("{} {}", self.id(&c.name), self.column_def(c))
    }

    pub fn primary_key(&self, k: &Key) -> String {
        if self.dialect == Dialect::Mysql {
            return format!("PRIMARY KEY ({})", self.col_list(&k.columns, &k.suffixes));
        }
        format!(
            "{}PRIMARY KEY{} ({})",
            self.named(&k.name, k.auto_name),
            self.clustering(k),
            self.col_list(&k.columns, &k.suffixes)
        )
    }

    fn clustering(&self, k: &Key) -> String {
        k.clustering
            .as_ref()
            .map(|c| format!(" {}", c))
            .unwrap_or_default()
    }

    pub fn unique(&self, k: &Key) -> String {
        if self.dialect == Dialect::Mysql {
            let name = if self.ignore_names {
                String::new()
            } else {
                format!("{} ", self.id(&k.name))
            };
            return format!(
                "UNIQUE KEY {}({})",
                name,
                self.col_list(&k.columns, &k.suffixes)
            );
        }
        format!(
            "{}UNIQUE{} ({})",
            self.named(&k.name, k.auto_name),
            self.clustering(k),
            self.col_list(&k.columns, &k.suffixes)
        )
    }

    pub fn check(&self, c: &Check) -> String {
        let e = self.local(&c.expression);
        let body = match self.dialect {
            Dialect::Postgres => e,
            Dialect::Mssql => format!("CHECK {}", e),
            _ => format!("CHECK ({})", e),
        };
        format!("{}{}", self.named(&c.name, c.auto_name), body)
    }

    /// FOREIGN KEY clause lines (first line carries the CONSTRAINT name when shown).
    pub fn foreign_key(&self, f: &ForeignKey) -> Vec<String> {
        let mut out = Vec::new();
        let named = self.named(&f.name, f.auto_name);
        let refs = format!(
            "FOREIGN KEY ({}) REFERENCES {} ({})",
            self.col_list(&f.columns, &[]),
            self.ref_name(&f.ref_schema, &f.ref_table),
            self.col_list(&f.ref_columns, &[])
        );
        if named.is_empty() {
            out.push(refs);
        } else {
            out.push(named.trim_end().to_string());
            out.push(format!("    {}", refs));
        }
        let pad = if named.is_empty() { "" } else { "    " };
        if f.on_delete != "NO ACTION" {
            out.push(format!("{}ON DELETE {}", pad, f.on_delete));
        }
        if f.on_update != "NO ACTION" {
            out.push(format!("{}ON UPDATE {}", pad, f.on_update));
        }
        if !f.deferrable.is_empty() {
            out.push(format!("{}{}", pad, f.deferrable));
        }
        out
    }

    /// The CREATE INDEX statement (one line, no `;`).
    pub fn index(&self, table: &str, x: &Index) -> String {
        let d = self.dialect;
        match d {
            Dialect::Postgres | Dialect::Sqlite => {
                let def = if d == Dialect::Sqlite {
                    collapse(d, strip_semicolon(&x.definition))
                } else {
                    self.local(strip_semicolon(&x.definition))
                };
                if self.ignore_names {
                    drop_index_name(d, &def)
                } else {
                    def
                }
            }
            Dialect::Mysql => {
                let kind = match x.method.as_deref() {
                    Some(m) => format!("{} ", m),
                    None if x.unique => "UNIQUE ".to_string(),
                    None => String::new(),
                };
                let name = if self.ignore_names {
                    String::new()
                } else {
                    format!("{} ", self.id(&x.name))
                };
                format!(
                    "CREATE {}INDEX {}ON {} ({})",
                    kind,
                    name,
                    self.q(table),
                    self.col_list(&x.columns, &x.suffixes)
                )
            }
            Dialect::Mssql => {
                let name = if self.ignore_names {
                    String::new()
                } else {
                    format!("{} ", self.id(&x.name))
                };
                let mut s = format!(
                    "CREATE {}{}INDEX {}ON {} ({})",
                    if x.unique { "UNIQUE " } else { "" },
                    x.method
                        .as_ref()
                        .map(|m| format!("{} ", m))
                        .unwrap_or_default(),
                    name,
                    self.q(table),
                    self.col_list(&x.columns, &x.suffixes)
                );
                if !x.include.is_empty() {
                    s.push_str(&format!(" INCLUDE ({})", self.col_list(&x.include, &[])));
                }
                if let Some(f) = &x.filter {
                    s.push_str(&format!(" WHERE {}", self.local(f)));
                }
                s
            }
        }
    }

    /// Body lines of a table (columns then constraints), in `order` when given (columns not in it last).
    pub fn table_body(&self, t: &Table, order: Option<&[String]>) -> Vec<String> {
        let mut cols: Vec<&Column> = t.columns.iter().collect();
        if let Some(o) = order {
            let pos = |c: &Column| o.iter().position(|n| n == &c.name).unwrap_or(usize::MAX);
            cols.sort_by_key(|c| pos(c));
        }
        let mut items: Vec<Vec<String>> = cols.iter().map(|c| vec![self.column_line(c)]).collect();
        if self.dialect == Dialect::Sqlite {
            let mut extra: Vec<String> =
                t.items.iter().map(|i| collapse(self.dialect, i)).collect();
            extra.sort_by_key(|i| norm(self.dialect, i));
            items.extend(extra.into_iter().map(|i| vec![i]));
        } else {
            if let Some(pk) = &t.primary_key {
                items.push(vec![self.primary_key(pk)]);
            }
            let mut u: Vec<String> = t.uniques.iter().map(|k| self.unique(k)).collect();
            u.sort();
            let mut c: Vec<String> = t.checks.iter().map(|k| self.check(k)).collect();
            c.sort();
            items.extend(u.into_iter().map(|x| vec![x]));
            items.extend(c.into_iter().map(|x| vec![x]));
            let mut f: Vec<Vec<String>> =
                t.foreign_keys.iter().map(|k| self.foreign_key(k)).collect();
            f.sort();
            items.extend(f);
        }
        let n = items.len();
        let mut out = Vec::new();
        for (i, item) in items.into_iter().enumerate() {
            let last_line = item.len() - 1;
            for (j, line) in item.into_iter().enumerate() {
                let comma = if j == last_line && i + 1 < n { "," } else { "" };
                out.push(format!("    {}{}", line, comma));
            }
        }
        out
    }

    pub fn table_options(&self, t: &Table) -> String {
        let opts: Vec<&String> = t
            .options
            .iter()
            .filter(|o| !(self.ignore_collation && o.starts_with("COLLATE=")))
            .collect();
        opts.iter()
            .map(|o| format!(" {}", o))
            .collect::<Vec<_>>()
            .join("")
    }

    /// The whole canonical CREATE TABLE plus its indexes, as lines.
    pub fn table_lines(&self, t: &Table, order: Option<&[String]>) -> Vec<String> {
        let mut out = vec![format!("CREATE TABLE {} (", self.q(&t.name))];
        out.extend(self.table_body(t, order));
        out.push(format!("){};", self.table_options(t)));
        let mut idx: Vec<String> = t.indexes.iter().map(|x| self.index(&t.name, x)).collect();
        idx.sort();
        for x in idx {
            out.extend(break_on(&x, " ON "));
        }
        out
    }

    pub fn view_lines(&self, v: &View) -> Vec<String> {
        let d = self.dialect;
        match d {
            Dialect::Postgres | Dialect::Mysql => {
                let mut out = vec![format!(
                    "CREATE {}VIEW {} AS",
                    if v.materialized { "MATERIALIZED " } else { "" },
                    self.q(&v.name)
                )];
                let body = self.local(strip_semicolon(&v.definition));
                let mut body_lines = lines_of(&body);
                let suffix: String = v.options.iter().map(|o| format!(" {}", o)).collect();
                if let Some(last) = body_lines.last_mut() {
                    last.push_str(&suffix);
                    last.push(';');
                }
                out.extend(body_lines);
                out
            }
            Dialect::Mssql => lines_of(&terminated(&ms_module(
                &v.definition,
                "CREATE",
                self.qualify,
                &v.name,
                self.schema,
                None,
            ))),
            Dialect::Sqlite => lines_of(&terminated(&v.definition)),
        }
    }

    pub fn routine_lines(&self, r: &Routine) -> Vec<String> {
        match self.dialect {
            Dialect::Mssql => lines_of(&terminated(&ms_module(
                &r.definition,
                "CREATE",
                self.qualify,
                &r.name,
                self.schema,
                None,
            ))),
            _ => lines_of(&self.local(&r.definition)),
        }
    }

    pub fn sequence_lines(&self, s: &Sequence) -> Vec<String> {
        let mut out = vec![format!("CREATE SEQUENCE {}", self.q(&s.name))];
        out.push(format!("    AS {}", s.data_type));
        out.push(format!("    START WITH {}", s.start));
        out.push(format!("    INCREMENT BY {}", s.increment));
        out.push(format!("    MINVALUE {}", s.min));
        out.push(format!("    MAXVALUE {}", s.max));
        if !s.cache.is_empty() {
            out.push(if s.cache == "0" {
                "    NO CACHE".to_string()
            } else {
                format!("    CACHE {}", s.cache)
            });
        }
        out.push(format!("    {}CYCLE;", if s.cycle { "" } else { "NO " }));
        out
    }

    pub fn trigger_lines(&self, g: &Trigger) -> Vec<String> {
        match self.dialect {
            Dialect::Mssql => lines_of(&terminated(&ms_module(
                &g.definition,
                "CREATE",
                self.qualify,
                &g.name,
                self.schema,
                None,
            ))),
            Dialect::Sqlite => lines_of(&terminated(&g.definition)),
            _ => lines_of(&terminated(&self.local(&g.definition))),
        }
    }
}

/// `CREATE INDEX name ON …` → `CREATE INDEX ON …` (the name dropped; names are ignored).
pub fn drop_index_name(d: Dialect, def: &str) -> String {
    let toks = lex(d, def);
    let words = ["CONCURRENTLY", "IF", "NOT", "EXISTS"];
    let mut seen_index = false;
    let mut drop_at = None;
    for (i, t) in toks.iter().enumerate() {
        if t.kind == Kind::Word && t.text.eq_ignore_ascii_case("INDEX") && !seen_index {
            seen_index = true;
            continue;
        }
        if !seen_index || matches!(t.kind, Kind::Space | Kind::Comment) {
            continue;
        }
        if t.kind == Kind::Word && words.iter().any(|w| t.text.eq_ignore_ascii_case(w)) {
            continue;
        }
        if is_name(t) && !t.text.eq_ignore_ascii_case("ON") {
            drop_at = Some(i);
        }
        break;
    }
    toks.iter()
        .enumerate()
        .filter(|(i, _)| match drop_at {
            Some(k) => *i != k && !(*i == k + 1 && toks[*i].kind == Kind::Space),
            None => true,
        })
        .map(|(_, t)| t.text)
        .collect()
}

/// A one-line statement split before its first `sep` (display only): `CREATE INDEX x` / `    ON t …;`.
fn break_on(stmt: &str, sep: &str) -> Vec<String> {
    match stmt.find(sep) {
        Some(p) => vec![stmt[..p].to_string(), format!("    {};", &stmt[p + 1..])],
        None => vec![format!("{};", stmt)],
    }
}

#[cfg(test)]
#[path = "schema_canon_tests.rs"]
mod tests;
