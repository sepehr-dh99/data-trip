//! Persistent state: connection configs (JSON file), passwords (OS keyring, in-memory fallback)
//! and query history (SQLite database).

use crate::error::{AppError, AppResult};
use crate::model::{ConnectionConfig, HistoryEntry, SshProfile, VaultProfile};
use aes_gcm::{
    aead::{Aead, AeadCore, KeyInit, OsRng, Payload},
    Aes256Gcm, Nonce,
};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::{Row, SqlitePool};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const KEYRING_SERVICE: &str = "DataTrip";
const VAULT_KEYRING_SERVICE: &str = "DataTrip-Vault";
const HISTORY_KEEP: i64 = 5000;

/// Keychain user holding a Redis connection's sentinel password.
fn sentinel_key(id: &str) -> String {
    format!("{}:sentinel", id)
}

/// v0.24: keychain user holding a Kafka connection's schema-registry password or bearer token.
fn registry_key(id: &str) -> String {
    format!("{}:registry", id)
}

/// Where a registry secret may be sent: URL, API, auth kind and user. A stored secret is dropped (hosted) or
/// ignored when these change, so a secret never follows a connection to another registry.
pub fn registry_destination(cfg: &ConnectionConfig) -> Option<serde_json::Value> {
    let r = cfg.kafka.as_ref()?.schema_registry.as_ref()?;
    Some(serde_json::json!([r.url.trim(), r.api, r.auth, r.username]))
}

pub struct Store {
    connections_path: PathBuf,
    file_lock: tokio::sync::Mutex<()>,
    history: SqlitePool,
    /// Used only when the OS keyring is unavailable. Never written to disk.
    mem_passwords: Mutex<HashMap<String, String>>,
    /// Same fallback for Vault tokens (keychain token source).
    mem_vault_tokens: Mutex<HashMap<String, String>>,
    hosted: Option<HostedConnections>,
}

struct HostedConnections {
    path: PathBuf,
    cipher: Aes256Gcm,
    workspace: String,
    records: Mutex<HostedRecords>,
}

#[derive(Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub(crate) struct HostedRecords {
    connections: Vec<HostedConnection>,
    pub vault: Vec<ProfileSecret<VaultProfile>>,
    pub ssh: Vec<ProfileSecret<SshProfile>>,
    ai_key: Option<String>,
}

#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub(crate) struct ProfileSecret<T> {
    pub profile: T,
    pub secret: Option<String>,
}

#[derive(Clone, serde::Serialize, serde::Deserialize)]
struct HostedConnection {
    config: ConnectionConfig,
    password: Option<String>,
    sentinel_password: Option<String>,
    #[serde(default)]
    vault_token: Option<String>,
    /// v0.24: schema-registry password / token (cleared when the registry destination changes).
    #[serde(default)]
    registry_secret: Option<String>,
}

/// Kafka settings that decide where the SASL password goes. The schema registry has its own secret, so it only
/// counts when it reuses the SASL credentials ("same as SASL").
fn kafka_brokers(c: &ConnectionConfig) -> Option<crate::model::KafkaConfig> {
    c.kafka.clone().map(|mut k| {
        if !k.schema_registry.as_ref().is_some_and(|r| r.same_as_sasl) {
            k.schema_registry = None;
        }
        k
    })
}

/// Where a stored password may be sent: a secret never follows a connection to another destination.
pub fn same_destination(a: &ConnectionConfig, b: &ConnectionConfig) -> bool {
    a.driver == b.driver
        && a.host == b.host
        && a.port == b.port
        && a.username == b.username
        && a.ssh_profile_id == b.ssh_profile_id
        && a.ssl_mode == b.ssl_mode
        && a.trust_server_certificate == b.trust_server_certificate
        && a.ssl_ca_path == b.ssl_ca_path
        && a.ssl_cert_path == b.ssl_cert_path
        && a.ssl_key_path == b.ssl_key_path
        && serde_json::to_value(kafka_brokers(a)).ok()
            == serde_json::to_value(kafka_brokers(b)).ok()
        && serde_json::to_value(&a.redis).ok() == serde_json::to_value(&b.redis).ok()
}

