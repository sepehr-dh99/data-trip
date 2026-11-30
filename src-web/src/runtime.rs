use crate::{
    auth::{self, OidcClient, PendingOidc},
    config::Config,
    policy::{self, Limiter},
};
use anyhow::{bail, Context, Result};
use axum::{
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use datatrip_core::{
    error::AppError,
    profiles::Profiles,
    ssh::{KnownHosts, TunnelManager},
    store::Store,
    AppState,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::{self, File, OpenOptions},
    net::{IpAddr, SocketAddr},
    path::{Path, PathBuf},
    sync::{atomic::AtomicBool, Arc, Weak},
    time::{Duration, Instant},
};
use tokio::sync::{Mutex, Semaphore};
use uuid::Uuid;

pub struct WebError(StatusCode, AppError);
pub type WebResult<T> = std::result::Result<T, WebError>;

impl WebError {
    pub fn new(status: StatusCode, message: &str) -> Self {
        Self(status, AppError::new(message))
    }
    pub fn unauthorized() -> Self {
        Self::new(StatusCode::UNAUTHORIZED, "Your DataTrip session has ended")
    }
    pub fn internal() -> Self {
        Self::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not access the workspace",
        )
    }
}

impl From<AppError> for WebError {
    fn from(error: AppError) -> Self {
        Self(StatusCode::BAD_REQUEST, error)
    }
}

/// Data directory prefix removed from hosted error messages (set once at startup).
static DATA_ROOT: std::sync::OnceLock<String> = std::sync::OnceLock::new();

impl IntoResponse for WebError {
    fn into_response(self) -> Response {
        let mut error = self.1;
        if let Some(root) = DATA_ROOT.get() {
            error.message = policy::scrub_paths(&error.message, root);
        }
        (self.0, Json(error)).into_response()
    }
}

/// One audit line on stderr. Values are single tokens; never pass secrets or SQL text.
pub fn audit(event: &str, fields: &[(&str, &str)]) {
    let mut line = format!("audit event={event}");
    for (key, value) in fields {
        let value: String = value
            .chars()
            .take(200)
            .map(|c| {
                if c.is_whitespace() || c.is_control() || c == '"' {
                    '_'
                } else {
                    c
                }
            })
            .collect();
        line.push_str(&format!(" {key}={value}"));
    }
    eprintln!("{line}");
}

/// Session closes run in the background with a deadline so cleanup never stalls requests.
const CLOSE_STEP: Duration = Duration::from_secs(5);
const CLOSE_DEADLINE: Duration = Duration::from_secs(30);

fn spawn_close(session: Arc<BrowserSession>) {
    tokio::spawn(async move {
        let _ = tokio::time::timeout(CLOSE_DEADLINE, session.close()).await;
    });
}

fn lock<T>(m: &std::sync::Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Owner {
    Local { id: String },
    Oidc { issuer: String, subject: String },
    Guest { id: Uuid },
}

impl Owner {
    /// Account label for audit lines.
    pub fn label(&self) -> String {
        match self {
            Owner::Local { id } => format!("local:{id}"),
            Owner::Oidc { subject, .. } => format!("oidc:{subject}"),
            Owner::Guest { .. } => "guest".to_owned(),
        }
    }

    /// Sign-in method shown in the web UI's account chip.
    pub fn method(&self) -> &'static str {
        match self {
            Owner::Local { .. } => "local",
            Owner::Oidc { .. } => "oidc",
            Owner::Guest { .. } => "guest",
        }
    }
}

#[derive(Serialize, Deserialize)]
struct WorkspaceMetadata {
    owner: Owner,
    id: Uuid,
}

pub struct Workspace {
    pub id: Uuid,
    pub dir: PathBuf,
    pub guest: bool,
    pub mutating_connections: Mutex<()>,
    pub file_writes: Mutex<()>,
    pub jobs: Semaphore,
    store: Arc<Store>,
    profiles: Arc<Profiles>,
    known_hosts: Arc<KnownHosts>,
}

