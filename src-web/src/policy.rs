//! Pure hosted-policy helpers (rate limits, client addresses, eviction, pruning, sign-in rules).
//! `std` only, so the unit tests also run standalone: `rustc --edition 2021 --test policy.rs`.

use std::collections::HashMap;
use std::hash::Hash;
use std::net::IpAddr;
use std::time::{Duration, Instant};

// ---------------------------------------------------------------------------
// Rate limits
// ---------------------------------------------------------------------------

/// Fixed-window attempt limits per key, plus exponential backoff after repeated failures.
pub struct Limiter {
    buckets: HashMap<String, Bucket>,
    per_window: u32,
    window: Duration,
    /// Failures tolerated before backoff starts.
    free_failures: u32,
    max_backoff: Duration,
    max_keys: usize,
}

struct Bucket {
    window_end: Instant,
    count: u32,
    failures: u32,
    blocked_until: Option<Instant>,
    last_seen: Instant,
}

/// Forget a key this long after its last attempt.
const FORGET_AFTER: Duration = Duration::from_secs(30 * 60);

impl Limiter {
    pub fn new(
        per_window: u32,
        window: Duration,
        free_failures: u32,
        max_backoff: Duration,
        max_keys: usize,
    ) -> Self {
        Limiter {
            buckets: HashMap::new(),
            per_window,
            window,
            free_failures,
            max_backoff,
            max_keys,
        }
    }

    /// Counts an attempt. `Err(wait)` when the key is over its limit or backing off. When the table is
    /// full of active keys, new keys are refused instead of evicting tracked ones.
    pub fn attempt(&mut self, key: &str, now: Instant) -> Result<(), Duration> {
        if !self.buckets.contains_key(key) && self.buckets.len() >= self.max_keys {
            self.prune(now);
            if self.buckets.len() >= self.max_keys {
                return Err(self.window);
            }
        }
        let window = self.window;
        let bucket = self.buckets.entry(key.to_owned()).or_insert(Bucket {
            window_end: now + window,
            count: 0,
            failures: 0,
            blocked_until: None,
            last_seen: now,
        });
        bucket.last_seen = now;
        if let Some(until) = bucket.blocked_until {
            if until > now {
                return Err(until - now);
            }
            bucket.blocked_until = None;
        }
        if now >= bucket.window_end {
            bucket.window_end = now + window;
            bucket.count = 0;
        }
        if bucket.count >= self.per_window {
            return Err(bucket.window_end - now);
        }
        bucket.count += 1;
        Ok(())
    }

    /// Records a failed attempt: after `free_failures`, each further failure doubles the wait.
    pub fn failure(&mut self, key: &str, now: Instant) {
        let (free, max) = (self.free_failures, self.max_backoff);
        if let Some(bucket) = self.buckets.get_mut(key) {
            bucket.failures = bucket.failures.saturating_add(1);
            if bucket.failures > free {
                let wait = backoff(bucket.failures - free, max);
                bucket.blocked_until = Some(now + wait);
            }
        }
    }

    /// A successful attempt clears the key's failures.
    pub fn success(&mut self, key: &str) {
        if let Some(bucket) = self.buckets.get_mut(key) {
            bucket.failures = 0;
            bucket.blocked_until = None;
        }
    }

    pub fn prune(&mut self, now: Instant) {
        self.buckets.retain(|_, bucket| {
            bucket.blocked_until.is_some_and(|until| until > now)
                || now.saturating_duration_since(bucket.last_seen) < FORGET_AFTER
                    && (now < bucket.window_end || bucket.failures > 0)
        });
    }

    #[cfg(test)]
    fn len(&self) -> usize {
        self.buckets.len()
    }
}

/// 1 s, 2 s, 4 s, ... capped at `max`.
pub fn backoff(step: u32, max: Duration) -> Duration {
    let seconds = 1u64.checked_shl(step.saturating_sub(1)).unwrap_or(u64::MAX);
    Duration::from_secs(seconds).min(max)
}

// ---------------------------------------------------------------------------
// Client addresses
// ---------------------------------------------------------------------------

/// An IP network such as `10.0.0.0/8`, `fd00::/8` or a single address.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cidr {
    network: IpAddr,
    prefix: u8,
}

