//! v0.24 (board AD): Kafka schema registry — a read-only client for the Confluent Schema Registry API (and
//! Apicurio through its Confluent-compatible endpoint `/apis/ccompat/v7`), the per-session schema cache used to
//! decode consumed messages, and the registry operations behind the explorer's Schemas node, the subject tab,
//! the connection dialog's "Test registry" and Produce "Use schema".
//!
//! Only GET requests are ever sent: `/schemas/ids/{id}`, `/schemas/ids/{id}/versions`, `/subjects`,
//! `/subjects/{s}/versions[/{v}]`, `/config[/{s}]`, `/schemas?latestOnly=true` and version metadata. Nothing is
//! registered, changed or deleted. The HTTP layer is the `Transport` trait (reqwest with rustls in the app), so
//! the logic is tested without a registry. Hosted instances apply the workspace egress policy to the registry
//! URL like every other outbound connection (IP-literal check + a policy-checking DNS resolver, no redirects).

use crate::credentials::CredentialSource;
use crate::error::{AppError, AppResult};
use crate::model::{ConnectionConfig, Driver, KafkaDecoded, SchemaRegistryConfig};
use crate::sr_codec::{self, Compiled, FailKind, RegistrySchema};
use crate::sr_wire;
use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
/// Largest registry reply read.
const MAX_BODY: usize = 8 * 1024 * 1024;
/// Reference chains deeper / wider than this are refused.
const MAX_REF_DEPTH: usize = 8;
const MAX_REFS: usize = 64;
/// Version ids fetched for a subject tab (newest first).
const MAX_VERSIONS: usize = 50;
/// Subjects whose latest version is looked up one by one when `/schemas?latestOnly=true` is unavailable.
const MAX_SUBJECT_LOOKUPS: usize = 200;

/// A failed registry call: what kind of failure (for the UI) and a readable message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Fail {
    pub kind: FailKind,
    pub message: String,
}

impl Fail {
    pub fn new(kind: FailKind, message: impl Into<String>) -> Self {
        Fail {
            kind,
            message: message.into(),
        }
    }
}

impl From<Fail> for AppError {
    fn from(f: Fail) -> AppError {
        AppError::new(f.message)
    }
}

pub struct HttpReply {
    pub status: u16,
    pub content_type: String,
    pub body: Vec<u8>,
}

/// One GET: path segments (each percent-encoded) relative to the registry URL, or to the URL's origin.
pub struct Get<'a> {
    pub segments: &'a [&'a str],
    pub query: Option<&'a str>,
    pub from_root: bool,
}

pub trait Transport: Send + Sync {
    fn get<'a>(&'a self, req: Get<'a>) -> BoxFuture<'a, Result<HttpReply, Fail>>;
    /// "host:port" for messages.
    fn target(&self) -> String;
}

// ---------------------------------------------------------------------------------------------------------
// reqwest transport
// ---------------------------------------------------------------------------------------------------------

enum Auth {
    None,
    Basic(String, Option<String>),
    Bearer(String),
}

pub struct HttpTransport {
    client: reqwest::Client,
    base: reqwest::Url,
    auth: Auth,
}

/// Everything needed to talk to one registry.
pub struct Endpoint {
    pub url: String,
    pub api: String,
    /// (user, password) for basic auth.
    pub basic: Option<(String, Option<String>)>,
    pub bearer: Option<String>,
    /// PEM file of the CA to trust (the brokers' CA).
    pub ca_path: Option<String>,
    pub egress: Option<Arc<crate::egress::EgressPolicy>>,
    pub hosted: bool,
}

impl HttpTransport {
    pub fn new(e: &Endpoint) -> Result<HttpTransport, Fail> {
        let config = |m: String| Fail::new(FailKind::Config, m);
        let url = e.url.trim();
        if !(url.starts_with("https://") || url.starts_with("http://")) {
            return Err(config(
                "The registry URL must start with http:// or https://".into(),
            ));
        }
        let base = reqwest::Url::parse(url)
            .map_err(|_| config("The registry URL is not a valid URL".into()))?;
        if base.host_str().is_none() || !base.username().is_empty() || base.password().is_some() {
            return Err(config(
                "Put the registry user and password in Authentication, not in the URL".into(),
            ));
        }
        if let Some(policy) = &e.egress {
            crate::egress::check_url_host(policy, "Schema registry address", url)
                .map_err(|err| config(err.message))?;
        }
        let mut b = reqwest::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(REQUEST_TIMEOUT);
        if e.hosted {
            b = b.redirect(reqwest::redirect::Policy::none()).no_proxy();
        }
        if let Some(policy) = &e.egress {
            b = b.dns_resolver(Arc::new(crate::egress::PolicyResolver(policy.clone())));
        }
        if let Some(p) = e
            .ca_path
            .as_deref()
            .map(str::trim)
            .filter(|p| !p.is_empty())
        {
            let path = crate::vault::expand_tilde(p);
            let shown = if e.hosted { "file" } else { path.as_str() };
            let bytes = std::fs::read(&path).map_err(|err| {
                config(format!(
                    "Could not read the brokers' CA certificate {}: {}",
                    shown, err
                ))
            })?;
            let cert = reqwest::Certificate::from_pem(&bytes).map_err(|err| {
                config(format!("{} is not a valid PEM certificate: {}", shown, err))
            })?;
            b = b.add_root_certificate(cert);
        }
        let client = b.build().map_err(|err| {
            config(format!(
                "Could not set up the registry HTTP client: {}",
                err
            ))
        })?;
        let auth = match (&e.basic, &e.bearer) {
            (Some((u, p)), _) => Auth::Basic(u.clone(), p.clone()),
            (None, Some(t)) => Auth::Bearer(t.clone()),
            _ => Auth::None,
        };
        Ok(HttpTransport { client, base, auth })
    }

