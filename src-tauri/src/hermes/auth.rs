use std::fs::{self, OpenOptions};
use std::io::Read;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::path::{Component, Path, PathBuf};

use focus_core::AgentSummary;

const MAX_ENV_FILE_BYTES: u64 = 64 * 1024;

#[derive(Clone)]
pub struct HermesConfig {
    pub mainrig_base: String,
    #[allow(dead_code)]
    pub akane_base: String,
    pub optiplex_base: String,
    pub bearer_token: String,
    pub env_path: PathBuf,
    pub optiplex_token: Option<String>,
    pub optiplex_env_path: PathBuf,
}

impl std::fmt::Debug for HermesConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("HermesConfig")
            .field("mainrig_base", &self.mainrig_base)
            .field("akane_base", &self.akane_base)
            .field("optiplex_base", &self.optiplex_base)
            .field("bearer_token", &"[REDACTED]")
            .field("env_path", &self.env_path)
            .field(
                "optiplex_token",
                &self.optiplex_token.as_ref().map(|_| "[REDACTED]"),
            )
            .field("optiplex_env_path", &self.optiplex_env_path)
            .finish()
    }
}

pub(crate) fn resolve_hermes_home(
    hermes_home_env: Option<&str>,
    home_env: Option<&str>,
) -> Result<PathBuf, String> {
    if let Some(dir) = hermes_home_env.map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(PathBuf::from(dir));
    }
    if let Some(home) = home_env.map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(PathBuf::from(home).join(".hermes"));
    }
    Err("HOME is not set".to_string())
}

pub(crate) fn hermes_home() -> Result<PathBuf, String> {
    resolve_hermes_home(
        std::env::var("HERMES_HOME").ok().as_deref(),
        std::env::var("HOME").ok().as_deref(),
    )
}

fn non_empty_env(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Rejects any symlink component along `path`'s existing ancestors and target.
fn reject_symlinks_on_path(path: &Path) -> Result<(), String> {
    let mut cursor = PathBuf::new();
    for comp in path.components() {
        cursor.push(comp);
        if matches!(comp, Component::RootDir | Component::Prefix(_)) {
            continue;
        }
        match fs::symlink_metadata(&cursor) {
            Ok(meta) if meta.file_type().is_symlink() => {
                return Err("Env file path cannot traverse symlinks.".to_string());
            }
            Ok(_) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => break,
            Err(_) => return Err("Failed to inspect env file path.".to_string()),
        }
    }
    Ok(())
}

/// Bounded (<= 64 KiB), symlink-safe `.env` key reader (zero `unsafe`).
pub(crate) fn read_env_value(path: &Path, key: &str) -> Option<String> {
    reject_symlinks_on_path(path).ok()?;
    let meta = fs::symlink_metadata(path).ok()?;
    if meta.file_type().is_symlink() || !meta.file_type().is_file() {
        return None;
    }
    let mut open_opts = OpenOptions::new();
    open_opts.read(true);
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::OpenOptionsExt;
        open_opts.custom_flags(0x20000); // O_NOFOLLOW
    }
    #[cfg(target_os = "macos")]
    {
        use std::os::unix::fs::OpenOptionsExt;
        open_opts.custom_flags(0x0100); // O_NOFOLLOW
    }
    let file = open_opts.open(path).ok()?;
    let opened_meta = file.metadata().ok()?;
    if !opened_meta.is_file() {
        return None;
    }
    let mut text = String::new();
    file.take(MAX_ENV_FILE_BYTES)
        .read_to_string(&mut text)
        .ok()?;
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((k, v)) = line.split_once('=') else {
            continue;
        };
        if k.trim() == key {
            return Some(strip_quotes(v.trim()).to_string());
        }
    }
    None
}

pub(crate) fn strip_quotes(value: &str) -> &str {
    if value.len() >= 2
        && ((value.starts_with('"') && value.ends_with('"'))
            || (value.starts_with('\'') && value.ends_with('\'')))
    {
        &value[1..value.len() - 1]
    } else {
        value
    }
}

