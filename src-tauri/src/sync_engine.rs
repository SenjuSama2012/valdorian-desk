use std::collections::HashSet;
use std::future::Future;
use std::path::Path;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex as StdMutex};

use focus_core::{ApplyOutcome, DecryptedRemoteDelta, Store, SyncOp, SyncQuarantineRecord};
use serde::{Deserialize, Serialize};
use tokio::sync::{Mutex as AsyncMutex, Notify};

use crate::auth::{AuthClientState, AuthTokenError};
use crate::net_guard::build_guarded_client;
use crate::sync_crypto::{
    SyncRecoveryKey, decrypt_delta, delta_aad, encrypt_delta, make_key_check_blob,
    render_qr_png_base64, verify_key_check_blob,
};

const SYNC_KEYCHAIN_SERVICE: &str = "valdorian-desk.sync-key";
const MAX_PUSH_BATCH_DELTAS: usize = 100;
const MAX_PUSH_BATCH_BYTES: usize = 3_500_000; // 3.5 MiB serialized JSON cap (under server 4 MiB limit)
const MAX_SYNC_JSON_BYTES: usize = 8 * 1024 * 1024; // 8 MiB pull response safety bound
const MAX_SYNC_ERROR_BODY_BYTES: usize = 4096;
const MAX_REJECTED_ENTITY_TYPES: usize = 64;

const ERR_INVALID_ENTITY_TYPE: &str = "SYNC_ERR:INVALID_ENTITY_TYPE";
const ERR_UNREACHABLE: &str = "SYNC_ERR:UNREACHABLE";
const ERR_UNAUTHORIZED: &str = "SYNC_ERR:UNAUTHORIZED";
const ERR_PROTOCOL_MISMATCH: &str = "SYNC_ERR:PROTOCOL_MISMATCH";
const ERR_OTHER_HTTP_PREFIX: &str = "SYNC_ERR:HTTP:";

#[derive(Debug, Clone, PartialEq, Eq)]
enum PushBatchError {
    InvalidEntityType,
    Unreachable,
    Unauthorized,
    ProtocolMismatch,
    OtherHttp(u16),
}

fn classify_push_error(err: &str) -> PushBatchError {
    if err == ERR_INVALID_ENTITY_TYPE || err.to_ascii_lowercase().contains("invalid entity_type") {
        return PushBatchError::InvalidEntityType;
    }
    if err == ERR_UNREACHABLE || err.contains("Could not reach Sync Server") {
        return PushBatchError::Unreachable;
    }
    if err == ERR_UNAUTHORIZED || err == "Unauthorized" {
        return PushBatchError::Unauthorized;
    }
    if err == ERR_PROTOCOL_MISMATCH {
        return PushBatchError::ProtocolMismatch;
    }
    if let Some(code) = err
        .strip_prefix(ERR_OTHER_HTTP_PREFIX)
        .and_then(|s| s.parse::<u16>().ok())
    {
        return PushBatchError::OtherHttp(code);
    }
    PushBatchError::OtherHttp(0)
}

fn friendly_sync_error(err: &str) -> String {
    if err == ERR_UNAUTHORIZED || err == "Unauthorized" {
        return "Your sync session expired. Sign in again in Settings to resume syncing."
            .to_string();
    }
    if err == ERR_PROTOCOL_MISMATCH {
        return "This app needs a newer sync server. Your existing records are still on this computer. Update the sync server, then sync again."
            .to_string();
    }
    if err == ERR_UNREACHABLE || err.contains("Could not reach Sync Server") {
        return "Could not reach the sync server. Check that it is on, and that this computer can open the address in Settings."
            .to_string();
    }
    if err == ERR_INVALID_ENTITY_TYPE || err.to_ascii_lowercase().contains("invalid entity_type") {
        return "Some items need a newer sync server before they can sync.".to_string();
    }
    if let Some(code) = err
        .strip_prefix(ERR_OTHER_HTTP_PREFIX)
        .and_then(|s| s.parse::<u16>().ok())
    {
        return format!("Sync push failed (HTTP {code})");
    }
    if err.starts_with("SYNC_ERR:") {
        return "Sync failed. Try again in a moment.".to_string();
    }
    err.to_string()
}

fn human_entity_label(entity_type: &str) -> String {
    match entity_type {
        "board_assignee" => "Assignees".to_string(),
        "board_template" => "Board templates".to_string(),
        "mastery_item" => "Mastery items".to_string(),
        other => {
            let cleaned: String = other
                .chars()
                .map(|c| {
                    if c.is_ascii_alphanumeric() {
                        c.to_ascii_lowercase()
                    } else {
                        ' '
                    }
                })
                .collect();
            let words: Vec<&str> = cleaned.split_whitespace().collect();
            if words.is_empty() {
                "Some items".to_string()
            } else {
                let joined = words.join(" ");
                let mut chars = joined.chars();
                match chars.next() {
                    Some(first) => format!("{}{}", first.to_ascii_uppercase(), chars.as_str()),
                    None => "Some items".to_string(),
                }
            }
        }
    }
}

fn format_held_notice(rejected_types: &[String]) -> String {
    let labels: Vec<String> = rejected_types
        .iter()
        .map(|t| human_entity_label(t))
        .collect();
    let joined = match labels.as_slice() {
        [] => "Some items".to_string(),
        [one] => one.clone(),
        [a, b] => format!("{a} and {b}"),
        many => {
            let last = &many[many.len() - 1];
            let init = many[..many.len() - 1].join(", ");
            format!("{init}, and {last}")
        }
    };
    format!(
        "{joined} are saved on this computer. They will sync to your other devices after you update the sync server. Everything else is syncing."
    )
}

fn format_quarantined_notice(records: &[SyncQuarantineRecord]) -> Option<String> {
    let count = records.len();
    if count == 0 {
        return None;
    }
    let mut unique_ids: Vec<&str> = Vec::new();
    for rec in records {
        if !unique_ids.contains(&rec.entity_sync_id.as_str()) {
            unique_ids.push(rec.entity_sync_id.as_str());
        }
    }
    let shown: Vec<&str> = unique_ids.iter().copied().take(3).collect();
    let id_summary = if unique_ids.len() > 3 {
        format!("{}, and {} more", shown.join(", "), unique_ids.len() - 3)
    } else {
        shown.join(", ")
    };
    let noun = if count == 1 { "record" } else { "records" };
    Some(format!(
        "Skipped {count} unreadable older sync {noun} ({id_summary}). Newer updates and all other items synced."
    ))
}

async fn read_bounded_error_body(mut resp: reqwest::Response) -> Vec<u8> {
    let mut buf = Vec::new();
    while let Ok(Some(chunk)) = resp.chunk().await {
        let remaining = MAX_SYNC_ERROR_BODY_BYTES.saturating_sub(buf.len());
        if remaining == 0 {
            break;
        }
        let take = chunk.len().min(remaining);
        buf.extend_from_slice(&chunk[..take]);
        if buf.len() >= MAX_SYNC_ERROR_BODY_BYTES {
            break;
        }
    }
    buf
}

fn classify_http_error(status: u16, body_bytes: &[u8]) -> String {
    if status == 400 {
        if let Ok(val) = serde_json::from_slice::<serde_json::Value>(body_bytes) {
            if let Some(msg) = val.get("error").and_then(|v| v.as_str()) {
                if msg.to_ascii_lowercase().contains("invalid entity_type") {
                    return ERR_INVALID_ENTITY_TYPE.to_string();
                }
            }
        }
    }
    if status == 401 || status == 403 {
        return ERR_UNAUTHORIZED.to_string();
    }
    if status == 404 || status == 426 {
        return ERR_PROTOCOL_MISMATCH.to_string();
    }
    format!("{ERR_OTHER_HTTP_PREFIX}{status}")
}

pub type SyncFuture<'a, T> = Pin<Box<dyn Future<Output = Result<T, String>> + Send + 'a>>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeyCheckBlob {
    pub nonce_b64: String,
    pub ciphertext_b64: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PutKeyCheckOutcome {
    Created,
    AlreadyExists,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PullDeltaItem {
    #[serde(default)]
    pub seq: i64,
    pub delta_id: String,
    pub entity_type: String,
    pub entity_sync_id: String,
    pub op: String,
    pub hlc: String,
    pub nonce_b64: String,
    pub ciphertext_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PullDeltasResponse {
    pub deltas: Vec<PullDeltaItem>,
    pub next_cursor: i64,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PushDeltaItem {
    pub delta_id: String,
    pub entity_type: String,
    pub entity_sync_id: String,
    pub op: String,
    pub hlc: String,
    pub nonce_b64: String,
    pub ciphertext_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PushDeltasResponse {
    pub accepted_ids: Vec<String>,
    pub account_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncQuotaResponse {
    pub total_bytes: u64,
    pub quota_bytes: u64,
}

pub trait SyncServerPort: Send + Sync {
    fn get_key_check<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        token: &'a str,
    ) -> SyncFuture<'a, Option<KeyCheckBlob>>;

    fn put_key_check<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        token: &'a str,
        body: KeyCheckBlob,
    ) -> SyncFuture<'a, PutKeyCheckOutcome>;

    fn pull_deltas<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        token: &'a str,
        after_seq: i64,
        limit: usize,
        exclude_self: bool,
    ) -> SyncFuture<'a, PullDeltasResponse>;

    fn push_deltas<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        token: &'a str,
        batch: Vec<PushDeltaItem>,
    ) -> SyncFuture<'a, PushDeltasResponse>;

    fn status<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        token: &'a str,
    ) -> SyncFuture<'a, SyncQuotaResponse>;
}

pub trait RecoveryKeyVault: Send + Sync {
    fn load_key(&self, account_id: &str) -> Option<SyncRecoveryKey>;
    fn store_key(&self, account_id: &str, key: &SyncRecoveryKey) -> bool;
    fn clear_key(&self, account_id: &str);
}

#[derive(Default)]
pub struct HttpSyncServerAdapter;

async fn read_bounded_json<T: serde::de::DeserializeOwned>(
    mut resp: reqwest::Response,
    max_bytes: usize,
    err_msg: &str,
) -> Result<T, String> {
    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|_| err_msg.to_string())? {
        if buf.len().saturating_add(chunk.len()) > max_bytes {
            return Err("Sync Server response exceeded size limit".to_string());
        }
        buf.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&buf).map_err(|_| err_msg.to_string())
}

