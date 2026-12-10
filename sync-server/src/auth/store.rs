use std::path::PathBuf;
use std::sync::Arc;

use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use rusqlite::{OptionalExtension, Transaction, TransactionBehavior, params};
use serde::Serialize;
use tokio::sync::Semaphore;
use uuid::Uuid;

use crate::crypto::{
    SecretKey32, ct_eq_str, decrypt_totp_secret, encrypt_totp_secret, generate_backup_codes,
    hash_password, hmac_backup_code, normalize_backup_code, random_hex_token_32, sha256_hex,
    verify_password, verify_totp_with_step,
};
use crate::db::{DbHandle, count_accounts, now_unix, prune_expired, record_audit};

use super::{
    ACCESS_TTL_SECS, AccountSummary, ErrorBody, MFA_CHALLENGE_TTL_SECS, REFRESH_TTL_SECS,
    TOTP_PENDING_TTL_SECS,
};

/// Typed authentication error mapping `NotFound`, `InvalidPassword`, and `Locked`
/// to identical `401 {"error":"Invalid credentials"}` (preserving enumeration immunity).
#[derive(Debug)]
#[allow(dead_code)]
pub enum AuthError {
    BadRequest(String),
    NotFound,
    InvalidPassword,
    Locked,
    Unauthorized(String),
    Forbidden(String),
    Conflict(String),
    ServiceUnavailable(String),
    Internal(String),
}

impl IntoResponse for AuthError {
    fn into_response(self) -> Response {
        let (status, msg) = match self {
            Self::BadRequest(m) => (StatusCode::BAD_REQUEST, m),
            Self::NotFound | Self::InvalidPassword | Self::Locked => (
                StatusCode::UNAUTHORIZED,
                "Invalid credentials".to_string(),
            ),
            Self::Unauthorized(m) => (StatusCode::UNAUTHORIZED, m),
            Self::Forbidden(m) => (StatusCode::FORBIDDEN, m),
            Self::Conflict(m) => (StatusCode::CONFLICT, m),
            Self::ServiceUnavailable(m) => (StatusCode::SERVICE_UNAVAILABLE, m),
            Self::Internal(m) => (StatusCode::INTERNAL_SERVER_ERROR, m),
        };
        (status, Json(ErrorBody { error: msg })).into_response()
    }
}

pub struct IssuedDeviceSession {
    pub device_id: String,
    pub access_token: String,
    pub refresh_token: String,
    pub expires_in: i64,
}

pub struct RegisterParams {
    pub username: String,
    pub password_hash: String,
    pub device_name: String,
    pub platform: String,
    pub allow_open_signup: bool,
    pub bootstrap_token_path: PathBuf,
    pub supplied_bootstrap: Option<String>,
    pub supplied_invite: Option<String>,
}

pub struct LoginAccountRow {
    pub id: String,
    pub username: String,
    pub password_hash: String,
    pub is_owner: bool,
    pub totp_enabled: bool,
    pub locked_until: Option<i64>,
}

pub struct MfaChallengeIssued {
    pub challenge_token: String,
    pub expires_in: i64,
}

pub struct RefreshedTokens {
    pub access_token: String,
    pub refresh_token: String,
    pub expires_in: i64,
}

pub struct TotpSetupAccountRow {
    pub password_hash: String,
    pub totp_enabled: bool,
    pub locked_until: Option<i64>,
}

