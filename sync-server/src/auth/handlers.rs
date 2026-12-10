use axum::{
    Json,
    extract::{Path as AxumPath, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};

use crate::crypto::{encrypt_totp_secret, generate_totp_enrollment, sha256_hex};
use crate::db::now_unix;

pub use super::store::DeviceItem;
use super::store::{AuthError, RegisterParams, TotpDisableParams};
use super::{AccountSummary, AppState, authenticate_bearer, extract_bearer, json_error};

fn normalize_and_validate_username(raw: &str) -> Result<String, &'static str> {
    let normalized = raw.trim().to_ascii_lowercase();
    if normalized.len() < 3 || normalized.len() > 32 {
        return Err("Username must be 3 to 32 characters");
    }
    if !normalized
        .bytes()
        .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'.' | b'_' | b'-'))
    {
        return Err("Username may only contain lowercase letters, digits, ., _, -");
    }
    Ok(normalized)
}

fn validate_password(raw: &str) -> Result<(), &'static str> {
    let len = raw.len();
    if !(12..=128).contains(&len) {
        return Err("Password must be 12 to 128 bytes");
    }
    Ok(())
}

fn validate_device_name(raw: &str) -> Result<String, &'static str> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > 64 {
        return Err("Device name must be 1 to 64 characters");
    }
    if trimmed.chars().any(|c| {
        c.is_control()
            || matches!(
                c,
                '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}' | '\u{200E}' | '\u{200F}'
            )
    }) {
        return Err("Device name contains disallowed characters");
    }
    Ok(trimmed.to_string())
}

fn validate_platform(raw: &str) -> Result<String, &'static str> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "linux" | "windows" | "macos" | "android" | "other" => Ok(raw.trim().to_ascii_lowercase()),
        _ => Err("Invalid platform"),
    }
}

async fn run_argon2_hash(state: &AppState, password: String) -> Result<String, Response> {
    state
        .auth_store()
        .hash_password(password)
        .await
        .map_err(IntoResponse::into_response)
}

async fn run_argon2_verify(state: &AppState, password: String, hash: String) -> Result<bool, Response> {
    state
        .auth_store()
        .verify_password(password, hash)
        .await
        .map_err(IntoResponse::into_response)
}

