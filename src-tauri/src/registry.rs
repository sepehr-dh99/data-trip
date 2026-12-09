//! Desktop adapter for the Kafka schema registry operations (v0.24, board AD).

use crate::{error::AppResult, model::ConnectionConfig, AppState};
use datatrip_core::kafka_registry as shared;
pub use shared::{
    RegistryCheck, RegistryProduceCheck, RegistrySchemaText, RegistrySubjectDetail,
    RegistrySubjects,
};
use tauri::State;

#[tauri::command]
pub async fn kafka_registry_test(
    state: State<'_, AppState>,
    config: ConnectionConfig,
    password: Option<String>,
    registry_secret: Option<String>,
) -> AppResult<RegistryCheck> {
    shared::kafka_registry_test(&state, config, password, registry_secret).await
}

#[tauri::command]
pub async fn kafka_registry_subjects(
    state: State<'_, AppState>,
    session_id: String,
) -> AppResult<RegistrySubjects> {
    shared::kafka_registry_subjects(&state, session_id).await
}

#[tauri::command]
pub async fn kafka_registry_subject(
    state: State<'_, AppState>,
    session_id: String,
    subject: String,
) -> AppResult<RegistrySubjectDetail> {
    shared::kafka_registry_subject(&state, session_id, subject).await
}

#[tauri::command]
pub async fn kafka_registry_schema(
    state: State<'_, AppState>,
    session_id: String,
    subject: String,
    version: Option<i64>,
) -> AppResult<RegistrySchemaText> {
    shared::kafka_registry_schema(&state, session_id, subject, version).await
}

#[tauri::command]
pub async fn kafka_registry_check(
    state: State<'_, AppState>,
    session_id: String,
    subject: String,
    version: Option<i64>,
    value: Option<String>,
) -> AppResult<RegistryProduceCheck> {
    shared::kafka_registry_check(&state, session_id, subject, version, value).await
}

#[tauri::command]
pub async fn set_registry_secret(
    state: State<'_, AppState>,
    connection_id: String,
    secret: String,
) -> AppResult<()> {
    shared::set_registry_secret(&state, connection_id, secret).await
}