impl HermesConfig {
    /// Load from environment, honoring `FOCUS_HERMES_MAINRIG` > `FOCUS_HERMES_MAINRIG_BASE`
    /// and `FOCUS_HERMES_OPTIPLEX` > `FOCUS_HERMES_OPTIPLEX_BASE`.
    pub fn from_env() -> Result<Self, String> {
        let env_path = match non_empty_env("FOCUS_HERMES_ENV") {
            Some(path) => {
                let p = PathBuf::from(path);
                reject_symlinks_on_path(&p)?;
                p
            }
            None => hermes_home()?.join(".env"),
        };

        let bearer_token = non_empty_env("FOCUS_HERMES_TOKEN")
            .or_else(|| read_env_value(&env_path, "API_SERVER_KEY"))
            .unwrap_or_default();

        let optiplex_env_path = match non_empty_env("FOCUS_HERMES_OPTIPLEX_ENV") {
            Some(path) => {
                let p = PathBuf::from(path);
                reject_symlinks_on_path(&p)?;
                p
            }
            None => hermes_home()?.join("peers").join("optiplex.env"),
        };

        let mainrig_base = non_empty_env("FOCUS_HERMES_MAINRIG")
            .or_else(|| non_empty_env("FOCUS_HERMES_MAINRIG_BASE"))
            .unwrap_or_else(|| focus_core::DEFAULT_MAINRIG_BASE.to_string());
        let akane_base = non_empty_env("FOCUS_HERMES_AKANE")
            .or_else(|| non_empty_env("FOCUS_HERMES_AKANE_BASE"))
            .unwrap_or_else(|| focus_core::DEFAULT_AKANE_BASE.to_string());
        let optiplex_base = non_empty_env("FOCUS_HERMES_OPTIPLEX")
            .or_else(|| non_empty_env("FOCUS_HERMES_OPTIPLEX_BASE"))
            .unwrap_or_else(|| focus_core::DEFAULT_OPTIPLEX_BASE.to_string());

        Ok(Self {
            mainrig_base,
            akane_base,
            optiplex_base,
            bearer_token,
            env_path,
            optiplex_token: read_env_value(&optiplex_env_path, "API_SERVER_KEY"),
            optiplex_env_path,
        })
    }

    pub fn default_api_base(&self) -> &str {
        self.mainrig_base.trim_end_matches('/')
    }

    pub(crate) fn chat_url(&self, api_base: &str) -> String {
        let base = api_base.trim_end_matches('/');
        format!("{base}/chat/completions")
    }

    pub(crate) fn hermes_root(&self) -> Option<&Path> {
        self.env_path
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
    }

    /// Resolve an agent's `env_path` safely inside the Hermes home directory.
    pub(crate) fn resolve_env_path(&self, raw: &str) -> Result<PathBuf, String> {
        let root = self
            .hermes_root()
            .ok_or_else(|| "Hermes home directory is not configured.".to_string())?;
        safe_env_path(root, raw)
    }

    /// Bearer for a named profile, routed through `safe_env_path`.
    pub(crate) fn profile_token(&self, profile: &str) -> Option<String> {
        let clean = validate_profile_slug(profile).ok()?;
        let root = self.hermes_root()?;
        let rel = format!("profiles/{clean}/.env");
        let path = safe_env_path(root, &rel).ok()?;
        read_env_value(&path, "API_SERVER_KEY")
    }

    pub(crate) fn bearer_for(&self, agent: &AgentSummary) -> Result<String, String> {
        self.bearer_for_parts(
            agent.endpoint.as_deref().unwrap_or(""),
            agent.profile.as_deref(),
            agent.env_path.as_deref(),
        )
    }

    pub(crate) fn bearer_for_parts(
        &self,
        endpoint: &str,
        profile: Option<&str>,
        env_path: Option<&str>,
    ) -> Result<String, String> {
        let root = self.hermes_root().unwrap_or_else(|| Path::new(""));
        if let Some(path) = env_path.filter(|path| !path.is_empty()) {
            let resolved = self.resolve_env_path(path)?;
            return read_env_value(&resolved, "API_SERVER_KEY").ok_or_else(|| {
                format!("No API_SERVER_KEY in {}", redact_env_path(root, &resolved))
            });
        }
        if is_local_machine_url(endpoint) || same_origin(endpoint, &self.mainrig_base) {
            if let Some(profile) = profile.filter(|p| !p.is_empty()) {
                if let Some(token) = self.profile_token(profile) {
                    return Ok(token);
                }
            }
            if self.bearer_token.is_empty() {
                return Err(
                    "No local API_SERVER_KEY found in ~/.hermes/.env. Set an API key on the gateway card."
                        .to_string(),
                );
            }
            return Ok(self.bearer_token.clone());
        }
        if !self.optiplex_base.is_empty()
            && !same_origin(&self.optiplex_base, &self.mainrig_base)
            && same_origin(endpoint, &self.optiplex_base)
        {
            return self.optiplex_token.clone().ok_or_else(|| {
                format!(
                    "No API_SERVER_KEY in {}",
                    redact_env_path(root, &self.optiplex_env_path)
                )
            });
        }
        Err(
            "No API_SERVER_KEY configured for this remote gateway. Set an API key on the gateway card."
                .to_string(),
        )
    }
}

