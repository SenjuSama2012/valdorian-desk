
use focus_core::SyncAccountState;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;
use zeroize::Zeroizing;

use crate::HostState;
use crate::auth::{
    AuthClientState, AuthStatusDto, AuthTokenError, DeviceSessionDto, InviteDto,
    LoginOutcomeDto, PendingMfaChallenge, TotpConfirmDto, TotpSetupDto, UnlockOutcomeDto,
    hash_local_passphrase, now_unix,
};
use crate::net_guard::{build_guarded_client, validate_sync_server_url};
use crate::sync_engine::{RecoveryKeyDto, SyncEngineState, SyncStatusDto};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OnboardingStateDto {
    pub completed: bool,
    pub completed_at: Option<String>,
    pub local_hermes_detected: bool,
}

fn current_platform() -> &'static str {
    if cfg!(target_os = "linux") {
        "linux"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "other"
    }
}

/// Symlink-safe local Hermes detection (`!is_symlink && is_dir` on `hermes_home()`, then `!is_symlink && is_file` on `config.yaml`).
pub(crate) fn detect_local_hermes_in(hermes_dir: &std::path::Path) -> bool {
    let Ok(dir_meta) = std::fs::symlink_metadata(hermes_dir) else {
        return false;
    };
    if dir_meta.file_type().is_symlink() || !dir_meta.file_type().is_dir() {
        return false;
    }
    let cfg_path = hermes_dir.join("config.yaml");
    let Ok(cfg_meta) = std::fs::symlink_metadata(&cfg_path) else {
        return false;
    };
    !cfg_meta.file_type().is_symlink() && cfg_meta.file_type().is_file()
}

fn build_auth_status(
    host: &HostState,
    auth: &AuthClientState,
) -> Result<AuthStatusDto, String> {
    let is_locked = host.is_locked();
    let local_lock = host.with_store_bypass_lock(|s| s.get_local_app_lock())?;
    let local_lock_enabled = local_lock.is_some();
    let local_lock_timeout_secs = local_lock.as_ref().map(|r| r.idle_timeout_secs).unwrap_or(0);

    // Redact account metadata while locked (Track 4.1 Hostile R2)
    if is_locked {
        return Ok(AuthStatusDto {
            signed_in: false,
            needs_reauth: false,
            server_url: String::new(),
            account_id: String::new(),
            username: String::new(),
            is_owner: false,
            totp_enabled: false,
            device_id: String::new(),
            device_name: String::new(),
            using_local_http: false,
            keychain_available: true,
            local_lock_enabled,
            local_lock_timeout_secs,
            is_locked: true,
        });
    }

    let acct = host.with_store(|s| s.get_sync_account_state())?;
    let keychain_available = auth.ram.lock().map(|g| g.keychain_available).unwrap_or(true);

    match acct {
        Some(st) => {
            let has_token = auth.has_any_refresh_token(&st.account_id, &st.device_id);
            Ok(AuthStatusDto {
                signed_in: has_token,
                needs_reauth: !has_token,
                server_url: st.server_url,
                account_id: st.account_id,
                username: st.username,
                is_owner: st.is_owner,
                totp_enabled: st.totp_enabled,
                device_id: st.device_id,
                device_name: st.device_name,
                using_local_http: st.using_local_http,
                keychain_available,
                local_lock_enabled,
                local_lock_timeout_secs,
                is_locked: false,
            })
        }
        None => Ok(AuthStatusDto {
            signed_in: false,
            needs_reauth: false,
            server_url: String::new(),
            account_id: String::new(),
            username: String::new(),
            is_owner: false,
            totp_enabled: false,
            device_id: String::new(),
            device_name: String::new(),
            using_local_http: false,
            keychain_available,
            local_lock_enabled,
            local_lock_timeout_secs,
            is_locked: false,
        }),
    }
}

#[tauri::command]
pub(crate) fn auth_get_status(
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
) -> Result<AuthStatusDto, String> {
    build_auth_status(&host, &auth)
}

#[derive(Deserialize)]
struct ServerAccountSummary {
    account_id: String,
    username: String,
    is_owner: bool,
    totp_enabled: bool,
}

#[derive(Deserialize)]
struct ServerSessionResp {
    account: ServerAccountSummary,
    device_id: String,
    access_token: String,
    refresh_token: String,
    expires_in: i64,
}

