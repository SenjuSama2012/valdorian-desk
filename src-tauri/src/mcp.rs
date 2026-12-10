use std::collections::{HashMap, VecDeque};
use std::fs::OpenOptions;
use std::io::Write;
use std::net::{IpAddr, Ipv4Addr, TcpListener};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::Response;
use axum::routing::post;
use focus_core::Store;
use rand::RngCore;
use serde::Deserialize;
use serde::Serialize;
use serde_json::{Map, Value, json};
use subtle::ConstantTimeEq;
use tauri::{AppHandle, Emitter, Manager};

const PROTOCOL: &str = "2025-03-26";
const PROPOSAL_TTL: Duration = Duration::from_secs(10 * 60);
const PAIRING_TTL: Duration = Duration::from_secs(300);
const PAIRING_MAX_FAILURES: u8 = 3;
const PAIRING_BODY_LIMIT: usize = 1024;
const BODY_LIMIT: usize = 1024 * 1024;
const STORE_CHANGED: &str = "desk://store-changed";
const APPROVAL_REQUESTED: &str = "desk://mcp-approval-requested";
pub(crate) const LISTENER_ERROR_EVENT: &str = "desk://mcp-listener-error";
const NO_HERMES: &str = "Hermes is not configured, so the calendar dispatch was not sent.";

pub(crate) fn bind_addresses(netbird_bind_ip: Option<&str>) -> Result<Vec<IpAddr>, String> {
    let mut addresses = vec![IpAddr::V4(Ipv4Addr::LOCALHOST)];
    let Some(text) = netbird_bind_ip
        .map(str::trim)
        .filter(|text| !text.is_empty())
    else {
        return Ok(addresses);
    };
    if text == "0.0.0.0" || text == "::" || text == "[::]" {
        return Err("Refusing to bind every interface.".to_string());
    }
    let Ok(ip) = text.parse::<IpAddr>() else {
        return Err("Mesh VPN bind address must be inside the RFC 6598 range (Tailscale / NetBird).".to_string());
    };
    match ip {
        IpAddr::V4(addr) if is_netbird_cgnat(addr) => addresses.push(ip),
        _ => return Err("Mesh VPN bind address must be inside the RFC 6598 range (Tailscale / NetBird).".to_string()),
    }
    Ok(addresses)
}

fn is_netbird_cgnat(addr: Ipv4Addr) -> bool {
    let [first, second, _, _] = addr.octets();
    first == 100 && (64..128).contains(&second)
}

pub(crate) fn parse_cgnat_ips_from_ip_output(output: &str) -> Vec<String> {
    let mut found = Vec::new();
    for line in output.lines() {
        let mut tokens = line.split_whitespace();
        while let Some(token) = tokens.next() {
            if token == "inet"
                && let Some(cidr) = tokens.next()
                && let Some(ip_str) = cidr.split('/').next()
                && let Ok(ip) = ip_str.parse::<Ipv4Addr>()
                && is_netbird_cgnat(ip)
            {
                let value = ip.to_string();
                if !found.contains(&value) {
                    found.push(value);
                }
            }
        }
    }
    found
}

pub(crate) fn detect_local_mesh_ips() -> Vec<String> {
    #[cfg(target_os = "linux")]
    {
        if let Ok(out) = std::process::Command::new("ip")
            .args(["-4", "-o", "addr", "show"])
            .output()
            && out.status.success()
        {
            let text = String::from_utf8_lossy(&out.stdout);
            return parse_cgnat_ips_from_ip_output(&text);
        }
    }
    Vec::new()
}

pub(crate) fn token_is_valid(text: &str) -> bool {
    text.len() == 64
        && text
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
}

pub(crate) fn bearer_matches(expected: &str, presented: &str) -> bool {
    let expected = expected.as_bytes();
    let presented = presented.as_bytes();
    if expected.len() != presented.len() {
        return false;
    }
    expected.ct_eq(presented).into()
}

pub(crate) fn origin_allowed(origin: Option<&str>) -> bool {
    let Some(origin) = origin.map(str::trim).filter(|text| !text.is_empty()) else {
        return true;
    };
    let Ok(url) = url::Url::parse(origin) else {
        return false;
    };
    (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
        || url.host_str() == Some("127.0.0.1")
}

pub(crate) fn proposal_expired(created: SystemTime, now: SystemTime) -> bool {
    match now.duration_since(created) {
        Ok(elapsed) => elapsed >= PROPOSAL_TTL,
        Err(_) => false,
    }
}

pub(crate) fn proposal_phase(
    created: SystemTime,
    now: SystemTime,
    decided: Option<ProposalPhase>,
) -> ProposalPhase {
    if let Some(decided) = decided {
        return decided;
    }
    if proposal_expired(created, now) {
        ProposalPhase::Expired
    } else {
        ProposalPhase::Pending
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ProposalPhase {
    Pending,
    Approving,
    Approved,
    Denied,
    Expired,
    Stale,
}

impl ProposalPhase {
    fn as_str(self) -> &'static str {
        match self {
            Self::Pending | Self::Approving => "pending_approval",
            Self::Approved => "approved",
            Self::Denied => "denied",
            Self::Expired => "expired",
            Self::Stale => "stale",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct VersionSnapshot {
    updated_at: String,
    child_count: i64,
    max_child_updated_at: Option<String>,
}

impl From<focus_core::McpGuard> for VersionSnapshot {
    fn from(guard: focus_core::McpGuard) -> Self {
        Self {
            updated_at: guard.updated_at,
            child_count: guard.child_count,
            max_child_updated_at: guard.max_child_updated_at,
        }
    }
}

fn snapshot_matches(seen: &VersionSnapshot, current: &VersionSnapshot) -> bool {
    seen.updated_at == current.updated_at
        && seen.child_count == current.child_count
        && seen.max_child_updated_at == current.max_child_updated_at
}

pub(crate) fn load_mcp_token(path: &Path) -> Result<String, String> {
    match std::fs::read_to_string(path) {
        Ok(text) => {
            let text = text.trim();
            if token_is_valid(text) {
                Ok(text.to_string())
            } else {
                Err("MCP token file must contain 64 lowercase hex characters.".to_string())
            }
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => create_mcp_token(path),
        Err(err) => Err(format!("MCP token file cannot be read: {err}")),
    }
}

fn create_mcp_token(path: &Path) -> Result<String, String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|err| format!("MCP token directory cannot be created: {err}"))?;
    }
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    let token = hex_encode(&bytes);
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(path)
        .map_err(|err| format!("MCP token file cannot be created: {err}"))?;
    file.write_all(token.as_bytes())
        .map_err(|err| format!("MCP token file cannot be written: {err}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        file.set_permissions(std::fs::Permissions::from_mode(0o600))
            .map_err(|err| format!("MCP token file cannot be kept private: {err}"))?;
    }
    Ok(token)
}

fn default_token_path() -> Result<PathBuf, String> {
    let home = std::env::var("HOME")
        .map_err(|_| "HOME is not set, so the MCP token cannot be read.".to_string())?;
    Ok(PathBuf::from(home).join(".config/valdorian-desk/mcp-token"))
}

pub(crate) fn read_mcp_token_for_copy() -> Result<String, String> {
    let path = default_token_path()?;
    load_mcp_token(&path)
}

pub(crate) fn upsert_hermes_mcp_server(existing: &str, url: &str, token: &str) -> String {
    let entry_lines = [
        "  valdorian-desk:".to_string(),
        format!("    url: \"{url}\""),
        "    headers:".to_string(),
        format!("      Authorization: \"Bearer {token}\""),
    ];

    let lines: Vec<&str> = existing.lines().collect();
    let mcp_idx = lines.iter().position(|line| {
        let trimmed = line.trim_end();
        !line.starts_with(' ')
            && !line.starts_with('\t')
            && (trimmed == "mcp_servers:" || trimmed == "mcp_servers: {}")
    });

    let Some(start) = mcp_idx else {
        let mut out = existing.trim_end().to_string();
        if !out.is_empty() {
            out.push_str("\n\n");
        }
        out.push_str("mcp_servers:\n");
        for line in &entry_lines {
            out.push_str(line);
            out.push('\n');
        }
        return out;
    };

    // Find end of the top-level `mcp_servers:` section.
    let mut section_end = lines.len();
    for (idx, line) in lines.iter().enumerate().skip(start + 1) {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if !line.starts_with(' ') && !line.starts_with('\t') {
            section_end = idx;
            break;
        }
    }

    // Check if `valdorian-desk:` already exists inside `mcp_servers:`.
    let mut existing_entry: Option<(usize, usize)> = None;
    for idx in (start + 1)..section_end {
        let line = lines[idx];
        let indent = line.len() - line.trim_start_matches(' ').len();
        let trimmed = line.trim();
        if indent > 0 && (trimmed == "valdorian-desk:" || trimmed.starts_with("valdorian-desk: ")) {
            let mut end = idx + 1;
            while end < section_end {
                let next = lines[end];
                let next_trimmed = next.trim();
                if next_trimmed.is_empty() || next_trimmed.starts_with('#') {
                    end += 1;
                    continue;
                }
                let next_indent = next.len() - next.trim_start_matches(' ').len();
                if next_indent <= indent {
                    break;
                }
                end += 1;
            }
            existing_entry = Some((idx, end));
            break;
        }
    }

    let mut out_lines: Vec<String> = Vec::with_capacity(lines.len() + entry_lines.len() + 2);
    for (idx, line) in lines.iter().enumerate() {
        if idx == start {
            out_lines.push("mcp_servers:".to_string());
            if existing_entry.is_none() {
                for entry in &entry_lines {
                    out_lines.push(entry.clone());
                }
            }
            continue;
        }
        if let Some((e_start, e_end)) = existing_entry {
            if idx == e_start {
                for entry in &entry_lines {
                    out_lines.push(entry.clone());
                }
                continue;
            }
            if idx > e_start && idx < e_end {
                continue;
            }
        }
        out_lines.push((*line).to_string());
    }

    let mut result = out_lines.join("\n");
    if !result.ends_with('\n') {
        result.push('\n');
    }
    result
}

pub(crate) fn connect_local_hermes_mcp_in(
    hermes_dir: &Path,
    token_path: &Path,
    port: i64,
) -> Result<String, String> {
    if !(1..=65535).contains(&port) {
        return Err("MCP port must be between 1 and 65535.".to_string());
    }
    let dir_meta = std::fs::symlink_metadata(hermes_dir).map_err(|_| {
        "No local Hermes folder (~/.hermes) was found on this computer. Install Hermes locally first, or use the Remote Machine tab."
            .to_string()
    })?;
    if dir_meta.file_type().is_symlink() {
        return Err("Refusing to write inside ~/.hermes because it is a symlink.".to_string());
    }
    if !dir_meta.file_type().is_dir() {
        return Err(
            "No local Hermes folder (~/.hermes) was found on this computer. Install Hermes locally first, or use the Remote Machine tab."
                .to_string(),
        );
    }
    let config_path = hermes_dir.join("config.yaml");
    if let Ok(meta) = std::fs::symlink_metadata(&config_path)
        && meta.file_type().is_symlink()
    {
        return Err("Refusing to write ~/.hermes/config.yaml because it is a symlink.".to_string());
    }
    let existing = match std::fs::read_to_string(&config_path) {
        Ok(text) => text,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(err) => return Err(format!("Could not read ~/.hermes/config.yaml: {err}")),
    };
    let token = load_mcp_token(token_path)?;
    let url = format!("http://127.0.0.1:{port}/mcp");
    let updated = upsert_hermes_mcp_server(&existing, &url, &token);

    let mut rand_bytes = [0u8; 16];
    getrandom::fill(&mut rand_bytes)
        .map_err(|_| "Could not generate random temporary filename.".to_string())?;
    let tmp_path = hermes_dir.join(format!(".config.yaml.valdorian-tmp.{}", hex_encode(&rand_bytes)));
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(&tmp_path)
        .map_err(|err| format!("Could not stage ~/.hermes/config.yaml: {err}"))?;
    file.write_all(updated.as_bytes())
        .map_err(|err| format!("Could not write ~/.hermes/config.yaml: {err}"))?;
    file.sync_all()
        .map_err(|err| format!("Could not flush ~/.hermes/config.yaml: {err}"))?;
    drop(file);

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o600))
            .map_err(|err| format!("Could not lock down ~/.hermes/config.yaml permissions: {err}"))?;
    }
    std::fs::rename(&tmp_path, &config_path).map_err(|err| {
        let _ = std::fs::remove_file(&tmp_path);
        format!("Could not update ~/.hermes/config.yaml: {err}")
    })?;

    Ok(format!(
        "Connected local Hermes (~/.hermes/config.yaml) to {url}. Reload or restart Hermes, then run Step 3 to test."
    ))
}

pub(crate) fn connect_local_hermes_mcp(port: i64) -> Result<String, String> {
    let hermes_dir = crate::hermes::hermes_home()?;
    let token_path = default_token_path()?;
    connect_local_hermes_mcp_in(&hermes_dir, &token_path, port)
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0x0f) as usize] as char);
    }
    out
}

fn fresh_id(existing: &HashMap<String, Proposal>) -> String {
    for _ in 0..8 {
        let mut bytes = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut bytes);
        let id = hex_encode(&bytes);
        if !existing.contains_key(&id) {
            return id;
        }
    }
    let mut bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut bytes);
    format!("{}{}", hex_encode(&bytes), existing.len())
}

#[derive(Clone)]
struct ProposalDraft {
    tool: String,
    summary: String,
    args_json: String,
    domain: String,
    kind: String,
    target_id: i64,
    snapshot: VersionSnapshot,
}

#[derive(Clone)]
struct Proposal {
    id: String,
    tool: String,
    summary: String,
    args_json: String,
    domain: String,
    kind: String,
    target_id: i64,
    created: SystemTime,
    snapshot: VersionSnapshot,
    phase: ProposalPhase,
}

pub(crate) struct ProposalQueue {
    order: VecDeque<String>,
    by_id: HashMap<String, Proposal>,
}

impl ProposalQueue {
    pub(crate) fn new() -> Self {
        Self {
            order: VecDeque::new(),
            by_id: HashMap::new(),
        }
    }

    fn push(&mut self, draft: ProposalDraft, created: SystemTime) -> String {
        let id = fresh_id(&self.by_id);
        self.order.push_back(id.clone());
        self.by_id.insert(
            id.clone(),
            Proposal {
                id: id.clone(),
                tool: draft.tool,
                summary: draft.summary,
                args_json: draft.args_json,
                domain: draft.domain,
                kind: draft.kind,
                target_id: draft.target_id,
                created,
                snapshot: draft.snapshot,
                phase: ProposalPhase::Pending,
            },
        );
        id
    }

