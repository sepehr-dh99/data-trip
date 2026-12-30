//! SQL text the drivers build and the rules that decide which SQL runs (pure; see docs/sql-safety.md):
//! transaction statements, identifier quoting, grid edits (`build_edit`) and their safety checks, statement
//! keyword / transaction-control detection, server-side cancel, the SQL Server batch wrapper and the
//! SQLite rows-affected rule. Re-exported from `db` under the same names as before.

use crate::error::{AppError, AppResult};
use crate::model::{Driver, EditKind, RowEdit};
use serde_json::Value;

// ---------------------------------------------------------------------------
// Transaction statements
// ---------------------------------------------------------------------------

pub fn begin_sql(d: Driver) -> &'static str {
    match d {
        Driver::Postgres => "BEGIN",
        Driver::Mysql => "START TRANSACTION",
        Driver::Sqlite => "BEGIN",
        Driver::Mssql => "BEGIN TRANSACTION",
        Driver::Redis | Driver::Kafka => "",
    }
}

pub fn commit_sql(d: Driver) -> &'static str {
    match d {
        Driver::Mssql => "COMMIT TRANSACTION",
        _ => "COMMIT",
    }
}

pub fn rollback_sql(d: Driver) -> &'static str {
    match d {
        Driver::Mssql => "ROLLBACK TRANSACTION",
        _ => "ROLLBACK",
    }
}

/// Savepoint around grid edits inside a transaction the user opened.
pub fn savepoint_sql(d: Driver) -> &'static str {
    match d {
        Driver::Mssql => "SAVE TRANSACTION dt_edits",
        _ => "SAVEPOINT dt_edits",
    }
}

/// SQL Server has no RELEASE SAVEPOINT.
pub fn release_sql(d: Driver) -> Option<&'static str> {
    match d {
        Driver::Mssql => None,
        _ => Some("RELEASE SAVEPOINT dt_edits"),
    }
}

pub fn rollback_to_sql(d: Driver) -> &'static str {
    match d {
        Driver::Mssql => "ROLLBACK TRANSACTION dt_edits",
        _ => "ROLLBACK TO SAVEPOINT dt_edits",
    }
}

// ---------------------------------------------------------------------------
// Identifier quoting
// ---------------------------------------------------------------------------

pub fn quote_ident(d: Driver, name: &str) -> String {
    match d {
        Driver::Mysql => format!("`{}`", name.replace('`', "``")),
        Driver::Mssql => format!("[{}]", name.replace(']', "]]")),
        Driver::Postgres | Driver::Sqlite | Driver::Redis | Driver::Kafka => {
            format!("\"{}\"", name.replace('"', "\"\""))
        }
    }
}

pub fn qualified_name(d: Driver, schema: Option<&str>, table: &str) -> String {
    match schema {
        Some(s) if !s.trim().is_empty() => {
            format!("{}.{}", quote_ident(d, s), quote_ident(d, table))
        }
        _ => quote_ident(d, table),
    }
}

// ---------------------------------------------------------------------------
// Grid edits
// ---------------------------------------------------------------------------

/// Bound parameters one statement may carry (the server's limit).
pub fn param_limit(d: Driver) -> usize {
    match d {
        Driver::Postgres | Driver::Mysql => 65_535,
        Driver::Mssql => 2_100,
        Driver::Sqlite => 32_766,
        Driver::Redis | Driver::Kafka => usize::MAX,
    }
}

/// A PostgreSQL type name that is safe to splice into `CAST($n AS <type>)` (the import uses the same rule).
pub use crate::importfmt::pg_cast_type;

struct ParamBuilder {
    driver: Driver,
    vals: Vec<Value>,
}

impl ParamBuilder {
    /// Registers a value and returns its placeholder text.
    fn push(&mut self, v: &Value, col_type: Option<&str>) -> AppResult<String> {
        let v = match self.driver {
            Driver::Postgres => v.clone(),
            _ => coerce_int_param(v, col_type),
        };
        self.vals.push(v);
        let n = self.vals.len();
        Ok(match self.driver {
            Driver::Postgres => match col_type {
                Some(t) if !t.trim().is_empty() => match pg_cast_type(t) {
                    Some(t) => format!("CAST(${} AS {})", n, t),
                    None => return Err(AppError::new(format!("Invalid column type: {}", t))),
                },
                _ => format!("${}", n),
            },
            Driver::Mysql | Driver::Sqlite | Driver::Redis | Driver::Kafka => "?".to_string(),
            Driver::Mssql => format!("@P{}", n),
        })
    }
}

