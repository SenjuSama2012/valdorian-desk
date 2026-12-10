use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use argon2::{Algorithm, Argon2, Params, PasswordHash, PasswordHasher, PasswordVerifier, Version};
use serde::{Deserialize, Serialize};
use tokio::sync::Mutex as AsyncMutex;
use zeroize::Zeroizing;

use crate::net_guard::build_guarded_client;

const KEYCHAIN_SERVICE: &str = "valdorian-desk.sync-auth";

pub fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn build_argon2() -> Result<Argon2<'static>, String> {
    let params = Params::new(19_456, 2, 1, None).map_err(|_| "Argon2 parameter error".to_string())?;
    Ok(Argon2::new(Algorithm::Argon2id, Version::V0x13, params))
}

pub fn hash_local_passphrase(passphrase: &str) -> Result<String, String> {
    if !(8..=128).contains(&passphrase.len()) {
        return Err("Passphrase must be 8 to 128 bytes".to_string());
    }
    let argon2 = build_argon2()?;
    let hash = argon2
        .hash_password(passphrase.as_bytes())
        .map_err(|_| "Failed to hash passphrase".to_string())?;
    Ok(hash.to_string())
}

pub fn verify_local_passphrase(passphrase: &str, phc_hash: &str) -> bool {
    if passphrase.is_empty() || passphrase.len() > 128 {
        return false;
    }
    let Ok(argon2) = build_argon2() else {
        return false;
    };
    let Ok(parsed) = PasswordHash::new(phc_hash) else {
        return false;
    };
    argon2.verify_password(passphrase.as_bytes(), &parsed).is_ok()
}

/// Backend-authoritative Local App Lock state managed via `app.manage(AppLockState::new(...))`.
pub struct AppLockState {
    inner: StdMutex<AppLockInner>,
    unlock_gate: AsyncMutex<()>,
}

struct AppLockInner {
    is_locked: bool,
    failed_attempts: u8,
    cooldown_until: Option<Instant>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnlockOutcomeDto {
    pub unlocked: bool,
    pub attempts_remaining: u8,
    pub cooldown_secs_remaining: u64,
}

impl AppLockState {
    pub fn new(initially_locked: bool) -> Self {
        Self {
            inner: StdMutex::new(AppLockInner {
                is_locked: initially_locked,
                failed_attempts: 0,
                cooldown_until: None,
            }),
            unlock_gate: AsyncMutex::new(()),
        }
    }

    pub fn is_locked(&self) -> bool {
        self.inner.lock().map(|g| g.is_locked).unwrap_or(true)
    }

    pub fn require_unlocked(&self) -> Result<(), String> {
        if self.is_locked() {
            Err("App is locked".to_string())
        } else {
            Ok(())
        }
    }

    pub fn set_locked(&self, locked: bool) {
        if let Ok(mut g) = self.inner.lock() {
            g.is_locked = locked;
            if !locked {
                g.failed_attempts = 0;
                g.cooldown_until = None;
            }
        }
    }