pub(crate) fn validate_profile_slug(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return Err("Profile slug must be 1 to 64 characters.".to_string());
    }
    let mut chars = trimmed.chars();
    let first_ok = chars
        .next()
        .is_some_and(|ch| ch.is_ascii_alphanumeric());
    let rest_ok = chars.all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_');
    if !first_ok || !rest_ok {
        return Err(
            "Profile slug must start with a letter or number and contain only letters, numbers, '-' or '_'."
                .to_string(),
        );
    }
    Ok(trimmed.to_string())
}

fn has_raw_traversal(raw: &str) -> bool {
    let lower = raw.to_ascii_lowercase();
    raw.contains("..")
        || raw.contains('\\')
        || lower.contains("%2e")
        || lower.contains("%2f")
        || lower.contains("%5c")
}

/// Reject trailing-dot domains, IPv6 ULA (`fc00::/7`), and all always-blocked IP ranges.
pub(crate) fn validate_allowed_host_ip(host: &url::Host<&str>) -> Result<(), String> {
    match host {
        url::Host::Domain(domain) => {
            if domain.ends_with('.') {
                return Err("Trailing-dot hostnames are not allowed.".to_string());
            }
            if domain.trim().is_empty() {
                return Err("URL must include a valid host.".to_string());
            }
            Ok(())
        }
        url::Host::Ipv4(ip) => {
            if crate::net_guard::is_always_blocked_ip(IpAddr::V4(*ip)) {
                return Err(
                    "Unspecified, link-local, multicast, and broadcast IPv4 addresses are not allowed."
                        .to_string(),
                );
            }
            Ok(())
        }
        url::Host::Ipv6(ip) => {
            let is_ula = (ip.segments()[0] & 0xfe00) == 0xfc00;
            if crate::net_guard::is_always_blocked_ip(IpAddr::V6(*ip))
                || ip.to_ipv4_mapped().is_some()
                || is_ula
            {
                return Err(
                    "Unspecified, link-local, ULA, multicast, and IPv4-mapped IPv6 addresses are not allowed."
                        .to_string(),
                );
            }
            Ok(())
        }
    }
}

fn validate_agent_endpoint_path(raw_path: &str) -> Result<String, String> {
    if has_raw_traversal(raw_path) {
        return Err("Endpoint path contains forbidden traversal segments.".to_string());
    }
    if raw_path.strip_suffix('/').unwrap_or(raw_path) == "/v1" {
        return Ok("/v1".to_string());
    }
    if let Some(slug) = focus_core::parse_profile_endpoint_path(raw_path) {
        let valid_slug = validate_profile_slug(slug)?;
        return Ok(format!("/p/{valid_slug}/v1"));
    }
    Err("Endpoint path must be /v1 or /p/<slug>/v1.".to_string())
}

pub(crate) fn probe_origin(parsed: &url::Url) -> Result<String, String> {
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL must include a valid host.".to_string())?;
    let port = parsed
        .port()
        .ok_or_else(|| "Hermes gateway URL must explicitly use port 8642.".to_string())?;
    Ok(format!("{}://{host}:{port}", parsed.scheme()))
}

/// Discovers local Hermes profile directories using `entry.file_type()` (never following symlinks).
pub(crate) fn discover_local_profiles(models_url: &str) -> Vec<String> {
    if !is_local_machine_url(models_url) {
        return Vec::new();
    }
    let Ok(home) = hermes_home() else {
        return Vec::new();
    };
    let profiles_dir = home.join("profiles");
    if reject_symlinks_on_path(&profiles_dir).is_err() {
        return Vec::new();
    }
    let Ok(entries) = fs::read_dir(profiles_dir) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .filter_map(|entry| {
            let ft = entry.file_type().ok()?;
            if ft.is_dir() && !ft.is_symlink() {
                entry.file_name().to_str().map(str::to_string)
            } else {
                None
            }
        })
        .filter(|name| !name.starts_with('.'))
        .collect();
    names.sort();
    names
}