impl Drop for Workspace {
    fn drop(&mut self) {
        if self.guest {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }
}

pub struct BrowserSession {
    pub workspace: Arc<Workspace>,
    pub binding: Uuid,
    /// Display name of the signed-in account (user name, OIDC name or e-mail; "Guest").
    pub account_name: String,
    /// How the account signed in: "local", "oidc" or "guest".
    pub method: &'static str,
    pub created: Instant,
    pub expires: Instant,
    /// Guests only: the session ends after this long without requests.
    idle_limit: Option<Duration>,
    last_seen: std::sync::Mutex<Instant>,
    /// Single-use download tickets: ticket -> (file reference, expiry).
    pub downloads: std::sync::Mutex<HashMap<Uuid, (String, Instant)>>,
    pub core: AppState,
    pub jobs: Semaphore,
    pub events_permits: Arc<Semaphore>,
    pub download_permits: Arc<Semaphore>,
    pub opening: Mutex<()>,
    pub runs: crate::jobs::Runs,
    pub sql_runs: datatrip_core::sqlfile::SqlFileRuns,
    pub import_runs: datatrip_core::import::ImportRuns,
    pub ai: datatrip_core::ai::AiState,
    pub vault_oidc: crate::vault_oidc::Flow,
}

impl BrowserSession {
    fn touch(&self) {
        *lock(&self.last_seen) = Instant::now();
    }

    fn last_seen(&self) -> Instant {
        *lock(&self.last_seen)
    }

    fn live(&self, now: Instant) -> bool {
        self.expires > now
            && self
                .idle_limit
                .is_none_or(|limit| now.saturating_duration_since(self.last_seen()) < limit)
    }

    async fn close(&self) {
        self.jobs.close();
        self.runs.stop.cancel();
        let _ = tokio::time::timeout(CLOSE_STEP, datatrip_core::ai::ai_cancel(&self.ai)).await;
        let _ = tokio::time::timeout(CLOSE_STEP, self.vault_oidc.cancel()).await;
        // A connect in progress ends within its own timeout; `jobs` is closed, so no new one starts.
        let _opening = tokio::time::timeout(Duration::from_secs(20), self.opening.lock()).await;
        futures::future::join_all(self.core.sessions.take_all().iter().map(|s| async move {
            let _ = tokio::time::timeout(CLOSE_STEP, s.close()).await;
        }))
        .await;
        // Uploads take the lock only to commit; if it is busy, the next workspace open cleans up.
        if let Ok(_write) =
            tokio::time::timeout(CLOSE_STEP, self.workspace.file_writes.lock()).await
        {
            crate::files::clean_outputs(&self.workspace.dir, Some(self.binding));
        }
    }
}

/// Sign-in rate limits: per client address in front of per account.
pub struct LoginLimits {
    pub per_ip: Limiter,
    pub per_account: Limiter,
    pub guests: Limiter,
}

impl LoginLimits {
    fn new(guest_sign_ins: u32) -> Self {
        let minute = Duration::from_secs(60);
        let backoff = Duration::from_secs(15 * 60);
        LoginLimits {
            per_ip: Limiter::new(20, minute, 10, backoff, 8192),
            per_account: Limiter::new(8, minute, 5, backoff, 8192),
            guests: Limiter::new(guest_sign_ins, Duration::from_secs(600), 0, minute, 8192),
        }
    }