    /// Serialized unlock verification with 5-attempt / 30s cooldown (skips Argon2id during active cooldown).
    pub async fn try_unlock(&self, passphrase: String, stored_hash: String) -> UnlockOutcomeDto {
        let _guard = self.unlock_gate.lock().await;
        {
            let mut g = match self.inner.lock() {
                Ok(g) => g,
                Err(_) => {
                    return UnlockOutcomeDto {
                        unlocked: false,
                        attempts_remaining: 0,
                        cooldown_secs_remaining: 30,
                    };
                }
            };
            if let Some(until) = g.cooldown_until {
                let now = Instant::now();
                if until > now {
                    return UnlockOutcomeDto {
                        unlocked: false,
                        attempts_remaining: 0,
                        cooldown_secs_remaining: until.duration_since(now).as_secs().max(1),
                    };
                }
                g.cooldown_until = None;
                g.failed_attempts = 0;
            }
        }

        let verified = tokio::task::spawn_blocking(move || verify_local_passphrase(&passphrase, &stored_hash))
            .await
            .unwrap_or(false);

        let Ok(mut g) = self.inner.lock() else {
            return UnlockOutcomeDto {
                unlocked: false,
                attempts_remaining: 0,
                cooldown_secs_remaining: 30,
            };
        };

        if verified {
            g.is_locked = false;
            g.failed_attempts = 0;
            g.cooldown_until = None;
            return UnlockOutcomeDto {
                unlocked: true,
                attempts_remaining: 5,
                cooldown_secs_remaining: 0,
            };
        }

        g.failed_attempts = g.failed_attempts.saturating_add(1);
        if g.failed_attempts >= 5 {
            g.cooldown_until = Some(Instant::now() + Duration::from_secs(30));
            UnlockOutcomeDto {
                unlocked: false,
                attempts_remaining: 0,
                cooldown_secs_remaining: 30,
            }
        } else {
            UnlockOutcomeDto {
                unlocked: false,
                attempts_remaining: 5u8.saturating_sub(g.failed_attempts),
                cooldown_secs_remaining: 0,
            }
        }
    }

    /// Serialized passphrase verification for unlocked-session mutations (`change_passphrase` / `disable`)
    /// sharing the same 5-attempt / 30-second brute-force cooldown gate as `try_unlock`.
    pub async fn verify_passphrase_with_cooldown(
        &self,
        passphrase: String,
        stored_hash: String,
    ) -> Result<(), String> {
        let _guard = self.unlock_gate.lock().await;
        {
            let mut g = self
                .inner
                .lock()
                .map_err(|_| "Lock state unavailable".to_string())?;
            if let Some(until) = g.cooldown_until {
                let now = Instant::now();
                if until > now {
                    let secs = until.duration_since(now).as_secs().max(1);
                    return Err(format!(
                        "Too many failed passphrase attempts. Try again in {secs}s."
                    ));
                }
                g.cooldown_until = None;
                g.failed_attempts = 0;
            }
        }

        let verified =
            tokio::task::spawn_blocking(move || verify_local_passphrase(&passphrase, &stored_hash))
                .await
                .unwrap_or(false);

        let mut g = self
            .inner
            .lock()
            .map_err(|_| "Lock state unavailable".to_string())?;

        if verified {
            g.failed_attempts = 0;
            g.cooldown_until = None;
            return Ok(());
        }

        g.failed_attempts = g.failed_attempts.saturating_add(1);
        if g.failed_attempts >= 5 {
            g.cooldown_until = Some(Instant::now() + Duration::from_secs(30));
            Err("Too many failed passphrase attempts. Try again in 30s.".to_string())
        } else {
            let remaining = 5u8.saturating_sub(g.failed_attempts);
            Err(format!(
                "Current passphrase is incorrect ({remaining} attempts remaining)."
            ))
        }
    }
}

/// Stores/reads/deletes compact 64-char hex refresh tokens in the OS keychain (`keyring = "3"`).
/// Returns `Ok(false)` on `NoStorageAccess` so caller falls back to RAM-only `Zeroizing`.
pub fn keychain_store_refresh(account_id: &str, device_id: &str, token: &str) -> Result<bool, String> {
    let key = format!("refresh-token:{account_id}:{device_id}");
    let entry = match keyring::Entry::new(KEYCHAIN_SERVICE, &key) {
        Ok(e) => e,
        Err(_) => return Ok(false),
    };
    match entry.set_password(token) {
        Ok(()) => Ok(true),
        Err(keyring::Error::NoStorageAccess(_)) | Err(keyring::Error::PlatformFailure(_)) => Ok(false),
        Err(_) => Ok(false),
    }
}

pub fn keychain_load_refresh(account_id: &str, device_id: &str) -> Option<Zeroizing<String>> {
    let key = format!("refresh-token:{account_id}:{device_id}");
    let entry = keyring::Entry::new(KEYCHAIN_SERVICE, &key).ok()?;
    entry.get_password().ok().map(Zeroizing::new)
}

pub fn keychain_delete_refresh(account_id: &str, device_id: &str) {
    let key = format!("refresh-token:{account_id}:{device_id}");
    if let Ok(entry) = keyring::Entry::new(KEYCHAIN_SERVICE, &key) {
        let _ = entry.delete_credential();
    }
}

pub struct PendingMfaChallenge {
    pub challenge_id: String,
    pub challenge_token: Zeroizing<String>,
    pub server_url: String,
    pub allow_local_http: bool,
    pub device_name: String,
    pub expires_at: i64,
    pub failed_attempts: u8,
}

#[derive(Default)]
pub struct AuthRamTokens {
    pub access_token: Option<Zeroizing<String>>,
    pub access_expires_at: i64,
    pub refresh_token: Option<Zeroizing<String>>,
    pub keychain_available: bool,
    pub pending_mfa: Option<PendingMfaChallenge>,
}

const MAX_AUTH_PORT_JSON_BYTES: usize = 64 * 1024;

pub type AuthFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

#[derive(Debug, Clone, Deserialize)]
pub struct RefreshedSession {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_in: i64,
}

/// Async transport seam for Sync Account auth/session operations (64 KiB bounded JSON reads).
pub trait SyncAuthPort: Send + Sync {
    fn refresh_session<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        refresh_token: &'a str,
    ) -> AuthFuture<'a, Result<RefreshedSession, AuthTokenError>>;

