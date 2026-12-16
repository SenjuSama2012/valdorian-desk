use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Read, Write};
use std::net::IpAddr;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use url::{Host, Url};

const CONFIG_FILENAME: &str = "forgejo_badge_config.json";
const MAX_CONFIG_FILE_BYTES: u64 = 16 * 1024;
const MAX_TOKEN_BYTES: usize = 4096;
const MAX_RESPONSE_BYTES: usize = 64 * 1024;
const MAX_TITLE_CHARS: usize = 200;
const MAX_STATE_CHARS: usize = 32;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(4);
const CACHE_TTL: Duration = Duration::from_secs(5 * 60);
const MAX_CACHE_ENTRIES: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ForgejoBadgeConfigView {
    pub configured: bool,
    pub base_url: Option<String>,
    pub allow_local_http: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ForgejoRefStatus {
    pub forgejo_ref: String,
    pub number: u64,
    pub title: String,
    pub state: String,
    pub is_pr: bool,
    pub merged: bool,
    pub url: String,
    pub fetched_at: String,
}

#[derive(Clone, Serialize, Deserialize)]
struct ForgejoBadgeDiskConfig {
    base_url: String,
    token: String,
    #[serde(default)]
    allow_local_http: bool,
}

impl std::fmt::Debug for ForgejoBadgeDiskConfig {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ForgejoBadgeDiskConfig")
            .field("base_url", &self.base_url)
            .field("token", &"[REDACTED]")
            .field("allow_local_http", &self.allow_local_http)
            .finish()
    }
}

#[derive(Deserialize)]
struct ForgejoPullRequestField {
    #[serde(default)]
    merged: Option<bool>,
}

#[derive(Deserialize)]
struct ForgejoIssueResponse {
    #[serde(default)]
    title: String,
    #[serde(default)]
    state: String,
    #[serde(default)]
    html_url: String,
    #[serde(default)]
    pull_request: Option<ForgejoPullRequestField>,
}

/// Validates and normalizes a Forgejo instance base URL.
/// Enforces `https://` unless `allow_local_http` is `true`, rejects userinfo,
/// query strings, fragments, trailing-dot hosts, and blocked IP ranges.
pub fn validate_forgejo_base_url(raw: &str, allow_local_http: bool) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Forgejo base URL is required.".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "Invalid Forgejo base URL.".to_string())?;
    let is_https = match parsed.scheme() {
        "https" => true,
        "http" => false,
        _ => return Err("Forgejo base URL must use https:// or http://.".to_string()),
    };
    if !is_https && !allow_local_http {
        return Err(
            "Forgejo base URL must use https:// unless local/mesh HTTP is explicitly enabled."
                .to_string(),
        );
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Forgejo base URL must not contain credentials.".to_string());
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("Forgejo base URL must not contain query parameters or fragments.".to_string());
    }
    let host = parsed
        .host()
        .ok_or_else(|| "Forgejo base URL is missing a host.".to_string())?;

    match host {
        Host::Domain(domain) => {
            if domain.trim().is_empty() {
                return Err("Forgejo base URL is missing a host.".to_string());
            }
            if domain.ends_with('.') {
                return Err("Trailing-dot hostnames are not allowed.".to_string());
            }
        }
        Host::Ipv4(v4) => {
            crate::net_guard::validate_resolved_ip(IpAddr::V4(v4), is_https, allow_local_http)?;
        }
        Host::Ipv6(v6) => {
            crate::net_guard::validate_resolved_ip(IpAddr::V6(v6), is_https, allow_local_http)?;
        }
    }

    Ok(parsed.as_str().trim_end_matches('/').to_string())
}

fn validate_forgejo_token(raw: &str) -> Result<String, String> {
    if raw.bytes().any(|b| b == b'\r' || b == b'\n' || b < 0x20 || b == 0x7f)
        || raw.chars().any(char::is_control)
    {
        return Err("Forgejo token must not contain control characters or newlines.".to_string());
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Forgejo token is required.".to_string());
    }
    if trimmed.len() > MAX_TOKEN_BYTES {
        return Err("Forgejo token exceeds maximum allowed length.".to_string());
    }
    Ok(trimmed.to_string())
}

