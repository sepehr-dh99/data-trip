//! Performance insights (v0.24, board AC): the history side of slow-query detection. Runs of one normalized query
//! (`query_fingerprint`) and the slow runs of the local query history; nothing here touches a user database. The
//! server-side insights SQL is built in TypeScript (`src/ui/perfSql.ts`) and runs through `execute` on the
//! Performance tab's own session; table statistics are `table_stats`.

use crate::error::AppResult;
use crate::model::HistoryEntry;
use crate::AppState;

pub use crate::table_stats::{table_stats, TableStat};

/// Runs of the same normalized query as `sql` (one connection, or all when null), newest first.
pub async fn history_runs(
    state: &AppState,
    connection_id: Option<String>,
    sql: String,
    limit: u32,
) -> AppResult<Vec<HistoryEntry>> {
    state.store.history_runs(connection_id, &sql, limit).await
}

/// History entries that took at least `min_elapsed_ms`, newest first (History › Slow only, My slow queries).
pub async fn slow_history(
    state: &AppState,
    connection_id: Option<String>,
    search: Option<String>,
    min_elapsed_ms: i64,
    limit: u32,
) -> AppResult<Vec<HistoryEntry>> {
    state
        .store
        .slow_history(connection_id, search, min_elapsed_ms, limit)
        .await
}

/// The server id of a session's connection (PostgreSQL pid, MySQL connection id, SQL Server session id) — the
/// Still running card asks a second session what that one waits on. Sends nothing; null when unknown.
pub async fn session_backend(state: &AppState, session_id: String) -> AppResult<Option<i64>> {
    Ok(state.sessions.get(&session_id)?.backend_id())
}