#[derive(Debug, Deserialize)]
pub struct RegisterReq {
    pub username: String,
    pub password: String,
    pub device_name: String,
    pub platform: String,
    pub bootstrap_token: Option<String>,
    pub invite_code: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct SessionAuthResp {
    pub account: AccountSummary,
    pub device_id: String,
    pub access_token: String,
    pub refresh_token: String,
    pub expires_in: i64,
}

pub async fn register(
    State(state): State<AppState>,
    Json(req): Json<RegisterReq>,
) -> Response {
    let username = match normalize_and_validate_username(&req.username) {
        Ok(u) => u,
        Err(msg) => return json_error(StatusCode::BAD_REQUEST, msg),
    };
    if let Err(msg) = validate_password(&req.password) {
        return json_error(StatusCode::BAD_REQUEST, msg);
    }
    let device_name = match validate_device_name(&req.device_name) {
        Ok(d) => d,
        Err(msg) => return json_error(StatusCode::BAD_REQUEST, msg),
    };
    let platform = match validate_platform(&req.platform) {
        Ok(p) => p,
        Err(msg) => return json_error(StatusCode::BAD_REQUEST, msg),
    };

    let pw_hash = match run_argon2_hash(&state, req.password).await {
        Ok(h) => h,
        Err(r) => return r,
    };

    let params = RegisterParams {
        username,
        password_hash: pw_hash,
        device_name,
        platform,
        allow_open_signup: state.config.allow_open_signup,
        bootstrap_token_path: state.config.bootstrap_token_path(),
        supplied_bootstrap: req.bootstrap_token.map(|s| s.trim().to_ascii_lowercase()),
        supplied_invite: req.invite_code.map(|s| s.trim().to_ascii_lowercase()),
    };

    match state.auth_store().register_account(params).await {
        Ok((account, session)) => (
            StatusCode::CREATED,
            Json(SessionAuthResp {
                account,
                device_id: session.device_id,
                access_token: session.access_token,
                refresh_token: session.refresh_token,
                expires_in: session.expires_in,
            }),
        )
            .into_response(),
        Err(err) => err.into_response(),
    }
}

#[derive(Debug, Deserialize)]
pub struct LoginReq {
    pub username: String,
    pub password: String,
    pub device_name: String,
    pub platform: String,
}

#[derive(Debug, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum LoginResp {
    Authenticated {
        account: AccountSummary,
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

pub async fn login(State(state): State<AppState>, Json(req): Json<LoginReq>) -> Response {
    let username = match normalize_and_validate_username(&req.username) {
        Ok(u) => u,
        Err(_) => return AuthError::InvalidPassword.into_response(),
    };
    if req.password.is_empty() || req.password.len() > 128 {
        return AuthError::InvalidPassword.into_response();
    }
    let device_name = match validate_device_name(&req.device_name) {
        Ok(d) => d,
        Err(msg) => return json_error(StatusCode::BAD_REQUEST, msg),
    };
    let platform = match validate_platform(&req.platform) {
        Ok(p) => p,
        Err(msg) => return json_error(StatusCode::BAD_REQUEST, msg),
    };

    let row_opt = match state.auth_store().find_account_for_login(username).await {
        Ok(r) => r,
        Err(err) => return err.into_response(),
    };

    let now = now_unix();
    let is_locked = row_opt
        .as_ref()
        .and_then(|r| r.locked_until)
        .is_some_and(|until| until > now);

    // Zero username enumeration: unknown username OR locked account both run dummy Argon2id verify and return generic 401.
    let hash_to_check = match (&row_opt, is_locked) {
        (Some(r), false) => r.password_hash.clone(),
        _ => (*state.dummy_password_hash).clone(),
    };
    let verified = match run_argon2_verify(&state, req.password, hash_to_check).await {
        Ok(v) => v,
        Err(r) => return r,
    };

    let Some(acct) = row_opt else {
        return AuthError::InvalidPassword.into_response();
    };
    if is_locked || !verified {
        let _ = state
            .auth_store()
            .record_login_failure(acct.id, is_locked, now)
            .await;
        return AuthError::InvalidPassword.into_response();
    }

    if acct.totp_enabled {
        return match state
            .auth_store()
            .create_mfa_challenge(acct.id, device_name, platform, now)
            .await
        {
            Ok(challenge) => (
                StatusCode::OK,
                Json(LoginResp::MfaRequired {
                    challenge_token: challenge.challenge_token,
                    expires_in: challenge.expires_in,
                }),
            )
                .into_response(),
            Err(err) => err.into_response(),
        };
    }

    match state
        .auth_store()
        .complete_password_login(acct.id.clone(), device_name, platform, now)
        .await
    {
        Ok(session) => (
            StatusCode::OK,
            Json(LoginResp::Authenticated {
                account: AccountSummary {
                    account_id: acct.id,
                    username: acct.username,
                    is_owner: acct.is_owner,
                    totp_enabled: false,
                },
                device_id: session.device_id,
                access_token: session.access_token,
                refresh_token: session.refresh_token,
                expires_in: session.expires_in,
            }),
        )
            .into_response(),
        Err(err) => err.into_response(),
    }
}

#[derive(Debug, Deserialize)]
pub struct LoginTotpReq {
    pub challenge_token: String,
    pub code: String,
}

pub async fn login_totp(State(state): State<AppState>, Json(req): Json<LoginTotpReq>) -> Response {
    match state
        .auth_store()
        .verify_mfa_challenge(
            req.challenge_token,
            req.code,
            state.totp_key.clone(),
            state.backup_hmac_key.clone(),
        )
        .await
    {
        Ok((account, session)) => (
            StatusCode::OK,
            Json(LoginResp::Authenticated {
                account,
                device_id: session.device_id,
                access_token: session.access_token,
                refresh_token: session.refresh_token,
                expires_in: session.expires_in,
            }),
        )
            .into_response(),
        Err(err) => err.into_response(),
    }
}

#[derive(Debug, Deserialize)]
pub struct RefreshReq {
    pub refresh_token: String,
}

#[derive(Debug, Serialize)]
pub struct RefreshResp {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_in: i64,
}

pub async fn refresh(State(state): State<AppState>, Json(req): Json<RefreshReq>) -> Response {
    match state.auth_store().refresh_session(req.refresh_token).await {
        Ok(tokens) => (
            StatusCode::OK,
            Json(RefreshResp {
                access_token: tokens.access_token,
                refresh_token: tokens.refresh_token,
                expires_in: tokens.expires_in,
            }),
        )
            .into_response(),
        Err(err) => err.into_response(),
    }
}

#[derive(Debug, Default, Deserialize)]
pub struct LogoutReq {
    pub refresh_token: Option<String>,
}

pub async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Option<Json<LogoutReq>>,
) -> Response {
    let bearer_hash = extract_bearer(&headers).map(|t| sha256_hex(t.as_bytes()));
    let refresh_hash = body
        .and_then(|j| j.0.refresh_token)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(|s| sha256_hex(s.as_bytes()));

    if bearer_hash.is_none() && refresh_hash.is_none() {
        return json_error(StatusCode::UNAUTHORIZED, "Unauthorized");
    }

    match state
        .auth_store()
        .logout_session(bearer_hash, refresh_hash)
        .await
    {
        Ok(true) => StatusCode::NO_CONTENT.into_response(),
        Ok(false) => json_error(StatusCode::UNAUTHORIZED, "Unauthorized"),
        Err(err) => err.into_response(),
    }
}

#[derive(Debug, Serialize)]
pub struct MeResp {
    pub account: AccountSummary,
    pub device_id: String,
}

pub async fn me(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let session = match authenticate_bearer(&state, &headers).await {
        Ok(s) => s,
        Err(r) => return r,
    };
    Json(MeResp {
        account: AccountSummary {
            account_id: session.account_id,
            username: session.username,
            is_owner: session.is_owner,
            totp_enabled: session.totp_enabled,
        },
        device_id: session.device_id,
    })
    .into_response()
}

#[derive(Debug, Deserialize)]
pub struct TotpSetupReq {
    pub current_password: String,
}

#[derive(Debug, Serialize)]
pub struct TotpSetupResp {
    pub otpauth_uri: String,
    pub secret_base32: String,
    pub qr_png_base64: String,
}

pub async fn totp_setup(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<TotpSetupReq>,
) -> Response {
    let session = match authenticate_bearer(&state, &headers).await {
        Ok(s) => s,
        Err(r) => return r,
    };
    if session.totp_enabled {
        return json_error(StatusCode::CONFLICT, "2FA is already enabled");
    }

    let row_opt = match state
        .auth_store()
        .get_account_for_totp_setup(session.account_id.clone())
        .await
    {
        Ok(r) => r,
        Err(err) => return err.into_response(),
    };

    let Some(acct) = row_opt else {
        return json_error(StatusCode::UNAUTHORIZED, "Unauthorized");
    };
    if acct.totp_enabled {
        return json_error(StatusCode::CONFLICT, "2FA is already enabled");
    }
    let now = now_unix();
    if acct.locked_until.is_some_and(|u| u > now) {
        return AuthError::InvalidPassword.into_response();
    }

    let ok = match run_argon2_verify(&state, req.current_password, acct.password_hash).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    if !ok {
        let _ = state
            .auth_store()
            .record_account_password_failure(session.account_id, now)
            .await;
        return AuthError::InvalidPassword.into_response();
    }

    let enrollment = match generate_totp_enrollment(&state.config.totp_issuer, &session.username) {
        Ok(e) => e,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };
    let (nonce, enc) = match encrypt_totp_secret(
        &state.totp_key,
        "totp-pending",
        &session.account_id,
        &enrollment.raw_secret,
    ) {
        Ok(v) => v,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };

    match state
        .auth_store()
        .store_pending_totp(session.account_id, enc, nonce, now)
        .await
    {
        Ok(true) => Json(TotpSetupResp {
            otpauth_uri: enrollment.otpauth_uri.to_string(),
            secret_base32: enrollment.secret_base32.to_string(),
            qr_png_base64: enrollment.qr_png_base64,
        })
        .into_response(),
        Ok(false) => json_error(StatusCode::CONFLICT, "2FA is already enabled"),
        Err(err) => err.into_response(),
    }
}

#[derive(Debug, Deserialize)]
pub struct TotpConfirmReq {
    pub code: String,
}

#[derive(Debug, Serialize)]
pub struct TotpConfirmResp {
    pub totp_enabled: bool,
    pub backup_codes: Vec<String>,
}

pub async fn totp_confirm(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<TotpConfirmReq>,
) -> Response {
    let session = match authenticate_bearer(&state, &headers).await {
        Ok(s) => s,
        Err(r) => return r,
    };

    match state
        .auth_store()
        .confirm_totp(
            session.account_id,
            session.device_id,
            req.code,
            state.totp_key.clone(),
            state.backup_hmac_key.clone(),
        )
        .await
    {
        Ok(backup_codes) => Json(TotpConfirmResp {
            totp_enabled: true,
            backup_codes,
        })
        .into_response(),
        Err(err) => err.into_response(),
    }
}

#[derive(Debug, Deserialize)]
pub struct TotpDisableReq {
    pub current_password: String,
    pub code: String,
}

#[derive(Debug, Serialize)]
pub struct TotpDisableResp {
    pub totp_enabled: bool,
}

pub async fn totp_disable(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<TotpDisableReq>,
) -> Response {
    let session = match authenticate_bearer(&state, &headers).await {
        Ok(s) => s,
        Err(r) => return r,
    };
    if !session.totp_enabled {
        return json_error(StatusCode::BAD_REQUEST, "2FA is not enabled");
    }

    let pw_row = match state
        .auth_store()
        .get_account_password_and_lock(session.account_id.clone())
        .await
    {
        Ok(r) => r,
        Err(err) => return err.into_response(),
    };
    let Some((pw_hash, locked_until)) = pw_row else {
        return json_error(StatusCode::UNAUTHORIZED, "Unauthorized");
    };
    let now = now_unix();
    if locked_until.is_some_and(|u| u > now) {
        return AuthError::InvalidPassword.into_response();
    }

    let pw_ok = match run_argon2_verify(&state, req.current_password, pw_hash).await {
        Ok(v) => v,
        Err(r) => return r,
    };

    let params = TotpDisableParams {
        account_id: session.account_id,
        device_id: session.device_id,
        password_ok: pw_ok,
        code: req.code,
        now,
        totp_key: state.totp_key.clone(),
        backup_hmac_key: state.backup_hmac_key.clone(),
    };

    match state.auth_store().disable_totp(params).await {
        Ok(()) => Json(TotpDisableResp {
            totp_enabled: false,
        })
        .into_response(),
        Err(err) => err.into_response(),
    }
}

#[derive(Debug, Serialize)]
pub struct DevicesResp {
    pub devices: Vec<DeviceItem>,
}

pub async fn list_devices(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let session = match authenticate_bearer(&state, &headers).await {
        Ok(s) => s,
        Err(r) => return r,
    };

    match state
        .auth_store()
        .list_devices(session.account_id, session.device_id)
        .await
    {
        Ok(devices) => Json(DevicesResp { devices }).into_response(),
        Err(err) => err.into_response(),
    }
}

pub async fn revoke_device(
    State(state): State<AppState>,
    headers: HeaderMap,
    AxumPath(target_device_id): AxumPath<String>,
) -> Response {
    let session = match authenticate_bearer(&state, &headers).await {
        Ok(s) => s,
        Err(r) => return r,
    };
    match state
        .auth_store()
        .revoke_device(session.account_id, session.device_id, target_device_id)
        .await
    {
        Ok(true) => StatusCode::NO_CONTENT.into_response(),
        Ok(false) => json_error(StatusCode::NOT_FOUND, "Device not found"),
        Err(err) => err.into_response(),
    }
}

#[derive(Debug, Default, Deserialize)]
pub struct CreateInviteReq {
    pub ttl_hours: Option<u64>,
}

#[derive(Debug, Serialize)]
pub struct CreateInviteResp {
    pub invite_code: String,
    pub expires_at: i64,
}

pub async fn create_invite(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Option<Json<CreateInviteReq>>,
) -> Response {
    let session = match authenticate_bearer(&state, &headers).await {
        Ok(s) => s,
        Err(r) => return r,
    };
    if !session.is_owner {
        return json_error(StatusCode::FORBIDDEN, "Owner privileges required");
    }
    let ttl_hours = body.and_then(|j| j.0.ttl_hours).unwrap_or(24);
    if !(1..=168).contains(&ttl_hours) {
        return json_error(StatusCode::BAD_REQUEST, "ttl_hours must be 1 to 168");
    }

    match state
        .auth_store()
        .create_invite(session.account_id, session.device_id, ttl_hours)
        .await
    {
        Ok((invite_code, expires_at)) => (
            StatusCode::CREATED,
            Json(CreateInviteResp {
                invite_code,
                expires_at,
            }),
        )
            .into_response(),
        Err(err) => err.into_response(),
    }
}