fn hosted_error() -> AppError {
    AppError::new("Could not access the encrypted workspace connection store")
}

impl HostedConnections {
    fn open(path: PathBuf, key: &[u8; 32], workspace: String) -> AppResult<Self> {
        let cipher = Aes256Gcm::new(key.into());
        let records = match std::fs::read(&path) {
            Ok(data) if data.len() >= 12 => {
                let (nonce, msg) = data.split_at(12);
                let plaintext = cipher
                    .decrypt(
                        Nonce::from_slice(nonce),
                        Payload {
                            msg,
                            aad: workspace.as_bytes(),
                        },
                    )
                    .map_err(|_| hosted_error())?;
                // Read the initial web-preview connection-only format as well.
                match serde_json::from_slice(&plaintext) {
                    Ok(records) => records,
                    Err(_) => HostedRecords {
                        connections: serde_json::from_slice(&plaintext)
                            .map_err(|_| hosted_error())?,
                        ..HostedRecords::default()
                    },
                }
            }
            Ok(_) => return Err(hosted_error()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => HostedRecords::default(),
            Err(_) => return Err(hosted_error()),
        };
        Ok(Self {
            path,
            cipher,
            workspace,
            records: Mutex::new(records),
        })
    }

    fn update(&self, edit: impl FnOnce(&mut HostedRecords) -> AppResult<()>) -> AppResult<()> {
        let mut records = self.records.lock().map_err(|_| hosted_error())?;
        let mut updated = records.clone();
        edit(&mut updated)?;
        let msg = serde_json::to_vec(&updated).map_err(|_| hosted_error())?;
        let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
        let ciphertext = self
            .cipher
            .encrypt(
                &nonce,
                Payload {
                    msg: &msg,
                    aad: self.workspace.as_bytes(),
                },
            )
            .map_err(|_| hosted_error())?;
        let tmp = self.path.with_extension("tmp");
        {
            use std::io::Write;
            let mut file = std::fs::File::create(&tmp).map_err(|_| hosted_error())?;
            file.write_all(&nonce)
                .and_then(|_| file.write_all(&ciphertext))
                .and_then(|_| file.sync_all())
                .map_err(|_| hosted_error())?;
        }
        std::fs::rename(&tmp, &self.path).map_err(|_| hosted_error())?;
        *records = updated;
        Ok(())
    }
}

impl Store {
    pub fn is_hosted(&self) -> bool {
        self.hosted.is_some()
    }

    pub(crate) fn hosted_profiles<T>(
        &self,
        select: fn(&mut HostedRecords) -> &mut Vec<ProfileSecret<T>>,
    ) -> AppResult<Vec<T>>
    where
        T: Clone,
    {
        let mut records = self
            .hosted
            .as_ref()
            .ok_or_else(hosted_error)?
            .records
            .lock()
            .map_err(|_| hosted_error())?;
        Ok(select(&mut records)
            .iter()
            .map(|record| record.profile.clone())
            .collect())
    }

    pub(crate) fn hosted_profile_secret<T>(
        &self,
        select: fn(&mut HostedRecords) -> &mut Vec<ProfileSecret<T>>,
        id: &str,
        key: fn(&T) -> &str,
    ) -> Option<String> {
        let mut records = self.hosted.as_ref()?.records.lock().ok()?;
        select(&mut records)
            .iter()
            .find(|record| key(&record.profile) == id)?
            .secret
            .clone()
    }