    fn prune(&mut self, now: Instant) {
        self.per_ip.prune(now);
        self.per_account.prune(now);
        self.guests.prune(now);
    }
}

pub struct Runtime {
    pub config: Config,
    pub origin: String,
    pub session_cookie: &'static str,
    pub oidc_cookie: &'static str,
    pub oidc: Option<OidcClient>,
    pub oidc_pending: Mutex<HashMap<Uuid, PendingOidc>>,
    pub login_limits: Mutex<LoginLimits>,
    egress: Arc<datatrip_core::egress::EgressPolicy>,
    pub login_workers: Arc<Semaphore>,
    pub draining: AtomicBool,
    sessions: Mutex<HashMap<Uuid, Arc<BrowserSession>>>,
    workspaces: Mutex<HashMap<PathBuf, Weak<Workspace>>>,
    key: [u8; 32],
    _volume_lock: File,
}

impl Runtime {
    pub async fn open(config: Config, key: [u8; 32]) -> Result<Arc<Self>> {
        let oidc = auth::discover(&config).await?;
        fs::create_dir_all(&config.data_dir).context("Create web data directory")?;
        let lock = OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(config.data_dir.join("instance.lock"))?;
        fs2::FileExt::try_lock_exclusive(&lock)
            .context("Another DataTrip server owns this volume")?;
        let guests = config.data_dir.join("guests");
        match fs::remove_dir_all(&guests) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(e).context("Clean up old guest workspaces"),
        }
        private_directory(&guests)?;
        private_directory(&config.data_dir.join("workspaces"))?;
        let _ = DATA_ROOT.set(
            config
                .data_dir
                .to_string_lossy()
                .trim_end_matches('/')
                .to_owned(),
        );
        datatrip_core::db::sqlite::set_process_memory_limit(
            config.sqlite_memory_mib.saturating_mul(1024 * 1024),
        );
        eprintln!("{}", config.egress_summary());
        let (session_cookie, oidc_cookie) =
            auth::cookie_names(config.public_origin.scheme() == "https");
        let login_limits = LoginLimits::new(config.guest_sign_ins_per_address);
        let runtime = Arc::new(Self {
            origin: config.public_origin.origin().ascii_serialization(),
            egress: Arc::new(config.database_egress()),
            session_cookie,
            oidc_cookie,
            config,
            key,
            oidc,
            oidc_pending: Mutex::new(HashMap::new()),
            login_limits: Mutex::new(login_limits),
            login_workers: Arc::new(Semaphore::new(4)),
            draining: AtomicBool::new(false),
            sessions: Mutex::new(HashMap::new()),
            workspaces: Mutex::new(HashMap::new()),
            _volume_lock: lock,
        });
        let weak = Arc::downgrade(&runtime);
        tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(5));
            loop {
                interval.tick().await;
                let Some(runtime) = weak.upgrade() else { break };
                runtime.expire().await;
            }
        });
        Ok(runtime)
    }

    async fn workspace(&self, owner: Owner) -> Result<Arc<Workspace>> {
        let guest = matches!(owner, Owner::Guest { .. });
        let hash = hex::encode(Sha256::digest(serde_json::to_vec(&owner)?));
        let dir = self
            .config
            .data_dir
            .join(if guest { "guests" } else { "workspaces" })
            .join(hash);
        let mut workspaces = self.workspaces.lock().await;
        if let Some(workspace) = workspaces.get(&dir).and_then(Weak::upgrade) {
            return Ok(workspace);
        }
        let (metadata, created) = workspace_metadata(&dir, owner)?;
        crate::files::clean_outputs(&dir, None);
        let store = match Store::open_hosted(&dir, &self.key, metadata.id.to_string()).await {
            Ok(store) => Arc::new(store),
            Err(e) => {
                if guest && created {
                    let _ = fs::remove_dir_all(&dir);
                }
                return Err(e.into());
            }
        };
        let workspace = Arc::new(Workspace {
            id: metadata.id,
            guest,
            profiles: Arc::new(Profiles::new(&dir, store.clone())),
            store,
            dir: dir.clone(),
            mutating_connections: Mutex::new(()),
            file_writes: Mutex::new(()),
            jobs: Semaphore::new(16),
            known_hosts: Arc::new(KnownHosts::load_for(&dir, false)),
        });
        workspaces.retain(|_, workspace| workspace.strong_count() != 0);
        workspaces.insert(dir, Arc::downgrade(&workspace));
        Ok(workspace)
    }

    pub fn client_ip(&self, headers: &HeaderMap, peer: SocketAddr) -> IpAddr {
        let forwarded: Vec<&str> = headers
            .get_all("x-forwarded-for")
            .iter()
            .filter_map(|value| value.to_str().ok())
            .collect();
        policy::client_ip(peer.ip(), &forwarded, &self.config.trusted_proxy_nets)
    }

    pub async fn login(
        &self,
        old: Option<Uuid>,
        owner: Owner,
        account_name: String,
    ) -> WebResult<(Uuid, Arc<BrowserSession>)> {
        let guest = matches!(owner, Owner::Guest { .. });
        let method = owner.method();
        let mut sessions = self.sessions.lock().await;
        if self.draining.load(std::sync::atomic::Ordering::Acquire) {
            return Err(WebError::new(
                StatusCode::SERVICE_UNAVAILABLE,
                "Session limit reached",
            ));
        }
        // The session this browser replaces does not count against the limits.
        let others = |sessions: &HashMap<Uuid, Arc<BrowserSession>>| {
            sessions
                .iter()
                .filter(|(token, _)| Some(**token) != old)
                .map(|(token, session)| (*token, session.clone()))
                .collect::<Vec<_>>()
        };
        if guest
            && others(&sessions)
                .iter()
                .filter(|(_, s)| s.workspace.guest)
                .count()
                >= self.config.guest_max_sessions
        {
            return Err(WebError::new(
                StatusCode::SERVICE_UNAVAILABLE,
                "Guest session limit reached; try again later",
            ));
        }
        let workspace = self
            .workspace(owner)
            .await
            .map_err(|_| WebError::internal())?;
        let mut evicted = Vec::new();
        let current = others(&sessions);
        if current.len() >= self.config.max_sessions {
            // Guests never lock out named users: the least recently used guest makes room.
            let lru_guest = policy::oldest(
                current
                    .iter()
                    .filter(|(_, s)| s.workspace.guest)
                    .map(|(token, s)| (*token, s.last_seen())),
            );
            match lru_guest.filter(|_| !guest) {
                Some(token) => evicted.extend(sessions.remove(&token)),
                None => {
                    return Err(WebError::new(
                        StatusCode::SERVICE_UNAVAILABLE,
                        "Session limit reached",
                    ))
                }
            }
        }
        // A fresh sign-in replaces the workspace's oldest browser session beyond the limit.
        let same_workspace: Vec<(Uuid, Instant)> = others(&sessions)
            .iter()
            .filter(|(_, s)| s.workspace.id == workspace.id)
            .map(|(token, s)| (*token, s.created))
            .collect();
        if same_workspace.len() >= 4 {
            if let Some(token) = policy::oldest(same_workspace) {
                evicted.extend(sessions.remove(&token));
            }
        }
        let ssh_dir = workspace.dir.clone();
        let ssh_endpoints = self.config.ssh_endpoints.clone();
        let tunnels = Arc::new(TunnelManager::with_policy(
            workspace.profiles.clone(),
            workspace.known_hosts.clone(),
            Some(Arc::new(move |profile| {
                ssh_profile_files(&ssh_dir, &ssh_endpoints, profile)
            })),
        ));
        let mut core =
            AppState::with_tunnels(workspace.store.clone(), workspace.profiles.clone(), tunnels);
        let dir = workspace.dir.clone();
        let vault_dir = dir.clone();
        let vault_servers = self.config.restricted_vault_servers().map(<[_]>::to_vec);
        let listed_vault = self.config.listed_vault_servers().to_vec();
        let vault_egress = Arc::new(self.config.vault_egress());
        let trusted_vault = Arc::new(datatrip_core::egress::EgressPolicy::trusted());
        let budget_dir = dir.clone();
        core.creds = core.creds.with_hosted_policy(
            move |config| crate::files::database_files(&dir, config),
            move |mut config| {
                use datatrip_core::model::VaultTokenSource;
                let url = config
                    .address
                    .as_deref()
                    .and_then(|address| url::Url::parse(address).ok())
                    .filter(crate::config::valid_http_endpoint)
                    .ok_or_else(|| {
                        AppError::new("Hosted Vault requires a valid HTTP or HTTPS base URL")
                    })?;
                if vault_servers
                    .as_ref()
                    .is_some_and(|allowed| !allowed.contains(&url))
                {
                    return Err(AppError::new(
                        "Vault address is outside the instance's allowed servers",
                    ));
                }
                if !matches!(
                    config.token_source,
                    VaultTokenSource::Keychain | VaultTokenSource::Oidc
                ) {
                    return Err(AppError::new(
                        "Hosted Vault requires a workspace token (Keychain or OIDC)",
                    ));
                }
                config.egress = Some(if listed_vault.contains(&url) {
                    trusted_vault.clone()
                } else {
                    vault_egress.clone()
                });
                config.address = Some(url.to_string());
                config.ca_cert_path = config
                    .ca_cert_path
                    .as_deref()
                    .map(|reference| crate::files::material(&vault_dir, reference))
                    .transpose()?;
                config.hosted = true;
                Ok(config)
            },
            datatrip_core::credentials::HostedOptions {
                egress: self.egress.clone(),
                force_read_only: self.config.read_only,
                sqlite_budget: Arc::new(move |path: &str| {
                    crate::files::sqlite_budget(&budget_dir, path)
                }),
            },
        );
        let token = Uuid::new_v4();
        let provider_url = |url: &Option<url::Url>| {
            url.as_ref()
                .map(|url| url.as_str().trim_end_matches('/').to_owned())
        };
        let ai = datatrip_core::ai::AiState::hosted(
            workspace.store.clone(),
            provider_url(&self.config.openai_url),
            provider_url(&self.config.ollama_url),
        );
        let now = Instant::now();
        let lifetime = if guest {
            self.config.guest_session_seconds
        } else {
            self.config.session_seconds
        };
        let session = Arc::new(BrowserSession {
            workspace,
            binding: Uuid::new_v4(),
            account_name,
            method,
            created: now,
            expires: now + Duration::from_secs(lifetime),
            idle_limit: guest.then_some(Duration::from_secs(self.config.guest_idle_seconds)),
            last_seen: std::sync::Mutex::new(now),
            downloads: std::sync::Mutex::new(HashMap::new()),
            core,
            jobs: Semaphore::new(8),
            events_permits: Arc::new(Semaphore::new(4)),
            download_permits: Arc::new(Semaphore::new(2)),
            opening: Mutex::new(()),
            runs: Default::default(),
            sql_runs: Default::default(),
            import_runs: Default::default(),
            ai,
            vault_oidc: Default::default(),
        });
        let previous = old.and_then(|token| sessions.remove(&token));
        sessions.insert(token, session.clone());
        drop(sessions);
        for session in evicted {
            audit(
                "session-evicted",
                &[("workspace", &session.workspace.id.to_string())],
            );
            spawn_close(session);
        }
        if let Some(previous) = previous {
            spawn_close(previous);
        }
        Ok((token, session))
    }

    pub async fn session(&self, token: Option<Uuid>) -> Option<Arc<BrowserSession>> {
        let session = {
            let sessions = self.sessions.lock().await;
            sessions
                .get(&token?)
                .filter(|s| s.live(Instant::now()))
                .cloned()?
        };
        session.touch();
        Some(session)
    }

    pub async fn authorized(&self, headers: &HeaderMap) -> WebResult<Arc<BrowserSession>> {
        let session = self
            .session(auth::cookie(headers, self.session_cookie))
            .await
            .ok_or_else(WebError::unauthorized)?;
        let binding = headers
            .get("x-datatrip-session")
            .and_then(|h| h.to_str().ok())
            .and_then(|value| Uuid::parse_str(value).ok());
        if binding != Some(session.binding) {
            return Err(WebError::unauthorized());
        }
        Ok(session)
    }

    pub async fn logout(&self, token: Uuid) {
        let session = self.sessions.lock().await.remove(&token);
        if let Some(session) = session {
            spawn_close(session);
        }
    }

    async fn expire(&self) {
        let now = Instant::now();
        let (expired, active) = {
            let mut sessions = self.sessions.lock().await;
            let expired: Vec<_> = sessions
                .iter()
                .filter_map(|(id, s)| (!s.live(now)).then_some(*id))
                .collect();
            let expired = expired
                .into_iter()
                .filter_map(|id| sessions.remove(&id))
                .collect::<Vec<_>>();
            (expired, sessions.values().cloned().collect::<Vec<_>>())
        };
        self.oidc_pending
            .lock()
            .await
            .retain(|_, p| p.expires > now);
        self.login_limits.lock().await.prune(now);
        for session in expired {
            spawn_close(session);
        }
        let limit = Duration::from_secs(self.config.idle_seconds);
        let idle: Vec<_> = active
            .iter()
            .flat_map(|s| s.core.sessions.take_idle(limit))
            .collect();
        if !idle.is_empty() {
            tokio::spawn(futures::future::join_all(idle.into_iter().map(
                |s| async move {
                    let _ = tokio::time::timeout(CLOSE_STEP, s.close()).await;
                },
            )));
        }
    }

    pub async fn shutdown(&self) {
        let sessions = std::mem::take(&mut *self.sessions.lock().await);
        futures::future::join_all(sessions.values().map(|s| async move {
            let _ = tokio::time::timeout(CLOSE_DEADLINE, s.close()).await;
        }))
        .await;
    }
}

