//! Relations catalog (v0.24, board Z · ERD; meant to be reused by schema compare): every foreign key of the
//! session's database with its columns in key order, the referenced schema / table / columns and its
//! ON DELETE / ON UPDATE rules, plus every index (columns in order, unique / primary flags) for the diagram's
//! UQ / IX markers and the "is the FK column indexed?" check.
//!
//! The SQL lives in the pure, coverage-gated `db::catalog` module; this module runs it through
//! `Session::execute` (one read-only catalog statement each, no history, the read-only guard applies) and
//! groups the rows. A part that fails (e.g. a statement timeout on the index query) is reported in `errors`
//! instead of failing the whole call, so the diagram can draw what it has and offer Retry for that part.

use crate::db::{self, catalog};
use crate::error::{AppError, AppResult};
use crate::model::Driver;
use crate::session::Session;
use crate::AppState;
use serde::{Deserialize, Serialize};
use std::sync::Arc;

/// One foreign key constraint.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationFk {
    pub schema: String,
    pub table: String,
    /// Constraint name (SQLite has none: `<table>_fk_<id>`, as the explorer shows it).
    pub name: String,
    /// Referencing columns in key order.
    pub columns: Vec<String>,
    pub ref_schema: String,
    pub ref_table: String,
    /// Referenced columns, pairwise with `columns`. Empty when the key references the parent's primary key
    /// implicitly (SQLite `REFERENCES parent` without a column list).
    pub ref_columns: Vec<String>,
    /// `NO ACTION` | `RESTRICT` | `CASCADE` | `SET NULL` | `SET DEFAULT`
    pub on_delete: String,
    pub on_update: String,
}

/// One index (primary key and unique constraints included where the engine backs them by an index).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationIndex {
    pub schema: String,
    pub table: String,
    pub name: String,
    /// Key columns in order; an expression is `(expression)`.
    pub columns: Vec<String>,
    pub unique: bool,
    pub primary: bool,
}

/// A part that couldn't be read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationError {
    /// `foreignKeys` | `indexes`
    pub part: String,
    pub message: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Relations {
    /// None when not asked for or not readable (see `errors`).
    pub foreign_keys: Option<Vec<RelationFk>>,
    pub indexes: Option<Vec<RelationIndex>>,
    pub errors: Vec<RelationError>,
}

pub const PART_FOREIGN_KEYS: &str = "foreignKeys";
pub const PART_INDEXES: &str = "indexes";

/// Catalog rows read per statement at most (a part with more is reported as failed, not cut silently).
const MAX_ROWS: usize = 500_000;

pub type Row = Vec<Option<String>>;

fn cell(r: &[Option<String>], i: usize) -> Option<String> {
    r.get(i).cloned().flatten()
}

fn text(r: &[Option<String>], i: usize) -> String {
    cell(r, i).unwrap_or_default()
}

/// Groups foreign key rows — [schema, table, constraint, ref schema, ref table, on delete, on update, column,
/// ref column], one per column pair in key order — into constraints.
pub fn fks_from_rows(rows: &[Row]) -> Vec<RelationFk> {
    let mut out: Vec<RelationFk> = Vec::new();
    for r in rows {
        let schema = text(r, 0);
        let table = text(r, 1);
        let name = text(r, 2);
        let col = text(r, 7);
        let ref_col = cell(r, 8);
        match out.last_mut() {
            Some(fk) if fk.schema == schema && fk.table == table && fk.name == name => {
                fk.columns.push(col);
                if let Some(c) = ref_col {
                    fk.ref_columns.push(c);
                }
            }
            _ => out.push(RelationFk {
                schema,
                table,
                name,
                columns: vec![col],
                ref_schema: text(r, 3),
                ref_table: text(r, 4),
                ref_columns: ref_col.into_iter().collect(),
                on_delete: catalog::fk_rule(cell(r, 5).as_deref()),
                on_update: catalog::fk_rule(cell(r, 6).as_deref()),
            }),
        }
    }
    // Referenced columns partly unknown (SQLite's implicit primary key reference): none, i.e. the parent's key.
    for fk in &mut out {
        if fk.ref_columns.len() != fk.columns.len() {
            fk.ref_columns.clear();
        }
    }
    out
}

/// SQLite foreign key rows [table, id, ref table, column, ref column, on delete, on update] → the shared shape
/// (schema `main`, constraint `<table>_fk_<id>`).
pub fn sqlite_fk_rows(rows: &[Row]) -> Vec<Row> {
    rows.iter()
        .map(|r| {
            let table = text(r, 0);
            let name = format!("{}_fk_{}", table, text(r, 1));
            vec![
                Some("main".to_string()),
                Some(table),
                Some(name),
                Some("main".to_string()),
                cell(r, 2),
                cell(r, 5),
                cell(r, 6),
                cell(r, 3),
                cell(r, 4),
            ]
        })
        .collect()
}

