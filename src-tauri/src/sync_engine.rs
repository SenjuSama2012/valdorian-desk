use std::future::Future;
use std::path::Path;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex as StdMutex};

use focus_core::{DecryptedRemoteDelta, Store, SyncOp};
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
                .map_err(|_| "Could not reach Sync Server".to_string())?;
            if !resp.status().is_success() {
                return Err(format!(
                    "Sync pull failed (HTTP {})",
                    resp.status().as_u16()
                ));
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
                .map_err(|_| "Could not reach Sync Server".to_string())?;
            if !resp.status().is_success() {
                return Err(format!(
                    "Sync push failed (HTTP {})",
                    resp.status().as_u16()
                ));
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
                .map_err(|_| "Could not reach Sync Server".to_string())?;
            if !resp.status().is_success() {
                return Err(format!(
                    "Sync status failed (HTTP {})",
                    resp.status().as_u16()
                ));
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
    pub account_bytes: Option<u64>,
    pub quota_bytes: Option<u64>,
}

#[derive(Default)]
struct SyncRam {
    key: Option<SyncRecoveryKey>,
    syncing: bool,
    last_error: Option<String>,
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

    pub fn snapshot_status(&self, store: &Store) -> SyncStatusDto {
        let acct = store.get_sync_account_state().ok().flatten();
        let cursor = store.get_sync_cursor().ok();
        let pending = store.count_outbox().unwrap_or(0);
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
        }

        let mut oversized_skipped: usize = 0;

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
                    with_store(&mut |store| {
                        check_epoch()?;
                        let _ = store.apply_remote_delta(&decrypted)?;
                        Ok(())
                    })?;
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
                let _ = store.finalize_deferred_deltas()?;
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
                    batch = store.list_outbox_batch(MAX_PUSH_BATCH_DELTAS)?;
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

                let pr = self
                    .server
                    .push_deltas(&acct.server_url, acct.using_local_http, &token, wire_deltas)
                    .await?;
                if let Ok(mut g) = self.ram.lock() {
                    if self.session_epoch() == start_epoch {
                        g.account_bytes = Some(pr.account_bytes);
                    }
                }
                let accepted = pr.accepted_ids;
                with_store(&mut |store| {
                    check_epoch()?;
                    store.ack_outbox_deltas(&accepted)
                })?;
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

        if let Ok(mut g) = self.ram.lock() {
            if self.session_epoch() == start_epoch {
                g.syncing = false;
                if let Err(ref err) = result {
                    g.last_error = Some(err.clone());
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
                let mut accepted = Vec::new();
                for item in batch {
                    if !ALLOWED_ENTITY_TYPES.contains(&item.entity_type.as_str()) {
                        return Err("HTTP 400: Invalid entity_type".to_string());
                    }
                    if item.op != "upsert" && item.op != "tombstone" {
                        return Err("HTTP 400: Invalid op".to_string());
                    }
                    g.next_seq += 1;
                    let seq = g.next_seq;
                    accepted.push(item.delta_id.clone());
                    g.deltas.push(StoredDelta {
                        seq,
                        account_id: acct.clone(),
                        device_id: dev.clone(),
                        item: PullDeltaItem {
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
}
