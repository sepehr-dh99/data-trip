use crate::{
    config::Config,
    net::Peer,
    runtime::{audit, BrowserSession, Owner, Runtime, WebError, WebResult},
};
use anyhow::{bail, Context, Result};
use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, SaltString},
    Argon2, PasswordHasher, PasswordVerifier,
};
use axum::{
    extract::{ConnectInfo, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Redirect, Response},
    Json,
};
use openidconnect::{
    core::{CoreAuthenticationFlow, CoreClient, CoreProviderMetadata},
    reqwest, AccessTokenHash, AuthorizationCode, ClientId, ClientSecret, CsrfToken,
    EndpointMaybeSet, EndpointNotSet, EndpointSet, IssuerUrl, Nonce, OAuth2TokenResponse,
    PkceCodeChallenge, PkceCodeVerifier, RedirectUrl, TokenResponse,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    net::IpAddr,
    sync::Arc,
    time::{Duration, Instant},
};
use uuid::Uuid;

const CALLBACK: &str = "/api/v1/login/oidc/callback";
const OIDC_TIMEOUT: u64 = 300;
/// Pending OIDC sign-ins per client address.
const OIDC_PENDING_PER_CLIENT: usize = 8;

/// (session, OIDC) cookie names. Over HTTPS the `__Host-` prefix pins them to this origin
/// (Secure, Path=/, no Domain); loopback HTTP development cannot use the prefix.
pub fn cookie_names(secure: bool) -> (&'static str, &'static str) {
    if secure {
        ("__Host-datatrip_session", "__Host-datatrip_oidc")
    } else {
        ("datatrip_session", "datatrip_oidc")
    }
}

type Provider = CoreClient<
    EndpointSet,
    EndpointNotSet,
    EndpointNotSet,
    EndpointNotSet,
    EndpointMaybeSet,
    EndpointMaybeSet,
>;
pub struct OidcClient {
    http: reqwest::Client,
    provider: Provider,
}

pub struct PendingOidc {
    pub expires: Instant,
    csrf: CsrfToken,
    nonce: Nonce,
    verifier: PkceCodeVerifier,
    session: Option<Uuid>,
    client: IpAddr,
}

pub async fn discover(config: &Config) -> Result<Option<OidcClient>> {
    let Some(oidc) = &config.auth.oidc else {
        return Ok(None);
    };
    let secure = |url: &url::Url| {
        url.scheme() == "https"
            || (config.public_origin.scheme() == "http"
                && url.scheme() == "http"
                && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")))
    };
    let issuer = IssuerUrl::new(oidc.issuer.clone()).context("Invalid OIDC issuer URL")?;
    if oidc.client_id.trim().is_empty()
        || !secure(issuer.url())
        || issuer.url().host().is_none()
        || !issuer.url().username().is_empty()
        || issuer.url().password().is_some()
        || issuer.url().query().is_some()
        || issuer.url().fragment().is_some()
    {
        bail!("Invalid OIDC client or issuer configuration");
    }
    let secret = oidc
        .client_secret_env
        .as_ref()
        .map(|name| {
            std::env::var(name)
                .ok()
                .filter(|secret| !secret.is_empty())
                .map(ClientSecret::new)
                .context("Missing configured OIDC client secret")
        })
        .transpose()?;
    let http = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .timeout(Duration::from_secs(10))
        .build()?;
    let metadata = CoreProviderMetadata::discover_async(issuer, &http)
        .await
        .map_err(|_| anyhow::anyhow!("OIDC discovery failed"))?;
    if !secure(metadata.authorization_endpoint().url())
        || !metadata
            .token_endpoint()
            .is_some_and(|endpoint| secure(endpoint.url()))
        || !secure(metadata.jwks_uri().url())
    {
        bail!("OIDC provider did not supply secure endpoints");
    }
    let provider =
        CoreClient::from_provider_metadata(metadata, ClientId::new(oidc.client_id.clone()), secret)
            .set_redirect_uri(RedirectUrl::from_url(config.public_origin.join(CALLBACK)?));
    Ok(Some(OidcClient { http, provider }))
}

pub fn hash_password(stdin: bool) -> Result<()> {
    let password = if stdin {
        use std::io::BufRead;
        std::io::stdin()
            .lock()
            .lines()
            .next()
            .transpose()?
            .unwrap_or_default()
    } else {
        let password = rpassword::prompt_password("Password: ")?;
        if password != rpassword::prompt_password("Confirm password: ")? {
            bail!("Passwords did not match");
        }
        password
    };
    if password.is_empty() || password.len() > 1024 {
        bail!("Passwords did not match or have an invalid length");
    }
    let salt = SaltString::generate(&mut OsRng);
    let hash = Argon2::default().hash_password(password.as_bytes(), &salt)?;
    println!("{hash}");
    Ok(())
}

pub fn cookie(headers: &HeaderMap, name: &str) -> Option<Uuid> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|cookies| cookies.split(';'))
        .filter_map(|cookie| cookie.trim().split_once('='))
        .find_map(|(key, value)| (key == name).then(|| Uuid::parse_str(value).ok()).flatten())
}