/// Groups index rows — [schema, table, index, unique "1"/"0", primary "1"/"0", column] in key order.
pub fn indexes_from_rows(rows: &[Row]) -> Vec<RelationIndex> {
    let mut out: Vec<RelationIndex> = Vec::new();
    for r in rows {
        let schema = text(r, 0);
        let table = text(r, 1);
        let name = text(r, 2);
        let col = cell(r, 5).unwrap_or_else(|| "(expression)".to_string());
        match out.last_mut() {
            Some(ix) if ix.schema == schema && ix.table == table && ix.name == name => {
                ix.columns.push(col)
            }
            _ => out.push(RelationIndex {
                schema,
                table,
                name,
                columns: vec![col],
                unique: cell(r, 3).as_deref() == Some("1"),
                primary: cell(r, 4).as_deref() == Some("1"),
            }),
        }
    }
    out
}

/// SQLite index rows [table, index, unique, primary, column] → the shared shape (schema `main`).
pub fn sqlite_index_rows(rows: &[Row]) -> Vec<Row> {
    rows.iter()
        .map(|r| {
            let unique = if text(r, 2).trim() == "1" { "1" } else { "0" };
            vec![
                Some("main".to_string()),
                cell(r, 0),
                cell(r, 1),
                Some(unique.to_string()),
                cell(r, 3),
                cell(r, 4),
            ]
        })
        .collect()
}

// ---------------------------------------------------------------------------
// I/O glue
// ---------------------------------------------------------------------------

async fn rows(session: &Arc<Session>, sql: String) -> AppResult<Vec<Row>> {
    let r = session.execute(sql, MAX_ROWS).await?;
    if r.truncated {
        return Err(AppError::new(format!(
            "The catalog has more than {} rows for this part",
            MAX_ROWS
        )));
    }
    Ok(r.rows
        .iter()
        .map(|row| row.iter().map(db::value_to_opt_string).collect())
        .collect())
}

/// MySQL: the session has a current database (otherwise every non-system database is read).
async fn mysql_has_db(session: &Arc<Session>) -> AppResult<bool> {
    let r = rows(session, catalog::MYSQL_DATABASE.to_string()).await?;
    Ok(r.first().and_then(|x| cell(x, 0)).is_some())
}

async fn fk_rows(session: &Arc<Session>, driver: Driver) -> AppResult<Vec<Row>> {
    match driver {
        Driver::Postgres => rows(session, catalog::pg_relation_fks()).await,
        Driver::Mysql => {
            let has_db = mysql_has_db(session).await?;
            rows(session, catalog::mysql_relation_fks(has_db)).await
        }
        Driver::Mssql => rows(session, catalog::mssql_relation_fks()).await,
        _ => Ok(sqlite_fk_rows(
            &rows(session, catalog::SQLITE_RELATION_FKS.to_string()).await?,
        )),
    }
}

async fn index_rows(session: &Arc<Session>, driver: Driver) -> AppResult<Vec<Row>> {
    match driver {
        Driver::Postgres => rows(session, catalog::pg_indexes()).await,
        Driver::Mysql => {
            let has_db = mysql_has_db(session).await?;
            rows(session, catalog::mysql_indexes(has_db)).await
        }
        Driver::Mssql => rows(session, catalog::mssql_indexes()).await,
        _ => Ok(sqlite_index_rows(
            &rows(session, catalog::SQLITE_INDEXES.to_string()).await?,
        )),
    }
}

/// Foreign keys and / or indexes of the session's database (`parts`: `foreignKeys`, `indexes`; None = both).
/// PostgreSQL / SQL Server: every non-system schema; MySQL: the current database (every non-system one when
/// none is selected); SQLite: `main`.
pub async fn schema_relations(
    state: &AppState,
    session_id: String,
    parts: Option<Vec<String>>,
) -> AppResult<Relations> {
    let session = state.sessions.get(&session_id)?;
    let driver = session.config.driver;
    if matches!(driver, Driver::Redis | Driver::Kafka) {
        return Err(AppError::new(
            "Diagrams work with PostgreSQL, MySQL, SQLite and SQL Server data sources.",
        ));
    }
    let want = |p: &str| parts.as_ref().is_none_or(|l| l.iter().any(|x| x == p));
    let mut out = Relations::default();
    if want(PART_INDEXES) {
        match index_rows(&session, driver).await {
            Ok(r) => out.indexes = Some(indexes_from_rows(&r)),
            Err(e) => out.errors.push(RelationError {
                part: PART_INDEXES.to_string(),
                message: e.message,
            }),
        }
    }
    if want(PART_FOREIGN_KEYS) {
        match fk_rows(&session, driver).await {
            Ok(r) => out.foreign_keys = Some(fks_from_rows(&r)),
            Err(e) => out.errors.push(RelationError {
                part: PART_FOREIGN_KEYS.to_string(),
                message: e.message,
            }),
        }
    }
    Ok(out)
}

#[cfg(test)]
#[path = "relations_tests.rs"]
mod tests;