    fn expire(&mut self, now: SystemTime) {
        for proposal in self.by_id.values_mut() {
            if proposal.phase == ProposalPhase::Pending {
                proposal.phase = proposal_phase(proposal.created, now, None);
            }
        }
    }

    fn begin(&mut self, id: &str, now: SystemTime) -> Result<Proposal, String> {
        self.expire(now);
        let Some(proposal) = self.by_id.get_mut(id) else {
            return Err("No proposal with that id.".to_string());
        };
        match proposal.phase {
            ProposalPhase::Pending => {
                proposal.phase = ProposalPhase::Approving;
                Ok(proposal.clone())
            }
            ProposalPhase::Approving => Err("That proposal is already being decided.".to_string()),
            ProposalPhase::Approved => Err("That proposal was already approved.".to_string()),
            ProposalPhase::Denied => Err("That proposal was already denied.".to_string()),
            ProposalPhase::Expired => Err("That proposal expired.".to_string()),
            ProposalPhase::Stale => Err("That proposal is stale.".to_string()),
        }
    }

    fn finish(&mut self, id: &str, phase: ProposalPhase) -> Result<(), String> {
        let Some(proposal) = self.by_id.get_mut(id) else {
            return Err("No proposal with that id.".to_string());
        };
        proposal.phase = phase;
        Ok(())
    }

    fn status_json(&mut self, id: &str, now: SystemTime) -> Value {
        self.expire(now);
        match self.by_id.get(id) {
            None => json!({"status": "not_found", "proposal_id": id}),
            Some(proposal) => json!({
                "status": proposal.phase.as_str(),
                "proposal_id": proposal.id,
                "summary": proposal.summary,
            }),
        }
    }

    #[cfg(test)]
    fn pending_ids(&mut self, now: SystemTime) -> Vec<String> {
        self.expire(now);
        let mut ids = Vec::new();
        for id in &self.order {
            if self
                .by_id
                .get(id)
                .is_some_and(|proposal| proposal.phase == ProposalPhase::Pending)
            {
                ids.push(id.clone());
            }
        }
        ids
    }
}

struct StoreChange {
    domain: String,
    action: String,
    ids: Vec<i64>,
    updated_at: String,
}

impl StoreChange {
    fn to_json(&self) -> Value {
        json!({
            "domain": self.domain,
            "action": self.action,
            "ids": self.ids,
            "updated_at": self.updated_at,
        })
    }
}

enum ConfirmFail {
    Stale,
    Message(String),
}

trait DeskEvents: Send + Sync {
    fn emit(&self, name: &str, payload: &Value);
}

struct AppEvents(AppHandle);

impl DeskEvents for AppEvents {
    fn emit(&self, name: &str, payload: &Value) {
        if let Err(err) = self.0.emit(name, payload.clone()) {
            eprintln!("MCP event {name} was not delivered: {err}");
        }
    }
}

enum DeskHandle {
    #[cfg(test)]
    Memory {
        store: Arc<Mutex<Store>>,
        queue: Arc<Mutex<ProposalQueue>>,
        lock: Arc<crate::auth::AppLockState>,
    },
    Host(AppHandle),
}

impl DeskHandle {
    fn is_locked(&self) -> bool {
        match self {
            #[cfg(test)]
            Self::Memory { lock, .. } => lock.is_locked(),
            Self::Host(app) => app.state::<crate::HostState>().is_locked(),
        }
    }

    fn with_store<T>(&self, f: impl FnOnce(&Store) -> T) -> Result<T, String> {
        match self {
            #[cfg(test)]
            Self::Memory { store, lock, .. } => {
                lock.require_unlocked()?;
                let guard = store.lock().map_err(|err| err.to_string())?;
                Ok(f(&guard))
            }
            Self::Host(app) => {
                let host = app.state::<crate::HostState>();
                host.require_unlocked()?;
                host.lock_store(f)
            }
        }
    }

    fn with_queue<T>(
        &self,
        f: impl FnOnce(&mut ProposalQueue) -> Result<T, String>,
    ) -> Result<T, String> {
        match self {
            #[cfg(test)]
            Self::Memory { queue, .. } => {
                let mut guard = queue.lock().map_err(|err| err.to_string())?;
                f(&mut guard)
            }
            Self::Host(app) => {
                let state = app.state::<crate::HostState>();
                let mut guard = state.proposals().lock().map_err(|err| err.to_string())?;
                f(&mut guard)
            }
        }
    }

    fn app_handle(&self) -> Option<&AppHandle> {
        match self {
            Self::Host(app) => Some(app),
            #[cfg(test)]
            Self::Memory { .. } => None,
        }
    }
}

struct McpState {
    desk: DeskHandle,
    token: String,
    session_id: String,
    events: Arc<dyn DeskEvents>,
    now: Arc<dyn Fn() -> SystemTime + Send + Sync>,
    pairing: Arc<Mutex<Option<PairingSlot>>>,
}

#[derive(Clone, Debug)]
struct PairingSlot {
    code: String,
    expires_at: SystemTime,
    failed_attempts: u8,
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct PairingCodeResponse {
    pub(crate) code: String,
    pub(crate) expires_in_secs: u64,
}

#[derive(Deserialize)]
struct PairClaimBody {
    code: String,
}

fn generate_six_digit_code() -> String {
    let mut bytes = [0u8; 4];
    rand::thread_rng().fill_bytes(&mut bytes);
    let value = u32::from_le_bytes(bytes) % 1_000_000;
    format!("{value:06}")
}

fn normalize_pairing_code(raw: &str) -> String {
    raw.chars()
        .filter(|ch| ch.is_ascii_digit())
        .collect::<String>()
}

impl McpState {
    fn with_store<T>(&self, f: impl FnOnce(&Store) -> T) -> Result<T, String> {
        self.desk.with_store(f)
    }

    fn with_queue<T>(
        &self,
        f: impl FnOnce(&mut ProposalQueue) -> Result<T, String>,
    ) -> Result<T, String> {
        self.desk.with_queue(f)
    }

    fn propose(&self, name: &str, args: &Value) -> Result<String, String> {
        let draft = self.with_store(|store| prepare_confirm(store, name, args))??;
        let summary = draft.summary.clone();
        let args_json = draft.args_json.clone();
        let now = (self.now)();
        let id = self.with_queue(|queue| Ok(queue.push(draft, now)))?;
        let _ = self.with_store(|store| {
            audit(store, name, &args_json, "pending");
        });
        self.events.emit(
            APPROVAL_REQUESTED,
            &json!({
                "proposalId": id,
                "summary": summary,
                "tool": name,
            }),
        );
        to_text(&proposal_body("pending_approval", &id, &summary))
    }

    fn begin(&self, id: &str) -> Result<Proposal, String> {
        let now = (self.now)();
        self.with_queue(|queue| queue.begin(id, now))
    }

    fn settle(
        &self,
        proposal: &Proposal,
        outcome: Result<StoreChange, ConfirmFail>,
    ) -> Result<Value, String> {
        match outcome {
            Ok(change) => {
                #[allow(irrefutable_let_patterns)]
                if let DeskHandle::Host(app) = &self.desk {
                    if let Some(adler) = app.try_state::<crate::library_adler::LibraryAdlerStore>() {
                        for &id in &change.ids {
                            match change.action.as_str() {
                                "delete_book" => {
                                    let _ = adler.delete_book(id);
                                }
                                "delete_book_note" => {
                                    let _ = adler.prune_mark_meta(&format!("note:{id}"));
                                }
                                "delete_book_highlight" => {
                                    let _ = adler.prune_mark_meta(&format!("highlight:{id}"));
                                }
                                _ => {}
                            }
                        }
                    }
                }
                self.with_queue(|queue| queue.finish(&proposal.id, ProposalPhase::Approved))?;
                self.events.emit(STORE_CHANGED, &change.to_json());
                Ok(proposal_body("approved", &proposal.id, &proposal.summary))
            }
            Err(ConfirmFail::Stale) => {
                self.with_queue(|queue| queue.finish(&proposal.id, ProposalPhase::Stale))?;
                Err("The record changed before it could be approved.".to_string())
            }
            Err(ConfirmFail::Message(message)) => {
                self.with_queue(|queue| queue.finish(&proposal.id, ProposalPhase::Pending))?;
                Err(message)
            }
        }
    }

    async fn approve(
        &self,
        id: &str,
        port: Option<Arc<dyn crate::hermes::HermesPort>>,
    ) -> Result<Value, String> {
        let proposal = self.begin(id)?;
        if proposal.tool == "dispatch_diablo_calendar" {
            return self.approve_diablo(proposal, port).await;
        }
        let outcome = self.with_store(|store| apply_delete(store, &proposal))?;
        if outcome.is_ok() {
            if let Some(app) = self.desk.app_handle() {
                if let Some(host) = app.try_state::<crate::HostState>() {
                    let targets = match proposal.tool.as_str() {
                        "delete_agent" => host.active_runs().cancel_runs_for_agent(proposal.target_id),
                        "delete_room" => host
                            .active_runs()
                            .cancel_runs_for_target(&format!("room:{}", proposal.target_id)),
                        _ => Vec::new(),
                    };
                    if let Some(ref port) = port {
                        for target in targets {
                            let port_clone = Arc::clone(port);
                            tauri::async_runtime::spawn_blocking(move || {
                                port_clone.stop_run(
                                    &target.endpoint,
                                    target.profile.as_deref(),
                                    target.env_path.as_deref(),
                                    &target.run_id,
                                );
                            });
                        }
                    }
                }
            }
        }
        self.settle(&proposal, outcome)
    }

    async fn approve_diablo(
        &self,
        proposal: Proposal,
        port: Option<Arc<dyn crate::hermes::HermesPort>>,
    ) -> Result<Value, String> {
        if let Err(fail) = self.with_store(|store| recheck(store, &proposal))? {
            return self.settle(&proposal, Err(fail));
        }
        match dispatch_diablo_calendar_on_approve(self.desk.app_handle(), port, proposal.target_id)
            .await
        {
            Ok(()) => {
                let updated_at = self
                    .with_store(|store| {
                        audit(store, &proposal.tool, &proposal.args_json, "approved");
                        stamp(store, &proposal.kind, proposal.target_id)
                    })
                    .unwrap_or_default();
                self.settle(
                    &proposal,
                    Ok(StoreChange {
                        domain: proposal.domain.clone(),
                        action: proposal.tool.clone(),
                        ids: vec![proposal.target_id],
                        updated_at,
                    }),
                )
            }
            Err(err) => self.settle(&proposal, Err(ConfirmFail::Message(err))),
        }
    }

    fn deny(&self, id: &str) -> Result<Value, String> {
        let proposal = self.begin(id)?;
        let _ = self.with_store(|store| {
            audit(store, &proposal.tool, &proposal.args_json, "denied");
        });
        self.with_queue(|queue| queue.finish(&proposal.id, ProposalPhase::Denied))?;
        Ok(proposal_body("denied", &proposal.id, &proposal.summary))
    }
}

fn proposal_body(status: &str, id: &str, summary: &str) -> Value {
    json!({
        "status": status,
        "proposal_id": id,
        "summary": summary,
    })
}

/// Runs a queued calendar dispatch. Without a Hermes port, nothing is sent.
pub(crate) async fn dispatch_diablo_calendar_on_approve(
    app: Option<&AppHandle>,
    port: Option<Arc<dyn crate::hermes::HermesPort>>,
    card_id: i64,
) -> Result<(), String> {
    let Some(port) = port else {
        return Err(NO_HERMES.to_string());
    };
    let Some(app) = app else {
        return Err("Calendar dispatch runs inside the desk host.".to_string());
    };
    let state = app.state::<crate::HostState>();
    crate::coordinator::confirm_diablo_card(&state, Some(port), card_id).await?;
    Ok(())
}

pub(crate) async fn approve_from_app(
    app: AppHandle,
    port: Option<Arc<dyn crate::hermes::HermesPort>>,
    proposal_id: String,
) -> Result<Value, String> {
    let state = McpState {
        desk: DeskHandle::Host(app.clone()),
        token: String::new(),
        session_id: String::new(),
        events: Arc::new(AppEvents(app)),
        now: Arc::new(SystemTime::now),
        pairing: Arc::new(Mutex::new(None)),
    };
    state.approve(&proposal_id, port).await
}

pub(crate) fn deny_from_app(app: &AppHandle, proposal_id: &str) -> Result<Value, String> {
    let state = McpState {
        desk: DeskHandle::Host(app.clone()),
        token: String::new(),
        session_id: String::new(),
        events: Arc::new(AppEvents(app.clone())),
        now: Arc::new(SystemTime::now),
        pairing: Arc::new(Mutex::new(None)),
    };
    state.deny(proposal_id)
}

pub(crate) fn emit_listener_error(app: &AppHandle, err: &str) {
    if let Some(runtime) = app.try_state::<McpRuntime>() {
        runtime.remember_error(err);
    }
    if let Err(emit_err) = app.emit(LISTENER_ERROR_EVENT, err.to_string()) {
        eprintln!("MCP listener error was not delivered: {emit_err}");
    }
}

struct PreparedListener {
    addresses: Vec<IpAddr>,
    port: u16,
    router: Router,
}

fn prepare_listener(app: &AppHandle) -> Result<PreparedListener, String> {
    let token = load_mcp_token(&default_token_path()?)?;
    // Read only non-secret listener bind settings (port + mesh bind IP) so the embedded MCP
    // server binds cleanly even when Local App Lock starts locked. All MCP tool requests and
    // pairing claims remain strictly blocked with 423 Locked while App Lock is active.
    let settings = app
        .state::<crate::HostState>()
        .with_store_bypass_lock(|store| store.desk_settings())?;
    let addresses = bind_addresses(settings.netbird_bind_ip.as_deref())?;
    let port = tcp_port(settings.mcp_port)?;
    let pairing = app.state::<McpRuntime>().pairing_slot();
    let state = Arc::new(McpState {
        desk: DeskHandle::Host(app.clone()),
        token,
        session_id: fresh_id(&HashMap::new()),
        events: Arc::new(AppEvents(app.clone())),
        now: Arc::new(SystemTime::now),
        pairing,
    });
    Ok(PreparedListener {
        addresses,
        port,
        router: mcp_router(state),
    })
}

pub(crate) fn start(app: &AppHandle) -> Result<(), String> {
    let prepared = prepare_listener(app)?;
    let tasks = serve_sockets(
        McpSockets::bind(&prepared.addresses, prepared.port)?,
        prepared.router,
    )?;
    let runtime = app.state::<McpRuntime>();
    runtime.store_tasks(tasks);
    runtime.clear_error();
    Ok(())
}

/// Stops the running MCP listener, then binds again from the saved desk settings.
pub(crate) async fn rebind(app: &AppHandle) -> Result<(), String> {
    let prepared = match prepare_listener(app) {
        Ok(prepared) => prepared,
        Err(err) => {
            emit_listener_error(app, &err);
            return Err(err);
        }
    };
    let runtime = app.state::<McpRuntime>();
    let running = runtime.take_tasks();
    match rebind_sockets(running, &prepared.addresses, prepared.port, prepared.router).await {
        Ok(tasks) => {
            runtime.store_tasks(tasks);
            runtime.clear_error();
            Ok(())
        }
        Err(err) => {
            emit_listener_error(app, &err);
            Err(err)
        }
    }
}

fn tcp_port(port: i64) -> Result<u16, String> {
    match u16::try_from(port) {
        Ok(port) if port != 0 => Ok(port),
        _ => Err("MCP port must be from 1 to 65535.".to_string()),
    }
}

fn bind_tcp(addresses: &[IpAddr], port: u16) -> Result<Vec<TcpListener>, String> {
    let mut listeners = Vec::with_capacity(addresses.len());
    for address in addresses {
        match TcpListener::bind((*address, port)) {
            Ok(listener) => listeners.push(listener),
            Err(err) if err.kind() == std::io::ErrorKind::AddrInUse => {
                return Err(format!("MCP port {port} is already in use on {address}."));
            }
            Err(err) => {
                return Err(format!("MCP could not bind {address}:{port}: {err}"));
            }
        }
    }
    Ok(listeners)
}

struct McpSockets {
    listeners: Vec<TcpListener>,
}

impl McpSockets {
    fn bind(addresses: &[IpAddr], port: u16) -> Result<Self, String> {
        Ok(Self {
            listeners: bind_tcp(addresses, port)?,
        })
    }
}

struct McpTasks {
    tasks: Vec<tauri::async_runtime::JoinHandle<()>>,
}

impl Default for McpTasks {
    fn default() -> Self {
        Self { tasks: Vec::new() }
    }
}

impl McpTasks {
    async fn stop(self) {
        for task in &self.tasks {
            task.abort();
        }
        for task in self.tasks {
            let _ = task.await;
        }
    }
}

/// Owns the MCP accept loops so a settings save can stop them and bind again.
pub(crate) struct McpRuntime {
    tasks: Mutex<McpTasks>,
    last_error: Mutex<Option<String>>,
    pairing: Arc<Mutex<Option<PairingSlot>>>,
}

impl McpRuntime {
    pub(crate) fn new() -> Self {
        Self {
            tasks: Mutex::new(McpTasks::default()),
            last_error: Mutex::new(None),
            pairing: Arc::new(Mutex::new(None)),
        }
    }