/// Strictly validate an agent's Hermes endpoint URL (rejects raw traversal BEFORE `Url::parse`,
/// enforces http/https, no userinfo/query/fragment, explicit port 8642, normalized `/v1` or `/p/<slug>/v1`).
pub(crate) fn validate_agent_endpoint_strict(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if has_raw_traversal(trimmed) {
        return Err("Endpoint path contains forbidden traversal segments.".to_string());
    }
    let parsed = url::Url::parse(trimmed)
        .map_err(|_| "Endpoint must be a valid http:// or https:// URL on port 8642.".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Endpoint must use http:// or https://.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Endpoint must not include credentials.".to_string());
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("Endpoint must not include query parameters or fragments.".to_string());
    }
    if parsed.port() != Some(8642) {
        return Err("Endpoint must include port 8642.".to_string());
    }
    let host = parsed
        .host()
        .ok_or_else(|| "Endpoint must include a valid host.".to_string())?;
    validate_allowed_host_ip(&host)?;
    let norm_path = validate_agent_endpoint_path(parsed.path())?;
    let host_str = parsed
        .host_str()
        .ok_or_else(|| "Endpoint must include a valid host.".to_string())?;
    Ok(format!("{}://{host_str}:8642{norm_path}", parsed.scheme()))
}

pub(crate) fn validate_agent_endpoint(raw: &str) -> Result<String, String> {
    #[cfg(test)]
    {
        let trimmed = raw.trim();
        if !has_raw_traversal(trimmed) {
            if let Ok(parsed) = url::Url::parse(trimmed) {
                if (parsed.scheme() == "http" || parsed.scheme() == "https")
                    && parsed.username().is_empty()
                    && parsed.password().is_none()
                    && parsed.query().is_none()
                    && parsed.fragment().is_none()
                    && parsed.host_str() == Some("127.0.0.1")
                {
                    if let Some(port) = parsed.port() {
                        let path = parsed.path().trim_end_matches('/');
                        if path.is_empty() {
                            return Ok(format!("{}://127.0.0.1:{port}", parsed.scheme()));
                        }
                        if let Ok(norm_path) = validate_agent_endpoint_path(parsed.path()) {
                            return Ok(format!(
                                "{}://127.0.0.1:{port}{norm_path}",
                                parsed.scheme()
                            ));
                        }
                    }
                }
            }
        }
    }
    validate_agent_endpoint_strict(raw)
}

/// Strictly validate a Hermes gateway URL (rejects raw traversal before `Url::parse`,
/// enforces http/https, no userinfo, explicit port 8642) and normalizes it to `/models`.
pub(crate) fn validate_probe_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if has_raw_traversal(trimmed) {
        return Err("Hermes gateway URL contains forbidden traversal segments.".to_string());
    }
    let mut parsed = url::Url::parse(trimmed)
        .map_err(|_| "Enter a valid http:// or https:// Hermes gateway URL.".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Hermes gateway URL must use http:// or https://.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Hermes gateway URL must not include credentials.".to_string());
    }
    if parsed.port() != Some(8642) {
        return Err("Hermes gateway URL must explicitly use port 8642.".to_string());
    }
    let host = parsed
        .host()
        .ok_or_else(|| "Hermes gateway URL must include a valid host.".to_string())?;
    validate_allowed_host_ip(&host)?;
    let clean_path = parsed.path().trim_end_matches('/');
    let target_path = if clean_path.is_empty() {
        "/v1/models".to_string()
    } else if clean_path.ends_with("/models") {
        clean_path.to_string()
    } else {
        format!("{clean_path}/models")
    };
    parsed.set_path(&target_path);
    parsed.set_query(None);
    parsed.set_fragment(None);
    Ok(parsed.to_string())
}