    fn logout_session<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        access_token: Option<&'a str>,
        refresh_token: Option<&'a str>,
    ) -> AuthFuture<'a, Result<(), String>>;

    fn revoke_device_session<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        access_token: &'a str,
        device_id: &'a str,
    ) -> AuthFuture<'a, Result<(), String>>;
}

pub trait RefreshTokenVault: Send + Sync {
    fn load_refresh(&self, account_id: &str, device_id: &str) -> Option<Zeroizing<String>>;
    fn store_refresh(&self, account_id: &str, device_id: &str, token: &str) -> bool;
    fn delete_refresh(&self, account_id: &str, device_id: &str);
}

#[derive(Default)]
pub struct KeyringRefreshVault;

impl RefreshTokenVault for KeyringRefreshVault {
    fn load_refresh(&self, account_id: &str, device_id: &str) -> Option<Zeroizing<String>> {
        keychain_load_refresh(account_id, device_id)
    }

    fn store_refresh(&self, account_id: &str, device_id: &str, token: &str) -> bool {
        keychain_store_refresh(account_id, device_id, token).unwrap_or(false)
    }

    fn delete_refresh(&self, account_id: &str, device_id: &str) {
        keychain_delete_refresh(account_id, device_id);
    }
}

#[derive(Default)]
pub struct HttpSyncAuthAdapter;

async fn read_bounded_json_64k<T: serde::de::DeserializeOwned>(
    mut resp: reqwest::Response,
    err_msg: &str,
) -> Result<T, String> {
    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|_| err_msg.to_string())? {
        if buf.len().saturating_add(chunk.len()) > MAX_AUTH_PORT_JSON_BYTES {
            return Err("Sync Server response exceeded size limit".to_string());
        }
        buf.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&buf).map_err(|_| err_msg.to_string())
}

