use std::path::Path;
use std::sync::{Arc, Mutex as StdMutex};

use focus_core::{DecryptedRemoteDelta, Store};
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
}

impl SyncEngineState {
    pub fn new() -> Self {
        Self {
            ram: StdMutex::new(SyncRam::default()),
            sync_lock: AsyncMutex::new(()),
            write_notify: Arc::new(Notify::new()),
            focus_notify: Arc::new(Notify::new()),
        }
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
        if let Some(k) = keychain_load_sync_key(account_id) {
            if let Ok(mut g) = self.ram.lock() {
                g.key = Some(k.clone());
            }
            return Some(k);
        }
        None
    }

    pub fn clear_key_and_state(&self, account_id: Option<&str>) {
        if let Some(aid) = account_id {
            keychain_delete_sync_key(aid);
        }
        if let Ok(mut g) = self.ram.lock() {
            *g = SyncRam::default();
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
        let client = build_guarded_client(server_url, allow_local_http).ok()?;
        let url = format!("{}/v1/sync/key-check", server_url.trim_end_matches('/'));
        let resp = client.get(&url).bearer_auth(&*token).send().await.ok()?;
        let result = match resp.status() {
            reqwest::StatusCode::OK => Some(true),
            reqwest::StatusCode::NOT_FOUND => Some(false),
            _ => None,
        };
        if let Ok(mut g) = self.ram.lock() {
            g.server_key_check_initialized = result;
        }
        result
    }

    /// Generates a 256-bit Sync Recovery Key, uploads `PUT /v1/sync/key-check` FIRST,
    /// and persists to OS keychain / RAM ONLY on `201` (never poisoning keychain on `409`/network error).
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
        let client = build_guarded_client(server_url, allow_local_http)?;
        let url = format!("{}/v1/sync/key-check", server_url.trim_end_matches('/'));
        let resp = client
            .put(&url)
            .bearer_auth(&*token)
            .json(&serde_json::json!({
                "nonce_b64": nonce_b64,
                "ciphertext_b64": ciphertext_b64,
            }))
            .send()
            .await
            .map_err(|_| "Could not reach Sync Server".to_string())?;

        if resp.status() == reqwest::StatusCode::CONFLICT {
            if let Ok(mut g) = self.ram.lock() {
                g.server_key_check_initialized = Some(true);
            }
            return Err("A Sync Recovery Key is already initialized for this account — import it instead".to_string());
        }
        if !resp.status().is_success() {
            return Err(format!(
                "Failed to initialize E2EE key check (HTTP {})",
                resp.status().as_u16()
            ));
        }

        let _ = keychain_store_sync_key(account_id, &key);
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

    /// Strict Crockford decode + checksum verify -> `GET /v1/sync/key-check` decrypt verify -> save to keychain/RAM.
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
        let client = build_guarded_client(server_url, allow_local_http)?;
        let url = format!("{}/v1/sync/key-check", server_url.trim_end_matches('/'));
        let resp = client
            .get(&url)
            .bearer_auth(&*token)
            .send()
            .await
            .map_err(|_| "Could not reach Sync Server".to_string())?;
        if resp.status() == reqwest::StatusCode::NOT_FOUND {
            return Err("No Sync Recovery Key has been initialized on this account yet".to_string());
        }
        if !resp.status().is_success() {
            return Err("Failed to fetch key verification blob".to_string());
        }

        #[derive(Deserialize)]
        struct KcResp {
            nonce_b64: String,
            ciphertext_b64: String,
        }
        let kc: KcResp = resp
            .json()
            .await
            .map_err(|_| "Invalid key check response".to_string())?;
        verify_key_check_blob(&key, account_id, &kc.nonce_b64, &kc.ciphertext_b64)?;

        let _ = keychain_store_sync_key(account_id, &key);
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
        with_store: &(dyn Fn(&mut dyn FnMut(&Store) -> Result<(), String>) -> Result<(), String> + Send + Sync),
        app_data_dir: &Path,
        joining_existing: bool,
    ) -> Result<bool, String> {
        let _guard = self.sync_lock.lock().await;

        let mut acct_opt = None;
        let mut cursor_opt = None;
        with_store(&mut |store| {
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
            g.syncing = true;
            g.last_error = None;
        }

        let result = (|| async {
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

            let client = build_guarded_client(&acct.server_url, acct.using_local_http)?;
            let base = acct.server_url.trim_end_matches('/');

            // Pre-sync safety backup before first backfill
            let needs_backfill = cursor_opt.as_ref().is_none_or(|c| !c.initial_backfill);
            if needs_backfill {
                let bak_path = app_data_dir.join("focus.db.pre-sync.bak");
                with_store(&mut |store| store.backup_snapshot(&bak_path))?;
            }

            // 1. Pull remote deltas from last_pulled_seq
            let mut changed = false;
            let mut cur_seq = cursor_opt.as_ref().map(|c| c.last_pulled_seq).unwrap_or(0);
            let mut last_hlc = cursor_opt.as_ref().map(|c| c.last_hlc.clone()).unwrap_or_default();

            #[derive(Deserialize)]
            struct PullItem {
                delta_id: String,
                entity_type: String,
                entity_sync_id: String,
                op: String,
                hlc: String,
                nonce_b64: String,
                ciphertext_b64: String,
            }
            #[derive(Deserialize)]
            struct PullResp {
                deltas: Vec<PullItem>,
                next_cursor: i64,
                has_more: bool,
            }

            loop {
                let pull_url = format!("{base}/v1/sync/pull?cursor={cur_seq}&limit=200&exclude_self=true");
                let resp = client
                    .get(&pull_url)
                    .bearer_auth(&*token)
                    .send()
                    .await
                    .map_err(|_| "Could not reach Sync Server".to_string())?;
                if !resp.status().is_success() {
                    return Err(format!("Sync pull failed (HTTP {})", resp.status().as_u16()));
                }
                let page: PullResp = resp
                    .json()
                    .await
                    .map_err(|_| "Invalid sync pull response".to_string())?;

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
                    if decrypted.delta_id != item.delta_id
                        || decrypted.entity_type != item.entity_type
                        || decrypted.entity_sync_id != item.entity_sync_id
                        || decrypted.op != item.op
                        || decrypted.hlc != item.hlc
                    {
                        return Err("Sync delta integrity mismatch between outer envelope and ciphertext".to_string());
                    }
                    with_store(&mut |store| {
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
                with_store(&mut |store| store.set_sync_cursor(cur_seq, &now_iso, &last_hlc))?;
                if !page.has_more {
                    break;
                }
            }

            // 2. Backfill local rows once (skip unmodified seeded defaults when joining an existing workspace)
            if needs_backfill {
                let dev_id = acct.device_id.clone();
                with_store(&mut |store| {
                    let _ = store.backfill_sync_ids(&dev_id, !joining_existing)?;
                    Ok(())
                })?;
            }

            // 3. Push outbox batches capped at <= 100 deltas AND <= 3.5 MiB JSON
            loop {
                let mut batch = Vec::new();
                with_store(&mut |store| {
                    batch = store.list_outbox_batch(MAX_PUSH_BATCH_DELTAS)?;
                    Ok(())
                })?;
                if batch.is_empty() {
                    break;
                }

                let mut wire_deltas = Vec::new();
                let mut est_bytes: usize = 64;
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
                        // Oversized delta (>200 KiB): skip without blocking outbox
                        let skip_id = item.delta_id.clone();
                        let _ = with_store(&mut |store| store.ack_outbox_deltas(&[skip_id.clone()]));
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
                    wire_deltas.push(serde_json::json!({
                        "delta_id": item.delta_id,
                        "entity_type": item.entity_type,
                        "entity_sync_id": item.entity_sync_id,
                        "op": item.op,
                        "hlc": item.hlc,
                        "nonce_b64": nonce_b64,
                        "ciphertext_b64": ciphertext_b64,
                    }));
                }

                if wire_deltas.is_empty() {
                    break;
                }

                let push_url = format!("{base}/v1/sync/push");
                let resp = client
                    .post(&push_url)
                    .bearer_auth(&*token)
                    .json(&serde_json::json!({ "deltas": wire_deltas }))
                    .send()
                    .await
                    .map_err(|_| "Could not reach Sync Server".to_string())?;
                if !resp.status().is_success() {
                    return Err(format!("Sync push failed (HTTP {})", resp.status().as_u16()));
                }

                #[derive(Deserialize)]
                struct PushResp {
                    accepted_ids: Vec<String>,
                    account_bytes: u64,
                }
                let pr: PushResp = resp
                    .json()
                    .await
                    .map_err(|_| "Invalid sync push response".to_string())?;
                if let Ok(mut g) = self.ram.lock() {
                    g.account_bytes = Some(pr.account_bytes);
                }
                let accepted = pr.accepted_ids;
                with_store(&mut |store| store.ack_outbox_deltas(&accepted))?;
            }

            // 4. Refresh quota status
            let status_url = format!("{base}/v1/sync/status");
            if let Ok(resp) = client.get(&status_url).bearer_auth(&*token).send().await {
                #[derive(Deserialize)]
                struct StatusResp {
                    total_bytes: u64,
                    quota_bytes: u64,
                }
                if let Ok(sr) = resp.json::<StatusResp>().await {
                    if let Ok(mut g) = self.ram.lock() {
                        g.account_bytes = Some(sr.total_bytes);
                        g.quota_bytes = Some(sr.quota_bytes);
                    }
                }
            }

            let now_iso = crate::diagnostics::utc_stamp();
            with_store(&mut |store| store.set_sync_cursor(cur_seq, &now_iso, &last_hlc))?;
            Ok(changed)
        })()
        .await;

        if let Ok(mut g) = self.ram.lock() {
            g.syncing = false;
            if let Err(ref err) = result {
                g.last_error = Some(err.clone());
            }
        }
        result
    }
}