    pub(crate) fn update_hosted_profiles<T>(
        &self,
        select: fn(&mut HostedRecords) -> &mut Vec<ProfileSecret<T>>,
        edit: impl FnOnce(&mut Vec<ProfileSecret<T>>) -> AppResult<()>,
    ) -> AppResult<()> {
        self.hosted
            .as_ref()
            .ok_or_else(hosted_error)?
            .update(|records| edit(select(records)))
    }

    pub fn hosted_ai_key(&self) -> Option<String> {
        self.hosted.as_ref()?.records.lock().ok()?.ai_key.clone()
    }

    pub fn set_hosted_ai_key(&self, key: Option<String>) -> AppResult<()> {
        self.hosted
            .as_ref()
            .ok_or_else(hosted_error)?
            .update(|records| {
                records.ai_key = key;
                Ok(())
            })
    }

    pub async fn open_hosted(dir: &Path, key: &[u8; 32], workspace: String) -> AppResult<Self> {
        let mut store = Self::open(dir, dir).await?;
        store.hosted = Some(HostedConnections::open(
            dir.join("connections.enc"),
            key,
            workspace,
        )?);
        Ok(store)
    }

    pub async fn open(config_dir: &Path, data_dir: &Path) -> AppResult<Store> {
        let opts = SqliteConnectOptions::new()
            .filename(data_dir.join("history.db"))
            .create_if_missing(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(2)
            .connect_with(opts)
            .await?;
        sqlx::query(crate::store_sql::CREATE_HISTORY)
            .execute(&pool)
            .await?;
        sqlx::query(crate::store_sql::CREATE_CONNECTION_INDEX)
            .execute(&pool)
            .await?;
        // Retention pruning deletes by age.
        sqlx::query(crate::store_sql::CREATE_TIME_INDEX)
            .execute(&pool)
            .await?;
        // v0.24: normalized-query fingerprints (adds a column; never drops or rewrites history rows). The column
        // must exist (listing reads it); a failed backfill only leaves old rows without one (they then match no run).
        add_fingerprint_column(&pool).await?;
        let _ = backfill_fingerprints(&pool).await;
        Ok(Store {
            connections_path: config_dir.join("connections.json"),
            file_lock: tokio::sync::Mutex::new(()),
            history: pool,
            mem_passwords: Mutex::new(HashMap::new()),
            mem_vault_tokens: Mutex::new(HashMap::new()),
            hosted: None,
        })
    }

    // ----- connections -----

    fn read_connections(&self) -> AppResult<Vec<ConnectionConfig>> {
        match std::fs::read_to_string(&self.connections_path) {
            Ok(text) => {
                if text.trim().is_empty() {
                    return Ok(Vec::new());
                }
                serde_json::from_str::<Vec<ConnectionConfig>>(&text).map_err(|e| {
                    AppError::new(format!(
                        "Could not read {}: {}",
                        self.connections_path.display(),
                        e
                    ))
                })
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(e) => Err(e.into()),
        }
    }

    fn write_connections(&self, list: &[ConnectionConfig]) -> AppResult<()> {
        let json = serde_json::to_string_pretty(list)?;
        let tmp = self.connections_path.with_extension("json.tmp");
        std::fs::write(&tmp, json)?;
        std::fs::rename(&tmp, &self.connections_path)?;
        Ok(())
    }

    pub async fn list_connections(&self) -> AppResult<Vec<ConnectionConfig>> {
        if let Some(hosted) = &self.hosted {
            let records = hosted.records.lock().map_err(|_| hosted_error())?;
            return Ok(records
                .connections
                .iter()
                .map(|record| record.config.clone())
                .collect());
        }
        let _g = self.file_lock.lock().await;
        self.read_connections()
    }

    pub async fn get_connection(&self, id: &str) -> AppResult<ConnectionConfig> {
        let list = self.list_connections().await?;
        list.into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| AppError::new("Connection not found"))
    }

    /// `password`: None keeps the stored one, Some("") clears it, Some(p) stores it.
    pub async fn save_connection(
        &self,
        mut config: ConnectionConfig,
        password: Option<String>,
        sentinel_password: Option<String>,
    ) -> AppResult<ConnectionConfig> {
        if config.id.trim().is_empty() {
            config.id = uuid::Uuid::new_v4().to_string();
        }
        if let Some(hosted) = &self.hosted {
            hosted.update(|state| {
                let records = &mut state.connections;
                let record = match records.iter_mut().find(|r| r.config.id == config.id) {
                    Some(record) => record,
                    None => {
                        if records.len() >= 100 {
                            return Err(AppError::new("Workspace connection limit reached"));
                        }
                        records.push(HostedConnection {
                            config: config.clone(),
                            password: None,
                            sentinel_password: None,
                            vault_token: None,
                            registry_secret: None,
                        });
                        records.last_mut().expect("record just inserted")
                    }
                };
                if !same_destination(&config, &record.config)
                    && ((password.is_none() && record.password.is_some())
                        || (sentinel_password.is_none() && record.sentinel_password.is_some()))
                {
                    return Err(AppError::new("Enter or clear the saved password before changing its destination or TLS options."));
                }
                if serde_json::to_value(&record.config.vault)? != serde_json::to_value(&config.vault)? {
                    record.vault_token = None;
                }
                if registry_destination(&record.config) != registry_destination(&config) {
                    record.registry_secret = None;
                }
                record.config = config.clone();
                if let Some(password) = password {
                    record.password = Some(password).filter(|p| !p.is_empty());
                }
                if let Some(password) = sentinel_password {
                    record.sentinel_password = Some(password).filter(|p| !p.is_empty());
                }
                Ok(())
            })?;
            return Ok(config);
        }
        {
            let _g = self.file_lock.lock().await;
            let mut list = self.read_connections()?;
            match list.iter().position(|c| c.id == config.id) {
                Some(i) => list[i] = config.clone(),
                None => list.push(config.clone()),
            }
            self.write_connections(&list)?;
        }
        match password {
            None => {}
            Some(p) if p.is_empty() => self.clear_password(&config.id),
            Some(p) => self.set_password(&config.id, &p),
        }
        self.save_sentinel_password(&config.id, sentinel_password);
        Ok(config)
    }

    pub async fn delete_connection(&self, id: &str) -> AppResult<()> {
        if let Some(hosted) = &self.hosted {
            return hosted.update(|records| {
                records.connections.retain(|record| record.config.id != id);
                Ok(())
            });
        }
        {
            let _g = self.file_lock.lock().await;
            let mut list = self.read_connections()?;
            list.retain(|c| c.id != id);
            self.write_connections(&list)?;
        }
        self.clear_password(id);
        self.clear_password(&sentinel_key(id));
        self.clear_password(&registry_key(id));
        self.clear_vault_token(id);
        Ok(())
    }

    /// Redis Sentinel password (keychain user "<id>:sentinel").
    /// None keeps the stored one, Some("") clears it, Some(p) stores it.
    pub fn save_sentinel_password(&self, id: &str, password: Option<String>) {
        if id.is_empty() {
            return;
        }
        match password {
            None => {}
            Some(p) if p.is_empty() => self.clear_password(&sentinel_key(id)),
            Some(p) => self.set_password(&sentinel_key(id), &p),
        }
    }

    pub fn get_sentinel_password(&self, config: &ConnectionConfig) -> Option<String> {
        if config.id.is_empty() {
            return None;
        }
        if let Some(hosted) = &self.hosted {
            return hosted
                .records
                .lock()
                .ok()?
                .connections
                .iter()
                .find(|record| {
                    record.config.id == config.id && same_destination(config, &record.config)
                })?
                .sentinel_password
                .clone();
        }
        self.get_password(&sentinel_key(&config.id))
    }

    /// v0.24: stores the schema-registry password / token of a saved connection ("" clears it).
    pub fn set_registry_secret(&self, id: &str, secret: &str) -> AppResult<()> {
        if id.is_empty() {
            return Ok(());
        }
        if let Some(hosted) = &self.hosted {
            return hosted.update(|records| {
                let record = records
                    .connections
                    .iter_mut()
                    .find(|r| r.config.id == id)
                    .ok_or_else(|| AppError::new("Connection not found"))?;
                record.registry_secret = (!secret.is_empty()).then(|| secret.to_owned());
                Ok(())
            });
        }
        if secret.is_empty() {
            self.clear_password(&registry_key(id));
        } else {
            self.set_password(&registry_key(id), secret);
        }
        Ok(())
    }

    /// The stored schema-registry secret (hosted: only while the registry destination is unchanged).
    pub fn get_registry_secret(&self, config: &ConnectionConfig) -> Option<String> {
        if config.id.is_empty() {
            return None;
        }
        if let Some(hosted) = &self.hosted {
            return hosted
                .records
                .lock()
                .ok()?
                .connections
                .iter()
                .find(|record| {
                    record.config.id == config.id
                        && registry_destination(&record.config) == registry_destination(config)
                })?
                .registry_secret
                .clone();
        }
        self.get_password(&registry_key(&config.id))
    }

    // ----- passwords -----

    fn mem(&self) -> std::sync::MutexGuard<'_, HashMap<String, String>> {
        self.mem_passwords.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn set_password(&self, id: &str, password: &str) {
        let res = keyring::Entry::new(KEYRING_SERVICE, id).and_then(|e| e.set_password(password));
        match res {
            Ok(()) => {
                self.mem().remove(id);
            }
            Err(_) => {
                self.mem().insert(id.to_string(), password.to_string());
            }
        }
    }

    fn clear_password(&self, id: &str) {
        // NoEntry (nothing stored) and keyring failures are both fine here.
        let _ = keyring::Entry::new(KEYRING_SERVICE, id).and_then(|e| e.delete_credential());
        self.mem().remove(id);
    }

    pub fn connection_password(&self, config: &ConnectionConfig) -> Option<String> {
        if let Some(hosted) = &self.hosted {
            return hosted
                .records
                .lock()
                .ok()?
                .connections
                .iter()
                .find(|record| {
                    record.config.id == config.id && same_destination(config, &record.config)
                })?
                .password
                .clone();
        }
        self.get_password(&config.id)
    }

    fn get_password(&self, id: &str) -> Option<String> {
        if id.is_empty() {
            return None;
        }
        if let Some(p) = self.mem().get(id) {
            return Some(p.clone());
        }
        match keyring::Entry::new(KEYRING_SERVICE, id).and_then(|e| e.get_password()) {
            Ok(p) => Some(p),
            Err(keyring::Error::NoEntry) => None,
            Err(_) => None,
        }
    }

    /// Export / Duplicate: one keychain read that tells "nothing saved" from "saved but unreadable" (connect keeps
    /// `get_password`, which treats both as no password).
    fn read_password(&self, id: &str) -> crate::secret_read::SecretRead {
        use crate::secret_read::{from_keyring, SecretRead};
        if id.is_empty() {
            return SecretRead::Missing;
        }
        if let Some(p) = self.mem().get(id) {
            return SecretRead::from_option(Some(p.clone()));
        }
        from_keyring(keyring::Entry::new(KEYRING_SERVICE, id).and_then(|e| e.get_password()))
    }

    /// The saved secrets of a connection, reading only the kinds asked for (`want`: password, sentinel, registry).
    pub fn read_secrets(
        &self,
        config: &ConnectionConfig,
        want: (bool, bool, bool),
    ) -> crate::secret_read::SecretReads {
        use crate::secret_read::{SecretRead, SecretReads};
        let pick =
            |on: bool, read: &dyn Fn() -> SecretRead| if on { read() } else { SecretRead::Missing };
        if self.hosted.is_some() {
            return SecretReads {
                password: pick(want.0, &|| {
                    SecretRead::from_option(self.connection_password(config))
                }),
                sentinel: pick(want.1, &|| {
                    SecretRead::from_option(self.get_sentinel_password(config))
                }),
                registry: pick(want.2, &|| {
                    SecretRead::from_option(self.get_registry_secret(config))
                }),
            };
        }
        if config.id.is_empty() {
            return SecretReads::default();
        }
        SecretReads {
            password: pick(want.0, &|| self.read_password(&config.id)),
            sentinel: pick(want.1, &|| self.read_password(&sentinel_key(&config.id))),
            registry: pick(want.2, &|| self.read_password(&registry_key(&config.id))),
        }
    }

    // ----- vault tokens -----

    fn mem_tokens(&self) -> std::sync::MutexGuard<'_, HashMap<String, String>> {
        self.mem_vault_tokens
            .lock()
            .unwrap_or_else(|e| e.into_inner())
    }