    fn pairing_slot(&self) -> Arc<Mutex<Option<PairingSlot>>> {
        Arc::clone(&self.pairing)
    }

    pub(crate) fn issue_pairing_code(&self) -> PairingCodeResponse {
        let code = generate_six_digit_code();
        let expires_at = SystemTime::now() + PAIRING_TTL;
        let mut guard = self.pairing.lock().unwrap_or_else(|err| err.into_inner());
        *guard = Some(PairingSlot {
            code: code.clone(),
            expires_at,
            failed_attempts: 0,
        });
        PairingCodeResponse {
            code,
            expires_in_secs: PAIRING_TTL.as_secs(),
        }
    }

    pub(crate) fn is_running(&self) -> bool {
        let guard = self.tasks.lock().unwrap_or_else(|err| err.into_inner());
        !guard.tasks.is_empty()
    }

    fn take_tasks(&self) -> McpTasks {
        let mut guard = self.tasks.lock().unwrap_or_else(|err| err.into_inner());
        std::mem::take(&mut *guard)
    }

    fn store_tasks(&self, tasks: McpTasks) {
        let mut guard = self.tasks.lock().unwrap_or_else(|err| err.into_inner());
        let previous = std::mem::replace(&mut *guard, tasks);
        for task in &previous.tasks {
            task.abort();
        }
    }

    pub(crate) fn remember_error(&self, err: &str) {
        let mut guard = self
            .last_error
            .lock()
            .unwrap_or_else(|err| err.into_inner());
        *guard = Some(err.to_string());
    }

    pub(crate) fn peek_error(&self) -> Option<String> {
        self.last_error
            .lock()
            .unwrap_or_else(|err| err.into_inner())
            .clone()
    }

    fn clear_error(&self) {
        let mut guard = self
            .last_error
            .lock()
            .unwrap_or_else(|err| err.into_inner());
        *guard = None;
    }
}

fn serve_sockets(sockets: McpSockets, router: Router) -> Result<McpTasks, String> {
    let mut listeners = Vec::with_capacity(sockets.listeners.len());
    for listener in sockets.listeners {
        listener
            .set_nonblocking(true)
            .map_err(|err| format!("MCP listener could not be made nonblocking: {err}"))?;
        listeners.push(listener);
    }
    let mut tasks = Vec::with_capacity(listeners.len());
    for listener in listeners {
        let router = router.clone();
        tasks.push(tauri::async_runtime::spawn(async move {
            let tokio_listener = match tokio::net::TcpListener::from_std(listener) {
                Ok(listener) => listener,
                Err(err) => {
                    eprintln!("MCP listener failed to start: {err}");
                    return;
                }
            };
            if let Err(err) = axum::serve(tokio_listener, router).await {
                eprintln!("MCP listener stopped: {err}");
            }
        }));
    }
    Ok(McpTasks { tasks })
}

async fn rebind_sockets(
    running: McpTasks,
    addresses: &[IpAddr],
    port: u16,
    router: Router,
) -> Result<McpTasks, String> {
    running.stop().await;
    let sockets = McpSockets::bind(addresses, port)?;
    serve_sockets(sockets, router)
}

fn mcp_router(state: Arc<McpState>) -> Router {
    Router::new()
        .route("/mcp", post(post_mcp).get(get_mcp))
        .route("/mcp/pair", post(post_mcp_pair))
        .layer(DefaultBodyLimit::max(BODY_LIMIT))
        .with_state(state)
}

async fn post_mcp_pair(
    State(state): State<Arc<McpState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    if !origin_headers_allowed(&headers) {
        return json_response(
            StatusCode::FORBIDDEN,
            &json!({"error": "Origin is not allowed."}),
            None,
        );
    }
    if state.desk.is_locked() {
        return json_response(
            StatusCode::LOCKED,
            &json!({"error": "Valdorian Desk is locked. Unlock the app to claim a pairing code."}),
            None,
        );
    }
    if body.len() > PAIRING_BODY_LIMIT {
        return json_response(
            StatusCode::PAYLOAD_TOO_LARGE,
            &json!({"error": "Pairing payload is too large."}),
            None,
        );
    }
    let Ok(parsed) = serde_json::from_slice::<PairClaimBody>(&body) else {
        return json_response(
            StatusCode::BAD_REQUEST,
            &json!({"error": "Expected JSON body {\"code\":\"123456\"}."}),
            None,
        );
    };
    let candidate = normalize_pairing_code(&parsed.code);
    if candidate.len() != 6 {
        return json_response(
            StatusCode::BAD_REQUEST,
            &json!({"error": "Pairing code must be 6 digits."}),
            None,
        );
    }

    let now = (state.now)();
    let mut guard = state.pairing.lock().unwrap_or_else(|err| err.into_inner());
    let Some(slot) = guard.as_mut() else {
        return json_response(
            StatusCode::UNAUTHORIZED,
            &json!({"error": "No active pairing code. Generate a new code in Valdorian Desk."}),
            None,
        );
    };
    if now >= slot.expires_at {
        *guard = None;
        return json_response(
            StatusCode::UNAUTHORIZED,
            &json!({"error": "Pairing code expired. Generate a new code in Valdorian Desk."}),
            None,
        );
    }
    if bearer_matches(&slot.code, &candidate) {
        *guard = None;
        drop(guard);
        let payload = json!({ "token": state.token });
        let bytes = serde_json::to_vec(&payload).unwrap_or_else(|_| b"{}".to_vec());
        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::CACHE_CONTROL, "no-store")
            .body(Body::from(bytes))
            .unwrap_or_else(|_| Response::new(Body::from("{}")));
    }

    slot.failed_attempts = slot.failed_attempts.saturating_add(1);
    let locked_out = slot.failed_attempts >= PAIRING_MAX_FAILURES;
    if locked_out {
        *guard = None;
    }
    json_response(
        StatusCode::UNAUTHORIZED,
        &json!({
            "error": if locked_out {
                "Too many failed attempts. Pairing code cancelled; generate a new code."
            } else {
                "Invalid pairing code."
            }
        }),
        None,
    )
}

async fn post_mcp(State(state): State<Arc<McpState>>, headers: HeaderMap, body: Bytes) -> Response {
    if let Some(response) = reject_transport(&state, &headers) {
        return response;
    }
    let state = Arc::clone(&state);
    match tauri::async_runtime::spawn_blocking(move || handle_post(&state, &headers, &body)).await {
        Ok(response) => response,
        Err(err) => json_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            &rpc_error(None, -32603, err.to_string()),
            None,
        ),
    }
}

async fn get_mcp(State(state): State<Arc<McpState>>, headers: HeaderMap) -> Response {
    if let Some(response) = reject_transport(&state, &headers) {
        return response;
    }
    Response::builder()
        .status(StatusCode::METHOD_NOT_ALLOWED)
        .header(header::ALLOW, "POST")
        .body(Body::empty())
        .unwrap_or_else(|_| Response::new(Body::empty()))
}

fn reject_transport(state: &McpState, headers: &HeaderMap) -> Option<Response> {
    if !origin_headers_allowed(headers) {
        return Some(json_response(
            StatusCode::FORBIDDEN,
            &rpc_error(None, -32001, "Origin is not allowed.".to_string()),
            None,
        ));
    }
    let Some(presented) = bearer_from(headers) else {
        return Some(json_response(
            StatusCode::UNAUTHORIZED,
            &rpc_error(None, -32001, "Bearer token was rejected.".to_string()),
            None,
        ));
    };
    if !bearer_matches(&state.token, &presented) {
        return Some(json_response(
            StatusCode::UNAUTHORIZED,
            &rpc_error(None, -32001, "Bearer token was rejected.".to_string()),
            None,
        ));
    }
    if state.desk.is_locked() {
        return Some(json_response(
            StatusCode::LOCKED,
            &rpc_error(
                None,
                -32002,
                "Valdorian Desk is locked. Unlock the app to allow MCP access.".to_string(),
            ),
            None,
        ));
    }
    None
}

fn origin_headers_allowed(headers: &HeaderMap) -> bool {
    headers.get_all(header::ORIGIN).iter().all(|value| match value.to_str() {
        Ok(text) => origin_allowed(Some(text)),
        Err(_) => false,
    })
}

fn bearer_from(headers: &HeaderMap) -> Option<String> {
    let value = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let token = value
        .strip_prefix("Bearer ")
        .or_else(|| value.strip_prefix("bearer "))?;
    Some(token.trim().to_string())
}

fn session_status(state: &McpState, headers: &HeaderMap) -> Option<StatusCode> {
    let Some(raw) = headers.get("mcp-session-id") else {
        return Some(StatusCode::BAD_REQUEST);
    };
    let Ok(presented) = raw.to_str() else {
        return Some(StatusCode::BAD_REQUEST);
    };
    let trimmed = presented.trim();
    if trimmed.is_empty() {
        return Some(StatusCode::BAD_REQUEST);
    }
    if bearer_matches(&state.session_id, trimmed) {
        None
    } else {
        Some(StatusCode::NOT_FOUND)
    }
}

fn protocol_ok(headers: &HeaderMap) -> bool {
    match headers
        .get("mcp-protocol-version")
        .and_then(|value| value.to_str().ok())
    {
        None => true,
        Some(version) => version.trim() == PROTOCOL,
    }
}

#[derive(Deserialize)]
struct RpcIn {
    jsonrpc: Option<String>,
    id: Option<Value>,
    method: Option<String>,
    #[serde(default)]
    params: Value,
}

fn handle_post(state: &McpState, headers: &HeaderMap, body: &[u8]) -> Response {
    let parsed = match serde_json::from_slice::<Value>(body) {
        Ok(value) => value,
        Err(_) => {
            return json_response(
                StatusCode::BAD_REQUEST,
                &rpc_error(None, -32700, "Parse error.".to_string()),
                None,
            );
        }
    };
    if parsed.is_array() {
        return json_response(
            StatusCode::BAD_REQUEST,
            &rpc_error(
                None,
                -32600,
                "JSON-RPC batches are not supported.".to_string(),
            ),
            None,
        );
    }
    let request: RpcIn = match serde_json::from_value(parsed) {
        Ok(request) => request,
        Err(_) => {
            return json_response(
                StatusCode::BAD_REQUEST,
                &rpc_error(None, -32600, "Invalid request.".to_string()),
                None,
            );
        }
    };
    if request.jsonrpc.as_deref() != Some("2.0") {
        return json_response(
            StatusCode::BAD_REQUEST,
            &rpc_error(request.id.clone(), -32600, "Invalid request.".to_string()),
            None,
        );
    }
    let Some(method) = request.method.clone() else {
        return json_response(
            StatusCode::BAD_REQUEST,
            &rpc_error(request.id.clone(), -32600, "Invalid request.".to_string()),
            None,
        );
    };
    let notification = match request.id {
        None | Some(Value::Null) => true,
        Some(_) => false,
    };
    if method != "initialize" {
        if let Some(status) = session_status(state, headers) {
            return json_response(
                status,
                &rpc_error(
                    request.id.clone(),
                    -32001,
                    "MCP session was rejected.".to_string(),
                ),
                None,
            );
        }
        if !protocol_ok(headers) {
            return json_response(
                StatusCode::BAD_REQUEST,
                &rpc_error(
                    request.id.clone(),
                    -32001,
                    "Unsupported MCP protocol version.".to_string(),
                ),
                None,
            );
        }
    }
    if notification {
        return empty(StatusCode::ACCEPTED);
    }
    let id = request.id.clone().unwrap_or(Value::Null);
    let params = if request.params.is_null() {
        json!({})
    } else {
        request.params
    };
    let result = match method.as_str() {
        "initialize" => Ok(initialize_result()),
        "tools/list" => Ok(tools_list()),
        "tools/call" => call_tool(state, &params),
        "ping" => Ok(json!({})),
        _ => Err((-32601, format!("Method not found: {method}"))),
    };
    let session = if method == "initialize" {
        Some(state.session_id.as_str())
    } else {
        None
    };
    match result {
        Ok(result) => json_response(StatusCode::OK, &rpc_ok(id, result), session),
        Err((code, message)) => {
            json_response(StatusCode::OK, &rpc_error(Some(id), code, message), session)
        }
    }
}