impl Cidr {
    pub fn parse(text: &str) -> Option<Self> {
        let text = text.trim();
        let (address, prefix) = match text.split_once('/') {
            Some((address, prefix)) => (address, Some(prefix.parse::<u8>().ok()?)),
            None => (text, None),
        };
        let network: IpAddr = address.parse().ok()?;
        let bits = if network.is_ipv4() { 32 } else { 128 };
        let prefix = prefix.unwrap_or(bits);
        (prefix <= bits).then_some(Cidr { network, prefix })
    }

    pub fn contains(&self, ip: IpAddr) -> bool {
        let ip = canonical_ip(ip);
        match (self.network, ip) {
            (IpAddr::V4(net), IpAddr::V4(ip)) => {
                let mask = u32::MAX
                    .checked_shl(32 - u32::from(self.prefix))
                    .unwrap_or(0);
                u32::from(net) & mask == u32::from(ip) & mask
            }
            (IpAddr::V6(net), IpAddr::V6(ip)) => {
                let mask = u128::MAX
                    .checked_shl(128 - u32::from(self.prefix))
                    .unwrap_or(0);
                u128::from(net) & mask == u128::from(ip) & mask
            }
            _ => false,
        }
    }
}

fn canonical_ip(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(ip, IpAddr::V4),
        IpAddr::V4(_) => ip,
    }
}

/// The client address for rate limits and audit lines. `X-Forwarded-For` counts only when the socket
/// peer is a trusted proxy; then the right-most entry that is not a trusted proxy is the client.
pub fn client_ip(peer: IpAddr, forwarded_for: &[&str], trusted: &[Cidr]) -> IpAddr {
    let peer = canonical_ip(peer);
    let is_trusted = |ip: IpAddr| trusted.iter().any(|net| net.contains(ip));
    if !is_trusted(peer) {
        return peer;
    }
    let mut client = peer;
    for entry in forwarded_for
        .iter()
        .rev()
        .flat_map(|header| header.rsplit(','))
    {
        let Ok(ip) = entry.trim().parse::<IpAddr>() else {
            break;
        };
        client = canonical_ip(ip);
        if !is_trusted(client) {
            break;
        }
    }
    client
}

// ---------------------------------------------------------------------------
// Sessions and jobs
// ---------------------------------------------------------------------------

/// The key with the oldest timestamp (least recently used / oldest sign-in).
pub fn oldest<K: Copy>(items: impl IntoIterator<Item = (K, Instant)>) -> Option<K> {
    items
        .into_iter()
        .min_by_key(|(_, at)| *at)
        .map(|(key, _)| key)
}

/// Finished runs to forget: started more than `ttl` ago, or beyond the newest `keep`.
pub fn expired_runs<K: Copy + Eq + Hash>(
    finished: &[(K, Instant)],
    now: Instant,
    ttl: Duration,
    keep: usize,
) -> Vec<K> {
    let mut sorted: Vec<(K, Instant)> = finished.to_vec();
    sorted.sort_by_key(|(_, started)| std::cmp::Reverse(*started));
    sorted
        .iter()
        .enumerate()
        .filter(|(index, (_, started))| {
            *index >= keep || now.saturating_duration_since(*started) > ttl
        })
        .map(|(_, (key, _))| *key)
        .collect()
}

// ---------------------------------------------------------------------------
// Error messages
// ---------------------------------------------------------------------------

/// Replaces absolute server paths below `root` with the workspace file name (or a placeholder), so
/// hosted error messages never reveal the server's directory layout.
pub fn scrub_paths(message: &str, root: &str) -> String {
    if root.len() < 2 || !message.contains(root) {
        return message.to_owned();
    }
    let mut out = String::with_capacity(message.len());
    let mut rest = message;
    while let Some(start) = rest.find(root) {
        out.push_str(&rest[..start]);
        let tail = &rest[start + root.len()..];
        // Workspace files live at <root>/<kind>/<hash>/files/<id>/data/<name>.
        let marker = "/data/";
        let end = tail
            .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ')' | ',' | ';'))
            .unwrap_or(tail.len());
        let path = &tail[..end];
        match path.find(marker) {
            Some(at) => {
                out.push_str(&path[at + marker.len()..]);
                rest = &tail[end..];
            }
            None => {
                out.push_str("<workspace>");
                rest = &tail[end..];
            }
        }
    }
    out.push_str(rest);
    out
}

// ---------------------------------------------------------------------------
// OIDC sign-in rules
// ---------------------------------------------------------------------------