/// Integer type names (upper case, without size / modifiers).
pub fn is_int_name(base: &str) -> bool {
    matches!(
        base,
        "TINYINT"
            | "SMALLINT"
            | "MEDIUMINT"
            | "INT"
            | "INTEGER"
            | "BIGINT"
            | "INT2"
            | "INT4"
            | "INT8"
            | "SMALLSERIAL"
            | "SERIAL"
            | "BIGSERIAL"
            | "OID"
            | "YEAR"
    )
}

/// Integer columns may arrive as exact strings (see `int_value`). Bind them as integers:
/// MySQL compares a string with an integer column as DOUBLE, which can match the wrong rows.
fn coerce_int_param(v: &Value, col_type: Option<&str>) -> Value {
    let s = match v {
        Value::String(s) => s,
        _ => return v.clone(),
    };
    let upper = col_type.unwrap_or("").trim().to_uppercase();
    let base: String = upper
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric())
        .collect();
    if !is_int_name(&base) {
        return v.clone();
    }
    let t = s.trim();
    if let Ok(i) = t.parse::<i64>() {
        return Value::from(i);
    }
    if let Ok(u) = t.parse::<u64>() {
        return Value::from(u);
    }
    v.clone()
}

/// Builds one parameterized statement for a row edit. UPDATE and DELETE always get a WHERE over every key
/// column (refused without a key or with a NULL key value); `apply_edits` then checks that the statement
/// affected exactly one row (see [`edit_count_error`]).
pub fn build_edit(d: Driver, e: &RowEdit) -> AppResult<(String, Vec<Value>)> {
    let table = qualified_name(d, e.schema.as_deref(), &e.table);
    let mut pb = ParamBuilder {
        driver: d,
        vals: Vec::new(),
    };
    let ty = |col: &str| -> Option<String> { e.column_types.get(col).cloned() };

    let sql = match e.kind {
        EditKind::Insert => {
            if e.changes.is_empty() {
                match d {
                    Driver::Mysql => format!("INSERT INTO {} () VALUES ()", table),
                    _ => format!("INSERT INTO {} DEFAULT VALUES", table),
                }
            } else {
                let mut cols: Vec<String> = Vec::new();
                let mut vals: Vec<String> = Vec::new();
                for (c, v) in &e.changes {
                    cols.push(quote_ident(d, c));
                    if v.is_null() {
                        vals.push("NULL".to_string());
                    } else {
                        vals.push(pb.push(v, ty(c).as_deref())?);
                    }
                }
                format!(
                    "INSERT INTO {} ({}) VALUES ({})",
                    table,
                    cols.join(", "),
                    vals.join(", ")
                )
            }
        }
        EditKind::Update => {
            if e.key.is_empty() {
                return Err(AppError::new(
                    "Cannot update a row without a key (table has no primary key?)",
                ));
            }
            if e.changes.is_empty() && e.defaults.is_empty() {
                return Err(AppError::new("Update has no changes"));
            }
            if d == Driver::Sqlite && !e.defaults.is_empty() {
                return Err(AppError::new(
                    "SQLite can't set a column of an existing row to its default",
                ));
            }
            let mut sets: Vec<String> = Vec::new();
            for (c, v) in &e.changes {
                if v.is_null() {
                    sets.push(format!("{} = NULL", quote_ident(d, c)));
                } else {
                    let p = pb.push(v, ty(c).as_deref())?;
                    sets.push(format!("{} = {}", quote_ident(d, c), p));
                }
            }
            for c in &e.defaults {
                sets.push(format!("{} = DEFAULT", quote_ident(d, c)));
            }
            let wh = build_where(d, e, &mut pb)?;
            format!("UPDATE {} SET {} WHERE {}", table, sets.join(", "), wh)
        }
        EditKind::Delete => {
            if e.key.is_empty() {
                return Err(AppError::new(
                    "Cannot delete a row without a key (table has no primary key?)",
                ));
            }
            let wh = build_where(d, e, &mut pb)?;
            format!("DELETE FROM {} WHERE {}", table, wh)
        }
    };
    let limit = param_limit(d);
    if pb.vals.len() > limit {
        return Err(AppError::new(format!(
            "This change needs {} values in one statement; the server accepts at most {}.",
            pb.vals.len(),
            limit
        )));
    }
    Ok((sql, pb.vals))
}