/// Compare two HTTP(S) URLs by exact parsed `(scheme, host, port)` origin.
pub(crate) fn same_origin(a: &str, b: &str) -> bool {
    let (Ok(ua), Ok(ub)) = (url::Url::parse(a.trim()), url::Url::parse(b.trim())) else {
        return false;
    };
    ua.scheme().eq_ignore_ascii_case(ub.scheme())
        && ua.host_str().is_some()
        && ua.host_str() == ub.host_str()
        && ua.port_or_known_default() == ub.port_or_known_default()
}

/// Returns `true` when `raw` points at loopback or an IP address assigned to a local network
/// interface on this machine. Fails closed to loopback-only if `ip_nonlocal_bind` is enabled.
pub(crate) fn is_local_machine_url(raw: &str) -> bool {
    let Ok(parsed) = url::Url::parse(raw.trim()) else {
        return false;
    };
    let Some(host) = parsed.host() else {
        return false;
    };
    if validate_allowed_host_ip(&host).is_err() {
        return false;
    }
    match host {
        url::Host::Domain(domain) => domain
            .trim_end_matches('.')
            .eq_ignore_ascii_case("localhost"),
        url::Host::Ipv4(ip) => {
            if ip.is_loopback() {
                return true;
            }
            if std::net::UdpSocket::bind((Ipv4Addr::new(192, 0, 2, 1), 0)).is_ok() {
                return false;
            }
            std::net::UdpSocket::bind((ip, 0)).is_ok()
        }
        url::Host::Ipv6(ip) => {
            if ip.is_loopback() {
                return true;
            }
            let canary = Ipv6Addr::new(0x2001, 0x0db8, 0, 0, 0, 0, 0, 1);
            if std::net::UdpSocket::bind((canary, 0)).is_ok() {
                return false;
            }
            std::net::UdpSocket::bind((ip, 0)).is_ok()
        }
    }
}

/// Format an env file path relative to `home` so OS home paths never leak in errors.
pub(crate) fn redact_env_path(home: &Path, path: &Path) -> String {
    if !home.as_os_str().is_empty() {
        if let Ok(rel) = path.strip_prefix(home) {
            let text = rel.to_string_lossy().replace('\\', "/");
            if !text.is_empty() {
                return text;
            }
        }
    }
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| ".env".to_string())
}

/// Confine an optional `env_path` inside the Hermes home directory, rejecting `..` traversal,
/// symlinks, and paths outside `home`.
pub(crate) fn safe_env_path(home: &Path, raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Env file path is empty.".to_string());
    }
    let candidate = Path::new(trimmed);
    for component in candidate.components() {
        if matches!(component, Component::ParentDir) {
            return Err("Env file path cannot contain '..'.".to_string());
        }
    }
    let joined = if candidate.is_absolute() {
        if !candidate.starts_with(home) {
            return Err("Env file path must stay inside the Hermes home directory.".to_string());
        }
        candidate.to_path_buf()
    } else {
        home.join(candidate)
    };

    if let Ok(meta) = fs::symlink_metadata(home) {
        if meta.file_type().is_symlink() {
            return Err("Hermes home directory cannot be a symlink.".to_string());
        }
    }

    if let Ok(rel) = joined.strip_prefix(home) {
        let mut cursor = home.to_path_buf();
        for comp in rel.components() {
            cursor.push(comp);
            match fs::symlink_metadata(&cursor) {
                Ok(meta) if meta.file_type().is_symlink() => {
                    return Err("Env file path cannot traverse symlinks.".to_string());
                }
                Ok(_) => {}
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => break,
                Err(_) => return Err("Failed to inspect env file path.".to_string()),
            }
        }
    }

    if home.exists() {
        let canonical_home = fs::canonicalize(home).map_err(|_| "Invalid Hermes home.".to_string())?;
        let mut ancestor = joined.as_path();
        while !ancestor.exists() {
            let Some(parent) = ancestor.parent() else {
                break;
            };
            ancestor = parent;
        }
        if ancestor.exists() {
            let canonical_ancestor =
                fs::canonicalize(ancestor).map_err(|_| "Invalid env file path.".to_string())?;
            if !canonical_ancestor.starts_with(&canonical_home) {
                return Err(
                    "Env file path must stay inside the Hermes home directory.".to_string(),
                );
            }
        }
    }

    Ok(joined)
}

