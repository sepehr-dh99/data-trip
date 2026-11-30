//! Hosted egress policy: which network destinations a hosted (multi-user) instance may reach.
//!
//! Pure `std` code so it can be unit-tested standalone (`rustc --edition 2021 --test netpolicy.rs`).
//! The desktop app never builds an `EgressPolicy`; every caller is gated on hosted mode.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};

/// True for addresses that are not on the public internet: loopback, unspecified, private (RFC 1918),
/// shared/CGNAT (100.64/10), link-local (169.254/16 including cloud metadata 169.254.169.254, fe80::/10),
/// unique-local (fc00::/7 including fd00:ec2::254), multicast, broadcast/reserved, documentation and
/// benchmarking ranges, and IPv6 forms that embed one of those IPv4 addresses.
pub fn is_internal(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => internal_v4(v4),
        IpAddr::V6(v6) => internal_v6(v6),
    }
}

fn internal_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    a == 0 // 0.0.0.0/8 "this network", includes the unspecified address
        || ip.is_loopback() // 127.0.0.0/8
        || ip.is_private() // 10/8, 172.16/12, 192.168/16
        || ip.is_link_local() // 169.254/16
        || (a == 100 && (b & 0xc0) == 64) // 100.64.0.0/10 shared address space (CGNAT)
        || (a == 192 && b == 0 && c == 0) // 192.0.0.0/24 IETF protocol assignments
        || (a == 198 && (b & 0xfe) == 18) // 198.18.0.0/15 benchmarking
        || ip.is_documentation() // 192.0.2/24, 198.51.100/24, 203.0.113/24
        || ip.is_multicast() // 224.0.0.0/4
        || a >= 240 // 240.0.0.0/4 reserved, 255.255.255.255 broadcast
}

fn internal_v6(ip: Ipv6Addr) -> bool {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return internal_v4(v4); // ::ffff:a.b.c.d
    }
    let s = ip.segments();
    let embedded =
        |hi: u16, lo: u16| internal_v4(Ipv4Addr::from((u32::from(hi) << 16) | u32::from(lo)));
    if s[..6] == [0, 0, 0, 0, 0, 0] {
        // ::, ::1 and the deprecated IPv4-compatible form ::a.b.c.d
        return ip.is_unspecified() || ip.is_loopback() || embedded(s[6], s[7]);
    }
    if s[0] == 0x0064 && s[1] == 0xff9b && s[2..6] == [0, 0, 0, 0] {
        return embedded(s[6], s[7]); // 64:ff9b::/96 NAT64
    }
    if s[0] == 0x2002 {
        return embedded(s[1], s[2]); // 2002::/16 6to4
    }
    (s[0] & 0xfe00) == 0xfc00 // fc00::/7 unique local
        || (s[0] & 0xffc0) == 0xfe80 // fe80::/10 link local
        || (s[0] & 0xffc0) == 0xfec0 // fec0::/10 deprecated site local
        || (s[0] & 0xff00) == 0xff00 // ff00::/8 multicast
        || (s[0] == 0x2001 && s[1] == 0x0db8) // 2001:db8::/32 documentation
        || (s[0] == 0x2001 && s[1] == 0x0000) // 2001::/32 Teredo (embeds an obfuscated IPv4)
        || (s[0] == 0x0100 && s[1..4] == [0, 0, 0]) // 100::/64 discard
}

/// IPv4-mapped IPv6 addresses compare as their IPv4 form.
pub fn canonical(addr: SocketAddr) -> SocketAddr {
    match addr {
        SocketAddr::V6(v6) => match v6.ip().to_ipv4_mapped() {
            Some(v4) => SocketAddr::new(IpAddr::V4(v4), v6.port()),
            None => addr,
        },
        SocketAddr::V4(_) => addr,
    }
}

/// Why a destination was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// The instance only allows listed endpoints and this one is not listed (or is not numeric).
    NotListed,
    /// The destination is (or resolves to) a private, loopback, link-local or otherwise internal address.
    Internal,
    /// The host name did not resolve to any address.
    Unresolved,
}

impl Refusal {
    pub fn message(self, what: &str) -> String {
        match self {
            Refusal::NotListed => format!("{what} is outside the instance's allowed endpoints"),
            Refusal::Internal => format!(
                "{what} is a private, loopback or link-local network address, which this instance does not allow"
            ),
            Refusal::Unresolved => format!("{what} could not be resolved"),
        }
    }
}

