//! `table_stats` (v0.24, board AC): row estimates, total size and last analyze / autoanalyze of every table of a
//! session's database (or one schema). The queries are the pure, coverage-gated `table_stats_sql`; they run on the
//! given session through `Session::execute` (one read-only statement each, no history), so they pass the
//! read-only guard of read-only sessions and never write.

use crate::db;
use crate::error::{AppError, AppResult};
use crate::model::Driver;
use crate::session::Session;
use crate::table_stats_sql::{self as q, StatRow};
use crate::AppState;
use serde::{Deserialize, Serialize};
use std::sync::Arc;

/// One table's statistics (wire type, mirrored in `src/types.ts`). Unknown values are null.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableStat {
    pub schema: String,
    pub name: String,
    /// Planner / storage-engine estimate (PostgreSQL reltuples, MySQL TABLE_ROWS, SQL Server partition row
    /// count, SQLite sqlite_stat1); null when the server has none (never analyzed).
    pub rows: Option<i64>,
    /// Table + indexes (+ TOAST) in bytes; null where not available (SQLite, partitioned parents).
    pub total_bytes: Option<i64>,
    /// ISO 8601 UTC of the last manual ANALYZE (PostgreSQL), statistics recalculation (MySQL InnoDB, when
    /// `mysql.innodb_table_stats` is readable) or newest statistics update (SQL Server).
    pub last_analyze: Option<String>,
    /// PostgreSQL only: the last autovacuum ANALYZE.
    pub last_autoanalyze: Option<String>,
}

impl From<StatRow> for TableStat {
    fn from(r: StatRow) -> Self {
        TableStat {
            schema: r.schema,
            name: r.name,
            rows: r.rows,
            total_bytes: r.total_bytes,
            last_analyze: r.last_analyze,
            last_autoanalyze: r.last_autoanalyze,
        }
    }
}

type Rows = Vec<Vec<Option<String>>>;

async fn rows(session: &Arc<Session>, sql: String) -> AppResult<Rows> {
    let r = session.execute(sql, 100_000).await?;
    Ok(r.rows
        .iter()
        .map(|row| row.iter().map(db::value_to_opt_string).collect())
        .collect())
}

/// Statistics of the tables of the session's database; `schema` limits them to one schema (MySQL: database).
pub async fn table_stats(
    state: &AppState,
    session_id: String,
    schema: Option<String>,
) -> AppResult<Vec<TableStat>> {
    let session = state.sessions.get(&session_id)?;
    let schema = schema.filter(|s| !s.trim().is_empty());
    let sch = schema.as_deref();
    let out: Vec<StatRow> = match session.config.driver {
        Driver::Postgres => q::stat_rows(&rows(&session, q::pg_table_stats(sch)).await?),
        Driver::Mysql => {
            let mut out = q::stat_rows(&rows(&session, q::mysql_table_stats(sch)).await?);
            // mysql.innodb_table_stats is often not readable: the times then stay unknown.
            if let Ok(times) = rows(&session, q::mysql_analyze_times(sch)).await {
                q::merge_analyze_times(&mut out, &times);
            }
            out
        }
        Driver::Mssql => match rows(&session, q::mssql_table_stats(sch)).await {
            Ok(r) => q::stat_rows(&r),
            // No VIEW DATABASE STATE: sys.partitions needs only metadata visibility.
            Err(_) => q::stat_rows(&rows(&session, q::mssql_table_stats_fallback(sch)).await?),
        },
        Driver::Sqlite => {
            let tables = rows(&session, q::SQLITE_TABLES.into()).await?;
            let has = rows(&session, q::SQLITE_HAS_STAT1.into()).await?;
            let stat1 = if q::sqlite_has_stat1(&has) {
                rows(&session, q::SQLITE_STAT1_ROWS.into()).await?
            } else {
                Vec::new()
            };
            q::sqlite_stat_rows(&tables, &stat1)
        }
        Driver::Redis | Driver::Kafka => {
            return Err(AppError::new(
                "Table statistics are available for PostgreSQL, MySQL, SQL Server and SQLite data sources.",
            ))
        }
    };
    Ok(out.into_iter().map(TableStat::from).collect())
}