pub fn ssh_profile_files(
    dir: &Path,
    endpoints: &[std::net::SocketAddr],
    profile: &datatrip_core::model::SshProfile,
) -> datatrip_core::error::AppResult<datatrip_core::model::SshProfile> {
    let endpoint = profile
        .host
        .parse::<std::net::IpAddr>()
        .ok()
        .map(|ip| std::net::SocketAddr::new(ip, profile.port.unwrap_or(22)));
    if !endpoint.is_some_and(|address| endpoints.contains(&address)) {
        return Err(AppError::new(
            "SSH server is outside the instance's allowed endpoints",
        ));
    }
    let mut profile = profile.clone();
    profile.private_key_path = profile
        .private_key_path
        .as_deref()
        .map(|reference| crate::files::material(dir, reference))
        .transpose()?;
    Ok(profile)
}

fn workspace_metadata(dir: &Path, owner: Owner) -> Result<(WorkspaceMetadata, bool)> {
    private_directory(dir)?;
    let path = dir.join("owner.json");
    match fs::read(&path) {
        Ok(bytes) => {
            let metadata: WorkspaceMetadata = serde_json::from_slice(&bytes)?;
            if metadata.owner != owner {
                bail!("Workspace owner mismatch");
            }
            Ok((metadata, false))
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            let metadata = WorkspaceMetadata {
                owner,
                id: Uuid::new_v4(),
            };
            let temporary = path.with_extension("tmp");
            fs::write(&temporary, serde_json::to_vec(&metadata)?)?;
            fs::rename(temporary, path)?;
            Ok((metadata, true))
        }
        Err(error) => Err(error.into()),
    }
}

fn private_directory(path: &Path) -> std::io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(path)
}
