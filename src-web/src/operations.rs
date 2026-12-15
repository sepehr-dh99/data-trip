//! Versioned, explicitly registered operations and their hosted policy.
use crate::files::{self, Purpose};
use crate::runtime::{BrowserSession, Runtime, WebError, WebResult};
use axum::{extract::State, http::StatusCode, routing::post, Router};
use datatrip_core::{
    ai::{self, AiRequest},
    commands as core,
    import::{self, ImportFormat, ImportRequest},
    kafka_registry as registry,
    model::{
        AuthMethod, ConnectionConfig, Driver, ExplorerLayout, ExportFormat, ExportOptions,
        FedSource, KafkaConsumeRequest, KafkaProduceRequest, RedisMode, RowEdit, SshProfile,
        VaultProfile,
    },
    sqlfile::{self, RunOptions},
};
use serde_json::Value;
use std::{
    net::{IpAddr, SocketAddr},
    sync::Arc,
    time::Duration,
};

// Each entry defines its own typed HTTP handler. No command-name router or IPC bridge.
macro_rules! operations {
    ($(
        $name:ident ($runtime:ident, $session:ident $(, $arg:ident: $kind:ty)* $(,)?) $body:block
    )*) => {
        pub fn routes() -> Router<Arc<Runtime>> {
            Router::new()$(.route(concat!("/operations/", stringify!($name)), post($name)))*
        }
        $(
            async fn $name(
                State($runtime): State<Arc<Runtime>>, request: axum::extract::Request,
            ) -> WebResult<axum::response::Response> {
                // Authorize before reading the body.
                let $session = $runtime.authorized(request.headers()).await?;
                let body = read_json(request).await?;
                #[derive(serde::Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct Args { $($arg: $kind,)* }
                let Args { $($arg,)* } = serde_json::from_value(body).map_err(|_| invalid_arguments())?;
                let _permit = if matches!(stringify!($name), "cancel" | "close_session" | "import_cancel" | "run_sql_file_cancel" | "ai_cancel" | "vault_oidc_cancel") {
                    None
                } else {
                    let busy = |_| WebError::new(StatusCode::TOO_MANY_REQUESTS, "Too many active workspace operations");
                    Some(($session.jobs.try_acquire().map_err(busy)?, $session.workspace.jobs.try_acquire().map_err(busy)?))
                };
                let value = async { $body }.await?;
                bounded_json(&value)
            }
        )*
    };
}

fn check_secret(secret: Option<&str>) -> WebResult<()> {
    if secret.is_some_and(|secret| secret.len() > 16 * 1024) {
        return Err(WebError::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Credential exceeds the size limit",
        ));
    }
    Ok(())
}

/// Largest operation request (SQL text, file contents written through `write_text_file`).
const OPERATION_BODY_LIMIT: usize = 10 * 1024 * 1024;

async fn read_json(request: axum::extract::Request) -> WebResult<Value> {
    let json = request
        .headers()
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.trim_start().starts_with("application/json"));
    if !json {
        return Err(invalid_arguments());
    }
    let bytes = axum::body::to_bytes(request.into_body(), OPERATION_BODY_LIMIT)
        .await
        .map_err(|_| {
            WebError::new(
                StatusCode::PAYLOAD_TOO_LARGE,
                "Request exceeds the size limit",
            )
        })?;
    serde_json::from_slice(&bytes).map_err(|_| invalid_arguments())
}

/// Audit line for an outbound connection attempt: driver and target only, never credentials.
fn audit_target(session: &BrowserSession, action: &str, config: &ConnectionConfig) {
    let target = match config.driver {
        Driver::Sqlite => "workspace-file".to_owned(),
        Driver::Redis
            if config
                .redis
                .as_ref()
                .is_some_and(|redis| redis.mode == RedisMode::Sentinel) =>
        {
            config
                .redis
                .as_ref()
                .map(|redis| redis.sentinels.join(","))
                .unwrap_or_default()
        }
        _ => format!(
            "{}:{}",
            config.host.as_deref().unwrap_or_default(),
            config.port.map(|port| port.to_string()).unwrap_or_default()
        ),
    };
    let via = if config
        .ssh_profile_id
        .as_deref()
        .is_some_and(|id| !id.trim().is_empty())
    {
        "ssh"
    } else {
        "direct"
    };
    crate::runtime::audit(
        action,
        &[
            ("workspace", &session.workspace.id.to_string()),
            (
                "driver",
                &format!("{:?}", config.driver).to_ascii_lowercase(),
            ),
            ("target", &target),
            ("via", via),
        ],
    );
}