fn reject_symlinks_along(path: &Path) -> Result<(), String> {
    let mut cursor = PathBuf::new();
    for comp in path.components() {
        cursor.push(comp);
        if matches!(comp, Component::RootDir | Component::Prefix(_)) {
            continue;
        }
        match fs::symlink_metadata(&cursor) {
            Ok(meta) if meta.file_type().is_symlink() => {
                return Err("Forgejo badge config path cannot traverse symlinks.".to_string());
            }
            Ok(_) => {}
            Err(err) if err.kind() == ErrorKind::NotFound => break,
            Err(_) => {
                return Err("Forgejo badge config path cannot be inspected.".to_string());
            }
        }
    }
    Ok(())
}

fn load_config_file(path: &Path) -> Result<Option<ForgejoBadgeDiskConfig>, String> {
    reject_symlinks_along(path)?;
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let flag = crate::mcp::trust::unix_o_nofollow_flag();
        if flag != 0 {
            opts.custom_flags(flag);
        }
    }
    let file = match opts.open(path) {
        Ok(file) => file,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("Failed to open Forgejo badge configuration.".to_string()),
    };
    let meta = file
        .metadata()
        .map_err(|_| "Failed to inspect Forgejo badge configuration.".to_string())?;
    if !meta.is_file() || meta.len() > MAX_CONFIG_FILE_BYTES {
        return Err(
            "Forgejo badge configuration is not a regular file or exceeds size limit.".to_string(),
        );
    }
    let mut raw = String::new();
    file.take(MAX_CONFIG_FILE_BYTES + 1)
        .read_to_string(&mut raw)
        .map_err(|_| "Failed to read Forgejo badge configuration.".to_string())?;
    if raw.len() as u64 > MAX_CONFIG_FILE_BYTES {
        return Err("Forgejo badge configuration exceeds size limit.".to_string());
    }
    let parsed: ForgejoBadgeDiskConfig = serde_json::from_str(&raw)
        .map_err(|_| "Forgejo badge configuration contains invalid JSON.".to_string())?;
    let base_url = validate_forgejo_base_url(&parsed.base_url, parsed.allow_local_http)?;
    let token = validate_forgejo_token(&parsed.token)?;
    Ok(Some(ForgejoBadgeDiskConfig {
        base_url,
        token,
        allow_local_http: parsed.allow_local_http,
    }))
}

fn persist_config_file(path: &Path, config: &ForgejoBadgeDiskConfig) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Forgejo badge config path has no parent directory.".to_string())?;
    fs::create_dir_all(parent)
        .map_err(|_| "Failed to create Forgejo badge configuration directory.".to_string())?;
    reject_symlinks_along(parent)?;
    if let Ok(meta) = fs::symlink_metadata(path) {
        if meta.file_type().is_symlink() || meta.file_type().is_dir() {
            return Err("Forgejo badge configuration path must be a regular file.".to_string());
        }
    }

    let bytes = serde_json::to_vec_pretty(config)
        .map_err(|_| "Failed to serialize Forgejo badge configuration.".to_string())?;
    if bytes.len() as u64 > MAX_CONFIG_FILE_BYTES {
        return Err("Forgejo badge configuration exceeds size limit.".to_string());
    }

    let suffix = uuid::Uuid::new_v4().simple().to_string();
    let tmp_path = parent.join(format!(".forgejo_badge_config-{suffix}.tmp"));

    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts
        .open(&tmp_path)
        .map_err(|_| "Failed to create temporary Forgejo badge configuration file.".to_string())?;
    let write_res = (|| -> Result<(), String> {
        file.write_all(&bytes)
            .map_err(|_| "Failed to write Forgejo badge configuration.".to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            file.set_permissions(fs::Permissions::from_mode(0o600))
                .map_err(|_| {
                    "Failed to restrict Forgejo badge configuration permissions.".to_string()
                })?;
        }
        file.sync_all()
            .map_err(|_| "Failed to sync Forgejo badge configuration.".to_string())?;
        Ok(())
    })();
    drop(file);
    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    if fs::rename(&tmp_path, path).is_err() {
        let _ = fs::remove_file(&tmp_path);
        return Err("Failed to atomically save Forgejo badge configuration.".to_string());
    }
    Ok(())
}

fn split_validated_ref(canonical_ref: &str) -> Result<(&str, &str, &str, u64), String> {
    let (repo_part, num_str) = canonical_ref
        .split_once('#')
        .ok_or_else(|| "Invalid Forgejo reference.".to_string())?;
    let (owner, repo) = repo_part
        .split_once('/')
        .ok_or_else(|| "Invalid Forgejo reference.".to_string())?;
    let number: u64 = num_str
        .parse()
        .map_err(|_| "Invalid Forgejo issue or PR number.".to_string())?;
    Ok((owner, repo, num_str, number))
}