    /// Stores the Vault token for a connection; an empty token deletes it.
    pub fn set_vault_token(&self, id: &str, token: &str) -> AppResult<()> {
        if id.is_empty() {
            return Ok(());
        }
        if let Some(hosted) = &self.hosted {
            return hosted.update(|records| {
                let record = records
                    .connections
                    .iter_mut()
                    .find(|r| r.config.id == id)
                    .ok_or_else(|| AppError::new("Connection not found"))?;
                record.vault_token = (!token.is_empty()).then(|| token.to_owned());
                Ok(())
            });
        }
        if token.is_empty() {
            self.clear_vault_token(id);
            return Ok(());
        }
        let res =
            keyring::Entry::new(VAULT_KEYRING_SERVICE, id).and_then(|e| e.set_password(token));
        match res {
            Ok(()) => {
                self.mem_tokens().remove(id);
            }
            Err(_) => {
                self.mem_tokens().insert(id.to_string(), token.to_string());
            }
        }
        Ok(())
    }

    pub fn clear_vault_token(&self, id: &str) {
        let _ = keyring::Entry::new(VAULT_KEYRING_SERVICE, id).and_then(|e| e.delete_credential());
        self.mem_tokens().remove(id);
    }

    pub fn get_vault_token(&self, id: &str, request: &crate::model::VaultConfig) -> Option<String> {
        if id.is_empty() {
            return None;
        }
        if let Some(hosted) = &self.hosted {
            return hosted
                .records
                .lock()
                .ok()?
                .connections
                .iter()
                .find(|record| {
                    record.config.id == id
                        && record.config.vault.as_ref().is_some_and(|vault| {
                            vault.address == request.address
                                && vault.namespace == request.namespace
                                && vault.skip_tls_verify == request.skip_tls_verify
                                && vault.ca_cert_path == request.ca_cert_path
                        })
                })?
                .vault_token
                .clone();
        }
        if let Some(t) = self.mem_tokens().get(id) {
            return Some(t.clone());
        }
        keyring::Entry::new(VAULT_KEYRING_SERVICE, id)
            .and_then(|e| e.get_password())
            .ok()
    }

