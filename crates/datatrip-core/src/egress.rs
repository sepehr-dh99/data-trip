//! Hosted egress enforcement: DNS resolution and destination checks for network connections.
//! Only the hosted runtime installs a policy; desktop code paths never reach this module.
//!
//! Each host name is resolved once and every resulting address is checked. Drivers then connect to the
//! checked address (the host is replaced by it), except when TLS verifies the server's host name: there
//! the name is kept, and a DNS answer that changes after the check cannot complete a handshake with an
//! internal service unless that service holds a certificate for the name.

use crate::error::{AppError, AppResult};
use crate::model::{ConnectionConfig, Driver};
pub use crate::netpolicy::EgressPolicy;
use crate::netpolicy::{self, Refusal};
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

const LOOKUP_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_ADDRESSES: usize = 32;

fn refused(what: &str, refusal: Refusal) -> AppError {
    AppError::new(refusal.message(what))
}

/// Resolves `host` once and checks every address against the policy.
pub async fn resolve(
    policy: &EgressPolicy,
    what: &str,
    host: &str,
    port: u16,
) -> AppResult<Vec<SocketAddr>> {
    let host = host.trim();
    let addrs: Vec<SocketAddr> = match netpolicy::numeric_host(host) {
        Some(ip) => vec![SocketAddr::new(ip, port)],
        // Restricted instances list numeric endpoints only.
        None if policy.restrict => return Err(refused(what, Refusal::NotListed)),
        None if host.is_empty() => return Err(refused(what, Refusal::Unresolved)),
        None => {
            match tokio::time::timeout(LOOKUP_TIMEOUT, tokio::net::lookup_host((host, port))).await
            {
                Ok(Ok(found)) => found.take(MAX_ADDRESSES).collect(),
                _ => return Err(refused(what, Refusal::Unresolved)),
            }
        }
    };
    policy
        .check_all(&addrs)
        .map_err(|refusal| refused(what, refusal))?;
    Ok(addrs)
}

/// Host to hand the driver: the checked address, or the name when TLS verifies it.
async fn pinned_host(
    policy: &EgressPolicy,
    what: &str,
    host: &str,
    port: u16,
    keep_name: bool,
    bracket_v6: bool,
) -> AppResult<String> {
    let addrs = resolve(policy, what, host, port).await?;
    if keep_name {
        return Ok(host.trim().to_string());
    }
    let ip = addrs[0].ip();
    Ok(if bracket_v6 && ip.is_ipv6() {
        format!("[{ip}]")
    } else {
        ip.to_string()
    })
}

/// True when the driver's TLS settings verify the server certificate against the host name.
fn verifies_host_name(cfg: &ConnectionConfig) -> bool {
    let mode = cfg.ssl_mode.as_deref();
    match cfg.driver {
        Driver::Postgres => mode == Some("verify-full"),
        Driver::Mysql => matches!(mode, Some("verify-full" | "verify-identity")),
        Driver::Mssql => mode == Some("require") && !cfg.trust_server_certificate,
        Driver::Redis => mode == Some("require"),
        Driver::Sqlite | Driver::Kafka => false,
    }
}

/// Checks a direct (not SSH-tunneled) connection's destination and returns the config the driver should
/// use. Redis Sentinel nodes are checked by the Sentinel resolver, Kafka brokers after connecting.
pub async fn pin_connection(
    policy: &EgressPolicy,
    cfg: &ConnectionConfig,
) -> AppResult<ConnectionConfig> {
    let (default_host, default_port) = match cfg.driver {
        Driver::Sqlite => return Ok(cfg.clone()),
        Driver::Kafka => {
            let entries = cfg.host.as_deref().unwrap_or_default();
            let mut any = false;
            for entry in entries
                .split(|c: char| c == ',' || c == ';' || c.is_whitespace())
                .filter(|e| !e.trim().is_empty())
                .take(17)
            {
                let (host, port) = netpolicy::host_port(entry, cfg.port.unwrap_or(9092))
                    .ok_or_else(|| AppError::new("Invalid Kafka bootstrap server address"))?;
                resolve(policy, "Kafka bootstrap server", &host, port).await?;
                any = true;
            }
            if !any {
                return Err(AppError::new(
                    "Enter at least one bootstrap server (host:port)",
                ));
            }
            return Ok(cfg.clone());
        }
        Driver::Postgres => ("localhost", 5432),
        Driver::Mysql => ("localhost", 3306),
        Driver::Mssql => ("localhost", 1433),
        Driver::Redis => ("127.0.0.1", 6379),
    };
    let host = cfg
        .host
        .as_deref()
        .map(str::trim)
        .filter(|h| !h.is_empty())
        .unwrap_or(default_host);
    let port = cfg.port.unwrap_or(default_port);
    let mut out = cfg.clone();
    out.host = Some(
        pinned_host(
            policy,
            "Database address",
            host,
            port,
            verifies_host_name(cfg),
            cfg.driver == Driver::Mssql,
        )
        .await?,
    );
    out.port = Some(port);
    Ok(out)
}

/// A Redis Sentinel or Sentinel-advertised node reached directly: checked, and pinned without TLS.
pub async fn pin_node(
    policy: &EgressPolicy,
    host: &str,
    port: u16,
    tls: bool,
) -> AppResult<String> {
    pinned_host(policy, "Redis node address", host, port, tls, false).await
}

/// Checks the broker addresses a Kafka cluster advertises.
pub async fn check_brokers(policy: &EgressPolicy, brokers: &[(String, u16)]) -> AppResult<()> {
    for (host, port) in brokers.iter().take(256) {
        resolve(policy, "Kafka broker address", host, *port).await?;
    }
    Ok(())
}

/// reqwest resolver that refuses names resolving to addresses the policy does not permit.
/// URLs with an IP literal host bypass resolvers; callers check those with `check_url_host`.
pub struct PolicyResolver(pub Arc<EgressPolicy>);

impl reqwest::dns::Resolve for PolicyResolver {
    fn resolve(&self, name: reqwest::dns::Name) -> reqwest::dns::Resolving {
        Box::pin(lookup_checked(self.0.clone(), name.as_str().to_string()))
    }
}

async fn lookup_checked(
    policy: Arc<EgressPolicy>,
    host: String,
) -> Result<reqwest::dns::Addrs, Box<dyn std::error::Error + Send + Sync>> {
    let found: Vec<SocketAddr> =
        match tokio::time::timeout(LOOKUP_TIMEOUT, tokio::net::lookup_host((host.as_str(), 0)))
            .await
        {
            Ok(Ok(found)) => found.take(MAX_ADDRESSES).collect(),
            Ok(Err(error)) => return Err(Box::new(error)),
            Err(_) => {
                return Err(Box::new(std::io::Error::new(
                    std::io::ErrorKind::TimedOut,
                    "DNS lookup timed out",
                )))
            }
        };
    if found.is_empty() || found.iter().any(|addr| policy.check_ip(addr.ip()).is_err()) {
        return Err(Box::new(std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            "the server address is a private, loopback or link-local network address, which this instance does not allow",
        )));
    }
    Ok(Box::new(found.into_iter()))
}

/// Checks a URL whose host is an IP literal (resolvers never see those).
pub fn check_url_host(policy: &EgressPolicy, what: &str, url: &str) -> AppResult<()> {
    let parsed = reqwest::Url::parse(url).map_err(|_| AppError::new(format!("Invalid {what}")))?;
    if let Some(ip) = parsed.host_str().and_then(netpolicy::numeric_host) {
        policy
            .check_ip(ip)
            .map_err(|refusal| refused(what, refusal))?;
    }
    Ok(())
}