fn build_where(d: Driver, e: &RowEdit, pb: &mut ParamBuilder) -> AppResult<String> {
    let mut parts: Vec<String> = Vec::new();
    for (c, v) in &e.key {
        if v.is_null() {
            // A NULL key can't identify one row (and `= NULL` matches nothing).
            return Err(AppError::new(format!(
                "Cannot change a row whose key column {} is NULL",
                c
            )));
        }
        let ty = e.column_types.get(c).cloned();
        let p = pb.push(v, ty.as_deref())?;
        parts.push(format!("{} = {}", quote_ident(d, c), p));
    }
    Ok(parts.join(" AND "))
}

/// UPDATE / DELETE of a grid edit must affect exactly one row; anything else is rolled back.
/// None when `affected` is fine for this edit.
pub fn edit_count_error(e: &RowEdit, affected: u64) -> Option<AppError> {
    let verb = match e.kind {
        EditKind::Insert => return None,
        EditKind::Update => "update",
        EditKind::Delete => "delete",
    };
    match affected {
        1 => None,
        0 => Some(AppError::new(format!(
            "The {} matched no row of {} (it was changed or deleted since it was loaded?), so no change was saved. Refresh the data and try again.",
            verb, e.table
        ))),
        n => Some(AppError::new(format!(
            "The {} would have changed {} rows of {} instead of one (its key is not unique), so no change was saved.",
            verb, n, e.table
        ))),
    }
}

/// Text form of a JSON value for binding as a Postgres text parameter.
pub fn value_to_text(v: &Value) -> Option<String> {
    match v {
        Value::Null => None,
        Value::String(s) => Some(s.clone()),
        Value::Bool(b) => Some(if *b {
            "true".to_string()
        } else {
            "false".to_string()
        }),
        other => Some(other.to_string()),
    }
}

// ---------------------------------------------------------------------------
// Statement keywords and transaction control
// ---------------------------------------------------------------------------

/// Index of the first char after leading whitespace, parentheses, semicolons and comments.
fn skip_leading(b: &[char]) -> usize {
    let len = b.len();
    let mut i = 0usize;
    loop {
        while i < len && (b[i].is_whitespace() || b[i] == '(' || b[i] == ';') {
            i += 1;
        }
        if i + 1 < len && b[i] == '-' && b[i + 1] == '-' {
            while i < len && b[i] != '\n' {
                i += 1;
            }
            continue;
        }
        if i + 1 < len && b[i] == '/' && b[i + 1] == '*' {
            i += 2;
            while i + 1 < len && !(b[i] == '*' && b[i + 1] == '/') {
                i += 1;
            }
            i += 2;
            continue;
        }
        break;
    }
    i.min(len)
}

/// First keyword of a statement (upper-case), skipping whitespace, parentheses and comments.
pub fn first_keyword(sql: &str) -> String {
    let b: Vec<char> = sql.chars().take(2000).collect();
    let len = b.len();
    let mut i = skip_leading(&b);
    let mut kw = String::new();
    while i < len && b[i].is_alphabetic() {
        kw.extend(b[i].to_uppercase());
        i += 1;
    }
    kw
}

/// First `n` whitespace-separated words of a statement (upper-case), after leading comments.
fn leading_words(sql: &str, n: usize) -> Vec<String> {
    let b: Vec<char> = sql.chars().take(2000).collect();
    let i = skip_leading(&b);
    let rest: String = b[i..].iter().collect();
    rest.split(|c: char| c.is_whitespace() || c == ';')
        .filter(|w| !w.is_empty())
        .take(n)
        .map(|w| w.to_uppercase())
        .collect()
}

/// Effect of a user-typed statement on the session's transaction state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TxControl {
    /// BEGIN / START TRANSACTION: a transaction is now open.
    Begin,
    /// COMMIT / ROLLBACK / END: the transaction is over.
    End,
    /// MySQL DDL: implicitly commits, so the transaction is over.
    ImplicitCommit,
}

