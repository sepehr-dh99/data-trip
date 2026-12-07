//! Statement guards, the pure part (see docs/sql-safety.md):
//!
//! * [`read_only_statement`]: may a statement run on a read-only session? Used for hosted read-only
//!   PostgreSQL / MySQL / SQL Server sessions and for desktop read-only SQL Server sessions (SQL Server has
//!   no read-only session setting). The statement is lexed with every plausible server lexing mode of the
//!   dialect (backslash escapes on / off, `"…"` as string or identifier, nested comments or not) and must be
//!   accepted under all of them, so a quote or comment the server reads differently cannot hide a write.
//! * [`sqlite_authorize`]: the decision of the hosted SQLite authorizer callback (`db::sqlite::isolate`).
//!
//! Std only: `rustc --edition 2021 --test src/sqlguard.rs`.

/// Lexing rules a guard applies (database engine family).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GuardDialect {
    Postgres,
    Mysql,
    Mssql,
    Sqlite,
}

/// Should the statement guard run for a session? Hosted read-only PostgreSQL / MySQL sessions (on top of the
/// server's read-only session setting) and every read-only SQL Server session (the only protection there).
/// SQLite read-only uses `PRAGMA query_only` (plus the hosted authorizer) instead.
pub fn statement_guard_applies(hosted: bool, read_only: bool, d: GuardDialect) -> bool {
    read_only
        && match d {
            GuardDialect::Postgres | GuardDialect::Mysql => hosted,
            GuardDialect::Mssql => true,
            GuardDialect::Sqlite => false,
        }
}

/// One lexing mode.
#[derive(Clone, Copy, Debug)]
struct Lex {
    /// `\` escapes the next character inside '…' (and "…" when that is a string).
    backslash: bool,
    /// `"…"` is a string literal (MySQL without ANSI_QUOTES, SQL Server with QUOTED_IDENTIFIER OFF).
    dquote_string: bool,
    /// `#` starts a line comment (MySQL).
    hash_comment: bool,
    /// `--` only starts a comment when followed by whitespace / a control character (MySQL).
    dash_space: bool,
    /// Block comments nest (PostgreSQL, SQL Server).
    nested: bool,
    /// `$tag$ … $tag$` strings and `E'…'` strings with backslash escapes (PostgreSQL).
    dollar: bool,
    /// `[…]` quotes an identifier (SQL Server, SQLite; `]]` escapes `]` only in SQL Server).
    brackets: bool,
    /// `@x` / `#x` / `@@x` are names (SQL Server variables and temp tables).
    at_names: bool,
}