    fn url_for(&self, req: &Get<'_>) -> Result<reqwest::Url, Fail> {
        let mut url = self.base.clone();
        {
            let mut segs = url
                .path_segments_mut()
                .map_err(|_| Fail::new(FailKind::Config, "The registry URL cannot take a path"))?;
            if req.from_root {
                segs.clear();
            } else {
                segs.pop_if_empty();
            }
            for s in req.segments {
                segs.push(s);
            }
        }
        url.set_query(req.query);
        Ok(url)
    }

    fn net_fail(&self, e: &reqwest::Error) -> Fail {
        let target = self.target();
        if e.is_timeout() {
            return Fail::new(
                FailKind::Timeout,
                if e.is_connect() {
                    format!(
                        "Couldn’t reach {} — connect timeout after {} s",
                        target,
                        CONNECT_TIMEOUT.as_secs()
                    )
                } else {
                    format!(
                        "{} did not answer within {} s",
                        target,
                        REQUEST_TIMEOUT.as_secs()
                    )
                },
            );
        }
        let mut parts: Vec<String> = Vec::new();
        let mut src = std::error::Error::source(e);
        while let Some(s) = src {
            parts.push(s.to_string());
            src = s.source();
        }
        let detail = if parts.is_empty() {
            e.to_string()
        } else {
            parts.join(": ")
        };
        Fail::new(
            FailKind::Unreachable,
            format!("Couldn’t reach {} — {}", target, detail),
        )
    }
}

impl Transport for HttpTransport {
    fn get<'a>(&'a self, req: Get<'a>) -> BoxFuture<'a, Result<HttpReply, Fail>> {
        Box::pin(async move {
            let url = self.url_for(&req)?;
            let mut rb = self.client.get(url).header(
                reqwest::header::ACCEPT,
                "application/vnd.schemaregistry.v1+json, application/json",
            );
            rb = match &self.auth {
                Auth::None => rb,
                Auth::Basic(u, p) => rb.basic_auth(u, p.as_ref()),
                Auth::Bearer(t) => rb.bearer_auth(t),
            };
            let mut resp = rb.send().await.map_err(|e| self.net_fail(&e))?;
            let status = resp.status().as_u16();
            let content_type = resp
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            let mut body: Vec<u8> = Vec::new();
            while let Some(chunk) = resp.chunk().await.map_err(|e| self.net_fail(&e))? {
                if body.len() + chunk.len() > MAX_BODY {
                    return Err(Fail::new(
                        FailKind::Server,
                        "The registry reply is larger than 8 MiB",
                    ));
                }
                body.extend_from_slice(&chunk);
            }
            Ok(HttpReply {
                status,
                content_type,
                body,
            })
        })
    }

    fn target(&self) -> String {
        match (self.base.host_str(), self.base.port_or_known_default()) {
            (Some(h), Some(p)) => format!("{}:{}", h, p),
            (Some(h), None) => h.to_string(),
            _ => self.base.to_string(),
        }
    }
}

// ---------------------------------------------------------------------------------------------------------
// Registry client with the per-session cache
// ---------------------------------------------------------------------------------------------------------

/// A compiled schema, cached by id.
pub struct Resolved {
    pub id: i64,
    pub compiled: Compiled,
    pub subject: Option<String>,
    pub version: Option<i64>,
}

#[derive(Clone)]
enum Cached {
    Ready(Arc<Resolved>),
    /// The registry has no such id (or the schema could not be compiled): remembered for the session.
    Missing(Fail),
}

