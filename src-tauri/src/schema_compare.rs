//! Desktop adapter of schema compare (board AA): the per-part catalog snapshot of a schema and the pure
//! comparison / migration script (`datatrip_core::schema_compare`). The script is only ever shown and opened
//! in a console; nothing here changes a database.

use crate::{error::AppResult, AppState};
use datatrip_core::schema_compare as shared;
use datatrip_core::schema_diff::CompareOptions;
use datatrip_core::schema_migrate::{Labels, Script, ScriptOptions};
use datatrip_core::schema_model::SchemaSnapshot;
use tauri::State;

#[tauri::command]
pub async fn schema_snapshot(
    state: State<'_, AppState>,
    session_id: String,
    schema: String,
    parts: Option<Vec<String>>,
) -> AppResult<SchemaSnapshot> {
    datatrip_core::schema_snapshot::schema_snapshot(&state, session_id, schema, parts).await
}

#[tauri::command]
pub async fn schema_compare(
    source: Vec<SchemaSnapshot>,
    target: Vec<SchemaSnapshot>,
    options: CompareOptions,
    script: ScriptOptions,
    labels: Labels,
) -> AppResult<shared::CompareResult> {
    shared::schema_compare(source, target, options, script, labels)
}

#[tauri::command]
pub async fn schema_migration(
    source: Vec<SchemaSnapshot>,
    target: Vec<SchemaSnapshot>,
    options: CompareOptions,
    script: ScriptOptions,
    labels: Labels,
    selected: Vec<String>,
) -> AppResult<Script> {
    shared::schema_migration(source, target, options, script, labels, selected)
}