pub struct TotpDisableParams {
    pub account_id: String,
    pub device_id: String,
    pub password_ok: bool,
    pub code: String,
    pub now: i64,
    pub totp_key: SecretKey32,
    pub backup_hmac_key: SecretKey32,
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

fn lockout_duration_for_failures(new_failures: i64) -> Option<i64> {
    if new_failures >= 10 {
        Some(1800) // 30 minutes
    } else if new_failures >= 5 {
        Some(300) // 5 minutes
    } else {
        None
    }
}

#[allow(clippy::too_many_arguments)]
fn verify_totp_or_backup_code(
    tx: &Transaction<'_>,
    account_id: &str,
    code: &str,
    secret_enc_opt: Option<&[u8]>,
    nonce_opt: Option<&[u8]>,
    last_step: i64,
    now: i64,
    totp_key: &SecretKey32,
    backup_hmac_key: &SecretKey32,
) -> Result<bool, String> {
    let is_six_digits = code.len() == 6 && code.bytes().all(|b| b.is_ascii_digit());
    if is_six_digits {
        if let (Some(enc), Some(nonce)) = (secret_enc_opt, nonce_opt) {
            if let Ok(raw_secret) =
                decrypt_totp_secret(totp_key, "totp-active", account_id, nonce, enc)
            {
                if let Some(matched_step) = verify_totp_with_step(&raw_secret, code, now as u64) {
                    let step_i64 = matched_step as i64;
                    if step_i64 > last_step {
                        let updated = tx
                            .execute(
                                "UPDATE accounts SET last_totp_step = ?1 WHERE id = ?2 AND last_totp_step < ?1",
                                params![step_i64, account_id],
                            )
                            .unwrap_or(0);
                        if updated == 1 {
                            return Ok(true);
                        }
                    }
                }
            }
        }
        return Ok(false);
    }

    let norm = normalize_backup_code(code);
    if norm.len() == 10 {
        if let Ok(candidate_hmac) = hmac_backup_code(backup_hmac_key, account_id, &norm) {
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
                    return Ok(true);
                }
            }
        }
    }
    Ok(false)
}

/// Single authoritative `INSERT INTO device_sessions` helper shared by `register`, `login`,
/// and `login_totp`.
#[allow(clippy::too_many_arguments)]
pub fn insert_device_session(
    tx: &Transaction<'_>,
    device_id: &str,
    account_id: &str,
    device_name: &str,
    platform: &str,
    access_hash: &str,
    refresh_hash: &str,
    now: i64,
) -> Result<(), String> {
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
    Ok(())
}

/// Convenience helper for issuing a fresh device session inside a transaction.
pub fn issue_device_session(
    tx: &Transaction<'_>,
    account_id: &str,
    device_name: &str,
    platform: &str,
    now: i64,
) -> Result<IssuedDeviceSession, String> {
    let device_id = Uuid::new_v4().to_string();
    let access_token = random_hex_token_32()?;
    let refresh_token = random_hex_token_32()?;
    let access_hash = sha256_hex(access_token.as_bytes());
    let refresh_hash = sha256_hex(refresh_token.as_bytes());
    insert_device_session(
        tx,
        &device_id,
        account_id,
        device_name,
        platform,
        &access_hash,
        &refresh_hash,
        now,
    )?;
    Ok(IssuedDeviceSession {
        device_id,
        access_token: (*access_token).clone(),
        refresh_token: (*refresh_token).clone(),
        expires_in: ACCESS_TTL_SECS,
    })
}

/// Async auth store facade holding `DbHandle` + `argon2_sem`.
/// Never runs Argon2id inside `db.exec(...)` so the SQLite worker thread is never starved.
#[derive(Clone)]
pub struct AuthStore {
    db: DbHandle,
    argon2_sem: Arc<Semaphore>,
}

impl AuthStore {
    pub fn new(db: DbHandle, argon2_sem: Arc<Semaphore>) -> Self {
        Self { db, argon2_sem }
    }

