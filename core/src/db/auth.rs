use rusqlite::{OptionalExtension, params};

use super::Store;

/// Persisted non-secret Sync Account state (zero plaintext tokens).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct SyncAccountState {
    pub server_url: String,
    pub account_id: String,
    pub username: String,
    pub device_id: String,
    pub device_name: String,
    pub is_owner: bool,
    pub totp_enabled: bool,
    pub using_local_http: bool,
    pub signed_in_at: String,
}

/// Persisted Local App Lock verifier row. `Debug` strictly redacts `passphrase_hash`.
#[derive(Clone, PartialEq, Eq)]
pub struct LocalAppLockRow {
    pub passphrase_hash: String,
    pub idle_timeout_secs: u64,
    pub updated_at: String,
}

impl std::fmt::Debug for LocalAppLockRow {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LocalAppLockRow")
            .field("passphrase_hash", &"[REDACTED]")
            .field("idle_timeout_secs", &self.idle_timeout_secs)
            .field("updated_at", &self.updated_at)
            .finish()
    }
}

pub fn is_valid_idle_timeout(secs: u64) -> bool {
    matches!(secs, 0 | 300 | 900 | 1800)
}

impl Store {
    pub fn get_sync_account_state(&self) -> Result<Option<SyncAccountState>, String> {
        self.conn
            .query_row(
                "SELECT server_url, account_id, username, device_id, device_name,
                        is_owner, totp_enabled, using_local_http, signed_in_at
                 FROM sync_account_state WHERE id = 1",
                [],
                |row| {
                    Ok(SyncAccountState {
                        server_url: row.get(0)?,
                        account_id: row.get(1)?,
                        username: row.get(2)?,
                        device_id: row.get(3)?,
                        device_name: row.get(4)?,
                        is_owner: row.get::<_, i64>(5)? != 0,
                        totp_enabled: row.get::<_, i64>(6)? != 0,
                        using_local_http: row.get::<_, i64>(7)? != 0,
                        signed_in_at: row.get(8)?,
                    })
                },
            )
            .optional()
            .map_err(|_| "Failed to read sync account state".to_string())
    }

    pub fn set_sync_account_state(&self, state: &SyncAccountState) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT INTO sync_account_state (
                    id, server_url, account_id, username, device_id, device_name,
                    is_owner, totp_enabled, using_local_http, signed_in_at
                 ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT(id) DO UPDATE SET
                    server_url = excluded.server_url,
                    account_id = excluded.account_id,
                    username = excluded.username,
                    device_id = excluded.device_id,
                    device_name = excluded.device_name,
                    is_owner = excluded.is_owner,
                    totp_enabled = excluded.totp_enabled,
                    using_local_http = excluded.using_local_http,
                    signed_in_at = excluded.signed_in_at",
                params![
                    state.server_url,
                    state.account_id,
                    state.username,
                    state.device_id,
                    state.device_name,
                    if state.is_owner { 1 } else { 0 },
                    if state.totp_enabled { 1 } else { 0 },
                    if state.using_local_http { 1 } else { 0 },
                    state.signed_in_at,
                ],
            )
            .map_err(|_| "Failed to save sync account state".to_string())?;
        Ok(())
    }

    pub fn clear_sync_account_state(&self) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM sync_account_state WHERE id = 1", [])
            .map_err(|_| "Failed to clear sync account state".to_string())?;
        Ok(())
    }

    pub fn get_local_app_lock(&self) -> Result<Option<LocalAppLockRow>, String> {
        self.conn
            .query_row(
                "SELECT passphrase_hash, idle_timeout_secs, updated_at
                 FROM local_app_lock WHERE id = 1",
                [],
                |row| {
                    Ok(LocalAppLockRow {
                        passphrase_hash: row.get(0)?,
                        idle_timeout_secs: row.get::<_, i64>(1)?.max(0) as u64,
                        updated_at: row.get(2)?,
                    })
                },
            )
            .optional()
            .map_err(|_| "Failed to read local app lock state".to_string())
    }

    pub fn set_local_app_lock(
        &self,
        passphrase_hash: &str,
        idle_timeout_secs: u64,
    ) -> Result<(), String> {
        if passphrase_hash.trim().is_empty() {
            return Err("Invalid passphrase hash".to_string());
        }
        if !is_valid_idle_timeout(idle_timeout_secs) {
            return Err("Invalid idle timeout".to_string());
        }
        self.conn
            .execute(
                "INSERT INTO local_app_lock (id, passphrase_hash, idle_timeout_secs, updated_at)
                 VALUES (1, ?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
                 ON CONFLICT(id) DO UPDATE SET
                    passphrase_hash = excluded.passphrase_hash,
                    idle_timeout_secs = excluded.idle_timeout_secs,
                    updated_at = excluded.updated_at",
                params![passphrase_hash, idle_timeout_secs as i64],
            )
            .map_err(|_| "Failed to save local app lock state".to_string())?;
        Ok(())
    }

    pub fn update_local_app_lock_timeout(&self, idle_timeout_secs: u64) -> Result<(), String> {
        if !is_valid_idle_timeout(idle_timeout_secs) {
            return Err("Invalid idle timeout".to_string());
        }
        let updated = self
            .conn
            .execute(
                "UPDATE local_app_lock
                 SET idle_timeout_secs = ?1,
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = 1",
                params![idle_timeout_secs as i64],
            )
            .map_err(|_| "Failed to update local app lock timeout".to_string())?;
        if updated == 0 {
            return Err("Local App Lock is not enabled".to_string());
        }
        Ok(())
    }

    pub fn clear_local_app_lock(&self) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM local_app_lock WHERE id = 1", [])
            .map_err(|_| "Failed to clear local app lock".to_string())?;
        Ok(())
    }
}
