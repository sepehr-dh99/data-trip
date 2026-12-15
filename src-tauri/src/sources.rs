//! Desktop adapter for data source Duplicate / Export / Import (v0.26, board AF). Secrets stay in the OS keychain;
//! the export file text goes back to the frontend, which saves it with the system file dialog.

use crate::{error::AppResult, AppState};
use datatrip_core::source_ops as shared;
use datatrip_core::source_transfer::{
    DuplicateResult, ExportResult, FolderMode, ImportChoice, ImportOutcome, ImportPreview,
    SourceExportOptions, TransferPolicy,
};
use tauri::State;

#[tauri::command]
pub async fn duplicate_connection(
    state: State<'_, AppState>,
    id: String,
    name: String,
    folder: Option<String>,
    copy_secrets: bool,
) -> AppResult<DuplicateResult> {
    shared::duplicate_connection(&state, id, name, folder, copy_secrets).await
}

#[tauri::command]
pub async fn export_data_sources(
    state: State<'_, AppState>,
    ids: Vec<String>,
    options: SourceExportOptions,
    passphrase: Option<String>,
    exported_by: String,
) -> AppResult<ExportResult> {
    shared::export_data_sources(&state, ids, options, passphrase, exported_by).await
}

#[tauri::command]
pub async fn import_sources_preview(
    state: State<'_, AppState>,
    text: String,
    passphrase: Option<String>,
) -> AppResult<ImportPreview> {
    shared::import_sources_preview(&state, text, passphrase, true).await
}

#[tauri::command]
pub async fn import_data_sources(
    state: State<'_, AppState>,
    text: String,
    passphrase: Option<String>,
    choices: Vec<ImportChoice>,
    folders: FolderMode,
) -> AppResult<ImportOutcome> {
    let plan = shared::import_plan(&state, text, passphrase, true, choices, folders).await?;
    shared::import_commit(&state, plan).await
}

#[tauri::command]
pub async fn data_source_transfer_policy() -> AppResult<TransferPolicy> {
    Ok(shared::desktop_policy())
}