impl SyncAuthPort for HttpSyncAuthAdapter {
    fn refresh_session<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        refresh_token: &'a str,
    ) -> AuthFuture<'a, Result<RefreshedSession, AuthTokenError>> {
        Box::pin(async move {
            let client = build_guarded_client(server_url, allow_local_http)
                .map_err(AuthTokenError::Network)?;
            let url = format!("{}/v1/auth/refresh", server_url.trim_end_matches('/'));
            let resp = client
                .post(&url)
                .json(&serde_json::json!({ "refresh_token": refresh_token }))
                .send()
                .await
                .map_err(|_| AuthTokenError::Network("Could not reach Sync Server".to_string()))?;
            if resp.status() == reqwest::StatusCode::UNAUTHORIZED {
                return Err(AuthTokenError::SessionRevoked);
            }
            if !resp.status().is_success() {
                return Err(AuthTokenError::Network(format!(
                    "Sync Server returned HTTP {}",
                    resp.status().as_u16()
                )));
            }
            read_bounded_json_64k(resp, "Invalid refresh response")
                .await
                .map_err(AuthTokenError::Network)
        })
    }

    fn logout_session<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        access_token: Option<&'a str>,
        refresh_token: Option<&'a str>,
    ) -> AuthFuture<'a, Result<(), String>> {
        Box::pin(async move {
            let client = build_guarded_client(server_url, allow_local_http)?;
            let url = format!("{}/v1/auth/logout", server_url.trim_end_matches('/'));
            let mut req = client.post(&url);
            if let Some(tok) = access_token {
                req = req.bearer_auth(tok);
            }
            let body = match refresh_token {
                Some(r) => serde_json::json!({ "refresh_token": r }),
                None => serde_json::json!({}),
            };
            let _ = req.json(&body).send().await;
            Ok(())
        })
    }

    fn revoke_device_session<'a>(
        &'a self,
        server_url: &'a str,
        allow_local_http: bool,
        access_token: &'a str,
        device_id: &'a str,
    ) -> AuthFuture<'a, Result<(), String>> {
        Box::pin(async move {
            let clean = uuid::Uuid::parse_str(device_id.trim())
                .map_err(|_| "Invalid device ID.".to_string())?
                .to_string();
            let client = build_guarded_client(server_url, allow_local_http)?;
            let url = format!(
                "{}/v1/auth/devices/{clean}",
                server_url.trim_end_matches('/')
            );
            let resp = client
                .delete(&url)
                .bearer_auth(access_token)
                .send()
                .await
                .map_err(|_| "Could not reach Sync Server".to_string())?;
            if !resp.status().is_success() {
                return Err(format!(
                    "Could not revoke device (HTTP {})",
                    resp.status().as_u16()
                ));
            }
            Ok(())
        })
    }
}

pub struct AuthClientState {
    pub ram: StdMutex<AuthRamTokens>,
    pub refresh_lock: AsyncMutex<()>,
    port: Arc<dyn SyncAuthPort>,
    vault: Arc<dyn RefreshTokenVault>,
}

impl AuthClientState {
    pub fn new() -> Self {
        Self::with_ports(
            Arc::new(HttpSyncAuthAdapter),
            Arc::new(KeyringRefreshVault),
        )
    }

    pub fn with_ports(
        port: Arc<dyn SyncAuthPort>,
        vault: Arc<dyn RefreshTokenVault>,
    ) -> Self {
        Self {
            ram: StdMutex::new(AuthRamTokens {
                keychain_available: true,
                ..Default::default()
            }),
            refresh_lock: AsyncMutex::new(()),
            port,
            vault,
        }
    }

    pub fn set_session_tokens(
        &self,
        account_id: &str,
        device_id: &str,
        access_token: String,
        refresh_token: String,
        expires_in: i64,
    ) -> bool {
        let stored_in_keychain = self.vault.store_refresh(account_id, device_id, &refresh_token);
        if let Ok(mut g) = self.ram.lock() {
            g.access_token = Some(Zeroizing::new(access_token));
            g.access_expires_at = now_unix() + expires_in;
            g.refresh_token = Some(Zeroizing::new(refresh_token));
            g.keychain_available = stored_in_keychain;
            g.pending_mfa = None;
        }
        stored_in_keychain
    }