fn build_issue_api_url(
    base_url: &str,
    owner: &str,
    repo: &str,
    number_str: &str,
) -> Result<Url, String> {
    let mut url = Url::parse(base_url).map_err(|_| "Invalid Forgejo base URL.".to_string())?;
    {
        let mut segments = url
            .path_segments_mut()
            .map_err(|_| "Forgejo base URL cannot be used as an API base.".to_string())?;
        segments.pop_if_empty();
        segments.extend(["api", "v1", "repos", owner, repo, "issues", number_str]);
    }
    Ok(url)
}

fn sanitize_plain_text(raw: &str, max_chars: usize) -> String {
    let mut out = String::new();
    let mut last_was_space = true;
    for ch in raw.chars() {
        let mapped = if ch == '\r' || ch == '\n' || ch == '\t' {
            ' '
        } else if ch.is_control() {
            continue;
        } else {
            ch
        };
        if mapped == ' ' {
            if !last_was_space {
                out.push(' ');
                last_was_space = true;
            }
        } else {
            out.push(mapped);
            last_was_space = false;
        }
    }
    out.trim().chars().take(max_chars).collect()
}

fn parse_forgejo_issue_response(
    body: &[u8],
    canonical_ref: &str,
    number: u64,
    base_url: &str,
    fetched_at: String,
) -> Result<ForgejoRefStatus, String> {
    let parsed: ForgejoIssueResponse = serde_json::from_slice(body)
        .map_err(|_| "Forgejo returned an unreadable JSON payload.".to_string())?;

    let html_url = Url::parse(parsed.html_url.trim())
        .map_err(|_| "Forgejo response contained an invalid issue URL.".to_string())?;
    if html_url.scheme() != "http" && html_url.scheme() != "https" {
        return Err("Forgejo response URL must use http:// or https://.".to_string());
    }
    if !html_url.username().is_empty() || html_url.password().is_some() {
        return Err("Forgejo response URL must not contain credentials.".to_string());
    }
    if !crate::hermes::auth::same_origin(html_url.as_str(), base_url) {
        return Err("Forgejo response URL does not match configured Forgejo origin.".to_string());
    }

    let title = sanitize_plain_text(&parsed.title, MAX_TITLE_CHARS);
    let raw_state = sanitize_plain_text(&parsed.state, MAX_STATE_CHARS).to_ascii_lowercase();
    let state = if raw_state.is_empty() {
        "unknown".to_string()
    } else {
        raw_state
    };
    let is_pr = parsed.pull_request.is_some();
    let merged = parsed
        .pull_request
        .as_ref()
        .and_then(|pr| pr.merged)
        .unwrap_or(false);

    Ok(ForgejoRefStatus {
        forgejo_ref: canonical_ref.to_string(),
        number,
        title,
        state,
        is_pr,
        merged,
        url: html_url.to_string(),
        fetched_at,
    })
}

#[derive(Default)]
struct CacheState {
    entries: HashMap<(String, String), (Instant, ForgejoRefStatus)>,
}

impl CacheState {
    fn get_at(&mut self, key: &(String, String), now: Instant) -> Option<ForgejoRefStatus> {
        if let Some((inserted_at, status)) = self.entries.get(key) {
            if now.saturating_duration_since(*inserted_at) < CACHE_TTL {
                return Some(status.clone());
            }
        }
        self.entries.remove(key);
        None
    }

    fn insert_at(&mut self, key: (String, String), status: ForgejoRefStatus, now: Instant) {
        self.entries
            .retain(|_, (inserted_at, _)| now.saturating_duration_since(*inserted_at) < CACHE_TTL);
        if !self.entries.contains_key(&key) && self.entries.len() >= MAX_CACHE_ENTRIES {
            if let Some(oldest_key) = self
                .entries
                .iter()
                .min_by_key(|(_, (inserted_at, _))| *inserted_at)
                .map(|(k, _)| k.clone())
            {
                self.entries.remove(&oldest_key);
            }
        }
        self.entries.insert(key, (now, status));
    }

    fn clear(&mut self) {
        self.entries.clear();
    }
}

pub struct ForgejoBadgeState {
    app_data_dir: PathBuf,
    cache: Mutex<CacheState>,
}