/// Which identity-provider accounts may sign in. An account passes when any configured rule matches.
#[derive(Debug, Clone, Default)]
pub struct OidcRules {
    pub any: bool,
    pub subjects: Vec<String>,
    /// Lower-case domains; require `email_verified: true`.
    pub email_domains: Vec<String>,
    pub groups: Vec<String>,
}

impl OidcRules {
    pub fn is_empty(&self) -> bool {
        !self.any
            && self.subjects.is_empty()
            && self.email_domains.is_empty()
            && self.groups.is_empty()
    }

    pub fn allows(
        &self,
        subject: &str,
        email: Option<&str>,
        email_verified: bool,
        groups: &[String],
    ) -> bool {
        if self.any || self.subjects.iter().any(|s| s == subject) {
            return true;
        }
        let domain = email
            .filter(|_| email_verified)
            .and_then(|email| email.rsplit_once('@'))
            .map(|(local, domain)| (local, domain.to_ascii_lowercase()));
        if let Some((local, domain)) = domain {
            if !local.is_empty() && self.email_domains.contains(&domain) {
                return true;
            }
        }
        groups.iter().any(|group| self.groups.contains(group))
    }
}

/// The payload of a compact JWT (`header.payload.signature`), base64url-decoded. Only call this on a
/// token whose signature was already verified.
pub fn jwt_payload(token: &str) -> Option<Vec<u8>> {
    let mut parts = token.split('.');
    let (_, payload, _) = (parts.next()?, parts.next()?, parts.next()?);
    if parts.next().is_some() {
        return None;
    }
    base64url_decode(payload)
}