    pub async fn hash_password(&self, password: String) -> Result<String, AuthError> {
        let _permit = self
            .argon2_sem
            .acquire()
            .await
            .map_err(|_| AuthError::ServiceUnavailable("Auth service busy".to_string()))?;
        tokio::task::spawn_blocking(move || hash_password(&password))
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))?
            .map_err(|_| AuthError::Internal("Internal error".to_string()))
    }

    pub async fn verify_password(
        &self,
        password: String,
        hash: String,
    ) -> Result<bool, AuthError> {
        let _permit = self
            .argon2_sem
            .acquire()
            .await
            .map_err(|_| AuthError::ServiceUnavailable("Auth service busy".to_string()))?;
        tokio::task::spawn_blocking(move || verify_password(&password, &hash))
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))
    }

    pub async fn register_account(
        &self,
        params: RegisterParams,
    ) -> Result<(AccountSummary, IssuedDeviceSession), AuthError> {
        let RegisterParams {
            username,
            password_hash,
            device_name,
            platform,
            allow_open_signup,
            bootstrap_token_path,
            supplied_bootstrap,
            supplied_invite,
        } = params;

        self.db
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
                        return Ok(Err(AuthError::Forbidden(
                            "Bootstrap token required".to_string(),
                        )));
                    }
                } else if !allow_open_signup {
                    let Some(inv_raw) = supplied_invite.as_deref() else {
                        record_audit(&tx, "auth.register.fail", None, None, 403);
                        let _ = tx.commit();
                        return Ok(Err(AuthError::Forbidden(
                            "Registration requires a valid invite code".to_string(),
                        )));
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
                        return Ok(Err(AuthError::Forbidden(
                            "Invalid or expired invite code".to_string(),
                        )));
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
                    return Ok(Err(AuthError::Conflict("Username unavailable".to_string())));
                }

                let account_id = Uuid::new_v4().to_string();
                tx.execute(
                    "INSERT INTO accounts (id, username, password_hash, is_owner, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
                    params![
                        account_id,
                        username,
                        password_hash,
                        if is_owner { 1 } else { 0 },
                        now
                    ],
                )
                .map_err(|_| "insert_account".to_string())?;

                if is_owner {
                    let _ = tx.execute(
                        "DELETE FROM server_meta WHERE key = 'bootstrap_token_hash'",
                        [],
                    );
                } else if !allow_open_signup {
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
                            return Ok(Err(AuthError::Forbidden(
                                "Invalid or expired invite code".to_string(),
                            )));
                        }
                    }
                }

                let session = issue_device_session(&tx, &account_id, &device_name, &platform, now)?;
                record_audit(
                    &tx,
                    "auth.register.ok",
                    Some(&account_id),
                    Some(&session.device_id),
                    201,
                );
                prune_expired(&tx, now);
                tx.commit().map_err(|_| "commit".to_string())?;

                if is_owner {
                    let _ = std::fs::remove_file(&bootstrap_token_path);
                }

                Ok(Ok((
                    AccountSummary {
                        account_id,
                        username,
                        is_owner,
                        totp_enabled: false,
                    },
                    session,
                )))
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))?
    }

    pub async fn find_account_for_login(
        &self,
        username: String,
    ) -> Result<Option<LoginAccountRow>, AuthError> {
        self.db
            .exec(move |conn| {
                conn.query_row(
                    "SELECT id, username, password_hash, is_owner, totp_enabled, locked_until
                     FROM accounts WHERE username = ?1",
                    params![username],
                    |row| {
                        Ok(LoginAccountRow {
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
            .map_err(|_| AuthError::Internal("Internal error".to_string()))
    }

    pub async fn record_login_failure(
        &self,
        account_id: String,
        is_locked: bool,
        now: i64,
    ) -> Result<(), AuthError> {
        self.db
            .exec(move |conn| {
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|_| "tx".to_string())?;
                if !is_locked {
                    let fails: i64 = tx
                        .query_row(
                            "SELECT failed_attempts FROM accounts WHERE id = ?1",
                            params![account_id],
                            |row| row.get(0),
                        )
                        .unwrap_or(0)
                        + 1;
                    let locked_until = lockout_duration_for_failures(fails).map(|d| now + d);
                    let _ = tx.execute(
                        "UPDATE accounts SET failed_attempts = ?1, locked_until = COALESCE(?2, locked_until), updated_at = ?3 WHERE id = ?4",
                        params![fails, locked_until, now, account_id],
                    );
                }
                record_audit(&tx, "auth.login.fail", Some(&account_id), None, 401);
                let _ = tx.commit();
                Ok(())
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))
    }

    pub async fn create_mfa_challenge(
        &self,
        account_id: String,
        device_name: String,
        platform: String,
        now: i64,
    ) -> Result<MfaChallengeIssued, AuthError> {
        let challenge_token = random_hex_token_32()
            .map_err(|_| AuthError::Internal("Internal error".to_string()))?;
        let challenge_hash = sha256_hex(challenge_token.as_bytes());
        self.db
            .exec(move |conn| {
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|_| "tx".to_string())?;
                tx.execute(
                    "INSERT OR REPLACE INTO mfa_challenges (id, account_id, device_name, platform, expires_at, attempts)
                     VALUES (?1, ?2, ?3, ?4, ?5, 0)",
                    params![
                        challenge_hash,
                        account_id,
                        device_name,
                        platform,
                        now + MFA_CHALLENGE_TTL_SECS
                    ],
                )
                .map_err(|_| "mfa_insert".to_string())?;
                record_audit(&tx, "auth.login.mfa_challenge", Some(&account_id), None, 200);
                tx.commit().map_err(|_| "commit".to_string())?;
                Ok(())
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))?;

        Ok(MfaChallengeIssued {
            challenge_token: (*challenge_token).clone(),
            expires_in: MFA_CHALLENGE_TTL_SECS,
        })
    }

    pub async fn complete_password_login(
        &self,
        account_id: String,
        device_name: String,
        platform: String,
        now: i64,
    ) -> Result<IssuedDeviceSession, AuthError> {
        self.db
            .exec(move |conn| {
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|_| "tx".to_string())?;
                tx.execute(
                    "UPDATE accounts SET failed_attempts = 0, locked_until = NULL, updated_at = ?1 WHERE id = ?2",
                    params![now, account_id],
                )
                .map_err(|_| "reset_fails".to_string())?;
                let session = issue_device_session(&tx, &account_id, &device_name, &platform, now)?;
                record_audit(
                    &tx,
                    "auth.login.ok",
                    Some(&account_id),
                    Some(&session.device_id),
                    200,
                );
                prune_expired(&tx, now);
                tx.commit().map_err(|_| "commit".to_string())?;
                Ok(session)
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))
    }

    pub async fn verify_mfa_challenge(
        &self,
        challenge_token: String,
        code: String,
        totp_key: SecretKey32,
        backup_hmac_key: SecretKey32,
    ) -> Result<(AccountSummary, IssuedDeviceSession), AuthError> {
        let challenge_hash = sha256_hex(challenge_token.trim().as_bytes());
        let code = code.trim().to_string();

        self.db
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
                    return Ok(Err(AuthError::InvalidPassword));
                };

                if locked_until.is_some_and(|u| u > now) {
                    record_audit(&tx, "auth.totp.fail", Some(&account_id), None, 401);
                    let _ = tx.commit();
                    return Ok(Err(AuthError::InvalidPassword));
                }

                let verified = verify_totp_or_backup_code(
                    &tx,
                    &account_id,
                    &code,
                    secret_enc_opt.as_deref(),
                    nonce_opt.as_deref(),
                    last_step,
                    now,
                    &totp_key,
                    &backup_hmac_key,
                )?;

                if !verified {
                    let next_attempts = attempts + 1;
                    if next_attempts >= 5 {
                        let _ = tx.execute(
                            "DELETE FROM mfa_challenges WHERE id = ?1",
                            params![challenge_hash],
                        );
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
                    return Ok(Err(AuthError::InvalidPassword));
                }

                let _ = tx.execute(
                    "DELETE FROM mfa_challenges WHERE id = ?1",
                    params![challenge_hash],
                );
                let _ = tx.execute(
                    "UPDATE accounts SET failed_attempts = 0, locked_until = NULL, updated_at = ?1 WHERE id = ?2",
                    params![now, account_id],
                );
                let session = issue_device_session(&tx, &account_id, &device_name, &platform, now)?;
                record_audit(
                    &tx,
                    "auth.totp.ok",
                    Some(&account_id),
                    Some(&session.device_id),
                    200,
                );
                tx.commit().map_err(|_| "commit".to_string())?;

                Ok(Ok((
                    AccountSummary {
                        account_id,
                        username,
                        is_owner,
                        totp_enabled: true,
                    },
                    session,
                )))
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))?
    }

    pub async fn refresh_session(
        &self,
        refresh_token: String,
    ) -> Result<RefreshedTokens, AuthError> {
        let old_hash = sha256_hex(refresh_token.trim().as_bytes());
        let new_access = random_hex_token_32()
            .map_err(|_| AuthError::Internal("Internal error".to_string()))?;
        let new_refresh = random_hex_token_32()
            .map_err(|_| AuthError::Internal("Internal error".to_string()))?;
        let new_access_hash = sha256_hex(new_access.as_bytes());
        let new_refresh_hash = sha256_hex(new_refresh.as_bytes());

        self.db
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
                    record_audit(
                        &tx,
                        "auth.session.refreshed",
                        Some(&acct_id),
                        Some(&dev_id),
                        200,
                    );
                    tx.commit().map_err(|_| "commit".to_string())?;
                    return Ok(Ok(RefreshedTokens {
                        access_token: (*new_access).clone(),
                        refresh_token: (*new_refresh).clone(),
                        expires_in: ACCESS_TTL_SECS,
                    }));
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
                    return Ok(Err(AuthError::Unauthorized("Session revoked".to_string())));
                }

                Ok(Err(AuthError::Unauthorized("Unauthorized".to_string())))
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))?
    }

    pub async fn logout_session(
        &self,
        bearer_hash: Option<String>,
        refresh_hash: Option<String>,
    ) -> Result<bool, AuthError> {
        self.db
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
                record_audit(
                    &tx,
                    "auth.session.logout",
                    Some(&acct_id),
                    Some(&dev_id),
                    204,
                );
                tx.commit().map_err(|_| "commit".to_string())?;
                Ok(true)
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))
    }

    pub async fn get_account_for_totp_setup(
        &self,
        account_id: String,
    ) -> Result<Option<TotpSetupAccountRow>, AuthError> {
        self.db
            .exec(move |conn| {
                conn.query_row(
                    "SELECT password_hash, totp_enabled, locked_until FROM accounts WHERE id = ?1",
                    params![account_id],
                    |row| {
                        Ok(TotpSetupAccountRow {
                            password_hash: row.get(0)?,
                            totp_enabled: row.get::<_, i64>(1)? != 0,
                            locked_until: row.get(2)?,
                        })
                    },
                )
                .optional()
                .map_err(|_| "db".to_string())
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))
    }

    pub async fn record_account_password_failure(
        &self,
        account_id: String,
        now: i64,
    ) -> Result<(), AuthError> {
        self.db
            .exec(move |conn| {
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|_| "tx".to_string())?;
                let fails: i64 = tx
                    .query_row(
                        "SELECT failed_attempts FROM accounts WHERE id = ?1",
                        params![account_id],
                        |row| row.get(0),
                    )
                    .unwrap_or(0)
                    + 1;
                let new_lock = lockout_duration_for_failures(fails).map(|d| now + d);
                let _ = tx.execute(
                    "UPDATE accounts SET failed_attempts = ?1, locked_until = COALESCE(?2, locked_until), updated_at = ?3 WHERE id = ?4",
                    params![fails, new_lock, now, account_id],
                );
                let _ = tx.commit();
                Ok(())
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))
    }

    pub async fn store_pending_totp(
        &self,
        account_id: String,
        enc: Vec<u8>,
        nonce: Vec<u8>,
        now: i64,
    ) -> Result<bool, AuthError> {
        self.db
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
                        params![enc, nonce, now + TOTP_PENDING_TTL_SECS, now, account_id],
                    )
                    .map_err(|_| "update".to_string())?;
                Ok(updated == 1)
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))
    }

    pub async fn confirm_totp(
        &self,
        account_id: String,
        device_id: String,
        code: String,
        totp_key: SecretKey32,
        backup_hmac_key: SecretKey32,
    ) -> Result<Vec<String>, AuthError> {
        let code = code.trim().to_string();
        let backup_codes = generate_backup_codes()
            .map_err(|_| AuthError::Internal("Internal error".to_string()))?;
        let mut hashed_codes = Vec::with_capacity(backup_codes.len());
        for c in &backup_codes {
            let norm = normalize_backup_code(c);
            let h = hmac_backup_code(&backup_hmac_key, &account_id, &norm)
                .map_err(|_| AuthError::Internal("Internal error".to_string()))?;
            hashed_codes.push((Uuid::new_v4().to_string(), h));
        }

        self.db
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
                        params![account_id],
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
                    return Ok(Err(AuthError::InvalidPassword));
                };
                if totp_enabled {
                    return Ok(Err(AuthError::Conflict(
                        "2FA is already enabled".to_string(),
                    )));
                }
                if locked_until.is_some_and(|u| u > now) {
                    return Ok(Err(AuthError::InvalidPassword));
                }
                let (Some(enc), Some(nonce), Some(exp)) = (pending_enc, pending_nonce, pending_exp)
                else {
                    return Ok(Err(AuthError::BadRequest(
                        "No pending 2FA enrollment".to_string(),
                    )));
                };
                if exp <= now {
                    let _ = tx.execute(
                        "UPDATE accounts SET totp_pending_enc = NULL, totp_pending_nonce = NULL, totp_pending_expires_at = NULL WHERE id = ?1",
                        params![account_id],
                    );
                    let _ = tx.commit();
                    return Ok(Err(AuthError::BadRequest(
                        "Pending 2FA enrollment expired".to_string(),
                    )));
                }

                let raw_secret =
                    match decrypt_totp_secret(&totp_key, "totp-pending", &account_id, &nonce, &enc)
                    {
                        Ok(s) => s,
                        Err(_) => {
                            return Ok(Err(AuthError::BadRequest(
                                "Invalid pending 2FA state".to_string(),
                            )));
                        }
                    };

                let Some(matched_step) = verify_totp_with_step(&raw_secret, &code, now as u64)
                else {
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
                            params![next_fails, new_lock, now, account_id],
                        );
                    } else {
                        let _ = tx.execute(
                            "UPDATE accounts
                             SET totp_pending_attempts = ?1,
                                 failed_attempts = ?2, locked_until = COALESCE(?3, locked_until), updated_at = ?4
                             WHERE id = ?5",
                            params![next_pending, next_fails, new_lock, now, account_id],
                        );
                    }
                    let _ = tx.commit();
                    return Ok(Err(AuthError::InvalidPassword));
                };

                let (active_nonce, active_enc) =
                    encrypt_totp_secret(&totp_key, "totp-active", &account_id, &raw_secret)?;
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
                    params![active_enc, active_nonce, matched_step as i64, now, account_id],
                )
                .map_err(|_| "activate".to_string())?;
                let _ = tx.execute(
                    "DELETE FROM totp_backup_codes WHERE account_id = ?1",
                    params![account_id],
                );
                for (bid, h) in hashed_codes {
                    tx.execute(
                        "INSERT INTO totp_backup_codes (id, account_id, code_hmac) VALUES (?1, ?2, ?3)",
                        params![bid, account_id, h],
                    )
                    .map_err(|_| "insert_bc".to_string())?;
                }
                record_audit(
                    &tx,
                    "auth.totp.enabled",
                    Some(&account_id),
                    Some(&device_id),
                    200,
                );
                tx.commit().map_err(|_| "commit".to_string())?;
                Ok(Ok(()))
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))??;

        Ok(backup_codes)
    }

    pub async fn get_account_password_and_lock(
        &self,
        account_id: String,
    ) -> Result<Option<(String, Option<i64>)>, AuthError> {
        self.db
            .exec(move |conn| {
                conn.query_row(
                    "SELECT password_hash, locked_until FROM accounts WHERE id = ?1",
                    params![account_id],
                    |row| Ok((row.get::<_, String>(0)?, row.get::<_, Option<i64>>(1)?)),
                )
                .optional()
                .map_err(|_| "db".to_string())
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))
    }

    pub async fn disable_totp(&self, params: TotpDisableParams) -> Result<(), AuthError> {
        let TotpDisableParams {
            account_id,
            device_id,
            password_ok,
            code,
            now,
            totp_key,
            backup_hmac_key,
        } = params;
        let code = code.trim().to_string();

        self.db
            .exec(move |conn| {
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|_| "tx".to_string())?;
                let row = tx
                    .query_row(
                        "SELECT totp_enabled, totp_secret_enc, totp_nonce, last_totp_step, failed_attempts
                         FROM accounts WHERE id = ?1",
                        params![account_id],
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
                    return Ok(Err(AuthError::InvalidPassword));
                };
                if !enabled {
                    return Ok(Err(AuthError::BadRequest("2FA is not enabled".to_string())));
                }

                let code_ok = if password_ok {
                    verify_totp_or_backup_code(
                        &tx,
                        &account_id,
                        &code,
                        enc_opt.as_deref(),
                        nonce_opt.as_deref(),
                        last_step,
                        now,
                        &totp_key,
                        &backup_hmac_key,
                    )?
                } else {
                    false
                };

                if !password_ok || !code_ok {
                    let next_fails = acct_fails + 1;
                    let new_lock = lockout_duration_for_failures(next_fails).map(|d| now + d);
                    let _ = tx.execute(
                        "UPDATE accounts SET failed_attempts = ?1, locked_until = COALESCE(?2, locked_until), updated_at = ?3 WHERE id = ?4",
                        params![next_fails, new_lock, now, account_id],
                    );
                    let _ = tx.commit();
                    return Ok(Err(AuthError::InvalidPassword));
                }

                tx.execute(
                    "UPDATE accounts
                     SET totp_enabled = 0, totp_secret_enc = NULL, totp_nonce = NULL,
                         failed_attempts = 0, locked_until = NULL, updated_at = ?1
                     WHERE id = ?2",
                    params![now, account_id],
                )
                .map_err(|_| "disable".to_string())?;
                let _ = tx.execute(
                    "DELETE FROM totp_backup_codes WHERE account_id = ?1",
                    params![account_id],
                );
                record_audit(
                    &tx,
                    "auth.totp.disabled",
                    Some(&account_id),
                    Some(&device_id),
                    200,
                );
                tx.commit().map_err(|_| "commit".to_string())?;
                Ok(Ok(()))
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))?
    }

    pub async fn list_devices(
        &self,
        account_id: String,
        current_device_id: String,
    ) -> Result<Vec<DeviceItem>, AuthError> {
        self.db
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
                    .query_map(params![account_id], |row| {
                        let id: String = row.get(0)?;
                        Ok(DeviceItem {
                            is_current: id == current_device_id,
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
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))
    }

    pub async fn revoke_device(
        &self,
        account_id: String,
        actor_device_id: String,
        target_device_id: String,
    ) -> Result<bool, AuthError> {
        let clean_target = Uuid::parse_str(target_device_id.trim())
            .map_err(|_| AuthError::BadRequest("Invalid device ID".to_string()))?
            .to_string();
        self.db
            .exec(move |conn| {
                let now = now_unix();
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|_| "tx".to_string())?;
                let updated = tx
                    .execute(
                        "UPDATE device_sessions SET revoked_at = ?1
                         WHERE id = ?2 AND account_id = ?3 AND revoked_at IS NULL",
                        params![now, clean_target, account_id],
                    )
                    .map_err(|_| "update".to_string())?;
                if updated == 1 {
                    record_audit(
                        &tx,
                        "auth.device.revoked",
                        Some(&account_id),
                        Some(&actor_device_id),
                        204,
                    );
                    tx.commit().map_err(|_| "commit".to_string())?;
                    Ok(true)
                } else {
                    Ok(false)
                }
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))
    }

    pub async fn create_invite(
        &self,
        account_id: String,
        device_id: String,
        ttl_hours: u64,
    ) -> Result<(String, i64), AuthError> {
        let invite_code = random_hex_token_32()
            .map_err(|_| AuthError::Internal("Internal error".to_string()))?;
        let code_hash = sha256_hex(invite_code.as_bytes());
        let now = now_unix();
        let expires_at = now + (ttl_hours as i64) * 3600;

        self.db
            .exec(move |conn| {
                let tx = conn
                    .transaction_with_behavior(TransactionBehavior::Immediate)
                    .map_err(|_| "tx".to_string())?;
                tx.execute(
                    "INSERT INTO invite_codes (code_hash, created_by, expires_at) VALUES (?1, ?2, ?3)",
                    params![code_hash, account_id, expires_at],
                )
                .map_err(|_| "insert".to_string())?;
                record_audit(
                    &tx,
                    "auth.invite.created",
                    Some(&account_id),
                    Some(&device_id),
                    201,
                );
                tx.commit().map_err(|_| "commit".to_string())?;
                Ok(())
            })
            .await
            .map_err(|_| AuthError::Internal("Internal error".to_string()))?;

        Ok(((*invite_code).clone(), expires_at))
    }
}