pub fn tx_control(d: Driver, sql: &str) -> Option<TxControl> {
    let w = leading_words(sql, 4);
    let w0 = w.first().map(String::as_str).unwrap_or("");
    let w1 = w.get(1).map(String::as_str).unwrap_or("");
    let savepoint = w.iter().skip(1).any(|x| x == "TO");
    match w0 {
        "BEGIN" => match d {
            // T-SQL BEGIN alone opens a block (BEGIN ... END / BEGIN TRY), not a transaction.
            Driver::Mssql => {
                matches!(w1, "TRAN" | "TRANSACTION" | "DISTRIBUTED").then_some(TxControl::Begin)
            }
            _ => Some(TxControl::Begin),
        },
        "START" if w1 == "TRANSACTION" => Some(TxControl::Begin),
        "COMMIT" => Some(TxControl::End),
        "END" if matches!(d, Driver::Postgres | Driver::Sqlite) => Some(TxControl::End),
        "ABORT" if d == Driver::Postgres => Some(TxControl::End),
        "ROLLBACK" if !savepoint => {
            // T-SQL: ROLLBACK TRAN <name> rolls back to a savepoint only.
            if d == Driver::Mssql && matches!(w1, "TRAN" | "TRANSACTION") && w.len() > 2 {
                None
            } else {
                Some(TxControl::End)
            }
        }
        "CREATE" | "ALTER" | "DROP" | "RENAME" | "TRUNCATE"
            if d == Driver::Mysql && w1 != "TEMPORARY" =>
        {
            Some(TxControl::ImplicitCommit)
        }
        _ => None,
    }
}

/// Statements that normally produce a result set.
pub fn is_query_like(kw: &str) -> bool {
    matches!(
        kw,
        "SELECT"
            | "WITH"
            | "SHOW"
            | "VALUES"
            | "TABLE"
            | "EXPLAIN"
            | "DESCRIBE"
            | "DESC"
            | "PRAGMA"
    )
}

// ---------------------------------------------------------------------------
// Driver statements
// ---------------------------------------------------------------------------

/// PostgreSQL server-side cancel of a backend (run on a separate connection).
pub fn pg_cancel_sql(backend_pid: i64) -> String {
    format!("SELECT pg_cancel_backend({})", backend_pid)
}

/// MySQL / MariaDB server-side cancel of a connection's running statement.
pub fn mysql_kill_query_sql(connection_id: i64) -> String {
    format!("KILL QUERY {}", connection_id)
}

/// Prefix of a statement DataTrip explains under `SET SHOWPLAN_XML ON` / `SET STATISTICS XML ON`
/// (frontend `MSSQL_SHOWPLAN_MARKER`): only the showplan result sets are returned, one row each.
pub const MSSQL_SHOWPLAN_MARKER: &str = "/*datatrip:showplan*/";

/// The XML showplan result set's column ("Microsoft SQL Server 2005 XML Showplan").
pub fn is_showplan_column(name: &str) -> bool {
    name.to_ascii_lowercase().contains("showplan")
}

/// What `mssql::stream` sends for one statement.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MssqlBatch {
    pub batch: String,
    /// Explain: only the showplan result sets are returned.
    pub plan_mode: bool,
    /// Plain DML: `SELECT @@ROWCOUNT` was appended to learn the affected row count.
    pub dml: bool,
}

pub fn mssql_batch(sql: &str) -> MssqlBatch {
    let plan_mode = sql.trim_start().starts_with(MSSQL_SHOWPLAN_MARKER);
    let kw = first_keyword(sql);
    // For plain DML, append SELECT @@ROWCOUNT to learn the affected row count.
    let dml = !plan_mode
        && matches!(kw.as_str(), "INSERT" | "UPDATE" | "DELETE" | "MERGE")
        && !sql.to_uppercase().contains("OUTPUT");
    let batch = if dml {
        let sep = if sql.trim_end().ends_with(';') {
            "\n"
        } else {
            "\n;"
        };
        format!("{}{}SELECT @@ROWCOUNT", sql, sep)
    } else {
        sql.to_string()
    };
    MssqlBatch {
        batch,
        plan_mode,
        dml,
    }
}

/// SQLite: `sqlite3_changes()` is stale after a SELECT, so it is only trusted for DML.
pub fn sqlite_rows_affected(kw: &str, sent_columns: bool, affected: u64) -> Option<u64> {
    if sent_columns {
        None
    } else if matches!(kw, "INSERT" | "UPDATE" | "DELETE" | "REPLACE") {
        Some(affected)
    } else if is_query_like(kw) {
        None
    } else {
        Some(0)
    }
}

#[cfg(test)]
#[path = "sqlgen_tests.rs"]
mod tests;