fn initialize_result() -> Value {
    json!({
        "protocolVersion": PROTOCOL,
        "capabilities": {"tools": {"listChanged": false}},
        "serverInfo": {"name": "valdorian-desk", "version": "0.1.0"},
    })
}

fn tools_list() -> Value {
    let tools = catalog()
        .into_iter()
        .map(|tool| {
            json!({
                "name": tool.name,
                "description": tool.description,
                "inputSchema": tool.schema,
            })
        })
        .collect::<Vec<_>>();
    json!({"tools": tools})
}

fn call_tool(state: &McpState, params: &Value) -> Result<Value, (i64, String)> {
    let Some(name) = params.get("name").and_then(Value::as_str) else {
        return Err((-32602, "tools/call needs a name.".to_string()));
    };
    let arguments = match params.get("arguments") {
        None | Some(Value::Null) => json!({}),
        Some(value) if value.is_object() => value.clone(),
        Some(_) => return Err((-32602, "Tool arguments must be an object.".to_string())),
    };
    match dispatch(state, name, &arguments) {
        Ok(text) => Ok(tool_content(&text, false)),
        Err(message) => Ok(tool_content(&message, true)),
    }
}

fn tool_content(text: &str, is_error: bool) -> Value {
    json!({
        "content": [{"type": "text", "text": text}],
        "isError": is_error,
    })
}

fn dispatch(state: &McpState, name: &str, args: &Value) -> Result<String, String> {
    let Some(class) = tool_class(name) else {
        return Err(format!("Unknown tool {name}."));
    };
    if class == ToolClass::Confirm {
        return state.propose(name, args);
    }
    if name == "get_proposal_status" {
        let id = req_str(args, "proposal_id")?;
        let now = (state.now)();
        let value = state.with_queue(|queue| Ok(queue.status_json(id, now)))?;
        return to_text(&value);
    }
    let done = state.with_store(|store| perform(store, name, args))??;
    if let Some(change) = done.change {
        state.events.emit(STORE_CHANGED, &change.to_json());
    }
    Ok(done.text)
}

fn rpc_ok(id: Value, result: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": id, "result": result})
}

fn rpc_error(id: Option<Value>, code: i64, message: String) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {"code": code, "message": message},
    })
}

fn json_response(status: StatusCode, value: &Value, session: Option<&str>) -> Response {
    let bytes = serde_json::to_vec(value).unwrap_or_else(|_| b"{}".to_vec());
    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "application/json");
    if let Some(session) = session {
        builder = builder.header("mcp-session-id", session);
    }
    builder
        .body(Body::from(bytes))
        .unwrap_or_else(|_| Response::new(Body::from("{}")))
}

fn empty(status: StatusCode) -> Response {
    Response::builder()
        .status(status)
        .body(Body::from(""))
        .unwrap_or_else(|_| Response::new(Body::from("")))
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ToolClass {
    Read,
    Write,
    Confirm,
}

struct ToolSpec {
    name: &'static str,
    description: &'static str,
    class: ToolClass,
    schema: Value,
}

fn tool_class(name: &str) -> Option<ToolClass> {
    catalog()
        .into_iter()
        .find(|tool| tool.name == name)
        .map(|tool| tool.class)
}

fn schema_int(description: &str) -> Value {
    json!({"type": "integer", "description": description})
}

fn schema_str(description: &str) -> Value {
    json!({"type": "string", "description": description})
}

fn schema_bool(description: &str) -> Value {
    json!({"type": "boolean", "description": description})
}

fn schema_opt_int(description: &str) -> Value {
    json!({"type": ["integer", "null"], "description": description})
}

fn schema_opt_str(description: &str) -> Value {
    json!({"type": ["string", "null"], "description": description})
}

fn spec(
    name: &'static str,
    description: &'static str,
    class: ToolClass,
    properties: &[(&str, Value)],
    required: &[&str],
) -> ToolSpec {
    let mut map = Map::new();
    for (key, value) in properties {
        map.insert((*key).to_string(), value.clone());
    }
    ToolSpec {
        name,
        description,
        class,
        schema: json!({
            "type": "object",
            "properties": map,
            "required": required,
        }),
    }
}

fn catalog() -> Vec<ToolSpec> {
    vec![
        spec(
            "list_board_groups",
            "Lists the board groups.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "list_boards",
            "Lists the boards.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "list_columns",
            "Lists one board's columns.",
            ToolClass::Read,
            &[("board_id", schema_int("Board id."))],
            &["board_id"],
        ),
        spec(
            "list_board_cards",
            "Lists the open cards on a board.",
            ToolClass::Read,
            &[("board_id", schema_int("Board id."))],
            &["board_id"],
        ),
        spec(
            "list_archived_board_cards",
            "Lists the archived cards on a board.",
            ToolClass::Read,
            &[("board_id", schema_int("Board id."))],
            &["board_id"],
        ),
        spec(
            "list_card_events",
            "Lists one card's history, oldest first.",
            ToolClass::Read,
            &[("card_id", schema_int("Card id."))],
            &["card_id"],
        ),
        spec(
            "dated_board_cards",
            "Lists dated Advanced cards for the calendar.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "due_board_cards",
            "Lists cards whose reminder is due.",
            ToolClass::Read,
            &[("now", schema_str("Current timestamp."))],
            &["now"],
        ),
        spec(
            "list_card_diablo_lines",
            "Lists the Diablo lines stored on a card.",
            ToolClass::Read,
            &[("card_id", schema_int("Card id."))],
            &["card_id"],
        ),
        spec(
            "list_calendar_events",
            "Lists calendar notes and tasks.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "list_agents",
            "Lists the desk agents.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "agent_thread",
            "Lists the saved messages with one agent.",
            ToolClass::Read,
            &[("agent_id", schema_int("Agent id."))],
            &["agent_id"],
        ),
        spec("list_rooms", "Lists the rooms.", ToolClass::Read, &[], &[]),
        spec(
            "room",
            "Loads one room.",
            ToolClass::Read,
            &[("id", schema_int("Room id."))],
            &["id"],
        ),
        spec(
            "room_agent_ids",
            "Lists the agents seated in a room.",
            ToolClass::Read,
            &[("room_id", schema_int("Room id."))],
            &["room_id"],
        ),
        spec(
            "room_thread",
            "Lists the messages in a room.",
            ToolClass::Read,
            &[("room_id", schema_int("Room id."))],
            &["room_id"],
        ),
        spec(
            "scoped_messages",
            "Lists the lines on a drawer thread, oldest first.",
            ToolClass::Read,
            &[("thread_id", schema_int("Scoped thread id."))],
            &["thread_id"],
        ),
        spec(
            "desk_settings",
            "Reads the MCP port and optional NetBird bind address.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "get_proposal_status",
            "Reads a confirm-gated proposal. Missing ids are not_found, including after a restart.",
            ToolClass::Read,
            &[("proposal_id", schema_str("Proposal id."))],
            &["proposal_id"],
        ),
        spec(
            "add_board_card",
            "Adds a Simple card with a title and no date.",
            ToolClass::Write,
            &[
                ("board_id", schema_int("Board id.")),
                ("column_id", schema_int("Column id.")),
                ("title", schema_str("Card title.")),
            ],
            &["board_id", "column_id", "title"],
        ),
        spec(
            "update_board_card",
            "Renames a card.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("title", schema_str("New title.")),
            ],
            &["id", "title"],
        ),
        spec(
            "move_board_card",
            "Moves a card to a column and an optional slot.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("column_id", schema_int("Column id.")),
                (
                    "index",
                    schema_opt_int("Open-card slot, or null to append."),
                ),
            ],
            &["id", "column_id"],
        ),
        spec(
            "place_board_card",
            "Moves a card and sets its assignee together. Null assignee clears it.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("column_id", schema_int("Column id.")),
                (
                    "index",
                    schema_opt_int("Open-card slot, or null to append."),
                ),
                (
                    "assignee",
                    schema_opt_str("default, frey, gabiru, or null."),
                ),
            ],
            &["id", "column_id"],
        ),
        spec(
            "set_board_card_date",
            "Sets or clears a card date.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("day", schema_opt_str("YYYY-MM-DD, or null to clear.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_time",
            "Sets or clears a card time.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("at", schema_opt_str("HH:MM, or null to clear.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_description",
            "Sets a card description.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("description", schema_str("Description.")),
            ],
            &["id", "description"],
        ),
        spec(
            "set_board_card_type",
            "Sets a card to simple or advanced.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("card_type", schema_str("simple or advanced.")),
            ],
            &["id", "card_type"],
        ),
        spec(
            "set_board_card_cadence",
            "Sets a daily, weekly, or monthly repeat, or clears it.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("cadence", schema_opt_str("day, week, month, or null.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_assignee",
            "Sets the assignee to default, frey, gabiru, or empty.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                (
                    "assignee",
                    schema_opt_str("default, frey, gabiru, or null."),
                ),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_priority",
            "Sets priority from 1 through 99, or clears it.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("priority", schema_opt_int("1 through 99, or null.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_completed",
            "Completes a card, or advances it when it repeats and has a date.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("completed", schema_bool("True to complete.")),
            ],
            &["id", "completed"],
        ),
        spec(
            "set_board_card_reminder",
            "Sets reminder minutes, or clears the reminder.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                (
                    "minutes",
                    schema_opt_int("Minutes before the card, or null."),
                ),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_diablo_mark",
            "Queues a card for Diablo, or clears that queue.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("marked", schema_bool("True to queue.")),
            ],
            &["id", "marked"],
        ),
        spec(
            "dismiss_board_card_reminder",
            "Marks a reminder as already shown.",
            ToolClass::Write,
            &[("id", schema_int("Card id."))],
            &["id"],
        ),
        spec(
            "archive_board_card",
            "Archives a card.",
            ToolClass::Write,
            &[("id", schema_int("Card id."))],
            &["id"],
        ),
        spec(
            "restore_board_card",
            "Restores an archived card.",
            ToolClass::Write,
            &[("id", schema_int("Card id."))],
            &["id"],
        ),
        spec(
            "add_calendar_event",
            "Adds a calendar note or task.",
            ToolClass::Write,
            &[
                ("day", schema_str("YYYY-MM-DD.")),
                ("kind", schema_str("note or task.")),
                ("text", schema_str("Entry text.")),
                ("at", schema_opt_str("HH:MM, or null.")),
            ],
            &["day", "kind", "text"],
        ),
        spec(
            "update_calendar_event",
            "Updates a calendar note or task.",
            ToolClass::Write,
            &[
                ("id", schema_int("Event id.")),
                ("text", schema_str("Entry text.")),
                ("at", schema_opt_str("HH:MM, or null.")),
            ],
            &["id", "text"],
        ),
        spec(
            "append_room_message",
            "Appends one message in a room.",
            ToolClass::Write,
            &[
                ("room_id", schema_int("Room id.")),
                ("role", schema_str("Message role.")),
                ("speaker", schema_str("Who the line is attributed to.")),
                ("content", schema_str("Message text.")),
            ],
            &["room_id", "role", "speaker", "content"],
        ),
        spec(
            "append_agent_message",
            "Appends one message on an agent thread.",
            ToolClass::Write,
            &[
                ("agent_id", schema_int("Agent id.")),
                ("role", schema_str("Message role.")),
                ("content", schema_str("Message text.")),
            ],
            &["agent_id", "role", "content"],
        ),
        spec(
            "open_scoped_thread",
            "Opens the drawer thread for one scope and one agent, or starts it.",
            ToolClass::Write,
            &[
                (
                    "scope_type",
                    schema_str("card, board, focus, draft, book, calendar, or home."),
                ),
                ("scope_id", schema_str("Item id or global.")),
                ("agent_id", schema_int("Agent id.")),
            ],
            &["scope_type", "scope_id", "agent_id"],
        ),
        spec(
            "append_scoped_message",
            "Adds a line to a drawer thread.",
            ToolClass::Write,
            &[
                ("thread_id", schema_int("Scoped thread id.")),
                ("role", schema_str("Message role.")),
                ("content", schema_str("Message text.")),
            ],
            &["thread_id", "role", "content"],
        ),
        spec(
            "rename_room",
            "Renames a room.",
            ToolClass::Write,
            &[
                ("room_id", schema_int("Room id.")),
                ("name", schema_str("New name.")),
            ],
            &["room_id", "name"],
        ),
        spec(
            "delete_board",
            "Asks to delete a board and its columns and cards.",
            ToolClass::Confirm,
            &[("id", schema_int("Board id."))],
            &["id"],
        ),
        spec(
            "delete_board_group",
            "Asks to move a group's boards onto General and delete the group.",
            ToolClass::Confirm,
            &[("id", schema_int("Group id."))],
            &["id"],
        ),
        spec(
            "delete_column",
            "Asks to delete an empty column when the board would still have one.",
            ToolClass::Confirm,
            &[("id", schema_int("Column id."))],
            &["id"],
        ),
        spec(
            "delete_board_card",
            "Asks to delete a card that is already archived.",
            ToolClass::Confirm,
            &[("id", schema_int("Card id."))],
            &["id"],
        ),
        spec(
            "delete_calendar_event",
            "Asks to delete a calendar note or task.",
            ToolClass::Confirm,
            &[("id", schema_int("Event id."))],
            &["id"],
        ),
        spec(
            "delete_room",
            "Asks to delete a room and its seated agents and messages.",
            ToolClass::Confirm,
            &[("room_id", schema_int("Room id."))],
            &["room_id"],
        ),
        spec(
            "delete_agent",
            "Asks to delete any Desk agent by id.",
            ToolClass::Confirm,
            &[("agent_id", schema_int("Agent id."))],
            &["agent_id"],
        ),
        spec(
            "dispatch_diablo_calendar",
            "Asks to send one marked Advanced card to Diablo. The HTTP call returns pending and does not wait.",
            ToolClass::Confirm,
            &[("id", schema_int("Card id."))],
            &["id"],
        ),
        spec(
            "list_focus_lines",
            "Lists Focus sheet lines in order.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "get_focus_sitting",
            "Returns the Focus sitting note and pinned board card id.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "add_focus_line",
            "Adds a Focus line to the top of the sheet.",
            ToolClass::Write,
            &[("text", schema_str("Focus line text."))],
            &["text"],
        ),
        spec(
            "update_focus_line",
            "Edits the text of one Focus line.",
            ToolClass::Write,
            &[
                ("id", schema_int("Focus line id.")),
                ("text", schema_str("Updated line text.")),
            ],
            &["id", "text"],
        ),
        spec(
            "set_focus_line_done",
            "Marks a Focus line open or done.",
            ToolClass::Write,
            &[
                ("id", schema_int("Focus line id.")),
                ("done", schema_bool("True to mark done.")),
            ],
            &["id", "done"],
        ),
        spec(
            "save_focus_sitting",
            "Saves the Focus sitting note body.",
            ToolClass::Write,
            &[("body", schema_str("Sitting note text."))],
            &["body"],
        ),
        spec(
            "set_focus_pinned_card",
            "Pins or unpins one active board card on the Focus sheet.",
            ToolClass::Write,
            &[("card_id", schema_opt_int("Board card id, or null to unpin."))],
            &[],
        ),
        spec(
            "list_drafts",
            "Lists Lyceum drafts newest first, with optional search query.",
            ToolClass::Read,
            &[("query", schema_str("Optional search filter."))],
            &[],
        ),
        spec(
            "get_draft",
            "Reads one Lyceum draft by id.",
            ToolClass::Read,
            &[("id", schema_int("Draft id."))],
            &["id"],
        ),
        spec(
            "save_draft",
            "Creates or updates a Lyceum draft with optional folder and tags.",
            ToolClass::Write,
            &[
                ("id", schema_opt_int("Optional existing draft id.")),
                ("title", schema_str("Draft title.")),
                ("body", schema_str("Draft markdown body.")),
                ("folder", schema_str("Optional folder name.")),
                (
                    "tags",
                    json!({"type": "array", "items": {"type": "string"}, "description": "Optional tag list."}),
                ),
            ],
            &["title", "body"],
        ),
        spec(
            "delete_draft",
            "Asks to delete a Lyceum draft.",
            ToolClass::Confirm,
            &[("id", schema_int("Draft id."))],
            &["id"],
        ),
        spec(
            "list_books",
            "Lists Library books and metadata (never reads local filesystem bytes).",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "list_book_notes",
            "Lists notes for one Library book.",
            ToolClass::Read,
            &[("book_id", schema_int("Book id."))],
            &["book_id"],
        ),
        spec(
            "list_book_highlights",
            "Lists highlights for one Library book.",
            ToolClass::Read,
            &[("book_id", schema_int("Book id."))],
            &["book_id"],
        ),
        spec(
            "search_library",
            "Searches Library books, notes, and highlights by query.",
            ToolClass::Read,
            &[("query", schema_str("Search text."))],
            &["query"],
        ),
        spec(
            "add_book_note",
            "Adds a note to a Library book.",
            ToolClass::Write,
            &[
                ("book_id", schema_int("Book id.")),
                ("content", schema_str("Note text.")),
                ("location", schema_str("Chapter or page marker.")),
            ],
            &["book_id", "content", "location"],
        ),
        spec(
            "update_book_note",
            "Edits an existing Library note.",
            ToolClass::Write,
            &[
                ("id", schema_int("Note id.")),
                ("content", schema_str("Updated note text.")),
                ("location", schema_str("Chapter or page marker.")),
            ],
            &["id", "content", "location"],
        ),
        spec(
            "add_book_highlight",
            "Adds a highlight to a Library book.",
            ToolClass::Write,
            &[
                ("book_id", schema_int("Book id.")),
                ("text", schema_str("Highlight text.")),
                ("location", schema_str("Chapter or page marker.")),
            ],
            &["book_id", "text", "location"],
        ),
        spec(
            "update_book_highlight",
            "Edits an existing Library highlight.",
            ToolClass::Write,
            &[
                ("id", schema_int("Highlight id.")),
                ("text", schema_str("Updated highlight text.")),
                ("location", schema_str("Chapter or page marker.")),
            ],
            &["id", "text", "location"],
        ),
        spec(
            "delete_book",
            "Asks to delete a Library book and its notes and highlights.",
            ToolClass::Confirm,
            &[("id", schema_int("Book id."))],
            &["id"],
        ),
        spec(
            "delete_book_note",
            "Asks to delete a Library book note.",
            ToolClass::Confirm,
            &[("id", schema_int("Note id."))],
            &["id"],
        ),
        spec(
            "delete_book_highlight",
            "Asks to delete a Library book highlight.",
            ToolClass::Confirm,
            &[("id", schema_int("Highlight id."))],
            &["id"],
        ),
    ]
}