pub struct Registry {
    transport: Result<Arc<dyn Transport>, Fail>,
    /// "confluent" | "apicurio".
    pub api: String,
    by_id: Mutex<HashMap<i64, Cached>>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Registry {
    pub fn new(api: &str, transport: Result<Arc<dyn Transport>, Fail>) -> Registry {
        Registry {
            transport,
            api: api.to_string(),
            by_id: Mutex::new(HashMap::new()),
        }
    }

    fn transport(&self) -> Result<&Arc<dyn Transport>, Fail> {
        self.transport.as_ref().map_err(Clone::clone)
    }

    pub fn target(&self) -> String {
        self.transport().map(|t| t.target()).unwrap_or_default()
    }

    /// GET → JSON (or the classified failure).
    pub fn get_json<'a>(
        &'a self,
        segments: &'a [&'a str],
        query: Option<&'a str>,
    ) -> BoxFuture<'a, Result<Value, Fail>> {
        Box::pin(async move {
            let t = self.transport()?;
            let reply = t
                .get(Get {
                    segments,
                    query,
                    from_root: false,
                })
                .await?;
            sr_codec::classify(reply.status, &reply.content_type, &reply.body)
                .map_err(|(kind, message)| Fail::new(kind, message))
        })
    }

    pub fn cached(&self, id: i64) -> Option<Result<Arc<Resolved>, Fail>> {
        lock(&self.by_id).get(&id).map(|c| match c {
            Cached::Ready(r) => Ok(r.clone()),
            Cached::Missing(f) => Err(f.clone()),
        })
    }

    /// The schema with this id, compiled (references fetched), cached for the session.
    pub fn schema_by_id(&self, id: i64) -> BoxFuture<'_, Result<Arc<Resolved>, Fail>> {
        Box::pin(async move {
            if let Some(c) = self.cached(id) {
                return c;
            }
            let ids = id.to_string();
            let fetched = match self.get_json(&["schemas", "ids", &ids], None).await {
                Ok(v) => v,
                Err(f) if f.kind == FailKind::NotFound => {
                    let f = Fail::new(
                        FailKind::NotFound,
                        format!(
                            "Schema id {} isn’t in the registry: deleted, or written against another registry",
                            id
                        ),
                    );
                    lock(&self.by_id).insert(id, Cached::Missing(f.clone()));
                    return Err(f);
                }
                Err(f) => return Err(f),
            };
            let parsed =
                sr_codec::parse_schema(&fetched).map_err(|m| Fail::new(FailKind::Server, m))?;
            let compiled = match self.compile(&parsed).await {
                Ok(c) => c,
                Err(f) if f.kind == FailKind::Config => {
                    lock(&self.by_id).insert(id, Cached::Missing(f.clone()));
                    return Err(f);
                }
                Err(f) => return Err(f),
            };
            // Which subject / version uses it (best effort; absent on older registries).
            let mut subject = parsed.subject.clone();
            let mut version = parsed.version;
            if subject.is_none() {
                if let Ok(v) = self
                    .get_json(&["schemas", "ids", &ids, "versions"], None)
                    .await
                {
                    if let Some((s, n)) = sr_codec::parse_subject_versions(&v).into_iter().next() {
                        subject = Some(s);
                        version = Some(n);
                    }
                }
            }
            let r = Arc::new(Resolved {
                id,
                compiled,
                subject,
                version,
            });
            lock(&self.by_id).insert(id, Cached::Ready(r.clone()));
            Ok(r)
        })
    }

    /// Compiles a registry schema after fetching its references (dependencies first).
    fn compile<'a>(&'a self, s: &'a RegistrySchema) -> BoxFuture<'a, Result<Compiled, Fail>> {
        Box::pin(async move {
            let mut refs: Vec<(String, String)> = Vec::new();
            self.collect_refs(&s.references, 0, &mut refs).await?;
            Compiled::compile(s.format, &s.schema, &refs).map_err(|m| {
                Fail::new(
                    FailKind::Config,
                    format!("The {} schema could not be read: {}", s.format.label(), m),
                )
            })
        })
    }

    fn collect_refs<'a>(
        &'a self,
        refs: &'a [sr_codec::SchemaRef],
        depth: usize,
        out: &'a mut Vec<(String, String)>,
    ) -> BoxFuture<'a, Result<(), Fail>> {
        Box::pin(async move {
            if depth > MAX_REF_DEPTH {
                return Err(Fail::new(
                    FailKind::Config,
                    "Schema references are nested too deeply",
                ));
            }
            for r in refs {
                if out.iter().any(|(n, _)| n == &r.name) {
                    continue;
                }
                if out.len() >= MAX_REFS {
                    return Err(Fail::new(
                        FailKind::Config,
                        "The schema has too many references",
                    ));
                }
                let version = r.version.to_string();
                let v = self
                    .get_json(&["subjects", &r.subject, "versions", &version], None)
                    .await?;
                let s = sr_codec::parse_schema(&v).map_err(|m| Fail::new(FailKind::Server, m))?;
                self.collect_refs(&s.references, depth + 1, out).await?;
                if !out.iter().any(|(n, _)| n == &r.name) {
                    out.push((r.name.clone(), s.schema));
                }
            }
            Ok(())
        })
    }

    /// `/subjects/{s}/versions/{v|latest}` → (the reply, the compiled schema).
    pub fn subject_version<'a>(
        &'a self,
        subject: &'a str,
        version: Option<i64>,
    ) -> BoxFuture<'a, Result<(RegistrySchema, Arc<Resolved>), Fail>> {
        Box::pin(async move {
            let v = version
                .map(|n| n.to_string())
                .unwrap_or_else(|| "latest".into());
            let reply = self
                .get_json(&["subjects", subject, "versions", &v], None)
                .await?;
            let parsed =
                sr_codec::parse_schema(&reply).map_err(|m| Fail::new(FailKind::Server, m))?;
            let id = parsed.id.ok_or_else(|| {
                Fail::new(FailKind::Server, "The registry reply has no schema id")
            })?;
            let resolved = self.schema_by_id(id).await?;
            Ok((parsed, resolved))
        })
    }
}