/// v0.24: audit line for a schema-registry test: the registry host only, never credentials.
fn audit_registry(session: &BrowserSession, config: &ConnectionConfig) {
    let target = registry::settings(config)
        .and_then(|r| url::Url::parse(r.url.trim()).ok())
        .map(|u| {
            format!(
                "{}:{}",
                u.host_str().unwrap_or_default(),
                u.port_or_known_default().unwrap_or_default()
            )
        })
        .unwrap_or_default();
    crate::runtime::audit(
        "registry-test",
        &[
            ("workspace", &session.workspace.id.to_string()),
            ("target", &target),
        ],
    );
}

fn invalid_arguments() -> WebError {
    WebError::new(StatusCode::BAD_REQUEST, "Invalid operation arguments")
}

fn bounded_json(value: &impl serde::Serialize) -> WebResult<axum::response::Response> {
    use axum::response::IntoResponse;
    struct Limited(Vec<u8>);
    impl std::io::Write for Limited {
        fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
            if self.0.len() + data.len() > 16 * 1024 * 1024 {
                return Err(std::io::Error::other("Response exceeds 16 MiB"));
            }
            self.0.extend_from_slice(data);
            Ok(data.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let mut body = Limited(Vec::new());
    serde_json::to_writer(&mut body, value)
        .map_err(|_| WebError::new(StatusCode::PAYLOAD_TOO_LARGE, "Response exceeds 16 MiB"))?;
    Ok((
        [(axum::http::header::CONTENT_TYPE, "application/json")],
        body.0,
    )
        .into_response())
}

fn validated_config(runtime: &Runtime, config: &ConnectionConfig) -> WebResult<()> {
    if serde_json::to_vec(config).map_or(true, |bytes| bytes.len() > 64 * 1024)
        || config.id.len() > 128
        || config.name.len() > 512
        || config.database.as_ref().is_some_and(|db| db.len() > 512)
        || config
            .username
            .as_ref()
            .is_some_and(|user| user.len() > 512)
        || (config.file_path.is_some() != (config.driver == Driver::Sqlite))
    {
        return Err(WebError::new(
            StatusCode::BAD_REQUEST,
            "This connection uses options unavailable on the hosted runtime",
        ));
    }
    let allowed = runtime.config.restricted_database_endpoints();
    let port = match config.driver {
        Driver::Postgres => 5432,
        Driver::Mysql => 3306,
        Driver::Mssql => 1433,
        Driver::Redis => 6379,
        Driver::Sqlite => return Ok(()),
        Driver::Kafka => {
            if !runtime.config.kafka_network_policy {
                return Err(WebError::new(
                    StatusCode::FORBIDDEN,
                    "Kafka requires a deployment network policy for discovered brokers",
                ));
            }
            let bootstrap = config
                .host
                .as_deref()
                .unwrap_or_default()
                .split(',')
                .map(str::trim);
            return check_endpoints(allowed, bootstrap, config.port.unwrap_or(9092));
        }
    };
    if let Some(redis) = &config.redis {
        if config.driver == Driver::Redis && redis.mode == RedisMode::Sentinel {
            return check_endpoints(allowed, redis.sentinels.iter().map(String::as_str), 26379);
        }
    }
    // PostgreSQL treats a host starting with "/" as a local Unix socket directory.
    if config.driver == Driver::Postgres
        && config
            .host
            .as_deref()
            .is_some_and(|host| host.starts_with('/'))
    {
        return Err(WebError::new(
            StatusCode::BAD_REQUEST,
            "Hosted PostgreSQL connections require a TCP host",
        ));
    }
    let Some(allowed) = allowed else {
        return Ok(());
    };
    let ip = config
        .host
        .as_deref()
        .and_then(|host| host.parse::<IpAddr>().ok());
    if ip.is_some_and(|ip| allowed.contains(&SocketAddr::new(ip, config.port.unwrap_or(port)))) {
        return Ok(());
    }
    Err(WebError::new(
        StatusCode::FORBIDDEN,
        "Database address is outside the instance's allowed endpoints",
    ))
}

fn check_endpoints<'a>(
    allowed: Option<&[SocketAddr]>,
    entries: impl Iterator<Item = &'a str>,
    port: u16,
) -> WebResult<()> {
    let addresses: Vec<_> = entries.take(17).collect();
    if !addresses.is_empty()
        && addresses.len() <= 16
        && allowed.is_none_or(|allowed| {
            addresses.iter().all(|address| {
                let endpoint = address.parse::<SocketAddr>().ok().or_else(|| {
                    address
                        .trim_matches(['[', ']'])
                        .parse::<IpAddr>()
                        .ok()
                        .map(|ip| SocketAddr::new(ip, port))
                });
                endpoint.is_some_and(|endpoint| allowed.contains(&endpoint))
            })
        })
    {
        return Ok(());
    }
    Err(WebError::new(
        StatusCode::FORBIDDEN,
        "Database addresses are outside the instance's allowed endpoints",
    ))
}

async fn validate_saved(runtime: &Runtime, session: &BrowserSession, id: &str) -> WebResult<()> {
    validated_config(runtime, &session.core.store.get_connection(id).await?)
}

async fn validate_credentials(
    session: &BrowserSession,
    config: &ConnectionConfig,
) -> WebResult<()> {
    if config.auth_method == AuthMethod::Vault {
        let vault = config.vault.as_ref().ok_or_else(invalid_arguments)?;
        session
            .core
            .creds
            .prepare_vault(vault, &config.id, true)
            .await?;
    }
    if let Some(id) = &config.ssh_profile_id {
        session.core.profiles.get_ssh(id).await?;
    }
    Ok(())
}

/// v0.26: hosted checks of an import before anything is written: every data source passes the same validation as
/// Save (endpoints, workspace files, Vault server policy), every new SSH configuration the SSH endpoint list.
async fn validate_import(
    runtime: &Runtime,
    session: &BrowserSession,
    plan: &datatrip_core::source_transfer::ImportPlan,
) -> WebResult<()> {
    for profile in &plan.new_ssh {
        crate::runtime::ssh_profile_files(
            &session.workspace.dir,
            &runtime.config.ssh_endpoints,
            profile,
        )?;
    }
    for profile in &plan.new_vault {
        session
            .core
            .creds
            .authorize_vault(datatrip_core::vault::config_from_profile(profile))?;
    }
    for write in &plan.writes {
        validated_config(runtime, &write.config)?;
        files::database_files(&session.workspace.dir, &write.config).map_err(|e| {
            datatrip_core::error::AppError::new(format!("“{}”: {}", write.config.name, e.message))
        })?;
        if let Some(vault) = write
            .config
            .vault
            .as_ref()
            .filter(|_| write.config.auth_method == AuthMethod::Vault)
        {
            let new_profile = vault
                .profile_id
                .as_deref()
                .and_then(|id| plan.new_vault.iter().find(|p| p.id == id));
            match new_profile {
                Some(p) => {
                    session
                        .core
                        .creds
                        .authorize_vault(datatrip_core::vault::merge_profile(vault, p))?;
                }
                None => {
                    session.core.creds.prepare_vault(vault, "", true).await?;
                }
            }
        }
    }
    Ok(())
}

async fn run_on_session<T>(
    session: &BrowserSession,
    id: &str,
    run: impl std::future::Future<Output = datatrip_core::error::AppResult<T>>,
) -> WebResult<T> {
    match tokio::time::timeout(Duration::from_secs(60), run).await {
        Ok(result) => Ok(result?),
        Err(_) => {
            if let Some(connection) = session.core.sessions.remove(id) {
                let _ = tokio::time::timeout(Duration::from_secs(2), connection.close()).await;
            }
            Err(WebError::new(
                StatusCode::GATEWAY_TIMEOUT,
                "Operation timed out and the connection was closed; its outcome may be unknown",
            ))
        }
    }
}

operations! {
    get_settings(_rt, s) { Ok::<_, WebError>(core::get_settings(&s.core).await?) }
    save_settings(_rt, s, settings: Value) { Ok::<_, WebError>(core::save_settings(&s.core, settings).await?) }
    get_workspace(_rt, s) { Ok::<_, WebError>(core::get_workspace(&s.core).await?) }
    save_workspace(_rt, s, workspace: Value) { Ok::<_, WebError>(core::save_workspace(&s.core, workspace).await?) }
    get_saved_queries(_rt, s) { Ok::<_, WebError>(core::get_saved_queries(&s.core).await?) }
    save_saved_queries(_rt, s, library: Value) { Ok::<_, WebError>(core::save_saved_queries(&s.core, library).await?) }
    get_explorer_layout(_rt, s) { Ok::<_, WebError>(core::get_explorer_layout(&s.core).await?) }
    save_explorer_layout(_rt, s, layout: ExplorerLayout) { Ok::<_, WebError>(core::save_explorer_layout(&s.core, layout).await?) }
    list_connections(_rt, s) { Ok::<_, WebError>(core::list_connections(&s.core).await?) }
    save_connection(rt, s, config: ConnectionConfig, password: Option<String>, sentinel_password: Option<String>) {
        check_secret(password.as_deref())?;
        check_secret(sentinel_password.as_deref())?;
        validated_config(&rt, &config)?;
        files::database_files(&s.workspace.dir, &config)?;
        let _opening = s.workspace.mutating_connections.lock().await;
        validate_credentials(&s, &config).await?;
        Ok::<_, WebError>(core::save_connection(&s.core, config, password, sentinel_password).await?)
    }
    delete_connection(_rt, s, id: String) {
        let _opening = s.workspace.mutating_connections.lock().await;
        Ok::<_, WebError>(core::delete_connection(&s.core, id).await?)
    }
    list_vault_profiles(_rt, s) { Ok::<_, WebError>(core::list_vault_profiles(&s.core).await?) }
    save_vault_profile(_rt, s, profile: VaultProfile, token: Option<String>) {
        check_secret(token.as_deref())?;
        if serde_json::to_vec(&profile).map_or(true, |bytes| bytes.len() > 16 * 1024) { return Err(invalid_arguments()); }
        let _mutation = s.workspace.mutating_connections.lock().await;
        s.core.creds.authorize_vault(datatrip_core::vault::config_from_profile(&profile))?;
        Ok::<_, WebError>(core::save_vault_profile(&s.core, profile, token).await?)
    }
    delete_vault_profile(_rt, s, id: String) {
        let _mutation = s.workspace.mutating_connections.lock().await;
        Ok::<_, WebError>(core::delete_vault_profile(&s.core, id).await?)
    }
    vault_token_info(_rt, s, profile: VaultProfile, token: Option<String>) {
        Ok::<_, WebError>(core::vault_token_info(&s.core, profile, token).await?)
    }
    renew_vault_token(_rt, s, profile_id: String) {
        Ok::<_, WebError>(core::renew_vault_token(&s.core, profile_id).await?)
    }
    vault_oidc_login(rt, s, profile_id: String, role: Option<String>) {
        crate::vault_oidc::begin(&rt, &s, profile_id, role).await
    }
    vault_oidc_cancel(_rt, s) {
        s.vault_oidc.cancel().await;
        Ok::<_, WebError>(())
    }
    test_vault(_rt, s, config: ConnectionConfig, vault_token: Option<String>) {
        Ok::<_, WebError>(core::test_vault(&s.core, config, vault_token).await?)
    }
    set_vault_token(_rt, s, connection_id: String, token: String) {
        check_secret(Some(&token))?;
        Ok::<_, WebError>(core::set_vault_token(&s.core, connection_id, token).await?)
    }
    list_ssh_profiles(_rt, s) { Ok::<_, WebError>(core::list_ssh_profiles(&s.core).await?) }
    save_ssh_profile(rt, s, profile: SshProfile, secret: Option<String>) {
        check_secret(secret.as_deref())?;
        if serde_json::to_vec(&profile).map_or(true, |bytes| bytes.len() > 16 * 1024) { return Err(invalid_arguments()); }
        crate::runtime::ssh_profile_files(&s.workspace.dir, &rt.config.ssh_endpoints, &profile)?;
        let _mutation = s.workspace.mutating_connections.lock().await;
        Ok::<_, WebError>(core::save_ssh_profile(&s.core, profile, secret).await?)
    }
    delete_ssh_profile(_rt, s, id: String) {
        let _mutation = s.workspace.mutating_connections.lock().await;
        Ok::<_, WebError>(core::delete_ssh_profile(&s.core, id).await?)
    }
    test_ssh_profile(_rt, s, profile: SshProfile, secret: Option<String>) {
        Ok::<_, WebError>(core::test_ssh_profile(&s.core, profile, secret).await?)
    }
    trust_ssh_host(rt, s, host: String, port: u16, fingerprint: String) {
        let address = host.parse::<IpAddr>().ok().map(|ip| SocketAddr::new(ip, port));
        if !address.is_some_and(|address| rt.config.ssh_endpoints.contains(&address)) {
            return Err(WebError::new(StatusCode::FORBIDDEN, "SSH server is outside the instance's allowed endpoints"));
        }
        Ok::<_, WebError>(core::trust_ssh_host(&s.core, host, port, fingerprint).await?)
    }
    ai_providers(_rt, s) { Ok::<_, WebError>(ai::ai_providers(&s.ai).await?) }
    ai_cancel(_rt, s) { Ok::<_, WebError>(ai::ai_cancel(&s.ai).await?) }
    ai_set_api_key(_rt, s, key: Option<String>) {
        check_secret(key.as_deref())?;
        Ok::<_, WebError>(ai::ai_set_api_key(&s.ai, key).await?)
    }
    ai_models(_rt, s, provider: String, base_url: Option<String>, refresh: Option<bool>) {
        Ok::<_, WebError>(ai::ai_models(&s.ai, provider, base_url, refresh).await?)
    }
    ai_generate(_rt, s, request: AiRequest, source_ids: Vec<String>) {
        if request.schema_context.len() > 100_000 || request.prompt.len() > 64_000 {
            return Err(invalid_arguments());
        }
        if source_ids.is_empty() || source_ids.len() > 32 { return Err(invalid_arguments()); }
        let settings = core::get_settings(&s.core).await?;
        for id in source_ids {
            let mut config = s.core.store.get_connection(&id).await?;
            s.core.creds.enforce_read_only(&mut config);
            if settings.pointer("/ai/blockProd") != Some(&Value::Bool(false)) && ai::source_blocks_ai(&config) {
                return Err(WebError::new(StatusCode::FORBIDDEN, "AI is blocked for this production data source"));
            }
        }
        tokio::select! {
            _ = s.runs.stop.cancelled() => Err(WebError::unauthorized()),
            value = ai::ai_generate(&s.ai, request) => Ok::<_, WebError>(value?),
        }
    }
    test_connection(rt, s, config: ConnectionConfig, password: Option<String>, vault_token: Option<String>, sentinel_password: Option<String>) {
        validated_config(&rt, &config)?;
        files::database_files(&s.workspace.dir, &config)?;
        audit_target(&s, "connection-test", &config);
        Ok::<_, WebError>(core::test_connection(&s.core, config, password, vault_token, sentinel_password).await?)
    }
    open_session(rt, s, connection_id: String, database: Option<String>) {
        let _opening = s.opening.lock().await;
        if s.jobs.is_closed() { return Err(WebError::unauthorized()); }
        if s.core.sessions.count() >= 16 {
            return Err(WebError::new(StatusCode::TOO_MANY_REQUESTS, "Connection limit reached"));
        }
        let _mutation = s.workspace.mutating_connections.lock().await;
        validate_saved(&rt, &s, &connection_id).await?;
        audit_target(&s, "connection-open", &s.core.store.get_connection(&connection_id).await?);
        Ok::<_, WebError>(core::open_session(&s.core, connection_id, database).await?)
    }
    close_session(_rt, s, session_id: String) { Ok::<_, WebError>(core::close_session(&s.core, session_id).await?) }
    introspect(_rt, s, session_id: String) { run_on_session(&s, &session_id, core::introspect(&s.core, session_id.clone())).await }
    list_databases(_rt, s, session_id: String) { run_on_session(&s, &session_id, core::list_databases(&s.core, session_id.clone())).await }
    list_server_objects(_rt, s, session_id: String) { run_on_session(&s, &session_id, core::list_server_objects(&s.core, session_id.clone())).await }
    execute(_rt, s, session_id: String, sql: String, max_rows: u32, history: Option<bool>) {
        if sql.len() > 256 * 1024 { return Err(invalid_arguments()); }
        run_on_session(&s, &session_id, core::execute(&s.core, session_id.clone(), sql, max_rows.min(10_001), history)).await
    }
    cancel(_rt, s, session_id: String) { Ok::<_, WebError>(core::cancel(&s.core, session_id).await?) }
    set_auto_commit(_rt, s, session_id: String, auto_commit: bool) {
        run_on_session(&s, &session_id, core::set_auto_commit(&s.core, session_id.clone(), auto_commit)).await
    }
    commit(_rt, s, session_id: String) { run_on_session(&s, &session_id, core::commit(&s.core, session_id.clone())).await }
    rollback(_rt, s, session_id: String) { run_on_session(&s, &session_id, core::rollback(&s.core, session_id.clone())).await }
    apply_edits(_rt, s, session_id: String, edits: Vec<RowEdit>) {
        run_on_session(&s, &session_id, core::apply_edits(&s.core, session_id.clone(), edits)).await
    }
    list_history(_rt, s, connection_id: Option<String>, search: Option<String>, limit: u32) {
        Ok::<_, WebError>(core::list_history(&s.core, connection_id, search, limit.min(500)).await?)
    }
    prune_history(_rt, s, days: u32) { Ok::<_, WebError>(core::prune_history(&s.core, days).await?) }
    clear_history(_rt, s, connection_id: Option<String>) { Ok::<_, WebError>(core::clear_history(&s.core, connection_id).await?) }
    count_history(_rt, s, connection_id: Option<String>) { Ok::<_, WebError>(core::count_history(&s.core, connection_id).await?) }
    reconnect_connection(_rt, s, connection_id: String) {
        Ok::<_, WebError>(core::reconnect_connection(&s.core, connection_id).await?)
    }
    federated_execute(rt, s, sources: Vec<FedSource>, sql: String, max_rows: u32) {
        if sources.len() > 8 || sql.len() > 256 * 1024 { return Err(invalid_arguments()); }
        let _mutation = s.workspace.mutating_connections.lock().await;
        for source in &sources { validate_saved(&rt, &s, &source.connection_id).await?; }
        tokio::time::timeout(Duration::from_secs(60), core::federated_execute(&s.core, sources, sql, max_rows.min(10_001)))
            .await.map_err(|_| WebError::new(StatusCode::GATEWAY_TIMEOUT, "Cross-source query timed out"))?
            .map_err(Into::into)
    }
    redis_scan(_rt, s, session_id: String, pattern: String, cursor: String, count: u32, key_type: Option<String>) {
        run_on_session(&s, &session_id, core::redis_scan(&s.core, session_id.clone(), pattern, cursor, count.min(5000), key_type)).await
    }
    redis_get(_rt, s, session_id: String, key: String, limit: u32) {
        run_on_session(&s, &session_id, core::redis_get(&s.core, session_id.clone(), key, limit.min(5000))).await
    }
    redis_delete(_rt, s, session_id: String, keys: Vec<String>) {
        run_on_session(&s, &session_id, core::redis_delete(&s.core, session_id.clone(), keys)).await
    }
    redis_set_ttl(_rt, s, session_id: String, key: String, ttl: Option<i64>) {
        run_on_session(&s, &session_id, core::redis_set_ttl(&s.core, session_id.clone(), key, ttl)).await
    }
    kafka_overview(_rt, s, session_id: String) {
        run_on_session(&s, &session_id, core::kafka_overview(&s.core, session_id.clone())).await
    }
    kafka_topic(_rt, s, session_id: String, topic: String) {
        run_on_session(&s, &session_id, core::kafka_topic(&s.core, session_id.clone(), topic)).await
    }
    kafka_consume(_rt, s, session_id: String, request: KafkaConsumeRequest) {
        run_on_session(&s, &session_id, core::kafka_consume(&s.core, session_id.clone(), request)).await
    }
    kafka_produce(_rt, s, session_id: String, request: KafkaProduceRequest) {
        run_on_session(&s, &session_id, core::kafka_produce(&s.core, session_id.clone(), request)).await
    }
    kafka_group(_rt, s, session_id: String, group_id: String) {
        run_on_session(&s, &session_id, core::kafka_group(&s.core, session_id.clone(), group_id)).await
    }
    kafka_reset_offsets(_rt, s, session_id: String, group_id: String, topic: String, to: String, value: Option<i64>) {
        run_on_session(&s, &session_id, core::kafka_reset_offsets(&s.core, session_id.clone(), group_id, topic, to, value)).await
    }
    kafka_create_topic(_rt, s, session_id: String, topic: String, partitions: i32, replication_factor: i32) {
        run_on_session(&s, &session_id, core::kafka_create_topic(&s.core, session_id.clone(), topic, partitions, replication_factor)).await
    }
    kafka_delete_topic(_rt, s, session_id: String, topic: String) {
        run_on_session(&s, &session_id, core::kafka_delete_topic(&s.core, session_id.clone(), topic)).await
    }
    kafka_registry_test(rt, s, config: ConnectionConfig, password: Option<String>, registry_secret: Option<String>) {
        check_secret(password.as_deref())?;
        check_secret(registry_secret.as_deref())?;
        validated_config(&rt, &config)?;
        files::database_files(&s.workspace.dir, &config)?;
        audit_registry(&s, &config);
        Ok::<_, WebError>(registry::kafka_registry_test(&s.core, config, password, registry_secret).await?)
    }
    kafka_registry_subjects(_rt, s, session_id: String) {
        run_on_session(&s, &session_id, registry::kafka_registry_subjects(&s.core, session_id.clone())).await
    }
    kafka_registry_subject(_rt, s, session_id: String, subject: String) {
        if subject.len() > 1024 { return Err(invalid_arguments()); }
        run_on_session(&s, &session_id, registry::kafka_registry_subject(&s.core, session_id.clone(), subject)).await
    }
    kafka_registry_schema(_rt, s, session_id: String, subject: String, version: Option<i64>) {
        if subject.len() > 1024 { return Err(invalid_arguments()); }
        run_on_session(&s, &session_id, registry::kafka_registry_schema(&s.core, session_id.clone(), subject, version)).await
    }
    kafka_registry_check(_rt, s, session_id: String, subject: String, version: Option<i64>, value: Option<String>) {
        if subject.len() > 1024 || value.as_ref().is_some_and(|v| v.len() > 1024 * 1024) { return Err(invalid_arguments()); }
        run_on_session(&s, &session_id, registry::kafka_registry_check(&s.core, session_id.clone(), subject, version, value)).await
    }
    set_registry_secret(_rt, s, connection_id: String, secret: String) {
        check_secret(Some(&secret))?;
        let _mutation = s.workspace.mutating_connections.lock().await;
        Ok::<_, WebError>(registry::set_registry_secret(&s.core, connection_id, secret).await?)
    }
    get_ddl(_rt, s, session_id: String, request: datatrip_core::ddl::DdlRequest) {
        run_on_session(&s, &session_id, datatrip_core::ddl::get_ddl(&s.core, session_id.clone(), request)).await
    }
    table_extras(_rt, s, session_id: String, schema: Option<String>, table: String) {
        run_on_session(&s, &session_id, datatrip_core::ddl::table_extras(&s.core, session_id.clone(), schema, table)).await
    }
    table_stats(_rt, s, session_id: String, schema: Option<String>) {
        run_on_session(&s, &session_id, datatrip_core::perf::table_stats(&s.core, session_id.clone(), schema)).await
    }
    history_runs(_rt, s, connection_id: Option<String>, sql: String, limit: u32) {
        if sql.len() > 256 * 1024 { return Err(invalid_arguments()); }
        Ok::<_, WebError>(datatrip_core::perf::history_runs(&s.core, connection_id, sql, limit.min(500)).await?)
    }
    session_backend(_rt, s, session_id: String) {
        Ok::<_, WebError>(datatrip_core::perf::session_backend(&s.core, session_id).await?)
    }
    slow_history(_rt, s, connection_id: Option<String>, search: Option<String>, min_elapsed_ms: i64, limit: u32) {
        Ok::<_, WebError>(datatrip_core::perf::slow_history(&s.core, connection_id, search, min_elapsed_ms, limit.min(500)).await?)
    }
    schema_snapshot(_rt, s, session_id: String, schema: String, parts: Option<Vec<String>>) {
        if schema.len() > 1024 || parts.as_ref().is_some_and(|p| p.len() > 8) { return Err(invalid_arguments()); }
        run_on_session(&s, &session_id, datatrip_core::schema_snapshot::schema_snapshot(&s.core, session_id.clone(), schema, parts)).await
    }
    schema_compare(_rt, s, source: Vec<datatrip_core::schema_model::SchemaSnapshot>, target: Vec<datatrip_core::schema_model::SchemaSnapshot>, options: datatrip_core::schema_diff::CompareOptions, script: datatrip_core::schema_migrate::ScriptOptions, labels: datatrip_core::schema_migrate::Labels) {
        Ok::<_, WebError>(datatrip_core::schema_compare::schema_compare(source, target, options, script, labels)?)
    }
    schema_migration(_rt, s, source: Vec<datatrip_core::schema_model::SchemaSnapshot>, target: Vec<datatrip_core::schema_model::SchemaSnapshot>, options: datatrip_core::schema_diff::CompareOptions, script: datatrip_core::schema_migrate::ScriptOptions, labels: datatrip_core::schema_migrate::Labels, selected: Vec<String>) {
        if selected.len() > 100_000 { return Err(invalid_arguments()); }
        Ok::<_, WebError>(datatrip_core::schema_compare::schema_migration(source, target, options, script, labels, selected)?)
    }
    schema_relations(_rt, s, session_id: String, parts: Option<Vec<String>>) {
        if parts.as_ref().is_some_and(|p| p.len() > 8) { return Err(invalid_arguments()); }
        run_on_session(&s, &session_id, datatrip_core::relations::schema_relations(&s.core, session_id.clone(), parts)).await
    }
    read_text_file(_rt, s, path: String) {
        let file = files::resolve(&s, &path, &[Purpose::Text, Purpose::Sql], true)?;
        Ok::<_, WebError>(core::read_text_file(file).await?)
    }
    write_text_file(_rt, s, path: String, content: String) {
        let _write = s.workspace.file_writes.lock().await;
        let file = files::resolve(&s, &path, &[Purpose::Output], false)?;
        files::check_write(&s, &file, content.len() as u64).await?;
        Ok::<_, WebError>(core::write_text_file(file, content).await?)
    }
    sql_file_read(_rt, s, path: String) {
        let file = files::resolve(&s, &path, &[Purpose::Sql], true)?;
        Ok::<_, WebError>(sqlfile::sql_file_read(file).await?)
    }
    sql_file_write(_rt, s, path: String, text: String, expected_mtime_ms: Option<f64>, bom: Option<bool>) {
        let _write = s.workspace.file_writes.lock().await;
        let file = files::resolve(&s, &path, &[Purpose::Sql], false)?;
        files::check_write(&s, &file, text.len() as u64 + 3).await?;
        Ok::<_, WebError>(sqlfile::sql_file_write(file, text, expected_mtime_ms, bom).await?)
    }
    file_mtime(_rt, s, path: String) {
        let file = files::resolve(&s, &path, &[Purpose::Sql, Purpose::Script], false)?;
        Ok::<_, WebError>(sqlfile::file_mtime(file).await?)
    }
    import_preview(_rt, s, path: String, format: Option<ImportFormat>, check_types: Option<Vec<Option<String>>>) {
        let file = files::resolve(&s, &path, &[Purpose::Import], true)?;
        Ok::<_, WebError>(import::import_preview(file, format, check_types, Some(import::PreviewLimits::HOSTED)).await?)
    }
    import_run(_rt, s, session_id: String, path: String, request: ImportRequest, run_id: String) {
        let path = files::resolve(&s, &path, &[Purpose::Import], true)?;
        crate::jobs::run(s.clone(), run_id.clone(), session_id.clone(), move |session| async move {
            let emit = |progress: &import::ImportProgress| session.runs.publish(import::PROGRESS_EVENT, progress);
            import::import_run(&emit, &session.core, &session.import_runs, session_id, path, request, run_id).await
        }).await
    }
    import_cancel(_rt, s, run_id: String) {
        Ok::<_, WebError>(import::import_cancel(&s.import_runs, run_id).await?)
    }
    run_sql_file(_rt, s, session_id: String, path: String, options: RunOptions, run_id: String) {
        let path = files::resolve(&s, &path, &[Purpose::Sql, Purpose::Script], true)?;
        crate::jobs::run(s.clone(), run_id.clone(), session_id.clone(), move |session| async move {
            let emit = |progress: &sqlfile::RunProgress| session.runs.publish(sqlfile::PROGRESS_EVENT, progress);
            sqlfile::run_sql_file(&emit, &session.core, &session.sql_runs, session_id, path, options, run_id).await
        }).await
    }
    run_sql_file_cancel(_rt, s, run_id: String) {
        Ok::<_, WebError>(sqlfile::run_sql_file_cancel(&s.sql_runs, run_id).await?)
    }
    export_query(_rt, s, session_id: String, sql: String, format: ExportFormat, path: String) {
        let _write = s.workspace.file_writes.lock().await;
        let target = files::resolve(&s, &path, &[Purpose::Output], false)?;
        files::check_write(&s, &target, files::EXPORT_LIMIT).await?;
        let stage = files::ExportStage::new(&target);
        let value = run_on_session(&s, &session_id, core::export_query(&s.core, session_id.clone(), sql, format, stage.path.clone())).await?;
        stage.complete(&target)?;
        Ok::<_, WebError>(value)
    }
    duplicate_connection(rt, s, id: String, name: String, folder: Option<String>, copy_secrets: bool) {
        let _mutation = s.workspace.mutating_connections.lock().await;
        validate_saved(&rt, &s, &id).await?;
        Ok::<_, WebError>(datatrip_core::source_ops::duplicate_connection(&s.core, id, name, folder, copy_secrets).await?)
    }
    export_data_sources(rt, s, ids: Vec<String>, options: datatrip_core::source_transfer::SourceExportOptions, passphrase: Option<String>, exported_by: String) {
        if passphrase.is_some() && !rt.config.allow_password_export {
            return Err(WebError::new(StatusCode::FORBIDDEN, "This server does not allow exporting saved passwords"));
        }
        if ids.len() > 500 || exported_by.len() > 200 { return Err(invalid_arguments()); }
        Ok::<_, WebError>(datatrip_core::source_ops::export_data_sources(&s.core, ids, options, passphrase, exported_by).await?)
    }
    import_sources_preview(rt, s, text: String, passphrase: Option<String>) {
        check_secret(passphrase.as_deref())?;
        Ok::<_, WebError>(datatrip_core::source_ops::import_sources_preview(&s.core, text, passphrase, rt.config.allow_password_export).await?)
    }
    import_data_sources(rt, s, text: String, passphrase: Option<String>, choices: Vec<datatrip_core::source_transfer::ImportChoice>, folders: datatrip_core::source_transfer::FolderMode) {
        check_secret(passphrase.as_deref())?;
        if choices.len() > 500 { return Err(invalid_arguments()); }
        let _mutation = s.workspace.mutating_connections.lock().await;
        let plan = datatrip_core::source_ops::import_plan(&s.core, text, passphrase, rt.config.allow_password_export, choices, folders).await?;
        validate_import(&rt, &s, &plan).await?;
        Ok::<_, WebError>(datatrip_core::source_ops::import_commit(&s.core, plan).await?)
    }
    data_source_transfer_policy(rt, _s) {
        Ok::<_, WebError>(datatrip_core::source_transfer::TransferPolicy { password_export: rt.config.allow_password_export })
    }
    export_query_with(_rt, s, session_id: String, sql: String, options: ExportOptions, path: String) {
        let _write = s.workspace.file_writes.lock().await;
        let target = files::resolve(&s, &path, &[Purpose::Output], false)?;
        files::check_write(&s, &target, files::EXPORT_LIMIT).await?;
        let stage = files::ExportStage::new(&target);
        let value = run_on_session(&s, &session_id, core::export_query_with(&s.core, session_id.clone(), sql, options, stage.path.clone())).await?;
        stage.complete(&target)?;
        Ok::<_, WebError>(value)
    }
}
