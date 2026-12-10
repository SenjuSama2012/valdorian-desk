use std::sync::Arc;

use axum::{
    Json,
    extract::{Path as AxumPath, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use rusqlite::{OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use tokio::sync::Semaphore;
use uuid::Uuid;

use crate::config::ServerConfig;
use crate::crypto::{
    SecretKey32, ct_eq_str, decrypt_totp_secret, encrypt_totp_secret, generate_backup_codes,
    generate_totp_enrollment, hash_password, hmac_backup_code, normalize_backup_code,
    random_hex_token_32, sha256_hex, verify_password, verify_totp_with_step,
};
use crate::db::{DbHandle, count_accounts, now_unix, prune_expired, record_audit};

pub const ACCESS_TTL_SECS: i64 = 900; // 15 minutes
pub const REFRESH_TTL_SECS: i64 = 30 * 86_400; // 30 days
pub const MFA_CHALLENGE_TTL_SECS: i64 = 300; // 5 minutes
pub const TOTP_PENDING_TTL_SECS: i64 = 900; // 15 minutes

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<ServerConfig>,
    pub db: DbHandle,
    pub totp_key: SecretKey32,
    pub backup_hmac_key: SecretKey32,
    pub dummy_password_hash: Arc<String>,
    pub argon2_sem: Arc<Semaphore>,
}

#[derive(Debug, Serialize)]
pub struct ErrorBody {
    pub error: String,
}

pub fn json_error(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(ErrorBody { error: msg.into() })).into_response()
}

/// Rejects any browser `Origin` header on `/v1/*` routes (`403`) and sets `Cache-Control: no-store`.
pub async fn security_headers_and_origin_guard(req: Request, next: Next) -> Response {
    if req.headers().contains_key(header::ORIGIN) {
        let mut resp = json_error(
            StatusCode::FORBIDDEN,
            "Cross-origin requests are not allowed",
        );
        resp.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-store"),
        );
        return resp;
    }
    let mut resp = next.run(req).await;
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store"),
    );
    resp
}

#[derive(Debug, Serialize)]
pub struct HealthResp {
    pub status: &'static str,
    pub version: &'static str,
}

pub async fn health() -> Json<HealthResp> {
    Json(HealthResp {
        status: "ok",
        version: env!("CARGO_PKG_VERSION"),
    })
}

#[derive(Debug, Clone, Serialize)]
pub struct AccountSummary {
    pub account_id: String,
    pub username: String,
    pub is_owner: bool,
    pub totp_enabled: bool,
}

#[derive(Debug, Clone)]
pub struct AuthedSession {
    pub account_id: String,
    pub username: String,
    pub is_owner: bool,
    pub totp_enabled: bool,
    pub device_id: String,
}

pub fn extract_bearer(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let token = raw.strip_prefix("Bearer ")?.trim();
    if token.len() == 64 && token.bytes().all(|b| b.is_ascii_hexdigit()) {
        Some(token.to_ascii_lowercase())
    } else {
        None
    }
}