// ---------------------------------------------------------------------------------------------------------
// Decoding consumed records (called on librdkafka's blocking thread)
// ---------------------------------------------------------------------------------------------------------

/// Decodes the registry-framed keys / values of one consume call. After the registry fails to answer once, ids
/// that are not cached yet are not fetched again during the same call (they stay raw, "registry offline").
pub struct ConsumeDecoder {
    reg: Arc<Registry>,
    down: Option<Fail>,
}

impl ConsumeDecoder {
    pub fn new(reg: Arc<Registry>) -> Self {
        ConsumeDecoder { reg, down: None }
    }

    /// The failure that made the registry count as offline during this call.
    pub fn registry_error(&self) -> Option<String> {
        self.down.as_ref().map(|f| f.message.clone())
    }

    /// None when the payload is not registry-framed.
    pub fn decode(
        &mut self,
        payload: &[u8],
        headers: &[(&str, Option<&[u8]>)],
        is_key: bool,
    ) -> Option<KafkaDecoded> {
        let header = sr_wire::header_id(headers.iter().copied(), is_key);
        let framed = sr_wire::detect(payload, header)?;
        let mut out = KafkaDecoded {
            wire: framed.framing.name().to_string(),
            schema_id: framed.id,
            prefix_len: framed.prefix_len as u32,
            id_header: framed.header.clone(),
            ..KafkaDecoded::default()
        };
        let resolved = match self.reg.cached(framed.id) {
            Some(r) => r,
            None => match &self.down {
                Some(f) => Err(f.clone()),
                None => {
                    let r = match tokio::runtime::Handle::try_current() {
                        Ok(h) => h.block_on(self.reg.schema_by_id(framed.id)),
                        Err(_) => Err(Fail::new(
                            FailKind::Config,
                            "No async runtime for the registry client",
                        )),
                    };
                    if let Err(f) = &r {
                        if matches!(
                            f.kind,
                            FailKind::Timeout
                                | FailKind::Unreachable
                                | FailKind::Server
                                | FailKind::Auth
                                | FailKind::NotRegistry
                        ) {
                            self.down = Some(f.clone());
                        }
                    }
                    r
                }
            },
        };
        match resolved {
            Ok(r) => {
                out.format = Some(r.compiled.format().key().to_string());
                out.subject = r.subject.clone();
                out.version = r.version;
                match r.compiled.decode(framed.framing, framed.body) {
                    Ok(d) => {
                        out.json = Some(d.json);
                        out.message_type = d.message_type;
                    }
                    Err(e) => {
                        out.error = Some("decode".into());
                        out.detail = Some(format!(
                            "These {} bytes don’t match schema id {}{}: {} decoding stopped at byte {}, {}.",
                            payload.len(),
                            framed.id,
                            match (&r.subject, r.version) {
                                (Some(s), Some(v)) => format!(" ({} v{})", s, v),
                                _ => String::new(),
                            },
                            r.compiled.format().label(),
                            e.offset + framed.prefix_len,
                            e.message
                        ));
                    }
                }
            }
            Err(f) => {
                out.error = Some(
                    match f.kind {
                        FailKind::NotFound => "unknownId",
                        FailKind::Auth => "auth",
                        FailKind::Config => "schema",
                        _ => "registryDown",
                    }
                    .into(),
                );
                out.detail = Some(f.message);
            }
        }
        Some(out)
    }
}

/// Encodes a JSON value with a subject's schema for Produce: the Confluent wire bytes and the schema id.
pub fn encode_for_produce(
    reg: &Registry,
    subject: &str,
    version: Option<i64>,
    value_text: &str,
) -> AppResult<(Vec<u8>, i64)> {
    let handle = tokio::runtime::Handle::try_current()
        .map_err(|_| AppError::new("No async runtime for the registry client"))?;
    let (parsed, resolved) = handle.block_on(reg.subject_version(subject, version))?;
    let value: Value = serde_json::from_str::<Value>(value_text)
        .map_err(|e| AppError::new(format!("The value is not JSON: {}", e)))?;
    let bytes = resolved
        .compiled
        .encode_confluent(resolved.id, &value)
        .map_err(|issues| {
            let list: Vec<String> = issues.iter().take(5).map(|i| i.message.clone()).collect();
            AppError::new(format!(
                "The value doesn’t match {} v{} — nothing was sent: {}",
                subject,
                parsed.version.unwrap_or(0),
                list.join("; ")
            ))
        })?;
    Ok((bytes, resolved.id))
}

