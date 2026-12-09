//! Desktop adapter for the performance insights operations (v0.24, board AC).

use crate::{error::AppResult, model::HistoryEntry, AppState};
use datatrip_core::perf as shared;
pub use shared::TableStat;
use tauri::State;

#[tauri::command]
pub async fn table_stats(
    state: State<'_, AppState>,
    session_id: String,
    schema: Option<String>,
) -> AppResult<Vec<TableStat>> {
    shared::table_stats(&state, session_id, schema).await
}

#[tauri::command]
pub async fn history_runs(
    state: State<'_, AppState>,
    connection_id: Option<String>,
    sql: String,
    limit: u32,
) -> AppResult<Vec<HistoryEntry>> {
    shared::history_runs(&state, connection_id, sql, limit).await
}

#[tauri::command]
pub async fn slow_history(
    state: State<'_, AppState>,
    connection_id: Option<String>,
    search: Option<String>,
    min_elapsed_ms: i64,
    limit: u32,
) -> AppResult<Vec<HistoryEntry>> {
    shared::slow_history(&state, connection_id, search, min_elapsed_ms, limit).await
}

#[tauri::command]
pub async fn session_backend(
    state: State<'_, AppState>,
    session_id: String,
) -> AppResult<Option<i64>> {
    shared::session_backend(&state, session_id).await
}