impl ForgejoBadgeState {
    pub fn new(app_data_dir: PathBuf) -> Self {
        Self {
            app_data_dir,
            cache: Mutex::new(CacheState::default()),
        }
    }

    fn config_path(&self) -> PathBuf {
        self.app_data_dir.join(CONFIG_FILENAME)
    }

    pub fn get_config_view(&self) -> Result<ForgejoBadgeConfigView, String> {
        match load_config_file(&self.config_path())? {
            Some(cfg) => Ok(ForgejoBadgeConfigView {
                configured: true,
                base_url: Some(cfg.base_url),
                allow_local_http: cfg.allow_local_http,
            }),
            None => Ok(ForgejoBadgeConfigView {
                configured: false,
                base_url: None,
                allow_local_http: false,
            }),
        }
    }

    pub fn set_config(
        &self,
        base_url: &str,
        token: &str,
        allow_local_http: bool,
    ) -> Result<ForgejoBadgeConfigView, String> {
        let normalized_url = validate_forgejo_base_url(base_url, allow_local_http)?;
        let clean_token = validate_forgejo_token(token)?;
        let disk = ForgejoBadgeDiskConfig {
            base_url: normalized_url.clone(),
            token: clean_token,
            allow_local_http,
        };
        persist_config_file(&self.config_path(), &disk)?;
        self.purge_cache();
        Ok(ForgejoBadgeConfigView {
            configured: true,
            base_url: Some(normalized_url),
            allow_local_http,
        })
    }

    pub fn clear_config(&self) -> Result<(), String> {
        let path = self.config_path();
        reject_symlinks_along(&path)?;
        match fs::symlink_metadata(&path) {
            Ok(meta) => {
                if meta.file_type().is_symlink() || meta.file_type().is_dir() {
                    return Err(
                        "Forgejo badge configuration path must be a regular file.".to_string()
                    );
                }
                if let Err(err) = fs::remove_file(&path) {
                    if err.kind() != ErrorKind::NotFound {
                        return Err("Failed to remove Forgejo badge configuration.".to_string());
                    }
                }
            }
            Err(err) if err.kind() == ErrorKind::NotFound => {}
            Err(_) => {
                return Err("Failed to inspect Forgejo badge configuration.".to_string());
            }
        }
        self.purge_cache();
        Ok(())
    }

    pub fn purge_cache(&self) {
        let mut guard = self
            .cache
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.clear();
    }