    // ----- history -----

    pub async fn add_history(
        &self,
        connection_id: &str,
        sql: &str,
        elapsed_ms: i64,
        rows: Option<i64>,
        ok: bool,
        error: Option<&str>,
    ) -> AppResult<()> {
        let executed_at = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        sqlx::query(crate::store_sql::INSERT_WITH_FINGERPRINT)
            .bind(connection_id.to_string())
            .bind(sql.to_string())
            .bind(executed_at)
            .bind(elapsed_ms)
            .bind(rows)
            .bind(if ok { 1_i64 } else { 0_i64 })
            .bind(error.map(|s| s.to_string()))
            .bind(crate::query_fingerprint::fingerprint(sql))
            .execute(&self.history)
            .await?;
        sqlx::query(crate::store_sql::TRIM)
            .bind(HISTORY_KEEP)
            .execute(&self.history)
            .await?;
        Ok(())
    }

    /// Deletes history entries older than `days` days; 0 keeps everything. Returns the deleted count.
    /// `executed_at` is always written as RFC 3339 UTC with milliseconds, so text order is time order.
    pub async fn prune_history(&self, days: u32) -> AppResult<u64> {
        if days == 0 {
            return Ok(0);
        }
        let span = chrono::Duration::days(i64::from(days.min(100_000)));
        let cutoff = match chrono::Utc::now().checked_sub_signed(span) {
            Some(t) => t.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            None => return Ok(0),
        };
        let res = sqlx::query(crate::store_sql::PRUNE_OLDER_THAN)
            .bind(cutoff)
            .execute(&self.history)
            .await?;
        Ok(res.rows_affected())
    }

