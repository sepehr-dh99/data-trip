//! DataTrip backend: Tauri builder, shared state and command registration.

pub mod ai;
pub mod app_menu;
pub mod commands;
pub mod ddl;
pub mod erd;
pub mod exit;
pub mod import;
pub mod perf;
pub mod registry;
pub mod schema_compare;
pub mod sources;
pub mod sqlfile;
pub mod updater;

pub use datatrip_core::{
    child_env, credentials, db, ddlgen, error, export, federation, fedsql, importfmt, model,
    profiles, session, ssh, store, vault, AppState,
};
use tauri::Manager;

pub fn run() {
    // macOS: native menu bar (custom items emit the "menu" event); Windows / Linux: none.
    app_menu::with_app_menu(tauri::Builder::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // v0.21: closing the window asks the frontend first (unsaved SQL files), see exit.rs.
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if exit::guards_close_of(window.label()) && exit::ask(window.app_handle(), "close")
                {
                    api.prevent_close();
                }
            }
        })
        .setup(|app| {
            let config_dir = app.path().app_config_dir()?;
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&config_dir)?;
            std::fs::create_dir_all(&data_dir)?;
            // Debug builds keep secrets in a private file so rebuilding never asks for the keychain
            // (DATATRIP_DEV_KEYCHAIN=1 uses the keychain like a release build).
            if cfg!(debug_assertions) && std::env::var_os("DATATRIP_DEV_KEYCHAIN").is_none() {
                datatrip_core::keychain::install(datatrip_core::keychain::dev_backend(
                    data_dir.join("dev-secrets.json"),
                ));
            }
            // macOS: the single keychain prompt (if any) comes now, not at the first connect.
            std::thread::spawn(datatrip_core::keychain::warm);
            let state = tauri::async_runtime::block_on(AppState::open(&config_dir, &data_dir))?;
            app.manage(ai::AiState::default());
            app.manage(updater::UpdaterState::default());
            app.manage(sqlfile::SqlFileRuns::default());
            app.manage(import::ImportRuns::default());
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_connections,
            commands::save_connection,
            commands::delete_connection,
            commands::test_connection,
            commands::open_session,
            commands::close_session,
            commands::introspect,
            commands::list_databases,
            commands::list_server_objects,
            commands::execute,
            commands::cancel,
            commands::set_auto_commit,
            commands::commit,
            commands::rollback,
            commands::apply_edits,
            commands::list_history,
            commands::prune_history,
            commands::clear_history,
            commands::count_history,
            commands::export_query,
            commands::export_query_with,
            commands::write_text_file,
            commands::read_text_file,
            commands::test_vault,
            commands::set_vault_token,
            commands::get_explorer_layout,
            commands::save_explorer_layout,
            commands::list_vault_profiles,
            commands::save_vault_profile,
            commands::delete_vault_profile,
            commands::vault_token_info,
            commands::renew_vault_token,
            commands::list_ssh_profiles,
            commands::save_ssh_profile,
            commands::delete_ssh_profile,
            commands::test_ssh_profile,
            commands::trust_ssh_host,
            commands::redis_scan,
            commands::redis_get,
            commands::redis_delete,
            commands::redis_set_ttl,
            commands::kafka_overview,
            commands::kafka_topic,
            commands::kafka_consume,
            commands::kafka_produce,
            commands::kafka_group,
            commands::kafka_reset_offsets,
            commands::kafka_create_topic,
            commands::kafka_delete_topic,
            registry::kafka_registry_test,
            registry::kafka_registry_subjects,
            registry::kafka_registry_subject,
            registry::kafka_registry_schema,
            registry::kafka_registry_check,
            registry::set_registry_secret,
            commands::get_settings,
            commands::save_settings,
            commands::get_workspace,
            commands::save_workspace,
            commands::get_saved_queries,
            commands::save_saved_queries,
            commands::reconnect_connection,
            commands::federated_execute,
            commands::vault_oidc_login,
            commands::vault_oidc_cancel,
            ai::ai_providers,
            ai::ai_generate,
            ai::ai_cancel,
            ai::ai_set_api_key,
            ai::ai_models,
            updater::update_status,
            updater::update_check,
            updater::update_download,
            updater::update_install,
            updater::update_open_page,
            exit::set_exit_guard,
            exit::app_exit,
            sqlfile::sql_file_read,
            sqlfile::sql_file_write,
            sqlfile::file_mtime,
            sqlfile::run_sql_file,
            sqlfile::run_sql_file_cancel,
            ddl::get_ddl,
            ddl::table_extras,
            erd::schema_relations,
            erd::write_binary_file,
            schema_compare::schema_snapshot,
            schema_compare::schema_compare,
            schema_compare::schema_migration,
            import::import_preview,
            import::import_run,
            import::import_cancel,
            perf::table_stats,
            perf::history_runs,
            perf::slow_history,
            perf::session_backend,
            sources::duplicate_connection,
            sources::export_data_sources,
            sources::import_sources_preview,
            sources::import_data_sources,
            sources::data_source_transfer_policy,
        ])
        .build(tauri::generate_context!())
        .expect("error while building DataTrip")
        .run(|app, event| {
            // v0.21: an exit without a code (e.g. the system quitting the app) asks the frontend while the window is
            // still there; app_exit and the updater's restart carry a code and always go through.
            if let tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } = &event
            {
                if app.get_webview_window(exit::MAIN_WINDOW).is_some() && exit::ask(app, "quit") {
                    api.prevent_exit();
                }
            }
        });
}
