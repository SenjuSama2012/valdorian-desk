use std::fs::OpenOptions;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::RwLock;
use std::time::{SystemTime, UNIX_EPOCH};

use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

use super::proposals::hex_encode;
use super::server::bearer_matches;
use super::tools::ToolClass;

pub(crate) const MAX_AGENT_TOKENS: usize = 64;
pub(crate) const MAX_EXTERNAL_TOKENS: usize = 64;
const MAX_EXTERNAL_LABEL_CHARS: usize = 64;
const MAX_TRUST_FILE_BYTES: u64 = 256 * 1024;
const TRUST_FILENAME: &str = "mcp_trust.json";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum McpTrustTier {
    #[default]
    Standard,
    BoardsCalendarWrite,
    ReadOnly,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct McpCaller {
    pub(crate) principal_id: String,
    pub(crate) agent_id: Option<i64>,
    pub(crate) external_label: Option<String>,
    pub(crate) tier: McpTrustTier,
}

impl McpCaller {
    pub(crate) fn actor_label(&self) -> Option<String> {
        if let Some(label) = self.external_label.as_ref() {
            return Some(format!("External: {label}"));
        }
        self.agent_id.map(|id| format!("Agent #{id}"))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct AgentTokenRecord {
    agent_id: i64,
    tier: McpTrustTier,
    token_sha256: String,
    created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct ExternalTokenRecord {
    pub(crate) id: String,
    pub(crate) label: String,
    pub(crate) tier: McpTrustTier,
    pub(crate) token_sha256: String,
    pub(crate) created_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct McpTrustDiskFile {
    #[serde(default)]
    global_tier: McpTrustTier,
    #[serde(default)]
    allow_vault_read: bool,
    #[serde(default)]
    agent_tokens: Vec<AgentTokenRecord>,
    #[serde(default)]
    external_tokens: Vec<ExternalTokenRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentTokenView {
    pub(crate) agent_id: i64,
    pub(crate) tier: McpTrustTier,
    pub(crate) created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExternalTokenView {
    pub(crate) id: String,
    pub(crate) label: String,
    pub(crate) tier: McpTrustTier,
    pub(crate) created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct McpTrustPolicyView {
    pub(crate) global_tier: McpTrustTier,
    pub(crate) allow_vault_read: bool,
    pub(crate) agent_tokens: Vec<AgentTokenView>,
    pub(crate) external_tokens: Vec<ExternalTokenView>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CreatedAgentToken {
    pub(crate) agent_id: i64,
    pub(crate) tier: McpTrustTier,
    pub(crate) token: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CreatedExternalToken {
    pub(crate) token: String,
    pub(crate) record: ExternalTokenView,
}

/// Exact static write allowlist for `McpTrustTier::BoardsCalendarWrite`.
/// Excludes `set_board_card_assignee` and `place_board_card` to prevent empty-string clears
/// and co-assignee 2–5 wipe loopholes (`move_board_card` + `add_board_card_assignee` remain).
pub(crate) const BOARDS_CALENDAR_WRITE_ALLOWLIST: &[&str] = &[
    "create_board_group",
    "rename_board_group",
    "move_board_to_group",
    "move_board_group",
    "create_board_with_columns",
    "rename_board",
    "duplicate_board",
    "create_column",
    "rename_column",
    "move_column",
    "create_board_template",
    "create_board_assignee",
    "add_board_card",
    "add_board_card_with_details",
    "update_board_card",
    "patch_board_card",
    "bulk_update_board_cards",
    "move_board_card",
    "move_board_card_to_board",
    "set_board_card_date",
    "set_board_card_time",
    "set_board_card_description",
    "set_board_card_type",
    "set_board_card_cadence",
    "set_board_card_priority",
    "set_board_card_completed",
    "set_board_card_reminder",
    "set_board_card_diablo_mark",
    "set_board_card_forgejo_ref",
    "dismiss_board_card_reminder",
    "restore_board_card",
    "add_board_card_assignee",
    "upsert_mirrored_card",
    "sync_kanban_snapshot",
    "add_calendar_event",
    "update_calendar_event",
];

const PATCH_BOARD_CARD_BCW_ALLOWED_KEYS: &[&str] = &[
    "id",
    "title",
    "description",
    "clear_description",
    "card_type",
    "day",
    "clear_day",
    "at",
    "clear_at",
    "cadence",
    "clear_cadence",
    "priority",
    "clear_priority",
    "remind_minutes",
    "clear_remind_minutes",
    "completed",
    "diablo_marked",
    "forgejo_ref",
    "clear_forgejo_ref",
    "column_id",
    "index",
];

pub(crate) fn sha256_hex(input: &str) -> String {
    let digest = Sha256::digest(input.as_bytes());
    hex_encode(&digest)
}

pub(crate) fn utc_now_iso() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let ts = focus_core::parse_rfc3339_utc("1970-01-01T00:00:00Z")
        .map(|base| focus_core::UtcTimestamp {
            unix_secs: base.unix_secs.saturating_add(secs),
            millis: 0,
        })
        .unwrap_or(focus_core::UtcTimestamp {
            unix_secs: secs,
            millis: 0,
        });
    ts.to_rfc3339()
}

/// Arch-aware Unix `O_NOFOLLOW` flag matching Linux x86_64/aarch64 and macOS.
#[cfg(unix)]
pub(crate) fn unix_o_nofollow_flag() -> i32 {
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    {
        0x10000
    }
    #[cfg(all(target_os = "linux", not(target_arch = "aarch64")))]
    {
        0x20000
    }
    #[cfg(target_os = "macos")]
    {
        0x0100
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    {
        0
    }
}

fn reject_symlinks_along(path: &Path) -> Result<(), String> {
    let mut cursor = PathBuf::new();
    for comp in path.components() {
        cursor.push(comp);
        if matches!(comp, Component::RootDir | Component::Prefix(_)) {
            continue;
        }
        match std::fs::symlink_metadata(&cursor) {
            Ok(meta) if meta.file_type().is_symlink() => {
                return Err("MCP trust policy path cannot traverse symlinks.".to_string());
            }
            Ok(_) => {}
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => break,
            Err(_) => return Err("MCP trust policy path cannot be inspected.".to_string()),
        }
    }
    Ok(())
}

fn is_valid_sha256_hex(text: &str) -> bool {
    text.len() == 64
        && text
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

fn is_valid_uuid_v4_format(id: &str) -> bool {
    id.len() == 36 && uuid::Uuid::parse_str(id).is_ok()
}

fn validate_external_label(raw: &str) -> Result<String, String> {
    if raw.chars().any(char::is_control) {
        return Err("External token label cannot contain control characters or newlines.".to_string());
    }
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > MAX_EXTERNAL_LABEL_CHARS {
        return Err(format!(
            "External token label must be between 1 and {MAX_EXTERNAL_LABEL_CHARS} characters."
        ));
    }
    Ok(trimmed.to_string())
}

fn is_valid_external_record(entry: &ExternalTokenRecord) -> bool {
    if !is_valid_uuid_v4_format(&entry.id) {
        return false;
    }
    if !is_valid_sha256_hex(&entry.token_sha256) {
        return false;
    }
    if entry.label.chars().any(char::is_control) {
        return false;
    }
    let trimmed = entry.label.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > MAX_EXTERNAL_LABEL_CHARS || trimmed != entry.label {
        return false;
    }
    true
}

fn fail_closed_disk_file(
    diag: Option<&crate::diagnostics::DiagnosticsLog>,
    reason: &str,
) -> McpTrustDiskFile {
    if let Some(log) = diag {
        log.record("WARN", "mcp", reason);
    }
    McpTrustDiskFile {
        global_tier: McpTrustTier::ReadOnly,
        allow_vault_read: false,
        agent_tokens: Vec::new(),
        external_tokens: Vec::new(),
    }
}

fn load_disk_file(
    path: &Path,
    diag: Option<&crate::diagnostics::DiagnosticsLog>,
) -> McpTrustDiskFile {
    if let Err(err) = reject_symlinks_along(path) {
        return fail_closed_disk_file(
            diag,
            &format!("MCP trust policy rejected ({err}); failing closed to read_only."),
        );
    }
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let flag = unix_o_nofollow_flag();
        if flag != 0 {
            opts.custom_flags(flag);
        }
    }
    let file = match opts.open(path) {
        Ok(file) => file,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return McpTrustDiskFile::default();
        }
        Err(_) => {
            return fail_closed_disk_file(
                diag,
                "Failed to open mcp_trust.json; failing closed to read_only.",
            );
        }
    };
    let Ok(meta) = file.metadata() else {
        return fail_closed_disk_file(
            diag,
            "Failed to read metadata for mcp_trust.json; failing closed to read_only.",
        );
    };
    if !meta.is_file() || meta.len() > MAX_TRUST_FILE_BYTES {
        return fail_closed_disk_file(
            diag,
            "mcp_trust.json is not a regular file or exceeds size limit; failing closed to read_only.",
        );
    }
    let mut raw = String::new();
    if file
        .take(MAX_TRUST_FILE_BYTES + 1)
        .read_to_string(&mut raw)
        .is_err()
    {
        return fail_closed_disk_file(
            diag,
            "Failed to read UTF-8 contents of mcp_trust.json; failing closed to read_only.",
        );
    }
    if raw.len() as u64 > MAX_TRUST_FILE_BYTES {
        return fail_closed_disk_file(
            diag,
            "mcp_trust.json exceeded size limit during read; failing closed to read_only.",
        );
    }
    let Ok(mut parsed) = serde_json::from_str::<McpTrustDiskFile>(&raw) else {
        return fail_closed_disk_file(
            diag,
            "mcp_trust.json contains invalid JSON; failing closed to read_only.",
        );
    };
    parsed
        .agent_tokens
        .retain(|entry| entry.agent_id > 0 && is_valid_sha256_hex(&entry.token_sha256));
    parsed.agent_tokens.truncate(MAX_AGENT_TOKENS);
    let mut seen_external_ids = std::collections::HashSet::new();
    parsed
        .external_tokens
        .retain(|entry| is_valid_external_record(entry) && seen_external_ids.insert(entry.id.clone()));
    parsed.external_tokens.truncate(MAX_EXTERNAL_TOKENS);
    parsed
}

fn persist_disk_file(path: &Path, data: &McpTrustDiskFile) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "MCP trust policy path has no parent directory.".to_string())?;
    std::fs::create_dir_all(parent)
        .map_err(|_| "Failed to create MCP trust policy directory.".to_string())?;
    reject_symlinks_along(parent)?;
    if let Ok(meta) = std::fs::symlink_metadata(path) {
        if meta.file_type().is_symlink() || meta.file_type().is_dir() {
            return Err("MCP trust policy path must be a regular file.".to_string());
        }
    }

    let bytes = serde_json::to_vec_pretty(data)
        .map_err(|_| "Failed to serialize MCP trust policy.".to_string())?;
    let suffix = uuid::Uuid::new_v4().simple().to_string();
    let tmp_path = parent.join(format!(".mcp_trust-{suffix}.tmp"));

    let mut opts = OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    let mut file = opts
        .open(&tmp_path)
        .map_err(|_| "Failed to create temporary MCP trust policy file.".to_string())?;
    let write_res = (|| -> Result<(), String> {
        file.write_all(&bytes)
            .map_err(|_| "Failed to write MCP trust policy.".to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            file.set_permissions(std::fs::Permissions::from_mode(0o600))
                .map_err(|_| "Failed to restrict MCP trust policy permissions.".to_string())?;
        }
        file.sync_all()
            .map_err(|_| "Failed to sync MCP trust policy.".to_string())?;
        Ok(())
    })();
    drop(file);
    if let Err(err) = write_res {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(err);
    }
    if std::fs::rename(&tmp_path, path).is_err() {
        let _ = std::fs::remove_file(&tmp_path);
        return Err("Failed to atomically replace MCP trust policy.".to_string());
    }
    Ok(())
}

pub(crate) struct McpTrustStore {
    path: PathBuf,
    inner: RwLock<McpTrustDiskFile>,
}

impl McpTrustStore {
    pub(crate) fn open(
        app_data_dir: &Path,
        diag: Option<&crate::diagnostics::DiagnosticsLog>,
    ) -> Self {
        let path = app_data_dir.join(TRUST_FILENAME);
        let state = load_disk_file(&path, diag);
        Self {
            path,
            inner: RwLock::new(state),
        }
    }

    fn view_from(data: &McpTrustDiskFile) -> McpTrustPolicyView {
        McpTrustPolicyView {
            global_tier: data.global_tier,
            allow_vault_read: data.allow_vault_read,
            agent_tokens: data
                .agent_tokens
                .iter()
                .map(|r| AgentTokenView {
                    agent_id: r.agent_id,
                    tier: r.tier,
                    created_at: r.created_at.clone(),
                })
                .collect(),
            external_tokens: data
                .external_tokens
                .iter()
                .map(|r| ExternalTokenView {
                    id: r.id.clone(),
                    label: r.label.clone(),
                    tier: r.tier,
                    created_at: r.created_at.clone(),
                })
                .collect(),
        }
    }

    pub(crate) fn policy_view(&self) -> Result<McpTrustPolicyView, String> {
        let guard = self
            .inner
            .read()
            .map_err(|_| "MCP trust policy lock poisoned.".to_string())?;
        Ok(Self::view_from(&guard))
    }

    pub(crate) fn allow_vault_read(&self) -> bool {
        self.inner
            .read()
            .map(|guard| guard.allow_vault_read)
            .unwrap_or(false)
    }

    pub(crate) fn set_allow_vault_read(&self, enabled: bool) -> Result<McpTrustPolicyView, String> {
        let mut guard = self
            .inner
            .write()
            .map_err(|_| "MCP trust policy lock poisoned.".to_string())?;
        let mut next = guard.clone();
        next.allow_vault_read = enabled;
        persist_disk_file(&self.path, &next)?;
        *guard = next;
        Ok(Self::view_from(&guard))
    }

    pub(crate) fn set_global_tier(&self, tier: McpTrustTier) -> Result<McpTrustPolicyView, String> {
        let mut guard = self
            .inner
            .write()
            .map_err(|_| "MCP trust policy lock poisoned.".to_string())?;
        let mut next = guard.clone();
        next.global_tier = tier;
        persist_disk_file(&self.path, &next)?;
        *guard = next;
        Ok(Self::view_from(&guard))
    }

    pub(crate) fn create_agent_token(
        &self,
        agent_id: i64,
        tier: McpTrustTier,
    ) -> Result<CreatedAgentToken, String> {
        if agent_id <= 0 {
            return Err("Agent id must be positive.".to_string());
        }
        let mut raw_bytes = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut raw_bytes);
        let token = hex_encode(&raw_bytes);
        let token_sha256 = sha256_hex(&token);
        let created_at = utc_now_iso();

        let mut guard = self
            .inner
            .write()
            .map_err(|_| "MCP trust policy lock poisoned.".to_string())?;
        let mut next = guard.clone();
        let existing_pos = next
            .agent_tokens
            .iter()
            .position(|entry| entry.agent_id == agent_id);
        let record = AgentTokenRecord {
            agent_id,
            tier,
            token_sha256,
            created_at,
        };
        if let Some(idx) = existing_pos {
            next.agent_tokens[idx] = record;
        } else {
            if next.agent_tokens.len() >= MAX_AGENT_TOKENS {
                return Err(format!(
                    "Maximum of {MAX_AGENT_TOKENS} per-agent MCP tokens reached."
                ));
            }
            next.agent_tokens.push(record);
        }
        persist_disk_file(&self.path, &next)?;
        *guard = next;
        Ok(CreatedAgentToken {
            agent_id,
            tier,
            token,
        })
    }

    pub(crate) fn revoke_agent_token(&self, agent_id: i64) -> Result<bool, String> {
        let mut guard = self
            .inner
            .write()
            .map_err(|_| "MCP trust policy lock poisoned.".to_string())?;
        let before = guard.agent_tokens.len();
        let mut next = guard.clone();
        next.agent_tokens.retain(|entry| entry.agent_id != agent_id);
        if next.agent_tokens.len() == before {
            return Ok(false);
        }
        persist_disk_file(&self.path, &next)?;
        *guard = next;
        Ok(true)
    }

    pub(crate) fn create_external_token(
        &self,
        label: &str,
        tier: Option<McpTrustTier>,
    ) -> Result<CreatedExternalToken, String> {
        let label = validate_external_label(label)?;
        let tier = tier.unwrap_or(McpTrustTier::ReadOnly);

        let mut raw_bytes = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut raw_bytes);
        let token = hex_encode(&raw_bytes);
        let token_sha256 = sha256_hex(&token);
        let id = uuid::Uuid::new_v4().to_string();
        let created_at = utc_now_iso();

        let mut guard = self
            .inner
            .write()
            .map_err(|_| "MCP trust policy lock poisoned.".to_string())?;
        let mut next = guard.clone();
        if next.external_tokens.len() >= MAX_EXTERNAL_TOKENS {
            return Err(format!(
                "Maximum of {MAX_EXTERNAL_TOKENS} external MCP tokens reached."
            ));
        }
        let record = ExternalTokenRecord {
            id: id.clone(),
            label: label.clone(),
            tier,
            token_sha256,
            created_at: created_at.clone(),
        };
        next.external_tokens.push(record);
        persist_disk_file(&self.path, &next)?;
        *guard = next;
        Ok(CreatedExternalToken {
            token,
            record: ExternalTokenView {
                id,
                label,
                tier,
                created_at,
            },
        })
    }

    pub(crate) fn revoke_external_token(&self, id: &str) -> Result<bool, String> {
        let mut guard = self
            .inner
            .write()
            .map_err(|_| "MCP trust policy lock poisoned.".to_string())?;
        let before = guard.external_tokens.len();
        let mut next = guard.clone();
        next.external_tokens.retain(|entry| entry.id != id);
        if next.external_tokens.len() == before {
            return Ok(false);
        }
        persist_disk_file(&self.path, &next)?;
        *guard = next;
        Ok(true)
    }

    /// Resolves a presented bearer token in constant time: scans all per-agent and external
    /// SHA-256 digests without early-exit timing leaks, then checks the legacy shared `mcp-token`
    /// using `global_tier`.
    pub(crate) fn resolve_caller(
        &self,
        presented_token: &str,
        legacy_shared_token: &str,
    ) -> Option<McpCaller> {
        let presented_digest = sha256_hex(presented_token);
        let presented_bytes = presented_digest.as_bytes();

        let guard = self.inner.read().ok()?;
        let mut matched_agent: Option<McpCaller> = None;
        for entry in &guard.agent_tokens {
            let expected_bytes = entry.token_sha256.as_bytes();
            if expected_bytes.len() == presented_bytes.len()
                && bool::from(expected_bytes.ct_eq(presented_bytes))
            {
                matched_agent = Some(McpCaller {
                    principal_id: format!("agent:{}:{}", entry.agent_id, entry.token_sha256),
                    agent_id: Some(entry.agent_id),
                    external_label: None,
                    tier: entry.tier,
                });
            }
        }
        let mut matched_external: Option<McpCaller> = None;
        for entry in &guard.external_tokens {
            let expected_bytes = entry.token_sha256.as_bytes();
            if expected_bytes.len() == presented_bytes.len()
                && bool::from(expected_bytes.ct_eq(presented_bytes))
            {
                matched_external = Some(McpCaller {
                    principal_id: format!("ext:{}:{}", entry.id, entry.token_sha256),
                    agent_id: None,
                    external_label: Some(entry.label.clone()),
                    tier: entry.tier,
                });
            }
        }
        if let Some(caller) = matched_agent.or(matched_external) {
            return Some(caller);
        }
        if bearer_matches(legacy_shared_token, presented_token) {
            return Some(McpCaller {
                principal_id: format!("shared:{}", sha256_hex(legacy_shared_token)),
                agent_id: None,
                external_label: None,
                tier: guard.global_tier,
            });
        }
        None
    }
}

fn check_bulk_patch_allowed_for_bcw(args: &serde_json::Map<String, Value>) -> bool {
    let Some(patch) = args.get("patch").and_then(Value::as_object) else {
        return false;
    };
    let Some(kind) = patch.get("kind").and_then(Value::as_str) else {
        return false;
    };
    match kind {
        "move_column" => patch
            .keys()
            .all(|key| key == "kind" || key == "column_id"),
        "set_priority" => patch
            .keys()
            .all(|key| key == "kind" || key == "priority" || key == "clear_priority"),
        "set_completed" => patch
            .keys()
            .all(|key| key == "kind" || key == "completed"),
        "update_assignees" => {
            patch
                .keys()
                .all(|key| key == "kind" || key == "mode" || key == "assignees")
                && patch.get("mode").and_then(Value::as_str) == Some("add")
        }
        _ => false,
    }
}

/// Enforces `allow_vault_read` and `McpCaller.tier` against a tool name, `ToolClass`, and JSON arguments.
pub(crate) fn check_tool_allowed(
    caller: &McpCaller,
    name: &str,
    class: ToolClass,
    args: &Value,
    allow_vault_read: bool,
) -> Result<(), String> {
    if name.starts_with("vault_") && !allow_vault_read {
        return Err("MCP vault read tools are disabled by trust policy".to_string());
    }
    if class == ToolClass::Read {
        return Ok(());
    }
    match caller.tier {
        McpTrustTier::Standard => Ok(()),
        McpTrustTier::ReadOnly => Err("MCP tool denied by read_only trust policy".to_string()),
        McpTrustTier::BoardsCalendarWrite => {
            let denied = || "MCP tool denied by boards_calendar_write trust policy".to_string();
            if class == ToolClass::Confirm || !BOARDS_CALENDAR_WRITE_ALLOWLIST.contains(&name) {
                return Err(denied());
            }
            if name == "sync_kanban_snapshot" {
                let Some(obj) = args.as_object() else {
                    return Err(denied());
                };
                if !matches!(
                    obj.get("archive_missing"),
                    None | Some(Value::Null) | Some(Value::Bool(false))
                ) {
                    return Err(denied());
                }
            } else if name == "patch_board_card" {
                let Some(obj) = args.as_object() else {
                    return Err(denied());
                };
                if obj.contains_key("assignees")
                    || obj.contains_key("assignee")
                    || obj.contains_key("clear_assignees")
                    || !obj
                        .keys()
                        .all(|key| PATCH_BOARD_CARD_BCW_ALLOWED_KEYS.contains(&key.as_str()))
                {
                    return Err(denied());
                }
            } else if name == "bulk_update_board_cards" {
                let Some(obj) = args.as_object() else {
                    return Err(denied());
                };
                if !check_bulk_patch_allowed_for_bcw(obj) {
                    return Err(denied());
                }
            }
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::tools::catalog;
    use serde_json::json;

    #[test]
    fn boards_calendar_write_allowlist_entries_all_exist_in_catalog() {
        let cat = catalog();
        for &name in BOARDS_CALENDAR_WRITE_ALLOWLIST {
            let found = cat.iter().find(|spec| spec.name == name);
            assert!(
                found.is_some(),
                "Allowlisted MCP tool `{name}` does not exist in build_catalog()"
            );
            assert_eq!(
                found.map(|s| s.class),
                Some(ToolClass::Write),
                "Allowlisted MCP tool `{name}` must be ToolClass::Write"
            );
        }
    }

    #[test]
    fn trust_policy_enforces_read_only_and_boards_calendar_write_and_archive_missing() {
        let ro = McpCaller {
            principal_id: "agent:1:test".to_string(),
            agent_id: Some(1),
            external_label: None,
            tier: McpTrustTier::ReadOnly,
        };
        assert_eq!(ro.actor_label().as_deref(), Some("Agent #1"));
        assert!(check_tool_allowed(&ro, "list_boards", ToolClass::Read, &json!({}), false).is_ok());
        assert_eq!(
            check_tool_allowed(&ro, "vault_list_mounted", ToolClass::Read, &json!({}), false)
                .unwrap_err(),
            "MCP vault read tools are disabled by trust policy"
        );
        assert!(
            check_tool_allowed(&ro, "vault_list_mounted", ToolClass::Read, &json!({}), true).is_ok()
        );
        assert_eq!(
            check_tool_allowed(&ro, "add_board_card", ToolClass::Write, &json!({}), false)
                .unwrap_err(),
            "MCP tool denied by read_only trust policy"
        );
        assert_eq!(
            check_tool_allowed(&ro, "delete_book", ToolClass::Confirm, &json!({}), false)
                .unwrap_err(),
            "MCP tool denied by read_only trust policy"
        );

        let shared = McpCaller {
            principal_id: "shared:test".to_string(),
            agent_id: None,
            external_label: None,
            tier: McpTrustTier::Standard,
        };
        assert_eq!(shared.actor_label(), None);

        let bcw = McpCaller {
            principal_id: "agent:2:test".to_string(),
            agent_id: Some(2),
            external_label: None,
            tier: McpTrustTier::BoardsCalendarWrite,
        };
        assert_eq!(
            check_tool_allowed(&bcw, "vault_read_note", ToolClass::Read, &json!({}), false)
                .unwrap_err(),
            "MCP vault read tools are disabled by trust policy"
        );
        assert!(
            check_tool_allowed(&bcw, "vault_read_note", ToolClass::Read, &json!({}), true).is_ok()
        );
        assert!(check_tool_allowed(&bcw, "add_board_card", ToolClass::Write, &json!({}), false).is_ok());
        assert!(
            check_tool_allowed(&bcw, "create_board_group", ToolClass::Write, &json!({}), false)
                .is_ok()
        );
        assert!(
            check_tool_allowed(&bcw, "rename_board_group", ToolClass::Write, &json!({}), false)
                .is_ok()
        );
        assert!(
            check_tool_allowed(&bcw, "move_board_to_group", ToolClass::Write, &json!({}), false)
                .is_ok()
        );
        assert!(
            check_tool_allowed(&bcw, "move_board_group", ToolClass::Write, &json!({}), false)
                .is_ok()
        );
        for added_tool in [
            "create_column",
            "rename_column",
            "move_column",
            "rename_board",
            "duplicate_board",
            "create_board_template",
            "create_board_assignee",
            "set_board_card_forgejo_ref",
            "move_board_card",
            "add_board_card_assignee",
        ] {
            assert!(
                check_tool_allowed(&bcw, added_tool, ToolClass::Write, &json!({}), false).is_ok(),
                "{added_tool} should be allowed for BoardsCalendarWrite"
            );
        }
        assert!(
            check_tool_allowed(&bcw, "add_calendar_event", ToolClass::Write, &json!({}), false)
                .is_ok()
        );
        assert!(
            check_tool_allowed(&bcw, "sync_kanban_snapshot", ToolClass::Write, &json!({}), false)
                .is_ok()
        );
        assert!(check_tool_allowed(
            &bcw,
            "sync_kanban_snapshot",
            ToolClass::Write,
            &json!({"archive_missing": false}),
            false,
        )
        .is_ok());
        assert!(check_tool_allowed(
            &bcw,
            "sync_kanban_snapshot",
            ToolClass::Write,
            &json!({"archive_missing": null}),
            false,
        )
        .is_ok());

        for bad_args in [
            json!("not-an-object"),
            json!({"archive_missing": true}),
            json!({"archive_missing": "false"}),
            json!({"archive_missing": 1}),
        ] {
            assert_eq!(
                check_tool_allowed(&bcw, "sync_kanban_snapshot", ToolClass::Write, &bad_args, false)
                    .unwrap_err(),
                "MCP tool denied by boards_calendar_write trust policy"
            );
        }

        // patch_board_card: allowed keys ok; assignees, assignee, unknown keys, non-object denied
        assert!(check_tool_allowed(
            &bcw,
            "patch_board_card",
            ToolClass::Write,
            &json!({"id": 1, "title": "Updated", "day": "2026-12-26", "column_id": 2, "index": 0}),
            false,
        )
        .is_ok());
        for bad_patch in [
            json!("not-an-object"),
            json!({"id": 1, "assignees": ["me"]}),
            json!({"id": 1, "assignee": "me"}),
            json!({"id": 1, "assignee": null}),
            json!({"id": 1, "unknown_field": true}),
        ] {
            assert_eq!(
                check_tool_allowed(&bcw, "patch_board_card", ToolClass::Write, &bad_patch, false)
                    .unwrap_err(),
                "MCP tool denied by boards_calendar_write trust policy"
            );
        }

        // bulk_update_board_cards: positive allowlist over patch
        for ok_bulk in [
            json!({"board_id": 1, "card_ids": [1], "patch": {"kind": "move_column", "column_id": 2}}),
            json!({"board_id": 1, "card_ids": [1], "patch": {"kind": "set_priority", "priority": 3}}),
            json!({"board_id": 1, "card_ids": [1], "patch": {"kind": "set_completed", "completed": true}}),
            json!({"board_id": 1, "card_ids": [1], "patch": {"kind": "update_assignees", "mode": "add", "assignees": ["me"]}}),
        ] {
            assert!(
                check_tool_allowed(&bcw, "bulk_update_board_cards", ToolClass::Write, &ok_bulk, false)
                    .is_ok(),
                "expected allowed: {ok_bulk}"
            );
        }
        for bad_bulk in [
            json!("not-an-object"),
            json!({"board_id": 1, "card_ids": [1]}),
            json!({"board_id": 1, "card_ids": [1], "patch": {"kind": "archive"}}),
            json!({"board_id": 1, "card_ids": [1], "patch": {"kind": "update_assignees", "mode": "replace", "assignees": []}}),
            json!({"board_id": 1, "card_ids": [1], "patch": {"kind": "update_assignees", "mode": "clear", "assignees": []}}),
            json!({"board_id": 1, "card_ids": [1], "patch": {"kind": "update_assignees", "mode": "ADD", "assignees": ["me"]}}),
            json!({"board_id": 1, "card_ids": [1], "patch": {"kind": "update_assignees", "mode": "add", "assignees": ["me"], "extra": 1}}),
            json!({"board_id": 1, "card_ids": [1], "patch": {"kind": "MoveColumn", "column_id": 2}}),
            json!({"board_id": 1, "card_ids": [1], "patch": {"kind": 123}}),
            json!({"board_id": 1, "card_ids": [1], "patch": {"kind": "set_completed", "completed": true, "extra": 1}}),
        ] {
            assert_eq!(
                check_tool_allowed(&bcw, "bulk_update_board_cards", ToolClass::Write, &bad_bulk, false)
                    .unwrap_err(),
                "MCP tool denied by boards_calendar_write trust policy",
                "expected denied: {bad_bulk}"
            );
        }

        // Removed assignee/wipe tools + non-allowlisted tools + Confirm tools denied
        for denied in [
            ("set_board_card_assignee", ToolClass::Write),
            ("place_board_card", ToolClass::Write),
            ("archive_board_card", ToolClass::Write),
            ("remove_board_card_assignee", ToolClass::Write),
            ("set_board_card_assignees", ToolClass::Write),
            ("save_draft", ToolClass::Write),
            ("delete_book", ToolClass::Confirm),
            ("delete_board_template", ToolClass::Confirm),
            ("delete_board_assignee", ToolClass::Confirm),
            ("delete_focus_line", ToolClass::Confirm),
            ("delete_mastery_item", ToolClass::Confirm),
        ] {
            assert_eq!(
                check_tool_allowed(&bcw, denied.0, denied.1, &json!({}), false).unwrap_err(),
                "MCP tool denied by boards_calendar_write trust policy"
            );
        }
    }

    #[test]
    fn trust_store_hashes_tokens_persists_atomically_and_revokes_live() {
        let dir = std::env::temp_dir().join(format!("valdorian-trust-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("mkdir");
        let store = McpTrustStore::open(&dir, None);
        let legacy = "b".repeat(64);

        let created = store
            .create_agent_token(7, McpTrustTier::ReadOnly)
            .expect("create token");
        assert_eq!(created.token.len(), 64);

        // Disk file never contains plaintext token
        let raw_file = std::fs::read_to_string(dir.join(TRUST_FILENAME)).expect("read disk");
        assert!(!raw_file.contains(&created.token));
        assert!(raw_file.contains(&sha256_hex(&created.token)));

        // Resolve per-agent token
        assert_eq!(
            store.resolve_caller(&created.token, &legacy),
            Some(McpCaller {
                principal_id: format!("agent:7:{}", sha256_hex(&created.token)),
                agent_id: Some(7),
                external_label: None,
                tier: McpTrustTier::ReadOnly,
            })
        );

        // Resolve legacy token with live global_tier change
        store
            .set_global_tier(McpTrustTier::BoardsCalendarWrite)
            .expect("set tier");
        assert_eq!(
            store.resolve_caller(&legacy, &legacy),
            Some(McpCaller {
                principal_id: format!("shared:{}", sha256_hex(&legacy)),
                agent_id: None,
                external_label: None,
                tier: McpTrustTier::BoardsCalendarWrite,
            })
        );

        // Live revocation takes effect immediately
        assert!(store.revoke_agent_token(7).expect("revoke"));
        assert_eq!(store.resolve_caller(&created.token, &legacy), None);

        // Default allow_vault_read is false; toggling persists atomically
        assert!(!store.allow_vault_read());
        assert!(!store.policy_view().expect("view").allow_vault_read);
        let updated_view = store.set_allow_vault_read(true).expect("enable vault read");
        assert!(updated_view.allow_vault_read);
        assert!(store.allow_vault_read());

        // Reload from disk preserves global tier, allow_vault_read, and revoked state
        let reloaded = McpTrustStore::open(&dir, None);
        let view = reloaded.policy_view().expect("view");
        assert_eq!(view.global_tier, McpTrustTier::BoardsCalendarWrite);
        assert!(view.allow_vault_read);
        assert!(view.agent_tokens.is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn trust_store_open_defaults_standard_only_on_not_found_and_fails_closed_otherwise() {
        // 1. NotFound -> Standard
        let dir_missing =
            std::env::temp_dir().join(format!("valdorian-trust-missing-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir_missing).expect("mkdir");
        let diag = crate::diagnostics::DiagnosticsLog::open(&dir_missing);
        let store_missing = McpTrustStore::open(&dir_missing, Some(&diag));
        let view_missing = store_missing.policy_view().expect("view");
        assert_eq!(view_missing.global_tier, McpTrustTier::Standard);
        assert!(view_missing.agent_tokens.is_empty());
        let _ = std::fs::remove_dir_all(&dir_missing);

        // 2. Corrupt JSON -> ReadOnly + WARN
        let dir_corrupt =
            std::env::temp_dir().join(format!("valdorian-trust-corrupt-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir_corrupt).expect("mkdir");
        std::fs::write(dir_corrupt.join(TRUST_FILENAME), "{not-valid-json").expect("write");
        let diag_corrupt = crate::diagnostics::DiagnosticsLog::open(&dir_corrupt);
        let store_corrupt = McpTrustStore::open(&dir_corrupt, Some(&diag_corrupt));
        let view_corrupt = store_corrupt.policy_view().expect("view");
        assert_eq!(view_corrupt.global_tier, McpTrustTier::ReadOnly);
        assert!(view_corrupt.agent_tokens.is_empty());
        let log_text = std::fs::read_to_string(diag_corrupt.path_string()).expect("read log");
        assert!(log_text.contains("[WARN] [mcp]"), "log: {log_text}");
        let _ = std::fs::remove_dir_all(&dir_corrupt);

        // 3. Oversized file -> ReadOnly
        let dir_big =
            std::env::temp_dir().join(format!("valdorian-trust-big-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir_big).expect("mkdir");
        std::fs::write(
            dir_big.join(TRUST_FILENAME),
            vec![b' '; (MAX_TRUST_FILE_BYTES + 16) as usize],
        )
        .expect("write big");
        let store_big = McpTrustStore::open(&dir_big, None);
        let view_big = store_big.policy_view().expect("view");
        assert_eq!(view_big.global_tier, McpTrustTier::ReadOnly);
        assert!(view_big.agent_tokens.is_empty());
        let _ = std::fs::remove_dir_all(&dir_big);

        // 4. Symlink -> ReadOnly
        #[cfg(unix)]
        {
            let dir_sym =
                std::env::temp_dir().join(format!("valdorian-trust-sym-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&dir_sym).expect("mkdir");
            let real_target = dir_sym.join("real_trust.json");
            std::fs::write(&real_target, r#"{"global_tier":"standard","agent_tokens":[]}"#)
                .expect("write target");
            std::os::unix::fs::symlink(&real_target, dir_sym.join(TRUST_FILENAME))
                .expect("symlink");
            let store_sym = McpTrustStore::open(&dir_sym, None);
            let view_sym = store_sym.policy_view().expect("view");
            assert_eq!(view_sym.global_tier, McpTrustTier::ReadOnly);
            assert!(view_sym.agent_tokens.is_empty());
            assert!(view_sym.external_tokens.is_empty());
            let _ = std::fs::remove_dir_all(&dir_sym);
        }
    }

    #[test]
    fn external_tokens_default_readonly_validate_labels_enforce_cap_resolve_and_revoke() {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-trust-external-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).expect("mkdir");
        let store = McpTrustStore::open(&dir, None);
        let legacy = "c".repeat(64);

        // Reject invalid labels
        assert!(store.create_external_token("", None).is_err());
        assert!(store.create_external_token("   ", None).is_err());
        assert!(store.create_external_token("Antigravity\nEvil", None).is_err());
        assert!(store.create_external_token("Tab\tChar", None).is_err());
        assert!(store.create_external_token(&"x".repeat(65), None).is_err());

        // Default tier is ReadOnly, 64-char hex token, SHA-256 on disk, omitted from view
        let created = store
            .create_external_token("  Antigravity IDE  ", None)
            .expect("create external token");
        assert_eq!(created.token.len(), 64);
        assert_eq!(created.record.label, "Antigravity IDE");
        assert_eq!(created.record.tier, McpTrustTier::ReadOnly);
        assert!(uuid::Uuid::parse_str(&created.record.id).is_ok());

        let raw_file = std::fs::read_to_string(dir.join(TRUST_FILENAME)).expect("read disk");
        assert!(!raw_file.contains(&created.token));
        assert!(raw_file.contains(&sha256_hex(&created.token)));

        let view = store.policy_view().expect("view");
        assert_eq!(view.external_tokens.len(), 1);
        let view_json = serde_json::to_string(&view).expect("serialize view");
        assert!(!view_json.contains("tokenSha256"));
        assert!(!view_json.contains("token_sha256"));
        assert!(!view_json.contains(&sha256_hex(&created.token)));

        // Resolve external token returns external_label and actor_label
        let caller = store
            .resolve_caller(&created.token, &legacy)
            .expect("resolve external");
        assert_eq!(caller.agent_id, None);
        assert_eq!(caller.external_label.as_deref(), Some("Antigravity IDE"));
        assert_eq!(caller.tier, McpTrustTier::ReadOnly);
        assert_eq!(
            caller.actor_label().as_deref(),
            Some("External: Antigravity IDE")
        );

        // Revoke non-existent returns false; revoke real id returns true and invalidates immediately
        assert!(!store
            .revoke_external_token(&uuid::Uuid::new_v4().to_string())
            .expect("revoke missing"));
        assert!(store
            .revoke_external_token(&created.record.id)
            .expect("revoke existing"));
        assert_eq!(store.resolve_caller(&created.token, &legacy), None);
        assert!(store.policy_view().expect("view").external_tokens.is_empty());

        // Enforce MAX_EXTERNAL_TOKENS cap (64)
        for idx in 0..MAX_EXTERNAL_TOKENS {
            let tier = if idx % 2 == 0 {
                None
            } else {
                Some(McpTrustTier::BoardsCalendarWrite)
            };
            store
                .create_external_token(&format!("Client {idx}"), tier)
                .expect("under cap");
        }
        let err = store
            .create_external_token("Overflow Client", None)
            .expect_err("must enforce cap 64");
        assert!(err.contains("64"));

        // Reload from disk preserves all 64 records
        let reloaded = McpTrustStore::open(&dir, None);
        assert_eq!(
            reloaded.policy_view().expect("reloaded view").external_tokens.len(),
            MAX_EXTERNAL_TOKENS
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn load_disk_file_drops_malformed_external_tokens_and_fail_closed_clears_all() {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-trust-malformed-ext-{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).expect("mkdir");

        let valid_id = uuid::Uuid::new_v4().to_string();
        let valid_hash = sha256_hex("good-external-token");
        let payload = json!({
            "global_tier": "standard",
            "agent_tokens": [],
            "external_tokens": [
                {
                    "id": valid_id,
                    "label": "Valid Client",
                    "tier": "read_only",
                    "token_sha256": valid_hash,
                    "created_at": "2026-12-16T00:00:00Z"
                },
                {
                    "id": "not-a-uuid",
                    "label": "Bad UUID",
                    "tier": "read_only",
                    "token_sha256": valid_hash,
                    "created_at": "2026-12-16T00:00:00Z"
                },
                {
                    "id": uuid::Uuid::new_v4().to_string(),
                    "label": "Bad\nNewline",
                    "tier": "read_only",
                    "token_sha256": valid_hash,
                    "created_at": "2026-12-16T00:00:00Z"
                },
                {
                    "id": uuid::Uuid::new_v4().to_string(),
                    "label": "x".repeat(65),
                    "tier": "read_only",
                    "token_sha256": valid_hash,
                    "created_at": "2026-12-16T00:00:00Z"
                },
                {
                    "id": uuid::Uuid::new_v4().to_string(),
                    "label": "Bad Hash Uppercase",
                    "tier": "read_only",
                    "token_sha256": "A".repeat(64),
                    "created_at": "2026-12-16T00:00:00Z"
                },
                {
                    "id": valid_id,
                    "label": "Duplicate ID",
                    "tier": "standard",
                    "token_sha256": valid_hash,
                    "created_at": "2026-12-16T00:00:00Z"
                }
            ]
        });
        std::fs::write(
            dir.join(TRUST_FILENAME),
            serde_json::to_vec_pretty(&payload).expect("json"),
        )
        .expect("write");

        let store = McpTrustStore::open(&dir, None);
        let view = store.policy_view().expect("view");
        assert_eq!(view.external_tokens.len(), 1);
        assert_eq!(view.external_tokens[0].label, "Valid Client");

        // Fail-closed disk file clears external_tokens and disables allow_vault_read
        let fc = fail_closed_disk_file(None, "test fail-closed");
        assert_eq!(fc.global_tier, McpTrustTier::ReadOnly);
        assert!(!fc.allow_vault_read);
        assert!(fc.agent_tokens.is_empty());
        assert!(fc.external_tokens.is_empty());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