fn base64url_decode(text: &str) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(text.len() * 3 / 4);
    let mut buffer = 0u32;
    let mut bits = 0u32;
    for byte in text.trim_end_matches('=').bytes() {
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'-' | b'+' => 62,
            b'_' | b'/' => 63,
            _ => return None,
        };
        buffer = (buffer << 6) | u32::from(value);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buffer >> bits) as u8);
            buffer &= (1 << bits) - 1;
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limiter_counts_per_key_and_backs_off() {
        let now = Instant::now();
        let mut limiter = Limiter::new(3, Duration::from_secs(60), 2, Duration::from_secs(900), 4);
        for _ in 0..3 {
            assert!(limiter.attempt("a", now).is_ok());
        }
        assert!(limiter.attempt("a", now).is_err());
        assert!(limiter.attempt("b", now).is_ok());
        let later = now + Duration::from_secs(61);
        assert!(limiter.attempt("a", later).is_ok());
        limiter.failure("a", later);
        limiter.failure("a", later);
        assert!(limiter.attempt("a", later).is_ok());
        limiter.failure("a", later);
        assert_eq!(limiter.attempt("a", later), Err(Duration::from_secs(1)));
        let after = later + Duration::from_secs(2);
        assert!(limiter.attempt("a", after).is_ok());
        limiter.failure("a", after);
        assert_eq!(limiter.attempt("a", after), Err(Duration::from_secs(2)));
        limiter.success("a");
        assert!(limiter
            .attempt("a", after + Duration::from_secs(61))
            .is_ok());
    }

    #[test]
    fn limiter_table_is_bounded() {
        let now = Instant::now();
        let mut limiter = Limiter::new(1, Duration::from_secs(60), 0, Duration::from_secs(60), 2);
        assert!(limiter.attempt("a", now).is_ok());
        assert!(limiter.attempt("b", now).is_ok());
        assert!(limiter.attempt("c", now).is_err());
        let later = now + Duration::from_secs(120);
        assert!(limiter.attempt("c", later).is_ok());
        assert!(limiter.len() <= 2);
    }

    #[test]
    fn backoff_doubles_and_caps() {
        let max = Duration::from_secs(900);
        assert_eq!(backoff(1, max), Duration::from_secs(1));
        assert_eq!(backoff(4, max), Duration::from_secs(8));
        assert_eq!(backoff(40, max), max);
        assert_eq!(backoff(200, max), max);
    }

    #[test]
    fn cidr_matching() {
        let net = Cidr::parse("10.0.0.0/8").unwrap();
        assert!(net.contains("10.1.2.3".parse().unwrap()));
        assert!(net.contains("::ffff:10.1.2.3".parse().unwrap()));
        assert!(!net.contains("11.0.0.1".parse().unwrap()));
        let one = Cidr::parse("192.168.1.5").unwrap();
        assert!(one.contains("192.168.1.5".parse().unwrap()));
        assert!(!one.contains("192.168.1.6".parse().unwrap()));
        let v6 = Cidr::parse("fd00::/8").unwrap();
        assert!(v6.contains("fd12::1".parse().unwrap()));
        assert!(Cidr::parse("0.0.0.0/0")
            .unwrap()
            .contains("8.8.8.8".parse().unwrap()));
        assert!(Cidr::parse("10.0.0.0/33").is_none());
        assert!(Cidr::parse("nonsense").is_none());
    }

    #[test]
    fn forwarded_for_is_used_only_from_trusted_proxies() {
        let trusted = [Cidr::parse("10.0.0.0/8").unwrap()];
        let peer: IpAddr = "10.0.0.2".parse().unwrap();
        let outside: IpAddr = "203.0.113.9".parse().unwrap();
        assert_eq!(client_ip(outside, &["1.2.3.4"], &trusted), outside);
        assert_eq!(client_ip(peer, &[], &trusted), peer);
        assert_eq!(
            client_ip(peer, &["1.2.3.4, 198.51.100.7, 10.0.0.9"], &trusted),
            "198.51.100.7".parse::<IpAddr>().unwrap()
        );
        assert_eq!(
            client_ip(peer, &["1.2.3.4", "198.51.100.7"], &trusted),
            "198.51.100.7".parse::<IpAddr>().unwrap()
        );
        assert_eq!(
            client_ip(peer, &["garbage, 10.0.0.7"], &trusted),
            "10.0.0.7".parse::<IpAddr>().unwrap()
        );
        assert_eq!(client_ip(peer, &["1.2.3.4"], &[]), peer);
    }

    #[test]
    fn picks_oldest_and_prunes_runs() {
        let now = Instant::now();
        let items = [
            (1, now + Duration::from_secs(5)),
            (2, now),
            (3, now + Duration::from_secs(9)),
        ];
        assert_eq!(oldest(items), Some(2));
        assert_eq!(oldest(Vec::<(u8, Instant)>::new()), None);
        let later = now + Duration::from_secs(100);
        let mut expired = expired_runs(&items, later, Duration::from_secs(93), 2);
        expired.sort_unstable();
        assert_eq!(expired, vec![1, 2]);
        assert!(expired_runs(&items, now, Duration::from_secs(60), 8).is_empty());
    }

    #[test]
    fn scrubs_server_paths() {
        let root = "/data";
        assert_eq!(
            scrub_paths(
                "Could not open /data/workspaces/ab12/files/0b6c/data/report.csv: denied",
                root
            ),
            "Could not open report.csv: denied"
        );
        assert_eq!(
            scrub_paths("Bad file \"/data/guests/x/known_hosts.json\"", root),
            "Bad file \"<workspace>\""
        );
        assert_eq!(scrub_paths("No paths here", root), "No paths here");
    }

    #[test]
    fn oidc_rules() {
        let none = OidcRules::default();
        assert!(none.is_empty());
        assert!(!none.allows("s", Some("a@example.org"), true, &[]));
        let rules = OidcRules {
            any: false,
            subjects: vec!["sub-1".into()],
            email_domains: vec!["example.org".into()],
            groups: vec!["datatrip".into()],
        };
        assert!(rules.allows("sub-1", None, false, &[]));
        assert!(rules.allows("x", Some("a@Example.ORG"), true, &[]));
        assert!(!rules.allows("x", Some("a@example.org"), false, &[]));
        assert!(!rules.allows("x", Some("a@evil-example.org"), true, &[]));
        assert!(!rules.allows("x", Some("@example.org"), true, &[]));
        assert!(rules.allows("x", None, false, &["datatrip".into()]));
        assert!(!rules.allows("x", None, false, &["other".into()]));
        assert!(OidcRules {
            any: true,
            ..Default::default()
        }
        .allows("x", None, false, &[]));
    }

    #[test]
    fn decodes_jwt_payloads() {
        // {"sub":"1","email":"a@b.c"}
        let token = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIiwiZW1haWwiOiJhQGIuYyJ9.c2ln";
        assert_eq!(
            jwt_payload(token).unwrap(),
            br#"{"sub":"1","email":"a@b.c"}"#.to_vec()
        );
        assert!(jwt_payload("a.b").is_none());
        assert!(jwt_payload("a.b.c.d").is_none());
        assert!(jwt_payload("a.$$.c").is_none());
    }
}