    /// Deletes the history of one connection, or all history when `connection_id` is None / empty.
    pub async fn clear_history(&self, connection_id: Option<String>) -> AppResult<u64> {
        let res = match connection_id.filter(|c| !c.is_empty()) {
            Some(c) => {
                sqlx::query(crate::store_sql::CLEAR_CONNECTION)
                    .bind(c)
                    .execute(&self.history)
                    .await?
            }
            None => {
                sqlx::query(crate::store_sql::CLEAR_ALL)
                    .execute(&self.history)
                    .await?
            }
        };
        Ok(res.rows_affected())
    }

    /// Number of history entries of one connection, or of all connections when None / empty.
    pub async fn count_history(&self, connection_id: Option<String>) -> AppResult<u64> {
        let row = match connection_id.filter(|c| !c.is_empty()) {
            Some(c) => {
                sqlx::query(crate::store_sql::COUNT_CONNECTION)
                    .bind(c)
                    .fetch_one(&self.history)
                    .await?
            }
            None => {
                sqlx::query(crate::store_sql::COUNT_ALL)
                    .fetch_one(&self.history)
                    .await?
            }
        };
        let n = row.try_get::<i64, _>("n")?;
        Ok(u64::try_from(n).unwrap_or(0))
    }

    pub async fn list_history(
        &self,
        connection_id: Option<String>,
        search: Option<String>,
        limit: u32,
    ) -> AppResult<Vec<HistoryEntry>> {
        let conn_filter = connection_id.filter(|c| !c.is_empty());
        let search_filter = search
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let sql = crate::store_sql::list_sql(conn_filter.is_some(), search_filter.is_some());
        let limit = crate::store_sql::list_limit(limit);
        let mut q = sqlx::query::<sqlx::Sqlite>(&sql);
        if let Some(c) = conn_filter {
            q = q.bind(c);
        }
        if let Some(s) = search_filter {
            q = q.bind(crate::store_sql::like_pattern(&s));
        }
        q = q.bind(limit);
        let rows = q.fetch_all(&self.history).await?;
        history_entries(rows)
    }

