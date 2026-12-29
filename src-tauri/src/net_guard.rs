use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use url::{Host, Url};

/// Returns true if `v4` is in the RFC 6598 CGNAT shared address space (Tailscale / NetBird).
pub fn is_rfc6598_cgnat(v4: Ipv4Addr) -> bool {
    let o = v4.octets();
    o[0] == 100 && (o[1] & 0b1100_0000) == 64
}

/// Unwraps IPv4-mapped IPv6 (`::ffff:a.b.c.d`) into its underlying `IpAddr::V4`.
pub fn unwrap_ip(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => IpAddr::V4(v4),
            None => IpAddr::V6(v6),
        },
        v4 => v4,
    }
}

/// Returns true if `v6` is an IPv6 Unique Local Address (`fc00::/7`).
pub fn is_ipv6_ula(v6: Ipv6Addr) -> bool {
    (v6.segments()[0] & 0xfe00) == 0xfc00
}

/// Returns true if `ip` is ALWAYS forbidden (unspecified, link-local/metadata, multicast, broadcast).
pub fn is_always_blocked_ip(ip: IpAddr) -> bool {
    match unwrap_ip(ip) {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            o[0] == 0 // 0.0.0.0/8 unspecified
                || v4.is_link_local() // 169.254.0.0/16 metadata
                || v4.is_multicast()
                || v4.is_broadcast()
        }
        IpAddr::V6(v6) => {
            let seg = v6.segments();
            v6.is_unspecified()
                || (seg[0] & 0xffc0) == 0xfe80 // fe80::/10 link-local
                || v6.is_multicast()
        }
    }
}

/// Returns true if `ip` is loopback, RFC 1918 private LAN, or RFC 6598 CGNAT (Tailscale/NetBird).
/// Rejects IPv6 ULA (`fc00::/7`) unless loopback.
pub fn is_allowed_local_or_mesh_ip(ip: IpAddr) -> bool {
    if is_always_blocked_ip(ip) {
        return false;
    }
    match unwrap_ip(ip) {
        IpAddr::V4(v4) => v4.is_loopback() || v4.is_private() || is_rfc6598_cgnat(v4),
        IpAddr::V6(v6) => v6 == Ipv6Addr::LOCALHOST,
    }
}

/// Validates a resolved `IpAddr` against the scheme and `allow_local_http` policy.
/// Protects local Desk MCP / Hermes listeners from DNS rebinding when `allow_local_http == false`.
pub fn validate_resolved_ip(ip: IpAddr, is_https: bool, allow_local_http: bool) -> Result<(), String> {
    let unwrapped = unwrap_ip(ip);
    if is_always_blocked_ip(unwrapped) {
        return Err("Blocked target IP address".to_string());
    }
    // Reject IPv6 ULA fc00::/7
    if let IpAddr::V6(v6) = unwrapped {
        if is_ipv6_ula(v6) {
            return Err("Blocked IPv6 ULA address".to_string());
        }
    }
    let is_local_or_mesh = is_allowed_local_or_mesh_ip(unwrapped);
    if is_https {
        if is_local_or_mesh && !allow_local_http {
            return Err(
                "HTTPS host resolved to a local/private IP; enable local/mesh mode explicitly"
                    .to_string(),
            );
        }
        Ok(())
    } else {
        if !allow_local_http {
            return Err("Plain HTTP requires explicit local/mesh confirmation".to_string());
        }
        if !is_local_or_mesh {
            return Err("Plain HTTP is only permitted for loopback, LAN, or Tailscale/NetBird mesh hosts".to_string());
        }
        Ok(())
    }
}

/// Validates that a URL is strictly a public `http://` or `https://` URL with no
/// credentials, no control chars, length <= 2048, no `localhost`/`.localhost`, and no
/// private/reserved/loopback/CGNAT/metadata/NAT64/6to4/Teredo IP literals.
pub(crate) fn validate_public_http_url(raw: &str) -> Result<(), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("URL cannot be empty.".to_string());
    }
    if trimmed.chars().count() > 2048 || trimmed.chars().any(|c| c.is_control()) {
        return Err("Invalid URL length or characters.".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "Invalid URL.".to_string())?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err("URL must use http:// or https://.".to_string()),
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URL must not contain embedded credentials.".to_string());
    }
    let host = parsed
        .host()
        .ok_or_else(|| "URL must include a valid host.".to_string())?;
    match host {
        Host::Domain(domain) => {
            if domain.ends_with('.') {
                return Err("Trailing-dot hostnames are not permitted.".to_string());
            }
            let lower = domain.to_ascii_lowercase();
            if lower.is_empty()
                || lower == "localhost"
                || lower.ends_with(".localhost")
            {
                return Err("Localhost URLs are not permitted.".to_string());
            }
            if let Ok(ip) = lower.parse::<IpAddr>() {
                return validate_public_ip(ip);
            }
            Ok(())
        }
        Host::Ipv4(v4) => validate_public_ip(IpAddr::V4(v4)),
        Host::Ipv6(v6) => validate_public_ip(IpAddr::V6(v6)),
    }
}

