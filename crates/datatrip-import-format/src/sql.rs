//! The import's SQL text (v0.16): identifier quoting, the batched multi-row INSERT with its conflict
//! handling per dialect (ON CONFLICT / INSERT IGNORE / ON DUPLICATE KEY UPDATE / MERGE / NOT EXISTS),
//! TRUNCATE and savepoints. Values are always bound. See docs/sql-safety.md.

use crate::Dialect;

pub fn quote_ident(d: Dialect, name: &str) -> String {
    match d {
        Dialect::Mysql => format!("`{}`", name.replace('`', "``")),
        Dialect::Mssql => format!("[{}]", name.replace(']', "]]")),
        Dialect::Postgres | Dialect::Sqlite => format!("\"{}\"", name.replace('"', "\"\"")),
    }
}

pub fn qualified(d: Dialect, schema: Option<&str>, table: &str) -> String {
    match schema {
        Some(s) if !s.trim().is_empty() => {
            format!("{}.{}", quote_ident(d, s), quote_ident(d, table))
        }
        _ => quote_ident(d, table),
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Conflict {
    Fail,
    Skip,
    Update,
}

impl Conflict {
    pub fn parse(s: &str) -> Conflict {
        match s {
            "skip" => Conflict::Skip,
            "update" => Conflict::Update,
            _ => Conflict::Fail,
        }
    }
}

/// What one batched INSERT writes.
pub struct InsertSpec<'a> {
    pub dialect: Dialect,
    /// Qualified, quoted table name.
    pub table: &'a str,
    /// Target column names (unquoted).
    pub cols: &'a [String],
    /// Target column types (PostgreSQL casts).
    pub types: &'a [String],
    /// Key columns (unquoted) for skip / update.
    pub keys: &'a [String],
    pub conflict: Conflict,
}

/// Largest number of bound parameters per statement (a little under each server's limit).
pub fn param_limit(d: Dialect) -> usize {
    match d {
        Dialect::Postgres => 65_000,
        Dialect::Mysql => 65_000,
        Dialect::Mssql => 2_000,
        Dialect::Sqlite => 32_000,
    }
}

/// Rows per statement: the batch size within the parameter limit (SQL Server: also ≤ 1000 rows).
pub fn rows_per_statement(d: Dialect, ncols: usize, batch: usize) -> usize {
    let by_params = param_limit(d) / ncols.max(1);
    let mut n = batch.max(1).min(by_params.max(1));
    if d == Dialect::Mssql {
        n = n.min(1000);
    }
    n
}

/// A PostgreSQL type name that is safe to splice into `CAST($n AS <type>)`: names (quoted or not, dotted),
/// spaces, one level of `(…)` modifiers made of words / numbers / commas, and `[]` / `[n]` array suffixes.
/// Anything else (quotes, operators, `;`, comments, unbalanced parentheses) is refused. The same rule as
/// the grid edits' `db::sqlgen::pg_cast_type`.
pub fn pg_cast_type(t: &str) -> Option<&str> {
    let t = t.trim();
    let cs: Vec<char> = t.chars().collect();
    match cs.first() {
        Some(c) if c.is_ascii_alphabetic() || *c == '_' || *c == '"' => {}
        _ => return None,
    }
    let mut depth = 0usize;
    let mut i = 0;
    while i < cs.len() {
        let c = cs[i];
        match c {
            '"' if depth == 0 => {
                i += 1;
                loop {
                    match cs.get(i) {
                        None => return None,
                        Some('"') if cs.get(i + 1) == Some(&'"') => i += 2,
                        Some('"') => break,
                        Some(_) => i += 1,
                    }
                }
            }
            '(' if depth == 0 => depth = 1,
            ')' if depth == 1 => depth = 0,
            ',' if depth == 1 => {}
            '[' if depth == 0 => {
                i += 1;
                while cs.get(i).is_some_and(|d| d.is_ascii_digit()) {
                    i += 1;
                }
                if cs.get(i) != Some(&']') {
                    return None;
                }
            }
            '.' if depth == 0 => {}
            ' ' => {}
            c if c.is_ascii_alphanumeric() || c == '_' || c == '$' => {}
            _ => return None,
        }
        i += 1;
    }
    (depth == 0).then_some(t)
}

/// The parameterized INSERT for `rows` rows (placeholders: `CAST($n AS type)` / `?` / `@Pn`).
pub fn insert_sql(spec: &InsertSpec, rows: usize) -> String {
    let d = spec.dialect;
    let qcols: Vec<String> = spec.cols.iter().map(|c| quote_ident(d, c)).collect();
    let ncols = spec.cols.len();
    let mut n = 0usize;
    let mut tuples: Vec<String> = Vec::with_capacity(rows);
    for _ in 0..rows {
        let mut ph: Vec<String> = Vec::with_capacity(ncols);
        for c in 0..ncols {
            n += 1;
            ph.push(match d {
                // A type that isn't a plain type name binds without a cast (the server then reports a
                // type mismatch instead of running spliced text).
                Dialect::Postgres => match spec.types.get(c).and_then(|t| pg_cast_type(t)) {
                    Some(t) => format!("CAST(${} AS {})", n, t),
                    None => format!("${}", n),
                },
                Dialect::Mysql | Dialect::Sqlite => "?".to_string(),
                Dialect::Mssql => format!("@P{}", n),
            });
        }
        tuples.push(format!("({})", ph.join(", ")));
    }
    let values = tuples.join(", ");
    let keyset: Vec<&String> = spec.keys.iter().filter(|k| spec.cols.contains(k)).collect();
    let non_keys: Vec<&String> = spec
        .cols
        .iter()
        .filter(|c| !spec.keys.contains(c))
        .collect();
    let conflict = if keyset.is_empty() && spec.conflict == Conflict::Update {
        Conflict::Skip
    } else {
        spec.conflict
    };
    let cols = qcols.join(", ");
    match d {
        Dialect::Postgres | Dialect::Sqlite => {
            let ex = if d == Dialect::Postgres {
                "EXCLUDED"
            } else {
                "excluded"
            };
            let tail = match conflict {
                Conflict::Fail => String::new(),
                Conflict::Skip => " ON CONFLICT DO NOTHING".to_string(),
                Conflict::Update => {
                    let k: Vec<String> = keyset.iter().map(|c| quote_ident(d, c)).collect();
                    if non_keys.is_empty() {
                        format!(" ON CONFLICT ({}) DO NOTHING", k.join(", "))
                    } else {
                        let sets: Vec<String> = non_keys
                            .iter()
                            .map(|c| {
                                format!("{} = {}.{}", quote_ident(d, c), ex, quote_ident(d, c))
                            })
                            .collect();
                        format!(
                            " ON CONFLICT ({}) DO UPDATE SET {}",
                            k.join(", "),
                            sets.join(", ")
                        )
                    }
                }
            };
            format!(
                "INSERT INTO {} ({}) VALUES {}{}",
                spec.table, cols, values, tail
            )
        }
        Dialect::Mysql => match conflict {
            Conflict::Fail => format!("INSERT INTO {} ({}) VALUES {}", spec.table, cols, values),
            Conflict::Skip => format!(
                "INSERT IGNORE INTO {} ({}) VALUES {}",
                spec.table, cols, values
            ),
            Conflict::Update => {
                if non_keys.is_empty() {
                    format!(
                        "INSERT IGNORE INTO {} ({}) VALUES {}",
                        spec.table, cols, values
                    )
                } else {
                    let sets: Vec<String> = non_keys
                        .iter()
                        .map(|c| format!("{0} = VALUES({0})", quote_ident(d, c)))
                        .collect();
                    format!(
                        "INSERT INTO {} ({}) VALUES {} ON DUPLICATE KEY UPDATE {}",
                        spec.table,
                        cols,
                        values,
                        sets.join(", ")
                    )
                }
            }
        },
        Dialect::Mssql => {
            let src_cols = cols.clone();
            let on: Vec<String> = keyset
                .iter()
                .map(|k| format!("t.{0} = s.{0}", quote_ident(d, k)))
                .collect();
            match conflict {
                Conflict::Fail => {
                    format!("INSERT INTO {} ({}) VALUES {}", spec.table, cols, values)
                }
                Conflict::Skip => {
                    if on.is_empty() {
                        return format!("INSERT INTO {} ({}) VALUES {}", spec.table, cols, values);
                    }
                    let sel: Vec<String> = qcols.iter().map(|c| format!("s.{}", c)).collect();
                    format!(
                        "INSERT INTO {t} ({cols}) SELECT {sel} FROM (VALUES {values}) AS s ({src}) WHERE NOT EXISTS (SELECT 1 FROM {t} AS t WHERE {on})",
                        t = spec.table,
                        cols = cols,
                        sel = sel.join(", "),
                        values = values,
                        src = src_cols,
                        on = on.join(" AND ")
                    )
                }
                Conflict::Update => {
                    let ins: Vec<String> = qcols.iter().map(|c| format!("s.{}", c)).collect();
                    let upd = if non_keys.is_empty() {
                        String::new()
                    } else {
                        let sets: Vec<String> = non_keys
                            .iter()
                            .map(|c| format!("t.{0} = s.{0}", quote_ident(d, c)))
                            .collect();
                        format!(" WHEN MATCHED THEN UPDATE SET {}", sets.join(", "))
                    };
                    format!(
                        "MERGE INTO {t} AS t USING (VALUES {values}) AS s ({src}) ON {on}{upd} WHEN NOT MATCHED THEN INSERT ({cols}) VALUES ({ins});",
                        t = spec.table,
                        values = values,
                        src = src_cols,
                        on = on.join(" AND "),
                        upd = upd,
                        cols = cols,
                        ins = ins.join(", ")
                    )
                }
            }
        }
    }
}

/// Empties the table (SQLite has no TRUNCATE).
pub fn truncate_sql(d: Dialect, table: &str) -> String {
    match d {
        Dialect::Sqlite => format!("DELETE FROM {}", table),
        Dialect::Mssql => format!("TRUNCATE TABLE {}", table),
        _ => format!("TRUNCATE TABLE {}", table),
    }
}

pub fn savepoint_sql(d: Dialect) -> &'static str {
    match d {
        Dialect::Mssql => "SAVE TRANSACTION dt_import",
        _ => "SAVEPOINT dt_import",
    }
}

pub fn rollback_to_sql(d: Dialect) -> &'static str {
    match d {
        Dialect::Mssql => "ROLLBACK TRANSACTION dt_import",
        _ => "ROLLBACK TO SAVEPOINT dt_import",
    }
}

pub fn release_sql(d: Dialect) -> Option<&'static str> {
    match d {
        Dialect::Mssql => None,
        _ => Some("RELEASE SAVEPOINT dt_import"),
    }
}

#[cfg(test)]
#[path = "sql_tests.rs"]
mod tests;
