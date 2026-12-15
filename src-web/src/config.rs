use anyhow::{bail, Context, Result};
use argon2::{password_hash::PasswordHash, Params};
use serde::Deserialize;
use std::{collections::HashSet, net::SocketAddr, path::PathBuf};
use url::Url;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Config {
    pub bind: SocketAddr,
    pub public_origin: Url,
    pub data_dir: PathBuf,
    pub assets_dir: PathBuf,
    /// Shown under "DataTrip" on the sign-in screen (default: "Team instance").
    #[serde(default)]
    pub instance_name: Option<String>,
    pub auth: Auth,
    #[serde(default)]
    database_endpoints: Vec<SocketAddr>,
    #[serde(default)]
    restrict_database_endpoint: bool,
    #[serde(default)]
    pub read_only: bool,
    /// Enable only when every network connection from the runtime is filtered at deployment.
    #[serde(default)]
    pub kafka_network_policy: bool,
    #[serde(default)]
    vault_servers: Vec<Url>,
    #[serde(default)]
    restrict_vault_server: bool,
    #[serde(default)]
    pub ssh_endpoints: Vec<SocketAddr>,
    pub openai_url: Option<Url>,
    pub ollama_url: Option<Url>,
    /// Opt-in: let users connect to private, loopback and link-local addresses (default deny).
    #[serde(default)]
    pub allow_private_networks: bool,
    /// v0.26 admin policy: users may export their saved passwords (passphrase-encrypted) in a data source file and
    /// import passwords from one. Default off: exported files never contain passwords and imported ones are ignored.
    #[serde(default)]
    pub allow_password_export: bool,
    /// Proxies (IP or CIDR) whose `X-Forwarded-For` header names the client. Default: none.
    #[serde(default)]
    trusted_proxies: Vec<String>,
    #[serde(skip)]
    pub trusted_proxy_nets: Vec<crate::policy::Cidr>,
    #[serde(default = "session_seconds")]
    pub session_seconds: u64,
    #[serde(default = "idle_seconds")]
    pub idle_seconds: u64,
    #[serde(default = "drain_seconds")]
    pub drain_seconds: u64,
    /// Browser sessions across all users.
    #[serde(default = "max_sessions")]
    pub max_sessions: usize,
    /// Guest browser sessions (part of `max_sessions`).
    #[serde(default = "guest_max_sessions")]
    pub guest_max_sessions: usize,
    #[serde(default = "guest_session_seconds")]
    pub guest_session_seconds: u64,
    /// A guest session without requests for this long ends.
    #[serde(default = "guest_idle_seconds")]
    pub guest_idle_seconds: u64,
    /// Guest sign-ins allowed per client address in a 10-minute window.
    #[serde(default = "guest_sign_ins_per_address")]
    pub guest_sign_ins_per_address: u32,
    /// Memory all SQLite connections of the process may use together (MiB).
    #[serde(default = "sqlite_memory_mib")]
    pub sqlite_memory_mib: u64,
    /// Concurrent HTTP connections; further connections wait to be accepted.
    #[serde(default = "max_connections")]
    pub max_connections: usize,
    pub workspace_key_env: String,
}

fn session_seconds() -> u64 {
    8 * 60 * 60
}
fn max_sessions() -> usize {
    256
}
fn guest_max_sessions() -> usize {
    32
}
fn guest_session_seconds() -> u64 {
    60 * 60
}
fn guest_idle_seconds() -> u64 {
    15 * 60
}
fn guest_sign_ins_per_address() -> u32 {
    10
}
fn sqlite_memory_mib() -> u64 {
    512
}
fn max_connections() -> usize {
    1024
}
fn groups_claim() -> String {
    "groups".into()
}
fn drain_seconds() -> u64 {
    15
}

fn idle_seconds() -> u64 {
    900
}