struct WriteDone {
    text: String,
    change: Option<StoreChange>,
}

fn perform(store: &Store, name: &str, args: &Value) -> Result<WriteDone, String> {
    match name {
        "list_board_groups" => finish_read(&store.list_board_groups()?),
        "list_boards" => finish_read(&store.list_boards()?),
        "list_columns" => finish_read(&store.list_columns(req_i64(args, "board_id")?)?),
        "list_board_cards" => finish_read(&store.list_board_cards(req_i64(args, "board_id")?)?),
        "list_archived_board_cards" => {
            finish_read(&store.list_archived_board_cards(req_i64(args, "board_id")?)?)
        }
        "list_card_events" => finish_read(&store.list_card_events(req_i64(args, "card_id")?)?),
        "dated_board_cards" => finish_read(&store.dated_board_cards()?),
        "due_board_cards" => finish_read(&store.due_board_cards(req_str(args, "now")?)?),
        "list_card_diablo_lines" => {
            finish_read(&store.list_card_diablo_lines(req_i64(args, "card_id")?)?)
        }
        "list_calendar_events" => finish_read(&store.list_calendar_events()?),
        "list_agents" => finish_read(&store.list_agents()?),
        "agent_thread" => finish_read(&store.agent_thread(req_i64(args, "agent_id")?)?),
        "list_rooms" => finish_read(&store.list_rooms()?),
        "room" => finish_read(&store.room(req_i64(args, "id")?)?),
        "room_agent_ids" => finish_read(&store.room_agent_ids(req_i64(args, "room_id")?)?),
        "room_thread" => finish_read(&store.room_thread(req_i64(args, "room_id")?)?),
        "scoped_messages" => finish_read(&store.scoped_messages(req_i64(args, "thread_id")?)?),
        "desk_settings" => finish_read(&store.desk_settings()?),
        "add_board_card" => {
            let card = store.add_board_card(
                req_i64(args, "board_id")?,
                req_i64(args, "column_id")?,
                req_str(args, "title")?,
            )?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "update_board_card" => {
            let card = store.update_board_card(req_i64(args, "id")?, req_str(args, "title")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "move_board_card" => {
            let card = store.move_board_card(
                req_i64(args, "id")?,
                req_i64(args, "column_id")?,
                opt_i64(args, "index")?,
            )?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "place_board_card" => {
            let card = store.place_board_card(
                req_i64(args, "id")?,
                req_i64(args, "column_id")?,
                opt_i64(args, "index")?,
                opt_str(args, "assignee")?,
            )?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_date" => {
            let card = store.set_board_card_date(req_i64(args, "id")?, opt_str(args, "day")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_time" => {
            let card = store.set_board_card_time(req_i64(args, "id")?, opt_str(args, "at")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_description" => {
            let card = store
                .set_board_card_description(req_i64(args, "id")?, req_str(args, "description")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_type" => {
            let card =
                store.set_board_card_type(req_i64(args, "id")?, req_str(args, "card_type")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_cadence" => {
            let card =
                store.set_board_card_cadence(req_i64(args, "id")?, opt_str(args, "cadence")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_assignee" => {
            let card =
                store.set_board_card_assignee(req_i64(args, "id")?, opt_str(args, "assignee")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_priority" => {
            let card =
                store.set_board_card_priority(req_i64(args, "id")?, opt_i64(args, "priority")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_completed" => {
            let card = store
                .set_board_card_completed(req_i64(args, "id")?, req_bool(args, "completed")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_reminder" => {
            let card =
                store.set_board_card_reminder(req_i64(args, "id")?, opt_i64(args, "minutes")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_diablo_mark" => {
            let card = store
                .set_board_card_diablo_mark(req_i64(args, "id")?, req_bool(args, "marked")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "dismiss_board_card_reminder" => {
            let card = store.dismiss_board_card_reminder(req_i64(args, "id")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "archive_board_card" => {
            let card = store.archive_board_card(req_i64(args, "id")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "restore_board_card" => {
            let card = store.restore_board_card(req_i64(args, "id")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "add_calendar_event" => {
            let event = store.add_calendar_event(
                req_str(args, "day")?,
                req_str(args, "kind")?,
                req_str(args, "text")?,
                opt_str(args, "at")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "calendar",
                "calendar_event",
                event.id,
                &event,
            )
        }
        "update_calendar_event" => {
            let event = store.update_calendar_event(
                req_i64(args, "id")?,
                req_str(args, "text")?,
                opt_str(args, "at")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "calendar",
                "calendar_event",
                event.id,
                &event,
            )
        }
        "append_room_message" => {
            let room_id = req_i64(args, "room_id")?;
            let lines = store.append_room_message(
                room_id,
                req_str(args, "role")?,
                req_str(args, "speaker")?,
                req_str(args, "content")?,
            )?;
            finish_mutation(store, name, args, "rooms", "room", room_id, &lines)
        }
        "append_agent_message" => {
            let agent_id = req_i64(args, "agent_id")?;
            store.append_agent_message(
                agent_id,
                req_str(args, "role")?,
                req_str(args, "content")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "agents",
                "agent",
                agent_id,
                &json!({"ok": true}),
            )
        }
        "open_scoped_thread" => {
            let thread = store.open_scoped_thread(
                req_str(args, "scope_type")?,
                req_str(args, "scope_id")?,
                req_i64(args, "agent_id")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "scoped",
                "scoped_thread",
                thread.id,
                &thread,
            )
        }
        "append_scoped_message" => {
            let thread_id = req_i64(args, "thread_id")?;
            store.append_scoped_message(
                thread_id,
                req_str(args, "role")?,
                req_str(args, "content")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "scoped",
                "scoped_thread",
                thread_id,
                &json!({"ok": true}),
            )
        }
        "rename_room" => {
            let room = store.rename_room(req_i64(args, "room_id")?, req_str(args, "name")?)?;
            finish_mutation(store, name, args, "rooms", "room", room.id, &room)
        }
        "list_focus_lines" => finish_read(&store.list_focus_lines()?),
        "get_focus_sitting" => finish_read(&store.focus_sitting()?),
        "add_focus_line" => {
            let line = store.add_focus_line(req_str(args, "text")?)?;
            finish_mutation(store, name, args, "focus", "focus_line", line.id, &line)
        }
        "update_focus_line" => {
            let line = store.update_focus_line(req_i64(args, "id")?, req_str(args, "text")?)?;
            finish_mutation(store, name, args, "focus", "focus_line", line.id, &line)
        }
        "set_focus_line_done" => {
            let line = store.set_focus_line_done(req_i64(args, "id")?, req_bool(args, "done")?)?;
            finish_mutation(store, name, args, "focus", "focus_line", line.id, &line)
        }
        "save_focus_sitting" => {
            let sitting = store.save_focus_sitting(req_str(args, "body")?)?;
            finish_mutation(store, name, args, "focus", "focus_sitting", sitting.id, &sitting)
        }
        "set_focus_pinned_card" => {
            let sitting = store.set_focus_pinned_card(opt_i64(args, "card_id")?)?;
            finish_mutation(store, name, args, "focus", "focus_sitting", sitting.id, &sitting)
        }
        "list_drafts" => finish_read(&store.list_drafts(opt_str(args, "query")?)?),
        "get_draft" => finish_read(&store.get_draft(req_i64(args, "id")?)?),
        "save_draft" => {
            let tags = opt_str_list(args, "tags")?;
            let draft = store.save_draft_meta(
                opt_i64(args, "id")?,
                req_str(args, "title")?,
                req_str(args, "body")?,
                opt_str(args, "folder")?.unwrap_or(""),
                &tags,
            )?;
            finish_mutation(store, name, args, "lyceum", "draft", draft.id, &draft)
        }
        "list_books" => finish_read(&store.list_books()?),
        "list_book_notes" => finish_read(&store.list_book_notes(req_i64(args, "book_id")?)?),
        "list_book_highlights" => {
            finish_read(&store.list_book_highlights(req_i64(args, "book_id")?)?)
        }
        "search_library" => finish_read(&store.search_library(req_str(args, "query")?)?),
        "add_book_note" => {
            let note = store.add_book_note(
                req_i64(args, "book_id")?,
                req_str(args, "content")?,
                req_str(args, "location")?,
            )?;
            finish_mutation(store, name, args, "library", "book_note", note.book_id, &note)
        }
        "update_book_note" => {
            let note = store.update_book_note(
                req_i64(args, "id")?,
                req_str(args, "content")?,
                req_str(args, "location")?,
            )?;
            finish_mutation(store, name, args, "library", "book_note", note.book_id, &note)
        }
        "add_book_highlight" => {
            let mark = store.add_book_highlight(
                req_i64(args, "book_id")?,
                req_str(args, "text")?,
                req_str(args, "location")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "library",
                "book_highlight",
                mark.book_id,
                &mark,
            )
        }
        "update_book_highlight" => {
            let mark = store.update_book_highlight(
                req_i64(args, "id")?,
                req_str(args, "text")?,
                req_str(args, "location")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "library",
                "book_highlight",
                mark.book_id,
                &mark,
            )
        }
        other => Err(format!("Unknown tool {other}.")),
    }
}

fn finish_read(value: &impl Serialize) -> Result<WriteDone, String> {
    Ok(WriteDone {
        text: to_text(value)?,
        change: None,
    })
}

fn finish_mutation(
    store: &Store,
    tool: &str,
    args: &Value,
    domain: &str,
    kind: &str,
    id: i64,
    value: &impl Serialize,
) -> Result<WriteDone, String> {
    audit(store, tool, &args_json(args), "ok");
    Ok(WriteDone {
        text: to_text(value)?,
        change: Some(StoreChange {
            domain: domain.to_string(),
            action: tool.to_string(),
            ids: vec![id],
            updated_at: stamp(store, kind, id),
        }),
    })
}

fn prepare_confirm(store: &Store, name: &str, args: &Value) -> Result<ProposalDraft, String> {
    match name {
        "delete_board" => {
            let id = req_i64(args, "id")?;
            let board = store
                .list_boards()?
                .into_iter()
                .find(|board| board.id == id)
                .ok_or_else(|| format!("No board with id {id}"))?;
            guarded(
                store,
                name,
                args,
                "boards",
                "board",
                id,
                format!("Delete board \"{}\".", board.name),
            )
        }
        "delete_board_group" => {
            let id = req_i64(args, "id")?;
            let groups = store.list_board_groups()?;
            let group = groups
                .iter()
                .find(|group| group.id == id)
                .ok_or_else(|| format!("No group with id {id}"))?;
            let home = groups
                .iter()
                .find(|group| group.name == "General")
                .or_else(|| groups.first());
            if home.is_some_and(|home| home.id == id) {
                return Err("General stays so boards have a home.".to_string());
            }
            guarded(
                store,
                name,
                args,
                "boards",
                "board_group",
                id,
                format!("Delete group \"{}\".", group.name),
            )
        }
        "delete_column" => {
            let id = req_i64(args, "id")?;
            let (column, columns) = find_column(store, id)?;
            let open = store.list_board_cards(column.board_id)?;
            let archived = store.list_archived_board_cards(column.board_id)?;
            if open
                .iter()
                .chain(archived.iter())
                .any(|card| card.column_id == id)
            {
                return Err("Move the cards off this column first.".to_string());
            }
            if columns.len() <= 1 {
                return Err("A board keeps at least one column.".to_string());
            }
            guarded(
                store,
                name,
                args,
                "boards",
                "column",
                id,
                format!("Delete column \"{}\".", column.name),
            )
        }
        "delete_board_card" => {
            let id = req_i64(args, "id")?;
            let card = find_card(store, id)?;
            if card.archived_at.is_none() {
                return Err("Archive a card before deleting it.".to_string());
            }
            guarded(
                store,
                name,
                args,
                "boards",
                "board_card",
                id,
                format!("Delete archived card \"{}\".", card.title),
            )
        }
        "delete_calendar_event" => {
            let id = req_i64(args, "id")?;
            let event = store
                .list_calendar_events()?
                .into_iter()
                .find(|event| event.id == id)
                .ok_or_else(|| format!("No calendar entry with id {id}"))?;
            guarded(
                store,
                name,
                args,
                "calendar",
                "calendar_event",
                id,
                format!("Delete calendar entry \"{}\".", event.text),
            )
        }
        "delete_room" => {
            let id = req_i64(args, "room_id")?;
            let room = store.room(id)?;
            guarded(
                store,
                name,
                args,
                "rooms",
                "room",
                id,
                format!("Delete room \"{}\".", room.name),
            )
        }
        "delete_agent" => {
            let id = req_i64(args, "agent_id")?;
            let agent = store
                .list_agents()?
                .into_iter()
                .find(|agent| agent.id == id)
                .ok_or_else(|| format!("No agent with id {id}"))?;
            guarded(
                store,
                name,
                args,
                "agents",
                "agent",
                id,
                format!("Delete agent \"{}\".", agent.name),
            )
        }
        "dispatch_diablo_calendar" => {
            let id = req_i64(args, "id")?;
            let card = find_card(store, id)?;
            store.diablo_calendar_request(id)?;
            guarded(
                store,
                name,
                args,
                "calendar",
                "board_card",
                id,
                format!("Send \"{}\" to Diablo's calendar.", card.title),
            )
        }
        "delete_draft" => {
            let id = req_i64(args, "id")?;
            let draft = store.get_draft(id)?;
            guarded(
                store,
                name,
                args,
                "lyceum",
                "draft",
                id,
                format!("Delete Lyceum draft \"{}\".", draft.title),
            )
        }
        "delete_book" => {
            let id = req_i64(args, "id")?;
            let book = store.get_book(id)?;
            guarded(
                store,
                name,
                args,
                "library",
                "book",
                id,
                format!("Delete Library book \"{}\" and its notes.", book.title),
            )
        }
        "delete_book_note" => {
            let id = req_i64(args, "id")?;
            guarded(
                store,
                name,
                args,
                "library",
                "book_note",
                id,
                format!("Delete Library note #{id}."),
            )
        }
        "delete_book_highlight" => {
            let id = req_i64(args, "id")?;
            guarded(
                store,
                name,
                args,
                "library",
                "book_highlight",
                id,
                format!("Delete Library highlight #{id}."),
            )
        }
        other => Err(format!("Unknown tool {other}.")),
    }
}

fn guarded(
    store: &Store,
    tool: &str,
    args: &Value,
    domain: &str,
    kind: &str,
    id: i64,
    summary: String,
) -> Result<ProposalDraft, String> {
    let guard = store.mcp_guard(focus_core::McpGuardTarget::from_name(kind)?, id)?;
    Ok(ProposalDraft {
        tool: tool.to_string(),
        summary,
        args_json: args_json(args),
        domain: domain.to_string(),
        kind: kind.to_string(),
        target_id: id,
        snapshot: VersionSnapshot::from(guard),
    })
}

fn apply_delete(store: &Store, proposal: &Proposal) -> Result<StoreChange, ConfirmFail> {
    recheck(store, proposal)?;
    let deleted = match proposal.tool.as_str() {
        "delete_board" => store.delete_board(proposal.target_id).map(|_| ()),
        "delete_board_group" => store.delete_board_group(proposal.target_id).map(|_| ()),
        "delete_column" => store.delete_column(proposal.target_id).map(|_| ()),
        "delete_board_card" => store.delete_board_card(proposal.target_id).map(|_| ()),
        "delete_calendar_event" => store.delete_calendar_event(proposal.target_id),
        "delete_room" => store.delete_room(proposal.target_id),
        "delete_agent" => store.delete_agent(proposal.target_id),
        "delete_draft" => store.delete_draft(proposal.target_id),
        "delete_book" => store.delete_book(proposal.target_id),
        "delete_book_note" => store.delete_book_note(proposal.target_id),
        "delete_book_highlight" => store.delete_book_highlight(proposal.target_id),
        other => Err(format!("Cannot approve {other}.")),
    };
    deleted.map_err(ConfirmFail::Message)?;
    audit(store, &proposal.tool, &proposal.args_json, "approved");
    Ok(StoreChange {
        domain: proposal.domain.clone(),
        action: proposal.tool.clone(),
        ids: vec![proposal.target_id],
        updated_at: proposal.snapshot.updated_at.clone(),
    })
}

fn recheck(store: &Store, proposal: &Proposal) -> Result<(), ConfirmFail> {
    let target =
        focus_core::McpGuardTarget::from_name(&proposal.kind).map_err(ConfirmFail::Message)?;
    let guard = match store.mcp_guard(target, proposal.target_id) {
        Ok(guard) => guard,
        Err(err) if err.starts_with("No ") => return Err(ConfirmFail::Stale),
        Err(err) => return Err(ConfirmFail::Message(err)),
    };
    if snapshot_matches(&proposal.snapshot, &VersionSnapshot::from(guard)) {
        Ok(())
    } else {
        Err(ConfirmFail::Stale)
    }
}

fn find_card(store: &Store, id: i64) -> Result<focus_core::BoardCard, String> {
    for board in store.list_boards()? {
        if let Some(card) = store
            .list_board_cards(board.id)?
            .into_iter()
            .find(|card| card.id == id)
        {
            return Ok(card);
        }
        if let Some(card) = store
            .list_archived_board_cards(board.id)?
            .into_iter()
            .find(|card| card.id == id)
        {
            return Ok(card);
        }
    }
    Err(format!("No board card with id {id}"))
}

fn find_column(
    store: &Store,
    id: i64,
) -> Result<(focus_core::BoardColumn, Vec<focus_core::BoardColumn>), String> {
    for board in store.list_boards()? {
        let columns = store.list_columns(board.id)?;
        if let Some(column) = columns.iter().find(|column| column.id == id) {
            return Ok((column.clone(), columns));
        }
    }
    Err(format!("No column with id {id}"))
}

fn stamp(store: &Store, kind: &str, id: i64) -> String {
    let Ok(target) = focus_core::McpGuardTarget::from_name(kind) else {
        return String::new();
    };
    match store.mcp_guard(target, id) {
        Ok(guard) if !guard.updated_at.is_empty() => guard.updated_at,
        Ok(guard) => guard.max_child_updated_at.unwrap_or_default(),
        Err(_) => String::new(),
    }
}

fn audit(store: &Store, tool: &str, args_json: &str, outcome: &str) {
    if let Err(err) = store.append_mcp_audit(tool, args_json, outcome) {
        eprintln!("MCP audit failed for {tool}: {err}");
    }
}

fn args_json(args: &Value) -> String {
    serde_json::to_string(args).unwrap_or_else(|_| "{}".to_string())
}

fn to_text(value: &impl Serialize) -> Result<String, String> {
    serde_json::to_string(value).map_err(|err| err.to_string())
}

fn object<'a>(args: &'a Value) -> Result<&'a Map<String, Value>, String> {
    args.as_object()
        .ok_or_else(|| "Arguments must be an object.".to_string())
}

fn req_i64(args: &Value, key: &str) -> Result<i64, String> {
    object(args)?
        .get(key)
        .and_then(Value::as_i64)
        .ok_or_else(|| format!("{key} must be an integer."))
}

fn req_str<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    object(args)?
        .get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("{key} must be a string."))
}

fn req_bool(args: &Value, key: &str) -> Result<bool, String> {
    object(args)?
        .get(key)
        .and_then(Value::as_bool)
        .ok_or_else(|| format!("{key} must be a boolean."))
}

fn opt_i64(args: &Value, key: &str) -> Result<Option<i64>, String> {
    match object(args)?.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_i64()
            .map(Some)
            .ok_or_else(|| format!("{key} must be an integer.")),
    }
}

fn opt_str<'a>(args: &'a Value, key: &str) -> Result<Option<&'a str>, String> {
    match object(args)?.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) if text.trim().is_empty() => Ok(None),
        Some(Value::String(text)) => Ok(Some(text.as_str())),
        Some(_) => Err(format!("{key} must be a string.")),
    }
}

fn opt_str_list(args: &Value, key: &str) -> Result<Vec<String>, String> {
    match object(args)?.get(key) {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| {
                item.as_str()
                    .map(str::to_string)
                    .ok_or_else(|| format!("{key} entries must be strings."))
            })
            .collect(),
        Some(_) => Err(format!("{key} must be an array of strings.")),
    }
}

#[cfg(test)]
mod tests {
    use std::net::{IpAddr, Ipv4Addr, TcpListener};
    use std::sync::Mutex;
    use std::time::{Duration, SystemTime};

    use axum::Router;
    use axum::body::Body;
    use axum::http::{Request, StatusCode, header};
    use http_body_util::BodyExt;
    use serde_json::{Value, json};
    use tower::ServiceExt;

    use super::*;

    struct RecordingEvents {
        events: Mutex<Vec<(String, Value)>>,
    }

    impl DeskEvents for RecordingEvents {
        fn emit(&self, name: &str, payload: &Value) {
            if let Ok(mut events) = self.events.lock() {
                events.push((name.to_string(), payload.clone()));
            }
        }
    }

    #[test]
    fn upsert_hermes_mcp_server_handles_new_existing_and_update_cleanly() {
        let url = "http://127.0.0.1:14210/mcp";
        let tok = "a".repeat(64);

        // 1. Empty config
        let from_empty = upsert_hermes_mcp_server("", url, &tok);
        assert!(from_empty.contains("mcp_servers:\n  valdorian-desk:\n"));
        assert!(from_empty.contains(url));

        // 2. Existing config with other MCP server
        let with_other = "model: foo\n\nmcp_servers:\n  other:\n    url: \"http://127.0.0.1:9999\"\n\nlogging: info\n";
        let merged = upsert_hermes_mcp_server(with_other, url, &tok);
        assert!(merged.contains("  valdorian-desk:\n"));
        assert!(merged.contains("  other:\n"));
        assert!(merged.contains("logging: info"));

        // 3. Existing valdorian-desk block is replaced in-place without duplicating
        let tok2 = "b".repeat(64);
        let updated = upsert_hermes_mcp_server(&merged, "http://127.0.0.1:14211/mcp", &tok2);
        assert_eq!(updated.matches("valdorian-desk:").count(), 1);
        assert!(updated.contains("http://127.0.0.1:14211/mcp"));
        assert!(!updated.contains(&tok));
        assert!(updated.contains("  other:\n"));

        // 4. Inline empty map `mcp_servers: {}`
        let inline_empty = "model: foo\nmcp_servers: {}\n";
        let expanded = upsert_hermes_mcp_server(inline_empty, url, &tok);
        assert!(!expanded.contains("mcp_servers: {}"));
        assert!(expanded.contains("mcp_servers:\n  valdorian-desk:\n"));
    }

    #[test]
    fn connect_local_hermes_mcp_writes_atomic_0600_and_never_returns_token() {
        let root = std::env::temp_dir().join(format!(
            "valdorian-desk-mcp-connect-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&root);
        let hermes_dir = root.join(".hermes");
        let token_path = root.join("mcp-token");
        std::fs::create_dir_all(&hermes_dir).expect("mkdir");

        let msg = connect_local_hermes_mcp_in(&hermes_dir, &token_path, 14210).expect("connect");
        let token = load_mcp_token(&token_path).expect("token");
        assert!(!msg.contains(&token), "result message must never echo token");
        assert!(msg.contains("http://127.0.0.1:14210/mcp"));

        let written = std::fs::read_to_string(hermes_dir.join("config.yaml")).expect("read");
        assert!(written.contains("valdorian-desk:"));
        assert!(written.contains(&token));

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(hermes_dir.join("config.yaml"))
                .expect("meta")
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn parse_cgnat_ips_extracts_tailscale_and_netbird_only() {
        let ts_ip = Ipv4Addr::new(100, 88, 12, 34).to_string();
        let nb_ip = Ipv4Addr::new(100, 64, 42, 19).to_string();
        let sample = format!(
            "1: lo    inet 127.0.0.1/8 scope host lo\n\
             2: eth0  inet 192.0.2.42/24 brd 192.0.2.255 scope global eth0\n\
             3: tailscale0 inet {ts_ip}/32 scope global tailscale0\n\
             4: wt0   inet {nb_ip}/16 scope global wt0\n\
             5: wt1   inet {nb_ip}/16 scope global wt1\n\
             6: bad0  inet 100.128.0.1/16 scope global bad0\n"
        );
        assert_eq!(parse_cgnat_ips_from_ip_output(&sample), vec![ts_ip, nb_ip]);
    }

    #[test]
    fn bind_addresses_keep_loopback_and_only_a_netbird_cgnat() {
        let loopback = bind_addresses(None).expect("loopback");
        assert_eq!(loopback, vec![IpAddr::V4(Ipv4Addr::LOCALHOST)]);
        assert_eq!(
            bind_addresses(Some("  ")).expect("blank"),
            vec![IpAddr::V4(Ipv4Addr::LOCALHOST)]
        );

        let cgnat_8 = Ipv4Addr::new(100, 64, 0, 8).to_string();
        let cgnat_low = Ipv4Addr::new(100, 64, 0, 0).to_string();
        let cgnat_high = Ipv4Addr::new(100, 127, 255, 255).to_string();
        let lan_ip = Ipv4Addr::new(192, 168, 1, 10).to_string();
        let both = bind_addresses(Some(&cgnat_8)).expect("netbird");
        assert_eq!(
            both,
            vec![
                IpAddr::V4(Ipv4Addr::LOCALHOST),
                IpAddr::V4(Ipv4Addr::new(100, 64, 0, 8))
            ]
        );
        assert_eq!(bind_addresses(Some(&cgnat_low)).expect("low").len(), 2);
        assert_eq!(
            bind_addresses(Some(&cgnat_high)).expect("high").len(),
            2
        );

        assert!(bind_addresses(Some("0.0.0.0")).is_err());
        assert!(bind_addresses(Some("::")).is_err());
        assert!(bind_addresses(Some(&lan_ip)).is_err());
        assert!(bind_addresses(Some("100.128.0.1")).is_err());
        assert!(bind_addresses(Some("100.63.255.255")).is_err());
        assert!(bind_addresses(Some("127.0.0.1")).is_err());
    }

    #[test]
    fn bind_tcp_reports_a_taken_port_without_panicking() {
        let taken = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("listen");
        let port = taken.local_addr().expect("addr").port();
        let err = bind_tcp(&[IpAddr::V4(Ipv4Addr::LOCALHOST)], port).expect_err("taken");
        assert!(err.contains("already in use"), "{err}");
    }

    #[tokio::test]
    async fn stopping_the_listener_frees_the_port_for_a_new_bind() {
        let port = ephemeral_port();
        let addresses = [IpAddr::V4(Ipv4Addr::LOCALHOST)];
        let running = serve_sockets(
            McpSockets::bind(&addresses, port).expect("first bind"),
            Router::new(),
        )
        .expect("serve");
        let taken = bind_error(&addresses, port);
        assert!(taken.contains("already in use"), "{taken}");

        let moved = rebind_sockets(running, &addresses, port, Router::new())
            .await
            .expect("same port after stop");
        let again = bind_error(&addresses, port);
        assert!(again.contains("already in use"), "{again}");
        moved.stop().await;

        let _free = McpSockets::bind(&addresses, port).expect("port is free after stop");
    }

    #[tokio::test]
    async fn rebind_reports_a_taken_port_without_panicking() {
        let outsider = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("outsider");
        let taken_port = outsider.local_addr().expect("addr").port();
        let current_port = ephemeral_port();
        let addresses = [IpAddr::V4(Ipv4Addr::LOCALHOST)];
        let running = serve_sockets(
            McpSockets::bind(&addresses, current_port).expect("current"),
            Router::new(),
        )
        .expect("serve");

        let err = match rebind_sockets(running, &addresses, taken_port, Router::new()).await {
            Ok(tasks) => {
                tasks.stop().await;
                panic!("a taken port should not start a listener");
            }
            Err(err) => err,
        };
        assert!(err.contains("already in use"), "{err}");
        assert!(err.contains(&taken_port.to_string()), "{err}");

        let _ours = McpSockets::bind(&addresses, current_port).expect("old port was released");
        drop(outsider);
    }

    #[test]
    fn a_startup_listener_error_stays_until_the_listener_recovers() {
        let runtime = McpRuntime::new();
        assert!(runtime.peek_error().is_none());
        runtime.remember_error("MCP port 14210 is already in use on 127.0.0.1.");
        assert_eq!(
            runtime.peek_error().as_deref(),
            Some("MCP port 14210 is already in use on 127.0.0.1.")
        );
        assert_eq!(
            runtime.peek_error().as_deref(),
            Some("MCP port 14210 is already in use on 127.0.0.1.")
        );
        runtime.clear_error();
        assert!(runtime.peek_error().is_none());
    }

    fn ephemeral_port() -> u16 {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("ephemeral");
        listener.local_addr().expect("addr").port()
    }

    fn bind_error(addresses: &[IpAddr], port: u16) -> String {
        match McpSockets::bind(addresses, port) {
            Ok(sockets) => {
                drop(sockets);
                panic!("port {port} should already be held");
            }
            Err(err) => err,
        }
    }

    #[test]
    fn bearer_compare_accepts_only_the_same_bytes() {
        assert!(token_is_valid(&"ab".repeat(32)));
        assert!(!token_is_valid(&"AB".repeat(32)));
        assert!(!token_is_valid(""));
        assert!(!token_is_valid(&"a".repeat(63)));
        assert!(!token_is_valid(&"g".repeat(64)));
        assert!(bearer_matches("abcd", "abcd"));
        assert!(!bearer_matches("abcd", "abce"));
        assert!(!bearer_matches("abcd", "abc"));
        assert!(!bearer_matches("abcd", "abcde"));
    }

    #[test]
    fn token_file_is_created_once_and_rejects_a_bad_file() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/mcp-token-tests");
        std::fs::create_dir_all(&dir).expect("dir");
        let path = dir.join(format!("token-{}", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let created = load_mcp_token(&path).expect("create");
        assert!(token_is_valid(&created));
        let again = load_mcp_token(&path).expect("read");
        assert_eq!(again, created);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&path).expect("meta").permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }

        let empty = dir.join(format!("empty-{}", std::process::id()));
        std::fs::write(&empty, "").expect("empty");
        assert!(load_mcp_token(&empty).is_err());
        let junk = dir.join(format!("junk-{}", std::process::id()));
        std::fs::write(&junk, "not-a-token").expect("junk");
        assert!(load_mcp_token(&junk).is_err());
        assert!(load_mcp_token(&dir).is_err());
    }

    #[test]
    fn origin_allows_loopback_and_tauri_only() {
        assert!(origin_allowed(None));
        assert!(origin_allowed(Some("")));
        assert!(origin_allowed(Some("http://127.0.0.1:14210")));
        assert!(!origin_allowed(Some("http://localhost")));
        assert!(origin_allowed(Some("tauri://localhost")));
        assert!(origin_allowed(Some("tauri://localhost/index.html")));
        assert!(!origin_allowed(Some("http://evil.example")));
        assert!(!origin_allowed(Some("http://127.0.0.1.evil.example")));
        assert!(!origin_allowed(Some("null")));
        let mesh_origin = format!("http://{}", Ipv4Addr::new(100, 64, 0, 8));
        assert!(!origin_allowed(Some(&mesh_origin)));
        assert!(!origin_allowed(Some("http://[::1]")));
    }

    #[test]
    fn proposal_ttl_expires_at_ten_minutes_and_keeps_a_decision() {
        let created = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000);
        assert_eq!(
            proposal_phase(created, created + Duration::from_secs(599), None),
            ProposalPhase::Pending
        );
        assert_eq!(
            proposal_phase(created, created + Duration::from_secs(600), None),
            ProposalPhase::Expired
        );
        assert_eq!(
            proposal_phase(
                created,
                created + Duration::from_secs(5),
                Some(ProposalPhase::Denied)
            ),
            ProposalPhase::Denied
        );
    }

    #[test]
    fn snapshot_match_fails_when_a_child_changes() {
        let seen = VersionSnapshot {
            updated_at: "2026-12-07T12:00:00.000Z".to_string(),
            child_count: 2,
            max_child_updated_at: Some("2026-12-07T12:00:01.000Z".to_string()),
        };
        assert!(snapshot_matches(&seen, &seen.clone()));
        let mut child = seen.clone();
        child.child_count = 3;
        assert!(!snapshot_matches(&seen, &child));
        let mut stamp = seen.clone();
        stamp.max_child_updated_at = Some("2026-12-07T12:00:02.000Z".to_string());
        assert!(!snapshot_matches(&seen, &stamp));
        let mut parent = seen.clone();
        parent.updated_at = "2026-12-07T12:00:03.000Z".to_string();
        assert!(!snapshot_matches(&seen, &parent));
    }

    #[test]
    fn proposals_queue_in_order_and_a_restart_is_not_found() {
        let mut queue = ProposalQueue::new();
        let created = SystemTime::UNIX_EPOCH + Duration::from_secs(50);
        let first = queue.push(sample_draft("delete_board", 1), created);
        let second = queue.push(sample_draft("delete_board_card", 2), created);
        assert_ne!(first, second);
        assert_eq!(
            queue.pending_ids(created),
            vec![first.clone(), second.clone()]
        );
        let again = queue.push(sample_draft("delete_board", 1), created);
        let pending = queue.pending_ids(created);
        assert_eq!(pending.len(), 3);
        assert_eq!(pending[0], first);
        assert_eq!(pending[2], again);

        let later = created + Duration::from_secs(600);
        assert_eq!(queue.status_json(&first, later)["status"], "expired");
        assert!(queue.pending_ids(later).is_empty());
        assert_eq!(queue.status_json("missing", created)["status"], "not_found");

        let mut fresh = ProposalQueue::new();
        assert_eq!(fresh.status_json(&first, created)["status"], "not_found");
    }

    fn sample_draft(tool: &str, id: i64) -> ProposalDraft {
        ProposalDraft {
            tool: tool.to_string(),
            summary: format!("{tool} {id}"),
            args_json: "{}".to_string(),
            domain: "boards".to_string(),
            kind: "board".to_string(),
            target_id: id,
            snapshot: VersionSnapshot {
                updated_at: "2026-12-07T00:00:00.000Z".to_string(),
                child_count: 0,
                max_child_updated_at: None,
            },
        }
    }

    #[tokio::test]
    async fn dispatch_diablo_calendar_on_approve_refuses_without_a_port() {
        let err = dispatch_diablo_calendar_on_approve(None, None, 1)
            .await
            .expect_err("no port");
        assert_eq!(err, NO_HERMES);
    }

    #[tokio::test]
    async fn tools_list_and_call_write_a_card_and_queue_a_delete() {
        let (state, events, router) = router_for("write-and-delete");
        let token = state.token.clone();
        let session = initialize(&router, &token).await;

        let listed = call(&router, &token, &session, "tools/list", json!({})).await;
        let names = listed["result"]["tools"]
            .as_array()
            .expect("tools")
            .iter()
            .filter_map(|tool| tool["name"].as_str())
            .collect::<Vec<_>>();
        assert!(names.contains(&"add_board_card"));
        assert!(names.contains(&"delete_board_card"));
        assert!(names.contains(&"get_proposal_status"));
        assert!(names.contains(&"add_focus_line"));
        assert!(names.contains(&"list_drafts"));
        assert!(names.contains(&"delete_draft"));
        assert!(names.contains(&"list_books"));
        assert!(names.contains(&"delete_book"));
        assert!(!names.iter().any(|name| name.contains("read_book_file")));

        for name in &names {
            let response = call(
                &router,
                &token,
                &session,
                "tools/call",
                json!({"name": name, "arguments": {}}),
            )
            .await;
            let text = tool_text(&response);
            assert!(!text.contains("Unknown tool"), "{name}: {text}");
        }

        let (board_id, column_id) = with_memory_store(&state, |store| {
            let board = store.list_boards().expect("boards").remove(0);
            let column = store.list_columns(board.id).expect("columns").remove(0);
            (board.id, column.id)
        });
        let added = call(
            &router,
            &token,
            &session,
            "tools/call",
            json!({
                "name": "add_board_card",
                "arguments": {"board_id": board_id, "column_id": column_id, "title": "Milk"}
            }),
        )
        .await;
        assert_eq!(added["result"]["isError"], false);
        let card: Value = serde_json::from_str(tool_text(&added)).expect("card");
        let card_id = card["id"].as_i64().expect("id");
        assert_eq!(card["title"], "Milk");
        assert!(event_actions(&events).contains(&"add_board_card".to_string()));

        let unarchived = call(
            &router,
            &token,
            &session,
            "tools/call",
            json!({"name": "delete_board_card", "arguments": {"id": card_id}}),
        )
        .await;
        assert_eq!(unarchived["result"]["isError"], true);
        assert!(tool_text(&unarchived).contains("Archive"));

        let archived = call(
            &router,
            &token,
            &session,
            "tools/call",
            json!({"name": "archive_board_card", "arguments": {"id": card_id}}),
        )
        .await;
        assert_eq!(archived["result"]["isError"], false);

        let pending = call(
            &router,
            &token,
            &session,
            "tools/call",
            json!({"name": "delete_board_card", "arguments": {"id": card_id}}),
        )
        .await;
        assert_eq!(pending["result"]["isError"], false);
        let proposal: Value = serde_json::from_str(tool_text(&pending)).expect("proposal");
        assert_eq!(proposal["status"], "pending_approval");
        let proposal_id = proposal["proposal_id"]
            .as_str()
            .expect("proposal id")
            .to_string();
        assert!(with_memory_store(&state, |store| {
            store
                .list_archived_board_cards(board_id)
                .expect("archived")
                .iter()
                .any(|card| card.id == card_id)
        }));

        let second_card = with_memory_store(&state, |store| {
            let card = store
                .add_board_card(board_id, column_id, "Bread")
                .expect("second");
            store
                .archive_board_card(card.id)
                .expect("archive second")
                .id
        });
        let second = call(
            &router,
            &token,
            &session,
            "tools/call",
            json!({"name": "delete_board_card", "arguments": {"id": second_card}}),
        )
        .await;
        let second_proposal: Value =
            serde_json::from_str(tool_text(&second)).expect("second proposal");
        let second_id = second_proposal["proposal_id"].as_str().expect("second id");
        assert_ne!(proposal_id, second_id);
        let status = call(
            &router,
            &token,
            &session,
            "tools/call",
            json!({"name": "get_proposal_status", "arguments": {"proposal_id": proposal_id}}),
        )
        .await;
        let status: Value = serde_json::from_str(tool_text(&status)).expect("status");
        assert_eq!(status["status"], "pending_approval");

        state.approve(&proposal_id, None).await.expect("approve");
        assert!(with_memory_store(&state, |store| {
            !store
                .list_archived_board_cards(board_id)
                .expect("archived")
                .iter()
                .any(|card| card.id == card_id)
        }));
        assert!(with_memory_store(&state, |store| {
            store
                .list_archived_board_cards(board_id)
                .expect("still")
                .iter()
                .any(|card| card.id == second_card)
        }));
        let outcomes = audit_outcomes(&state);
        assert!(
            outcomes
                .iter()
                .any(|(tool, outcome)| tool == "add_board_card" && outcome == "ok")
        );
        assert!(
            outcomes
                .iter()
                .any(|(tool, outcome)| tool == "delete_board_card" && outcome == "pending")
        );
        assert!(
            outcomes
                .iter()
                .any(|(tool, outcome)| tool == "delete_board_card" && outcome == "approved")
        );
        assert!(
            event_names(&events)
                .iter()
                .any(|name| name == STORE_CHANGED)
        );
        assert!(
            event_names(&events)
                .iter()
                .any(|name| name == APPROVAL_REQUESTED)
        );
    }

    #[tokio::test]
    async fn approve_refuses_a_board_delete_after_a_child_changes() {
        let (state, _events, router) = router_for("board-toctou");
        let token = state.token.clone();
        let session = initialize(&router, &token).await;
        let (board_id, column_id) = with_memory_store(&state, |store| {
            let board = store.list_boards().expect("boards").remove(0);
            let column = store.list_columns(board.id).expect("columns").remove(0);
            (board.id, column.id)
        });
        let pending = call(
            &router,
            &token,
            &session,
            "tools/call",
            json!({"name": "delete_board", "arguments": {"id": board_id}}),
        )
        .await;
        let proposal: Value = serde_json::from_str(tool_text(&pending)).expect("proposal");
        let proposal_id = proposal["proposal_id"].as_str().expect("id").to_string();
        with_memory_store(&state, |store| {
            store
                .add_board_card(board_id, column_id, "Late")
                .expect("child");
        });
        let err = state.approve(&proposal_id, None).await.expect_err("stale");
        assert!(err.contains("changed"), "{err}");
        assert!(with_memory_store(&state, |store| {
            store
                .list_boards()
                .expect("boards")
                .iter()
                .any(|board| board.id == board_id)
        }));
        let status = state
            .with_queue(|queue| Ok(queue.status_json(&proposal_id, SystemTime::now())))
            .expect("status");
        assert_eq!(status["status"], "stale");
    }

    #[tokio::test]
    async fn card_delete_approval_notices_a_later_edit() {
        let (state, _events, router) = router_for("card-toctou");
        let token = state.token.clone();
        let session = initialize(&router, &token).await;
        let card_id = with_memory_store(&state, |store| {
            let board = store.list_boards().expect("boards").remove(0);
            let column = store.list_columns(board.id).expect("columns").remove(0);
            let card = store
                .add_board_card(board.id, column.id, "Milk")
                .expect("card");
            store.archive_board_card(card.id).expect("archive").id
        });
        let pending = call(
            &router,
            &token,
            &session,
            "tools/call",
            json!({"name": "delete_board_card", "arguments": {"id": card_id}}),
        )
        .await;
        let proposal_id =
            serde_json::from_str::<Value>(tool_text(&pending)).expect("proposal")["proposal_id"]
                .as_str()
                .expect("id")
                .to_string();
        with_memory_store(&state, |store| {
            store
                .set_board_card_description(card_id, "edited")
                .expect("edit");
        });
        assert!(state.approve(&proposal_id, None).await.is_err());
        assert!(with_memory_store(&state, |store| {
            store.list_boards().expect("boards").iter().any(|board| {
                store
                    .list_archived_board_cards(board.id)
                    .expect("archived")
                    .iter()
                    .any(|card| card.id == card_id)
            })
        }));
    }

    #[tokio::test]
    async fn dispatch_stays_pending_when_hermes_has_no_port() {
        let (state, _events, router) = router_for("diablo-pending");
        let token = state.token.clone();
        let session = initialize(&router, &token).await;
        let card_id = with_memory_store(&state, |store| {
            let board = store.list_boards().expect("boards").remove(0);
            let column = store.list_columns(board.id).expect("columns").remove(0);
            let card = store
                .add_board_card(board.id, column.id, "Standup")
                .expect("card");
            store
                .set_board_card_type(card.id, "advanced")
                .expect("type");
            store
                .set_board_card_date(card.id, Some("2026-12-08"))
                .expect("date");
            store
                .set_board_card_diablo_mark(card.id, true)
                .expect("mark");
            card.id
        });
        let pending = call(
            &router,
            &token,
            &session,
            "tools/call",
            json!({"name": "dispatch_diablo_calendar", "arguments": {"id": card_id}}),
        )
        .await;
        assert_eq!(pending["result"]["isError"], false);
        let proposal_id =
            serde_json::from_str::<Value>(tool_text(&pending)).expect("proposal")["proposal_id"]
                .as_str()
                .expect("id")
                .to_string();
        let err = state
            .approve(&proposal_id, None)
            .await
            .expect_err("no hermes");
        assert_eq!(err, NO_HERMES);
        let status = state
            .with_queue(|queue| Ok(queue.status_json(&proposal_id, SystemTime::now())))
            .expect("status");
        assert_eq!(status["status"], "pending_approval");
    }

    #[tokio::test]
    async fn transport_rejects_a_bad_bearer_and_a_foreign_origin() {
        let (state, _events, router) = router_for("transport");
        let (status, _, _) = rpc(
            &router,
            "nope",
            None,
            None,
            json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}),
        )
        .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        let (status, _, _) = rpc(
            &router,
            &state.token,
            None,
            Some("http://evil.example"),
            json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}),
        )
        .await;
        assert_eq!(status, StatusCode::FORBIDDEN);

        let (status, _, _) = rpc(
            &router,
            &state.token,
            Some("stale-session-id"),
            None,
            json!({"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}),
        )
        .await;
        assert_eq!(status, StatusCode::NOT_FOUND);

        let request = Request::builder()
            .method("GET")
            .uri("/mcp")
            .header(header::AUTHORIZATION, format!("Bearer {}", state.token))
            .header(header::ACCEPT, "text/event-stream")
            .body(Body::from(""))
            .expect("get");
        let response = router.clone().oneshot(request).await.expect("get mcp");
        assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
        let allow = response
            .headers()
            .get(header::ALLOW)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("");
        assert_eq!(allow, "POST");
    }

    fn router_for(name: &str) -> (Arc<McpState>, Arc<RecordingEvents>, Router) {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join(format!("mcp-{name}-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("store");
        let events = Arc::new(RecordingEvents {
            events: Mutex::new(Vec::new()),
        });
        let state = Arc::new(McpState {
            desk: DeskHandle::Memory {
                store: Arc::new(Mutex::new(store)),
                queue: Arc::new(Mutex::new(ProposalQueue::new())),
                lock: Arc::new(crate::auth::AppLockState::new(false)),
            },
            token: "ab".repeat(32),
            session_id: "cd".repeat(16),
            events: events.clone(),
            now: Arc::new(SystemTime::now),
            pairing: Arc::new(Mutex::new(None)),
        });
        let router = mcp_router(state.clone());
        (state, events, router)
    }

    #[tokio::test]
    async fn mcp_and_pairing_reject_when_app_is_locked_and_resume_on_unlock() {
        let (state, _events, router) = router_for("app-lock-gate");
        let lock = match &state.desk {
            DeskHandle::Memory { lock, .. } => Arc::clone(lock),
            DeskHandle::Host(_) => panic!("expected memory handle"),
        };
        lock.set_locked(true);
        {
            let mut guard = state.pairing.lock().expect("lock");
            *guard = Some(PairingSlot {
                code: "654321".to_string(),
                expires_at: SystemTime::now() + PAIRING_TTL,
                failed_attempts: 0,
            });
        }

        // Unauthenticated MCP still gets 401 (does not leak lock state).
        let unauth_req = Request::builder()
            .method("POST")
            .uri("/mcp")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(
                r#"{"jsonrpc":"2.0","id":1,"method":"initialize"}"#,
            ))
            .expect("req");
        let unauth_resp = router.clone().oneshot(unauth_req).await.expect("resp");
        assert_eq!(unauth_resp.status(), StatusCode::UNAUTHORIZED);

        // Authenticated MCP gets 423 Locked while App Lock is active.
        let (status, _headers, body) = rpc(
            &router,
            &state.token,
            None,
            None,
            json!({"jsonrpc": "2.0", "id": 1, "method": "initialize"}),
        )
        .await;
        assert_eq!(status, StatusCode::LOCKED);
        assert!(
            body["error"]["message"]
                .as_str()
                .unwrap_or("")
                .contains("locked"),
            "unexpected locked error body: {body}"
        );

        // Pairing claim also gets 423 Locked while App Lock is active.
        let pair_req = Request::builder()
            .method("POST")
            .uri("/mcp/pair")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"code":"654321"}"#))
            .expect("req");
        let pair_resp = router.clone().oneshot(pair_req).await.expect("resp");
        assert_eq!(pair_resp.status(), StatusCode::LOCKED);

        // Unlocking resumes MCP and pairing immediately with zero rebind.
        lock.set_locked(false);
        let (ok_status, _headers, _body) = rpc(
            &router,
            &state.token,
            None,
            None,
            json!({"jsonrpc": "2.0", "id": 2, "method": "initialize"}),
        )
        .await;
        assert_eq!(ok_status, StatusCode::OK);

        let pair_ok_req = Request::builder()
            .method("POST")
            .uri("/mcp/pair")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"code":"654321"}"#))
            .expect("req");
        let pair_ok_resp = router.clone().oneshot(pair_ok_req).await.expect("resp");
        assert_eq!(pair_ok_resp.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn pairing_code_claims_once_and_locks_out_after_three_failures() {
        let (state, _events, router) = router_for("pair-flow");

        // Issue code 482917
        {
            let mut guard = state.pairing.lock().expect("lock");
            *guard = Some(PairingSlot {
                code: "482917".to_string(),
                expires_at: SystemTime::now() + PAIRING_TTL,
                failed_attempts: 0,
            });
        }

        // Foreign Origin is rejected
        let bad_origin = Request::builder()
            .method("POST")
            .uri("/mcp/pair")
            .header(header::ORIGIN, "https://evil.example")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"code":"482917"}"#))
            .expect("req");
        let resp = router.clone().oneshot(bad_origin).await.expect("resp");
        assert_eq!(resp.status(), StatusCode::FORBIDDEN);

        // Valid claim with dash formatting succeeds and consumes code
        let ok_req = Request::builder()
            .method("POST")
            .uri("/mcp/pair")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"code":"482-917"}"#))
            .expect("req");
        let resp = router.clone().oneshot(ok_req).await.expect("resp");
        assert_eq!(resp.status(), StatusCode::OK);
        let bytes = resp.into_body().collect().await.expect("body").to_bytes();
        let body: Value = serde_json::from_slice(&bytes).expect("json");
        assert_eq!(body.get("token").and_then(Value::as_str), Some(state.token.as_str()));

        // Replay of the same code fails (single-use)
        let replay = Request::builder()
            .method("POST")
            .uri("/mcp/pair")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"code":"482917"}"#))
            .expect("req");
        let resp = router.clone().oneshot(replay).await.expect("resp");
        assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);

        // 3 wrong guesses lock out even a subsequent right guess
        {
            let mut guard = state.pairing.lock().expect("lock");
            *guard = Some(PairingSlot {
                code: "111222".to_string(),
                expires_at: SystemTime::now() + PAIRING_TTL,
                failed_attempts: 0,
            });
        }
        for _ in 0..3 {
            let wrong = Request::builder()
                .method("POST")
                .uri("/mcp/pair")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"code":"999999"}"#))
                .expect("req");
            let resp = router.clone().oneshot(wrong).await.expect("resp");
            assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
        }
        let after_lockout = Request::builder()
            .method("POST")
            .uri("/mcp/pair")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"code":"111222"}"#))
            .expect("req");
        let resp = router.clone().oneshot(after_lockout).await.expect("resp");
        assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
    }

    async fn initialize(router: &Router, token: &str) -> String {
        let (status, headers, json) = rpc(
            router,
            token,
            None,
            None,
            json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": PROTOCOL,
                    "capabilities": {},
                    "clientInfo": {"name": "test", "version": "0"}
                }
            }),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(json["result"]["protocolVersion"], PROTOCOL);
        headers
            .get("mcp-session-id")
            .and_then(|value| value.to_str().ok())
            .expect("session")
            .to_string()
    }

    async fn call(
        router: &Router,
        token: &str,
        session: &str,
        method: &str,
        params: Value,
    ) -> Value {
        let (_status, _headers, json) = rpc(
            router,
            token,
            Some(session),
            None,
            json!({"jsonrpc": "2.0", "id": 2, "method": method, "params": params}),
        )
        .await;
        json
    }

    async fn rpc(
        router: &Router,
        token: &str,
        session: Option<&str>,
        origin: Option<&str>,
        body: Value,
    ) -> (StatusCode, HeaderMap, Value) {
        let mut builder = Request::builder()
            .method("POST")
            .uri("/mcp")
            .header(header::CONTENT_TYPE, "application/json")
            .header(header::ACCEPT, "application/json, text/event-stream")
            .header(header::AUTHORIZATION, format!("Bearer {token}"));
        if let Some(session) = session {
            builder = builder.header("mcp-session-id", session);
        }
        if let Some(origin) = origin {
            builder = builder.header(header::ORIGIN, origin);
        }
        let request = builder
            .body(Body::from(serde_json::to_vec(&body).expect("json body")))
            .expect("request");
        let response = router.clone().oneshot(request).await.expect("response");
        let status = response.status();
        let headers = response.headers().clone();
        let bytes = response
            .into_body()
            .collect()
            .await
            .expect("body")
            .to_bytes();
        let json = if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).unwrap_or(Value::Null)
        };
        (status, headers, json)
    }

    fn tool_text(json: &Value) -> &str {
        json["result"]["content"][0]["text"].as_str().unwrap_or("")
    }

    fn with_memory_store<T>(state: &McpState, f: impl FnOnce(&Store) -> T) -> T {
        match &state.desk {
            DeskHandle::Memory { store, .. } => {
                let guard = store.lock().expect("store");
                f(&guard)
            }
            DeskHandle::Host(_) => panic!("expected a memory store"),
        }
    }

    fn audit_outcomes(state: &McpState) -> Vec<(String, String)> {
        with_memory_store(state, |store| {
            store
                .append_mcp_audit("probe", "{}", "probe")
                .expect("audit")
                .into_iter()
                .filter(|row| row.tool_name != "probe")
                .map(|row| (row.tool_name, row.outcome))
                .collect()
        })
    }

    fn event_names(events: &RecordingEvents) -> Vec<String> {
        events
            .events
            .lock()
            .expect("events")
            .iter()
            .map(|(name, _)| name.clone())
            .collect()
    }

    fn event_actions(events: &RecordingEvents) -> Vec<String> {
        events
            .events
            .lock()
            .expect("events")
            .iter()
            .filter_map(|(_, payload)| payload["action"].as_str().map(str::to_string))
            .collect()
    }
}
