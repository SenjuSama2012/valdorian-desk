use rusqlite::{OptionalExtension, params};

use super::*;

const MAX_OFFLINE_OUTBOX_ROWS: i64 = 50;
const MAX_OFFLINE_OUTBOX_PROMPT_BYTES: usize = 32 * 1024;
const MAX_OFFLINE_OUTBOX_SCOPE_ID_CHARS: usize = 128;
const MAX_OFFLINE_OUTBOX_ERROR_CHARS: usize = 240;

/// One locally queued turn waiting for an offline Hermes gateway to come back online.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct OfflineOutboxItem {
    pub id: i64,
    pub agent_id: i64,
    pub gateway_origin: String,
    pub scope_kind: String,
    pub scope_id: Option<String>,
    pub prompt: String,
    pub created_at: String,
    pub status: String,
    pub last_error: Option<String>,
}

fn normalize_gateway_origin(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Gateway endpoint is missing.".to_string());
    }
    let parsed = url::Url::parse(trimmed)
        .map_err(|_| "Gateway endpoint is not a valid URL.".to_string())?;
    let scheme = parsed.scheme().to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err("Gateway endpoint must use http or https.".to_string());
    }
    if parsed.host_str().is_none() {
        return Err("Gateway endpoint must include a host.".to_string());
    }
    let origin = parsed.origin().ascii_serialization();
    if origin == "null" || origin.is_empty() {
        return Err("Gateway endpoint origin could not be normalized.".to_string());
    }
    Ok(origin)
}

fn validate_outbox_prompt(prompt: &str) -> Result<String, String> {
    if prompt.trim().is_empty() {
        return Err("Offline outbox prompt cannot be empty.".to_string());
    }
    if prompt.len() > MAX_OFFLINE_OUTBOX_PROMPT_BYTES {
        return Err("Offline outbox prompt exceeds 32 KiB limit.".to_string());
    }
    Ok(prompt.to_string())
}

fn validate_outbox_scope(
    scope_kind: &str,
    scope_id: Option<&str>,
) -> Result<(String, Option<String>), String> {
    let kind = scope_kind.trim();
    match kind {
        "agent" => {
            if scope_id.is_some() {
                return Err("scope_id must be omitted when scope_kind is 'agent'.".to_string());
            }
            Ok(("agent".to_string(), None))
        }
        "room" | "scoped" => {
            let Some(raw_id) = scope_id else {
                return Err(format!("scope_id is required when scope_kind is '{kind}'."));
            };
            let trimmed = raw_id.trim();
            if trimmed.is_empty() {
                return Err(format!("scope_id cannot be empty when scope_kind is '{kind}'."));
            }
            if trimmed.chars().count() > MAX_OFFLINE_OUTBOX_SCOPE_ID_CHARS {
                return Err("scope_id must be 128 characters or fewer.".to_string());
            }
            if trimmed.chars().any(char::is_control) {
                return Err("scope_id cannot contain control characters.".to_string());
            }
            Ok((kind.to_string(), Some(trimmed.to_string())))
        }
        _ => Err("scope_kind must be 'agent', 'room', or 'scoped'.".to_string()),
    }
}

fn validate_outbox_status(status: &str) -> Result<&'static str, String> {
    match status.trim() {
        "queued" => Ok("queued"),
        "sending" => Ok("sending"),
        "failed" => Ok("failed"),
        _ => Err("Offline outbox status must be 'queued', 'sending', or 'failed'.".to_string()),
    }
}

fn sanitize_outbox_error(last_error: Option<&str>) -> Option<String> {
    let trimmed = last_error.map(str::trim).filter(|s| !s.is_empty())?;
    let capped: String = trimmed.chars().take(MAX_OFFLINE_OUTBOX_ERROR_CHARS).collect();
    Some(capped)
}

fn map_outbox_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<OfflineOutboxItem> {
    Ok(OfflineOutboxItem {
        id: row.get(0)?,
        agent_id: row.get(1)?,
        gateway_origin: row.get(2)?,
        scope_kind: row.get(3)?,
        scope_id: row.get(4)?,
        prompt: row.get(5)?,
        created_at: row.get(6)?,
        status: row.get(7)?,
        last_error: row.get(8)?,
    })
}

impl Store {
    fn offline_outbox_item(&self, id: i64) -> Result<OfflineOutboxItem, String> {
        self.conn
            .query_row(
                "SELECT id, agent_id, gateway_origin, scope_kind, scope_id, prompt, created_at, status, last_error
                 FROM hermes_offline_outbox
                 WHERE id = ?1",
                [id],
                map_outbox_row,
            )
            .map_err(|_| format!("No offline outbox item with id {id}"))
    }

    /// Queue a turn locally when the target agent's Hermes gateway is offline.
    /// Authoritatively resolves `agent_id` in `agents` and normalizes `agent.endpoint`.
    pub fn enqueue_offline_turn(
        &self,
        agent_id: i64,
        scope_kind: &str,
        scope_id: Option<&str>,
        prompt: &str,
    ) -> Result<OfflineOutboxItem, String> {
        let (scope_kind, scope_id) = validate_outbox_scope(scope_kind, scope_id)?;
        let prompt = validate_outbox_prompt(prompt)?;

        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|err| err.to_string())?;

