use std::sync::Arc;

use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use rusqlite::{Transaction, TransactionBehavior, params};
use tokio::sync::Semaphore;
use uuid::Uuid;

use crate::crypto::{hash_password, random_hex_token_32, sha256_hex, verify_password};
use crate::db::{DbHandle, now_unix, record_audit};

use super::{ACCESS_TTL_SECS, ErrorBody, REFRESH_TTL_SECS};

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
#[allow(dead_code)]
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
}
