use axum::{
    Json,
    extract::{Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use rusqlite::{OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::{AppState, authenticate_bearer, json_error};
use crate::db::{now_unix, record_audit};

pub const MAX_DELTAS_PER_BATCH: usize = 100;
pub const MAX_CIPHERTEXT_BYTES: usize = 262_144; // 256 KiB
pub const MIN_CIPHERTEXT_BYTES: usize = 16; // Poly1305 tag minimum
pub const MAX_PULL_RESPONSE_BYTES: usize = 4 * 1024 * 1024; // 4 MiB cumulative pull budget
pub const DELTA_METADATA_OVERHEAD_BYTES: i64 = 256;

pub fn is_valid_entity_type(s: &str) -> bool {
    let bytes = s.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 64
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'_')
}

fn is_valid_op(s: &str) -> bool {
    matches!(s, "upsert" | "tombstone")
}

fn is_valid_ascii_token(s: &str, max_len: usize) -> bool {
    !s.is_empty()
        && s.len() <= max_len
        && s.bytes().all(|b| (0x21..=0x7e).contains(&b))
}

#[derive(Debug, Deserialize, Serialize)]
pub struct KeyCheckDto {
    pub nonce_b64: String,
    pub ciphertext_b64: String,
}

pub async fn get_key_check(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let session = match authenticate_bearer(&state, &headers).await {
        Ok(s) => s,
        Err(r) => return r,
    };
    let acct_id = session.account_id;
    let res = state
        .db
        .exec(move |conn| {
            conn.query_row(
                "SELECT nonce, ciphertext FROM sync_key_checks WHERE account_id = ?1",
                params![acct_id],
                |row| Ok((row.get::<_, Vec<u8>>(0)?, row.get::<_, Vec<u8>>(1)?)),
            )
            .optional()
            .map_err(|_| "db".to_string())
        })
        .await;

    match res {
        Ok(Some((nonce, ct))) => Json(KeyCheckDto {
            nonce_b64: B64.encode(nonce),
            ciphertext_b64: B64.encode(ct),
        })
        .into_response(),
        Ok(None) => json_error(StatusCode::NOT_FOUND, "Key check not initialized"),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    }
}

#[derive(Debug, Serialize)]
pub struct OkResp {
    pub ok: bool,
}

pub async fn put_key_check(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<KeyCheckDto>,
) -> Response {
    let session = match authenticate_bearer(&state, &headers).await {
        Ok(s) => s,
        Err(r) => return r,
    };
    let Ok(nonce) = B64.decode(req.nonce_b64.trim()) else {
        return json_error(StatusCode::BAD_REQUEST, "Invalid nonce_b64");
    };
    let Ok(ct) = B64.decode(req.ciphertext_b64.trim()) else {
        return json_error(StatusCode::BAD_REQUEST, "Invalid ciphertext_b64");
    };
    if nonce.len() != 24 || !(MIN_CIPHERTEXT_BYTES..=256).contains(&ct.len()) {
        return json_error(StatusCode::BAD_REQUEST, "Invalid key check blob size");
    }

    let acct_id = session.account_id;
    let dev_id = session.device_id;
    let res = state
        .db
        .exec(move |conn| {
            let now = now_unix();
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| "tx".to_string())?;
            let exists: Option<i64> = tx
                .query_row(
                    "SELECT created_at FROM sync_key_checks WHERE account_id = ?1",
                    params![acct_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|_| "db".to_string())?;
            if exists.is_some() {
                record_audit(&tx, "sync.key_check.conflict", Some(&acct_id), Some(&dev_id), 409);
                let _ = tx.commit();
                return Ok(false);
            }
            tx.execute(
                "INSERT INTO sync_key_checks (account_id, nonce, ciphertext, created_at)
                 VALUES (?1, ?2, ?3, ?4)",
                params![acct_id, nonce, ct, now],
            )
            .map_err(|_| "insert".to_string())?;
            record_audit(&tx, "sync.key_check.set", Some(&acct_id), Some(&dev_id), 201);
            tx.commit().map_err(|_| "commit".to_string())?;
            Ok(true)
        })
        .await;

    match res {
        Ok(true) => (StatusCode::CREATED, Json(OkResp { ok: true })).into_response(),
        Ok(false) => json_error(StatusCode::CONFLICT, "Key check already initialized"),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    }
}

#[derive(Debug, Deserialize)]
pub struct PushDeltaItem {
    pub delta_id: String,
    pub entity_type: String,
    pub entity_sync_id: String,
    pub op: String,
    pub hlc: String,
    pub nonce_b64: String,
    pub ciphertext_b64: String,
}

#[derive(Debug, Deserialize)]
pub struct PushReq {
    pub deltas: Vec<PushDeltaItem>,
}

#[derive(Debug, Serialize)]
pub struct PushResp {
    pub accepted_ids: Vec<String>,
    pub latest_seq: i64,
    pub account_bytes: u64,
}

struct ValidatedDelta {
    delta_id: String,
    entity_type: String,
    entity_sync_id: String,
    op: String,
    hlc: String,
    nonce: Vec<u8>,
    ciphertext: Vec<u8>,
    byte_len: i64,
}

pub async fn push_deltas(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<PushReq>,
) -> Response {
    let session = match authenticate_bearer(&state, &headers).await {
        Ok(s) => s,
        Err(r) => return r,
    };
    if req.deltas.len() > MAX_DELTAS_PER_BATCH {
        return json_error(StatusCode::BAD_REQUEST, "Batch exceeds 100 deltas");
    }

    let mut validated = Vec::with_capacity(req.deltas.len());
    for d in req.deltas {
        if Uuid::parse_str(d.delta_id.trim()).is_err() {
            return json_error(StatusCode::BAD_REQUEST, "Invalid delta_id");
        }
        if !is_valid_entity_type(&d.entity_type) {
            return json_error(StatusCode::BAD_REQUEST, "Invalid entity_type");
        }
        if !is_valid_op(&d.op) {
            return json_error(StatusCode::BAD_REQUEST, "Invalid op");
        }
        if !is_valid_ascii_token(&d.entity_sync_id, 128) {
            return json_error(StatusCode::BAD_REQUEST, "Invalid entity_sync_id");
        }
        if !is_valid_ascii_token(&d.hlc, 128) {
            return json_error(StatusCode::BAD_REQUEST, "Invalid hlc");
        }
        let Ok(nonce) = B64.decode(d.nonce_b64.trim()) else {
            return json_error(StatusCode::BAD_REQUEST, "Invalid nonce_b64");
        };
        if nonce.len() != 24 {
            return json_error(StatusCode::BAD_REQUEST, "Nonce must be 24 bytes");
        }
        let Ok(ciphertext) = B64.decode(d.ciphertext_b64.trim()) else {
            return json_error(StatusCode::BAD_REQUEST, "Invalid ciphertext_b64");
        };
        if ciphertext.len() < MIN_CIPHERTEXT_BYTES {
            return json_error(StatusCode::BAD_REQUEST, "Ciphertext too small");
        }
        if ciphertext.len() > MAX_CIPHERTEXT_BYTES {
            return json_error(StatusCode::PAYLOAD_TOO_LARGE, "Delta exceeds 256 KiB");
        }
        let byte_len = (nonce.len() + ciphertext.len()) as i64 + DELTA_METADATA_OVERHEAD_BYTES;
        validated.push(ValidatedDelta {
            delta_id: d.delta_id.trim().to_string(),
            entity_type: d.entity_type,
            entity_sync_id: d.entity_sync_id,
            op: d.op,
            hlc: d.hlc,
            nonce,
            ciphertext,
            byte_len,
        });
    }

    let acct_id = session.account_id;
    let dev_id = session.device_id;
    let quota = state.config.max_account_bytes as i64;

    enum PushOutcome {
        Ok(PushResp),
        QuotaExceeded,
    }

    let res = state
        .db
        .exec(move |conn| {
            let now = now_unix();
            let tx = conn
                .transaction_with_behavior(TransactionBehavior::Immediate)
                .map_err(|_| "tx".to_string())?;

            let (cur_bytes, cur_count): (i64, i64) = tx
                .query_row(
                    "SELECT total_bytes, delta_count FROM sync_account_usage WHERE account_id = ?1",
                    params![acct_id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(|_| "db".to_string())?
                .unwrap_or((0, 0));

            let mut accepted_ids = Vec::with_capacity(validated.len());
            let mut added_bytes: i64 = 0;
            let mut added_count: i64 = 0;

            for d in validated {
                let inserted = tx
                    .execute(
                        "INSERT OR IGNORE INTO sync_deltas (
                            account_id, device_id, delta_id, entity_type, entity_sync_id,
                            op, hlc, nonce, ciphertext, byte_len, created_at
                         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                        params![
                            acct_id,
                            dev_id,
                            d.delta_id,
                            d.entity_type,
                            d.entity_sync_id,
                            d.op,
                            d.hlc,
                            d.nonce,
                            d.ciphertext,
                            d.byte_len,
                            now
                        ],
                    )
                    .map_err(|_| "insert_delta".to_string())?;
                if inserted == 1 {
                    added_bytes += d.byte_len;
                    added_count += 1;
                }
                accepted_ids.push(d.delta_id);
            }

            let new_total = cur_bytes + added_bytes;
            if added_bytes > 0 && new_total > quota {
                // Roll back inserted deltas before recording quota audit
                drop(tx);
                record_audit(conn, "sync.quota.exceeded", Some(&acct_id), Some(&dev_id), 507);
                return Ok(PushOutcome::QuotaExceeded);
            }

            if added_count > 0 {
                tx.execute(
                    "INSERT INTO sync_account_usage (account_id, total_bytes, delta_count, updated_at)
                     VALUES (?1, ?2, ?3, ?4)
                     ON CONFLICT(account_id) DO UPDATE SET
                        total_bytes = excluded.total_bytes,
                        delta_count = excluded.delta_count,
                        updated_at = excluded.updated_at",
                    params![acct_id, new_total, cur_count + added_count, now],
                )
                .map_err(|_| "usage".to_string())?;
            }

            let latest_seq: i64 = tx
                .query_row(
                    "SELECT COALESCE(MAX(seq), 0) FROM sync_deltas WHERE account_id = ?1",
                    params![acct_id],
                    |row| row.get(0),
                )
                .map_err(|_| "max_seq".to_string())?;

            tx.commit().map_err(|_| "commit".to_string())?;
            Ok(PushOutcome::Ok(PushResp {
                accepted_ids,
                latest_seq,
                account_bytes: new_total.max(0) as u64,
            }))
        })
        .await;

    match res {
        Ok(PushOutcome::Ok(resp)) => Json(resp).into_response(),
        Ok(PushOutcome::QuotaExceeded) => {
            json_error(StatusCode::INSUFFICIENT_STORAGE, "Storage quota exceeded")
        }
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    }
}

#[derive(Debug, Deserialize)]
pub struct PullQuery {
    pub cursor: Option<i64>,
    pub limit: Option<usize>,
    pub exclude_self: Option<bool>,
}

#[derive(Debug, Serialize)]
pub struct PullDeltaDto {
    pub seq: i64,
    pub device_id: String,
    pub delta_id: String,
    pub entity_type: String,
    pub entity_sync_id: String,
    pub op: String,
    pub hlc: String,
    pub nonce_b64: String,
    pub ciphertext_b64: String,
    pub created_at: i64,
}

#[derive(Debug, Serialize)]
pub struct PullResp {
    pub deltas: Vec<PullDeltaDto>,
    pub next_cursor: i64,
    pub has_more: bool,
}

pub async fn pull_deltas(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<PullQuery>,
) -> Response {
    let session = match authenticate_bearer(&state, &headers).await {
        Ok(s) => s,
        Err(r) => return r,
    };
    let cursor = q.cursor.unwrap_or(0).max(0);
    let limit = q.limit.unwrap_or(200).clamp(1, 200);
    let exclude_self = q.exclude_self.unwrap_or(false);
    let acct_id = session.account_id;
    let cur_dev = session.device_id;

    let res = state
        .db
        .exec(move |conn| {
            let mut stmt = conn
                .prepare(
                    "SELECT seq, device_id, delta_id, entity_type, entity_sync_id,
                            op, hlc, nonce, ciphertext, created_at
                     FROM sync_deltas
                     WHERE account_id = ?1 AND seq > ?2
                     ORDER BY seq ASC
                     LIMIT ?3",
                )
                .map_err(|_| "prep".to_string())?;
            let fetch_limit = (limit + 1) as i64;
            let rows = stmt
                .query_map(params![acct_id, cursor, fetch_limit], |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, String>(4)?,
                        row.get::<_, String>(5)?,
                        row.get::<_, String>(6)?,
                        row.get::<_, Vec<u8>>(7)?,
                        row.get::<_, Vec<u8>>(8)?,
                        row.get::<_, i64>(9)?,
                    ))
                })
                .map_err(|_| "query".to_string())?;

            let mut deltas = Vec::new();
            let mut next_cursor = cursor;
            let mut has_more = false;
            let mut cumulative_bytes: usize = 0;
            let mut scanned: usize = 0;

            for r in rows {
                let (seq, dev_id, delta_id, entity_type, entity_sync_id, op, hlc, nonce, ct, created_at) =
                    r.map_err(|_| "row".to_string())?;
                if scanned >= limit {
                    has_more = true;
                    break;
                }
                let est_json_bytes = ((nonce.len() + ct.len()) * 4 / 3) + 256;
                if !deltas.is_empty() && cumulative_bytes + est_json_bytes > MAX_PULL_RESPONSE_BYTES
                {
                    has_more = true;
                    break;
                }
                scanned += 1;
                next_cursor = seq;
                if exclude_self && dev_id == cur_dev {
                    continue;
                }
                cumulative_bytes += est_json_bytes;
                deltas.push(PullDeltaDto {
                    seq,
                    device_id: dev_id,
                    delta_id,
                    entity_type,
                    entity_sync_id,
                    op,
                    hlc,
                    nonce_b64: B64.encode(nonce),
                    ciphertext_b64: B64.encode(ct),
                    created_at,
                });
            }

            Ok(PullResp {
                deltas,
                next_cursor,
                has_more,
            })
        })
        .await;

    match res {
        Ok(resp) => Json(resp).into_response(),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    }
}

#[derive(Debug, Serialize)]
pub struct SyncStatusResp {
    pub latest_seq: i64,
    pub total_bytes: u64,
    pub quota_bytes: u64,
    pub delta_count: u64,
}

pub async fn sync_status(State(state): State<AppState>, headers: HeaderMap) -> Response {
    let session = match authenticate_bearer(&state, &headers).await {
        Ok(s) => s,
        Err(r) => return r,
    };
    let acct_id = session.account_id;
    let quota_bytes = state.config.max_account_bytes;

    let res = state
        .db
        .exec(move |conn| {
            let latest_seq: i64 = conn
                .query_row(
                    "SELECT COALESCE(MAX(seq), 0) FROM sync_deltas WHERE account_id = ?1",
                    params![acct_id],
                    |row| row.get(0),
                )
                .map_err(|_| "seq".to_string())?;
            let (total_bytes, delta_count): (i64, i64) = conn
                .query_row(
                    "SELECT total_bytes, delta_count FROM sync_account_usage WHERE account_id = ?1",
                    params![acct_id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(|_| "usage".to_string())?
                .unwrap_or((0, 0));
            Ok(SyncStatusResp {
                latest_seq,
                total_bytes: total_bytes.max(0) as u64,
                quota_bytes,
                delta_count: delta_count.max(0) as u64,
            })
        })
        .await;

    match res {
        Ok(resp) => Json(resp).into_response(),
        Err(_) => json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal error"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_valid_entity_type_accepts_legacy_and_future_opaque_labels() {
        assert!(is_valid_entity_type("board_card"));
        assert!(is_valid_entity_type("mastery_item"));
        assert!(is_valid_entity_type("board_assignee"));
        assert!(is_valid_entity_type("future_widget_v2"));
        assert!(is_valid_entity_type("a"));
        let max_len = "a".repeat(64);
        assert!(is_valid_entity_type(&max_len));
    }

    #[test]
    fn is_valid_entity_type_rejects_malformed_labels() {
        assert!(!is_valid_entity_type(""));
        assert!(!is_valid_entity_type("BoardCard"));
        assert!(!is_valid_entity_type("../etc"));
        assert!(!is_valid_entity_type("a b"));
        assert!(!is_valid_entity_type("1abc"));
        assert!(!is_valid_entity_type("_leading_underscore"));
        assert!(!is_valid_entity_type("kebab-case"));
        let too_long = "a".repeat(65);
        assert!(!is_valid_entity_type(&too_long));
    }
}
