//! Desktop adapter for shared ddl operations.

use crate::{error::AppResult, AppState};
use datatrip_core::ddl as shared;
pub use shared::{DdlRequest, TableExtras};
use tauri::State;

#[tauri::command]
pub async fn get_ddl(
    state: State<'_, AppState>,
    session_id: String,
    request: DdlRequest,
) -> AppResult<String> {
    shared::get_ddl(&state, session_id, request).await
}

#[tauri::command]
pub async fn table_extras(
    state: State<'_, AppState>,
    session_id: String,
    schema: Option<String>,
    table: String,
) -> AppResult<TableExtras> {
    shared::table_extras(&state, session_id, schema, table).await
}
