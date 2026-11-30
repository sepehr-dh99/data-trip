//! Desktop adapter for shared sqlfile operations.

use crate::{error::AppResult, AppState};
use datatrip_core::sqlfile as shared;
pub use shared::{FileStat, RunOptions, RunProgress, SqlFileRuns, TextFile, WriteResult};
use tauri::{AppHandle, Emitter, State};

#[tauri::command]
pub async fn sql_file_read(path: String) -> AppResult<TextFile> {
    shared::sql_file_read(path).await
}

#[tauri::command]
pub async fn sql_file_write(
    path: String,
    text: String,
    expected_mtime_ms: Option<f64>,
    bom: Option<bool>,
) -> AppResult<WriteResult> {
    shared::sql_file_write(path, text, expected_mtime_ms, bom).await
}

#[tauri::command]
pub async fn file_mtime(path: String) -> AppResult<Option<FileStat>> {
    shared::file_mtime(path).await
}

#[tauri::command]
pub async fn run_sql_file(
    app: AppHandle,
    state: State<'_, AppState>,
    runs: State<'_, SqlFileRuns>,
    session_id: String,
    path: String,
    options: RunOptions,
    run_id: String,
) -> AppResult<RunProgress> {
    shared::run_sql_file(
        &|progress| {
            let _ = app.emit(shared::PROGRESS_EVENT, progress);
        },
        &state,
        &runs,
        session_id,
        path,
        options,
        run_id,
    )
    .await
}

#[tauri::command]
pub async fn run_sql_file_cancel(runs: State<'_, SqlFileRuns>, run_id: String) -> AppResult<()> {
    shared::run_sql_file_cancel(&runs, run_id).await
}