        let endpoint_opt: Option<Option<String>> = tx
            .query_row(
                "SELECT endpoint FROM agents WHERE id = ?1",
                [agent_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|err| err.to_string())?;
        let Some(endpoint_raw) = endpoint_opt else {
            return Err(format!("No agent with id {agent_id}"));
        };
        let endpoint = endpoint_raw
            .as_deref()
            .ok_or_else(|| format!("Agent {agent_id} does not have a valid gateway endpoint."))?;
        let gateway_origin = normalize_gateway_origin(endpoint)?;

        let total: i64 = tx
            .query_row("SELECT COUNT(*) FROM hermes_offline_outbox", [], |row| {
                row.get(0)
            })
            .map_err(|err| err.to_string())?;
        if total >= MAX_OFFLINE_OUTBOX_ROWS {
            return Err(format!(
                "Offline outbox is full (maximum {MAX_OFFLINE_OUTBOX_ROWS} items)."
            ));
        }

        tx.execute(
            "INSERT INTO hermes_offline_outbox (
                agent_id, gateway_origin, scope_kind, scope_id, prompt, created_at, status, last_error
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'queued', NULL
             )",
            params![agent_id, gateway_origin, scope_kind, scope_id, prompt],
        )
        .map_err(|err| err.to_string())?;
        let id = tx.last_insert_rowid();
        tx.commit().map_err(|err| err.to_string())?;

        self.offline_outbox_item(id)
    }

    /// List all locally queued/sending/failed offline outbox items, oldest first.
    pub fn list_offline_outbox(&self) -> Result<Vec<OfflineOutboxItem>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, agent_id, gateway_origin, scope_kind, scope_id, prompt, created_at, status, last_error
                 FROM hermes_offline_outbox
                 ORDER BY id ASC",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([], map_outbox_row)
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Edit a non-sending outbox item's prompt. If the item was `'failed'`, re-queues it and clears `last_error`.
    pub fn update_offline_outbox_prompt(
        &self,
        id: i64,
        prompt: &str,
    ) -> Result<OfflineOutboxItem, String> {
        let prompt = validate_outbox_prompt(prompt)?;
        let changed = self
            .conn
            .execute(
                "UPDATE hermes_offline_outbox
                 SET prompt = ?1,
                     status = CASE WHEN status = 'failed' THEN 'queued' ELSE status END,
                     last_error = CASE WHEN status = 'failed' THEN NULL ELSE last_error END
                 WHERE id = ?2 AND status != 'sending'",
                params![prompt, id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            let status: Option<String> = self
                .conn
                .query_row(
                    "SELECT status FROM hermes_offline_outbox WHERE id = ?1",
                    [id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|err| err.to_string())?;
            return match status.as_deref() {
                Some("sending") => {
                    Err("Cannot edit an offline outbox item while it is sending.".to_string())
                }
                _ => Err(format!("No offline outbox item with id {id}")),
            };
        }
        self.offline_outbox_item(id)
    }

    /// Atomically claim the oldest `'queued'` item for `gateway_origin` by transitioning it to `'sending'`.
    pub fn claim_next_offline_outbox_item(
        &self,
        gateway_origin: &str,
    ) -> Result<Option<OfflineOutboxItem>, String> {
        let normalized_origin = normalize_gateway_origin(gateway_origin)?;
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|err| err.to_string())?;

        let next_id: Option<i64> = tx
            .query_row(
                "SELECT id FROM hermes_offline_outbox
                 WHERE gateway_origin = ?1 AND status = 'queued'
                 ORDER BY id ASC
                 LIMIT 1",
                [&normalized_origin],
                |row| row.get(0),
            )
            .optional()
            .map_err(|err| err.to_string())?;

        let Some(id) = next_id else {
            tx.commit().map_err(|err| err.to_string())?;
            return Ok(None);
        };

        let changed = tx
            .execute(
                "UPDATE hermes_offline_outbox
                 SET status = 'sending'
                 WHERE id = ?1 AND status = 'queued'",
                [id],
            )
            .map_err(|err| err.to_string())?;
        tx.commit().map_err(|err| err.to_string())?;

        if changed == 0 {
            return Ok(None);
        }
        self.offline_outbox_item(id).map(Some)
    }

    /// Recover any `'sending'` rows interrupted by app restart or AppLock teardown.
    pub fn recover_stale_sending_outbox_items(&self) -> Result<usize, String> {
        self.conn
            .execute(
                "UPDATE hermes_offline_outbox
                 SET status = 'failed', last_error = 'Interrupted before delivery'
                 WHERE status = 'sending'",
                [],
            )
            .map_err(|err| err.to_string())
    }

    /// Update an offline outbox item's status (`queued`, `sending`, or `failed`) and redacted `last_error`.
    pub fn update_offline_outbox_status(
        &self,
        id: i64,
        status: &str,
        last_error: Option<&str>,
    ) -> Result<OfflineOutboxItem, String> {
        let status = validate_outbox_status(status)?;
        let last_error = sanitize_outbox_error(last_error);
        let changed = self
            .conn
            .execute(
                "UPDATE hermes_offline_outbox
                 SET status = ?1, last_error = ?2
                 WHERE id = ?3 AND status IN ('queued', 'sending', 'failed')",
                params![status, last_error, id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No offline outbox item with id {id}"));
        }
        self.offline_outbox_item(id)
    }

    /// Delete an offline outbox item if it is not currently `'sending'`.
    pub fn delete_offline_outbox_item(&self, id: i64) -> Result<bool, String> {
        let changed = self
            .conn
            .execute(
                "DELETE FROM hermes_offline_outbox WHERE id = ?1 AND status != 'sending'",
                [id],
            )
            .map_err(|err| err.to_string())?;
        Ok(changed > 0)
    }
}