/// Every lexing mode of a dialect; a statement must be read-only under each of them.
fn modes(d: GuardDialect) -> Vec<Lex> {
    let base = Lex {
        backslash: false,
        dquote_string: false,
        hash_comment: false,
        dash_space: false,
        nested: false,
        dollar: false,
        brackets: false,
        at_names: false,
    };
    let mut out = Vec::new();
    match d {
        GuardDialect::Postgres => {
            // standard_conforming_strings on (default) and off.
            for backslash in [false, true] {
                out.push(Lex {
                    backslash,
                    nested: true,
                    dollar: true,
                    ..base
                });
            }
        }
        GuardDialect::Mysql => {
            // NO_BACKSLASH_ESCAPES, ANSI_QUOTES and (old servers) nested comments.
            for backslash in [true, false] {
                for dquote_string in [true, false] {
                    for nested in [false, true] {
                        out.push(Lex {
                            backslash,
                            dquote_string,
                            nested,
                            hash_comment: true,
                            dash_space: true,
                            ..base
                        });
                    }
                }
            }
        }
        GuardDialect::Mssql => {
            // QUOTED_IDENTIFIER on (default) and off.
            for dquote_string in [false, true] {
                out.push(Lex {
                    dquote_string,
                    nested: true,
                    brackets: true,
                    at_names: true,
                    ..base
                });
            }
        }
        GuardDialect::Sqlite => {
            // SQLite reads "x" as a string when no such column exists.
            for dquote_string in [false, true] {
                out.push(Lex {
                    dquote_string,
                    brackets: true,
                    ..base
                });
            }
        }
    }
    out
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Kind {
    /// Unquoted word (upper-cased text).
    Word,
    /// Quoted identifier (upper-cased content).
    Name,
    /// String literal (content not kept).
    Str,
    /// Number (digits and dots only).
    Num,
    /// Any other single character.
    Punct,
}

#[derive(Clone, Debug)]
struct Token {
    kind: Kind,
    text: String,
    /// Directly follows the previous token (no whitespace / comment between).
    adjacent: bool,
}

fn is_word_start(c: char, l: &Lex) -> bool {
    c.is_alphabetic() || c == '_' || (l.at_names && (c == '@' || c == '#'))
}

fn is_word_char(c: char, l: &Lex) -> bool {
    c.is_alphanumeric() || c == '_' || c == '$' || (l.at_names && (c == '@' || c == '#'))
}

/// Length (in chars) of a `$tag$` opener at `i`, if any.
fn dollar_open(cs: &[char], i: usize) -> Option<usize> {
    let mut j = i + 1;
    while j < cs.len() {
        let c = cs[j];
        if c == '$' {
            return Some(j + 1 - i);
        }
        let ok = if j == i + 1 {
            c.is_alphabetic() || c == '_'
        } else {
            c.is_alphanumeric() || c == '_'
        };
        if !ok {
            return None;
        }
        j += 1;
    }
    None
}

/// End (exclusive) of a quoted run starting at `i` (the opening quote): `close` doubled is a literal close
/// (unless `!doubling`); with `backslash`, `\` escapes the next char. None when unterminated.
fn quoted_end(
    cs: &[char],
    i: usize,
    close: char,
    backslash: bool,
    doubling: bool,
) -> Option<usize> {
    let mut j = i + 1;
    while j < cs.len() {
        let c = cs[j];
        if backslash && c == '\\' {
            j += 2;
            continue;
        }
        if c == close {
            if doubling && j + 1 < cs.len() && cs[j + 1] == close {
                j += 2;
                continue;
            }
            return Some(j + 1);
        }
        j += 1;
    }
    None
}

/// Tokens without whitespace and comments. None: the text can't be classified safely (unterminated
/// string / comment / quoted name, MySQL executable comment, Unicode-escaped name).
fn lex(sql: &str, l: &Lex) -> Option<Vec<Token>> {
    let cs: Vec<char> = sql.chars().collect();
    let n = cs.len();
    let mut out: Vec<Token> = Vec::new();
    let mut adjacent = false;
    let mut i = 0;
    while i < n {
        let c = cs[i];
        let next = cs.get(i + 1).copied();
        if c.is_whitespace() {
            adjacent = false;
            i += 1;
            continue;
        }
        let dash_comment = c == '-'
            && next == Some('-')
            && (!l.dash_space
                || cs
                    .get(i + 2)
                    .is_none_or(|x| x.is_whitespace() || x.is_control()));
        if dash_comment || (c == '#' && l.hash_comment) {
            while i < n && cs[i] != '\n' {
                i += 1;
            }
            adjacent = false;
            continue;
        }
        if c == '/' && next == Some('*') {
            // MySQL / MariaDB run the text of `/*! … */` and `/*M! … */`: never accepted.
            let third = cs.get(i + 2).copied();
            if third == Some('!')
                || (matches!(third, Some('M') | Some('m')) && cs.get(i + 3) == Some(&'!'))
            {
                return None;
            }
            let mut depth = 1usize;
            i += 2;
            loop {
                if i + 1 >= n {
                    return None;
                }
                if cs[i] == '*' && cs[i + 1] == '/' {
                    depth -= 1;
                    i += 2;
                    if depth == 0 {
                        break;
                    }
                    continue;
                }
                if l.nested && cs[i] == '/' && cs[i + 1] == '*' {
                    depth += 1;
                    i += 2;
                    continue;
                }
                i += 1;
            }
            adjacent = false;
            continue;
        }
        let start = i;
        let kind = if c == '\'' {
            // PostgreSQL E'…': backslash escapes whatever standard_conforming_strings says.
            let e_string = l.dollar
                && adjacent
                && out
                    .last()
                    .is_some_and(|t| t.kind == Kind::Word && t.text == "E");
            if e_string {
                out.pop();
            }
            i = quoted_end(&cs, i, '\'', l.backslash || e_string, true)?;
            Kind::Str
        } else if c == '"' {
            i = quoted_end(&cs, i, '"', l.dquote_string && l.backslash, true)?;
            if l.dquote_string {
                Kind::Str
            } else {
                Kind::Name
            }
        } else if c == '`' {
            i = quoted_end(&cs, i, '`', false, true)?;
            Kind::Name
        } else if c == '[' && l.brackets {
            i = quoted_end(&cs, i, ']', false, l.at_names)?;
            Kind::Name
        } else if let Some(len) = (c == '$' && l.dollar)
            .then(|| dollar_open(&cs, i))
            .flatten()
        {
            let tag: Vec<char> = cs[i..i + len].to_vec();
            let mut j = i + len;
            loop {
                if j + len > n {
                    return None;
                }
                if cs[j..j + len] == tag[..] {
                    i = j + len;
                    break;
                }
                j += 1;
            }
            Kind::Str
        } else if is_word_start(c, l) {
            while i < n && is_word_char(cs[i], l) {
                i += 1;
            }
            Kind::Word
        } else if c.is_ascii_digit() {
            while i < n && (cs[i].is_ascii_digit() || cs[i] == '.') {
                i += 1;
            }
            Kind::Num
        } else {
            i += 1;
            Kind::Punct
        };
        let raw: String = cs[start..i].iter().collect();
        let text = match kind {
            Kind::Word => raw.to_uppercase(),
            Kind::Name => {
                let inner: String = raw.chars().skip(1).take(raw.chars().count() - 2).collect();
                inner.to_uppercase()
            }
            Kind::Str => String::new(),
            Kind::Num | Kind::Punct => raw,
        };
        // PostgreSQL U&"…" / U&'…': escapes can spell any name.
        if matches!(kind, Kind::Str | Kind::Name)
            && adjacent
            && out.len() >= 2
            && out[out.len() - 1].text == "&"
            && out[out.len() - 1].adjacent
            && out[out.len() - 2].kind == Kind::Word
            && out[out.len() - 2].text == "U"
        {
            return None;
        }
        out.push(Token {
            kind,
            text,
            adjacent,
        });
        adjacent = true;
    }
    Some(out)
}

/// Statements a read-only session may start with.
fn allowed_first(first: &str, second: Option<&str>) -> bool {
    match first {
        "SELECT" | "WITH" | "SHOW" | "EXPLAIN" | "DESCRIBE" | "DESC" => true,
        "BEGIN" | "START" | "COMMIT" | "ROLLBACK" | "SAVEPOINT" | "RELEASE" => true,
        "SET" => matches!(second, Some("SEARCH_PATH" | "SHOWPLAN_XML" | "STATISTICS")),
        _ => false,
    }
}

/// Words that write, change settings, lock or run other code, checked against unquoted words and quoted
/// names anywhere after the first word (other statement kinds are already refused by [`allowed_first`]).
const DENY: &[&str] = &[
    "INSERT",
    "UPDATE",
    "DELETE",
    "MERGE",
    "INTO",
    "CREATE",
    "ALTER",
    "DROP",
    "TRUNCATE",
    "GRANT",
    "REVOKE",
    "EXEC",
    "EXECUTE",
    "SET",
    "WRITE",
    "LOCK",
    "SHARE",
    "OUTFILE",
    "DUMPFILE",
    // functions with side effects (PostgreSQL / MySQL)
    "SET_CONFIG",
    "NEXTVAL",
    "SETVAL",
    "PG_CANCEL_BACKEND",
    "PG_TERMINATE_BACKEND",
    "PG_RELOAD_CONF",
    "PG_ROTATE_LOGFILE",
    "PG_FILE_WRITE",
    "PG_FILE_RENAME",
    "PG_FILE_UNLINK",
    "PG_LOGICAL_EMIT_MESSAGE",
    "PG_CREATE_RESTORE_POINT",
    "PG_SWITCH_WAL",
    "PG_PROMOTE",
    "PG_NOTIFY",
    "PG_ADVISORY_LOCK",
    "PG_ADVISORY_XACT_LOCK",
    "PG_TRY_ADVISORY_LOCK",
    "PG_TRY_ADVISORY_XACT_LOCK",
    "PG_CREATE_LOGICAL_REPLICATION_SLOT",
    "PG_CREATE_PHYSICAL_REPLICATION_SLOT",
    "PG_DROP_REPLICATION_SLOT",
    "PG_IMPORT_SYSTEM_COLLATIONS",
    "DBLINK",
    "DBLINK_EXEC",
    "DBLINK_CONNECT",
    "DBLINK_SEND_QUERY",
    "LO_IMPORT",
    "LO_EXPORT",
    "LO_UNLINK",
    "LO_CREATE",
    "LO_CREAT",
    "LO_FROM_BYTEA",
    "LO_PUT",
    "LOWRITE",
    "QUERY_TO_XML",
    "QUERY_TO_XMLSCHEMA",
    "QUERY_TO_XML_AND_XMLSCHEMA",
    "GET_LOCK",
    "LOAD_FILE",
];

/// SQL Server needs no `;` between statements, so every statement that can follow a SELECT in the same
/// batch is refused too, plus pass-through queries and lock hints.
const MSSQL_DENY: &[&str] = &[
    "DENY",
    "BULK",
    "BACKUP",
    "RESTORE",
    "DBCC",
    "KILL",
    "SHUTDOWN",
    "CHECKPOINT",
    "RECONFIGURE",
    "DISABLE",
    "ENABLE",
    "SETUSER",
    "REVERT",
    "RECEIVE",
    "CONVERSATION",
    "DIALOG",
    "WAITFOR",
    "UPDATETEXT",
    "WRITETEXT",
    "OPENQUERY",
    "OPENROWSET",
    "OPENDATASOURCE",
    "XP_CMDSHELL",
    "UPDLOCK",
    "XLOCK",
    "HOLDLOCK",
    "TABLOCK",
    "TABLOCKX",
    "ROWLOCK",
    "PAGLOCK",
];

/// One lexing mode's verdict.
fn read_only_tokens(d: GuardDialect, tokens: &[Token]) -> bool {
    let mut t: &[Token] = tokens;
    if t.last()
        .is_some_and(|x| x.kind == Kind::Punct && x.text == ";")
    {
        t = &t[..t.len() - 1];
    }
    if t.iter().any(|x| x.kind == Kind::Punct && x.text == ";") {
        return false;
    }
    let first = match t.first() {
        Some(x) if x.kind == Kind::Word => x,
        _ => return false,
    };
    let second = t
        .get(1)
        .filter(|x| x.kind == Kind::Word)
        .map(|x| x.text.as_str());
    if !allowed_first(&first.text, second) {
        return false;
    }
    let mssql = d == GuardDialect::Mssql;
    // SHOW only reads (SHOW CREATE TABLE …); SQL Server has no SHOW statement.
    if first.text == "SHOW" && !mssql {
        return true;
    }
    // `SET <option>`: the option word itself is the allowed part.
    let skip = if first.text == "SET" { 2 } else { 1 };
    !t.iter()
        .skip(skip)
        .filter(|x| matches!(x.kind, Kind::Word | Kind::Name))
        .any(|x| {
            DENY.contains(&x.text.as_str()) || (mssql && MSSQL_DENY.contains(&x.text.as_str()))
        })
}

/// True when `sql` is one statement that only reads (SELECT / WITH / SHOW / EXPLAIN / DESCRIBE, transaction
/// control, `SET search_path` / SQL Server showplan settings) under every lexing mode of the dialect.
/// Heuristic by design (see WEB.md): stored functions called by an accepted SELECT can still write; database
/// grants are the real control.
pub fn read_only_statement(d: GuardDialect, sql: &str) -> bool {
    modes(d)
        .iter()
        .all(|l| lex(sql, l).is_some_and(|tokens| read_only_tokens(d, &tokens)))
}

// ---------------------------------------------------------------------------
// Hosted SQLite authorizer
// ---------------------------------------------------------------------------

/// The authorizer actions DataTrip decides on (`SQLITE_*` action codes).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SqliteAction {
    Attach,
    Detach,
    CreateVtable,
    DropVtable,
    /// Second argument: the function name.
    Function,
    /// First argument: the pragma name; second: its argument (null when the pragma is only read).
    Pragma,
    Other,
}

