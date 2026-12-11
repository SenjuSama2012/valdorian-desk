pub mod handlers;
pub mod store;

use std::sync::Arc;

use axum::{
    Json,
    extract::Request,
    http::{HeaderMap, HeaderValue, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use tokio::sync::Semaphore;

use crate::config::ServerConfig;
use crate::crypto::{SecretKey32, sha256_hex};
use crate::db::{DbHandle, now_unix};

pub use handlers::*;
pub use store::{AuthError, AuthStore, IssuedDeviceSession};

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

impl AppState {
    pub fn auth_store(&self) -> AuthStore {
        AuthStore::new(self.db.clone(), Arc::clone(&self.argon2_sem))
    }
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
    pub accepts_opaque_entity_types: bool,
}

pub async fn health() -> Json<HealthResp> {
    Json(HealthResp {
        status: "ok",
        version: env!("CARGO_PKG_VERSION"),
        accepts_opaque_entity_types: true,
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