/// Outbound destination policy of a hosted instance.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct EgressPolicy {
    /// Operator-listed endpoints; always allowed (exact IP and port).
    pub allowed: Vec<SocketAddr>,
    /// Only `allowed` endpoints may be used; host names are refused.
    pub restrict: bool,
    /// Operator opt-in (`allowPrivateNetworks`): internal destinations are permitted.
    pub allow_private: bool,
}

impl EgressPolicy {
    /// Policy for an operator-configured destination (for example an allowlisted Vault URL).
    pub fn trusted() -> Self {
        EgressPolicy {
            allowed: Vec::new(),
            restrict: false,
            allow_private: true,
        }
    }

    fn listed(&self, addr: SocketAddr) -> bool {
        let addr = canonical(addr);
        self.allowed.iter().any(|a| canonical(*a) == addr)
    }

    /// One concrete destination.
    pub fn check(&self, addr: SocketAddr) -> Result<(), Refusal> {
        if self.listed(addr) {
            return Ok(());
        }
        if self.restrict {
            return Err(Refusal::NotListed);
        }
        if !self.allow_private && is_internal(canonical(addr).ip()) {
            return Err(Refusal::Internal);
        }
        Ok(())
    }

    /// Port-independent check for HTTP clients whose resolver does not see the port.
    pub fn check_ip(&self, ip: IpAddr) -> Result<(), Refusal> {
        let ip = canonical(SocketAddr::new(ip, 0)).ip();
        if self.allowed.iter().any(|a| canonical(*a).ip() == ip) {
            return Ok(());
        }
        if self.restrict {
            return Err(Refusal::NotListed);
        }
        if !self.allow_private && is_internal(ip) {
            return Err(Refusal::Internal);
        }
        Ok(())
    }

    /// Every address a host name resolved to must pass: a driver may connect to any of them.
    pub fn check_all(&self, addrs: &[SocketAddr]) -> Result<(), Refusal> {
        if addrs.is_empty() {
            return Err(Refusal::Unresolved);
        }
        addrs.iter().try_for_each(|addr| self.check(*addr))
    }
}

/// Parses a numeric host (`1.2.3.4`, `::1`, `[::1]`) into an IP address.
pub fn numeric_host(host: &str) -> Option<IpAddr> {
    let host = host.trim();
    let host = host
        .strip_prefix('[')
        .and_then(|h| h.strip_suffix(']'))
        .unwrap_or(host);
    host.parse().ok()
}