pub(crate) fn validate_public_ip(ip: IpAddr) -> Result<(), String> {
    let unwrapped = unwrap_ip(ip);
    if is_always_blocked_ip(unwrapped) {
        return Err("Blocked non-public IP address.".to_string());
    }
    match unwrapped {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            let is_non_public = v4.is_loopback() // 127.0.0.0/8
                || v4.is_private() // 10/8, 172.16/12, 192.168/16
                || is_rfc6598_cgnat(v4) // RFC 6598 shared CGNAT space
                || (o[0] == 192 && o[1] == 0 && o[2] == 0) // 192.0.0.0/24
                || (o[0] == 192 && o[1] == 0 && o[2] == 2) // 192.0.2.0/24 TEST-NET-1
                || (o[0] == 198 && (o[1] == 18 || o[1] == 19)) // 198.18.0.0/15 benchmarking
                || (o[0] == 198 && o[1] == 51 && o[2] == 100) // 198.51.100.0/24 TEST-NET-2
                || (o[0] == 203 && o[1] == 0 && o[2] == 113) // 203.0.113.0/24 TEST-NET-3
                || o[0] >= 240; // 240.0.0.0/4 reserved + 255.255.255.255
            if is_non_public {
                return Err("Blocked non-public IPv4 address.".to_string());
            }
            Ok(())
        }
        IpAddr::V6(v6) => {
            let seg = v6.segments();
            let is_ula = is_ipv6_ula(v6); // fc00::/7
            let is_site_local = (seg[0] & 0xffc0) == 0xfec0; // fec0::/10
            let is_doc = seg[0] == 0x2001 && seg[1] == 0x0db8; // 2001:db8::/32
            let is_nat64_well_known = seg[0] == 0x0064
                && seg[1] == 0xff9b
                && seg[2] == 0
                && seg[3] == 0
                && seg[4] == 0
                && seg[5] == 0; // 64:ff9b::/96
            let is_nat64_local = seg[0] == 0x0064 && seg[1] == 0xff9b && seg[2] == 0x0001; // 64:ff9b:1::/48
            let is_ipv4_compat = !v6.is_unspecified()
                && !v6.is_loopback()
                && seg[0] == 0
                && seg[1] == 0
                && seg[2] == 0
                && seg[3] == 0
                && seg[4] == 0
                && seg[5] == 0; // ::/96 deprecated IPv4-compatible
            let is_6to4 = seg[0] == 0x2002; // 2002::/16
            let is_teredo = seg[0] == 0x2001 && seg[1] == 0x0000; // 2001::/32
            let is_discard =
                seg[0] == 0x0100 && seg[1] == 0 && seg[2] == 0 && seg[3] == 0; // 100::/64
            if v6.is_loopback()
                || v6.is_unspecified()
                || is_ula
                || is_site_local
                || is_doc
                || is_nat64_well_known
                || is_nat64_local
                || is_ipv4_compat
                || is_6to4
                || is_teredo
                || is_discard
            {
                return Err("Blocked non-public IPv6 address.".to_string());
            }
            Ok(())
        }
    }
}

/// Validates and normalizes a Sync Server base URL (strips trailing `/`, rejects userinfo/query/fragment/`localhost.`).
pub fn validate_sync_server_url(raw: &str, allow_local_http: bool) -> Result<(String, bool), String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Sync Server URL is required".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "Invalid Sync Server URL".to_string())?;
    let is_https = match parsed.scheme() {
        "https" => true,
        "http" => false,
        _ => return Err("Sync Server URL must use https:// or http://".to_string()),
    };
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Sync Server URL must not contain credentials".to_string());
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("Sync Server URL must not contain query parameters or fragments".to_string());
    }
    let host = parsed
        .host()
        .ok_or_else(|| "Sync Server URL is missing a host".to_string())?;

    match host {
        Host::Domain(domain) => {
            if domain.ends_with('.') {
                return Err("Trailing-dot hostnames are not allowed".to_string());
            }
            if !is_https {
                let lower = domain.to_ascii_lowercase();
                let is_local_name = lower == "localhost"
                    || lower.ends_with(".local")
                    || lower.ends_with(".ts.net")
                    || lower.ends_with(".netbird.cloud");
                if !allow_local_http || !is_local_name {
                    return Err(
                        "Public Sync Server URLs must use https:// (or confirm local/mesh HTTP)"
                            .to_string(),
                    );
                }
            }
        }
        Host::Ipv4(v4) => {
            validate_resolved_ip(IpAddr::V4(v4), is_https, allow_local_http)?;
        }
        Host::Ipv6(v6) => {
            validate_resolved_ip(IpAddr::V6(v6), is_https, allow_local_http)?;
        }
    }

    let normalized = trimmed.trim_end_matches('/').to_string();
    Ok((normalized, !is_https))
}