impl SyncServerPort for HttpSyncServerAdapter {
    fn get_key_check<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        token: &'a str,
    ) -> SyncFuture<'a, Option<KeyCheckBlob>> {
        Box::pin(async move {
            let client = build_guarded_client(server_url, allow_local_http)?;
            let url = format!("{}/v1/sync/key-check", server_url.trim_end_matches('/'));
            let resp = client
                .get(&url)
                .bearer_auth(token)
                .send()
                .await
                .map_err(|_| "Could not reach Sync Server".to_string())?;
            if resp.status() == reqwest::StatusCode::NOT_FOUND {
                return Ok(None);
            }
            if !resp.status().is_success() {
                return Err(format!(
                    "Failed to fetch key verification blob (HTTP {})",
                    resp.status().as_u16()
                ));
            }
            let blob: KeyCheckBlob =
                read_bounded_json(resp, 64 * 1024, "Invalid key check response").await?;
            Ok(Some(blob))
        })
    }

    fn put_key_check<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        token: &'a str,
        body: KeyCheckBlob,
    ) -> SyncFuture<'a, PutKeyCheckOutcome> {
        Box::pin(async move {
            let client = build_guarded_client(server_url, allow_local_http)?;
            let url = format!("{}/v1/sync/key-check", server_url.trim_end_matches('/'));
            let resp = client
                .put(&url)
                .bearer_auth(token)
                .json(&body)
                .send()
                .await
                .map_err(|_| "Could not reach Sync Server".to_string())?;
            if resp.status() == reqwest::StatusCode::CONFLICT {
                return Ok(PutKeyCheckOutcome::AlreadyExists);
            }
            if !resp.status().is_success() {
                return Err(format!(
                    "Failed to initialize E2EE key check (HTTP {})",
                    resp.status().as_u16()
                ));
            }
            Ok(PutKeyCheckOutcome::Created)
        })
    }

    fn pull_deltas<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        token: &'a str,
        after_seq: i64,
        limit: usize,
        exclude_self: bool,
    ) -> SyncFuture<'a, PullDeltasResponse> {
        Box::pin(async move {
            let client = build_guarded_client(server_url, allow_local_http)?;
            let base = server_url.trim_end_matches('/');
            let pull_url = format!(
                "{base}/v1/sync/pull?cursor={after_seq}&limit={limit}&exclude_self={exclude_self}"
            );
            let resp = client
                .get(&pull_url)
                .bearer_auth(token)
                .send()
                .await
                .map_err(|_| ERR_UNREACHABLE.to_string())?;
            if !resp.status().is_success() {
                let status = resp.status().as_u16();
                let body = read_bounded_error_body(resp).await;
                return Err(classify_http_error(status, &body));
            }
            read_bounded_json(resp, MAX_SYNC_JSON_BYTES, "Invalid sync pull response").await
        })
    }

    fn push_deltas<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        token: &'a str,
        batch: Vec<PushDeltaItem>,
    ) -> SyncFuture<'a, PushDeltasResponse> {
        Box::pin(async move {
            let client = build_guarded_client(server_url, allow_local_http)?;
            let push_url = format!("{}/v1/sync/push", server_url.trim_end_matches('/'));
            let resp = client
                .post(&push_url)
                .bearer_auth(token)
                .json(&serde_json::json!({ "deltas": batch }))
                .send()
                .await
                .map_err(|_| ERR_UNREACHABLE.to_string())?;
            if !resp.status().is_success() {
                let status = resp.status().as_u16();
                let body = read_bounded_error_body(resp).await;
                return Err(classify_http_error(status, &body));
            }
            read_bounded_json(resp, 1024 * 1024, "Invalid sync push response").await
        })
    }

    fn status<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        token: &'a str,
    ) -> SyncFuture<'a, SyncQuotaResponse> {
        Box::pin(async move {
            let client = build_guarded_client(server_url, allow_local_http)?;
            let status_url = format!("{}/v1/sync/status", server_url.trim_end_matches('/'));
            let resp = client
                .get(&status_url)
                .bearer_auth(token)
                .send()
                .await
                .map_err(|_| ERR_UNREACHABLE.to_string())?;
            if !resp.status().is_success() {
                let status = resp.status().as_u16();
                let body = read_bounded_error_body(resp).await;
                return Err(classify_http_error(status, &body));
            }
            read_bounded_json(resp, 64 * 1024, "Invalid sync status response").await
        })
    }
}

#[derive(Default)]
pub struct KeyringRecoveryKeyVault;

impl RecoveryKeyVault for KeyringRecoveryKeyVault {
    fn load_key(&self, account_id: &str) -> Option<SyncRecoveryKey> {
        keychain_load_sync_key(account_id)
    }

    fn store_key(&self, account_id: &str, key: &SyncRecoveryKey) -> bool {
        keychain_store_sync_key(account_id, key)
    }

    fn clear_key(&self, account_id: &str) {
        keychain_delete_sync_key(account_id);
    }
}

pub fn keychain_store_sync_key(account_id: &str, key: &SyncRecoveryKey) -> bool {
    let key_name = format!("recovery-key:{account_id}");
    let Ok(entry) = keyring::Entry::new(SYNC_KEYCHAIN_SERVICE, &key_name) else {
        return false;
    };
    let hex = key.to_hex();
    entry.set_password(&hex).is_ok()
}

pub fn keychain_load_sync_key(account_id: &str) -> Option<SyncRecoveryKey> {
    let key_name = format!("recovery-key:{account_id}");
    let entry = keyring::Entry::new(SYNC_KEYCHAIN_SERVICE, &key_name).ok()?;
    let hex = entry.get_password().ok()?;
    SyncRecoveryKey::from_hex(&hex).ok()
}