/// `host`, `host:port`, `[v6]:port`, a bare IPv6 address, optionally with a `PLAINTEXT://`-style
/// prefix (Kafka) -> (host without brackets, port).
pub fn host_port(entry: &str, default_port: u16) -> Option<(String, u16)> {
    let entry = entry.trim();
    let entry = entry.rsplit("://").next().unwrap_or(entry);
    if entry.is_empty() {
        return None;
    }
    let (host, port) = if let Some(rest) = entry.strip_prefix('[') {
        let end = rest.find(']')?;
        let after = &rest[end + 1..];
        let port = if after.is_empty() {
            None
        } else {
            Some(after.strip_prefix(':')?)
        };
        (&rest[..end], port)
    } else {
        match entry.rsplit_once(':') {
            Some((h, p)) if !h.contains(':') => (h, Some(p)),
            _ => (entry, None),
        }
    };
    if host.is_empty() || host.chars().any(|c| c.is_whitespace() || c == '/') {
        return None;
    }
    let port = match port {
        None => default_port,
        Some(p) => p.trim().parse::<u16>().ok().filter(|p| *p > 0)?,
    };
    Some((host.to_string(), port))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ip(s: &str) -> IpAddr {
        s.parse().unwrap()
    }

    #[test]
    fn classifies_internal_ipv4() {
        for s in [
            "0.0.0.0",
            "0.1.2.3",
            "127.0.0.1",
            "127.255.0.9",
            "10.0.0.1",
            "172.16.0.1",
            "172.31.255.255",
            "192.168.1.1",
            "169.254.169.254",
            "100.64.0.1",
            "100.127.255.254",
            "192.0.0.8",
            "198.18.0.1",
            "198.19.255.1",
            "192.0.2.1",
            "224.0.0.1",
            "239.255.255.250",
            "240.0.0.1",
            "255.255.255.255",
        ] {
            assert!(is_internal(ip(s)), "{s}");
        }
        for s in [
            "1.1.1.1",
            "8.8.8.8",
            "172.15.255.255",
            "172.32.0.1",
            "100.63.255.255",
            "100.128.0.1",
            "198.20.0.1",
            "93.184.216.34",
        ] {
            assert!(!is_internal(ip(s)), "{s}");
        }
    }

    #[test]
    fn classifies_internal_ipv6() {
        for s in [
            "::",
            "::1",
            "::ffff:127.0.0.1",
            "::ffff:10.1.2.3",
            "::ffff:169.254.169.254",
            "::127.0.0.1",
            "64:ff9b::a00:1",
            "2002:a00:1::",
            "fd00:ec2::254",
            "fc00::1",
            "fe80::1",
            "fec0::1",
            "ff02::1",
            "2001:db8::1",
            "2001:0:4136:e378::1",
            "100::1",
        ] {
            assert!(is_internal(ip(s)), "{s}");
        }
        for s in [
            "2606:4700:4700::1111",
            "::ffff:8.8.8.8",
            "64:ff9b::808:808",
            "2002:808:808::",
        ] {
            assert!(!is_internal(ip(s)), "{s}");
        }
    }

    #[test]
    fn default_policy_denies_internal_and_allows_public() {
        let policy = EgressPolicy::default();
        assert_eq!(
            policy.check("127.0.0.1:5432".parse().unwrap()),
            Err(Refusal::Internal)
        );
        assert_eq!(
            policy.check("[::ffff:192.168.0.10]:5432".parse().unwrap()),
            Err(Refusal::Internal)
        );
        assert_eq!(policy.check("8.8.8.8:5432".parse().unwrap()), Ok(()));
        assert_eq!(policy.check_all(&[]), Err(Refusal::Unresolved));
        assert_eq!(
            policy.check_all(&["8.8.8.8:1".parse().unwrap(), "10.0.0.1:1".parse().unwrap()]),
            Err(Refusal::Internal)
        );
        assert_eq!(
            policy.check_ip(ip("169.254.169.254")),
            Err(Refusal::Internal)
        );
    }

    #[test]
    fn allowlist_entries_always_pass() {
        let policy = EgressPolicy {
            allowed: vec!["10.42.1.20:5432".parse().unwrap()],
            restrict: false,
            allow_private: false,
        };
        assert_eq!(policy.check("10.42.1.20:5432".parse().unwrap()), Ok(()));
        assert_eq!(
            policy.check("[::ffff:10.42.1.20]:5432".parse().unwrap()),
            Ok(())
        );
        assert_eq!(
            policy.check("10.42.1.20:5433".parse().unwrap()),
            Err(Refusal::Internal)
        );
        assert_eq!(policy.check_ip(ip("10.42.1.20")), Ok(()));
        let restricted = EgressPolicy {
            restrict: true,
            ..policy
        };
        assert_eq!(restricted.check("10.42.1.20:5432".parse().unwrap()), Ok(()));
        assert_eq!(
            restricted.check("8.8.8.8:5432".parse().unwrap()),
            Err(Refusal::NotListed)
        );
    }

    #[test]
    fn private_opt_in_allows_internal() {
        let policy = EgressPolicy {
            allow_private: true,
            ..EgressPolicy::default()
        };
        assert_eq!(policy.check("127.0.0.1:6379".parse().unwrap()), Ok(()));
        assert_eq!(EgressPolicy::trusted().check_ip(ip("10.0.0.1")), Ok(()));
    }

    #[test]
    fn parses_host_port_entries() {
        assert_eq!(host_port("db:5433", 1), Some(("db".into(), 5433)));
        assert_eq!(host_port("db", 9092), Some(("db".into(), 9092)));
        assert_eq!(
            host_port("SASL_SSL://b1.example.org:9093", 9092),
            Some(("b1.example.org".into(), 9093))
        );
        assert_eq!(host_port("[::1]:26379", 1), Some(("::1".into(), 26379)));
        assert_eq!(host_port("[::1]", 7), Some(("::1".into(), 7)));
        assert_eq!(host_port("fe80::1", 7), Some(("fe80::1".into(), 7)));
        assert_eq!(host_port("db:0", 1), None);
        assert_eq!(host_port("db:x", 1), None);
        assert_eq!(host_port(" ", 1), None);
        assert_eq!(numeric_host("[::1]"), Some(ip("::1")));
        assert_eq!(numeric_host("10.0.0.1"), Some(ip("10.0.0.1")));
        assert_eq!(numeric_host("db.example.org"), None);
    }
}