pub async fn authenticate_bearer(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<AuthedSession, Response> {
    let token = extract_bearer(headers)
        .ok_or_else(|| json_error(StatusCode::UNAUTHORIZED, "Unauthorized"))?;
    let token_hash = sha256_hex(token.as_bytes());
    let now = now_unix();

    let session = state
        .db
        .exec(move |conn| {
            let row = conn
                .query_row(
                    "SELECT ds.id, ds.account_id, a.username, a.is_owner, a.totp_enabled
                     FROM device_sessions ds
                     JOIN accounts a ON a.id = ds.account_id
                     WHERE ds.access_token_hash = ?1
                       AND ds.revoked_at IS NULL
                       AND ds.access_expires_at > ?2",
                    params![token_hash, now],
                    |row| {
                        Ok(AuthedSession {
                            device_id: row.get(0)?,
                            account_id: row.get(1)?,
                            username: row.get(2)?,
                            is_owner: row.get::<_, i64>(3)? != 0,
                            totp_enabled: row.get::<_, i64>(4)? != 0,
                        })
                    },
                )
                .optional()
                .map_err(|_| "Database error".to_string())?;
            if let Some(ref s) = row {
                let _ = conn.execute(
                    "UPDATE device_sessions SET last_seen_at = ?1 WHERE id = ?2",
                    params![now, s.device_id],
                );
            }
            Ok(row)
        })
        .await
        .map_err(|_| json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"))?;

    session.ok_or_else(|| json_error(StatusCode::UNAUTHORIZED, "Unauthorized"))
}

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
    let _permit = state
        .argon2_sem
        .acquire()
        .await
        .map_err(|_| json_error(StatusCode::SERVICE_UNAVAILABLE, "Server busy"))?;
    tokio::task::spawn_blocking(move || hash_password(&password))
        .await
        .map_err(|_| json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"))?
        .map_err(|_| json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"))
}

async fn run_argon2_verify(state: &AppState, password: String, hash: String) -> Result<bool, Response> {
    let _permit = state
        .argon2_sem
        .acquire()
        .await
        .map_err(|_| json_error(StatusCode::SERVICE_UNAVAILABLE, "Server busy"))?;
    tokio::task::spawn_blocking(move || verify_password(&password, &hash))
        .await
        .map_err(|_| json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"))
}

fn lockout_duration_for_failures(new_failures: i64) -> Option<i64> {
    if new_failures >= 10 {
        Some(1800) // 30 minutes
    } else if new_failures >= 5 {
        Some(300) // 5 minutes
    } else {
        None
    }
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
    let access_token = match random_hex_token_32() {
        Ok(t) => t,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };
    let refresh_token = match random_hex_token_32() {
        Ok(t) => t,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };

    let access_hash = sha256_hex(access_token.as_bytes());
    let refresh_hash = sha256_hex(refresh_token.as_bytes());
    let allow_open = state.config.allow_open_signup;
    let bootstrap_path = state.config.bootstrap_token_path();
    let supplied_bootstrap = req.bootstrap_token.map(|s| s.trim().to_ascii_lowercase());
    let supplied_invite = req.invite_code.map(|s| s.trim().to_ascii_lowercase());

    enum RegErr {
        Forbidden(&'static str),
        Conflict(&'static str),
    }

    let db_res = state
        .db
        .exec(move |conn| {
            let now = now_unix();
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| "tx".to_string())?;
            let existing = count_accounts(&tx)?;
            let is_owner = existing == 0;

            if is_owner {
                let stored_hash: Option<String> = tx
                    .query_row(
                        "SELECT value FROM server_meta WHERE key = 'bootstrap_token_hash'",
                        [],
                        |row| row.get(0),
                    )
                    .optional()
                    .map_err(|_| "db".to_string())?;
                let ok = match (stored_hash, supplied_bootstrap.as_deref()) {
                    (Some(expected), Some(raw)) => {
                        let candidate = sha256_hex(raw.as_bytes());
                        ct_eq_str(&expected, &candidate)
                    }
                    _ => false,
                };
                if !ok {
                    record_audit(&tx, "auth.register.fail", None, None, 403);
                    let _ = tx.commit();
                    return Ok(Err(RegErr::Forbidden("Bootstrap token required")));
                }
            } else if !allow_open {
                let Some(inv_raw) = supplied_invite.as_deref() else {
                    record_audit(&tx, "auth.register.fail", None, None, 403);
                    let _ = tx.commit();
                    return Ok(Err(RegErr::Forbidden("Registration requires a valid invite code")));
                };
                let inv_hash = sha256_hex(inv_raw.as_bytes());
                let exists: Option<i64> = tx
                    .query_row(
                        "SELECT expires_at FROM invite_codes WHERE code_hash = ?1 AND used_at IS NULL AND expires_at > ?2",
                        params![inv_hash, now],
                        |row| row.get(0),
                    )
                    .optional()
                    .map_err(|_| "db".to_string())?;
                if exists.is_none() {
                    record_audit(&tx, "auth.register.fail", None, None, 403);
                    let _ = tx.commit();
                    return Ok(Err(RegErr::Forbidden("Invalid or expired invite code")));
                }
            }

            let dup: Option<String> = tx
                .query_row(
                    "SELECT id FROM accounts WHERE username = ?1",
                    params![username],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|_| "db".to_string())?;
            if dup.is_some() {
                return Ok(Err(RegErr::Conflict("Username unavailable")));
            }

            let account_id = Uuid::new_v4().to_string();
            let device_id = Uuid::new_v4().to_string();

            tx.execute(
                "INSERT INTO accounts (id, username, password_hash, is_owner, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
                params![account_id, username, pw_hash, if is_owner { 1 } else { 0 }, now],
            )
            .map_err(|_| "insert_account".to_string())?;

            if is_owner {
                let _ = tx.execute(
                    "DELETE FROM server_meta WHERE key = 'bootstrap_token_hash'",
                    [],
                );
            } else if !allow_open {
                if let Some(inv_raw) = supplied_invite.as_deref() {
                    let inv_hash = sha256_hex(inv_raw.as_bytes());
                    let updated = tx
                        .execute(
                            "UPDATE invite_codes SET used_by = ?1, used_at = ?2
                             WHERE code_hash = ?3 AND used_at IS NULL AND expires_at > ?2",
                            params![account_id, now, inv_hash],
                        )
                        .map_err(|_| "consume_invite".to_string())?;
                    if updated != 1 {
                        return Ok(Err(RegErr::Forbidden("Invalid or expired invite code")));
                    }
                }
            }

            tx.execute(
                "INSERT INTO device_sessions (
                    id, account_id, device_name, platform,
                    access_token_hash, access_expires_at,
                    refresh_token_hash, refresh_expires_at,
                    created_at, last_seen_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
                params![
                    device_id,
                    account_id,
                    device_name,
                    platform,
                    access_hash,
                    now + ACCESS_TTL_SECS,
                    refresh_hash,
                    now + REFRESH_TTL_SECS,
                    now
                ],
            )
            .map_err(|_| "insert_session".to_string())?;

            record_audit(&tx, "auth.register.ok", Some(&account_id), Some(&device_id), 201);
            prune_expired(&tx, now);
            tx.commit().map_err(|_| "commit".to_string())?;

            if is_owner {
                let _ = std::fs::remove_file(&bootstrap_path);
            }

            Ok(Ok((
                AccountSummary {
                    account_id,
                    username,
                    is_owner,
                    totp_enabled: false,
                },
                device_id,
            )))
        })
        .await;

    match db_res {
        Ok(Ok((account, device_id))) => (
            StatusCode::CREATED,
            Json(SessionAuthResp {
                account,
                device_id,
                access_token: access_token.to_string(),
                refresh_token: refresh_token.to_string(),
                expires_in: ACCESS_TTL_SECS,
            }),
        )
            .into_response(),
        Ok(Err(RegErr::Forbidden(m))) => json_error(StatusCode::FORBIDDEN, m),
        Ok(Err(RegErr::Conflict(m))) => json_error(StatusCode::CONFLICT, m),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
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
        Err(_) => return json_error(StatusCode::UNAUTHORIZED, "Invalid credentials"),
    };
    if req.password.is_empty() || req.password.len() > 128 {
        return json_error(StatusCode::UNAUTHORIZED, "Invalid credentials");
    }
    let device_name = match validate_device_name(&req.device_name) {
        Ok(d) => d,
        Err(msg) => return json_error(StatusCode::BAD_REQUEST, msg),
    };
    let platform = match validate_platform(&req.platform) {
        Ok(p) => p,
        Err(msg) => return json_error(StatusCode::BAD_REQUEST, msg),
    };

    struct AccountRow {
        id: String,
        username: String,
        password_hash: String,
        is_owner: bool,
        totp_enabled: bool,
        locked_until: Option<i64>,
    }

    let lookup_user = username.clone();
    let row_opt = match state
        .db
        .exec(move |conn| {
            conn.query_row(
                "SELECT id, username, password_hash, is_owner, totp_enabled, locked_until
                 FROM accounts WHERE username = ?1",
                params![lookup_user],
                |row| {
                    Ok(AccountRow {
                        id: row.get(0)?,
                        username: row.get(1)?,
                        password_hash: row.get(2)?,
                        is_owner: row.get::<_, i64>(3)? != 0,
                        totp_enabled: row.get::<_, i64>(4)? != 0,
                        locked_until: row.get(5)?,
                    })
                },
            )
            .optional()
            .map_err(|_| "db".to_string())
        })
        .await
    {
        Ok(r) => r,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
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
        return json_error(StatusCode::UNAUTHORIZED, "Invalid credentials");
    };
    if is_locked || !verified {
        let acct_id = acct.id.clone();
        let _ = state
            .db
            .exec(move |conn| {
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|_| "tx".to_string())?;
                if !is_locked {
                    let fails: i64 = tx
                        .query_row(
                            "SELECT failed_attempts FROM accounts WHERE id = ?1",
                            params![acct_id],
                            |row| row.get(0),
                        )
                        .unwrap_or(0)
                        + 1;
                    let locked_until = lockout_duration_for_failures(fails).map(|d| now + d);
                    let _ = tx.execute(
                        "UPDATE accounts SET failed_attempts = ?1, locked_until = COALESCE(?2, locked_until), updated_at = ?3 WHERE id = ?4",
                        params![fails, locked_until, now, acct_id],
                    );
                }
                record_audit(&tx, "auth.login.fail", Some(&acct_id), None, 401);
                let _ = tx.commit();
                Ok(())
            })
            .await;
        return json_error(StatusCode::UNAUTHORIZED, "Invalid credentials");
    }

    if acct.totp_enabled {
        let challenge_token = match random_hex_token_32() {
            Ok(t) => t,
            Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
        };
        let challenge_hash = sha256_hex(challenge_token.as_bytes());
        let acct_id = acct.id.clone();
        let res = state
            .db
            .exec(move |conn| {
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|_| "tx".to_string())?;
                tx.execute(
                    "INSERT OR REPLACE INTO mfa_challenges (id, account_id, device_name, platform, expires_at, attempts)
                     VALUES (?1, ?2, ?3, ?4, ?5, 0)",
                    params![challenge_hash, acct_id, device_name, platform, now + MFA_CHALLENGE_TTL_SECS],
                )
                .map_err(|_| "mfa_insert".to_string())?;
                record_audit(&tx, "auth.login.mfa_challenge", Some(&acct_id), None, 200);
                tx.commit().map_err(|_| "commit".to_string())?;
                Ok(())
            })
            .await;
        return match res {
            Ok(()) => (
                StatusCode::OK,
                Json(LoginResp::MfaRequired {
                    challenge_token: challenge_token.to_string(),
                    expires_in: MFA_CHALLENGE_TTL_SECS,
                }),
            )
                .into_response(),
            Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
        };
    }

    let access_token = match random_hex_token_32() {
        Ok(t) => t,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };
    let refresh_token = match random_hex_token_32() {
        Ok(t) => t,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };
    let access_hash = sha256_hex(access_token.as_bytes());
    let refresh_hash = sha256_hex(refresh_token.as_bytes());
    let device_id = Uuid::new_v4().to_string();
    let acct_id = acct.id.clone();
    let dev_id_clone = device_id.clone();

    let res = state
        .db
        .exec(move |conn| {
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| "tx".to_string())?;
            tx.execute(
                "UPDATE accounts SET failed_attempts = 0, locked_until = NULL, updated_at = ?1 WHERE id = ?2",
                params![now, acct_id],
            )
            .map_err(|_| "reset_fails".to_string())?;
            tx.execute(
                "INSERT INTO device_sessions (
                    id, account_id, device_name, platform,
                    access_token_hash, access_expires_at,
                    refresh_token_hash, refresh_expires_at,
                    created_at, last_seen_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
                params![
                    dev_id_clone,
                    acct_id,
                    device_name,
                    platform,
                    access_hash,
                    now + ACCESS_TTL_SECS,
                    refresh_hash,
                    now + REFRESH_TTL_SECS,
                    now
                ],
            )
            .map_err(|_| "insert_session".to_string())?;
            record_audit(&tx, "auth.login.ok", Some(&acct_id), Some(&dev_id_clone), 200);
            prune_expired(&tx, now);
            tx.commit().map_err(|_| "commit".to_string())?;
            Ok(())
        })
        .await;

    match res {
        Ok(()) => (
            StatusCode::OK,
            Json(LoginResp::Authenticated {
                account: AccountSummary {
                    account_id: acct.id,
                    username: acct.username,
                    is_owner: acct.is_owner,
                    totp_enabled: false,
                },
                device_id,
                access_token: access_token.to_string(),
                refresh_token: refresh_token.to_string(),
                expires_in: ACCESS_TTL_SECS,
            }),
        )
            .into_response(),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    }
}

#[derive(Debug, Deserialize)]
pub struct LoginTotpReq {
    pub challenge_token: String,
    pub code: String,
}

pub async fn login_totp(State(state): State<AppState>, Json(req): Json<LoginTotpReq>) -> Response {
    let challenge_hash = sha256_hex(req.challenge_token.trim().as_bytes());
    let code = req.code.trim().to_string();
    let totp_key = state.totp_key.clone();
    let backup_hmac_key = state.backup_hmac_key.clone();

    let access_token = match random_hex_token_32() {
        Ok(t) => t,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };
    let refresh_token = match random_hex_token_32() {
        Ok(t) => t,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };
    let access_hash = sha256_hex(access_token.as_bytes());
    let refresh_hash = sha256_hex(refresh_token.as_bytes());
    let device_id = Uuid::new_v4().to_string();
    let dev_id_clone = device_id.clone();

    let res = state
        .db
        .exec(move |conn| {
            let now = now_unix();
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| "tx".to_string())?;

            let challenge = tx
                .query_row(
                    "SELECT c.account_id, c.device_name, c.platform, c.attempts,
                            a.username, a.is_owner, a.totp_secret_enc, a.totp_nonce,
                            a.last_totp_step, a.failed_attempts, a.locked_until
                     FROM mfa_challenges c
                     JOIN accounts a ON a.id = c.account_id
                     WHERE c.id = ?1 AND c.expires_at > ?2",
                    params![challenge_hash, now],
                    |row| {
                        Ok((
                            row.get::<_, String>(0)?,
                            row.get::<_, String>(1)?,
                            row.get::<_, String>(2)?,
                            row.get::<_, i64>(3)?,
                            row.get::<_, String>(4)?,
                            row.get::<_, i64>(5)? != 0,
                            row.get::<_, Option<Vec<u8>>>(6)?,
                            row.get::<_, Option<Vec<u8>>>(7)?,
                            row.get::<_, i64>(8)?,
                            row.get::<_, i64>(9)?,
                            row.get::<_, Option<i64>>(10)?,
                        ))
                    },
                )
                .optional()
                .map_err(|_| "db".to_string())?;

            let Some((
                account_id,
                device_name,
                platform,
                attempts,
                username,
                is_owner,
                secret_enc_opt,
                nonce_opt,
                last_step,
                acct_fails,
                locked_until,
            )) = challenge
            else {
                return Ok(None);
            };

            if locked_until.is_some_and(|u| u > now) {
                record_audit(&tx, "auth.totp.fail", Some(&account_id), None, 401);
                let _ = tx.commit();
                return Ok(None);
            }

            let is_six_digits = code.len() == 6 && code.bytes().all(|b| b.is_ascii_digit());
            let mut verified = false;

            if is_six_digits {
                if let (Some(enc), Some(nonce)) = (secret_enc_opt.as_deref(), nonce_opt.as_deref()) {
                    if let Ok(raw_secret) =
                        decrypt_totp_secret(&totp_key, "totp-active", &account_id, nonce, enc)
                    {
                        if let Some(matched_step) =
                            verify_totp_with_step(&raw_secret, &code, now as u64)
                        {
                            let step_i64 = matched_step as i64;
                            if step_i64 > last_step {
                                let updated = tx
                                    .execute(
                                        "UPDATE accounts SET last_totp_step = ?1 WHERE id = ?2 AND last_totp_step < ?1",
                                        params![step_i64, account_id],
                                    )
                                    .unwrap_or(0);
                                if updated == 1 {
                                    verified = true;
                                }
                            }
                        }
                    }
                }
            } else {
                let norm = normalize_backup_code(&code);
                if norm.len() == 10 {
                    if let Ok(candidate_hmac) =
                        hmac_backup_code(&backup_hmac_key, &account_id, &norm)
                    {
                        let mut stmt = tx
                            .prepare(
                                "SELECT id, code_hmac FROM totp_backup_codes
                                 WHERE account_id = ?1 AND used_at IS NULL LIMIT 16",
                            )
                            .map_err(|_| "prep".to_string())?;
                        let rows = stmt
                            .query_map(params![account_id], |row| {
                                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                            })
                            .map_err(|_| "query".to_string())?;
                        let mut matched_id: Option<String> = None;
                        for r in rows.flatten() {
                            if ct_eq_str(&r.1, &candidate_hmac) {
                                matched_id = Some(r.0);
                                break;
                            }
                        }
                        drop(stmt);
                        if let Some(bid) = matched_id {
                            let updated = tx
                                .execute(
                                    "UPDATE totp_backup_codes SET used_at = ?1 WHERE id = ?2 AND used_at IS NULL",
                                    params![now, bid],
                                )
                                .unwrap_or(0);
                            if updated == 1 {
                                verified = true;
                            }
                        }
                    }
                }
            }

            if !verified {
                let next_attempts = attempts + 1;
                if next_attempts >= 5 {
                    let _ = tx.execute("DELETE FROM mfa_challenges WHERE id = ?1", params![challenge_hash]);
                } else {
                    let _ = tx.execute(
                        "UPDATE mfa_challenges SET attempts = ?1 WHERE id = ?2",
                        params![next_attempts, challenge_hash],
                    );
                }
                let next_fails = acct_fails + 1;
                let new_lock = lockout_duration_for_failures(next_fails).map(|d| now + d);
                let _ = tx.execute(
                    "UPDATE accounts SET failed_attempts = ?1, locked_until = COALESCE(?2, locked_until), updated_at = ?3 WHERE id = ?4",
                    params![next_fails, new_lock, now, account_id],
                );
                record_audit(&tx, "auth.totp.fail", Some(&account_id), None, 401);
                let _ = tx.commit();
                return Ok(None);
            }

            let _ = tx.execute("DELETE FROM mfa_challenges WHERE id = ?1", params![challenge_hash]);
            let _ = tx.execute(
                "UPDATE accounts SET failed_attempts = 0, locked_until = NULL, updated_at = ?1 WHERE id = ?2",
                params![now, account_id],
            );
            tx.execute(
                "INSERT INTO device_sessions (
                    id, account_id, device_name, platform,
                    access_token_hash, access_expires_at,
                    refresh_token_hash, refresh_expires_at,
                    created_at, last_seen_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
                params![
                    dev_id_clone,
                    account_id,
                    device_name,
                    platform,
                    access_hash,
                    now + ACCESS_TTL_SECS,
                    refresh_hash,
                    now + REFRESH_TTL_SECS,
                    now
                ],
            )
            .map_err(|_| "insert_session".to_string())?;
            record_audit(&tx, "auth.totp.ok", Some(&account_id), Some(&dev_id_clone), 200);
            tx.commit().map_err(|_| "commit".to_string())?;

            Ok(Some(AccountSummary {
                account_id,
                username,
                is_owner,
                totp_enabled: true,
            }))
        })
        .await;

    match res {
        Ok(Some(account)) => (
            StatusCode::OK,
            Json(LoginResp::Authenticated {
                account,
                device_id,
                access_token: access_token.to_string(),
                refresh_token: refresh_token.to_string(),
                expires_in: ACCESS_TTL_SECS,
            }),
        )
            .into_response(),
        Ok(None) => json_error(StatusCode::UNAUTHORIZED, "Invalid credentials"),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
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
    let old_hash = sha256_hex(req.refresh_token.trim().as_bytes());
    let new_access = match random_hex_token_32() {
        Ok(t) => t,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };
    let new_refresh = match random_hex_token_32() {
        Ok(t) => t,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };
    let new_access_hash = sha256_hex(new_access.as_bytes());
    let new_refresh_hash = sha256_hex(new_refresh.as_bytes());

    enum RefOutcome {
        Ok,
        Revoked,
        Invalid,
    }

    let res = state
        .db
        .exec(move |conn| {
            let now = now_unix();
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| "tx".to_string())?;

            let active: Option<(String, String)> = tx
                .query_row(
                    "SELECT id, account_id FROM device_sessions
                     WHERE refresh_token_hash = ?1 AND revoked_at IS NULL AND refresh_expires_at > ?2",
                    params![old_hash, now],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(|_| "db".to_string())?;

            if let Some((dev_id, acct_id)) = active {
                tx.execute(
                    "UPDATE device_sessions
                     SET access_token_hash = ?1,
                         access_expires_at = ?2,
                         prev_refresh_token_hash = refresh_token_hash,
                         refresh_token_hash = ?3,
                         refresh_expires_at = ?4,
                         last_seen_at = ?5
                     WHERE id = ?6",
                    params![
                        new_access_hash,
                        now + ACCESS_TTL_SECS,
                        new_refresh_hash,
                        now + REFRESH_TTL_SECS,
                        now,
                        dev_id
                    ],
                )
                .map_err(|_| "update".to_string())?;
                record_audit(&tx, "auth.session.refreshed", Some(&acct_id), Some(&dev_id), 200);
                tx.commit().map_err(|_| "commit".to_string())?;
                return Ok(RefOutcome::Ok);
            }

            // Stolen-token reuse detection
            let reused: Option<(String, String)> = tx
                .query_row(
                    "SELECT id, account_id FROM device_sessions
                     WHERE prev_refresh_token_hash = ?1",
                    params![old_hash],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(|_| "db".to_string())?;

            if let Some((dev_id, acct_id)) = reused {
                let _ = tx.execute(
                    "UPDATE device_sessions SET revoked_at = COALESCE(revoked_at, ?1) WHERE id = ?2",
                    params![now, dev_id],
                );
                record_audit(
                    &tx,
                    "auth.session.reuse_detected",
                    Some(&acct_id),
                    Some(&dev_id),
                    401,
                );
                tx.commit().map_err(|_| "commit".to_string())?;
                return Ok(RefOutcome::Revoked);
            }

            Ok(RefOutcome::Invalid)
        })
        .await;

    match res {
        Ok(RefOutcome::Ok) => (
            StatusCode::OK,
            Json(RefreshResp {
                access_token: new_access.to_string(),
                refresh_token: new_refresh.to_string(),
                expires_in: ACCESS_TTL_SECS,
            }),
        )
            .into_response(),
        Ok(RefOutcome::Revoked) => json_error(StatusCode::UNAUTHORIZED, "Session revoked"),
        Ok(RefOutcome::Invalid) => json_error(StatusCode::UNAUTHORIZED, "Unauthorized"),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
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

    let res = state
        .db
        .exec(move |conn| {
            let now = now_unix();
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| "tx".to_string())?;
            let found: Option<(String, String)> = if let Some(ref bh) = bearer_hash {
                tx.query_row(
                    "SELECT id, account_id FROM device_sessions
                     WHERE access_token_hash = ?1 AND revoked_at IS NULL",
                    params![bh],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(|_| "db".to_string())?
            } else {
                None
            };
            let found = match found {
                Some(f) => Some(f),
                None => match refresh_hash {
                    Some(ref rh) => tx
                        .query_row(
                            "SELECT id, account_id FROM device_sessions
                             WHERE refresh_token_hash = ?1 AND revoked_at IS NULL",
                            params![rh],
                            |row| Ok((row.get(0)?, row.get(1)?)),
                        )
                        .optional()
                        .map_err(|_| "db".to_string())?,
                    None => None,
                },
            };

            let Some((dev_id, acct_id)) = found else {
                return Ok(false);
            };
            tx.execute(
                "UPDATE device_sessions SET revoked_at = ?1 WHERE id = ?2",
                params![now, dev_id],
            )
            .map_err(|_| "update".to_string())?;
            record_audit(&tx, "auth.session.logout", Some(&acct_id), Some(&dev_id), 204);
            tx.commit().map_err(|_| "commit".to_string())?;
            Ok(true)
        })
        .await;

    match res {
        Ok(true) => StatusCode::NO_CONTENT.into_response(),
        Ok(false) => json_error(StatusCode::UNAUTHORIZED, "Unauthorized"),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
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

    let acct_id = session.account_id.clone();
    let row_opt = match state
        .db
        .exec(move |conn| {
            conn.query_row(
                "SELECT password_hash, totp_enabled, locked_until FROM accounts WHERE id = ?1",
                params![acct_id],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, i64>(1)? != 0,
                        row.get::<_, Option<i64>>(2)?,
                    ))
                },
            )
            .optional()
            .map_err(|_| "db".to_string())
        })
        .await
    {
        Ok(r) => r,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };

    let Some((pw_hash, totp_enabled, locked_until)) = row_opt else {
        return json_error(StatusCode::UNAUTHORIZED, "Unauthorized");
    };
    if totp_enabled {
        return json_error(StatusCode::CONFLICT, "2FA is already enabled");
    }
    let now = now_unix();
    if locked_until.is_some_and(|u| u > now) {
        return json_error(StatusCode::UNAUTHORIZED, "Invalid credentials");
    }

    let ok = match run_argon2_verify(&state, req.current_password, pw_hash).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    if !ok {
        let acct_id = session.account_id.clone();
        let _ = state
            .db
            .exec(move |conn| {
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|_| "tx".to_string())?;
                let fails: i64 = tx
                    .query_row(
                        "SELECT failed_attempts FROM accounts WHERE id = ?1",
                        params![acct_id],
                        |row| row.get(0),
                    )
                    .unwrap_or(0)
                    + 1;
                let new_lock = lockout_duration_for_failures(fails).map(|d| now + d);
                let _ = tx.execute(
                    "UPDATE accounts SET failed_attempts = ?1, locked_until = COALESCE(?2, locked_until), updated_at = ?3 WHERE id = ?4",
                    params![fails, new_lock, now, acct_id],
                );
                let _ = tx.commit();
                Ok(())
            })
            .await;
        return json_error(StatusCode::UNAUTHORIZED, "Invalid credentials");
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

    let acct_id = session.account_id.clone();
    let res = state
        .db
        .exec(move |conn| {
            let updated = conn
                .execute(
                    "UPDATE accounts
                     SET totp_pending_enc = ?1,
                         totp_pending_nonce = ?2,
                         totp_pending_expires_at = ?3,
                         totp_pending_attempts = 0,
                         updated_at = ?4
                     WHERE id = ?5 AND totp_enabled = 0",
                    params![enc, nonce, now + TOTP_PENDING_TTL_SECS, now, acct_id],
                )
                .map_err(|_| "update".to_string())?;
            Ok(updated == 1)
        })
        .await;

    match res {
        Ok(true) => Json(TotpSetupResp {
            otpauth_uri: enrollment.otpauth_uri.to_string(),
            secret_base32: enrollment.secret_base32.to_string(),
            qr_png_base64: enrollment.qr_png_base64,
        })
        .into_response(),
        Ok(false) => json_error(StatusCode::CONFLICT, "2FA is already enabled"),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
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
    let code = req.code.trim().to_string();
    let totp_key = state.totp_key.clone();
    let backup_hmac_key = state.backup_hmac_key.clone();
    let acct_id = session.account_id.clone();
    let dev_id = session.device_id.clone();

    let backup_codes = match generate_backup_codes() {
        Ok(c) => c,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };
    let mut hashed_codes = Vec::with_capacity(backup_codes.len());
    for c in &backup_codes {
        let norm = normalize_backup_code(c);
        match hmac_backup_code(&backup_hmac_key, &acct_id, &norm) {
            Ok(h) => hashed_codes.push((Uuid::new_v4().to_string(), h)),
            Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
        }
    }

    enum ConfirmErr {
        Conflict,
        BadReq(&'static str),
        Unauth,
    }

    let res = state
        .db
        .exec(move |conn| {
            let now = now_unix();
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| "tx".to_string())?;
            let row = tx
                .query_row(
                    "SELECT totp_enabled, totp_pending_enc, totp_pending_nonce,
                            totp_pending_expires_at, totp_pending_attempts,
                            failed_attempts, locked_until
                     FROM accounts WHERE id = ?1",
                    params![acct_id],
                    |row| {
                        Ok((
                            row.get::<_, i64>(0)? != 0,
                            row.get::<_, Option<Vec<u8>>>(1)?,
                            row.get::<_, Option<Vec<u8>>>(2)?,
                            row.get::<_, Option<i64>>(3)?,
                            row.get::<_, i64>(4)?,
                            row.get::<_, i64>(5)?,
                            row.get::<_, Option<i64>>(6)?,
                        ))
                    },
                )
                .optional()
                .map_err(|_| "db".to_string())?;

            let Some((
                totp_enabled,
                pending_enc,
                pending_nonce,
                pending_exp,
                pending_attempts,
                acct_fails,
                locked_until,
            )) = row
            else {
                return Ok(Err(ConfirmErr::Unauth));
            };
            if totp_enabled {
                return Ok(Err(ConfirmErr::Conflict));
            }
            if locked_until.is_some_and(|u| u > now) {
                return Ok(Err(ConfirmErr::Unauth));
            }
            let (Some(enc), Some(nonce), Some(exp)) = (pending_enc, pending_nonce, pending_exp) else {
                return Ok(Err(ConfirmErr::BadReq("No pending 2FA enrollment")));
            };
            if exp <= now {
                let _ = tx.execute(
                    "UPDATE accounts SET totp_pending_enc = NULL, totp_pending_nonce = NULL, totp_pending_expires_at = NULL WHERE id = ?1",
                    params![acct_id],
                );
                let _ = tx.commit();
                return Ok(Err(ConfirmErr::BadReq("Pending 2FA enrollment expired")));
            }

            let raw_secret = match decrypt_totp_secret(&totp_key, "totp-pending", &acct_id, &nonce, &enc) {
                Ok(s) => s,
                Err(_) => return Ok(Err(ConfirmErr::BadReq("Invalid pending 2FA state"))),
            };

            let Some(matched_step) = verify_totp_with_step(&raw_secret, &code, now as u64) else {
                let next_pending = pending_attempts + 1;
                let next_fails = acct_fails + 1;
                let new_lock = lockout_duration_for_failures(next_fails).map(|d| now + d);
                if next_pending >= 5 {
                    let _ = tx.execute(
                        "UPDATE accounts
                         SET totp_pending_enc = NULL, totp_pending_nonce = NULL,
                             totp_pending_expires_at = NULL, totp_pending_attempts = 0,
                             failed_attempts = ?1, locked_until = COALESCE(?2, locked_until), updated_at = ?3
                         WHERE id = ?4",
                        params![next_fails, new_lock, now, acct_id],
                    );
                } else {
                    let _ = tx.execute(
                        "UPDATE accounts
                         SET totp_pending_attempts = ?1,
                             failed_attempts = ?2, locked_until = COALESCE(?3, locked_until), updated_at = ?4
                         WHERE id = ?5",
                        params![next_pending, next_fails, new_lock, now, acct_id],
                    );
                }
                let _ = tx.commit();
                return Ok(Err(ConfirmErr::Unauth));
            };

            let (active_nonce, active_enc) =
                encrypt_totp_secret(&totp_key, "totp-active", &acct_id, &raw_secret)?;
            tx.execute(
                "UPDATE accounts
                 SET totp_enabled = 1,
                     totp_secret_enc = ?1,
                     totp_nonce = ?2,
                     totp_pending_enc = NULL,
                     totp_pending_nonce = NULL,
                     totp_pending_expires_at = NULL,
                     totp_pending_attempts = 0,
                     last_totp_step = ?3,
                     updated_at = ?4
                 WHERE id = ?5",
                params![active_enc, active_nonce, matched_step as i64, now, acct_id],
            )
            .map_err(|_| "activate".to_string())?;
            let _ = tx.execute("DELETE FROM totp_backup_codes WHERE account_id = ?1", params![acct_id]);
            for (bid, h) in hashed_codes {
                tx.execute(
                    "INSERT INTO totp_backup_codes (id, account_id, code_hmac) VALUES (?1, ?2, ?3)",
                    params![bid, acct_id, h],
                )
                .map_err(|_| "insert_bc".to_string())?;
            }
            record_audit(&tx, "auth.totp.enabled", Some(&acct_id), Some(&dev_id), 200);
            tx.commit().map_err(|_| "commit".to_string())?;
            Ok(Ok(()))
        })
        .await;

    match res {
        Ok(Ok(())) => Json(TotpConfirmResp {
            totp_enabled: true,
            backup_codes,
        })
        .into_response(),
        Ok(Err(ConfirmErr::Conflict)) => json_error(StatusCode::CONFLICT, "2FA is already enabled"),
        Ok(Err(ConfirmErr::BadReq(m))) => json_error(StatusCode::BAD_REQUEST, m),
        Ok(Err(ConfirmErr::Unauth)) => json_error(StatusCode::UNAUTHORIZED, "Invalid credentials"),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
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

    let acct_id = session.account_id.clone();
    let pw_row = match state
        .db
        .exec(move |conn| {
            conn.query_row(
                "SELECT password_hash, locked_until FROM accounts WHERE id = ?1",
                params![acct_id],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, Option<i64>>(1)?)),
            )
            .optional()
            .map_err(|_| "db".to_string())
        })
        .await
    {
        Ok(r) => r,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };
    let Some((pw_hash, locked_until)) = pw_row else {
        return json_error(StatusCode::UNAUTHORIZED, "Unauthorized");
    };
    let now = now_unix();
    if locked_until.is_some_and(|u| u > now) {
        return json_error(StatusCode::UNAUTHORIZED, "Invalid credentials");
    }

    let pw_ok = match run_argon2_verify(&state, req.current_password, pw_hash).await {
        Ok(v) => v,
        Err(r) => return r,
    };

    let code = req.code.trim().to_string();
    let totp_key = state.totp_key.clone();
    let backup_hmac_key = state.backup_hmac_key.clone();
    let acct_id = session.account_id.clone();
    let dev_id = session.device_id.clone();

    let res = state
        .db
        .exec(move |conn| {
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| "tx".to_string())?;
            let row = tx
                .query_row(
                    "SELECT totp_enabled, totp_secret_enc, totp_nonce, last_totp_step, failed_attempts
                     FROM accounts WHERE id = ?1",
                    params![acct_id],
                    |row| {
                        Ok((
                            row.get::<_, i64>(0)? != 0,
                            row.get::<_, Option<Vec<u8>>>(1)?,
                            row.get::<_, Option<Vec<u8>>>(2)?,
                            row.get::<_, i64>(3)?,
                            row.get::<_, i64>(4)?,
                        ))
                    },
                )
                .optional()
                .map_err(|_| "db".to_string())?;

            let Some((enabled, enc_opt, nonce_opt, last_step, acct_fails)) = row else {
                return Ok(Err(StatusCode::UNAUTHORIZED));
            };
            if !enabled {
                return Ok(Err(StatusCode::BAD_REQUEST));
            }

            let mut code_ok = false;
            if pw_ok {
                let is_six_digits = code.len() == 6 && code.bytes().all(|b| b.is_ascii_digit());
                if is_six_digits {
                    if let (Some(enc), Some(nonce)) = (enc_opt.as_deref(), nonce_opt.as_deref()) {
                        if let Ok(raw_secret) =
                            decrypt_totp_secret(&totp_key, "totp-active", &acct_id, nonce, enc)
                        {
                            if let Some(matched_step) =
                                verify_totp_with_step(&raw_secret, &code, now as u64)
                            {
                                let step_i64 = matched_step as i64;
                                if step_i64 > last_step {
                                    let updated = tx
                                        .execute(
                                            "UPDATE accounts SET last_totp_step = ?1 WHERE id = ?2 AND last_totp_step < ?1",
                                            params![step_i64, acct_id],
                                        )
                                        .unwrap_or(0);
                                    if updated == 1 {
                                        code_ok = true;
                                    }
                                }
                            }
                        }
                    }
                } else {
                    let norm = normalize_backup_code(&code);
                    if norm.len() == 10 {
                        if let Ok(candidate_hmac) =
                            hmac_backup_code(&backup_hmac_key, &acct_id, &norm)
                        {
                            let mut stmt = tx
                                .prepare(
                                    "SELECT id, code_hmac FROM totp_backup_codes
                                     WHERE account_id = ?1 AND used_at IS NULL LIMIT 16",
                                )
                                .map_err(|_| "prep".to_string())?;
                            let rows = stmt
                                .query_map(params![acct_id], |row| {
                                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                                })
                                .map_err(|_| "query".to_string())?;
                            let mut matched_id: Option<String> = None;
                            for r in rows.flatten() {
                                if ct_eq_str(&r.1, &candidate_hmac) {
                                    matched_id = Some(r.0);
                                    break;
                                }
                            }
                            drop(stmt);
                            if let Some(bid) = matched_id {
                                let updated = tx
                                    .execute(
                                        "UPDATE totp_backup_codes SET used_at = ?1 WHERE id = ?2 AND used_at IS NULL",
                                        params![now, bid],
                                    )
                                    .unwrap_or(0);
                                if updated == 1 {
                                    code_ok = true;
                                }
                            }
                        }
                    }
                }
            }

            if !pw_ok || !code_ok {
                let next_fails = acct_fails + 1;
                let new_lock = lockout_duration_for_failures(next_fails).map(|d| now + d);
                let _ = tx.execute(
                    "UPDATE accounts SET failed_attempts = ?1, locked_until = COALESCE(?2, locked_until), updated_at = ?3 WHERE id = ?4",
                    params![next_fails, new_lock, now, acct_id],
                );
                let _ = tx.commit();
                return Ok(Err(StatusCode::UNAUTHORIZED));
            }

            tx.execute(
                "UPDATE accounts
                 SET totp_enabled = 0, totp_secret_enc = NULL, totp_nonce = NULL,
                     failed_attempts = 0, locked_until = NULL, updated_at = ?1
                 WHERE id = ?2",
                params![now, acct_id],
            )
            .map_err(|_| "disable".to_string())?;
            let _ = tx.execute("DELETE FROM totp_backup_codes WHERE account_id = ?1", params![acct_id]);
            record_audit(&tx, "auth.totp.disabled", Some(&acct_id), Some(&dev_id), 200);
            tx.commit().map_err(|_| "commit".to_string())?;
            Ok(Ok(()))
        })
        .await;

    match res {
        Ok(Ok(())) => Json(TotpDisableResp {
            totp_enabled: false,
        })
        .into_response(),
        Ok(Err(StatusCode::BAD_REQUEST)) => json_error(StatusCode::BAD_REQUEST, "2FA is not enabled"),
        Ok(Err(_)) => json_error(StatusCode::UNAUTHORIZED, "Invalid credentials"),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    }
}

#[derive(Debug, Serialize)]
pub struct DeviceItem {
    pub id: String,
    pub device_name: String,
    pub platform: String,
    pub created_at: i64,
    pub last_seen_at: i64,
    pub is_current: bool,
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
    let acct_id = session.account_id.clone();
    let cur_id = session.device_id.clone();

    let res = state
        .db
        .exec(move |conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT id, device_name, platform, created_at, last_seen_at
                     FROM device_sessions
                     WHERE account_id = ?1 AND revoked_at IS NULL
                     ORDER BY last_seen_at DESC
                     LIMIT 100",
                )
                .map_err(|_| "prep".to_string())?;
            let rows = stmt
                .query_map(params![acct_id], |row| {
                    let id: String = row.get(0)?;
                    Ok(DeviceItem {
                        is_current: id == cur_id,
                        id,
                        device_name: row.get(1)?,
                        platform: row.get(2)?,
                        created_at: row.get(3)?,
                        last_seen_at: row.get(4)?,
                    })
                })
                .map_err(|_| "query".to_string())?;
            let mut list = Vec::new();
            for r in rows {
                list.push(r.map_err(|_| "row".to_string())?);
            }
            Ok(list)
        })
        .await;

    match res {
        Ok(devices) => Json(DevicesResp { devices }).into_response(),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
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
    let acct_id = session.account_id.clone();
    let actor_dev = session.device_id.clone();

    let res = state
        .db
        .exec(move |conn| {
            let now = now_unix();
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| "tx".to_string())?;
            let updated = tx
                .execute(
                    "UPDATE device_sessions SET revoked_at = ?1
                     WHERE id = ?2 AND account_id = ?3 AND revoked_at IS NULL",
                    params![now, target_device_id, acct_id],
                )
                .map_err(|_| "update".to_string())?;
            if updated == 1 {
                record_audit(&tx, "auth.device.revoked", Some(&acct_id), Some(&actor_dev), 204);
                tx.commit().map_err(|_| "commit".to_string())?;
                Ok(true)
            } else {
                Ok(false)
            }
        })
        .await;

    match res {
        Ok(true) => StatusCode::NO_CONTENT.into_response(),
        Ok(false) => json_error(StatusCode::NOT_FOUND, "Device not found"),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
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

    let invite_code = match random_hex_token_32() {
        Ok(t) => t,
        Err(_) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    };
    let code_hash = sha256_hex(invite_code.as_bytes());
    let now = now_unix();
    let expires_at = now + (ttl_hours as i64) * 3600;
    let acct_id = session.account_id.clone();
    let dev_id = session.device_id.clone();

    let res = state
        .db
        .exec(move |conn| {
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| "tx".to_string())?;
            tx.execute(
                "INSERT INTO invite_codes (code_hash, created_by, expires_at) VALUES (?1, ?2, ?3)",
                params![code_hash, acct_id, expires_at],
            )
            .map_err(|_| "insert".to_string())?;
            record_audit(&tx, "auth.invite.created", Some(&acct_id), Some(&dev_id), 201);
            tx.commit().map_err(|_| "commit".to_string())?;
            Ok(())
        })
        .await;

    match res {
        Ok(()) => (
            StatusCode::CREATED,
            Json(CreateInviteResp {
                invite_code: invite_code.to_string(),
                expires_at,
            }),
        )
            .into_response(),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    }
}