pub fn keychain_delete_sync_key(account_id: &str) {
    let key_name = format!("recovery-key:{account_id}");
    if let Ok(entry) = keyring::Entry::new(SYNC_KEYCHAIN_SERVICE, &key_name) {
        let _ = entry.delete_credential();
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct RecoveryKeyDto {
    pub formatted_key: String,
    pub qr_png_base64: String,
}

impl std::fmt::Debug for RecoveryKeyDto {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RecoveryKeyDto")
            .field("formatted_key", &"[REDACTED]")
            .field("qr_png_base64", &"[REDACTED]")
            .finish()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncStatusDto {
    pub enabled: bool,
    pub key_loaded: bool,
    pub server_key_check_initialized: Option<bool>,
    pub syncing: bool,
    pub last_synced_at: Option<String>,
    pub pending_outbox_count: usize,
    pub last_error: Option<String>,
    pub held_entity_types: Vec<String>,
    pub held_notice: Option<String>,
    pub quarantined_count: usize,
    pub quarantined_notice: Option<String>,
    pub deferred_count: usize,
    pub deferred_notice: Option<String>,
    pub account_bytes: Option<u64>,
    pub quota_bytes: Option<u64>,
}

#[derive(Default)]
struct SyncRam {
    key: Option<SyncRecoveryKey>,
    syncing: bool,
    last_error: Option<String>,
    held_entity_types: Vec<String>,
    held_notice: Option<String>,
    account_bytes: Option<u64>,
    quota_bytes: Option<u64>,
    server_key_check_initialized: Option<bool>,
}

pub struct SyncEngineState {
    ram: StdMutex<SyncRam>,
    sync_lock: AsyncMutex<()>,
    write_notify: Arc<Notify>,
    focus_notify: Arc<Notify>,
    session_epoch: AtomicU64,
    server: Arc<dyn SyncServerPort>,
    vault: Arc<dyn RecoveryKeyVault>,
}

impl SyncEngineState {
    pub fn new() -> Self {
        Self::with_ports(
            Arc::new(HttpSyncServerAdapter),
            Arc::new(KeyringRecoveryKeyVault),
        )
    }

    pub fn with_ports(
        server: Arc<dyn SyncServerPort>,
        vault: Arc<dyn RecoveryKeyVault>,
    ) -> Self {
        Self {
            ram: StdMutex::new(SyncRam::default()),
            sync_lock: AsyncMutex::new(()),
            write_notify: Arc::new(Notify::new()),
            focus_notify: Arc::new(Notify::new()),
            session_epoch: AtomicU64::new(0),
            server,
            vault,
        }
    }

    pub fn session_epoch(&self) -> u64 {
        self.session_epoch.load(Ordering::SeqCst)
    }

    pub fn write_notifier(&self) -> Arc<Notify> {
        self.write_notify.clone()
    }

    pub fn focus_notifier(&self) -> Arc<Notify> {
        self.focus_notify.clone()
    }

    pub fn notify_focus(&self) {
        self.focus_notify.notify_one();
    }

    pub fn load_key_if_present(&self, account_id: &str) -> Option<SyncRecoveryKey> {
        if let Ok(g) = self.ram.lock() {
            if let Some(ref k) = g.key {
                return Some(k.clone());
            }
        }
        if let Some(k) = self.vault.load_key(account_id) {
            if let Ok(mut g) = self.ram.lock() {
                g.key = Some(k.clone());
            }
            return Some(k);
        }
        None
    }

    /// Clears RAM key/status, removes key from OS keychain/vault, and bumps `session_epoch`
    /// while holding `ram` (never locking `sync_lock`, preventing deadlock on `SessionRevoked`).
    pub fn clear_key_and_state(&self, account_id: Option<&str>) {
        if let Some(aid) = account_id {
            self.vault.clear_key(aid);
        }
        if let Ok(mut g) = self.ram.lock() {
            self.session_epoch.fetch_add(1, Ordering::SeqCst);
            *g = SyncRam::default();
        } else {
            self.session_epoch.fetch_add(1, Ordering::SeqCst);
        }
    }

    pub fn clear_transient_notices(&self) {
        if let Ok(mut g) = self.ram.lock() {
            g.held_entity_types.clear();
            g.held_notice = None;
        }
    }

    pub fn snapshot_status(&self, store: &Store) -> SyncStatusDto {
        let acct = store.get_sync_account_state().ok().flatten();
        let cursor = store.get_sync_cursor().ok();
        let pending = store.count_outbox().unwrap_or(0);
        let quarantined = store.list_sync_quarantine().unwrap_or_default();
        let quarantined_count = quarantined.len();
        let quarantined_notice = format_quarantined_notice(&quarantined);
        let deferred_count = store.count_sync_deferred().unwrap_or(0);
        let deferred_notice = if deferred_count > 0 {
            Some(format!(
                "{deferred_count} synced {} waiting for parent records to arrive.",
                if deferred_count == 1 {
                    "change is"
                } else {
                    "changes are"
                }
            ))
        } else {
            None
        };
        let key_loaded = acct
            .as_ref()
            .and_then(|a| self.load_key_if_present(&a.account_id))
            .is_some();
        let g = self.ram.lock().ok();
        SyncStatusDto {
            enabled: acct.is_some() && key_loaded,
            key_loaded,
            server_key_check_initialized: g.as_ref().and_then(|r| r.server_key_check_initialized),
            syncing: g.as_ref().is_some_and(|r| r.syncing),
            last_synced_at: cursor.and_then(|c| c.last_synced_at),
            pending_outbox_count: pending,
            last_error: g.as_ref().and_then(|r| r.last_error.clone()),
            held_entity_types: g
                .as_ref()
                .map(|r| r.held_entity_types.clone())
                .unwrap_or_default(),
            held_notice: g.as_ref().and_then(|r| r.held_notice.clone()),
            quarantined_count,
            quarantined_notice,
            deferred_count,
            deferred_notice,
            account_bytes: g.as_ref().and_then(|r| r.account_bytes),
            quota_bytes: g.as_ref().and_then(|r| r.quota_bytes),
        }
    }

    pub async fn probe_server_key_check(
        &self,
        auth: &AuthClientState,
        server_url: &str,
        allow_local_http: bool,
        account_id: &str,
        device_id: &str,
    ) -> Option<bool> {
        let token = auth
            .get_valid_access_token(server_url, allow_local_http, account_id, device_id, false)
            .await
            .ok()?;
        let result = match self
            .server
            .get_key_check(server_url, allow_local_http, &token)
            .await
        {
            Ok(Some(_)) => Some(true),
            Ok(None) => Some(false),
            Err(_) => None,
        };
        if let Ok(mut g) = self.ram.lock() {
            g.server_key_check_initialized = result;
        }
        result
    }

    /// Generates a 256-bit Sync Recovery Key, uploads `PUT /v1/sync/key-check` FIRST,
    /// and persists to vault / RAM ONLY on `Created` (never poisoning vault on `AlreadyExists`/network error).
    pub async fn generate_recovery_key(
        &self,
        auth: &AuthClientState,
        server_url: &str,
        allow_local_http: bool,
        account_id: &str,
        device_id: &str,
    ) -> Result<RecoveryKeyDto, String> {
        let token = auth
            .get_valid_access_token(server_url, allow_local_http, account_id, device_id, false)
            .await
            .map_err(|_| "Please sign in again before generating a Sync Recovery Key".to_string())?;
        let key = SyncRecoveryKey::generate()?;
        let (nonce_b64, ciphertext_b64) = make_key_check_blob(&key, account_id)?;
        let outcome = self
            .server
            .put_key_check(
                server_url,
                allow_local_http,
                &token,
                KeyCheckBlob {
                    nonce_b64,
                    ciphertext_b64,
                },
            )
            .await?;

        if outcome == PutKeyCheckOutcome::AlreadyExists {
            if let Ok(mut g) = self.ram.lock() {
                g.server_key_check_initialized = Some(true);
            }
            return Err(
                "A Sync Recovery Key is already initialized for this account — import it instead"
                    .to_string(),
            );
        }

        let _ = self.vault.store_key(account_id, &key);
        if let Ok(mut g) = self.ram.lock() {
            g.key = Some(key.clone());
            g.server_key_check_initialized = Some(true);
            g.last_error = None;
        }
        let formatted = key.format_crockford();
        let qr_png_base64 = render_qr_png_base64(&formatted)?;
        Ok(RecoveryKeyDto {
            formatted_key: formatted.to_string(),
            qr_png_base64,
        })
    }

    /// Strict Crockford decode + checksum verify -> `GET /v1/sync/key-check` decrypt verify -> save to vault/RAM.
    pub async fn import_recovery_key(
        &self,
        auth: &AuthClientState,
        server_url: &str,
        allow_local_http: bool,
        account_id: &str,
        device_id: &str,
        formatted_key: &str,
    ) -> Result<(), String> {
        // Never echo raw input on error!
        let key = SyncRecoveryKey::parse_crockford(formatted_key)
            .map_err(|_| "Invalid Sync Recovery Key — check spelling and try again".to_string())?;
        let token = auth
            .get_valid_access_token(server_url, allow_local_http, account_id, device_id, false)
            .await
            .map_err(|_| "Please sign in again before importing your Sync Recovery Key".to_string())?;
        let Some(kc) = self
            .server
            .get_key_check(server_url, allow_local_http, &token)
            .await?
        else {
            return Err("No Sync Recovery Key has been initialized on this account yet".to_string());
        };
        verify_key_check_blob(&key, account_id, &kc.nonce_b64, &kc.ciphertext_b64)?;

        let _ = self.vault.store_key(account_id, &key);
        if let Ok(mut g) = self.ram.lock() {
            g.key = Some(key);
            g.server_key_check_initialized = Some(true);
            g.last_error = None;
        }
        Ok(())
    }

    /// Runs one single-flight sync cycle (pre-sync backup -> pull -> backfill -> push).
    pub async fn run_sync_cycle(
        &self,
        auth: &AuthClientState,
        with_store: &(dyn Fn(&mut dyn FnMut(&Store) -> Result<(), String>) -> Result<(), String>
              + Send
              + Sync),
        app_data_dir: &Path,
        joining_existing: bool,
    ) -> Result<bool, String> {
        let _guard = self.sync_lock.lock().await;
        let start_epoch = self.session_epoch();

        let check_epoch = || -> Result<(), String> {
            if self.session_epoch() != start_epoch {
                Err("Sync cancelled because session changed".to_string())
            } else {
                Ok(())
            }
        };

        let mut acct_opt = None;
        let mut cursor_opt = None;
        with_store(&mut |store| {
            check_epoch()?;
            acct_opt = store.get_sync_account_state()?;
            cursor_opt = Some(store.get_sync_cursor()?);
            Ok(())
        })?;

        let Some(acct) = acct_opt else {
            return Err("Not signed into a Sync Account".to_string());
        };
        let Some(key) = self.load_key_if_present(&acct.account_id) else {
            return Err("Sync Recovery Key is not loaded on this device".to_string());
        };
        let dek = key.derive_sync_dek(&acct.account_id)?;

        if let Ok(mut g) = self.ram.lock() {
            check_epoch()?;
            g.syncing = true;
            g.last_error = None;
            g.held_entity_types.clear();
            g.held_notice = None;
        }

        let mut oversized_skipped: usize = 0;
        let mut rejected_types: Vec<String> = Vec::new();

        let result: Result<bool, String> = async {
            let token = match auth
                .get_valid_access_token(
                    &acct.server_url,
                    acct.using_local_http,
                    &acct.account_id,
                    &acct.device_id,
                    false,
                )
                .await
            {
                Ok(t) => t,
                Err(AuthTokenError::SessionRevoked) => {
                    self.clear_key_and_state(Some(&acct.account_id));
                    let _ = with_store(&mut |store| {
                        let _ = store.clear_sync_account_state();
                        let _ = store.clear_sync_state();
                        Ok(())
                    });
                    return Err("Session revoked — please sign in again".to_string());
                }
                Err(AuthTokenError::NeedsReauth) => {
                    return Err("Please sign in again to sync".to_string());
                }
                Err(AuthTokenError::Network(msg)) => return Err(msg),
            };

            check_epoch()?;

            // Pre-sync safety backup before first backfill
            let needs_backfill = cursor_opt.as_ref().is_none_or(|c| !c.initial_backfill);
            if needs_backfill {
                let bak_path = app_data_dir.join("focus.db.pre-sync.bak");
                with_store(&mut |store| {
                    check_epoch()?;
                    store.backup_snapshot(&bak_path)
                })?;
            }

            // 1. Pull remote deltas from last_pulled_seq
            let mut changed = false;
            let mut cur_seq = cursor_opt.as_ref().map(|c| c.last_pulled_seq).unwrap_or(0);
            let mut last_hlc = cursor_opt
                .as_ref()
                .map(|c| c.last_hlc.clone())
                .unwrap_or_default();

            loop {
                check_epoch()?;
                let page = self
                    .server
                    .pull_deltas(
                        &acct.server_url,
                        acct.using_local_http,
                        &token,
                        cur_seq,
                        200,
                        true,
                    )
                    .await?;

                for item in page.deltas {
                    let aad = delta_aad(
                        &acct.account_id,
                        &item.delta_id,
                        &item.entity_type,
                        &item.entity_sync_id,
                        &item.op,
                        &item.hlc,
                    );
                    // Fail closed on AEAD auth error — halt WITHOUT advancing last_pulled_seq!
                    let pt = decrypt_delta(&dek, &aad, &item.nonce_b64, &item.ciphertext_b64)?;
                    let decrypted: DecryptedRemoteDelta = serde_json::from_slice(&pt)
                        .map_err(|_| "Invalid decrypted sync delta JSON".to_string())?;
                    let wire_op = SyncOp::from_legacy_str(&item.op)
                        .map_err(|_| "Invalid outer sync delta op".to_string())?;
                    let dec_op = SyncOp::from_legacy_str(&decrypted.op)
                        .map_err(|_| "Invalid decrypted sync delta op".to_string())?;
                    let op_matches = if SyncOp::from_canonical_str(&item.op).is_ok() {
                        decrypted.op == item.op || (wire_op == dec_op && decrypted.op == "delete")
                    } else {
                        wire_op == dec_op
                    };
                    if decrypted.delta_id != item.delta_id
                        || decrypted.entity_type != item.entity_type
                        || decrypted.entity_sync_id != item.entity_sync_id
                        || !op_matches
                        || decrypted.hlc != item.hlc
                    {
                        return Err(
                            "Sync delta integrity mismatch between outer envelope and ciphertext"
                                .to_string(),
                        );
                    }
                    let mut outcome = ApplyOutcome::Applied;
                    with_store(&mut |store| {
                        check_epoch()?;
                        outcome = store.apply_remote_delta(&decrypted)?;
                        if let ApplyOutcome::Quarantined { ref field_path } = outcome {
                            store.record_sync_quarantine(
                                item.seq,
                                &item.entity_type,
                                &item.entity_sync_id,
                                field_path,
                            )?;
                        }
                        Ok(())
                    })?;
                    if matches!(outcome, ApplyOutcome::Quarantined { .. }) {
                        continue;
                    }
                    if decrypted.hlc > last_hlc {
                        last_hlc = decrypted.hlc;
                    }
                    changed = true;
                }

                cur_seq = page.next_cursor;
                let now_iso = crate::diagnostics::utc_stamp();
                with_store(&mut |store| {
                    check_epoch()?;
                    store.set_sync_cursor(cur_seq, &now_iso, &last_hlc)
                })?;
                if !page.has_more {
                    break;
                }
            }

            with_store(&mut |store| {
                check_epoch()?;
                let drained = store.finalize_deferred_deltas()?;
                if drained > 0 {
                    changed = true;
                }
                if changed {
                    let _ = store.checkpoint_wal_passive();
                }
                Ok(())
            })?;

            // 2. Backfill local rows once (skip unmodified seeded defaults when joining an existing workspace)
            if needs_backfill {
                let dev_id = acct.device_id.clone();
                with_store(&mut |store| {
                    check_epoch()?;
                    let _ = store.backfill_sync_ids(&dev_id, !joining_existing)?;
                    Ok(())
                })?;
            }

            // 3. Push outbox batches capped at <= 100 deltas AND <= 3.5 MiB JSON
            loop {
                check_epoch()?;
                let mut batch = Vec::new();
                with_store(&mut |store| {
                    check_epoch()?;
                    batch = store.list_outbox_batch_excluding(
                        MAX_PUSH_BATCH_DELTAS,
                        &rejected_types,
                    )?;
                    Ok(())
                })?;
                if batch.is_empty() {
                    break;
                }

                let mut wire_deltas = Vec::new();
                let mut est_bytes: usize = 64;
                let mut skipped_in_batch: usize = 0;

                for item in batch {
                    let payload_val: Option<serde_json::Value> = item
                        .payload_json
                        .as_deref()
                        .and_then(|s| serde_json::from_str(s).ok());
                    let envelope = serde_json::json!({
                        "schema_v": 1,
                        "delta_id": item.delta_id,
                        "entity_type": item.entity_type,
                        "entity_sync_id": item.entity_sync_id,
                        "op": item.op,
                        "hlc": item.hlc,
                        "base_hlc": item.base_hlc,
                        "device_name": acct.device_name,
                        "payload": payload_val,
                    });
                    let pt = serde_json::to_vec(&envelope)
                        .map_err(|_| "Failed to serialize sync delta".to_string())?;
                    if pt.len() > 200 * 1024 {
                        // Oversized delta (>200 KiB): skip without blocking outbox and continue loop
                        let skip_id = item.delta_id.clone();
                        let _ = with_store(&mut |store| {
                            check_epoch()?;
                            store.ack_outbox_deltas(&[skip_id.clone()])
                        });
                        skipped_in_batch += 1;
                        oversized_skipped += 1;
                        continue;
                    }
                    let aad = delta_aad(
                        &acct.account_id,
                        &item.delta_id,
                        &item.entity_type,
                        &item.entity_sync_id,
                        &item.op,
                        &item.hlc,
                    );
                    let (nonce_b64, ciphertext_b64) = encrypt_delta(&dek, &aad, &pt)?;
                    let item_bytes = nonce_b64.len() + ciphertext_b64.len() + 256;
                    if !wire_deltas.is_empty() && est_bytes + item_bytes > MAX_PUSH_BATCH_BYTES {
                        break;
                    }
                    est_bytes += item_bytes;
                    wire_deltas.push(PushDeltaItem {
                        delta_id: item.delta_id,
                        entity_type: item.entity_type,
                        entity_sync_id: item.entity_sync_id,
                        op: item.op,
                        hlc: item.hlc,
                        nonce_b64,
                        ciphertext_b64,
                    });
                }

                if wire_deltas.is_empty() {
                    if skipped_in_batch > 0 {
                        continue;
                    }
                    break;
                }

                let sent_ids: HashSet<String> = wire_deltas
                    .iter()
                    .map(|d| d.delta_id.clone())
                    .collect();
                let mut acked_in_iter: usize = 0;
                let mut rejected_added_in_iter: usize = 0;

                match self
                    .server
                    .push_deltas(
                        &acct.server_url,
                        acct.using_local_http,
                        &token,
                        wire_deltas.clone(),
                    )
                    .await
                {
                    Ok(pr) => {
                        if let Ok(mut g) = self.ram.lock() {
                            if self.session_epoch() == start_epoch {
                                g.account_bytes = Some(pr.account_bytes);
                            }
                        }
                        let valid_accepted: Vec<String> = pr
                            .accepted_ids
                            .into_iter()
                            .filter(|id| sent_ids.contains(id))
                            .collect();
                        acked_in_iter += valid_accepted.len();
                        if !valid_accepted.is_empty() {
                            with_store(&mut |store| {
                                check_epoch()?;
                                store.ack_outbox_deltas(&valid_accepted)
                            })?;
                        }
                    }
                    Err(err) if classify_push_error(&err) == PushBatchError::InvalidEntityType => {
                        let mut distinct_types: Vec<String> = Vec::new();
                        for d in &wire_deltas {
                            if !distinct_types.contains(&d.entity_type) {
                                distinct_types.push(d.entity_type.clone());
                            }
                        }
                        if distinct_types.len() == 1 {
                            if let Some(ty) = distinct_types.into_iter().next() {
                                if !rejected_types.contains(&ty) {
                                    rejected_types.push(ty);
                                    rejected_added_in_iter += 1;
                                }
                            }
                        } else {
                            for ty in distinct_types {
                                let sub_batch: Vec<PushDeltaItem> = wire_deltas
                                    .iter()
                                    .filter(|d| d.entity_type == ty)
                                    .cloned()
                                    .collect();
                                let sub_sent_ids: HashSet<String> = sub_batch
                                    .iter()
                                    .map(|d| d.delta_id.clone())
                                    .collect();
                                match self
                                    .server
                                    .push_deltas(
                                        &acct.server_url,
                                        acct.using_local_http,
                                        &token,
                                        sub_batch,
                                    )
                                    .await
                                {
                                    Ok(sub_pr) => {
                                        if let Ok(mut g) = self.ram.lock() {
                                            if self.session_epoch() == start_epoch {
                                                g.account_bytes = Some(sub_pr.account_bytes);
                                            }
                                        }
                                        let valid_accepted: Vec<String> = sub_pr
                                            .accepted_ids
                                            .into_iter()
                                            .filter(|id| sub_sent_ids.contains(id))
                                            .collect();
                                        acked_in_iter += valid_accepted.len();
                                        if !valid_accepted.is_empty() {
                                            with_store(&mut |store| {
                                                check_epoch()?;
                                                store.ack_outbox_deltas(&valid_accepted)
                                            })?;
                                        }
                                    }
                                    Err(sub_err)
                                        if classify_push_error(&sub_err)
                                            == PushBatchError::InvalidEntityType =>
                                    {
                                        if !rejected_types.contains(&ty) {
                                            rejected_types.push(ty);
                                            rejected_added_in_iter += 1;
                                        }
                                    }
                                    Err(sub_err) => {
                                        return Err(friendly_sync_error(&sub_err));
                                    }
                                }
                            }
                        }
                    }
                    Err(err) => {
                        return Err(friendly_sync_error(&err));
                    }
                }

                if rejected_types.len() >= MAX_REJECTED_ENTITY_TYPES {
                    return Err(
                        "Sync stopped because too many item types were rejected by the sync server."
                            .to_string(),
                    );
                }
                if acked_in_iter == 0 && rejected_added_in_iter == 0 {
                    return Err(
                        "Sync server did not acknowledge pushed items. Try syncing again later."
                            .to_string(),
                    );
                }
            }

            // 4. Refresh quota status
            if let Ok(sr) = self
                .server
                .status(&acct.server_url, acct.using_local_http, &token)
                .await
            {
                if let Ok(mut g) = self.ram.lock() {
                    if self.session_epoch() == start_epoch {
                        g.account_bytes = Some(sr.total_bytes);
                        g.quota_bytes = Some(sr.quota_bytes);
                    }
                }
            }

            let now_iso = crate::diagnostics::utc_stamp();
            with_store(&mut |store| {
                check_epoch()?;
                store.set_sync_cursor(cur_seq, &now_iso, &last_hlc)
            })?;
            Ok(changed)
        }
        .await;

        let result = result.map_err(|err| friendly_sync_error(&err));
        if let Ok(mut g) = self.ram.lock() {
            if self.session_epoch() == start_epoch {
                g.syncing = false;
                if let Err(ref err) = result {
                    g.last_error = Some(err.clone());
                } else if !rejected_types.is_empty() {
                    g.held_notice = Some(format_held_notice(&rejected_types));
                    g.held_entity_types = rejected_types;
                    g.last_error = None;
                } else if oversized_skipped > 0 {
                    g.last_error = Some(format!(
                        "Skipped {oversized_skipped} oversized sync item(s) (>200 KiB)"
                    ));
                }
            }
        }
        result
    }
}

#[cfg(test)]
pub(crate) mod test_doubles {
    use std::collections::HashMap;
    use std::sync::Mutex;
    use zeroize::Zeroizing;

    use super::*;

    const ALLOWED_ENTITY_TYPES: &[&str] = &[
        "board_group",
        "board",
        "board_column",
        "board_card",
        "board_card_event",
        "card_diablo_line",
        "calendar_event",
        "focus_sitting",
        "focus_line",
        "draft",
        "book",
        "note",
        "highlight",
    ];

    #[derive(Clone)]
    struct StoredDelta {
        seq: i64,
        account_id: String,
        device_id: String,
        item: PullDeltaItem,
    }

    #[derive(Default)]
    struct ServerData {
        tokens: HashMap<String, (String, String)>, // bearer -> (account_id, device_id)
        refresh_tokens: HashMap<String, (String, String)>, // refresh -> (account_id, device_id)
        revoked_refresh: std::collections::HashSet<String>,
        logout_calls: Vec<(Option<String>, Option<String>)>,
        revoked_devices: Vec<String>,
        key_checks: HashMap<String, KeyCheckBlob>, // account_id -> blob
        deltas: Vec<StoredDelta>,
        next_seq: i64,
        refresh_counter: u64,
        rejected_entity_types: Option<std::collections::HashSet<String>>,
        push_ack_override: Option<Vec<String>>,
    }

    #[derive(Default)]
    pub(crate) struct InMemorySyncServer {
        data: Mutex<ServerData>,
        pull_entered: Mutex<Option<Arc<tokio::sync::Notify>>>,
        pull_release: Mutex<Option<Arc<tokio::sync::Notify>>>,
    }

    impl InMemorySyncServer {
        pub(crate) fn new() -> Self {
            Self::default()
        }

        pub(crate) fn register_token(&self, token: &str, account_id: &str, device_id: &str) {
            if let Ok(mut g) = self.data.lock() {
                g.tokens.insert(
                    token.to_string(),
                    (account_id.to_string(), device_id.to_string()),
                );
            }
        }

        pub(crate) fn register_refresh_token(
            &self,
            refresh_token: &str,
            account_id: &str,
            device_id: &str,
        ) {
            if let Ok(mut g) = self.data.lock() {
                g.refresh_tokens.insert(
                    refresh_token.to_string(),
                    (account_id.to_string(), device_id.to_string()),
                );
            }
        }

        pub(crate) fn revoke_refresh_token(&self, refresh_token: &str) {
            if let Ok(mut g) = self.data.lock() {
                g.refresh_tokens.remove(refresh_token);
                g.revoked_refresh.insert(refresh_token.to_string());
            }
        }

        pub(crate) fn set_pull_barrier(
            &self,
            entered: Arc<tokio::sync::Notify>,
            release: Arc<tokio::sync::Notify>,
        ) {
            if let Ok(mut g) = self.pull_entered.lock() {
                *g = Some(entered);
            }
            if let Ok(mut g) = self.pull_release.lock() {
                *g = Some(release);
            }
        }

        pub(crate) fn logout_calls(&self) -> Vec<(Option<String>, Option<String>)> {
            self.data
                .lock()
                .map(|g| g.logout_calls.clone())
                .unwrap_or_default()
        }

        pub(crate) fn revoked_devices(&self) -> Vec<String> {
            self.data
                .lock()
                .map(|g| g.revoked_devices.clone())
                .unwrap_or_default()
        }

        pub(crate) fn set_rejected_entity_types(&self, types: impl IntoIterator<Item = &'static str>) {
            if let Ok(mut g) = self.data.lock() {
                g.rejected_entity_types = Some(types.into_iter().map(str::to_string).collect());
            }
        }

        pub(crate) fn set_push_ack_override(&self, ids: Option<Vec<String>>) {
            if let Ok(mut g) = self.data.lock() {
                g.push_ack_override = ids;
            }
        }

        pub(crate) fn inject_raw_delta(
            &self,
            account_id: &str,
            device_id: &str,
            mut item: PullDeltaItem,
        ) -> i64 {
            let mut g = self.data.lock().expect("server lock");
            g.next_seq += 1;
            let seq = g.next_seq;
            item.seq = seq;
            g.deltas.push(StoredDelta {
                seq,
                account_id: account_id.to_string(),
                device_id: device_id.to_string(),
                item,
            });
            seq
        }
    }

    impl crate::auth::SyncAuthPort for InMemorySyncServer {
        fn refresh_session<'a>(
            &'a self,
            _server_url: &'a str,
            _allow_local_http: bool,
            refresh_token: &'a str,
        ) -> crate::auth::AuthFuture<'a, Result<crate::auth::RefreshedSession, AuthTokenError>> {
            Box::pin(async move {
                let mut g = self
                    .data
                    .lock()
                    .map_err(|_| AuthTokenError::Network("lock".to_string()))?;
                if g.revoked_refresh.contains(refresh_token) {
                    return Err(AuthTokenError::SessionRevoked);
                }
                let Some((acct, dev)) = g.refresh_tokens.remove(refresh_token) else {
                    return Err(AuthTokenError::SessionRevoked);
                };
                g.refresh_counter += 1;
                let n = g.refresh_counter;
                let new_access = format!("acc-rot-{n}");
                let new_refresh = format!("ref-rot-{n}");
                g.tokens
                    .insert(new_access.clone(), (acct.clone(), dev.clone()));
                g.refresh_tokens.insert(new_refresh.clone(), (acct, dev));
                Ok(crate::auth::RefreshedSession {
                    access_token: new_access,
                    refresh_token: new_refresh,
                    expires_in: 3600,
                })
            })
        }

        fn logout_session<'a>(
            &'a self,
            _server_url: &'a str,
            _allow_local_http: bool,
            access_token: Option<&'a str>,
            refresh_token: Option<&'a str>,
        ) -> crate::auth::AuthFuture<'a, Result<(), String>> {
            Box::pin(async move {
                let mut g = self.data.lock().map_err(|_| "lock".to_string())?;
                g.logout_calls.push((
                    access_token.map(str::to_string),
                    refresh_token.map(str::to_string),
                ));
                if let Some(r) = refresh_token {
                    g.refresh_tokens.remove(r);
                    g.revoked_refresh.insert(r.to_string());
                }
                Ok(())
            })
        }

        fn revoke_device_session<'a>(
            &'a self,
            _server_url: &'a str,
            _allow_local_http: bool,
            _access_token: &'a str,
            device_id: &'a str,
        ) -> crate::auth::AuthFuture<'a, Result<(), String>> {
            Box::pin(async move {
                let mut g = self.data.lock().map_err(|_| "lock".to_string())?;
                g.revoked_devices.push(device_id.to_string());
                Ok(())
            })
        }
    }

    #[derive(Default)]
    pub(crate) struct InMemoryRefreshVault {
        tokens: Mutex<HashMap<(String, String), Zeroizing<String>>>,
    }

    impl InMemoryRefreshVault {
        pub(crate) fn new() -> Self {
            Self::default()
        }
    }

    impl crate::auth::RefreshTokenVault for InMemoryRefreshVault {
        fn load_refresh(&self, account_id: &str, device_id: &str) -> Option<Zeroizing<String>> {
            self.tokens
                .lock()
                .ok()?
                .get(&(account_id.to_string(), device_id.to_string()))
                .cloned()
        }

        fn store_refresh(&self, account_id: &str, device_id: &str, token: &str) -> bool {
            if let Ok(mut g) = self.tokens.lock() {
                g.insert(
                    (account_id.to_string(), device_id.to_string()),
                    Zeroizing::new(token.to_string()),
                );
                true
            } else {
                false
            }
        }

        fn delete_refresh(&self, account_id: &str, device_id: &str) {
            if let Ok(mut g) = self.tokens.lock() {
                g.remove(&(account_id.to_string(), device_id.to_string()));
            }
        }
    }

    impl SyncServerPort for InMemorySyncServer {
        fn get_key_check<'a>(
            &'a self,
            _server_url: &'a str,
            _allow_local_http: bool,
            token: &'a str,
        ) -> SyncFuture<'a, Option<KeyCheckBlob>> {
            Box::pin(async move {
                let g = self.data.lock().map_err(|_| "lock".to_string())?;
                let (acct, _) = g
                    .tokens
                    .get(token)
                    .ok_or_else(|| "Unauthorized".to_string())?;
                Ok(g.key_checks.get(acct).cloned())
            })
        }

        fn put_key_check<'a>(
            &'a self,
            _server_url: &'a str,
            _allow_local_http: bool,
            token: &'a str,
            body: KeyCheckBlob,
        ) -> SyncFuture<'a, PutKeyCheckOutcome> {
            Box::pin(async move {
                let mut g = self.data.lock().map_err(|_| "lock".to_string())?;
                let (acct, _) = g
                    .tokens
                    .get(token)
                    .cloned()
                    .ok_or_else(|| "Unauthorized".to_string())?;
                if g.key_checks.contains_key(&acct) {
                    return Ok(PutKeyCheckOutcome::AlreadyExists);
                }
                g.key_checks.insert(acct, body);
                Ok(PutKeyCheckOutcome::Created)
            })
        }

        fn pull_deltas<'a>(
            &'a self,
            _server_url: &'a str,
            _allow_local_http: bool,
            token: &'a str,
            after_seq: i64,
            limit: usize,
            exclude_self: bool,
        ) -> SyncFuture<'a, PullDeltasResponse> {
            Box::pin(async move {
                let barrier = {
                    let entered = self.pull_entered.lock().ok().and_then(|mut g| g.take());
                    let release = self.pull_release.lock().ok().and_then(|mut g| g.take());
                    entered.zip(release)
                };
                if let Some((entered, release)) = barrier {
                    entered.notify_one();
                    release.notified().await;
                }
                let g = self.data.lock().map_err(|_| "lock".to_string())?;
                let (acct, dev) = g
                    .tokens
                    .get(token)
                    .ok_or_else(|| "Unauthorized".to_string())?;
                let mut matched: Vec<&StoredDelta> = g
                    .deltas
                    .iter()
                    .filter(|d| {
                        d.account_id == *acct
                            && d.seq > after_seq
                            && (!exclude_self || d.device_id != *dev)
                    })
                    .collect();
                let has_more = matched.len() > limit;
                matched.truncate(limit);
                let next_cursor = matched.last().map(|d| d.seq).unwrap_or(after_seq);
                let deltas = matched.into_iter().map(|d| d.item.clone()).collect();
                Ok(PullDeltasResponse {
                    deltas,
                    next_cursor,
                    has_more,
                })
            })
        }

        fn push_deltas<'a>(
            &'a self,
            _server_url: &'a str,
            _allow_local_http: bool,
            token: &'a str,
            batch: Vec<PushDeltaItem>,
        ) -> SyncFuture<'a, PushDeltasResponse> {
            Box::pin(async move {
                let mut g = self.data.lock().map_err(|_| "lock".to_string())?;
                let (acct, dev) = g
                    .tokens
                    .get(token)
                    .cloned()
                    .ok_or_else(|| "Unauthorized".to_string())?;
                if let Some(ref override_ids) = g.push_ack_override {
                    return Ok(PushDeltasResponse {
                        accepted_ids: override_ids.clone(),
                        account_bytes: 0,
                    });
                }
                for item in &batch {
                    let rejected = match g.rejected_entity_types {
                        Some(ref blocked) => blocked.contains(item.entity_type.as_str()),
                        None => {
                            !ALLOWED_ENTITY_TYPES.contains(&item.entity_type.as_str())
                                && !matches!(
                                    item.entity_type.as_str(),
                                    "board_template" | "board_assignee" | "mastery_item"
                                )
                        }
                    };
                    if rejected {
                        return Err(ERR_INVALID_ENTITY_TYPE.to_string());
                    }
                    if item.op != "upsert" && item.op != "tombstone" {
                        return Err("HTTP 400: Invalid op".to_string());
                    }
                }
                let mut accepted = Vec::new();
                for item in batch {
                    g.next_seq += 1;
                    let seq = g.next_seq;
                    accepted.push(item.delta_id.clone());
                    g.deltas.push(StoredDelta {
                        seq,
                        account_id: acct.clone(),
                        device_id: dev.clone(),
                        item: PullDeltaItem {
                            seq,
                            delta_id: item.delta_id,
                            entity_type: item.entity_type,
                            entity_sync_id: item.entity_sync_id,
                            op: item.op,
                            hlc: item.hlc,
                            nonce_b64: item.nonce_b64,
                            ciphertext_b64: item.ciphertext_b64,
                        },
                    });
                }
                let account_bytes = g
                    .deltas
                    .iter()
                    .filter(|d| d.account_id == acct)
                    .map(|d| d.item.ciphertext_b64.len() as u64)
                    .sum();
                Ok(PushDeltasResponse {
                    accepted_ids: accepted,
                    account_bytes,
                })
            })
        }

        fn status<'a>(
            &'a self,
            _server_url: &'a str,
            _allow_local_http: bool,
            token: &'a str,
        ) -> SyncFuture<'a, SyncQuotaResponse> {
            Box::pin(async move {
                let g = self.data.lock().map_err(|_| "lock".to_string())?;
                let (acct, _) = g
                    .tokens
                    .get(token)
                    .ok_or_else(|| "Unauthorized".to_string())?;
                let total_bytes = g
                    .deltas
                    .iter()
                    .filter(|d| d.account_id == *acct)
                    .map(|d| d.item.ciphertext_b64.len() as u64)
                    .sum();
                Ok(SyncQuotaResponse {
                    total_bytes,
                    quota_bytes: 500 * 1024 * 1024,
                })
            })
        }
    }

    #[derive(Default)]
    pub(crate) struct InMemoryKeyVault {
        keys: Mutex<HashMap<String, SyncRecoveryKey>>,
    }

    impl InMemoryKeyVault {
        pub(crate) fn new() -> Self {
            Self::default()
        }
    }

    impl RecoveryKeyVault for InMemoryKeyVault {
        fn load_key(&self, account_id: &str) -> Option<SyncRecoveryKey> {
            self.keys.lock().ok()?.get(account_id).cloned()
        }

        fn store_key(&self, account_id: &str, key: &SyncRecoveryKey) -> bool {
            if let Ok(mut g) = self.keys.lock() {
                g.insert(account_id.to_string(), key.clone());
                true
            } else {
                false
            }
        }

        fn clear_key(&self, account_id: &str) {
            if let Ok(mut g) = self.keys.lock() {
                g.remove(account_id);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use focus_core::{Store, SyncAccountState};

    use crate::auth::RefreshTokenVault;
    use super::test_doubles::{InMemoryKeyVault, InMemoryRefreshVault, InMemorySyncServer};
    use super::*;

    fn temp_dir_for(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-sync-engine-test-{}-{}",
            std::process::id(),
            name
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("mkdir");
        dir
    }

    fn setup_account(store: &Store, account_id: &str, device_id: &str) {
        store
            .set_sync_account_state(&SyncAccountState {
                server_url: "https://sync.example.invalid".to_string(),
                account_id: account_id.to_string(),
                username: "alice".to_string(),
                device_id: device_id.to_string(),
                device_name: format!("Rig-{device_id}"),
                is_owner: true,
                totp_enabled: false,
                using_local_http: false,
                signed_in_at: "2026-12-10T00:00:00Z".to_string(),
            })
            .expect("set account");
    }

    #[tokio::test]
    async fn two_store_encrypted_aead_push_pull_exclude_self_and_tombstone() {
        let dir_a = temp_dir_for("e2ee-a");
        let dir_b = temp_dir_for("e2ee-b");
        let store_a = StdMutex::new(Store::open(&dir_a.join("focus.db")).expect("open A"));
        let store_b = StdMutex::new(Store::open(&dir_b.join("focus.db")).expect("open B"));
        setup_account(&store_a.lock().expect("lock A"), "acct-1", "dev-a");
        setup_account(&store_b.lock().expect("lock B"), "acct-1", "dev-b");

        let server = Arc::new(InMemorySyncServer::new());
        server.register_token("tok-a", "acct-1", "dev-a");
        server.register_token("tok-b", "acct-1", "dev-b");

        let auth_a = AuthClientState::new();
        auth_a.set_session_tokens("acct-1", "dev-a", "tok-a".to_string(), String::new(), 3600);
        let auth_b = AuthClientState::new();
        auth_b.set_session_tokens("acct-1", "dev-b", "tok-b".to_string(), String::new(), 3600);

        let vault_a = Arc::new(InMemoryKeyVault::new());
        let vault_b = Arc::new(InMemoryKeyVault::new());
        let engine_a = SyncEngineState::with_ports(server.clone(), vault_a);
        let engine_b = SyncEngineState::with_ports(server.clone(), vault_b);

        // Device A generates recovery key, Device B imports it
        let key_dto = engine_a
            .generate_recovery_key(&auth_a, "https://sync.example.invalid", false, "acct-1", "dev-a")
            .await
            .expect("generate key");
        engine_b
            .import_recovery_key(
                &auth_b,
                "https://sync.example.invalid",
                false,
                "acct-1",
                "dev-b",
                &key_dto.formatted_key,
            )
            .await
            .expect("import key");

        // Device A creates draft + card and syncs
        let draft = store_a
            .lock()
            .expect("lock A")
            .save_draft_meta(None, "Encrypted Note", "Zero knowledge", "Secret", &["e2ee".to_string()])
            .expect("draft");
        let changed_a = engine_a
            .run_sync_cycle(
                &auth_a,
                &|f| {
                    let g = store_a.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir_a,
                false,
            )
            .await
            .expect("sync A");
        assert!(!changed_a, "exclude_self=true must not pull own deltas");
        assert_eq!(store_a.lock().expect("lock A").count_outbox().expect("outbox A"), 0);

        // Device B pulls encrypted deltas from A
        let changed_b = engine_b
            .run_sync_cycle(
                &auth_b,
                &|f| {
                    let g = store_b.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir_b,
                true,
            )
            .await
            .expect("sync B");
        assert!(changed_b, "Device B must receive Device A's deltas");
        let drafts_b = store_b.lock().expect("lock B").list_drafts(None).expect("drafts B");
        assert!(
            drafts_b
                .iter()
                .any(|d| d.title == "Encrypted Note" && d.folder == "Secret")
        );

        // Device A soft-deletes draft -> tombstone propagates to B
        store_a.lock().expect("lock A").delete_draft(draft.id).expect("delete draft A");
        engine_a
            .run_sync_cycle(
                &auth_a,
                &|f| {
                    let g = store_a.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir_a,
                false,
            )
            .await
            .expect("sync A tombstone");
        engine_b
            .run_sync_cycle(
                &auth_b,
                &|f| {
                    let g = store_b.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir_b,
                false,
            )
            .await
            .expect("sync B tombstone");
        assert!(
            store_b
                .lock()
                .expect("lock B")
                .list_drafts(None)
                .expect("drafts B after del")
                .iter()
                .all(|d| d.title != "Encrypted Note")
        );
    }

    #[tokio::test]
    async fn clear_key_and_state_bumps_session_epoch_and_aborts_stale_sync() {
        let dir = temp_dir_for("mid-sync-epoch");
        let store = Arc::new(StdMutex::new(
            Store::open(&dir.join("focus.db")).expect("open"),
        ));
        setup_account(&store.lock().expect("lock"), "acct-epoch", "dev-1");

        let server = Arc::new(InMemorySyncServer::new());
        server.register_token("tok-epoch", "acct-epoch", "dev-1");
        let vault = Arc::new(InMemoryKeyVault::new());
        let refresh_vault = Arc::new(InMemoryRefreshVault::new());
        let auth = Arc::new(AuthClientState::with_ports(server.clone(), refresh_vault));
        auth.set_session_tokens(
            "acct-epoch",
            "dev-1",
            "tok-epoch".to_string(),
            "ref-epoch".to_string(),
            3600,
        );

        let engine = Arc::new(SyncEngineState::with_ports(server.clone(), vault));
        engine
            .generate_recovery_key(
                &auth,
                "https://sync.example.invalid",
                false,
                "acct-epoch",
                "dev-1",
            )
            .await
            .expect("key");

        let entered = Arc::new(tokio::sync::Notify::new());
        let release = Arc::new(tokio::sync::Notify::new());
        server.set_pull_barrier(entered.clone(), release.clone());

        let engine_bg = engine.clone();
        let auth_bg = auth.clone();
        let store_bg = store.clone();
        let dir_bg = dir.clone();
        let handle = tokio::spawn(async move {
            engine_bg
                .run_sync_cycle(
                    &auth_bg,
                    &|f| {
                        let g = store_bg.lock().map_err(|_| "lock".to_string())?;
                        f(&g)
                    },
                    &dir_bg,
                    false,
                )
                .await
        });

        // Wait until pull_deltas is in-flight, then sign out (bumps session_epoch) and release
        entered.notified().await;
        let before = engine.session_epoch();
        engine.clear_key_and_state(Some("acct-epoch"));
        assert_eq!(engine.session_epoch(), before + 1);
        release.notify_one();

        let err = handle
            .await
            .expect("join")
            .expect_err("mid-sync epoch bump must abort cleanly");
        assert!(err.contains("session changed"), "unexpected error: {err}");
        let ram = engine.ram.lock().expect("ram");
        assert!(!ram.syncing);
        assert!(
            ram.last_error.is_none(),
            "stale sync must not overwrite RAM last_error after sign-out"
        );
    }

    #[tokio::test]
    async fn token_refresh_rotation_session_revoked_teardown_uuid_check_and_vault_logout() {
        let dir = temp_dir_for("auth-seams");
        let store = StdMutex::new(Store::open(&dir.join("focus.db")).expect("open"));
        setup_account(&store.lock().expect("lock"), "acct-auth", "dev-auth");

        let server = Arc::new(InMemorySyncServer::new());
        server.register_refresh_token("ref-initial", "acct-auth", "dev-auth");
        let key_vault = Arc::new(InMemoryKeyVault::new());
        let refresh_vault = Arc::new(InMemoryRefreshVault::new());
        let auth = AuthClientState::with_ports(server.clone(), refresh_vault.clone());
        auth.set_session_tokens(
            "acct-auth",
            "dev-auth",
            "acc-initial".to_string(),
            "ref-initial".to_string(),
            3600,
        );

        // 1. Force refresh via SyncAuthPort rotates tokens and updates vault
        let rotated = auth
            .get_valid_access_token(
                "https://sync.example.invalid",
                false,
                "acct-auth",
                "dev-auth",
                true,
            )
            .await
            .expect("force refresh");
        assert_eq!(rotated.as_str(), "acc-rot-1");
        let stored_ref = refresh_vault
            .load_refresh("acct-auth", "dev-auth")
            .expect("rotated refresh in vault");
        assert_eq!(stored_ref.as_str(), "ref-rot-1");

        // 2. Device revocation rejects path traversal / non-UUID and forwards valid UUIDs
        let bad_uuid = auth
            .revoke_device(
                "https://sync.example.invalid",
                false,
                rotated.as_str(),
                "../admin",
            )
            .await
            .expect_err("non-UUID must be rejected");
        assert!(bad_uuid.contains("Invalid device ID"));

        let valid_uuid = "550e8400-e29b-41d4-a716-446655440000";
        auth.revoke_device(
            "https://sync.example.invalid",
            false,
            rotated.as_str(),
            valid_uuid,
        )
        .await
        .expect("valid UUID");
        assert_eq!(server.revoked_devices(), vec![valid_uuid.to_string()]);

        // 3. Vault-backed logout works even when RAM tokens are empty (simulating app restart)
        let restarted_auth = AuthClientState::with_ports(server.clone(), refresh_vault.clone());
        restarted_auth
            .logout_remote(
                "https://sync.example.invalid",
                false,
                "acct-auth",
                "dev-auth",
            )
            .await
            .expect("logout_remote");
        let calls = server.logout_calls();
        assert_eq!(calls.len(), 1);
        assert_eq!(calls[0].0, None);
        assert_eq!(calls[0].1.as_deref(), Some("ref-rot-1"));

        // 4. SessionRevoked during run_sync_cycle clears local session cleanly without deadlocking sync_lock
        let engine = SyncEngineState::with_ports(server.clone(), key_vault.clone());
        let key = SyncRecoveryKey::generate().expect("key");
        key_vault.store_key("acct-auth", &key);
        server.revoke_refresh_token("ref-revoked");
        let auth_revoked = AuthClientState::with_ports(server.clone(), Arc::new(InMemoryRefreshVault::new()));
        // Expired access token forces refresh -> server returns SessionRevoked
        auth_revoked.set_session_tokens(
            "acct-auth",
            "dev-auth",
            "expired-acc".to_string(),
            "ref-revoked".to_string(),
            -10,
        );
        let err = engine
            .run_sync_cycle(
                &auth_revoked,
                &|f| {
                    let g = store.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir,
                false,
            )
            .await
            .expect_err("revoked session must fail sync and clear local state");
        assert!(err.contains("Session revoked"));
        assert!(
            store
                .lock()
                .expect("lock")
                .get_sync_account_state()
                .expect("get account")
                .is_none(),
            "SessionRevoked must clear sync_account_state"
        );
        assert!(
            key_vault.load_key("acct-auth").is_none(),
            "SessionRevoked must clear RecoveryKeyVault"
        );
    }

    #[tokio::test]
    async fn push_quarantines_rejected_entity_type_and_syncs_remaining_27_rows() {
        let dir = temp_dir_for("quarantine-27-28");
        let store = StdMutex::new(Store::open(&dir.join("focus.db")).expect("open"));
        setup_account(&store.lock().expect("lock"), "acct-q", "dev-q");

        let server = Arc::new(InMemorySyncServer::new());
        server.register_token("tok-q", "acct-q", "dev-q");
        server.set_rejected_entity_types(["board_assignee"]);

        let auth = AuthClientState::new();
        auth.set_session_tokens("acct-q", "dev-q", "tok-q".to_string(), String::new(), 3600);

        let vault = Arc::new(InMemoryKeyVault::new());
        let engine = SyncEngineState::with_ports(server.clone(), vault);
        engine
            .generate_recovery_key(&auth, "https://sync.example.invalid", false, "acct-q", "dev-q")
            .await
            .expect("key");

        // Run initial sync so backfill settles before enqueueing our exact 27 + 1 test batch
        engine
            .run_sync_cycle(
                &auth,
                &|f| {
                    let g = store.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir,
                false,
            )
            .await
            .expect("initial sync");

        {
            let s = store.lock().expect("lock");
            assert_eq!(s.count_outbox().expect("empty outbox"), 0);
            for i in 0..27 {
                s.save_draft(None, &format!("Draft {i}"), "body")
                    .expect("draft");
            }
            s.create_board_assignee("Alice", Some("person"))
                .expect("assignee");
            assert_eq!(s.count_outbox().expect("28 rows"), 28);
        }

        let changed = engine
            .run_sync_cycle(
                &auth,
                &|f| {
                    let g = store.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir,
                false,
            )
            .await
            .expect("partial sync must succeed");
        assert!(!changed, "push partitioning must not set pull changed flag");

        let s = store.lock().expect("lock");
        assert_eq!(
            s.count_outbox().expect("1 held row"),
            1,
            "all 27 legal rows must ack while 1 board_assignee stays in outbox"
        );
        let status = engine.snapshot_status(&s);
        assert!(status.last_error.is_none());
        assert_eq!(status.held_entity_types, vec!["board_assignee".to_string()]);
        assert!(
            status
                .held_notice
                .as_deref()
                .is_some_and(|n| n.contains("Assignees are saved on this computer")),
            "unexpected held_notice: {:?}",
            status.held_notice
        );

        // Lock clears transient notices without clearing key
        engine.clear_transient_notices();
        let after_clear = engine.snapshot_status(&s);
        assert!(after_clear.key_loaded);
        assert!(after_clear.held_entity_types.is_empty());
        assert!(after_clear.held_notice.is_none());
    }

    #[tokio::test]
    async fn push_forward_progress_guard_aborts_on_empty_or_bogus_accepted_ids() {
        let dir = temp_dir_for("forward-progress");
        let store = StdMutex::new(Store::open(&dir.join("focus.db")).expect("open"));
        setup_account(&store.lock().expect("lock"), "acct-fp", "dev-fp");

        let server = Arc::new(InMemorySyncServer::new());
        server.register_token("tok-fp", "acct-fp", "dev-fp");

        let auth = AuthClientState::new();
        auth.set_session_tokens("acct-fp", "dev-fp", "tok-fp".to_string(), String::new(), 3600);

        let vault = Arc::new(InMemoryKeyVault::new());
        let engine = SyncEngineState::with_ports(server.clone(), vault);
        engine
            .generate_recovery_key(&auth, "https://sync.example.invalid", false, "acct-fp", "dev-fp")
            .await
            .expect("key");

        store
            .lock()
            .expect("lock")
            .save_draft(None, "Stuck Draft", "body")
            .expect("draft");

        // 1. Empty accepted_ids must abort immediately instead of looping forever
        server.set_push_ack_override(Some(Vec::new()));
        let err_empty = engine
            .run_sync_cycle(
                &auth,
                &|f| {
                    let g = store.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir,
                false,
            )
            .await
            .expect_err("empty accepted_ids must abort");
        assert!(err_empty.contains("did not acknowledge"));

        // 2. Bogus accepted_ids not in sent wire_deltas must also abort
        server.set_push_ack_override(Some(vec!["00000000-0000-0000-0000-000000000000".to_string()]));
        let err_bogus = engine
            .run_sync_cycle(
                &auth,
                &|f| {
                    let g = store.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir,
                false,
            )
            .await
            .expect_err("bogus accepted_ids must abort");
        assert!(err_bogus.contains("did not acknowledge"));
    }

    fn encrypt_test_pull_delta(
        dek: &[u8; 32],
        account_id: &str,
        delta_id: &str,
        entity_type: &str,
        entity_sync_id: &str,
        op: &str,
        hlc: &str,
        payload: serde_json::Value,
    ) -> PullDeltaItem {
        let envelope = serde_json::json!({
            "schema_v": 1,
            "delta_id": delta_id,
            "entity_type": entity_type,
            "entity_sync_id": entity_sync_id,
            "op": op,
            "hlc": hlc,
            "base_hlc": serde_json::Value::Null,
            "device_name": "PeerLaptop",
            "payload": payload,
        });
        let pt = serde_json::to_vec(&envelope).expect("serialize envelope");
        let aad = delta_aad(account_id, delta_id, entity_type, entity_sync_id, op, hlc);
        let (nonce_b64, ciphertext_b64) = encrypt_delta(dek, &aad, &pt).expect("encrypt");
        PullDeltaItem {
            seq: 0,
            delta_id: delta_id.to_string(),
            entity_type: entity_type.to_string(),
            entity_sync_id: entity_sync_id.to_string(),
            op: op.to_string(),
            hlc: hlc.to_string(),
            nonce_b64,
            ciphertext_b64,
        }
    }

    #[tokio::test]
    async fn pull_quarantines_decode_failed_card_applies_rest_and_advances_cursor() {
        let dir = temp_dir_for("pull-quarantine-decode");
        let store = StdMutex::new(Store::open(&dir.join("focus.db")).expect("open"));
        setup_account(&store.lock().expect("lock"), "acct-pq", "dev-local");

        let server = Arc::new(InMemorySyncServer::new());
        server.register_token("tok-local", "acct-pq", "dev-local");

        let auth = AuthClientState::new();
        auth.set_session_tokens("acct-pq", "dev-local", "tok-local".to_string(), String::new(), 3600);

        let vault = Arc::new(InMemoryKeyVault::new());
        let engine = SyncEngineState::with_ports(server.clone(), vault.clone());
        engine
            .generate_recovery_key(&auth, "https://sync.example.invalid", false, "acct-pq", "dev-local")
            .await
            .expect("key");
        let key = vault.load_key("acct-pq").expect("loaded key");
        let dek = key.derive_sync_dek("acct-pq").expect("dek");

        // Inject board_group + board + column + 1 bad board_card (title: null) + 1 valid board_card from peer
        let group_sid = "group-pq-1";
        let board_sid = "board-pq-1";
        let col_sid = "col-pq-1";
        let bad_card_sid = "c7f3eb25-9c9f-4116-a382-df5be4a568a6";
        let good_card_sid = "good-card-pq-2";

        server.inject_raw_delta(
            "acct-pq",
            "dev-peer",
            encrypt_test_pull_delta(
                &dek,
                "acct-pq",
                "d-group-1",
                "board_group",
                group_sid,
                "upsert",
                "1765320000000:000001:dev-peer",
                serde_json::json!({ "name": "Ops Group", "position": 0 }),
            ),
        );
        server.inject_raw_delta(
            "acct-pq",
            "dev-peer",
            encrypt_test_pull_delta(
                &dek,
                "acct-pq",
                "d-board-1",
                "board",
                board_sid,
                "upsert",
                "1765320000001:000001:dev-peer",
                serde_json::json!({ "name": "Ops Board", "group_sync_id": group_sid, "position": 0 }),
            ),
        );
        server.inject_raw_delta(
            "acct-pq",
            "dev-peer",
            encrypt_test_pull_delta(
                &dek,
                "acct-pq",
                "d-col-1",
                "board_column",
                col_sid,
                "upsert",
                "1765320000002:000001:dev-peer",
                serde_json::json!({ "board_sync_id": board_sid, "name": "Todo", "position": 0 }),
            ),
        );
        let bad_seq = server.inject_raw_delta(
            "acct-pq",
            "dev-peer",
            encrypt_test_pull_delta(
                &dek,
                "acct-pq",
                "d-bad-card",
                "board_card",
                bad_card_sid,
                "upsert",
                "1765320000003:000001:dev-peer",
                serde_json::json!({
                    "board_sync_id": board_sid,
                    "column_sync_id": col_sid,
                    "title": serde_json::Value::Null,
                    "description": "DO_NOT_LEAK_THIS_BODY",
                    "lane": "default"
                }),
            ),
        );
        let good_seq = server.inject_raw_delta(
            "acct-pq",
            "dev-peer",
            encrypt_test_pull_delta(
                &dek,
                "acct-pq",
                "d-good-card",
                "board_card",
                good_card_sid,
                "upsert",
                "1765320000004:000001:dev-peer",
                serde_json::json!({
                    "board_sync_id": board_sid,
                    "column_sync_id": col_sid,
                    "title": "Healthy Card",
                    "lane": "default"
                }),
            ),
        );

        let changed = engine
            .run_sync_cycle(
                &auth,
                &|f| {
                    let g = store.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir,
                true,
            )
            .await
            .expect("sync cycle must succeed despite 1 bad card");
        assert!(changed);

        let s = store.lock().expect("lock");
        // Cursor advanced past both bad_seq and good_seq
        let cursor = s.get_sync_cursor().expect("cursor");
        assert_eq!(cursor.last_pulled_seq, good_seq);

        // Healthy card applied cleanly
        let boards = s.list_boards().expect("boards");
        let ops_board = boards.iter().find(|b| b.name == "Ops Board").expect("ops board");
        let cards = s.list_board_cards(ops_board.id).expect("cards");
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0].title, "Healthy Card");

        // Quarantine recorded exactly 1 entry with metadata only (no payload body)
        let q = s.list_sync_quarantine().expect("quarantine");
        assert_eq!(q.len(), 1);
        assert_eq!(q[0].seq, bad_seq);
        assert_eq!(q[0].entity_type, "board_card");
        assert_eq!(q[0].entity_sync_id, bad_card_sid);
        assert_eq!(q[0].field_path, "board_card.title");

        // snapshot_status reports count and entity_sync_id without leaking user text
        let status = engine.snapshot_status(&s);
        assert_eq!(status.quarantined_count, 1);
        let notice = status.quarantined_notice.as_deref().expect("quarantined_notice");
        assert!(notice.contains("Skipped 1 unreadable older sync record"));
        assert!(notice.contains(bad_card_sid));
        assert!(!notice.contains("DO_NOT_LEAK_THIS_BODY"));
    }

    #[tokio::test]
    async fn pull_aead_decrypt_failure_still_halts_without_advancing_cursor() {
        let dir = temp_dir_for("pull-aead-halt");
        let store = StdMutex::new(Store::open(&dir.join("focus.db")).expect("open"));
        setup_account(&store.lock().expect("lock"), "acct-aead", "dev-local");

        let server = Arc::new(InMemorySyncServer::new());
        server.register_token("tok-aead", "acct-aead", "dev-local");

        let auth = AuthClientState::new();
        auth.set_session_tokens("acct-aead", "dev-local", "tok-aead".to_string(), String::new(), 3600);

        let vault = Arc::new(InMemoryKeyVault::new());
        let engine = SyncEngineState::with_ports(server.clone(), vault.clone());
        engine
            .generate_recovery_key(&auth, "https://sync.example.invalid", false, "acct-aead", "dev-local")
            .await
            .expect("key");

        // Encrypt with a DIFFERENT recovery key so AEAD decrypt fails
        let wrong_key = SyncRecoveryKey::generate().expect("wrong key");
        let wrong_dek = wrong_key.derive_sync_dek("acct-aead").expect("wrong dek");
        server.inject_raw_delta(
            "acct-aead",
            "dev-peer",
            encrypt_test_pull_delta(
                &wrong_dek,
                "acct-aead",
                "d-tampered",
                "board",
                "board-tampered-1",
                "upsert",
                "1765320000001:000001:dev-peer",
                serde_json::json!({ "name": "Tampered", "position": 0 }),
            ),
        );

        let err = engine
            .run_sync_cycle(
                &auth,
                &|f| {
                    let g = store.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir,
                true,
            )
            .await
            .expect_err("AEAD decrypt failure must fail closed");
        assert!(!err.is_empty());

        let s = store.lock().expect("lock");
        assert_eq!(
            s.get_sync_cursor().expect("cursor").last_pulled_seq,
            0,
            "AEAD failure must NOT advance last_pulled_seq"
        );
        assert!(
            s.list_sync_quarantine().expect("quarantine").is_empty(),
            "AEAD failure must NOT be quarantined as a decode error"
        );
    }

    #[tokio::test]
    async fn pull_later_valid_upsert_of_quarantined_entity_still_applies() {
        let dir = temp_dir_for("pull-later-valid");
        let store = StdMutex::new(Store::open(&dir.join("focus.db")).expect("open"));
        setup_account(&store.lock().expect("lock"), "acct-lv", "dev-local");

        let server = Arc::new(InMemorySyncServer::new());
        server.register_token("tok-lv", "acct-lv", "dev-local");

        let auth = AuthClientState::new();
        auth.set_session_tokens("acct-lv", "dev-local", "tok-lv".to_string(), String::new(), 3600);

        let vault = Arc::new(InMemoryKeyVault::new());
        let engine = SyncEngineState::with_ports(server.clone(), vault.clone());
        engine
            .generate_recovery_key(&auth, "https://sync.example.invalid", false, "acct-lv", "dev-local")
            .await
            .expect("key");
        let key = vault.load_key("acct-lv").expect("loaded key");
        let dek = key.derive_sync_dek("acct-lv").expect("dek");

        let group_sid = "group-lv-1";
        let board_sid = "board-lv-1";
        let col_sid = "col-lv-1";
        let target_card_sid = "c7f3eb25-9c9f-4116-a382-df5be4a568a6";

        // Cycle 1: board_group + board + column + broken older version of target_card_sid (lane: null)
        server.inject_raw_delta(
            "acct-lv",
            "dev-peer",
            encrypt_test_pull_delta(
                &dek,
                "acct-lv",
                "d-lv-group",
                "board_group",
                group_sid,
                "upsert",
                "1765320000000:000001:dev-peer",
                serde_json::json!({ "name": "Recovery Group", "position": 0 }),
            ),
        );
        server.inject_raw_delta(
            "acct-lv",
            "dev-peer",
            encrypt_test_pull_delta(
                &dek,
                "acct-lv",
                "d-lv-board",
                "board",
                board_sid,
                "upsert",
                "1765320000001:000001:dev-peer",
                serde_json::json!({ "name": "Recovery Board", "group_sync_id": group_sid, "position": 0 }),
            ),
        );
        server.inject_raw_delta(
            "acct-lv",
            "dev-peer",
            encrypt_test_pull_delta(
                &dek,
                "acct-lv",
                "d-lv-col",
                "board_column",
                col_sid,
                "upsert",
                "1765320000002:000001:dev-peer",
                serde_json::json!({ "board_sync_id": board_sid, "name": "Backlog", "position": 0 }),
            ),
        );
        let bad_seq = server.inject_raw_delta(
            "acct-lv",
            "dev-peer",
            encrypt_test_pull_delta(
                &dek,
                "acct-lv",
                "d-lv-card-old-bad",
                "board_card",
                target_card_sid,
                "upsert",
                "1765320000003:000001:dev-peer",
                serde_json::json!({
                    "board_sync_id": board_sid,
                    "column_sync_id": col_sid,
                    "title": "Old Broken Version",
                    "lane": serde_json::Value::Null
                }),
            ),
        );

        engine
            .run_sync_cycle(
                &auth,
                &|f| {
                    let g = store.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir,
                true,
            )
            .await
            .expect("cycle 1 succeeds");

        {
            let s = store.lock().expect("lock");
            assert_eq!(s.get_sync_cursor().expect("cursor").last_pulled_seq, bad_seq);
            let q = s.list_sync_quarantine().expect("quarantine");
            assert_eq!(q.len(), 1);
            assert_eq!(q[0].entity_sync_id, target_card_sid);
            assert_eq!(q[0].field_path, "board_card.lane");
            let status_before = engine.snapshot_status(&s);
            assert_eq!(status_before.quarantined_count, 1);
            assert!(status_before.quarantined_notice.is_some());
        }

        // Cycle 2: later valid upsert of the SAME entity_sync_id arrives and applies cleanly!
        let good_seq = server.inject_raw_delta(
            "acct-lv",
            "dev-peer",
            encrypt_test_pull_delta(
                &dek,
                "acct-lv",
                "d-lv-card-new-good",
                "board_card",
                target_card_sid,
                "upsert",
                "1765320000010:000001:dev-peer",
                serde_json::json!({
                    "board_sync_id": board_sid,
                    "column_sync_id": col_sid,
                    "title": "Recovered Card Title",
                    "lane": "default"
                }),
            ),
        );

        engine
            .run_sync_cycle(
                &auth,
                &|f| {
                    let g = store.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir,
                false,
            )
            .await
            .expect("cycle 2 succeeds");

        {
            let s = store.lock().expect("lock");
            assert_eq!(s.get_sync_cursor().expect("cursor").last_pulled_seq, good_seq);
            let boards = s.list_boards().expect("boards");
            let rec_board = boards
                .iter()
                .find(|b| b.name == "Recovery Board")
                .expect("recovery board");
            let cards = s.list_board_cards(rec_board.id).expect("cards");
            assert_eq!(cards.len(), 1);
            assert_eq!(cards[0].title, "Recovered Card Title");

            // Superseded quarantine row for target_card_sid is automatically cleared!
            assert!(
                s.list_sync_quarantine().expect("quarantine").is_empty(),
                "quarantine row must auto-clear once a later valid upsert applies"
            );
            let status_after = engine.snapshot_status(&s);
            assert_eq!(status_after.quarantined_count, 0);
            assert!(status_after.quarantined_notice.is_none());
        }

        // Cycle 3: an unreplaced broken card keeps its quarantine warning even while other valid cards apply.
        let unreplaced_card_sid = "11111111-2222-4333-8444-555555555555";
        server.inject_raw_delta(
            "acct-lv",
            "dev-peer",
            encrypt_test_pull_delta(
                &dek,
                "acct-lv",
                "d-lv-other-bad",
                "board_card",
                unreplaced_card_sid,
                "upsert",
                "1765320000020:000001:dev-peer",
                serde_json::json!({
                    "board_sync_id": board_sid,
                    "column_sync_id": col_sid,
                    "title": serde_json::Value::Null,
                    "lane": "default"
                }),
            ),
        );
        server.inject_raw_delta(
            "acct-lv",
            "dev-peer",
            encrypt_test_pull_delta(
                &dek,
                "acct-lv",
                "d-lv-unrelated-good",
                "board_card",
                "66666666-7777-4888-8999-aaaaaaaaaaaa",
                "upsert",
                "1765320000021:000001:dev-peer",
                serde_json::json!({
                    "board_sync_id": board_sid,
                    "column_sync_id": col_sid,
                    "title": "Healthy Neighbor Card",
                    "lane": "default"
                }),
            ),
        );

        engine
            .run_sync_cycle(
                &auth,
                &|f| {
                    let g = store.lock().map_err(|_| "lock".to_string())?;
                    f(&g)
                },
                &dir,
                false,
            )
            .await
            .expect("cycle 3 succeeds");

        let s = store.lock().expect("lock");
        let q = s.list_sync_quarantine().expect("quarantine");
        assert_eq!(q.len(), 1);
        assert_eq!(q[0].entity_sync_id, unreplaced_card_sid);
        let status_final = engine.snapshot_status(&s);
        assert_eq!(status_final.quarantined_count, 1);
        assert!(status_final.quarantined_notice.is_some());
    }

    #[test]
    fn snapshot_status_reports_deferred_count_and_notice() {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-sync-deferred-status-{}",
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&dir).expect("mkdir");
        let store = Store::open(&dir.join("focus.db")).expect("open");
        let engine = SyncEngineState::new();

        let before = engine.snapshot_status(&store);
        assert_eq!(before.deferred_count, 0);
        assert_eq!(before.deferred_notice, None);

        let orphan = focus_core::DecryptedRemoteDelta {
            delta_id: "orphan-card-event-1".to_string(),
            entity_type: "board_card_event".to_string(),
            entity_sync_id: "orphan-card-event-sync-1".to_string(),
            op: "upsert".to_string(),
            hlc: "2026-12-16T12:00:00.000Z:0001:devB".to_string(),
            base_hlc: None,
            device_name: "DevB".to_string(),
            payload: Some(serde_json::json!({
                "card_sync_id": "00000000-0000-4000-8000-000000000042",
                "at": "2026-12-16T12:00:00Z",
                "field": "column",
                "old_value": "Backlog",
                "new_value": "Done",
                "actor": "desk"
            })),
        };
        assert_eq!(
            store.apply_remote_delta(&orphan).expect("defer"),
            focus_core::ApplyOutcome::DeferredMissingParent
        );

        let after = engine.snapshot_status(&store);
        assert_eq!(after.deferred_count, 1);
        assert_eq!(
            after.deferred_notice.as_deref(),
            Some("1 synced change is waiting for parent records to arrive.")
        );

        let _ = std::fs::remove_dir_all(&dir);
    }
}