    pub async fn fetch_ref_status(&self, forgejo_ref: &str) -> Result<ForgejoRefStatus, String> {
        // Step 1: Validate ref BEFORE cache lookup or URL construction.
        let canonical_ref = focus_core::validate_forgejo_ref(forgejo_ref)?;
        let (owner, repo, number_str, number) = split_validated_ref(&canonical_ref)?;

        // Step 2: Load config fail-closed.
        let config = load_config_file(&self.config_path())?
            .ok_or_else(|| "Forgejo badges are not configured.".to_string())?;

        // Step 3: Check bounded 5-min TTL cache keyed by (base_url, validated_ref).
        let cache_key = (config.base_url.clone(), canonical_ref.clone());
        {
            let mut guard = self
                .cache
                .lock()
                .map_err(|_| "Forgejo cache lock poisoned.".to_string())?;
            if let Some(hit) = guard.get_at(&cache_key, Instant::now()) {
                return Ok(hit);
            }
        }

        // Step 4: Construct request URL via Url::path_segments_mut().
        let request_url = build_issue_api_url(&config.base_url, owner, repo, number_str)?;
        let is_https = request_url.scheme() == "https";

        // Step 5: Send guarded GET with no_proxy, no redirects, 4s timeout, and 64 KiB body cap.
        let client = crate::net_guard::build_guarded_client_with_timeout(
            is_https,
            config.allow_local_http,
            REQUEST_TIMEOUT,
        )?;
        let mut resp = client
            .get(request_url)
            .header(reqwest::header::ACCEPT, "application/json")
            .header(
                reqwest::header::AUTHORIZATION,
                format!("token {}", config.token),
            )
            .send()
            .await
            .map_err(|_| "Could not reach the configured Forgejo instance.".to_string())?;

        let status = resp.status();
        if !status.is_success() {
            return match status.as_u16() {
                401 | 403 => Err("Forgejo rejected the configured access token.".to_string()),
                404 => Err("Forgejo issue or pull request was not found.".to_string()),
                code => Err(format!("Forgejo returned HTTP {code}.")),
            };
        }

        if let Some(len) = resp.content_length() {
            if len > MAX_RESPONSE_BYTES as u64 {
                return Err("Forgejo response exceeded the 64 KiB size limit.".to_string());
            }
        }

        let mut body = Vec::new();
        while let Some(chunk) = resp
            .chunk()
            .await
            .map_err(|_| "Failed to read Forgejo response body.".to_string())?
        {
            if body.len().saturating_add(chunk.len()) > MAX_RESPONSE_BYTES {
                return Err("Forgejo response exceeded the 64 KiB size limit.".to_string());
            }
            body.extend_from_slice(&chunk);
        }

        // Step 6: Parse, sanitize, and validate same-origin URL.
        let result = parse_forgejo_issue_response(
            &body,
            &canonical_ref,
            number,
            &config.base_url,
            crate::mcp::trust::utc_now_iso(),
        )?;

        // Step 7: Insert into bounded TTL cache (evicting oldest if full).
        {
            let mut guard = self
                .cache
                .lock()
                .map_err(|_| "Forgejo cache lock poisoned.".to_string())?;
            guard.insert_at(cache_key, result.clone(), Instant::now());
        }

        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-forgejo-{label}-{}",
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    fn sample_status(ref_str: &str, number: u64) -> ForgejoRefStatus {
        ForgejoRefStatus {
            forgejo_ref: ref_str.to_string(),
            number,
            title: format!("Issue {number}"),
            state: "open".to_string(),
            is_pr: false,
            merged: false,
            url: format!("https://forgejo.example.test/org/repo/issues/{number}"),
            fetched_at: "2026-12-16T00:00:00Z".to_string(),
        }
    }

    #[test]
    fn validate_forgejo_base_url_enforces_scheme_host_and_local_opt_in() {
        assert_eq!(
            validate_forgejo_base_url("https://forgejo.example.test/", false).expect("https ok"),
            "https://forgejo.example.test"
        );
        assert_eq!(
            validate_forgejo_base_url("https://forgejo.example.test/git/", false)
                .expect("subpath ok"),
            "https://forgejo.example.test/git"
        );

        // Plain HTTP requires explicit allow_local_http
        assert!(validate_forgejo_base_url("http://forgejo.example.test", false).is_err());
        assert_eq!(
            validate_forgejo_base_url("http://forgejo.example.test:3000/", true)
                .expect("local http allowed"),
            "http://forgejo.example.test:3000"
        );

        // Loopback / private IPs require allow_local_http even for HTTPS
        assert!(validate_forgejo_base_url("http://127.0.0.1:3000", false).is_err());
        assert!(validate_forgejo_base_url("https://127.0.0.1:3000", false).is_err());
        assert!(validate_forgejo_base_url("http://127.0.0.1:3000", true).is_ok());
        assert!(validate_forgejo_base_url("https://127.0.0.1:3000", true).is_ok());

        // RFC 5737 public IP: HTTPS allowed, plain HTTP rejected even with allow_local_http
        assert!(validate_forgejo_base_url("https://198.51.100.10", false).is_ok());
        assert!(validate_forgejo_base_url("http://198.51.100.10", true).is_err());

        // Always-blocked IPs (metadata link-local, IPv6 link-local, unspecified)
        let meta = format!("http://{}.{}.{}.{}:80", 169, 254, 169, 254);
        assert!(validate_forgejo_base_url(&meta, true).is_err());
        assert!(validate_forgejo_base_url("http://[fe80::1]:3000", true).is_err());
        assert!(validate_forgejo_base_url("http://0.0.0.0:3000", true).is_err());

        // Reject userinfo, query, fragment, trailing dot, non-HTTP schemes, empty
        assert!(validate_forgejo_base_url("https://user:pass@forgejo.example.test", false).is_err());
        assert!(validate_forgejo_base_url("https://forgejo.example.test?a=1", false).is_err());
        assert!(validate_forgejo_base_url("https://forgejo.example.test#frag", false).is_err());
        assert!(validate_forgejo_base_url("https://forgejo.example.test.", false).is_err());
        assert!(validate_forgejo_base_url("file:///etc/passwd", true).is_err());
        assert!(validate_forgejo_base_url("   ", false).is_err());
    }

    #[test]
    fn validate_forgejo_token_rejects_empty_whitespace_and_control_chars() {
        assert!(validate_forgejo_token("").is_err());
        assert!(validate_forgejo_token("   ").is_err());
        assert!(validate_forgejo_token("tok\r\ninjected").is_err());
        assert!(validate_forgejo_token("tok\ninjected").is_err());
        assert!(validate_forgejo_token("tok\rinjected").is_err());
        assert!(validate_forgejo_token("tok\0null").is_err());
        assert!(validate_forgejo_token("tok\x1fctrl").is_err());
        assert!(validate_forgejo_token("tok\x7fdel").is_err());
        assert_eq!(
            validate_forgejo_token("  valid_token_abc123  ").expect("valid token"),
            "valid_token_abc123"
        );
    }

    #[test]
    fn config_write_read_clear_enforces_0600_and_hides_raw_token() {
        let dir = temp_dir("config");
        let state = ForgejoBadgeState::new(dir.clone());

        let empty = state.get_config_view().expect("empty view");
        assert_eq!(
            empty,
            ForgejoBadgeConfigView {
                configured: false,
                base_url: None,
                allow_local_http: false,
            }
        );

        let raw_token = "forgejo_secret_tok_987654321";
        let saved = state
            .set_config("https://forgejo.example.test/", raw_token, false)
            .expect("set config");
        assert_eq!(
            saved,
            ForgejoBadgeConfigView {
                configured: true,
                base_url: Some("https://forgejo.example.test".to_string()),
                allow_local_http: false,
            }
        );

        // View JSON must never expose raw token
        let view_json = serde_json::to_string(&saved).expect("serialize view");
        assert!(!view_json.contains(raw_token));

        let loaded_view = state.get_config_view().expect("reload view");
        assert_eq!(loaded_view, saved);

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(dir.join(CONFIG_FILENAME))
                .expect("meta")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }

        // Clear removes config file
        state.clear_config().expect("clear");
        let after_clear = state.get_config_view().expect("after clear");
        assert!(!after_clear.configured);
        assert!(after_clear.base_url.is_none());

        // Fail-closed on corrupt JSON
        fs::write(dir.join(CONFIG_FILENAME), "{corrupt").expect("write corrupt");
        assert!(state.get_config_view().is_err());

        // Fail-closed on oversized file
        fs::write(
            dir.join(CONFIG_FILENAME),
            vec![b' '; (MAX_CONFIG_FILE_BYTES + 32) as usize],
        )
        .expect("write oversized");
        assert!(state.get_config_view().is_err());

        // Fail-closed on symlink
        #[cfg(unix)]
        {
            let _ = fs::remove_file(dir.join(CONFIG_FILENAME));
            let target = dir.join("other.json");
            fs::write(
                &target,
                r#"{"base_url":"https://forgejo.example.test","token":"abc","allow_local_http":false}"#,
            )
            .expect("write target");
            std::os::unix::fs::symlink(&target, dir.join(CONFIG_FILENAME)).expect("symlink");
            assert!(state.get_config_view().is_err());
            assert!(state
                .set_config("https://forgejo.example.test", "abc", false)
                .is_err());
        }

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn cache_evicts_oldest_at_cap_and_purge_clears_all() {
        let dir = temp_dir("cache");
        let state = ForgejoBadgeState::new(dir.clone());
        let base_time = Instant::now();

        {
            let mut guard = state.cache.lock().expect("lock cache");
            for i in 1..=(MAX_CACHE_ENTRIES + 5) {
                let ref_str = format!("org/repo#{i}");
                let ts = base_time + Duration::from_millis(i as u64);
                guard.insert_at(
                    ("https://forgejo.example.test".to_string(), ref_str.clone()),
                    sample_status(&ref_str, i as u64),
                    ts,
                );
            }
            assert_eq!(guard.entries.len(), MAX_CACHE_ENTRIES);
            // Oldest 5 entries (1..=5) must have been evicted
            let check_time = base_time + Duration::from_secs(1);
            for evicted in 1..=5 {
                let key = (
                    "https://forgejo.example.test".to_string(),
                    format!("org/repo#{evicted}"),
                );
                assert!(guard.get_at(&key, check_time).is_none());
            }
            // Newest entry must still be present
            let newest_key = (
                "https://forgejo.example.test".to_string(),
                format!("org/repo#{}", MAX_CACHE_ENTRIES + 5),
            );
            assert!(guard.get_at(&newest_key, check_time).is_some());

            // Expired entry (> CACHE_TTL) returns None
            let expired_time = base_time + CACHE_TTL + Duration::from_secs(10);
            assert!(guard.get_at(&newest_key, expired_time).is_none());
        }

        // purge_cache() must clear all remaining entries
        assert!(!state.cache.lock().expect("lock cache").entries.is_empty());
        state.purge_cache();
        assert!(state.cache.lock().expect("lock cache").entries.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parse_forgejo_issue_response_handles_prs_sanitization_and_origin_validation() {
        let base = "https://forgejo.example.test";
        let ts = "2026-12-16T01:00:00Z".to_string();

        // Standard issue with control chars and >200 char title
        let long_title = format!("Fix\r\n\t\x07 {}", "a".repeat(250));
        let issue_json = serde_json::json!({
            "title": long_title,
            "state": "OPEN",
            "html_url": "https://forgejo.example.test/org/repo/issues/39"
        })
        .to_string();
        let parsed = parse_forgejo_issue_response(
            issue_json.as_bytes(),
            "org/repo#39",
            39,
            base,
            ts.clone(),
        )
        .expect("parse issue");
        assert_eq!(parsed.forgejo_ref, "org/repo#39");
        assert_eq!(parsed.number, 39);
        assert_eq!(parsed.state, "open");
        assert!(!parsed.is_pr);
        assert!(!parsed.merged);
        assert_eq!(parsed.title.chars().count(), MAX_TITLE_CHARS);
        assert!(!parsed.title.chars().any(char::is_control));

        // Merged PR
        let merged_pr_json = serde_json::json!({
            "title": "Add Forgejo badges",
            "state": "closed",
            "html_url": "https://forgejo.example.test/org/repo/pulls/121",
            "pull_request": { "merged": true }
        })
        .to_string();
        let pr = parse_forgejo_issue_response(
            merged_pr_json.as_bytes(),
            "org/repo#121",
            121,
            base,
            ts.clone(),
        )
        .expect("parse merged pr");
        assert!(pr.is_pr);
        assert!(pr.merged);

        // Open PR
        let open_pr_json = serde_json::json!({
            "title": "WIP PR",
            "state": "open",
            "html_url": "https://forgejo.example.test/org/repo/pulls/122",
            "pull_request": { "merged": false }
        })
        .to_string();
        let open_pr = parse_forgejo_issue_response(
            open_pr_json.as_bytes(),
            "org/repo#122",
            122,
            base,
            ts.clone(),
        )
        .expect("parse open pr");
        assert!(open_pr.is_pr);
        assert!(!open_pr.merged);

        // Cross-origin html_url must fail closed
        let evil_origin_json = serde_json::json!({
            "title": "Spoof",
            "state": "open",
            "html_url": "https://evil.example.test/org/repo/issues/39"
        })
        .to_string();
        assert!(parse_forgejo_issue_response(
            evil_origin_json.as_bytes(),
            "org/repo#39",
            39,
            base,
            ts.clone(),
        )
        .is_err());

        // Userinfo in html_url must fail closed
        let userinfo_json = serde_json::json!({
            "title": "Spoof",
            "state": "open",
            "html_url": "https://user@forgejo.example.test/org/repo/issues/39"
        })
        .to_string();
        assert!(parse_forgejo_issue_response(
            userinfo_json.as_bytes(),
            "org/repo#39",
            39,
            base,
            ts.clone(),
        )
        .is_err());

        // Non-HTTP scheme in html_url must fail closed
        let js_json = serde_json::json!({
            "title": "XSS",
            "state": "open",
            "html_url": "javascript:alert(1)"
        })
        .to_string();
        assert!(parse_forgejo_issue_response(
            js_json.as_bytes(),
            "org/repo#39",
            39,
            base,
            ts,
        )
        .is_err());
    }

    #[test]
    fn build_issue_api_url_uses_path_segments_safely() {
        let root_url =
            build_issue_api_url("https://forgejo.example.test", "senju", "desk", "39")
                .expect("root api url");
        assert_eq!(
            root_url.as_str(),
            "https://forgejo.example.test/api/v1/repos/senju/desk/issues/39"
        );

        let subpath_url =
            build_issue_api_url("https://forgejo.example.test/git", "senju", "desk", "39")
                .expect("subpath api url");
        assert_eq!(
            subpath_url.as_str(),
            "https://forgejo.example.test/git/api/v1/repos/senju/desk/issues/39"
        );
    }
}