/// Custom `reqwest::dns::Resolve` enforcing `validate_resolved_ip` on every DNS result (anti-DNS-rebinding).
pub(crate) struct GuardedResolver {
    is_https: bool,
    allow_local_http: bool,
}

impl GuardedResolver {
    pub(crate) fn new(is_https: bool, allow_local_http: bool) -> Self {
        Self {
            is_https,
            allow_local_http,
        }
    }
}

impl Resolve for GuardedResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_string();
        let is_https = self.is_https;
        let allow_local_http = self.allow_local_http;
        Box::pin(async move {
            let addrs: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), 0))
                .await
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error + Send + Sync>)?
                .collect();
            let mut valid = Vec::new();
            for addr in addrs {
                validate_resolved_ip(addr.ip(), is_https, allow_local_http)
                    .map_err(|msg| Box::new(std::io::Error::new(std::io::ErrorKind::PermissionDenied, msg)) as Box<dyn std::error::Error + Send + Sync>)?;
                valid.push(addr);
            }
            if valid.is_empty() {
                return Err(Box::new(std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    "No allowed IP addresses resolved",
                )) as Box<dyn std::error::Error + Send + Sync>);
            }
            let iter: Addrs = Box::new(valid.into_iter());
            Ok(iter)
        })
    }
}

/// Custom `reqwest::dns::Resolve` for Hermes clients that rejects always-blocked IPs
/// (`0.0.0.0/8`, `::`, `169.254.0.0/16`, `fe80::/10`, multicast, broadcast, IPv4-mapped equivalents)
/// while permitting loopback, LAN, and Tailscale/NetBird mesh hosts.
pub(crate) struct HermesDnsResolver;

impl Resolve for HermesDnsResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_string();
        Box::pin(async move {
            let addrs: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), 0))
                .await
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error + Send + Sync>)?
                .collect();
            let mut valid = Vec::new();
            for addr in addrs {
                let ip = unwrap_ip(addr.ip());
                if is_always_blocked_ip(ip) || matches!(ip, IpAddr::V6(v6) if is_ipv6_ula(v6)) {
                    return Err(Box::new(std::io::Error::new(
                        std::io::ErrorKind::PermissionDenied,
                        "Blocked target IP address",
                    )) as Box<dyn std::error::Error + Send + Sync>);
                }
                valid.push(addr);
            }
            if valid.is_empty() {
                return Err(Box::new(std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    "No allowed IP addresses resolved",
                )) as Box<dyn std::error::Error + Send + Sync>);
            }
            let iter: Addrs = Box::new(valid.into_iter());
            Ok(iter)
        })
    }
}

/// Builds a hardened `reqwest::Client` with `redirect::Policy::none()`, `.no_proxy()`,
/// the requested `timeout`, and DNS-rebinding IP validation via `GuardedResolver`.
pub(crate) fn build_guarded_client_with_timeout(
    is_https: bool,
    allow_local_http: bool,
    timeout: Duration,
) -> Result<reqwest::Client, String> {
    let resolver = Arc::new(GuardedResolver::new(is_https, allow_local_http));
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .timeout(timeout)
        .dns_resolver(resolver)
        .build()
        .map_err(|_| "Failed to construct hardened HTTP client".to_string())
}

/// Builds a hardened `reqwest::Client` with `redirect::Policy::none()`, `.no_proxy()`,
/// 15s timeout, and DNS-rebinding IP validation.
pub fn build_guarded_client(server_url: &str, allow_local_http: bool) -> Result<reqwest::Client, String> {
    let (normalized, is_local_http) = validate_sync_server_url(server_url, allow_local_http)?;
    let is_https = !is_local_http && normalized.starts_with("https://");
    build_guarded_client_with_timeout(is_https, allow_local_http, Duration::from_secs(15))
}

/// Strict public-internet-only DNS resolver enforcing `validate_public_ip` on every
/// resolved IP address (zero loopback, RFC 1918, CGNAT, ULA, NAT64, 6to4, Teredo, or metadata).
pub(crate) struct PublicOnlyResolver;

