//! Desktop IPC for the shared AI providers.

use crate::error::AppResult;
use datatrip_core::ai as shared;
pub use shared::{AiModels, AiProviderStatus, AiRequest, AiResult, AiState};
use tauri::State;

#[tauri::command]
pub async fn ai_providers(state: State<'_, AiState>) -> AppResult<Vec<AiProviderStatus>> {
    shared::ai_providers(&state).await
}

#[tauri::command]
pub async fn ai_generate(state: State<'_, AiState>, request: AiRequest) -> AppResult<AiResult> {
    shared::ai_generate(&state, request).await
}

#[tauri::command]
pub async fn ai_models(
    state: State<'_, AiState>,
    provider: String,
    base_url: Option<String>,
    refresh: Option<bool>,
) -> AppResult<AiModels> {
    shared::ai_models(&state, provider, base_url, refresh).await
}

#[tauri::command]
pub async fn ai_cancel(state: State<'_, AiState>) -> AppResult<()> {
    shared::ai_cancel(&state).await
}

#[tauri::command]
pub async fn ai_set_api_key(state: State<'_, AiState>, key: Option<String>) -> AppResult<()> {
    shared::ai_set_api_key(&state, key).await
}