    pub fn clear_ram_and_keychain(&self, account_id: Option<&str>, device_id: Option<&str>) {
        if let (Some(a), Some(d)) = (account_id, device_id) {
            self.vault.delete_refresh(a, d);
        }
        if let Ok(mut g) = self.ram.lock() {
            g.access_token = None;
            g.access_expires_at = 0;
            g.refresh_token = None;
            g.pending_mfa = None;
        }
    }

    pub fn has_any_refresh_token(&self, account_id: &str, device_id: &str) -> bool {
        if let Ok(g) = self.ram.lock() {
            if g.refresh_token.is_some() {
                return true;
            }
        }
        if let Some(tok) = self.vault.load_refresh(account_id, device_id) {
            if let Ok(mut g) = self.ram.lock() {
                g.refresh_token = Some(tok);
                g.keychain_available = true;
            }
            return true;
        }
        false
    }

    /// Keychain-backed logout: loads refresh token from vault when RAM is empty so the server
    /// revokes the session even after an app restart.
    pub async fn logout_remote(
        &self,
        server_url: &str,
        allow_local_http: bool,
        account_id: &str,
        device_id: &str,
    ) -> Result<(), String> {
        let (access_opt, mut refresh_opt) = self
            .ram
            .lock()
            .ok()
            .map(|g| (g.access_token.clone(), g.refresh_token.clone()))
            .unwrap_or((None, None));
        if refresh_opt.is_none() {
            refresh_opt = self.vault.load_refresh(account_id, device_id);
        }
        self.port
            .logout_session(
                server_url,
                allow_local_http,
                access_opt.as_deref().map(String::as_str),
                refresh_opt.as_deref().map(String::as_str),
            )
            .await
    }

    /// Strict UUID-validated device revocation via `SyncAuthPort`.
    pub async fn revoke_device(
        &self,
        server_url: &str,
        allow_local_http: bool,
        access_token: &str,
        device_id: &str,
    ) -> Result<(), String> {
        let clean = uuid::Uuid::parse_str(device_id.trim())
            .map_err(|_| "Invalid device ID.".to_string())?
            .to_string();
        self.port
            .revoke_device_session(server_url, allow_local_http, access_token, &clean)
            .await
    }

    /// Single-flight access token acquisition + refresh (serialized via `refresh_lock` to prevent self-revocation).
    pub async fn get_valid_access_token(
        &self,
        server_url: &str,
        allow_local_http: bool,
        account_id: &str,
        device_id: &str,
        force_refresh: bool,
    ) -> Result<Zeroizing<String>, AuthTokenError> {
        let now = now_unix();
        if !force_refresh {
            if let Ok(g) = self.ram.lock() {
                if let Some(ref tok) = g.access_token {
                    if g.access_expires_at > now + 60 {
                        return Ok(tok.clone());
                    }
                }
            }
        }

        let _guard = self.refresh_lock.lock().await;
        let now2 = now_unix();
        if !force_refresh {
            if let Ok(g) = self.ram.lock() {
                if let Some(ref tok) = g.access_token {
                    if g.access_expires_at > now2 + 60 {
                        return Ok(tok.clone());
                    }
                }
            }
        }

        let refresh_tok = {
            let from_ram = self.ram.lock().ok().and_then(|g| g.refresh_token.clone());
            match from_ram {
                Some(t) => t,
                None => self
                    .vault
                    .load_refresh(account_id, device_id)
                    .ok_or(AuthTokenError::NeedsReauth)?,
            }
        };

        let body = match self
            .port
            .refresh_session(server_url, allow_local_http, &refresh_tok)
            .await
        {
            Ok(b) => b,
            Err(AuthTokenError::SessionRevoked) => {
                self.clear_ram_and_keychain(Some(account_id), Some(device_id));
                return Err(AuthTokenError::SessionRevoked);
            }
            Err(e) => return Err(e),
        };
        let access_clone = Zeroizing::new(body.access_token.clone());
        self.set_session_tokens(
            account_id,
            device_id,
            body.access_token,
            body.refresh_token,
            body.expires_in,
        );
        Ok(access_clone)
    }
}