/// Pragmas a hosted SQLite session may run (`schema_version` only without an argument).
const SQLITE_PRAGMAS: &[&[u8]] = &[
    b"table_info",
    b"table_xinfo",
    b"index_list",
    b"index_info",
    b"index_xinfo",
    b"foreign_key_list",
    b"integrity_check",
    b"quick_check",
    b"foreign_key_check",
    b"database_list",
    b"schema_version",
    b"table_list",
];

/// The hosted SQLite authorizer: no ATTACH / DETACH / virtual tables, no file or extension functions, only
/// the listed pragmas (writable sessions may also set `foreign_keys`).
pub fn sqlite_authorize(
    action: SqliteAction,
    first: Option<&[u8]>,
    second: Option<&[u8]>,
    read_only: bool,
) -> bool {
    match action {
        SqliteAction::Attach
        | SqliteAction::Detach
        | SqliteAction::CreateVtable
        | SqliteAction::DropVtable => false,
        SqliteAction::Function => !second.is_some_and(|func| {
            func.eq_ignore_ascii_case(b"load_extension")
                || func.eq_ignore_ascii_case(b"readfile")
                || func.eq_ignore_ascii_case(b"writefile")
        }),
        SqliteAction::Pragma => first.is_some_and(|pragma| {
            SQLITE_PRAGMAS.iter().any(|name| {
                pragma.eq_ignore_ascii_case(name)
                    && (!pragma.eq_ignore_ascii_case(b"schema_version") || second.is_none())
            }) || (!read_only && pragma.eq_ignore_ascii_case(b"foreign_keys"))
        }),
        SqliteAction::Other => true,
    }
}

#[cfg(test)]
#[path = "sqlguard_tests.rs"]
mod tests;