pub fn valid_http_endpoint(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.host().is_some()
        && url.username().is_empty()
        && url.password().is_none()
        && url.query().is_none()
        && url.fragment().is_none()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Auth {
    #[serde(default)]
    pub anonymous: bool,
    pub local: Option<Local>,
    pub oidc: Option<Oidc>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Local {
    pub users: Vec<User>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct User {
    pub id: String,
    pub username: String,
    pub password_hash: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Oidc {
    pub issuer: String,
    pub client_id: String,
    pub client_secret_env: Option<String>,
    /// Exact `sub` values that may sign in.
    #[serde(default)]
    pub allowed_subjects: Vec<String>,
    /// E-mail domains that may sign in; the ID token must carry `email_verified: true`.
    #[serde(default)]
    pub allowed_email_domains: Vec<String>,
    /// Group names (from `groupsClaim`) that may sign in.
    #[serde(default)]
    pub allowed_groups: Vec<String>,
    #[serde(default = "groups_claim")]
    pub groups_claim: String,
    /// Explicitly let every account of the issuer sign in.
    #[serde(default)]
    pub allow_any_issuer_user: bool,
}

impl Oidc {
    pub fn rules(&self) -> crate::policy::OidcRules {
        crate::policy::OidcRules {
            any: self.allow_any_issuer_user,
            subjects: self.allowed_subjects.clone(),
            email_domains: self
                .allowed_email_domains
                .iter()
                .map(|domain| domain.trim().trim_start_matches('@').to_ascii_lowercase())
                .collect(),
            groups: self.allowed_groups.clone(),
        }
    }
}

impl Config {
    pub fn restricted_database_endpoints(&self) -> Option<&[SocketAddr]> {
        self.restrict_database_endpoint
            .then_some(self.database_endpoints.as_slice())
    }

    pub fn restricted_vault_servers(&self) -> Option<&[Url]> {
        self.restrict_vault_server
            .then_some(self.vault_servers.as_slice())
    }

    /// Database, Redis Sentinel and Kafka destinations: listed endpoints always pass; with
    /// `restrictDatabaseEndpoint` only they do; otherwise internal addresses need `allowPrivateNetworks`.
    pub fn database_egress(&self) -> datatrip_core::egress::EgressPolicy {
        datatrip_core::egress::EgressPolicy {
            allowed: self.database_endpoints.clone(),
            restrict: self.restrict_database_endpoint,
            allow_private: self.allow_private_networks,
        }
    }

    /// Vault servers outside `vaultServers` (listed servers are trusted).
    pub fn vault_egress(&self) -> datatrip_core::egress::EgressPolicy {
        datatrip_core::egress::EgressPolicy {
            allowed: Vec::new(),
            restrict: false,
            allow_private: self.allow_private_networks,
        }
    }

    pub fn listed_vault_servers(&self) -> &[Url] {
        &self.vault_servers
    }

    /// One startup line describing outbound network policy.
    pub fn egress_summary(&self) -> String {
        let database = if self.restrict_database_endpoint {
            format!(
                "databases: only {} listed endpoint(s)",
                self.database_endpoints.len()
            )
        } else if self.allow_private_networks {
            format!(
                "databases: any address including private networks (allowPrivateNetworks), {} listed endpoint(s)",
                self.database_endpoints.len()
            )
        } else {
            format!(
                "databases: public addresses plus {} listed endpoint(s); private, loopback and link-local denied",
                self.database_endpoints.len()
            )
        };
        let vault = if self.restrict_vault_server {
            format!("Vault: only {} listed server(s)", self.vault_servers.len())
        } else if self.allow_private_networks {
            "Vault: any server".to_owned()
        } else {
            format!(
                "Vault: {} listed server(s) plus public addresses",
                self.vault_servers.len()
            )
        };
        format!(
            "DataTrip web egress policy: {database}; {vault}; SSH: {} listed endpoint(s) only; Kafka: {}; AI: configured URLs only",
            self.ssh_endpoints.len(),
            if self.kafka_network_policy {
                "enabled (deployment egress filter required)"
            } else {
                "disabled"
            }
        )
    }

    pub fn load(path: &str) -> Result<(Self, [u8; 32])> {
        let mut config: Self = serde_yaml::from_slice(
            &std::fs::read(path).context("Read web config")?,
        )
        .map_err(|_| anyhow::anyhow!("Invalid web config; check required fields and types"))?;
        // Store and import paths must remain literal even when the operator changes CWD.
        let cwd = std::env::current_dir()?;
        config.data_dir = cwd.join(&config.data_dir);
        config.assets_dir = cwd.join(&config.assets_dir);
        let origin = &config.public_origin;
        let local = origin.host_str() == Some("localhost")
            || origin.host_str().is_some_and(|h| {
                h.trim_matches(['[', ']'])
                    .parse::<std::net::IpAddr>()
                    .is_ok_and(|ip| ip.is_loopback())
            });
        if !(origin.scheme() == "https" || (origin.scheme() == "http" && local))
            || origin.host_str().is_none()
            || !origin.username().is_empty()
            || origin.password().is_some()
            || origin.path() != "/"
            || origin.query().is_some()
            || origin.fragment().is_some()
        {
            bail!("publicOrigin must be an HTTPS origin or loopback HTTP origin");
        }
        if !(30..=86_400).contains(&config.session_seconds)
            || !(30..=3600).contains(&config.idle_seconds)
            || !(1..=60).contains(&config.drain_seconds)
            || !(30..=86_400).contains(&config.guest_session_seconds)
            || !(30..=86_400).contains(&config.guest_idle_seconds)
        {
            bail!("Invalid session or drain lifetime");
        }
        if !(1..=4096).contains(&config.max_sessions)
            || config.guest_max_sessions > config.max_sessions
            || !(16..=65_536).contains(&config.max_connections)
            || !(64..=1_048_576).contains(&config.sqlite_memory_mib)
            || !(1..=10_000).contains(&config.guest_sign_ins_per_address)
        {
            bail!("Invalid session, connection or SQLite memory limits");
        }
        config.trusted_proxy_nets = config
            .trusted_proxies
            .iter()
            .map(|entry| crate::policy::Cidr::parse(entry))
            .collect::<Option<Vec<_>>>()
            .context("trustedProxies entries must be IP addresses or CIDR networks")?;
        if let Some(oidc) = &config.auth.oidc {
            if oidc.rules().is_empty() {
                bail!(
                    "OIDC needs allowedSubjects, allowedEmailDomains or allowedGroups, or an explicit allowAnyIssuerUser: true"
                );
            }
            if oidc.groups_claim.trim().is_empty() {
                bail!("OIDC groupsClaim must not be empty");
            }
        }
        if config
            .instance_name
            .as_deref()
            .is_some_and(|name| name.chars().count() > 80 || name.chars().any(char::is_control))
        {
            bail!("instanceName must be at most 80 characters without control characters");
        }
        if !config.auth.anonymous && config.auth.local.is_none() && config.auth.oidc.is_none() {
            bail!("Enable at least one authentication method");
        }
        if [
            "PGUSER",
            "PGPASSWORD",
            "PGDATABASE",
            "PGSSLROOTCERT",
            "PGSSLCERT",
            "PGSSLKEY",
            "PGOPTIONS",
        ]
        .iter()
        .any(|name| std::env::var_os(name).is_some())
        {
            bail!(
                "Remove inherited PostgreSQL credentials/options from the web server environment"
            );
        }
        for url in config
            .vault_servers
            .iter()
            .chain(config.openai_url.iter())
            .chain(config.ollama_url.iter())
        {
            if !valid_http_endpoint(url) {
                bail!("Invalid Vault or AI endpoint configuration");
            }
        }
        if let Some(local) = &config.auth.local {
            let mut ids = HashSet::new();
            let mut usernames = HashSet::new();
            if local.users.is_empty() || local.users.len() > 256 {
                bail!("Configure between 1 and 256 local users");
            }
            for user in &local.users {
                let hash = PasswordHash::new(&user.password_hash).ok();
                let valid = hash.as_ref().is_some_and(|hash| {
                    hash.algorithm.as_str() == "argon2id"
                        && hash.version == Some(19)
                        && hash.salt.is_some()
                        && hash.hash.is_some()
                        && Params::try_from(hash).is_ok_and(|p| {
                            (19_456..=131_072).contains(&p.m_cost())
                                && (2..=6).contains(&p.t_cost())
                                && p.p_cost() <= 4
                        })
                });
                if !valid
                    || user.id.is_empty()
                    || user.id.len() > 128
                    || user.username.trim() != user.username
                    || user.username.is_empty()
                    || user.username.len() > 128
                    || !ids.insert(&user.id)
                    || !usernames.insert(&user.username)
                {
                    bail!("Invalid local account configuration: require unique IDs, usernames and bounded Argon2id hashes");
                }
            }
        }
        let key = std::env::var(&config.workspace_key_env)
            .ok()
            .and_then(|key| hex::decode(key).ok())
            .and_then(|key| key.try_into().ok())
            .context("Workspace key environment variable must hold 32 hex-encoded bytes")?;
        Ok((config, key))
    }
}