#[derive(Debug)]
pub enum AuthTokenError {
    NeedsReauth,
    SessionRevoked,
    Network(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthStatusDto {
    pub signed_in: bool,
    pub needs_reauth: bool,
    pub server_url: String,
    pub account_id: String,
    pub username: String,
    pub is_owner: bool,
    pub totp_enabled: bool,
    pub device_id: String,
    pub device_name: String,
    pub using_local_http: bool,
    pub keychain_available: bool,
    pub local_lock_enabled: bool,
    pub local_lock_timeout_secs: u64,
    pub is_locked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum LoginOutcomeDto {
    Authenticated { auth: AuthStatusDto },
    MfaRequired { challenge_id: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TotpSetupDto {
    pub otpauth_uri: String,
    pub secret_base32: String,
    pub qr_png_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TotpConfirmDto {
    pub totp_enabled: bool,
    pub backup_codes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceSessionDto {
    pub id: String,
    pub device_name: String,
    pub platform: String,
    pub created_at: i64,
    pub last_seen_at: i64,
    pub is_current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InviteDto {
    pub invite_code: String,
    pub expires_at: i64,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn app_lock_rejects_when_locked_and_enforces_cooldown() {
        let lock = AppLockState::new(true);
        assert!(lock.require_unlocked().is_err());
        let hash = hash_local_passphrase("correct-passphrase").expect("hash");

        for i in 1..=4 {
            let out = lock.try_unlock("wrong-pass".to_string(), hash.clone()).await;
            assert!(!out.unlocked);
            assert_eq!(out.attempts_remaining, 5 - i);
            assert_eq!(out.cooldown_secs_remaining, 0);
        }
        let fifth = lock.try_unlock("wrong-pass".to_string(), hash.clone()).await;
        assert!(!fifth.unlocked);
        assert_eq!(fifth.attempts_remaining, 0);
        assert!(fifth.cooldown_secs_remaining > 0);

        // Even right passphrase is rejected during active 30s cooldown
        let during_cd = lock.try_unlock("correct-passphrase".to_string(), hash.clone()).await;
        assert!(!during_cd.unlocked);
        assert!(during_cd.cooldown_secs_remaining > 0);

        // Fresh lock unlocks cleanly with right passphrase
        let lock2 = AppLockState::new(true);
        let ok = lock2.try_unlock("correct-passphrase".to_string(), hash.clone()).await;
        assert!(ok.unlocked);
        assert!(lock2.require_unlocked().is_ok());

        // Unlocked-session passphrase verification (change/disable) enforces the same 5-attempt cooldown
        for i in 1..=4 {
            let err = lock2
                .verify_passphrase_with_cooldown("wrong".to_string(), hash.clone())
                .await
                .expect_err("wrong passphrase should fail");
            assert!(err.contains(&format!("{} attempts remaining", 5 - i)));
        }
        let fifth = lock2
            .verify_passphrase_with_cooldown("wrong".to_string(), hash.clone())
            .await
            .expect_err("5th wrong attempt triggers cooldown");
        assert!(fifth.contains("30s"));

        // Active cooldown rejects even the correct passphrase
        let blocked = lock2
            .verify_passphrase_with_cooldown("correct-passphrase".to_string(), hash.clone())
            .await
            .expect_err("cooldown blocks valid passphrase");
        assert!(blocked.contains("Try again in"));

        // Valid passphrase on a fresh unlocked state succeeds and resets failed attempts
        let lock3 = AppLockState::new(false);
        assert!(lock3
            .verify_passphrase_with_cooldown("wrong".to_string(), hash.clone())
            .await
            .is_err());
        assert!(lock3
            .verify_passphrase_with_cooldown("correct-passphrase".to_string(), hash)
            .await
            .is_ok());
    }
}