// ---------------------------------------------------------------------------------------------------------
// Building a registry for a connection
// ---------------------------------------------------------------------------------------------------------

/// The registry settings of a Kafka connection, when set up and enabled.
pub fn settings(cfg: &ConnectionConfig) -> Option<&SchemaRegistryConfig> {
    if cfg.driver != Driver::Kafka {
        return None;
    }
    cfg.kafka
        .as_ref()?
        .schema_registry
        .as_ref()
        .filter(|r| r.enabled && !r.url.trim().is_empty())
}

fn api_of(r: &SchemaRegistryConfig) -> &'static str {
    match r.api.as_deref() {
        Some("apicurio") => "apicurio",
        _ => "confluent",
    }
}

/// Typed secrets of the connection dialog (None = the stored ones).
#[derive(Default)]
pub struct Overrides {
    pub sasl_password: Option<String>,
    pub registry_secret: Option<String>,
}

/// Resolves credentials and the CA file and builds the HTTP transport. Errors become a registry whose every
/// call reports them (so consuming still works and shows why messages stay raw).
pub fn endpoint<'a>(
    creds: &'a CredentialSource,
    cfg: &'a ConnectionConfig,
    o: Overrides,
) -> BoxFuture<'a, Result<Endpoint, Fail>> {
    Box::pin(async move {
        let r = settings(cfg).ok_or_else(|| {
            Fail::new(
                FailKind::Config,
                "No schema registry is set up for this connection",
            )
        })?;
        let effective = creds
            .effective_config(cfg)
            .map_err(|e| Fail::new(FailKind::Config, e.message))?;
        let auth = r.auth.as_deref().unwrap_or("none");
        let mut basic = None;
        let mut bearer = None;
        if r.same_as_sasl {
            let (resolved, password) = match o.sasl_password.filter(|p| !p.is_empty()) {
                Some(p) => (cfg.clone(), Some(p)),
                None => creds
                    .resolve(cfg, None)
                    .await
                    .map_err(|e| Fail::new(FailKind::Config, e.message))?,
            };
            let user = resolved
                .username
                .clone()
                .filter(|u| !u.trim().is_empty())
                .ok_or_else(|| {
                    Fail::new(FailKind::Config, "“Same as Kafka SASL” needs a SASL user")
                })?;
            basic = Some((user, password));
        } else if auth != "none" {
            let secret = o
                .registry_secret
                .filter(|s| !s.is_empty())
                .or_else(|| creds.store().get_registry_secret(cfg));
            if auth == "bearer" {
                bearer = Some(secret.ok_or_else(|| {
                    Fail::new(
                        FailKind::Config,
                        "No bearer token is stored for the schema registry",
                    )
                })?);
            } else {
                let user = r
                    .username
                    .clone()
                    .filter(|u| !u.trim().is_empty())
                    .ok_or_else(|| Fail::new(FailKind::Config, "Enter the schema registry user"))?;
                basic = Some((user, secret));
            }
        }
        let ca_path = if r.trust_broker_ca {
            effective
                .kafka
                .as_ref()
                .and_then(|k| k.ca_cert_path.clone())
        } else {
            None
        };
        Ok(Endpoint {
            url: r.url.trim().to_string(),
            api: api_of(r).to_string(),
            basic,
            bearer,
            ca_path,
            egress: creds.egress_policy(),
            hosted: creds.is_hosted(),
        })
    })
}

/// The session's registry (None when the connection has none set up).
pub fn for_connection<'a>(
    creds: &'a CredentialSource,
    cfg: &'a ConnectionConfig,
) -> BoxFuture<'a, Option<Arc<Registry>>> {
    Box::pin(async move {
        let r = settings(cfg)?;
        let api = api_of(r);
        let transport = match endpoint(creds, cfg, Overrides::default()).await {
            Ok(e) => HttpTransport::new(&e).map(|t| Arc::new(t) as Arc<dyn Transport>),
            Err(f) => Err(f),
        };
        Some(Arc::new(Registry::new(api, transport)))
    })
}

// ---------------------------------------------------------------------------------------------------------
// Operations (IPC wire types mirrored in src/types.ts)
// ---------------------------------------------------------------------------------------------------------