pub(crate) fn resolve_api_base(
    desk_agents: &[AgentSummary],
    profile: &str,
    config: &HermesConfig,
) -> Result<(String, Option<String>, Option<String>), String> {
    if let Some(agent) = desk_agents
        .iter()
        .find(|a| a.name == profile || a.profile.as_deref() == Some(profile))
    {
        if let Some(endpoint) = &agent.endpoint {
            return Ok((
                validate_agent_endpoint(endpoint)?,
                agent.profile.clone(),
                agent.env_path.clone(),
            ));
        }
    }

    let slug = if profile.is_empty() || profile == "default" || profile == "Constantine Valdor" {
        None
    } else {
        Some(profile)
    };

    let host = config.mainrig_base.trim_end_matches('/');
    let raw = match slug {
        Some(s) => {
            let clean = validate_profile_slug(s)?;
            format!("{host}/p/{clean}/v1")
        }
        None => format!("{host}/v1"),
    };
    Ok((validate_agent_endpoint(&raw)?, slug.map(str::to_string), None))
}

pub(crate) fn resolve_probe_token(
    models_url: &str,
    env_path: Option<&str>,
) -> Result<Option<String>, String> {
    let home = hermes_home()?;
    if let Some(raw) = env_path.map(str::trim).filter(|s| !s.is_empty()) {
        let resolved = safe_env_path(&home, raw)?;
        let token = read_env_value(&resolved, "API_SERVER_KEY").ok_or_else(|| {
            format!("No API_SERVER_KEY in {}", redact_env_path(&home, &resolved))
        })?;
        return Ok(Some(token));
    }

    let mainrig_base = non_empty_env("FOCUS_HERMES_MAINRIG")
        .or_else(|| non_empty_env("FOCUS_HERMES_MAINRIG_BASE"))
        .unwrap_or_else(|| focus_core::DEFAULT_MAINRIG_BASE.to_string());
    if is_local_machine_url(models_url) || same_origin(models_url, &mainrig_base) {
        if let Some(tok) = non_empty_env("FOCUS_HERMES_TOKEN") {
            return Ok(Some(tok));
        }
        let default_env = match non_empty_env("FOCUS_HERMES_ENV") {
            Some(path) => PathBuf::from(path),
            None => home.join(".env"),
        };
        return Ok(read_env_value(&default_env, "API_SERVER_KEY"));
    }

    let optiplex_base = non_empty_env("FOCUS_HERMES_OPTIPLEX")
        .or_else(|| non_empty_env("FOCUS_HERMES_OPTIPLEX_BASE"))
        .unwrap_or_else(|| focus_core::DEFAULT_OPTIPLEX_BASE.to_string());
    if !optiplex_base.is_empty()
        && !same_origin(&optiplex_base, &mainrig_base)
        && same_origin(models_url, &optiplex_base)
    {
        let optiplex_env = match non_empty_env("FOCUS_HERMES_OPTIPLEX_ENV") {
            Some(path) => PathBuf::from(path),
            None => home.join("peers").join("optiplex.env"),
        };
        return Ok(read_env_value(&optiplex_env, "API_SERVER_KEY"));
    }

    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::validate_agent_endpoint_path;

    #[test]
    fn validate_agent_endpoint_path_matches_strict_slug_contract() {
        assert_eq!(validate_agent_endpoint_path("/v1"), Ok("/v1".to_string()));
        assert_eq!(validate_agent_endpoint_path("/v1/"), Ok("/v1".to_string()));
        assert!(validate_agent_endpoint_path("/v1//").is_err());
        assert_eq!(
            validate_agent_endpoint_path("/p/Rimuru/v1"),
            Ok("/p/Rimuru/v1".to_string())
        );
        assert_eq!(
            validate_agent_endpoint_path("/p/veldora-ops/v1/"),
            Ok("/p/veldora-ops/v1".to_string())
        );
        assert!(validate_agent_endpoint_path("//p//Rimuru/v1").is_err());
        assert!(validate_agent_endpoint_path("/p/Rimuru/v1//").is_err());
        assert!(validate_agent_endpoint_path("/p/../v1").is_err());
        assert!(validate_agent_endpoint_path("/p//v1").is_err());
        assert!(validate_agent_endpoint_path("/p/a!b/v1").is_err());
        assert!(validate_agent_endpoint_path("/p/Rimuru/v1/extra").is_err());
    }
}