fn set_cookie(
    runtime: &Runtime,
    name: &str,
    value: Option<Uuid>,
    seconds: u64,
) -> header::HeaderValue {
    let token = value.map(|id| id.to_string()).unwrap_or_default();
    let secure = if runtime.config.public_origin.scheme() == "https" {
        "; Secure"
    } else {
        ""
    };
    format!("{name}={token}; Path=/; Max-Age={seconds}; HttpOnly; SameSite=Lax{secure}")
        .parse()
        .unwrap()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDescription {
    workspace_id: Uuid,
    binding: Uuid,
    guest: bool,
    /// Account chip: display name and sign-in method ("local", "oidc", "guest").
    name: String,
    method: &'static str,
}

impl From<&BrowserSession> for SessionDescription {
    fn from(session: &BrowserSession) -> Self {
        Self {
            workspace_id: session.workspace.id,
            binding: session.binding,
            guest: session.workspace.guest,
            name: session.account_name.clone(),
            method: session.method,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    session: Option<SessionDescription>,
    anonymous: bool,
    local: bool,
    oidc: bool,
    version: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    instance_name: Option<String>,
}

pub async fn session(State(runtime): State<Arc<Runtime>>, headers: HeaderMap) -> Json<Entry> {
    Json(Entry {
        session: runtime
            .session(cookie(&headers, runtime.session_cookie))
            .await
            .as_deref()
            .map(Into::into),
        anonymous: runtime.config.auth.anonymous,
        local: runtime.config.auth.local.is_some(),
        oidc: runtime.oidc.is_some(),
        version: env!("CARGO_PKG_VERSION"),
        instance_name: runtime.config.instance_name.clone(),
    })
}

#[derive(Deserialize)]
pub struct Login {
    username: String,
    password: String,
}

fn too_many(wait: Duration) -> WebError {
    let secs = wait.as_secs().max(1);
    let when = if secs >= 120 {
        format!("{} minutes", secs.div_ceil(60))
    } else if secs == 1 {
        "1 second".to_string()
    } else {
        format!("{secs} seconds")
    };
    WebError::new(
        StatusCode::TOO_MANY_REQUESTS,
        &format!("Too many sign-in attempts; try again in {when}"),
    )
}

/// Rate-limit key of a submitted user name. Unknown names get their own bucket, so throttling does
/// not reveal which accounts exist.
fn account_key(username: &str) -> String {
    hex::encode(&Sha256::digest(username.as_bytes())[..16])
}

pub async fn login(
    State(runtime): State<Arc<Runtime>>,
    ConnectInfo(peer): ConnectInfo<Peer>,
    headers: HeaderMap,
    Json(login): Json<Login>,
) -> WebResult<Response> {
    let credentials = || WebError::new(StatusCode::UNAUTHORIZED, "Invalid username or password");
    let local = runtime.config.auth.local.as_ref().ok_or_else(credentials)?;
    let ip = runtime.client_ip(&headers, peer.0);
    let ip_key = ip.to_string();
    let account = account_key(&login.username);
    {
        let now = Instant::now();
        let mut limits = runtime.login_limits.lock().await;
        let allowed = limits
            .per_ip
            .attempt(&ip_key, now)
            .and_then(|()| limits.per_account.attempt(&account, now));
        if let Err(wait) = allowed {
            audit(
                "sign-in",
                &[
                    ("method", "local"),
                    ("result", "throttled"),
                    ("ip", &ip_key),
                ],
            );
            return Err(too_many(wait));
        }
    }
    if login.username.len() > 128 || login.password.len() > 1024 {
        return Err(credentials());
    }
    let user = local
        .users
        .iter()
        .find(|user| user.username == login.username);
    let hash = user.unwrap_or(&local.users[0]).password_hash.clone();
    let password = login.password;
    let worker = runtime
        .login_workers
        .clone()
        .try_acquire_owned()
        .map_err(|_| {
            WebError::new(
                StatusCode::TOO_MANY_REQUESTS,
                "Sign-in is busy; try again shortly",
            )
        })?;
    let valid = tokio::task::spawn_blocking(move || {
        let _worker = worker;
        PasswordHash::new(&hash).is_ok_and(|hash| {
            Argon2::default()
                .verify_password(password.as_bytes(), &hash)
                .is_ok()
        })
    })
    .await
    .map_err(|_| WebError::internal())?;
    let user = user.filter(|_| valid);
    {
        let now = Instant::now();
        let mut limits = runtime.login_limits.lock().await;
        if user.is_some() {
            // Only the account's own backoff resets; the address keeps its failure history.
            limits.per_account.success(&account);
        } else {
            limits.per_ip.failure(&ip_key, now);
            limits.per_account.failure(&account, now);
        }
    }
    let Some(user) = user else {
        audit(
            "sign-in",
            &[("method", "local"), ("result", "failure"), ("ip", &ip_key)],
        );
        return Err(credentials());
    };
    enter(
        &runtime,
        &headers,
        Owner::Local {
            id: user.id.clone(),
        },
        user.username.clone(),
        ip,
    )
    .await
}

pub async fn guest(
    State(runtime): State<Arc<Runtime>>,
    ConnectInfo(peer): ConnectInfo<Peer>,
    headers: HeaderMap,
) -> WebResult<Response> {
    if !runtime.config.auth.anonymous {
        return Err(WebError::unauthorized());
    }
    let ip = runtime.client_ip(&headers, peer.0);
    let limited = runtime
        .login_limits
        .lock()
        .await
        .guests
        .attempt(&ip.to_string(), Instant::now());
    if let Err(wait) = limited {
        audit(
            "sign-in",
            &[
                ("method", "guest"),
                ("result", "throttled"),
                ("ip", &ip.to_string()),
            ],
        );
        return Err(too_many(wait));
    }
    enter(
        &runtime,
        &headers,
        Owner::Guest { id: Uuid::new_v4() },
        "Guest".to_owned(),
        ip,
    )
    .await
}

async fn enter(
    runtime: &Runtime,
    headers: &HeaderMap,
    owner: Owner,
    account_name: String,
    ip: IpAddr,
) -> WebResult<Response> {
    let label = owner.label();
    let method = label.split(':').next().unwrap_or("guest").to_owned();
    let (token, session) = match runtime
        .login(cookie(headers, runtime.session_cookie), owner, account_name)
        .await
    {
        Ok(entered) => entered,
        Err(error) => {
            audit(
                "sign-in",
                &[
                    ("method", &method),
                    ("result", "unavailable"),
                    ("ip", &ip.to_string()),
                ],
            );
            return Err(error);
        }
    };
    audit(
        "sign-in",
        &[
            ("method", &method),
            ("result", "success"),
            ("account", &label),
            ("workspace", &session.workspace.id.to_string()),
            ("ip", &ip.to_string()),
        ],
    );
    let mut response = Json(SessionDescription::from(&*session)).into_response();
    response.headers_mut().append(
        header::SET_COOKIE,
        set_cookie(
            runtime,
            runtime.session_cookie,
            Some(token),
            session_lifetime(runtime, &session),
        ),
    );
    Ok(response)
}

fn session_lifetime(runtime: &Runtime, session: &BrowserSession) -> u64 {
    if session.workspace.guest {
        runtime.config.guest_session_seconds
    } else {
        runtime.config.session_seconds
    }
}

/// Always clears this browser's cookies; the server session ends only with a valid binding.
pub async fn logout(State(runtime): State<Arc<Runtime>>, headers: HeaderMap) -> Response {
    let mut response = StatusCode::NO_CONTENT.into_response();
    if let Some(token) = cookie(&headers, runtime.session_cookie) {
        match runtime.authorized(&headers).await {
            Ok(session) => {
                runtime.logout(token).await;
                audit(
                    "sign-out",
                    &[("workspace", &session.workspace.id.to_string())],
                );
            }
            Err(error) => response = error.into_response(),
        }
    }
    if let Some(pending) = cookie(&headers, runtime.oidc_cookie) {
        runtime.oidc_pending.lock().await.remove(&pending);
    }
    for name in [runtime.session_cookie, runtime.oidc_cookie] {
        response
            .headers_mut()
            .append(header::SET_COOKIE, set_cookie(&runtime, name, None, 0));
    }
    response
}

pub async fn oidc_start(
    State(runtime): State<Arc<Runtime>>,
    ConnectInfo(peer): ConnectInfo<Peer>,
    headers: HeaderMap,
) -> WebResult<Response> {
    let client = runtime.oidc.as_ref().ok_or_else(WebError::unauthorized)?;
    let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
    let (url, csrf, nonce) = client
        .provider
        .authorize_url(
            CoreAuthenticationFlow::AuthorizationCode,
            CsrfToken::new_random,
            Nonce::new_random,
        )
        .set_pkce_challenge(challenge)
        .url();
    let client = runtime.client_ip(&headers, peer.0);
    let mut pending = runtime.oidc_pending.lock().await;
    if let Some(old) = cookie(&headers, runtime.oidc_cookie) {
        pending.remove(&old);
    }
    let now = Instant::now();
    pending.retain(|_, p| p.expires > now);
    if pending.len() >= 256
        || pending.values().filter(|p| p.client == client).count() >= OIDC_PENDING_PER_CLIENT
    {
        return Err(WebError::new(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many pending sign-ins",
        ));
    }
    let key = Uuid::new_v4();
    pending.insert(
        key,
        PendingOidc {
            expires: Instant::now() + Duration::from_secs(OIDC_TIMEOUT),
            csrf,
            nonce,
            verifier,
            session: cookie(&headers, runtime.session_cookie),
            client,
        },
    );
    let mut response = Json(serde_json::json!({ "url": url })).into_response();
    response.headers_mut().append(
        header::SET_COOKIE,
        set_cookie(&runtime, runtime.oidc_cookie, Some(key), OIDC_TIMEOUT),
    );
    Ok(response)
}

#[derive(Deserialize)]
pub struct Callback {
    code: Option<String>,
    state: Option<String>,
}

pub async fn oidc_callback(
    State(runtime): State<Arc<Runtime>>,
    headers: HeaderMap,
    Query(query): Query<Callback>,
) -> Response {
    let result = finish_oidc(&runtime, &headers, query).await;
    if let Err(error) = &result {
        audit(
            "sign-in",
            &[
                ("method", "oidc"),
                ("result", "failure"),
                ("reason", &error.to_string()),
            ],
        );
    }
    let mut response = Redirect::to(if result.is_ok() {
        "/"
    } else {
        "/?signInFailed=1"
    })
    .into_response();
    response.headers_mut().append(
        header::SET_COOKIE,
        set_cookie(&runtime, runtime.oidc_cookie, None, 0),
    );
    response
        .headers_mut()
        .insert(header::REFERRER_POLICY, "no-referrer".parse().unwrap());
    if let Ok(token) = result {
        response.headers_mut().append(
            header::SET_COOKIE,
            set_cookie(
                &runtime,
                runtime.session_cookie,
                Some(token),
                runtime.config.session_seconds,
            ),
        );
    }
    response
}

/// The account chip's name of an OIDC account: `name`, `preferred_username`, e-mail, else the subject (at most 64
/// characters, control characters removed).
fn oidc_display_name(payload: &Value, email: Option<&str>, subject: &str) -> String {
    let claim = |key: &str| {
        payload
            .get(key)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
    };
    let name = claim("name")
        .or_else(|| claim("preferred_username"))
        .or(email.map(str::trim).filter(|value| !value.is_empty()))
        .unwrap_or(subject);
    name.chars().filter(|c| !c.is_control()).take(64).collect()
}

async fn finish_oidc(runtime: &Runtime, headers: &HeaderMap, query: Callback) -> Result<Uuid> {
    let client = runtime.oidc.as_ref().context("OIDC disabled")?;
    let key = cookie(headers, runtime.oidc_cookie).context("Missing login cookie")?;
    let pending = runtime
        .oidc_pending
        .lock()
        .await
        .remove(&key)
        .context("No pending login")?;
    if pending.expires < Instant::now()
        || pending.session != cookie(headers, runtime.session_cookie)
        || query.state.as_ref() != Some(pending.csrf.secret())
    {
        bail!("Invalid login state");
    }
    let token = client
        .provider
        .exchange_code(AuthorizationCode::new(query.code.context("No login code")?))?
        .set_pkce_verifier(pending.verifier)
        .request_async(&client.http)
        .await?;
    let id = token.id_token().context("No identity token")?;
    let verifier = client.provider.id_token_verifier();
    let claims = id.claims(&verifier, &pending.nonce)?;
    if let Some(expected) = claims.access_token_hash() {
        let actual = AccessTokenHash::from_token(
            token.access_token(),
            id.signing_alg()?,
            id.signing_key(&verifier)?,
        )?;
        if &actual != expected {
            bail!("Invalid access token binding");
        }
    }
    let subject = claims.subject().as_str().to_owned();
    // The signature was verified above; read the claims the allow rules need from the payload.
    let payload: Value = crate::policy::jwt_payload(&id.to_string())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .context("Unreadable identity token")?;
    let oidc = runtime.config.auth.oidc.as_ref().context("OIDC disabled")?;
    let email = payload.get("email").and_then(Value::as_str);
    let email_verified = match payload.get("email_verified") {
        Some(Value::Bool(verified)) => *verified,
        Some(Value::String(verified)) => verified == "true",
        _ => false,
    };
    let claim = if oidc.groups_claim.starts_with('/') {
        payload.pointer(&oidc.groups_claim)
    } else {
        payload.get(&oidc.groups_claim)
    };
    let groups: Vec<String> = match claim {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(Value::as_str)
            .map(str::to_owned)
            .collect(),
        Some(Value::String(group)) => vec![group.clone()],
        _ => Vec::new(),
    };
    if !oidc
        .rules()
        .allows(&subject, email, email_verified, &groups)
    {
        bail!("account not allowed");
    }
    let name = oidc_display_name(&payload, email, &subject);
    let owner = Owner::Oidc {
        issuer: claims.issuer().as_str().to_owned(),
        subject,
    };
    let label = owner.label();
    let (token, session) = runtime
        .login(pending.session, owner, name)
        .await
        .map_err(|_| anyhow::anyhow!("Workspace unavailable"))?;
    audit(
        "sign-in",
        &[
            ("method", "oidc"),
            ("result", "success"),
            ("account", &label),
            ("workspace", &session.workspace.id.to_string()),
        ],
    );
    Ok(token)
}