    /// v0.24: runs of the same normalized query as `sql` (its fingerprint), newest first.
    pub async fn history_runs(
        &self,
        connection_id: Option<String>,
        sql: &str,
        limit: u32,
    ) -> AppResult<Vec<HistoryEntry>> {
        let conn_filter = connection_id.filter(|c| !c.is_empty());
        let q_sql = crate::store_sql::runs_sql(conn_filter.is_some());
        let mut q =
            sqlx::query::<sqlx::Sqlite>(&q_sql).bind(crate::query_fingerprint::fingerprint(sql));
        if let Some(c) = conn_filter {
            q = q.bind(c);
        }
        q = q.bind(crate::store_sql::list_limit(limit));
        history_entries(q.fetch_all(&self.history).await?)
    }

    /// v0.24: runs that took at least `min_elapsed_ms` (History › Slow only, My slow queries), newest first.
    pub async fn slow_history(
        &self,
        connection_id: Option<String>,
        search: Option<String>,
        min_elapsed_ms: i64,
        limit: u32,
    ) -> AppResult<Vec<HistoryEntry>> {
        let conn_filter = connection_id.filter(|c| !c.is_empty());
        let search_filter = search
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let q_sql = crate::store_sql::slow_sql(conn_filter.is_some(), search_filter.is_some());
        let mut q = sqlx::query::<sqlx::Sqlite>(&q_sql).bind(min_elapsed_ms.max(0));
        if let Some(c) = conn_filter {
            q = q.bind(c);
        }
        if let Some(s) = search_filter {
            q = q.bind(crate::store_sql::like_pattern(&s));
        }
        q = q.bind(crate::store_sql::list_limit(limit));
        history_entries(q.fetch_all(&self.history).await?)
    }
}

fn history_entries(rows: Vec<sqlx::sqlite::SqliteRow>) -> AppResult<Vec<HistoryEntry>> {
    let mut out: Vec<HistoryEntry> = Vec::with_capacity(rows.len());
    for r in rows {
        out.push(HistoryEntry {
            id: r.try_get::<i64, _>("id")?,
            connection_id: r.try_get::<String, _>("connection_id")?,
            sql: r.try_get::<String, _>("sql")?,
            executed_at: r.try_get::<String, _>("executed_at")?,
            elapsed_ms: r.try_get::<i64, _>("elapsed_ms")?,
            rows: r.try_get::<Option<i64>, _>("rows")?,
            ok: r.try_get::<i64, _>("ok")? != 0,
            error: r.try_get::<Option<String>, _>("error")?,
            fingerprint: r.try_get::<Option<String>, _>("fingerprint")?,
        });
    }
    Ok(out)
}

/// Rows fingerprinted per batch while migrating.
const FINGERPRINT_BATCH: i64 = 500;

/// v0.24: adds `history.fingerprint` to databases of earlier versions (`ADD COLUMN` keeps every row).
async fn add_fingerprint_column(pool: &SqlitePool) -> AppResult<()> {
    use crate::store_sql as q;
    let has = sqlx::query(q::HAS_FINGERPRINT)
        .fetch_one(pool)
        .await?
        .try_get::<i64, _>("n")?;
    if has == 0 {
        sqlx::query(q::ADD_FINGERPRINT).execute(pool).await?;
    }
    sqlx::query(q::CREATE_FINGERPRINT_INDEX)
        .execute(pool)
        .await?;
    Ok(())
}

/// v0.24: fills the fingerprint of every row that has none (all rows after a
/// [`crate::store_sql::FINGERPRINT_VERSION`] change), in one transaction: a failure rolls the backfill back and
/// leaves the history as it was.
async fn backfill_fingerprints(pool: &SqlitePool) -> AppResult<()> {
    use crate::store_sql as q;
    let version = sqlx::query(q::USER_VERSION)
        .fetch_one(pool)
        .await?
        .try_get::<i64, _>(0)?;
    let mut tx = pool.begin().await?;
    if version != q::FINGERPRINT_VERSION {
        sqlx::query(q::CLEAR_FINGERPRINTS).execute(&mut *tx).await?;
    }
    loop {
        let rows = sqlx::query(q::MISSING_FINGERPRINTS)
            .bind(FINGERPRINT_BATCH)
            .fetch_all(&mut *tx)
            .await?;
        if rows.is_empty() {
            break;
        }
        for r in rows {
            let id = r.try_get::<i64, _>("id")?;
            let sql = r.try_get::<String, _>("sql")?;
            sqlx::query(q::SET_FINGERPRINT)
                .bind(crate::query_fingerprint::fingerprint(&sql))
                .bind(id)
                .execute(&mut *tx)
                .await?;
        }
    }
    if version != q::FINGERPRINT_VERSION {
        sqlx::query(&q::set_user_version(q::FINGERPRINT_VERSION))
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}