#[derive(Deserialize)]
struct ServerErrorBody {
    error: Option<String>,
}

const MAX_AUTH_JSON_BYTES: usize = 64 * 1024;

async fn read_bounded_auth_json<T: serde::de::DeserializeOwned>(
    mut resp: reqwest::Response,
    err_msg: &str,
) -> Result<T, String> {
    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|_| err_msg.to_string())? {
        if buf.len().saturating_add(chunk.len()) > MAX_AUTH_JSON_BYTES {
            return Err("Sync Server response exceeded size limit".to_string());
        }
        buf.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&buf).map_err(|_| err_msg.to_string())
}

/// Single canonical teardown of local Sync Account session state (RAM tokens, OS keychain,
/// RecoveryKeyVault, `sync_account_state`, `sync_state`, and `sync.session_epoch`).
pub(crate) fn clear_local_session(
    host: &HostState,
    auth: &AuthClientState,
    sync: &SyncEngineState,
) -> Result<(), String> {
    let prev = host.with_store_bypass_lock(|s| s.get_sync_account_state()).ok().flatten();
    if let Some(ref st) = prev {
        auth.clear_ram_and_keychain(Some(&st.account_id), Some(&st.device_id));
        sync.clear_key_and_state(Some(&st.account_id));
    } else {
        auth.clear_ram_and_keychain(None, None);
        sync.clear_key_and_state(None);
    }
    host.with_store_bypass_lock(|s| {
        s.clear_sync_account_state()?;
        s.clear_sync_state()
    })
}

fn clear_prior_session_if_switched(
    host: &HostState,
    auth: &AuthClientState,
    sync: &SyncEngineState,
    next_account_id: &str,
    next_server_url: &str,
) {
    let switched = host
        .with_store_bypass_lock(|s| s.get_sync_account_state())
        .ok()
        .flatten()
        .is_some_and(|prev| prev.account_id != next_account_id || prev.server_url != next_server_url);
    if switched {
        let _ = clear_local_session(host, auth, sync);
    }
}

