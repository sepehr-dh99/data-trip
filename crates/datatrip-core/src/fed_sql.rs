//! Cross-source queries, the SQL text: what is pulled from each source (a plain `SELECT … FROM … WHERE`
//! with the pushed-down conjuncts `fedsql` proved safe) and how the pulled rows are loaded into the
//! in-memory SQLite database. Pure; see docs/sql-safety.md.

use crate::fedsql::{Dialect, Name};
use crate::model::ColumnMeta;
use serde_json::Value;
use std::collections::HashSet;

/// Bound parameters per INSERT (SQLite allows 32 766).
pub const SQLITE_MAX_VARS: usize = 32_000;
pub const MAX_ROWS_PER_INSERT: usize = 500;

/// Quotes an arbitrary string as an identifier of the dialect.
pub fn quote_raw(d: Dialect, s: &str) -> String {
    match d {
        Dialect::Mysql => format!("`{}`", s.replace('`', "``")),
        Dialect::Mssql => format!("[{}]", s.replace(']', "]]")),
        Dialect::Postgres | Dialect::Sqlite => format!("\"{}\"", s.replace('"', "\"\"")),
    }
}

/// Quotes a name for a source, keeping its meaning: PostgreSQL folds unquoted names to lower
/// case; in the other dialects quoting does not change case sensitivity.
pub fn quote_name(d: Dialect, n: &Name) -> String {
    if !n.quoted && d == Dialect::Postgres {
        quote_raw(d, &n.text.to_lowercase())
    } else {
        quote_raw(d, &n.text)
    }
}

/// The statement run on a source for one table: the listed columns (None / empty: `*`), the table (and
/// schema) quoted for the source, and the pushed-down WHERE conjuncts, each parenthesized.
pub fn pull_sql(
    d: Dialect,
    columns: Option<&[Name]>,
    schema: Option<&Name>,
    table: &Name,
    filters: &[String],
) -> String {
    let select_list = match columns {
        Some(cols) if !cols.is_empty() => cols
            .iter()
            .map(|c| quote_name(d, c))
            .collect::<Vec<_>>()
            .join(", "),
        _ => "*".to_string(),
    };
    let mut from = String::new();
    if let Some(s) = schema {
        from.push_str(&quote_name(d, s));
        from.push('.');
    }
    from.push_str(&quote_name(d, table));
    let mut pull = format!("SELECT {} FROM {}", select_list, from);
    if !filters.is_empty() {
        let w: Vec<String> = filters.iter().map(|f| format!("({})", f)).collect();
        pull.push_str(" WHERE ");
        pull.push_str(&w.join(" AND "));
    }
    pull
}

/// Column names made unique (SQLite compares them case-insensitively); empty names get one.
pub fn unique_columns(cols: &[ColumnMeta]) -> Vec<String> {
    let mut seen: HashSet<String> = HashSet::new();
    let mut out: Vec<String> = Vec::with_capacity(cols.len());
    for (i, c) in cols.iter().enumerate() {
        let base = if c.name.trim().is_empty() {
            format!("column{}", i + 1)
        } else {
            c.name.clone()
        };
        let mut name = base.clone();
        let mut k = 2;
        while seen.contains(&name.to_lowercase()) {
            name = format!("{}_{}", base, k);
            k += 1;
        }
        seen.insert(name.to_lowercase());
        out.push(name);
    }
    out
}

fn looks_decimal(type_name: &str) -> bool {
    let t = type_name.to_uppercase();
    t.contains("NUMERIC") || t.contains("DECIMAL") || t.contains("MONEY") || t.contains("NUMBER")
}

fn looks_integer(type_name: &str) -> bool {
    let t = type_name.to_uppercase();
    t.contains("INT") || t.contains("SERIAL") || t.contains("BOOL") || t == "BIT"
}

fn looks_float(type_name: &str) -> bool {
    let t = type_name.to_uppercase();
    t.contains("FLOAT") || t.contains("DOUBLE") || t.contains("REAL")
}

/// SQLite column type from the pulled values: whole numbers / booleans → INTEGER, other
/// numbers → REAL, strings → TEXT (NUMERIC for exact decimals sent as text, so they compare as
/// numbers), mixed → no type (values kept as they are). All NULL → guessed from the source type.
pub fn column_type(rows: &[Vec<Value>], i: usize, source_type: &str) -> &'static str {
    let (mut ints, mut floats, mut strs, mut other) = (0usize, 0usize, 0usize, 0usize);
    for row in rows {
        match row.get(i) {
            None | Some(Value::Null) => {}
            Some(Value::Bool(_)) => ints += 1,
            Some(Value::Number(n)) => {
                if n.is_i64() || n.is_u64() {
                    ints += 1
                } else {
                    floats += 1
                }
            }
            Some(Value::String(_)) => strs += 1,
            Some(_) => other += 1,
        }
    }
    let numbers = ints + floats;
    if numbers == 0 && strs == 0 && other == 0 {
        return if looks_decimal(source_type) {
            "NUMERIC"
        } else if looks_integer(source_type) {
            "INTEGER"
        } else if looks_float(source_type) {
            "REAL"
        } else {
            "TEXT"
        };
    }
    if strs == 0 && other == 0 {
        return if floats > 0 { "REAL" } else { "INTEGER" };
    }
    if numbers == 0 && other == 0 {
        return if looks_decimal(source_type) {
            "NUMERIC"
        } else {
            "TEXT"
        };
    }
    ""
}

/// `CREATE TABLE` of an in-memory table: `columns` already unique, `types` from [`column_type`] ("" =
/// no type).
pub fn create_table_sql(table: &str, columns: &[String], types: &[&str]) -> String {
    let defs: Vec<String> = columns
        .iter()
        .enumerate()
        .map(|(i, c)| match types.get(i).copied().unwrap_or("") {
            "" => quote_raw(Dialect::Sqlite, c),
            ty => format!("{} {}", quote_raw(Dialect::Sqlite, c), ty),
        })
        .collect();
    format!(
        "CREATE TABLE {} ({})",
        quote_raw(Dialect::Sqlite, table),
        defs.join(", ")
    )
}

/// Rows per multi-row INSERT for `ncols` columns (within SQLite's bound-parameter limit).
pub fn rows_per_insert(ncols: usize) -> usize {
    (SQLITE_MAX_VARS / ncols.max(1)).clamp(1, MAX_ROWS_PER_INSERT)
}

/// `INSERT INTO "table" VALUES (?, …), …` for `nrows` rows of `ncols` values.
pub fn insert_sql(table: &str, ncols: usize, nrows: usize) -> String {
    let tuple = format!("({})", vec!["?"; ncols].join(", "));
    format!(
        "INSERT INTO {} VALUES {}",
        quote_raw(Dialect::Sqlite, table),
        vec![tuple.as_str(); nrows].join(", ")
    )
}

#[cfg(test)]
#[path = "fed_sql_tests.rs"]
mod tests;