/// Result of "Test registry" in the connection dialog.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryCheck {
    pub ok: bool,
    /// "ok" | "auth" | "timeout" | "unreachable" | "notRegistry" | "notFound" | "server" | "config".
    pub kind: String,
    pub message: String,
    pub product: Option<String>,
    pub subjects: Option<usize>,
    pub compatibility: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistrySubjectInfo {
    pub name: String,
    /// "avro" | "protobuf" | "json" (None when unknown).
    pub format: Option<String>,
    pub latest_version: Option<i64>,
    pub latest_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistrySubjects {
    pub subjects: Vec<RegistrySubjectInfo>,
    /// Global compatibility level.
    pub compatibility: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryVersion {
    pub version: i64,
    pub id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryReference {
    pub name: String,
    pub subject: String,
    pub version: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistrySchemaText {
    pub subject: String,
    pub version: i64,
    pub id: i64,
    pub format: String,
    /// As the registry stores it (the UI pretty-prints JSON schemas).
    pub schema: String,
    pub references: Vec<RegistryReference>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistrySubjectDetail {
    pub subject: String,
    /// Newest first.
    pub versions: Vec<RegistryVersion>,
    pub compatibility: Option<String>,
    /// "subject" (set on the subject) | "global" (the registry default) | "unknown".
    pub compatibility_source: String,
    pub latest: RegistrySchemaText,
    /// Versions older than the newest MAX_VERSIONS are listed without ids.
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryIssue {
    pub pointer: String,
    pub message: String,
    /// JSON syntax errors: 1-based line.
    pub line: Option<usize>,
}

/// Produce "Use schema": the schema used, a template, and the value's problems / encoded size.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryProduceCheck {
    pub subject: String,
    pub version: i64,
    pub schema_id: i64,
    pub format: String,
    pub type_name: String,
    /// Pretty JSON template.
    pub template: String,
    pub issues: Vec<RegistryIssue>,
    pub notes: Vec<String>,
    /// Size of the whole wire value (prefix included) when valid.
    pub encoded_bytes: Option<usize>,
    /// "00 00 00 04 13".
    pub prefix_hex: String,
}

fn to_reference(r: &sr_codec::SchemaRef) -> RegistryReference {
    RegistryReference {
        name: r.name.clone(),
        subject: r.subject.clone(),
        version: r.version,
    }
}

fn schema_text(subject: &str, s: &RegistrySchema) -> Result<RegistrySchemaText, Fail> {
    Ok(RegistrySchemaText {
        subject: subject.to_string(),
        version: s
            .version
            .ok_or_else(|| Fail::new(FailKind::Server, "The registry reply has no version"))?,
        id: s
            .id
            .ok_or_else(|| Fail::new(FailKind::Server, "The registry reply has no schema id"))?,
        format: s.format.key().to_string(),
        schema: s.schema.clone(),
        references: s.references.iter().map(to_reference).collect(),
    })
}

/// "Test registry": subjects count, global compatibility and the product name / version when it says.
pub async fn check_registry(reg: &Registry) -> RegistryCheck {
    let subjects = match reg.get_json(&["subjects"], None).await.and_then(|v| {
        sr_codec::parse_strings(&v).map_err(|m| {
            Fail::new(
                FailKind::NotRegistry,
                format!("The URL answered, but not like a schema registry ({})", m),
            )
        })
    }) {
        Ok(s) => s,
        Err(f) => {
            let mut message = f.message;
            if f.kind == FailKind::NotRegistry {
                message.push_str(". For Apicurio use …/apis/ccompat/v7.");
            }
            return RegistryCheck {
                ok: false,
                kind: f.kind.key().into(),
                message,
                product: None,
                subjects: None,
                compatibility: None,
            };
        }
    };
    let compatibility = reg
        .get_json(&["config"], None)
        .await
        .ok()
        .and_then(|v| sr_codec::parse_compatibility(&v));
    let product = product_name(reg).await;
    let mut parts = vec![product.clone()];
    parts.push(format!(
        "{} subject{}",
        subjects.len(),
        if subjects.len() == 1 { "" } else { "s" }
    ));
    if let Some(c) = &compatibility {
        parts.push(c.clone());
    }
    RegistryCheck {
        ok: true,
        kind: "ok".into(),
        message: parts.join(" · "),
        product: Some(product),
        subjects: Some(subjects.len()),
        compatibility,
    }
}

async fn product_name(reg: &Registry) -> String {
    let Ok(t) = reg.transport() else {
        return "Schema registry".into();
    };
    let version_of = |reply: Result<HttpReply, Fail>| {
        let r = reply.ok()?;
        let v = sr_codec::classify(r.status, &r.content_type, &r.body).ok()?;
        v.get("version").and_then(Value::as_str).map(str::to_string)
    };
    if reg.api == "apicurio" {
        let segs = ["apis", "registry", "v2", "system", "info"];
        let v = version_of(
            t.get(Get {
                segments: &segs,
                query: None,
                from_root: true,
            })
            .await,
        );
        return match v {
            Some(v) => format!("Apicurio Registry {} (ccompat)", v),
            None => "Apicurio Registry (ccompat)".into(),
        };
    }
    let segs = ["v1", "metadata", "version"];
    match version_of(
        t.get(Get {
            segments: &segs,
            query: None,
            from_root: false,
        })
        .await,
    ) {
        Some(v) => format!("Confluent Schema Registry {}", v),
        None => "Schema registry".into(),
    }
}

/// Subjects with their format and latest version.
pub async fn list_subjects(reg: &Registry) -> Result<RegistrySubjects, Fail> {
    let v = reg.get_json(&["subjects"], None).await?;
    let mut names = sr_codec::parse_strings(&v).map_err(|m| Fail::new(FailKind::NotRegistry, m))?;
    names.sort();
    let mut info: HashMap<String, RegistrySubjectInfo> = HashMap::new();
    // Confluent 7+: every latest schema in one call.
    if let Ok(Value::Array(all)) = reg.get_json(&["schemas"], Some("latestOnly=true")).await {
        for s in all {
            if let Ok(p) = sr_codec::parse_schema(&s) {
                if let Some(subject) = p.subject.clone() {
                    info.insert(
                        subject.clone(),
                        RegistrySubjectInfo {
                            name: subject,
                            format: Some(p.format.key().into()),
                            latest_version: p.version,
                            latest_id: p.id,
                        },
                    );
                }
            }
        }
    }
    let missing: Vec<String> = names
        .iter()
        .filter(|n| !info.contains_key(*n))
        .take(MAX_SUBJECT_LOOKUPS)
        .cloned()
        .collect();
    for chunk in missing.chunks(8) {
        let replies = futures::future::join_all(chunk.iter().map(|n| async move {
            (
                n.clone(),
                reg.get_json(&["subjects", n, "versions", "latest"], None)
                    .await,
            )
        }))
        .await;
        for (n, r) in replies {
            if let Ok(p) = r.and_then(|v| {
                sr_codec::parse_schema(&v).map_err(|m| Fail::new(FailKind::Server, m))
            }) {
                info.insert(
                    n.clone(),
                    RegistrySubjectInfo {
                        name: n,
                        format: Some(p.format.key().into()),
                        latest_version: p.version,
                        latest_id: p.id,
                    },
                );
            }
        }
    }
    let compatibility = reg
        .get_json(&["config"], None)
        .await
        .ok()
        .and_then(|v| sr_codec::parse_compatibility(&v));
    Ok(RegistrySubjects {
        subjects: names
            .into_iter()
            .map(|n| {
                info.remove(&n).unwrap_or(RegistrySubjectInfo {
                    name: n,
                    format: None,
                    latest_version: None,
                    latest_id: None,
                })
            })
            .collect(),
        compatibility,
    })
}

/// A subject's versions (with ids), compatibility level and where it is set, and the latest schema.
pub async fn subject_detail(reg: &Registry, subject: &str) -> Result<RegistrySubjectDetail, Fail> {
    let v = reg
        .get_json(&["subjects", subject, "versions"], None)
        .await?;
    let mut numbers = sr_codec::parse_ints(&v).map_err(|m| Fail::new(FailKind::Server, m))?;
    numbers.sort_unstable_by(|a, b| b.cmp(a));
    let truncated = numbers.len() > MAX_VERSIONS;
    let fetched =
        futures::future::join_all(numbers.iter().take(MAX_VERSIONS).map(|n| async move {
            let ns = n.to_string();
            (
                *n,
                reg.get_json(&["subjects", subject, "versions", &ns], None)
                    .await,
            )
        }))
        .await;
    let mut versions = Vec::with_capacity(numbers.len());
    let mut latest: Option<RegistrySchemaText> = None;
    for (n, r) in fetched {
        let parsed = r.ok().and_then(|v| sr_codec::parse_schema(&v).ok());
        if latest.is_none() {
            if let Some(p) = &parsed {
                let mut p = p.clone();
                p.version = p.version.or(Some(n));
                latest = schema_text(subject, &p).ok();
            }
        }
        versions.push(RegistryVersion {
            version: n,
            id: parsed.and_then(|p| p.id),
        });
    }
    for n in numbers.iter().skip(MAX_VERSIONS) {
        versions.push(RegistryVersion {
            version: *n,
            id: None,
        });
    }
    let latest = match latest {
        Some(l) => l,
        None => {
            let (p, _) = reg.subject_version(subject, None).await?;
            schema_text(subject, &p)?
        }
    };
    let (compatibility, source) = match reg.get_json(&["config", subject], None).await {
        Ok(v) if sr_codec::parse_compatibility(&v).is_some() => {
            (sr_codec::parse_compatibility(&v), "subject")
        }
        _ => match reg.get_json(&["config"], None).await {
            Ok(v) => (sr_codec::parse_compatibility(&v), "global"),
            Err(_) => (None, "unknown"),
        },
    };
    Ok(RegistrySubjectDetail {
        subject: subject.to_string(),
        versions,
        compatibility,
        compatibility_source: source.into(),
        latest,
        truncated,
    })
}

/// One version's schema text (`version` None = latest).
pub async fn schema_version(
    reg: &Registry,
    subject: &str,
    version: Option<i64>,
) -> Result<RegistrySchemaText, Fail> {
    let v = version
        .map(|n| n.to_string())
        .unwrap_or_else(|| "latest".into());
    let reply = reg
        .get_json(&["subjects", subject, "versions", &v], None)
        .await?;
    let parsed = sr_codec::parse_schema(&reply).map_err(|m| Fail::new(FailKind::Server, m))?;
    schema_text(subject, &parsed)
}

/// Produce "Use schema": template plus, when `value` is given, its problems and encoded size.
pub async fn produce_check(
    reg: &Registry,
    subject: &str,
    version: Option<i64>,
    value: Option<&str>,
    now_ms: i64,
) -> Result<RegistryProduceCheck, Fail> {
    let (parsed, resolved) = reg.subject_version(subject, version).await?;
    let compiled = &resolved.compiled;
    let template = serde_json::to_string_pretty(&compiled.template(now_ms)).unwrap_or_default();
    let prefix = sr_wire::confluent_prefix(resolved.id).unwrap_or_default();
    let mut out = RegistryProduceCheck {
        subject: subject.to_string(),
        version: parsed.version.unwrap_or(0),
        schema_id: resolved.id,
        format: compiled.format().key().into(),
        type_name: compiled.root_name(),
        template,
        issues: Vec::new(),
        notes: Vec::new(),
        encoded_bytes: None,
        prefix_hex: prefix
            .iter()
            .map(|b| format!("{:02x}", b))
            .collect::<Vec<_>>()
            .join(" "),
    };
    if let Some(text) = value {
        match serde_json::from_str::<Value>(text) {
            Err(e) => out.issues.push(RegistryIssue {
                pointer: String::new(),
                message: format!("Not JSON: {}", e),
                line: Some(e.line()),
            }),
            Ok(v) => {
                let c = compiled.check(&v);
                out.notes = c.notes;
                out.issues = c
                    .issues
                    .into_iter()
                    .map(|i| RegistryIssue {
                        pointer: i.pointer,
                        message: i.message,
                        line: None,
                    })
                    .collect();
                if out.issues.is_empty() {
                    out.encoded_bytes = c.encoded.map(|b| b.len() + prefix.len());
                }
            }
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------------------------------------------------
// Commands (desktop IPC and hosted operations)
// ---------------------------------------------------------------------------------------------------------

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// "Test registry" with the dialog's current (unsaved) settings; typed secrets override the stored ones.
pub async fn kafka_registry_test(
    state: &crate::AppState,
    config: ConnectionConfig,
    password: Option<String>,
    registry_secret: Option<String>,
) -> AppResult<RegistryCheck> {
    let Some(r) = settings(&config) else {
        return Err(AppError::new(
            "Turn on the schema registry and enter its URL first",
        ));
    };
    let api = api_of(r);
    let o = Overrides {
        sasl_password: password,
        registry_secret,
    };
    let transport = match endpoint(&state.creds, &config, o).await {
        Ok(e) => HttpTransport::new(&e).map(|t| Arc::new(t) as Arc<dyn Transport>),
        Err(f) => Err(f),
    };
    if let Err(f) = &transport {
        return Ok(RegistryCheck {
            ok: false,
            kind: f.kind.key().into(),
            message: f.message.clone(),
            product: None,
            subjects: None,
            compatibility: None,
        });
    }
    Ok(check_registry(&Registry::new(api, transport)).await)
}

fn session_registry(state: &crate::AppState, session_id: &str) -> AppResult<Arc<Registry>> {
    state.sessions.get(session_id)?.kafka_registry()
}

pub async fn kafka_registry_subjects(
    state: &crate::AppState,
    session_id: String,
) -> AppResult<RegistrySubjects> {
    let reg = session_registry(state, &session_id)?;
    Ok(list_subjects(&reg).await?)
}

pub async fn kafka_registry_subject(
    state: &crate::AppState,
    session_id: String,
    subject: String,
) -> AppResult<RegistrySubjectDetail> {
    let reg = session_registry(state, &session_id)?;
    Ok(subject_detail(&reg, &subject).await?)
}

pub async fn kafka_registry_schema(
    state: &crate::AppState,
    session_id: String,
    subject: String,
    version: Option<i64>,
) -> AppResult<RegistrySchemaText> {
    let reg = session_registry(state, &session_id)?;
    Ok(schema_version(&reg, &subject, version).await?)
}

pub async fn kafka_registry_check(
    state: &crate::AppState,
    session_id: String,
    subject: String,
    version: Option<i64>,
    value: Option<String>,
) -> AppResult<RegistryProduceCheck> {
    let reg = session_registry(state, &session_id)?;
    Ok(produce_check(&reg, &subject, version, value.as_deref(), now_ms()).await?)
}

/// Stores (or with "" clears) a saved connection's registry password / bearer token.
pub async fn set_registry_secret(
    state: &crate::AppState,
    connection_id: String,
    secret: String,
) -> AppResult<()> {
    state.store.set_registry_secret(&connection_id, &secret)
}

#[cfg(test)]
#[path = "kafka_registry_tests.rs"]
mod tests;
