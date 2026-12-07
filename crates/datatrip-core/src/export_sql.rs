//! SQL INSERT export (`export_query_with` format "sql" and the frontend's matching formatter), the pure
//! part: literals per driver and one `INSERT INTO … VALUES (…);` line per row. See docs/sql-safety.md.

use crate::db::sqlgen::quote_ident;
use crate::model::Driver;
use serde_json::Value;

/// A string literal for `driver`: quotes doubled everywhere; MySQL also escapes backslashes (its default
/// sql_mode reads `\` as an escape, so `'a\'` would swallow the rest of the line); SQL Server uses
/// `N'…'` for non-ASCII text (a plain literal is converted to the database code page).
pub fn sql_string(s: &str, driver: Driver) -> String {
    match driver {
        Driver::Mysql => format!("'{}'", s.replace('\\', "\\\\").replace('\'', "''")),
        Driver::Mssql if !s.is_ascii() => format!("N'{}'", s.replace('\'', "''")),
        _ => format!("'{}'", s.replace('\'', "''")),
    }
}

pub fn sql_value(v: &Value, driver: Driver) -> String {
    match v {
        Value::Null => "NULL".to_string(),
        Value::Bool(b) => match (driver, b) {
            (Driver::Mssql, true) => "1".to_string(),
            (Driver::Mssql, false) => "0".to_string(),
            (_, true) => "TRUE".to_string(),
            (_, false) => "FALSE".to_string(),
        },
        Value::Number(n) => n.to_string(),
        Value::String(s) => sql_string(s, driver),
        other => sql_string(&other.to_string(), driver),
    }
}

/// One INSERT line. `table` is written as given (the UI quotes / qualifies it); column names are quoted
/// when `with_columns`.
pub fn insert_line(
    row: &[Value],
    names: &[String],
    with_columns: bool,
    table: &str,
    line_ending: &str,
    driver: Driver,
) -> String {
    let vals: Vec<String> = row.iter().map(|v| sql_value(v, driver)).collect();
    let cols = if with_columns {
        let q: Vec<String> = names.iter().map(|n| quote_ident(driver, n)).collect();
        format!(" ({})", q.join(", "))
    } else {
        String::new()
    };
    format!(
        "INSERT INTO {}{} VALUES ({});{}",
        table,
        cols,
        vals.join(", "),
        line_ending
    )
}

#[cfg(test)]
#[path = "export_sql_tests.rs"]
mod tests;