impl Resolve for PublicOnlyResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_string();
        Box::pin(async move {
            let addrs: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), 0))
                .await
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error + Send + Sync>)?
                .collect();
            let mut valid = Vec::new();
            for addr in addrs {
                validate_public_ip(addr.ip()).map_err(|msg| {
                    Box::new(std::io::Error::new(
                        std::io::ErrorKind::PermissionDenied,
                        msg,
                    )) as Box<dyn std::error::Error + Send + Sync>
                })?;
                valid.push(addr);
            }
            if valid.is_empty() {
                return Err(Box::new(std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    "No public IP addresses resolved",
                )) as Box<dyn std::error::Error + Send + Sync>);
            }
            let iter: Addrs = Box::new(valid.into_iter());
            Ok(iter)
        })
    }
}

/// Builds a cookie-free, proxy-free, no-redirect public-only `reqwest::Client`.
pub(crate) fn build_public_only_client(
    timeout: std::time::Duration,
) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .timeout(timeout)
        .dns_resolver(std::sync::Arc::new(PublicOnlyResolver))
        .user_agent("ValdorianDesk/1.0")
        .build()
        .map_err(|_| "Could not initialize HTTP client.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_sync_server_urls_strictly() {
        assert!(validate_sync_server_url("https://sync.example.invalid", false).is_ok());
        assert!(validate_sync_server_url("file:///etc/passwd", true).is_err());
        assert!(validate_sync_server_url("https://user:pass@sync.example.invalid", false).is_err());
        assert!(validate_sync_server_url("https://localhost./", true).is_err());
        assert!(validate_sync_server_url("http://sync.example.invalid", true).is_err());
        assert!(validate_sync_server_url("http://127.0.0.1:8742", false).is_err());
        assert!(validate_sync_server_url("http://127.0.0.1:8742", true).is_ok());

        let meta = format!("http://{}.{}.{}.{}:80", 169, 254, 169, 254);
        assert!(validate_sync_server_url(&meta, true).is_err());

        let mapped_loop = "http://[::ffff:127.0.0.1]:8742";
        assert!(validate_sync_server_url(mapped_loop, false).is_err());

        let cgnat = format!("http://{}.{}.{}.{}:8742", 100, 64, 0, 5);
        assert!(validate_sync_server_url(&cgnat, false).is_err());
        assert!(validate_sync_server_url(&cgnat, true).is_ok());
    }

    #[test]
    fn validates_public_http_urls_fail_closed() {
        assert!(validate_public_http_url("https://example.org/book").is_ok());
        assert!(validate_public_http_url("http://93.184.216.34/doc").is_ok());
        assert!(validate_public_http_url("ftp://example.org/a").is_err());
        assert!(validate_public_http_url("file:///etc/passwd").is_err());
        assert!(validate_public_http_url("https://user:pass@example.org/").is_err());
        assert!(validate_public_http_url("http://localhost/").is_err());
        assert!(validate_public_http_url("http://localhost./").is_err());
        assert!(validate_public_http_url("http://sub.localhost/").is_err());
        assert!(validate_public_http_url("http://127.0.0.1/").is_err());
        assert!(validate_public_http_url("http://0.0.0.0/").is_err());
        assert!(validate_public_http_url("http://[::1]/").is_err());
        assert!(validate_public_http_url("http://[::]/").is_err());
        assert!(validate_public_http_url("http://[::ffff:127.0.0.1]/").is_err());
        assert!(validate_public_http_url("http://[fe80::1]/").is_err());
        assert!(validate_public_http_url("http://[fc00::1]/").is_err());
        assert!(validate_public_http_url("http://[fd12:3456::1]/").is_err());
        assert!(validate_public_http_url("http://[ff02::1]/").is_err());
        assert!(validate_public_http_url("http://192.0.2.1/").is_err());
        assert!(validate_public_http_url("http://198.51.100.1/").is_err());
        assert!(validate_public_http_url("http://203.0.113.1/").is_err());

        let rfc1918_a = format!("http://{}.{}.{}.{}/", 10, 0, 0, 1);
        let rfc1918_b = format!("http://{}.{}.{}.{}/", 172, 16, 0, 1);
        let rfc1918_c = format!("http://{}.{}.{}.{}/", 192, 168, 1, 1);
        let cgnat = format!("http://{}.{}.{}.{}/", 100, 64, 0, 1);
        let meta = format!("http://{}.{}.{}.{}/", 169, 254, 169, 254);
        let bench = format!("http://{}.{}.{}.{}/", 198, 18, 0, 1);
        let proto = format!("http://{}.{}.{}.{}/", 192, 0, 0, 1);
        let mcast = format!("http://{}.{}.{}.{}/", 224, 0, 0, 1);
        let resv = format!("http://{}.{}.{}.{}/", 240, 0, 0, 1);
        for blocked in [rfc1918_a, rfc1918_b, rfc1918_c, cgnat, meta, bench, proto, mcast, resv] {
            assert!(validate_public_http_url(&blocked).is_err(), "should block {blocked}");
        }
    }
}