async fn extract_server_error(resp: reqwest::Response, fallback: &str) -> String {
    let status = resp.status().as_u16();
    if let Ok(body) = read_bounded_auth_json::<ServerErrorBody>(resp, fallback).await {
        if let Some(msg) = body.error {
            if !msg.trim().is_empty() {
                return msg;
            }
        }
    }
    format!("{fallback} (HTTP {status})")
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn auth_register(
    server_url: String,
    allow_local_http: bool,
    username: String,
    password: String,
    device_name: String,
    bootstrap_token: Option<String>,
    invite_code: Option<String>,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<AuthStatusDto, String> {
    host.require_unlocked()?;
    let (normalized, using_local_http) = validate_sync_server_url(&server_url, allow_local_http)?;
    let client = build_guarded_client(&normalized, allow_local_http)?;
    let url = format!("{normalized}/v1/auth/register");
    let resp = client
        .post(&url)
        .json(&serde_json::json!({
            "username": username,
            "password": password,
            "device_name": device_name,
            "platform": current_platform(),
            "bootstrap_token": bootstrap_token,
            "invite_code": invite_code,
        }))
        .send()
        .await
        .map_err(|_| "Could not reach Sync Server".to_string())?;

    if !resp.status().is_success() {
        return Err(extract_server_error(resp, "Registration failed").await);
    }
    let data: ServerSessionResp =
        read_bounded_auth_json(resp, "Invalid registration response").await?;

    clear_prior_session_if_switched(&host, &auth, &sync, &data.account.account_id, &normalized);
    auth.set_session_tokens(
        &data.account.account_id,
        &data.device_id,
        data.access_token,
        data.refresh_token,
        data.expires_in,
    );
    let state = SyncAccountState {
        server_url: normalized,
        account_id: data.account.account_id,
        username: data.account.username,
        device_id: data.device_id,
        device_name,
        is_owner: data.account.is_owner,
        totp_enabled: data.account.totp_enabled,
        using_local_http,
        signed_in_at: now_unix().to_string(),
    };
    host.with_store(|s| s.set_sync_account_state(&state))?;
    build_auth_status(&host, &auth)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn auth_login(
    server_url: String,
    allow_local_http: bool,
    username: String,
    password: String,
    device_name: String,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<LoginOutcomeDto, String> {
    host.require_unlocked()?;
    let (normalized, using_local_http) = validate_sync_server_url(&server_url, allow_local_http)?;
    let client = build_guarded_client(&normalized, allow_local_http)?;
    let url = format!("{normalized}/v1/auth/login");
    let resp = client
        .post(&url)
        .json(&serde_json::json!({
            "username": username,
            "password": password,
            "device_name": device_name,
            "platform": current_platform(),
        }))
        .send()
        .await
        .map_err(|_| "Could not reach Sync Server".to_string())?;

    if !resp.status().is_success() {
        return Err(extract_server_error(resp, "Sign-in failed").await);
    }

    #[derive(Deserialize)]
    #[serde(tag = "status", rename_all = "snake_case")]
    enum ServerLoginResp {
        Authenticated {
            account: ServerAccountSummary,
            device_id: String,
            access_token: String,
            refresh_token: String,
            expires_in: i64,
        },
        MfaRequired {
            challenge_token: String,
            expires_in: i64,
        },
    }

    let parsed: ServerLoginResp = read_bounded_auth_json(resp, "Invalid sign-in response").await?;

    match parsed {
        ServerLoginResp::Authenticated {
            account,
            device_id,
            access_token,
            refresh_token,
            expires_in,
        } => {
            clear_prior_session_if_switched(&host, &auth, &sync, &account.account_id, &normalized);
            auth.set_session_tokens(
                &account.account_id,
                &device_id,
                access_token,
                refresh_token,
                expires_in,
            );
            let st = SyncAccountState {
                server_url: normalized,
                account_id: account.account_id,
                username: account.username,
                device_id,
                device_name,
                is_owner: account.is_owner,
                totp_enabled: account.totp_enabled,
                using_local_http,
                signed_in_at: now_unix().to_string(),
            };
            host.with_store(|s| s.set_sync_account_state(&st))?;
            Ok(LoginOutcomeDto::Authenticated {
                auth: build_auth_status(&host, &auth)?,
            })
        }
        ServerLoginResp::MfaRequired {
            challenge_token,
            expires_in,
        } => {
            let challenge_id = Uuid::new_v4().to_string();
            if let Ok(mut g) = auth.ram.lock() {
                g.pending_mfa = Some(PendingMfaChallenge {
                    challenge_id: challenge_id.clone(),
                    challenge_token: Zeroizing::new(challenge_token),
                    server_url: normalized,
                    allow_local_http,
                    device_name,
                    expires_at: now_unix() + expires_in,
                    failed_attempts: 0,
                });
            }
            Ok(LoginOutcomeDto::MfaRequired { challenge_id })
        }
    }
}

#[tauri::command]
pub(crate) async fn auth_verify_totp(
    challenge_id: String,
    code: String,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<AuthStatusDto, String> {
    host.require_unlocked()?;
    let (token, server_url, allow_local_http, device_name) = {
        let mut g = auth.ram.lock().map_err(|_| "Auth lock error".to_string())?;
        let Some(ref pending) = g.pending_mfa else {
            return Err("No active 2FA challenge — please sign in again".to_string());
        };
        if pending.challenge_id != challenge_id || pending.expires_at <= now_unix() {
            g.pending_mfa = None;
            return Err("2FA challenge expired — please sign in again".to_string());
        }
        (
            pending.challenge_token.clone(),
            pending.server_url.clone(),
            pending.allow_local_http,
            pending.device_name.clone(),
        )
    };

    let client = build_guarded_client(&server_url, allow_local_http)?;
    let url = format!("{server_url}/v1/auth/login/totp");
    let resp = client
        .post(&url)
        .json(&serde_json::json!({
            "challenge_token": &*token,
            "code": code,
        }))
        .send()
        .await
        .map_err(|_| "Could not reach Sync Server".to_string())?;

    if !resp.status().is_success() {
        if let Ok(mut g) = auth.ram.lock() {
            if let Some(ref mut pending) = g.pending_mfa {
                pending.failed_attempts = pending.failed_attempts.saturating_add(1);
                if pending.failed_attempts >= 5 {
                    g.pending_mfa = None;
                }
            }
        }
        return Err(extract_server_error(resp, "2FA verification failed").await);
    }

    #[derive(Deserialize)]
    struct TotpLoginResp {
        account: ServerAccountSummary,
        device_id: String,
        access_token: String,
        refresh_token: String,
        expires_in: i64,
    }
    let data: TotpLoginResp = read_bounded_auth_json(resp, "Invalid 2FA response").await?;

    clear_prior_session_if_switched(&host, &auth, &sync, &data.account.account_id, &server_url);
    auth.set_session_tokens(
        &data.account.account_id,
        &data.device_id,
        data.access_token,
        data.refresh_token,
        data.expires_in,
    );
    let (_, using_local_http) = validate_sync_server_url(&server_url, allow_local_http)?;
    let st = SyncAccountState {
        server_url,
        account_id: data.account.account_id,
        username: data.account.username,
        device_id: data.device_id,
        device_name,
        is_owner: data.account.is_owner,
        totp_enabled: data.account.totp_enabled,
        using_local_http,
        signed_in_at: now_unix().to_string(),
    };
    host.with_store(|s| s.set_sync_account_state(&st))?;
    build_auth_status(&host, &auth)
}

#[tauri::command]
pub(crate) async fn auth_logout(
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<(), String> {
    host.require_unlocked()?;
    let acct = host.with_store(|s| s.get_sync_account_state())?;
    if let Some(ref st) = acct {
        let _ = auth
            .logout_remote(
                &st.server_url,
                st.using_local_http,
                &st.account_id,
                &st.device_id,
            )
            .await;
    }
    clear_local_session(&host, &auth, &sync)
}

async fn require_authed_token(
    host: &HostState,
    auth: &AuthClientState,
    sync: &SyncEngineState,
) -> Result<(SyncAccountState, Zeroizing<String>), String> {
    let st = host
        .with_store(|s| s.get_sync_account_state())?
        .ok_or_else(|| "Not signed into a Sync Account".to_string())?;
    match auth
        .get_valid_access_token(
            &st.server_url,
            st.using_local_http,
            &st.account_id,
            &st.device_id,
            false,
        )
        .await
    {
        Ok(tok) => Ok((st, tok)),
        Err(AuthTokenError::SessionRevoked) => {
            let _ = clear_local_session(host, auth, sync);
            Err("Session revoked — please sign in again".to_string())
        }
        Err(AuthTokenError::NeedsReauth) => Err("Please sign in again".to_string()),
        Err(AuthTokenError::Network(m)) => Err(m),
    }
}

#[tauri::command]
pub(crate) async fn auth_totp_begin(
    current_password: String,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<TotpSetupDto, String> {
    host.require_unlocked()?;
    let (st, token) = require_authed_token(&host, &auth, &sync).await?;
    let client = build_guarded_client(&st.server_url, st.using_local_http)?;
    let url = format!("{}/v1/auth/totp/setup", st.server_url.trim_end_matches('/'));
    let resp = client
        .post(&url)
        .bearer_auth(&*token)
        .json(&serde_json::json!({ "current_password": current_password }))
        .send()
        .await
        .map_err(|_| "Could not reach Sync Server".to_string())?;
    if !resp.status().is_success() {
        return Err(extract_server_error(resp, "Could not start 2FA setup").await);
    }
    resp.json::<TotpSetupDto>()
        .await
        .map_err(|_| "Invalid 2FA setup response".to_string())
}

#[tauri::command]
pub(crate) async fn auth_totp_confirm(
    code: String,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<TotpConfirmDto, String> {
    host.require_unlocked()?;
    let (mut st, token) = require_authed_token(&host, &auth, &sync).await?;
    let client = build_guarded_client(&st.server_url, st.using_local_http)?;
    let url = format!("{}/v1/auth/totp/confirm", st.server_url.trim_end_matches('/'));
    let resp = client
        .post(&url)
        .bearer_auth(&*token)
        .json(&serde_json::json!({ "code": code }))
        .send()
        .await
        .map_err(|_| "Could not reach Sync Server".to_string())?;
    if !resp.status().is_success() {
        return Err(extract_server_error(resp, "2FA confirmation failed").await);
    }
    let data: TotpConfirmDto = resp
        .json()
        .await
        .map_err(|_| "Invalid 2FA confirmation response".to_string())?;
    st.totp_enabled = true;
    host.with_store(|s| s.set_sync_account_state(&st))?;
    Ok(data)
}

fn build_totp_disable_payload(
    current_password: &str,
    code: Option<&str>,
    typed_confirmation: Option<&str>,
) -> Result<(serde_json::Value, bool), String> {
    let trimmed_code = code.map(str::trim).filter(|s| !s.is_empty());
    if let Some(valid_code) = trimmed_code {
        return Ok((
            serde_json::json!({
                "current_password": current_password,
                "code": valid_code,
            }),
            false,
        ));
    }
    if typed_confirmation.map(str::trim) != Some("DISABLE 2FA") {
        return Err(
            "Type DISABLE 2FA to confirm password-only 2FA reset on this signed-in device."
                .to_string(),
        );
    }
    Ok((
        serde_json::json!({
            "current_password": current_password,
            "confirm_reset": true,
            "typed_confirmation": "DISABLE 2FA",
        }),
        true,
    ))
}

#[tauri::command]
pub(crate) async fn auth_totp_disable(
    current_password: String,
    code: Option<String>,
    typed_confirmation: Option<String>,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<AuthStatusDto, String> {
    host.require_unlocked()?;
    let (payload, is_owner_reset) = build_totp_disable_payload(
        &current_password,
        code.as_deref(),
        typed_confirmation.as_deref(),
    )?;
    let (mut st, token) = require_authed_token(&host, &auth, &sync).await?;
    let client = build_guarded_client(&st.server_url, st.using_local_http)?;
    let url = format!("{}/v1/auth/totp/disable", st.server_url.trim_end_matches('/'));
    let resp = client
        .post(&url)
        .bearer_auth(&*token)
        .json(&payload)
        .send()
        .await
        .map_err(|_| "Could not reach Sync Server".to_string())?;
    if !resp.status().is_success() {
        let status = resp.status().as_u16();
        if is_owner_reset && (status == 400 || status == 422) {
            return Err(
                "This Sync Server version still requires a 6-digit authenticator or backup code to disable 2FA. Use a backup code or update your Sync Server to enable password-only owner reset."
                    .to_string(),
            );
        }
        return Err(extract_server_error(resp, "Could not disable 2FA").await);
    }
    st.totp_enabled = false;
    host.with_store(|s| s.set_sync_account_state(&st))?;
    build_auth_status(&host, &auth)
}

#[tauri::command]
pub(crate) async fn auth_list_devices(
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<Vec<DeviceSessionDto>, String> {
    host.require_unlocked()?;
    let (st, token) = require_authed_token(&host, &auth, &sync).await?;
    let client = build_guarded_client(&st.server_url, st.using_local_http)?;
    let url = format!("{}/v1/auth/devices", st.server_url.trim_end_matches('/'));
    let resp = client
        .get(&url)
        .bearer_auth(&*token)
        .send()
        .await
        .map_err(|_| "Could not reach Sync Server".to_string())?;
    if !resp.status().is_success() {
        return Err(extract_server_error(resp, "Could not list devices").await);
    }
    #[derive(Deserialize)]
    struct ListResp {
        devices: Vec<DeviceSessionDto>,
    }
    let data: ListResp = resp
        .json()
        .await
        .map_err(|_| "Invalid devices response".to_string())?;
    Ok(data.devices)
}

#[tauri::command]
pub(crate) async fn auth_revoke_device(
    device_id: String,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<AuthStatusDto, String> {
    host.require_unlocked()?;
    let (st, token) = require_authed_token(&host, &auth, &sync).await?;
    auth.revoke_device(&st.server_url, st.using_local_http, &token, &device_id)
        .await?;
    if device_id.trim() == st.device_id {
        clear_local_session(&host, &auth, &sync)?;
    }
    build_auth_status(&host, &auth)
}

#[tauri::command]
pub(crate) async fn auth_create_invite(
    ttl_hours: Option<u64>,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<InviteDto, String> {
    host.require_unlocked()?;
    let (st, token) = require_authed_token(&host, &auth, &sync).await?;
    let client = build_guarded_client(&st.server_url, st.using_local_http)?;
    let url = format!("{}/v1/auth/invites", st.server_url.trim_end_matches('/'));
    let resp = client
        .post(&url)
        .bearer_auth(&*token)
        .json(&serde_json::json!({ "ttl_hours": ttl_hours.unwrap_or(24) }))
        .send()
        .await
        .map_err(|_| "Could not reach Sync Server".to_string())?;
    if !resp.status().is_success() {
        return Err(extract_server_error(resp, "Could not create invite").await);
    }
    resp.json::<InviteDto>()
        .await
        .map_err(|_| "Invalid invite response".to_string())
}

#[tauri::command]
pub(crate) async fn local_lock_enable(
    passphrase: String,
    idle_timeout_secs: u64,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
) -> Result<AuthStatusDto, String> {
    host.require_unlocked()?;
    let hash = tokio::task::spawn_blocking(move || hash_local_passphrase(&passphrase))
        .await
        .map_err(|_| "Passphrase hashing failed".to_string())??;
    host.with_store(|s| s.set_local_app_lock(&hash, idle_timeout_secs))?;
    build_auth_status(&host, &auth)
}

#[tauri::command]
pub(crate) async fn local_lock_change_passphrase(
    current_passphrase: String,
    new_passphrase: String,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
) -> Result<AuthStatusDto, String> {
    host.require_unlocked()?;
    let existing = host
        .with_store_bypass_lock(|s| s.get_local_app_lock())?
        .ok_or_else(|| "Local App Lock is not enabled".to_string())?;
    let stored_hash = existing.passphrase_hash.clone();
    host.verify_passphrase_with_cooldown(current_passphrase, stored_hash)
        .await?;
    let new_hash = tokio::task::spawn_blocking(move || hash_local_passphrase(&new_passphrase))
        .await
        .map_err(|_| "Passphrase hashing failed".to_string())??;
    host.with_store(|s| s.set_local_app_lock(&new_hash, existing.idle_timeout_secs))?;
    build_auth_status(&host, &auth)
}

#[tauri::command]
pub(crate) fn local_lock_update_timeout(
    idle_timeout_secs: u64,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
) -> Result<AuthStatusDto, String> {
    host.require_unlocked()?;
    host.with_store(|s| s.update_local_app_lock_timeout(idle_timeout_secs))?;
    build_auth_status(&host, &auth)
}

#[tauri::command]
pub(crate) async fn local_lock_disable(
    current_passphrase: String,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
) -> Result<AuthStatusDto, String> {
    host.require_unlocked()?;
    let existing = host
        .with_store_bypass_lock(|s| s.get_local_app_lock())?
        .ok_or_else(|| "Local App Lock is not enabled".to_string())?;
    let stored_hash = existing.passphrase_hash.clone();
    host.verify_passphrase_with_cooldown(current_passphrase, stored_hash)
        .await?;
    host.with_store(|s| s.clear_local_app_lock())?;
    host.set_locked(false);
    build_auth_status(&host, &auth)
}

/// Canonical AppLock teardown shared by the IPC `local_lock_lock_now` command,
/// tray "Lock Desk", and tray pre-show idle-lock enforcement.
///
/// - No-op returning `Ok(())` if already locked.
/// - Never locks if Local App Lock is not configured.
/// - Never clears the OS keychain recovery key.
pub(crate) fn perform_lock_now(app: &AppHandle) -> Result<(), String> {
    let host = app.state::<HostState>();
    if host.is_locked() {
        return Ok(());
    }
    if host
        .with_store_bypass_lock(|s| s.get_local_app_lock())?
        .is_none()
    {
        return Err("Local App Lock is not enabled".to_string());
    }
    // Set locked = true FIRST so no concurrent *_browser_open or watcher emit can race in,
    // then cancel active turns (including council runs), clear detach undo stash,
    // clear transient sync display notices (without touching the recovery key),
    // close Research & Calibre webviews, and stop the vault watcher.
    host.set_locked(true);
    if let Some(sync) = app.try_state::<SyncEngineState>() {
        sync.clear_transient_notices();
    }
    let cancelled = host.active_runs().cancel_all_runs();
    if !cancelled.is_empty() {
        let gateway = app
            .try_state::<crate::HermesState>()
            .and_then(|hermes| hermes.maybe_port().ok().flatten());
        crate::turn_engine::spawn_best_effort_stops(gateway, cancelled);
    }
    if let Some(adler) = host.adler() {
        adler.clear_detach_undo();
        let _ = adler.flush_blocking();
    }
    if let Some(forgejo) = app.try_state::<std::sync::Arc<crate::forgejo::ForgejoBadgeState>>() {
        forgejo.purge_cache();
    }
    let _ = host.with_store_bypass_lock(|s| s.recover_stale_sending_outbox_items());
    if let Some(watcher) = app.try_state::<crate::vault_watcher::VaultWatcherState>() {
        watcher.stop();
    }
    let _ = crate::research_browser::close_research_browser(app);
    let _ = crate::calibre_browser::close_calibre_browser(app);
    let _ = app.emit_to(
        "main",
        "desk://auth-updated",
        serde_json::json!({ "locked": true }),
    );
    Ok(())
}

#[tauri::command]
pub(crate) fn local_lock_lock_now(
    app: AppHandle,
    host: tauri::State<'_, HostState>,
) -> Result<(), String> {
    host.require_unlocked()?;
    perform_lock_now(&app)
}

#[tauri::command]
pub(crate) async fn local_lock_unlock(
    app: AppHandle,
    passphrase: String,
    host: tauri::State<'_, HostState>,
) -> Result<UnlockOutcomeDto, String> {
    let existing = host
        .with_store_bypass_lock(|s| s.get_local_app_lock())?
        .ok_or_else(|| "Local App Lock is not enabled".to_string())?;
    let outcome = host.try_unlock(passphrase, existing.passphrase_hash).await;
    if outcome.unlocked {
        if let Some(runtime) = app.try_state::<crate::mcp::McpRuntime>() {
            if !runtime.is_running() {
                if let Err(err) = crate::mcp::start(&app) {
                    app.state::<crate::diagnostics::DiagnosticsLog>().record(
                        "ERROR",
                        "mcp",
                        &format!("MCP listener did not start after unlock: {err}"),
                    );
                    crate::mcp::emit_listener_error(&app, &err);
                } else {
                    app.state::<crate::diagnostics::DiagnosticsLog>().record(
                        "INFO",
                        "mcp",
                        "Embedded Desk MCP listener started after unlock.",
                    );
                }
            }
        }
    }
    Ok(outcome)
}

// --- Track 4.2 Sync IPC Commands ---

#[tauri::command]
pub(crate) async fn sync_get_status(
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<SyncStatusDto, String> {
    host.require_unlocked()?;
    if let Some(st) = host.with_store(|s| s.get_sync_account_state())? {
        if sync.load_key_if_present(&st.account_id).is_none() {
            let _ = sync
                .probe_server_key_check(
                    &auth,
                    &st.server_url,
                    st.using_local_http,
                    &st.account_id,
                    &st.device_id,
                )
                .await;
        }
    }
    host.with_store(|s| Ok(sync.snapshot_status(s)))
}

#[tauri::command]
pub(crate) async fn sync_generate_recovery_key(
    app: AppHandle,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<RecoveryKeyDto, String> {
    host.require_unlocked()?;
    let st = host
        .with_store(|s| s.get_sync_account_state())?
        .ok_or_else(|| "Not signed into a Sync Account".to_string())?;
    let dto = sync
        .generate_recovery_key(
            &auth,
            &st.server_url,
            st.using_local_http,
            &st.account_id,
            &st.device_id,
        )
        .await?;
    if !host.is_locked() {
        let _ = app.emit("desk://sync-updated", ());
    }
    Ok(dto)
}

#[tauri::command]
pub(crate) async fn sync_import_recovery_key(
    app: AppHandle,
    formatted_key: String,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<SyncStatusDto, String> {
    host.require_unlocked()?;
    let st = host
        .with_store(|s| s.get_sync_account_state())?
        .ok_or_else(|| "Not signed into a Sync Account".to_string())?;
    sync.import_recovery_key(
        &auth,
        &st.server_url,
        st.using_local_http,
        &st.account_id,
        &st.device_id,
        &formatted_key,
    )
    .await?;
    let app_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve app data directory".to_string())?;
    let _ = sync
        .run_sync_cycle(
            &auth,
            &|f| host.with_store(|store| f(store)),
            &app_dir,
            true,
        )
        .await;
    if !host.is_locked() {
        let _ = app.emit("desk://sync-updated", ());
    }
    host.with_store(|s| Ok(sync.snapshot_status(s)))
}

#[tauri::command]
pub(crate) async fn sync_now(
    app: AppHandle,
    host: tauri::State<'_, HostState>,
    auth: tauri::State<'_, AuthClientState>,
    sync: tauri::State<'_, SyncEngineState>,
) -> Result<SyncStatusDto, String> {
    host.require_unlocked()?;
    let app_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve app data directory".to_string())?;
    let _ = sync
        .run_sync_cycle(
            &auth,
            &|f| host.with_store(|store| f(store)),
            &app_dir,
            false,
        )
        .await?;
    if !host.is_locked() {
        let _ = app.emit("desk://sync-updated", ());
    }
    host.with_store(|s| Ok(sync.snapshot_status(s)))
}

// --- Track 4.3 Onboarding IPC Commands ---

#[tauri::command]
pub(crate) fn onboarding_get_state(
    host: tauri::State<'_, HostState>,
) -> Result<OnboardingStateDto, String> {
    host.require_unlocked()?;
    let row = host.with_store(|s| s.get_onboarding_state())?;
    let local_hermes_detected = match crate::hermes::hermes_home() {
        Ok(dir) => detect_local_hermes_in(&dir),
        Err(_) => false,
    };
    Ok(OnboardingStateDto {
        completed: row.completed,
        completed_at: row.completed_at,
        local_hermes_detected,
    })
}

#[tauri::command]
pub(crate) fn onboarding_complete(
    app: AppHandle,
    host: tauri::State<'_, HostState>,
) -> Result<OnboardingStateDto, String> {
    host.require_unlocked()?;
    let row = host.with_store(|s| s.set_onboarding_completed(true))?;
    let local_hermes_detected = match crate::hermes::hermes_home() {
        Ok(dir) => detect_local_hermes_in(&dir),
        Err(_) => false,
    };
    let _ = app.emit("desk://onboarding-updated", ());
    Ok(OnboardingStateDto {
        completed: row.completed,
        completed_at: row.completed_at,
        local_hermes_detected,
    })
}

#[tauri::command]
pub(crate) fn onboarding_reset(
    app: AppHandle,
    host: tauri::State<'_, HostState>,
) -> Result<OnboardingStateDto, String> {
    host.require_unlocked()?;
    let row = host.with_store(|s| s.set_onboarding_completed(false))?;
    let local_hermes_detected = match crate::hermes::hermes_home() {
        Ok(dir) => detect_local_hermes_in(&dir),
        Err(_) => false,
    };
    let _ = app.emit("desk://onboarding-updated", ());
    Ok(OnboardingStateDto {
        completed: row.completed,
        completed_at: row.completed_at,
        local_hermes_detected,
    })
}

#[cfg(test)]
mod tests {
    use super::{build_totp_disable_payload, detect_local_hermes_in};

    #[test]
    fn totp_disable_payload_supports_code_and_owner_reset() {
        let (code_payload, is_owner_reset) =
            build_totp_disable_payload("pw", Some(" 123456 "), None).expect("code payload");
        assert!(!is_owner_reset);
        assert_eq!(code_payload["code"], "123456");
        assert!(code_payload.get("confirm_reset").is_none());

        assert!(build_totp_disable_payload("pw", Some("   "), None).is_err());
        assert!(build_totp_disable_payload("pw", None, Some("disable 2fa")).is_err());

        let (reset_payload, is_owner_reset) =
            build_totp_disable_payload("pw", Some(""), Some(" DISABLE 2FA "))
                .expect("owner reset payload");
        assert!(is_owner_reset);
        assert_eq!(reset_payload["confirm_reset"], true);
        assert_eq!(reset_payload["typed_confirmation"], "DISABLE 2FA");
        assert!(reset_payload.get("code").is_none());
    }

    #[test]
    fn detect_local_hermes_rejects_symlinks_and_directories() {
        let root = std::env::temp_dir().join(format!("valdorian-hermes-detect-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).expect("mkdir");

        // Missing config.yaml -> false
        assert!(!detect_local_hermes_in(&root));

        // Directory named config.yaml -> false
        let cfg_dir = root.join("config.yaml");
        std::fs::create_dir_all(&cfg_dir).expect("cfg dir");
        assert!(!detect_local_hermes_in(&root));
        std::fs::remove_dir_all(&cfg_dir).expect("rm cfg dir");

        // Regular file config.yaml -> true
        std::fs::write(&cfg_dir, "mcp_servers: {}\n").expect("write");
        assert!(detect_local_hermes_in(&root));

        #[cfg(unix)]
        {
            let link_dir = std::env::temp_dir().join(format!("valdorian-hermes-link-{}", std::process::id()));
            let _ = std::fs::remove_file(&link_dir);
            std::os::unix::fs::symlink(&root, &link_dir).expect("symlink");
            assert!(!detect_local_hermes_in(&link_dir), "symlinked .hermes dir must be rejected");
            let _ = std::fs::remove_file(&link_dir);
        }
        let _ = std::fs::remove_dir_all(&root);
    }
}
