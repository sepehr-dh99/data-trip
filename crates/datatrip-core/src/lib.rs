//! Native operations and state shared by the desktop and headless runtimes.

pub mod ai;
pub mod child_env;
pub mod commands;
pub mod credentials;
pub mod db;
pub mod ddl;
pub mod ddl_sql;
pub mod ddlgen;
pub mod egress;
pub mod error;
pub mod export;
pub mod export_sql;
pub mod fed_sql;
pub mod federation;
pub mod fedsql;
pub mod import;
pub mod kafka_registry;
pub mod keychain;
pub mod model;
pub mod netpolicy;
pub mod perf;
pub mod profiles;
pub mod query_fingerprint;
pub mod relations;
pub mod rt;
pub mod saved_queries;
pub mod schema_canon;
pub mod schema_compare;
pub mod schema_diff;
pub mod schema_migrate;
pub mod schema_model;
pub mod schema_snapshot;
pub mod schema_sql;
pub mod script_split;
pub mod secret_read;
pub mod session;
pub mod source_crypto;
pub mod source_ops;
pub mod source_transfer;
pub mod sqlfile;
pub mod sqlguard;
pub mod sr_avro;
pub mod sr_codec;
pub mod sr_jsonschema;
pub mod sr_proto;
pub mod sr_wire;
pub mod ssh;
pub mod store;
pub mod store_sql;
pub mod table_stats;
pub mod table_stats_sql;
pub mod vault;
pub use datatrip_import_format as importfmt;

use std::{path::Path, sync::Arc};

pub struct AppState {
    pub store: Arc<store::Store>,
    pub vault_cache: Arc<vault::VaultCache>,
    pub creds: credentials::CredentialSource,
    pub sessions: session::SessionRegistry,
    pub profiles: Arc<profiles::Profiles>,
    pub tunnels: Arc<ssh::TunnelManager>,
    pub oidc: vault::OidcLogins,
}

impl AppState {
    pub async fn open(config_dir: &Path, data_dir: &Path) -> error::AppResult<Self> {
        let store = Arc::new(store::Store::open(config_dir, data_dir).await?);
        let profiles = Arc::new(profiles::Profiles::new(config_dir, store.clone()));
        Ok(Self::with_store(store, profiles, data_dir))
    }

    pub fn with_store(
        store: Arc<store::Store>,
        profiles: Arc<profiles::Profiles>,
        data_dir: &Path,
    ) -> Self {
        let tunnels = Arc::new(ssh::TunnelManager::new(profiles.clone(), data_dir));
        Self::with_tunnels(store, profiles, tunnels)
    }

    pub fn with_tunnels(
        store: Arc<store::Store>,
        profiles: Arc<profiles::Profiles>,
        tunnels: Arc<ssh::TunnelManager>,
    ) -> Self {
        let vault_cache = Arc::new(vault::VaultCache::new());
        let creds = credentials::CredentialSource::new(
            store.clone(),
            vault_cache.clone(),
            profiles.clone(),
            tunnels.clone(),
        );
        Self {
            store,
            vault_cache,
            creds,
            sessions: session::SessionRegistry::new(),
            profiles,
            tunnels,
            oidc: vault::OidcLogins::new(),
        }
    }
}
