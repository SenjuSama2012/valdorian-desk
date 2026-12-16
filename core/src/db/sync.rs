use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use super::Store;
use super::cards::validate_forgejo_ref;
use super::sync_codec::{
    BoardAssigneePayload, BoardCardEventPayload, BoardCardPayload, BoardColumnPayload,
    BoardGroupPayload, BoardPayload, BoardTemplatePayload, BookPayload,
    CANONICAL_FOCUS_SITTING_SYNC_ID, CalendarEventPayload, CardDiabloLinePayload,
    DecodePayloadError, DraftPayload, EntityType, FocusLinePayload, FocusSittingPayload,
    HighlightPayload, MAX_BOARD_ASSIGNEES, MasteryItemPayload, NotePayload, SyncCodec, SyncOp,
    SyncPayload, derive_conflict_sync_id, is_valid_source_url, normalize_assignee_key,
    normalize_assignee_kind, normalize_assignees, normalize_cadence, normalize_card_type,
    normalize_focus_sitting_sync_id, normalize_mirror_fields, normalize_template_input,
    select_sync_meta, soft_delete_sync_meta, stamp_sync_meta, validate_mastery_payload,
};

pub const SYNCED_TABLES: &[&str] = &[
    "board_groups",
    "board_templates",
    "board_assignees",
    "boards",
    "board_columns",
    "board_cards",
    "board_card_events",
    "card_diablo_lines",
    "calendar_events",
    "focus_sittings",
    "focus_lines",
    "drafts",
    "books",
    "notes",
    "highlights",
    "mastery_items",
];

pub const MAX_DEFERRED_DELTAS: i64 = 500;
const MAX_DEFERRED_DRAIN_PASSES: usize = 5;
const HLC_MAX_FUTURE_DRIFT_MS: u64 = 300_000; // 5 minutes

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SyncCursorState {
    pub last_pulled_seq: i64,
    pub last_synced_at: Option<String>,
    pub initial_backfill: bool,
    pub last_hlc: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OutboxDelta {
    pub delta_id: String,
    pub topo_tier: i64,
    pub entity_type: String,
    pub entity_sync_id: String,
    pub op: String,
    pub hlc: String,
    pub base_hlc: Option<String>,
    pub payload_json: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DecryptedRemoteDelta {
    pub delta_id: String,
    pub entity_type: String,
    pub entity_sync_id: String,
    pub op: String,
    pub hlc: String,
    pub base_hlc: Option<String>,
    pub device_name: String,
    pub payload: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SyncQuarantineRecord {
    pub seq: i64,
    pub entity_type: String,
    pub entity_sync_id: String,
    pub field_path: String,
    pub quarantined_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ApplyOutcome {
    Applied,
    IgnoredOlder,
    ConflictCopyCreated,
    DeferredMissingParent,
    Quarantined { field_path: String },
}

fn now_wall_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn utc_now_rfc3339(conn: &Connection) -> String {
    conn.query_row(
        "SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
        [],
        |r| r.get::<_, String>(0),
    )
    .unwrap_or_else(|_| "1970-01-01T00:00:00.000Z".to_string())
}

fn non_empty_ts(candidate: Option<&str>, fallback: &str) -> String {
    match candidate.map(str::trim) {
        Some(s) if !s.is_empty() => s.to_string(),
        _ => fallback.to_string(),
    }
}

/// Generates a strictly monotonic HLC `format!("{wall_ms:013}:{counter:06}:{device_id}")`.
pub fn next_hlc(prev_hlc: &str, device_id: &str) -> String {
    let now_ms = now_wall_ms();
    let (prev_ms, prev_ctr) = parse_hlc_prefix(prev_hlc).unwrap_or((0, 0));
    let (wall_ms, counter) = if now_ms > prev_ms {
        (now_ms, 0u32)
    } else {
        (prev_ms, prev_ctr.saturating_add(1).min(999_999))
    };
    format!("{wall_ms:013}:{counter:06}:{device_id}")
}

fn parse_hlc_prefix(hlc: &str) -> Option<(u64, u32)> {
    let mut parts = hlc.split(':');
    let ms = parts.next()?.parse::<u64>().ok()?;
    let ctr = parts.next()?.parse::<u32>().ok()?;
    Some((ms, ctr))
}

/// Clamps incoming remote HLC wall_ms > 5 minutes ahead of local wall clock to `local + 300_000`.
pub fn clamp_remote_hlc(remote_hlc: &str) -> String {
    let max_ms = now_wall_ms().saturating_add(HLC_MAX_FUTURE_DRIFT_MS);
    let mut parts = remote_hlc.splitn(3, ':');
    let (Some(ms_s), Some(ctr_s), Some(dev)) = (parts.next(), parts.next(), parts.next()) else {
        return remote_hlc.to_string();
    };
    let Ok(ms) = ms_s.parse::<u64>() else {
        return remote_hlc.to_string();
    };
    if ms > max_ms {
        format!("{max_ms:013}:{ctr_s}:{dev}")
    } else {
        remote_hlc.to_string()
    }
}

fn sanitize_device_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| {
            !c.is_control()
                && !matches!(
                    c,
                    '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}' | '\u{200E}' | '\u{200F}'
                )
        })
        .take(64)
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "Another Device".to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn topo_tier_for_entity(entity_type: &str) -> i64 {
    EntityType::from_str(entity_type)
        .map(EntityType::topo_tier)
        .unwrap_or(5)
}

fn insert_outbox_conn(
    conn: &Connection,
    entity_type: EntityType,
    entity_sync_id: &str,
    op: SyncOp,
    hlc: &str,
    base_hlc: Option<&str>,
    payload_json: Option<&str>,
) -> Result<(), String> {
    let delta_id = Uuid::new_v4().to_string();
    let tier = entity_type.topo_tier();
    conn.execute(
        "INSERT INTO sync_outbox (delta_id, topo_tier, entity_type, entity_sync_id, op, hlc, base_hlc, payload_json, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
        params![
            delta_id,
            tier,
            entity_type.as_str(),
            entity_sync_id,
            op.as_str(),
            hlc,
            base_hlc,
            payload_json
        ],
    )
    .map_err(|_| "Failed to enqueue sync delta".to_string())?;
    Ok(())
}

impl Store {
    /// Symlink-safe atomic `0o600` online SQLite backup (`PRAGMA journal_mode = OFF`, close, `sync_all`, `rename`).
    pub fn backup_snapshot(&self, dest: &Path) -> Result<(), String> {
        let raw_parent = match dest.parent() {
            Some(p) if !p.as_os_str().is_empty() => p,
            _ => Path::new("."),
        };
        let canonical_parent = fs::canonicalize(raw_parent)
            .map_err(|_| "Backup destination parent directory does not exist".to_string())?;
        let file_name = dest
            .file_name()
            .ok_or_else(|| "Invalid backup filename".to_string())?;
        let resolved_dest = canonical_parent.join(file_name);

        if let Ok(meta) = fs::symlink_metadata(&resolved_dest) {
            if meta.file_type().is_symlink() {
                return Err("Backup destination must not be a symlink".to_string());
            }
            if meta.file_type().is_dir() {
                return Err("Backup destination must not be a directory".to_string());
            }
        }

        let suffix = Uuid::new_v4().simple().to_string();
        let tmp_path: PathBuf = canonical_parent.join(format!(".focus-backup-{suffix}.tmp"));
        {
            let mut opts = OpenOptions::new();
            opts.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }
            let _ = opts
                .open(&tmp_path)
                .map_err(|_| "Failed to create temporary backup file".to_string())?;
        }

        let res = (|| -> Result<(), String> {
            let mut dst_conn = Connection::open(&tmp_path)
                .map_err(|_| "Failed to open temporary backup database".to_string())?;
            dst_conn
                .execute_batch("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;")
                .map_err(|_| "Failed to configure backup pragmas".to_string())?;
            {
                let backup = rusqlite::backup::Backup::new(&self.conn, &mut dst_conn)
                    .map_err(|_| "Failed to initialize SQLite backup".to_string())?;
                backup
                    .run_to_completion(100, Duration::from_millis(5), None)
                    .map_err(|_| "SQLite backup failed".to_string())?;
            }
            drop(dst_conn);

            let file = OpenOptions::new()
                .read(true)
                .open(&tmp_path)
                .map_err(|_| "Failed to open backup file for sync".to_string())?;
            file.sync_all()
                .map_err(|_| "Failed to flush backup file".to_string())?;
            drop(file);

            fs::rename(&tmp_path, &resolved_dest)
                .map_err(|_| "Failed to finalize backup file".to_string())?;
            Ok(())
        })();

        if res.is_err() {
            let _ = fs::remove_file(&tmp_path);
        }
        res
    }

    pub fn get_sync_cursor(&self) -> Result<SyncCursorState, String> {
        let row = self
            .conn
            .query_row(
                "SELECT last_pulled_seq, last_synced_at, initial_backfill, last_hlc
                 FROM sync_cursor_state WHERE id = 1",
                [],
                |row| {
                    Ok(SyncCursorState {
                        last_pulled_seq: row.get(0)?,
                        last_synced_at: row.get(1)?,
                        initial_backfill: row.get::<_, i64>(2)? != 0,
                        last_hlc: row.get(3)?,
                    })
                },
            )
            .optional()
            .map_err(|_| "Failed to read sync cursor".to_string())?;
        Ok(row.unwrap_or(SyncCursorState {
            last_pulled_seq: 0,
            last_synced_at: None,
            initial_backfill: false,
            last_hlc: String::new(),
        }))
    }

    pub fn set_sync_cursor(
        &self,
        last_pulled_seq: i64,
        last_synced_at: &str,
        last_hlc: &str,
    ) -> Result<(), String> {
        // Insert `initial_backfill = 0` on first row creation; only `backfill_sync_ids` sets it to 1.
        self.conn
            .execute(
                "INSERT INTO sync_cursor_state (id, last_pulled_seq, last_synced_at, initial_backfill, last_hlc)
                 VALUES (1, ?1, ?2, 0, ?3)
                 ON CONFLICT(id) DO UPDATE SET
                    last_pulled_seq = excluded.last_pulled_seq,
                    last_synced_at = excluded.last_synced_at,
                    last_hlc = CASE WHEN excluded.last_hlc != '' THEN excluded.last_hlc ELSE sync_cursor_state.last_hlc END",
                params![last_pulled_seq, last_synced_at, last_hlc],
            )
            .map_err(|_| "Failed to save sync cursor".to_string())?;
        Ok(())
    }

    pub fn clear_sync_state(&self) -> Result<(), String> {
        let _ = self.conn.execute("DELETE FROM sync_cursor_state", []);
        let _ = self.conn.execute("DELETE FROM sync_outbox", []);
        let _ = self.conn.execute("DELETE FROM sync_deferred", []);
        let _ = self.conn.execute("DELETE FROM sync_quarantine", []);
        Ok(())
    }

    pub fn record_sync_quarantine(
        &self,
        seq: i64,
        entity_type: &str,
        entity_sync_id: &str,
        field_path: &str,
    ) -> Result<(), String> {
        let clean_field_path: String = field_path
            .trim()
            .chars()
            .filter(|c| !c.is_control())
            .take(128)
            .collect();
        let safe_field_path = if clean_field_path.is_empty() {
            "<unknown>"
        } else {
            clean_field_path.as_str()
        };
        self.conn
            .execute(
                "INSERT OR REPLACE INTO sync_quarantine (seq, entity_type, entity_sync_id, field_path, quarantined_at)
                 VALUES (?1, ?2, ?3, ?4, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![seq, entity_type, entity_sync_id, safe_field_path],
            )
            .map_err(|_| "Failed to record quarantined sync delta".to_string())?;
        Ok(())
    }

    pub fn clear_sync_quarantine_for_entity(&self, entity_sync_id: &str) -> Result<(), String> {
        self.conn
            .execute(
                "DELETE FROM sync_quarantine WHERE entity_sync_id = ?1",
                params![entity_sync_id],
            )
            .map_err(|_| "Failed to clear sync quarantine record".to_string())?;
        Ok(())
    }

    /// Best-effort non-blocking passive SQLite WAL checkpoint (`PRAGMA wal_checkpoint(PASSIVE)`).
    pub fn checkpoint_wal_passive(&self) -> Result<(), String> {
        self.conn
            .execute_batch("PRAGMA wal_checkpoint(PASSIVE);")
            .map_err(|_| "Failed to run passive WAL checkpoint".to_string())?;
        Ok(())
    }

    pub fn list_sync_quarantine(&self) -> Result<Vec<SyncQuarantineRecord>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT seq, entity_type, entity_sync_id, field_path, quarantined_at
                 FROM sync_quarantine
                 ORDER BY seq ASC, entity_sync_id ASC",
            )
            .map_err(|_| "Failed to prepare sync quarantine query".to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(SyncQuarantineRecord {
                    seq: row.get(0)?,
                    entity_type: row.get(1)?,
                    entity_sync_id: row.get(2)?,
                    field_path: row.get(3)?,
                    quarantined_at: row.get(4)?,
                })
            })
            .map_err(|_| "Failed to list sync quarantine".to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|_| "Failed to decode sync quarantine row".to_string())?);
        }
        Ok(out)
    }

    pub fn count_outbox(&self) -> Result<usize, String> {
        let count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM sync_outbox", [], |row| row.get(0))
            .map_err(|_| "Failed to count sync outbox".to_string())?;
        Ok(count.max(0) as usize)
    }

    pub fn list_outbox_batch(&self, limit: usize) -> Result<Vec<OutboxDelta>, String> {
        let cap = limit.clamp(1, 200) as i64;
        let mut stmt = self
            .conn
            .prepare(
                "SELECT delta_id, topo_tier, entity_type, entity_sync_id, op, hlc, base_hlc, payload_json, created_at
                 FROM sync_outbox
                 ORDER BY
                    CASE WHEN op = 'upsert' THEN 0 ELSE 1 END ASC,
                    CASE WHEN op = 'upsert' THEN topo_tier ELSE -topo_tier END ASC,
                    created_at ASC
                 LIMIT ?1",
            )
            .map_err(|_| "Failed to prepare outbox query".to_string())?;
        let rows = stmt
            .query_map(params![cap], |row| {
                let raw_op: String = row.get(4)?;
                let normalized_op = SyncOp::from_legacy_str(&raw_op)
                    .map(|op| op.as_str().to_string())
                    .unwrap_or(raw_op);
                Ok(OutboxDelta {
                    delta_id: row.get(0)?,
                    topo_tier: row.get(1)?,
                    entity_type: row.get(2)?,
                    entity_sync_id: row.get(3)?,
                    op: normalized_op,
                    hlc: row.get(5)?,
                    base_hlc: row.get(6)?,
                    payload_json: row.get(7)?,
                    created_at: row.get(8)?,
                })
            })
            .map_err(|_| "Failed to list outbox batch".to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|_| "Failed to decode outbox row".to_string())?);
        }
        Ok(out)
    }

    pub fn list_outbox_batch_excluding(
        &self,
        limit: usize,
        excluded_types: &[String],
    ) -> Result<Vec<OutboxDelta>, String> {
        if excluded_types.is_empty() {
            return self.list_outbox_batch(limit);
        }
        if excluded_types.len() > 64 {
            return Err("Too many excluded entity types".to_string());
        }
        let cap = limit.clamp(1, 200) as i64;
        let placeholders = (1..=excluded_types.len())
            .map(|i| format!("?{i}"))
            .collect::<Vec<_>>()
            .join(", ");
        let limit_idx = excluded_types.len() + 1;
        let sql = format!(
            "SELECT delta_id, topo_tier, entity_type, entity_sync_id, op, hlc, base_hlc, payload_json, created_at
             FROM sync_outbox
             WHERE entity_type NOT IN ({placeholders})
             ORDER BY
                CASE WHEN op = 'upsert' THEN 0 ELSE 1 END ASC,
                CASE WHEN op = 'upsert' THEN topo_tier ELSE -topo_tier END ASC,
                created_at ASC
             LIMIT ?{limit_idx}"
        );
        let mut stmt = self
            .conn
            .prepare(&sql)
            .map_err(|_| "Failed to prepare filtered outbox query".to_string())?;
        let mut bind_params: Vec<&dyn rusqlite::ToSql> =
            Vec::with_capacity(excluded_types.len() + 1);
        for ty in excluded_types {
            bind_params.push(ty);
        }
        bind_params.push(&cap);
        let rows = stmt
            .query_map(bind_params.as_slice(), |row| {
                let raw_op: String = row.get(4)?;
                let normalized_op = SyncOp::from_legacy_str(&raw_op)
                    .map(|op| op.as_str().to_string())
                    .unwrap_or(raw_op);
                Ok(OutboxDelta {
                    delta_id: row.get(0)?,
                    topo_tier: row.get(1)?,
                    entity_type: row.get(2)?,
                    entity_sync_id: row.get(3)?,
                    op: normalized_op,
                    hlc: row.get(5)?,
                    base_hlc: row.get(6)?,
                    payload_json: row.get(7)?,
                    created_at: row.get(8)?,
                })
            })
            .map_err(|_| "Failed to list filtered outbox batch".to_string())?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|_| "Failed to decode outbox row".to_string())?);
        }
        Ok(out)
    }

    pub fn ack_outbox_deltas(&self, delta_ids: &[String]) -> Result<(), String> {
        for id in delta_ids {
            self.conn
                .execute("DELETE FROM sync_outbox WHERE delta_id = ?1", params![id])
                .map_err(|_| "Failed to acknowledge outbox delta".to_string())?;
        }
        Ok(())
    }

    /// Assigns deterministic `sync_id`s to seeded defaults & `focus_sittings`, UUIDs to user rows,
    /// enqueues all 13 synced tables into `sync_outbox` via `SyncCodec::encode_row` inside a single
    /// SQLite transaction, and flips `initial_backfill = 1`.
    pub fn backfill_sync_ids(&self, device_id: &str, enqueue_seeded: bool) -> Result<usize, String> {
        let mut cursor = self.get_sync_cursor()?;
        let mut enqueued = 0usize;

        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|_| "Failed to begin backfill transaction".to_string())?;

        for entity_type in EntityType::ALL {
            enqueued += Self::backfill_entity_tx(
                &tx,
                entity_type,
                device_id,
                enqueue_seeded,
                &mut cursor.last_hlc,
            )?;
        }

        tx.execute(
            "INSERT INTO sync_cursor_state (id, last_pulled_seq, last_synced_at, initial_backfill, last_hlc)
             VALUES (1, ?1, ?2, 1, ?3)
             ON CONFLICT(id) DO UPDATE SET initial_backfill = 1, last_hlc = excluded.last_hlc",
            params![cursor.last_pulled_seq, cursor.last_synced_at, cursor.last_hlc],
        )
        .map_err(|_| "Failed to mark initial_backfill".to_string())?;

        tx.commit()
            .map_err(|_| "Failed to commit backfill transaction".to_string())?;
        Ok(enqueued)
    }

    fn backfill_entity_tx(
        tx: &Connection,
        entity_type: EntityType,
        device_id: &str,
        enqueue_seeded: bool,
        last_hlc: &mut String,
    ) -> Result<usize, String> {
        let mut enqueued = 0usize;

        match entity_type {
            EntityType::BoardGroup => {
                let mut stmt = tx
                    .prepare(
                        "SELECT id, name, sync_id FROM board_groups WHERE deleted_at IS NULL ORDER BY id ASC",
                    )
                    .map_err(|_| "Failed to query board_groups for backfill".to_string())?;
                let rows: Vec<(i64, String, Option<String>)> = stmt
                    .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                    .map_err(|_| "Failed to scan board_groups for backfill".to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|_| "Failed to decode board_groups for backfill".to_string())?;
                drop(stmt);
                for (id, name, existing_sid) in rows {
                    let is_seed = id == 1 && name == "General";
                    let sid = match existing_sid {
                        Some(s) => s,
                        None if is_seed => {
                            let taken: Option<i64> = tx
                                .query_row(
                                    "SELECT id FROM board_groups WHERE sync_id = 'seed:board-group:general'",
                                    [],
                                    |r| r.get(0),
                                )
                                .optional()
                                .map_err(|_| "Failed to check seed board_group sync_id".to_string())?;
                            if taken.is_some() {
                                Uuid::new_v4().to_string()
                            } else {
                                "seed:board-group:general".to_string()
                            }
                        }
                        None => Uuid::new_v4().to_string(),
                    };
                    let hlc = next_hlc(last_hlc, device_id);
                    *last_hlc = hlc.clone();
                    tx.execute(
                        "UPDATE board_groups SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                        params![sid, hlc, id],
                    )
                    .map_err(|_| "Failed to stamp board_group sync_id".to_string())?;
                    if enqueue_seeded || !is_seed {
                        if let Some(payload) = SyncCodec::encode_row(tx, EntityType::BoardGroup, id)? {
                            let json = SyncCodec::to_json_string(&payload)?;
                            insert_outbox_conn(tx, EntityType::BoardGroup, &sid, SyncOp::Upsert, &hlc, None, Some(&json))?;
                            enqueued += 1;
                        }
                    }
                }
            }

            EntityType::Board => {
                let mut stmt = tx
                    .prepare(
                        "SELECT b.id, b.name, b.sync_id
                         FROM boards b
                         LEFT JOIN board_groups bg ON bg.id = b.group_id
                         WHERE b.deleted_at IS NULL AND (bg.id IS NULL OR bg.deleted_at IS NULL)
                         ORDER BY b.id ASC",
                    )
                    .map_err(|_| "Failed to query boards for backfill".to_string())?;
                let rows: Vec<(i64, String, Option<String>)> = stmt
                    .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                    .map_err(|_| "Failed to scan boards for backfill".to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|_| "Failed to decode boards for backfill".to_string())?;
                drop(stmt);
                for (id, name, existing_sid) in rows {
                    let is_seed = id == 1 && name == "Board";
                    let sid = match existing_sid {
                        Some(s) => s,
                        None if is_seed => {
                            let taken: Option<i64> = tx
                                .query_row(
                                    "SELECT id FROM boards WHERE sync_id = 'seed:board:default'",
                                    [],
                                    |r| r.get(0),
                                )
                                .optional()
                                .map_err(|_| "Failed to check seed board sync_id".to_string())?;
                            if taken.is_some() {
                                Uuid::new_v4().to_string()
                            } else {
                                "seed:board:default".to_string()
                            }
                        }
                        None => Uuid::new_v4().to_string(),
                    };
                    let hlc = next_hlc(last_hlc, device_id);
                    *last_hlc = hlc.clone();
                    tx.execute(
                        "UPDATE boards SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                        params![sid, hlc, id],
                    )
                    .map_err(|_| "Failed to stamp board sync_id".to_string())?;
                    if enqueue_seeded || !is_seed {
                        if let Some(payload) = SyncCodec::encode_row(tx, EntityType::Board, id)? {
                            let json = SyncCodec::to_json_string(&payload)?;
                            insert_outbox_conn(tx, EntityType::Board, &sid, SyncOp::Upsert, &hlc, None, Some(&json))?;
                            enqueued += 1;
                        }
                    }
                }
            }

            EntityType::BoardColumn => {
                let mut stmt = tx
                    .prepare(
                        "SELECT c.id, c.name, c.sync_id, b.sync_id
                         FROM board_columns c
                         JOIN boards b ON b.id = c.board_id
                         WHERE c.deleted_at IS NULL AND b.deleted_at IS NULL
                         ORDER BY c.id ASC",
                    )
                    .map_err(|_| "Failed to query board_columns for backfill".to_string())?;
                let rows: Vec<(i64, String, Option<String>, Option<String>)> = stmt
                    .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
                    .map_err(|_| "Failed to scan board_columns for backfill".to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|_| "Failed to decode board_columns for backfill".to_string())?;
                drop(stmt);
                for (id, name, existing_sid, board_sid_opt) in rows {
                    let Some(board_sid) = board_sid_opt else {
                        continue;
                    };
                    let seed_slug = if board_sid == "seed:board:default" {
                        match name.as_str() {
                            "Today" => Some("today"),
                            "Week" => Some("week"),
                            "Routines" => Some("routines"),
                            _ => None,
                        }
                    } else {
                        None
                    };
                    let sid = match existing_sid {
                        Some(s) => s,
                        None => match seed_slug {
                            Some(slug) => {
                                let candidate = format!("seed:col:{slug}");
                                let taken: Option<i64> = tx
                                    .query_row(
                                        "SELECT id FROM board_columns WHERE sync_id = ?1",
                                        params![candidate],
                                        |r| r.get(0),
                                    )
                                    .optional()
                                    .map_err(|_| "Failed to check seed board_column sync_id".to_string())?;
                                if taken.is_some() {
                                    Uuid::new_v4().to_string()
                                } else {
                                    candidate
                                }
                            }
                            None => Uuid::new_v4().to_string(),
                        },
                    };
                    let hlc = next_hlc(last_hlc, device_id);
                    *last_hlc = hlc.clone();
                    tx.execute(
                        "UPDATE board_columns SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                        params![sid, hlc, id],
                    )
                    .map_err(|_| "Failed to stamp board_column sync_id".to_string())?;
                    if enqueue_seeded || seed_slug.is_none() {
                        if let Some(payload) = SyncCodec::encode_row(tx, EntityType::BoardColumn, id)? {
                            let json = SyncCodec::to_json_string(&payload)?;
                            insert_outbox_conn(tx, EntityType::BoardColumn, &sid, SyncOp::Upsert, &hlc, None, Some(&json))?;
                            enqueued += 1;
                        }
                    }
                }
            }

            EntityType::FocusSitting => {
                let exists: Option<i64> = tx
                    .query_row(
                        "SELECT id FROM focus_sittings WHERE id = 1 AND deleted_at IS NULL",
                        [],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|_| "Failed to query focus_sittings for backfill".to_string())?;
                if let Some(id) = exists {
                    let hlc = next_hlc(last_hlc, device_id);
                    *last_hlc = hlc.clone();
                    tx.execute(
                        "UPDATE focus_sittings SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                        params![CANONICAL_FOCUS_SITTING_SYNC_ID, hlc, id],
                    )
                    .map_err(|_| "Failed to stamp focus_sitting sync_id".to_string())?;
                    if let Some(payload) = SyncCodec::encode_row(tx, EntityType::FocusSitting, id)? {
                        let json = SyncCodec::to_json_string(&payload)?;
                        insert_outbox_conn(
                            tx,
                            EntityType::FocusSitting,
                            CANONICAL_FOCUS_SITTING_SYNC_ID,
                            SyncOp::Upsert,
                            &hlc,
                            None,
                            Some(&json),
                        )?;
                        enqueued += 1;
                    }
                }
            }

            _ => {
                let select_sql = match entity_type {
                    EntityType::BoardTemplate => {
                        "SELECT id, sync_id FROM board_templates WHERE deleted_at IS NULL ORDER BY id ASC"
                    }
                    EntityType::BoardAssignee => {
                        "SELECT id, sync_id FROM board_assignees WHERE deleted_at IS NULL ORDER BY id ASC"
                    }
                    EntityType::BoardCard => {
                        "SELECT k.id, k.sync_id
                         FROM board_cards k
                         JOIN boards b ON b.id = k.board_id
                         JOIN board_columns c ON c.id = k.column_id
                         WHERE k.deleted_at IS NULL AND b.deleted_at IS NULL AND c.deleted_at IS NULL
                         ORDER BY k.id ASC"
                    }
                    EntityType::BoardCardEvent => {
                        "SELECT e.id, e.sync_id
                         FROM board_card_events e
                         JOIN board_cards k ON k.id = e.card_id
                         JOIN boards b ON b.id = k.board_id
                         WHERE e.deleted_at IS NULL AND k.deleted_at IS NULL AND b.deleted_at IS NULL
                         ORDER BY e.id ASC"
                    }
                    EntityType::CardDiabloLine => {
                        "SELECT l.id, l.sync_id
                         FROM card_diablo_lines l
                         JOIN board_cards k ON k.id = l.card_id
                         JOIN boards b ON b.id = k.board_id
                         WHERE l.deleted_at IS NULL AND k.deleted_at IS NULL AND b.deleted_at IS NULL
                         ORDER BY l.id ASC"
                    }
                    EntityType::CalendarEvent => {
                        "SELECT id, sync_id FROM calendar_events WHERE deleted_at IS NULL ORDER BY id ASC"
                    }
                    EntityType::FocusLine => {
                        "SELECT id, sync_id FROM focus_lines WHERE deleted_at IS NULL ORDER BY id ASC"
                    }
                    EntityType::Draft => {
                        "SELECT id, sync_id FROM drafts WHERE deleted_at IS NULL ORDER BY id ASC"
                    }
                    EntityType::Book => {
                        "SELECT id, sync_id FROM books WHERE deleted_at IS NULL ORDER BY id ASC"
                    }
                    EntityType::Note => {
                        "SELECT n.id, n.sync_id
                         FROM notes n
                         JOIN books b ON b.id = n.book_id
                         WHERE n.deleted_at IS NULL AND b.deleted_at IS NULL
                         ORDER BY n.id ASC"
                    }
                    EntityType::Highlight => {
                        "SELECT h.id, h.sync_id
                         FROM highlights h
                         JOIN books b ON b.id = h.book_id
                         WHERE h.deleted_at IS NULL AND b.deleted_at IS NULL
                         ORDER BY h.id ASC"
                    }
                    EntityType::MasteryItem => {
                        "SELECT id, sync_id FROM mastery_items WHERE deleted_at IS NULL ORDER BY id ASC"
                    }
                    EntityType::BoardGroup
                    | EntityType::Board
                    | EntityType::BoardColumn
                    | EntityType::FocusSitting => unreachable!(),
                };
                let update_sql = match entity_type {
                    EntityType::BoardTemplate => {
                        "UPDATE board_templates SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
                    }
                    EntityType::BoardAssignee => {
                        "UPDATE board_assignees SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
                    }
                    EntityType::BoardCard => {
                        "UPDATE board_cards SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
                    }
                    EntityType::BoardCardEvent => {
                        "UPDATE board_card_events SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
                    }
                    EntityType::CardDiabloLine => {
                        "UPDATE card_diablo_lines SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
                    }
                    EntityType::CalendarEvent => {
                        "UPDATE calendar_events SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
                    }
                    EntityType::FocusLine => {
                        "UPDATE focus_lines SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
                    }
                    EntityType::Draft => {
                        "UPDATE drafts SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
                    }
                    EntityType::Book => {
                        "UPDATE books SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
                    }
                    EntityType::Note => {
                        "UPDATE notes SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
                    }
                    EntityType::Highlight => {
                        "UPDATE highlights SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
                    }
                    EntityType::MasteryItem => {
                        "UPDATE mastery_items SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
                    }
                    EntityType::BoardGroup
                    | EntityType::Board
                    | EntityType::BoardColumn
                    | EntityType::FocusSitting => unreachable!(),
                };

                let mut stmt = tx
                    .prepare(select_sql)
                    .map_err(|_| "Failed to query rows for backfill".to_string())?;
                let rows: Vec<(i64, Option<String>)> = stmt
                    .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
                    .map_err(|_| "Failed to scan rows for backfill".to_string())?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|_| "Failed to decode rows for backfill".to_string())?;
                drop(stmt);

                for (id, existing_sid) in rows {
                    let sid = existing_sid.unwrap_or_else(|| Uuid::new_v4().to_string());
                    let hlc = next_hlc(last_hlc, device_id);
                    *last_hlc = hlc.clone();
                    tx.execute(update_sql, params![sid, hlc, id])
                        .map_err(|_| "Failed to stamp row sync_id".to_string())?;
                    if let Some(payload) = SyncCodec::encode_row(tx, entity_type, id)? {
                        let json = SyncCodec::to_json_string(&payload)?;
                        insert_outbox_conn(
                            tx,
                            entity_type,
                            &sid,
                            SyncOp::Upsert,
                            &hlc,
                            None,
                            Some(&json),
                        )?;
                        enqueued += 1;
                    }
                }
            }
        }

        Ok(enqueued)
    }

    /// Applies one authenticated, decrypted remote delta via static Rust `match` dispatch (zero dynamic SQL).
    pub fn apply_remote_delta(&self, delta: &DecryptedRemoteDelta) -> Result<ApplyOutcome, String> {
        let effective_hlc = clamp_remote_hlc(&delta.hlc);
        let outcome = self.apply_single_delta(delta, &effective_hlc)?;
        if matches!(outcome, ApplyOutcome::Applied | ApplyOutcome::ConflictCopyCreated) {
            self.clear_sync_quarantine_for_entity(&delta.entity_sync_id)?;
            self.drain_deferred_deltas()?;
        }
        Ok(outcome)
    }

    fn defer_delta(&self, delta: &DecryptedRemoteDelta) -> Result<(), String> {
        let payload_str = delta.payload.as_ref().map(|v| v.to_string());
        let normalized_op = SyncOp::from_legacy_str(&delta.op)
            .map(SyncOp::as_str)
            .unwrap_or(delta.op.as_str());
        self.conn
            .execute(
                "INSERT OR REPLACE INTO sync_deferred (delta_id, entity_type, entity_sync_id, op, hlc, base_hlc, device_name, payload_json, deferred_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![
                    delta.delta_id,
                    delta.entity_type,
                    delta.entity_sync_id,
                    normalized_op,
                    delta.hlc,
                    delta.base_hlc,
                    delta.device_name,
                    payload_str
                ],
            )
            .map_err(|_| "Failed to defer sync delta".to_string())?;
        let _ = self.conn.execute(
            "DELETE FROM sync_deferred WHERE delta_id NOT IN (SELECT delta_id FROM sync_deferred ORDER BY deferred_at DESC LIMIT ?1)",
            params![MAX_DEFERRED_DELTAS],
        );
        Ok(())
    }

    fn drain_deferred_deltas(&self) -> Result<(), String> {
        for _pass in 0..MAX_DEFERRED_DRAIN_PASSES {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT delta_id, entity_type, entity_sync_id, op, hlc, base_hlc, device_name, payload_json, deferred_at
                     FROM sync_deferred
                     ORDER BY deferred_at ASC
                     LIMIT ?1",
                )
                .map_err(|_| "Failed to read deferred deltas".to_string())?;
            let mut items: Vec<(String, DecryptedRemoteDelta)> = stmt
                .query_map(params![MAX_DEFERRED_DELTAS], |r| {
                    let payload_str: Option<String> = r.get(7)?;
                    let payload = payload_str.and_then(|s| serde_json::from_str(&s).ok());
                    let raw_op: String = r.get(3)?;
                    let normalized_op = SyncOp::from_legacy_str(&raw_op)
                        .map(|o| o.as_str().to_string())
                        .unwrap_or(raw_op);
                    let deferred_at: String = r.get(8)?;
                    Ok((
                        deferred_at,
                        DecryptedRemoteDelta {
                            delta_id: r.get(0)?,
                            entity_type: r.get(1)?,
                            entity_sync_id: r.get(2)?,
                            op: normalized_op,
                            hlc: r.get(4)?,
                            base_hlc: r.get(5)?,
                            device_name: r.get(6)?,
                            payload,
                        },
                    ))
                })
                .map_err(|_| "Failed to scan deferred deltas".to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);

            if items.is_empty() {
                break;
            }

            // Sort in topological parent-first order, preserving deferred_at order within the same tier.
            items.sort_by(|(ts_a, a), (ts_b, b)| {
                topo_tier_for_entity(&a.entity_type)
                    .cmp(&topo_tier_for_entity(&b.entity_type))
                    .then_with(|| ts_a.cmp(ts_b))
            });

            let mut progressed = false;
            for (_ts, item) in items {
                let eff = clamp_remote_hlc(&item.hlc);
                if let Ok(outcome) = self.apply_single_delta(&item, &eff) {
                    if outcome != ApplyOutcome::DeferredMissingParent {
                        if matches!(
                            outcome,
                            ApplyOutcome::Applied | ApplyOutcome::ConflictCopyCreated
                        ) {
                            let _ = self.clear_sync_quarantine_for_entity(&item.entity_sync_id);
                        }
                        let _ = self.conn.execute(
                            "DELETE FROM sync_deferred WHERE delta_id = ?1",
                            params![item.delta_id],
                        );
                        progressed = true;
                    }
                }
            }
            if !progressed {
                break;
            }
        }
        Ok(())
    }

    /// Runs a final fixed-point drain after pull completion and falls back any remaining
    /// `focus_sitting` deltas referencing a permanently missing `pinned_card_sync_id` to
    /// `pinned_card_id = NULL` so they never remain stuck in `sync_deferred`.
    pub fn finalize_deferred_deltas(&self) -> Result<usize, String> {
        self.drain_deferred_deltas()?;
        let mut stmt = self
            .conn
            .prepare(
                "SELECT delta_id, entity_type, entity_sync_id, op, hlc, base_hlc, device_name, payload_json
                 FROM sync_deferred
                 WHERE entity_type = 'focus_sitting'
                 ORDER BY deferred_at ASC
                 LIMIT ?1",
            )
            .map_err(|_| "Failed to read deferred focus_sitting deltas".to_string())?;
        let items: Vec<DecryptedRemoteDelta> = stmt
            .query_map(params![MAX_DEFERRED_DELTAS], |r| {
                let payload_str: Option<String> = r.get(7)?;
                let payload = payload_str.and_then(|s| serde_json::from_str(&s).ok());
                let raw_op: String = r.get(3)?;
                let normalized_op = SyncOp::from_legacy_str(&raw_op)
                    .map(|o| o.as_str().to_string())
                    .unwrap_or(raw_op);
                Ok(DecryptedRemoteDelta {
                    delta_id: r.get(0)?,
                    entity_type: r.get(1)?,
                    entity_sync_id: r.get(2)?,
                    op: normalized_op,
                    hlc: r.get(4)?,
                    base_hlc: r.get(5)?,
                    device_name: r.get(6)?,
                    payload,
                })
            })
            .map_err(|_| "Failed to scan deferred focus_sitting deltas".to_string())?
            .filter_map(Result::ok)
            .collect();
        drop(stmt);

        let mut finalized = 0usize;
        for item in items {
            let eff = clamp_remote_hlc(&item.hlc);
            let op = SyncOp::from_legacy_str(&item.op).unwrap_or(SyncOp::Upsert);
            let parsed_payload = item
                .payload
                .as_ref()
                .and_then(|v| serde_json::from_value::<FocusSittingPayload>(v.clone()).ok());
            if let Ok(outcome) =
                self.apply_focus_sitting(&item, op, parsed_payload.as_ref(), &eff, true)
            {
                if outcome != ApplyOutcome::DeferredMissingParent {
                    let _ = self.conn.execute(
                        "DELETE FROM sync_deferred WHERE delta_id = ?1",
                        params![item.delta_id],
                    );
                    finalized += 1;
                }
            }
        }
        Ok(finalized)
    }

    fn apply_single_delta(
        &self,
        delta: &DecryptedRemoteDelta,
        eff_hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let entity_type = EntityType::from_str(&delta.entity_type)?;
        let op = SyncOp::from_legacy_str(&delta.op)?;

        let payload = if op == SyncOp::Upsert {
            let val = delta
                .payload
                .as_ref()
                .ok_or_else(|| "Missing payload".to_string())?;
            match SyncCodec::decode_payload_detailed(entity_type, val) {
                Ok(decoded) => Some(decoded),
                Err(DecodePayloadError::Serde { field_path }) => {
                    return Ok(ApplyOutcome::Quarantined { field_path });
                }
                Err(DecodePayloadError::Validation(msg)) => return Err(msg),
            }
        } else {
            None
        };

        match (entity_type, payload) {
            (EntityType::BoardGroup, p) => {
                let typed = match p {
                    Some(SyncPayload::BoardGroup(v)) => Some(v),
                    _ => None,
                };
                self.apply_board_group(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::BoardTemplate, p) => {
                let typed = match p {
                    Some(SyncPayload::BoardTemplate(v)) => Some(v),
                    _ => None,
                };
                self.apply_board_template(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::BoardAssignee, p) => {
                let typed = match p {
                    Some(SyncPayload::BoardAssignee(v)) => Some(v),
                    _ => None,
                };
                self.apply_board_assignee(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::Board, p) => {
                let typed = match p {
                    Some(SyncPayload::Board(v)) => Some(v),
                    _ => None,
                };
                self.apply_board(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::BoardColumn, p) => {
                let typed = match p {
                    Some(SyncPayload::BoardColumn(v)) => Some(v),
                    _ => None,
                };
                self.apply_board_column(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::BoardCard, p) => {
                let typed = match p {
                    Some(SyncPayload::BoardCard(v)) => Some(v),
                    _ => None,
                };
                self.apply_board_card(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::BoardCardEvent, p) => {
                let typed = match p {
                    Some(SyncPayload::BoardCardEvent(v)) => Some(v),
                    _ => None,
                };
                self.apply_board_card_event(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::CardDiabloLine, p) => {
                let typed = match p {
                    Some(SyncPayload::CardDiabloLine(v)) => Some(v),
                    _ => None,
                };
                self.apply_card_diablo_line(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::CalendarEvent, p) => {
                let typed = match p {
                    Some(SyncPayload::CalendarEvent(v)) => Some(v),
                    _ => None,
                };
                self.apply_calendar_event(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::FocusSitting, p) => {
                let typed = match p {
                    Some(SyncPayload::FocusSitting(v)) => Some(v),
                    _ => None,
                };
                self.apply_focus_sitting(delta, op, typed.as_ref(), eff_hlc, false)
            }
            (EntityType::FocusLine, p) => {
                let typed = match p {
                    Some(SyncPayload::FocusLine(v)) => Some(v),
                    _ => None,
                };
                self.apply_focus_line(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::Draft, p) => {
                let typed = match p {
                    Some(SyncPayload::Draft(v)) => Some(v),
                    _ => None,
                };
                self.apply_draft(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::Book, p) => {
                let typed = match p {
                    Some(SyncPayload::Book(v)) => Some(v),
                    _ => None,
                };
                self.apply_book(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::Note, p) => {
                let typed = match p {
                    Some(SyncPayload::Note(v)) => Some(v),
                    _ => None,
                };
                self.apply_note(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::Highlight, p) => {
                let typed = match p {
                    Some(SyncPayload::Highlight(v)) => Some(v),
                    _ => None,
                };
                self.apply_highlight(delta, op, typed.as_ref(), eff_hlc)
            }
            (EntityType::MasteryItem, p) => {
                let typed = match p {
                    Some(SyncPayload::MasteryItem(v)) => Some(v),
                    _ => None,
                };
                self.apply_mastery_item(delta, op, typed.as_ref(), eff_hlc)
            }
        }
    }

    fn apply_board_group(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&BoardGroupPayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM board_groups WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up board_group".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if op == SyncOp::Tombstone {
            if let Some((id, _)) = local {
                self.conn
                    .execute(
                        "UPDATE board_groups SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                        params![hlc, id],
                    )
                    .map_err(|_| "Failed to tombstone board_group".to_string())?;
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let now = utc_now_rfc3339(&self.conn);
        let created_at = non_empty_ts(p.created_at.as_deref(), &now);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE board_groups SET name = ?1, position = ?2, updated_at = ?3, sync_hlc = ?4, deleted_at = NULL WHERE id = ?5",
                    params![p.name, p.position, updated_at, hlc, id],
                )
                .map_err(|_| "Failed to update board_group".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO board_groups (name, position, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![p.name, p.position, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "Failed to insert board_group".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_board_template(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&BoardTemplatePayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM board_templates WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up board_template".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if op == SyncOp::Tombstone {
            if let Some((id, _)) = local {
                self.conn
                    .execute(
                        "UPDATE board_templates SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                        params![hlc, id],
                    )
                    .map_err(|_| "Failed to tombstone board_template".to_string())?;
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let (clean_name, clean_columns) = normalize_template_input(&p.name, &p.columns)?;
        let columns_json = serde_json::to_string(&clean_columns)
            .map_err(|_| "Failed to serialize board_template columns".to_string())?;
        let now = utc_now_rfc3339(&self.conn);
        let created_at = non_empty_ts(p.created_at.as_deref(), &now);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE board_templates SET name = ?1, columns_json = ?2, updated_at = ?3, sync_hlc = ?4, deleted_at = NULL WHERE id = ?5",
                    params![clean_name, columns_json, updated_at, hlc, id],
                )
                .map_err(|_| "Failed to update board_template".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO board_templates (name, columns_json, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![clean_name, columns_json, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "Failed to insert board_template".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_board_assignee(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&BoardAssigneePayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc, deleted_at FROM board_assignees WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up board_assignee".to_string())?;
        if let Some((_, Some(ref lhlc), _)) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if op == SyncOp::Tombstone {
            if let Some((id, _, _)) = local {
                self.conn
                    .execute(
                        "UPDATE board_assignees SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                        params![hlc, id],
                    )
                    .map_err(|_| "Failed to tombstone board_assignee".to_string())?;
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let slug = normalize_assignee_key(&p.slug)?;
        let display_name = p.display_name.trim();
        let dn_len = display_name.chars().count();
        if dn_len == 0 || dn_len > 64 || display_name.chars().any(|c| c.is_control()) {
            return Err("Invalid board_assignee display_name".to_string());
        }
        let kind = normalize_assignee_kind(Some(p.kind.as_str()))?;
        let now = utc_now_rfc3339(&self.conn);
        let created_at = non_empty_ts(p.created_at.as_deref(), &now);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);

        let target = match local {
            Some(row) => Some(row),
            None => {
                let by_slug: Option<(i64, Option<String>, Option<String>)> = self
                    .conn
                    .query_row(
                        "SELECT id, sync_hlc, deleted_at FROM board_assignees
                         WHERE LOWER(slug) = ?1
                         ORDER BY CASE WHEN deleted_at IS NULL THEN 0 ELSE 1 END, id ASC
                         LIMIT 1",
                        params![slug],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                    )
                    .optional()
                    .map_err(|_| "Failed to check board_assignee slug".to_string())?;
                if let Some((_, Some(ref lhlc), _)) = by_slug {
                    if hlc <= lhlc.as_str() {
                        return Ok(ApplyOutcome::IgnoredOlder);
                    }
                }
                by_slug
            }
        };

        let is_adding_active = match target {
            None => true,
            Some((_, _, ref deleted_at)) => deleted_at.is_some(),
        };
        if is_adding_active {
            let active_count: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM board_assignees WHERE deleted_at IS NULL",
                    [],
                    |r| r.get(0),
                )
                .map_err(|_| "Failed to count board_assignees".to_string())?;
            if active_count >= MAX_BOARD_ASSIGNEES {
                return Err("Rejected board_assignee: maximum 100 active custom assignees".to_string());
            }
        }

        if let Some((id, _, _)) = target {
            self.conn
                .execute(
                    "UPDATE board_assignees
                     SET slug = ?1, display_name = ?2, kind = ?3, updated_at = ?4,
                         sync_id = ?5, sync_hlc = ?6, deleted_at = NULL
                     WHERE id = ?7",
                    params![slug, display_name, kind, updated_at, d.entity_sync_id, hlc, id],
                )
                .map_err(|_| "Failed to update board_assignee".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO board_assignees (slug, display_name, kind, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![slug, display_name, kind, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "Failed to insert board_assignee".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_board(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&BoardPayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM boards WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up board".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if op == SyncOp::Tombstone {
            if let Some((id, _)) = local {
                self.conn
                    .execute(
                        "UPDATE boards SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                        params![hlc, id],
                    )
                    .map_err(|_| "Failed to tombstone board".to_string())?;
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let group_sid = p
            .group_sync_id
            .as_deref()
            .filter(|s| !s.is_empty())
            .unwrap_or("seed:board-group:general");
        let group_id: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM board_groups WHERE sync_id = ?1",
                params![group_sid],
                |r| r.get(0),
            )
            .optional()
            .map_err(|_| "Failed to look up parent board_group".to_string())?;
        let Some(gid) = group_id else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };
        let now = utc_now_rfc3339(&self.conn);
        let created_at = non_empty_ts(p.created_at.as_deref(), &now);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE boards SET name = ?1, position = ?2, group_id = ?3, updated_at = ?4, sync_hlc = ?5, deleted_at = NULL WHERE id = ?6",
                    params![p.name, p.position, gid, updated_at, hlc, id],
                )
                .map_err(|_| "Failed to update board".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO boards (name, position, group_id, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![p.name, p.position, gid, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "Failed to insert board".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_board_column(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&BoardColumnPayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM board_columns WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up board_column".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if op == SyncOp::Tombstone {
            if let Some((id, _)) = local {
                self.conn
                    .execute(
                        "UPDATE board_columns SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                        params![hlc, id],
                    )
                    .map_err(|_| "Failed to tombstone board_column".to_string())?;
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let board_id: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM boards WHERE sync_id = ?1",
                params![p.board_sync_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|_| "Failed to look up parent board".to_string())?;
        let Some(bid) = board_id else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };
        let now = utc_now_rfc3339(&self.conn);
        let created_at = non_empty_ts(p.created_at.as_deref(), &now);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE board_columns SET name = ?1, position = ?2, board_id = ?3, updated_at = ?4, sync_hlc = ?5, deleted_at = NULL WHERE id = ?6",
                    params![p.name, p.position, bid, updated_at, hlc, id],
                )
                .map_err(|_| "Failed to update board_column".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO board_columns (board_id, name, position, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![bid, p.name, p.position, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "Failed to insert board_column".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_board_card(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&BoardCardPayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM board_cards WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up board_card".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if op == SyncOp::Tombstone {
            if let Some((id, _)) = local {
                self.conn
                    .execute(
                        "UPDATE board_cards SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                        params![hlc, id],
                    )
                    .map_err(|_| "Failed to tombstone board_card".to_string())?;
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let col_row: Option<(i64, i64)> = self
            .conn
            .query_row(
                "SELECT id, board_id FROM board_columns WHERE sync_id = ?1",
                params![p.column_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up parent board_column".to_string())?;
        let board_id: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM boards WHERE sync_id = ?1",
                params![p.board_sync_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|_| "Failed to look up parent board".to_string())?;
        let (Some((cid, col_board_id)), Some(bid)) = (col_row, board_id) else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };
        if col_board_id != bid {
            return Err("Rejected board_card with cross-board column mismatch".to_string());
        }

        let card_type = normalize_card_type(&p.card_type);
        let cadence = normalize_cadence(p.cadence.as_deref());
        let assignees = match p.assignees.as_deref() {
            Some(list) => normalize_assignees(list)?,
            None => match p.assignee.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(raw_single) => vec![normalize_assignee_key(raw_single)?],
                None => Vec::new(),
            },
        };
        let assignee = assignees.first().cloned();
        let assignees_json = if assignees.is_empty() {
            None
        } else {
            Some(
                serde_json::to_string(&assignees)
                    .map_err(|_| "Failed to serialize board_card assignees".to_string())?,
            )
        };
        let mirror = normalize_mirror_fields(
            p.external_source.as_deref(),
            p.external_key.as_deref(),
            p.agent_pulse.as_deref(),
            p.pulse_note.as_deref(),
            p.pulse_updated_at.as_deref(),
        )?;
        let forgejo_ref = match p.forgejo_ref.as_deref() {
            Some(raw) => Some(validate_forgejo_ref(raw)?),
            None => None,
        };
        let priority = p.priority.filter(|v| (1..=99).contains(v));
        let now = utc_now_rfc3339(&self.conn);
        let created_at = non_empty_ts(p.created_at.as_deref(), &now);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);

        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE board_cards
                     SET board_id = ?1, column_id = ?2, title = ?3, description = ?4, position = ?5,
                         card_date = ?6, at_time = ?7, card_type = ?8, priority = ?9,
                         completed_at = ?10, archived_at = ?11, diablo_marked_at = ?12,
                         cadence = ?13, assignee = ?14, assignees_json = ?15, lane = ?16,
                         remind_minutes = ?17, reminded_at = ?18,
                         external_source = ?19, external_key = ?20, agent_pulse = ?21,
                         pulse_note = ?22, pulse_updated_at = ?23, forgejo_ref = ?24,
                         updated_at = ?25, sync_hlc = ?26, deleted_at = NULL
                     WHERE id = ?27",
                    params![
                        bid,
                        cid,
                        p.title,
                        p.description,
                        p.position,
                        p.card_date,
                        p.at_time,
                        card_type,
                        priority,
                        p.completed_at,
                        p.archived_at,
                        p.diablo_marked_at,
                        cadence,
                        assignee,
                        assignees_json,
                        p.lane,
                        p.remind_minutes,
                        p.reminded_at,
                        mirror.external_source,
                        mirror.external_key,
                        mirror.agent_pulse,
                        mirror.pulse_note,
                        mirror.pulse_updated_at,
                        forgejo_ref,
                        updated_at,
                        hlc,
                        id
                    ],
                )
                .map_err(|_| "Failed to update board_card".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO board_cards (
                        board_id, column_id, title, description, position,
                        card_date, at_time, card_type, priority,
                        completed_at, archived_at, diablo_marked_at,
                        cadence, assignee, assignees_json, lane, remind_minutes, reminded_at,
                        external_source, external_key, agent_pulse, pulse_note, pulse_updated_at,
                        forgejo_ref, created_at, updated_at, sync_id, sync_hlc
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28)",
                    params![
                        bid,
                        cid,
                        p.title,
                        p.description,
                        p.position,
                        p.card_date,
                        p.at_time,
                        card_type,
                        priority,
                        p.completed_at,
                        p.archived_at,
                        p.diablo_marked_at,
                        cadence,
                        assignee,
                        assignees_json,
                        p.lane,
                        p.remind_minutes,
                        p.reminded_at,
                        mirror.external_source,
                        mirror.external_key,
                        mirror.agent_pulse,
                        mirror.pulse_note,
                        mirror.pulse_updated_at,
                        forgejo_ref,
                        created_at,
                        updated_at,
                        d.entity_sync_id,
                        hlc
                    ],
                )
                .map_err(|_| "Failed to insert board_card".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_board_card_event(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&BoardCardEventPayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        // Append-only union (ADR 0012): INSERT OR IGNORE by sync_id
        if op == SyncOp::Tombstone {
            return Ok(ApplyOutcome::IgnoredOlder);
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let card_id: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM board_cards WHERE sync_id = ?1",
                params![p.card_sync_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|_| "Failed to look up parent board_card".to_string())?;
        let Some(cid) = card_id else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };

        let translate_col = |raw: Option<&str>| -> Result<Option<String>, ApplyOutcome> {
            let Some(val) = raw else {
                return Ok(None);
            };
            if p.field == "column" && !val.trim().is_empty() {
                match self
                    .conn
                    .query_row(
                        "SELECT id FROM board_columns WHERE sync_id = ?1",
                        params![val],
                        |r| r.get::<_, i64>(0),
                    )
                    .optional()
                {
                    Ok(Some(local_col)) => return Ok(Some(local_col.to_string())),
                    Ok(None) => return Err(ApplyOutcome::DeferredMissingParent),
                    Err(_) => return Err(ApplyOutcome::DeferredMissingParent),
                }
            }
            Ok(Some(val.to_string()))
        };

        let old_val = match translate_col(p.old_value.as_deref()) {
            Ok(v) => v,
            Err(ApplyOutcome::DeferredMissingParent) => {
                self.defer_delta(d)?;
                return Ok(ApplyOutcome::DeferredMissingParent);
            }
            Err(other) => return Ok(other),
        };
        let new_val = match translate_col(p.new_value.as_deref()) {
            Ok(v) => v,
            Err(ApplyOutcome::DeferredMissingParent) => {
                self.defer_delta(d)?;
                return Ok(ApplyOutcome::DeferredMissingParent);
            }
            Err(other) => return Ok(other),
        };

        let at = if p.at.trim().is_empty() {
            utc_now_rfc3339(&self.conn)
        } else {
            p.at.clone()
        };
        self.conn
            .execute(
                "INSERT OR IGNORE INTO board_card_events (card_id, at, field, old_value, new_value, actor, sync_id, sync_hlc)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![cid, at, p.field, old_val, new_val, p.actor, d.entity_sync_id, hlc],
            )
            .map_err(|_| "Failed to insert board_card_event".to_string())?;
        Ok(ApplyOutcome::Applied)
    }

    fn apply_card_diablo_line(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&CardDiabloLinePayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        if op == SyncOp::Tombstone {
            let _ = self.conn.execute(
                "UPDATE card_diablo_lines SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE sync_id = ?2",
                params![hlc, d.entity_sync_id],
            );
            return Ok(ApplyOutcome::Applied);
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let card_id: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM board_cards WHERE sync_id = ?1",
                params![p.card_sync_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|_| "Failed to look up parent board_card".to_string())?;
        let Some(cid) = card_id else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };
        self.conn
            .execute(
                "INSERT OR IGNORE INTO card_diablo_lines (card_id, role, content, sync_id, sync_hlc)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![cid, p.role, p.content, d.entity_sync_id, hlc],
            )
            .map_err(|_| "Failed to insert card_diablo_line".to_string())?;
        Ok(ApplyOutcome::Applied)
    }

    fn apply_calendar_event(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&CalendarEventPayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM calendar_events WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up calendar_event".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if op == SyncOp::Tombstone {
            if let Some((id, _)) = local {
                let _ = self.conn.execute(
                    "UPDATE calendar_events SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                    params![hlc, id],
                );
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let duration_minutes = super::calendar::validate_calendar_duration(p.duration_minutes)?;
        let now = utc_now_rfc3339(&self.conn);
        let created_at = non_empty_ts(p.created_at.as_deref(), &now);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE calendar_events SET day = ?1, kind = ?2, text = ?3, at_time = ?4, duration_minutes = ?5, updated_at = ?6, sync_hlc = ?7, deleted_at = NULL WHERE id = ?8",
                    params![p.day, p.kind, p.text, p.at_time, duration_minutes, updated_at, hlc, id],
                )
                .map_err(|_| "Failed to update calendar_event".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO calendar_events (day, kind, text, at_time, duration_minutes, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                    params![p.day, p.kind, p.text, p.at_time, duration_minutes, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "Failed to insert calendar_event".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_focus_sitting(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&FocusSittingPayload>,
        hlc: &str,
        allow_missing_pinned_fallback: bool,
    ) -> Result<ApplyOutcome, String> {
        // Singleton id=1: ignore tombstones so focus_sittings row 1 is never deleted
        if op == SyncOp::Tombstone {
            return Ok(ApplyOutcome::IgnoredOlder);
        }
        let local_hlc: Option<String> = self
            .conn
            .query_row("SELECT sync_hlc FROM focus_sittings WHERE id = 1", [], |r| r.get(0))
            .optional()
            .map_err(|_| "Failed to look up focus_sitting".to_string())?
            .flatten();
        if let Some(ref lhlc) = local_hlc {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let pinned_card_id: Option<i64> = match p.pinned_card_sync_id.as_deref() {
            Some(csid) if !csid.trim().is_empty() => {
                let found: Option<i64> = self
                    .conn
                    .query_row(
                        "SELECT id FROM board_cards WHERE sync_id = ?1 AND deleted_at IS NULL",
                        params![csid],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|_| "Failed to resolve pinned board_card".to_string())?;
                match found {
                    Some(id) => Some(id),
                    None if allow_missing_pinned_fallback => None,
                    None => {
                        self.defer_delta(d)?;
                        return Ok(ApplyOutcome::DeferredMissingParent);
                    }
                }
            }
            _ => None,
        };
        let now = utc_now_rfc3339(&self.conn);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);
        let canonical_sid = normalize_focus_sitting_sync_id(&d.entity_sync_id);
        let _ = canonical_sid; // Always store canonical singleton sync_id
        self.conn
            .execute(
                "INSERT INTO focus_sittings (id, body, pinned_card_id, updated_at, sync_id, sync_hlc)
                 VALUES (1, ?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(id) DO UPDATE SET
                    body = excluded.body,
                    pinned_card_id = excluded.pinned_card_id,
                    updated_at = excluded.updated_at,
                    sync_id = excluded.sync_id,
                    sync_hlc = excluded.sync_hlc,
                    deleted_at = NULL",
                params![p.body, pinned_card_id, updated_at, CANONICAL_FOCUS_SITTING_SYNC_ID, hlc],
            )
            .map_err(|_| "Failed to upsert focus_sitting".to_string())?;
        Ok(ApplyOutcome::Applied)
    }

    fn apply_focus_line(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&FocusLinePayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM focus_lines WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up focus_line".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if op == SyncOp::Tombstone {
            if let Some((id, _)) = local {
                let _ = self.conn.execute(
                    "UPDATE focus_lines SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                    params![hlc, id],
                );
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let done = if p.done { 1i64 } else { 0i64 };
        let now = utc_now_rfc3339(&self.conn);
        let created_at = non_empty_ts(p.created_at.as_deref(), &now);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE focus_lines SET text = ?1, done = ?2, position = ?3, updated_at = ?4, sync_hlc = ?5, deleted_at = NULL WHERE id = ?6",
                    params![p.text, done, p.position, updated_at, hlc, id],
                )
                .map_err(|_| "Failed to update focus_line".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO focus_lines (text, done, position, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![p.text, done, p.position, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "Failed to insert focus_line".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    /// Winning-device Conflict Copy for `drafts`: if local HLC > remote HLC AND `remote.base_hlc != local.sync_hlc`
    /// AND body differs, create deterministic bounded Conflict Copy `conflict:<sha256_32>:<delta_16>` and enqueue.
    fn apply_draft(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&DraftPayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, String, String, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, title, body, sync_hlc FROM drafts WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up draft".to_string())?;

        if op == SyncOp::Tombstone {
            if let Some((id, _, _, ref lhlc)) = local {
                if lhlc.as_deref().is_some_and(|l| hlc <= l) {
                    return Ok(ApplyOutcome::IgnoredOlder);
                }
                let _ = self.conn.execute(
                    "UPDATE drafts SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                    params![hlc, id],
                );
            }
            return Ok(ApplyOutcome::Applied);
        }

        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let folder = p.folder.as_deref().unwrap_or("");
        let tags_json = p.tags_json.as_deref().unwrap_or("[]");
        let now = utc_now_rfc3339(&self.conn);
        let created_at = non_empty_ts(p.created_at.as_deref(), &now);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);

        if let Some((id, _local_title, local_body, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                let is_concurrent =
                    d.base_hlc.as_deref() != Some(lhlc.as_str()) && p.body != local_body;
                if is_concurrent && d.delta_id.len() >= 16 && d.delta_id.is_ascii() {
                    let conflict_sid = derive_conflict_sync_id(&d.entity_sync_id, &d.delta_id);
                    let losing_dev = sanitize_device_name(&d.device_name);
                    let conflict_title = format!("{} (Conflict from {losing_dev})", p.title);
                    let inserted = self
                        .conn
                        .execute(
                            "INSERT OR IGNORE INTO drafts (title, body, folder, tags_json, created_at, updated_at, sync_id, sync_hlc)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                            params![
                                conflict_title,
                                p.body,
                                folder,
                                tags_json,
                                created_at,
                                updated_at,
                                conflict_sid,
                                lhlc
                            ],
                        )
                        .map_err(|_| "Failed to insert draft conflict copy".to_string())?;
                    if inserted == 1 {
                        let cp = SyncPayload::Draft(DraftPayload {
                            title: conflict_title,
                            body: p.body.clone(),
                            folder: Some(folder.to_string()),
                            tags_json: Some(tags_json.to_string()),
                            created_at: Some(created_at),
                            updated_at: Some(updated_at),
                        });
                        let json = SyncCodec::to_json_string(&cp)?;
                        let _ = insert_outbox_conn(
                            &self.conn,
                            EntityType::Draft,
                            &conflict_sid,
                            SyncOp::Upsert,
                            lhlc,
                            None,
                            Some(&json),
                        );
                    }
                    return Ok(ApplyOutcome::ConflictCopyCreated);
                }
                return Ok(ApplyOutcome::IgnoredOlder);
            }
            self.conn
                .execute(
                    "UPDATE drafts SET title = ?1, body = ?2, folder = ?3, tags_json = ?4, updated_at = ?5, sync_hlc = ?6, deleted_at = NULL WHERE id = ?7",
                    params![p.title, p.body, folder, tags_json, updated_at, hlc, id],
                )
                .map_err(|_| "Failed to update draft".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO drafts (title, body, folder, tags_json, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![
                        p.title,
                        p.body,
                        folder,
                        tags_json,
                        created_at,
                        updated_at,
                        d.entity_sync_id,
                        hlc
                    ],
                )
                .map_err(|_| "Failed to insert draft".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    /// Applies `books` metadata ONLY — strictly excludes `source_path` (defaults `""` on insert, preserved on update).
    fn apply_book(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&BookPayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM books WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up book".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if op == SyncOp::Tombstone {
            if let Some((id, _)) = local {
                let _ = self.conn.execute(
                    "UPDATE books SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                    params![hlc, id],
                );
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        if !is_valid_source_url(&p.source_url) {
            return Err("Rejected remote book with invalid source_url".to_string());
        }
        let now = utc_now_rfc3339(&self.conn);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);
        let created_at = non_empty_ts(p.created_at.as_deref(), &updated_at);
        if let Some((id, _)) = local {
            // Note: source_path is intentionally NOT touched on update
            self.conn
                .execute(
                    "UPDATE books SET title = ?1, author = ?2, status = ?3, source_kind = ?4, source_url = ?5, updated_at = ?6, sync_hlc = ?7, deleted_at = NULL WHERE id = ?8",
                    params![p.title, p.author, p.status, p.source_kind, p.source_url, updated_at, hlc, id],
                )
                .map_err(|_| "Failed to update book".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO books (title, author, status, source_kind, source_path, source_url, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, '', ?5, ?6, ?7, ?8, ?9)",
                    params![
                        p.title,
                        p.author,
                        p.status,
                        p.source_kind,
                        p.source_url,
                        created_at,
                        updated_at,
                        d.entity_sync_id,
                        hlc
                    ],
                )
                .map_err(|_| "Failed to insert book".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_note(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&NotePayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, i64, String, String, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, book_id, content, location, sync_hlc FROM notes WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up note".to_string())?;

        if op == SyncOp::Tombstone {
            if let Some((id, _, _, _, ref lhlc)) = local {
                if lhlc.as_deref().is_some_and(|l| hlc <= l) {
                    return Ok(ApplyOutcome::IgnoredOlder);
                }
                let _ = self.conn.execute(
                    "UPDATE notes SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                    params![hlc, id],
                );
            }
            return Ok(ApplyOutcome::Applied);
        }

        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let book_id: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM books WHERE sync_id = ?1",
                params![p.book_sync_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|_| "Failed to look up parent book".to_string())?;
        let Some(bid) = book_id else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };
        let now = utc_now_rfc3339(&self.conn);
        let created_at = non_empty_ts(p.created_at.as_deref(), &now);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);

        if let Some((id, local_bid, local_content, _loc, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                let is_concurrent =
                    d.base_hlc.as_deref() != Some(lhlc.as_str()) && p.content != local_content;
                if is_concurrent && d.delta_id.len() >= 16 && d.delta_id.is_ascii() {
                    let conflict_sid = derive_conflict_sync_id(&d.entity_sync_id, &d.delta_id);
                    let losing_dev = sanitize_device_name(&d.device_name);
                    let conflict_content = format!("[Conflict from {losing_dev}]\n\n{}", p.content);
                    let inserted = self
                        .conn
                        .execute(
                            "INSERT OR IGNORE INTO notes (book_id, content, location, created_at, updated_at, sync_id, sync_hlc)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                            params![
                                local_bid,
                                conflict_content,
                                p.location,
                                created_at,
                                updated_at,
                                conflict_sid,
                                lhlc
                            ],
                        )
                        .map_err(|_| "Failed to insert note conflict copy".to_string())?;
                    if inserted == 1 {
                        let cp = SyncPayload::Note(NotePayload {
                            book_sync_id: p.book_sync_id.clone(),
                            content: conflict_content,
                            location: p.location.clone(),
                            created_at: Some(created_at),
                            updated_at: Some(updated_at),
                        });
                        let json = SyncCodec::to_json_string(&cp)?;
                        let _ = insert_outbox_conn(
                            &self.conn,
                            EntityType::Note,
                            &conflict_sid,
                            SyncOp::Upsert,
                            lhlc,
                            None,
                            Some(&json),
                        );
                    }
                    return Ok(ApplyOutcome::ConflictCopyCreated);
                }
                return Ok(ApplyOutcome::IgnoredOlder);
            }
            self.conn
                .execute(
                    "UPDATE notes SET book_id = ?1, content = ?2, location = ?3, updated_at = ?4, sync_hlc = ?5, deleted_at = NULL WHERE id = ?6",
                    params![bid, p.content, p.location, updated_at, hlc, id],
                )
                .map_err(|_| "Failed to update note".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO notes (book_id, content, location, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![bid, p.content, p.location, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "Failed to insert note".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_highlight(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&HighlightPayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM highlights WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up highlight".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if op == SyncOp::Tombstone {
            if let Some((id, _)) = local {
                let _ = self.conn.execute(
                    "UPDATE highlights SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                    params![hlc, id],
                );
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = payload.ok_or_else(|| "Missing payload".to_string())?;
        let book_id: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM books WHERE sync_id = ?1",
                params![p.book_sync_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(|_| "Failed to look up parent book".to_string())?;
        let Some(bid) = book_id else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };
        let note_id: Option<i64> = match p.note_sync_id.as_deref() {
            Some(nsid) if !nsid.trim().is_empty() => self
                .conn
                .query_row(
                    "SELECT id FROM notes WHERE sync_id = ?1 AND deleted_at IS NULL",
                    params![nsid],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|_| "Failed to look up highlight note".to_string())?,
            _ => None,
        };
        let now = utc_now_rfc3339(&self.conn);
        let created_at = non_empty_ts(p.created_at.as_deref(), &now);
        let updated_at = non_empty_ts(p.updated_at.as_deref(), &now);
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE highlights SET book_id = ?1, note_id = ?2, text = ?3, location = ?4, updated_at = ?5, sync_hlc = ?6, deleted_at = NULL WHERE id = ?7",
                    params![bid, note_id, p.text, p.location, updated_at, hlc, id],
                )
                .map_err(|_| "Failed to update highlight".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO highlights (book_id, note_id, text, location, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![bid, note_id, p.text, p.location, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "Failed to insert highlight".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_mastery_item(
        &self,
        d: &DecryptedRemoteDelta,
        op: SyncOp,
        payload: Option<&MasteryItemPayload>,
        hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM mastery_items WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "Failed to look up mastery_item".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if op == SyncOp::Tombstone {
            if let Some((id, _)) = local {
                self.conn
                    .execute(
                        "UPDATE mastery_items
                         SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1
                         WHERE id = ?2",
                        params![hlc, id],
                    )
                    .map_err(|_| "Failed to tombstone mastery_item".to_string())?;
            }
            return Ok(ApplyOutcome::Applied);
        }
        let raw = payload.ok_or_else(|| "Missing payload".to_string())?;
        let p = validate_mastery_payload(raw)?;
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE mastery_items
                     SET title = ?1, prompt = ?2, reference_answer = ?3, source_ref = ?4,
                         rung = ?5, stability = ?6, difficulty = ?7, reps = ?8, lapses = ?9,
                         due_at = ?10, last_reviewed_at = ?11, updated_at = ?12,
                         sync_hlc = ?13, deleted_at = NULL
                     WHERE id = ?14",
                    params![
                        p.title,
                        p.prompt,
                        p.reference_answer,
                        p.source_ref,
                        p.rung,
                        p.stability,
                        p.difficulty,
                        p.reps,
                        p.lapses,
                        p.due_at,
                        p.last_reviewed_at,
                        p.updated_at,
                        hlc,
                        id
                    ],
                )
                .map_err(|_| "Failed to update mastery_item".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO mastery_items (
                        title, prompt, reference_answer, source_ref, rung,
                        stability, difficulty, reps, lapses, due_at, last_reviewed_at,
                        created_at, updated_at, sync_id, sync_hlc
                     )
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
                    params![
                        p.title,
                        p.prompt,
                        p.reference_answer,
                        p.source_ref,
                        p.rung,
                        p.stability,
                        p.difficulty,
                        p.reps,
                        p.lapses,
                        p.due_at,
                        p.last_reviewed_at,
                        p.created_at,
                        p.updated_at,
                        d.entity_sync_id,
                        hlc
                    ],
                )
                .map_err(|_| "Failed to insert mastery_item".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    pub(crate) fn is_sync_active(&self) -> bool {
        self.get_sync_account_state()
            .ok()
            .flatten()
            .is_some()
    }

    fn sync_device_id(&self) -> Option<String> {
        self.get_sync_account_state()
            .ok()
            .flatten()
            .map(|st| st.device_id)
    }

    fn advance_sync_hlc(&self, device_id: &str) -> Result<String, String> {
        let cursor = self.get_sync_cursor()?;
        let hlc = next_hlc(&cursor.last_hlc, device_id);
        self.conn
            .execute(
                "INSERT INTO sync_cursor_state (id, last_pulled_seq, last_synced_at, initial_backfill, last_hlc)
                 VALUES (1, 0, NULL, 0, ?1)
                 ON CONFLICT(id) DO UPDATE SET last_hlc = excluded.last_hlc",
                params![hlc],
            )
            .map_err(|_| "Failed to advance sync HLC".to_string())?;
        Ok(hlc)
    }

    /// Enqueues a `sync_outbox` upsert delta for a mutated row when Sync Account is active.
    /// Zero-cost no-op in Local-Only Mode. Never includes `books.source_path`.
    pub(crate) fn maybe_enqueue_sync_upsert(&self, entity_type: &str, row_id: i64) {
        let Some(device_id) = self.sync_device_id() else {
            return;
        };
        let Ok(parsed_type) = EntityType::from_str(entity_type) else {
            return;
        };
        if self
            .enqueue_sync_upsert_inner(parsed_type, row_id, &device_id)
            .is_err()
        {
            eprintln!("sync outbox enqueue failed for {parsed_type:?}");
        }
    }

    pub(crate) fn maybe_enqueue_focus_sitting(&self) {
        self.maybe_enqueue_sync_upsert("focus_sitting", 1);
    }

    /// Soft-deletes a synced row and enqueues a canonical `tombstone` delta when Sync is active.
    /// Returns `Ok(true)` if soft-deleted (caller should skip hard `DELETE`), or `Ok(false)` in Local-Only Mode.
    pub(crate) fn maybe_soft_delete_sync_row(
        &self,
        table: &str,
        entity_type: &str,
        row_id: i64,
    ) -> Result<bool, String> {
        let Some(device_id) = self.sync_device_id() else {
            return Ok(false);
        };
        if !SYNCED_TABLES.contains(&table) {
            return Ok(false);
        }
        let parsed_type = EntityType::from_str(entity_type)?;
        let hlc = self.advance_sync_hlc(&device_id)?;
        let existing = select_sync_meta(&self.conn, parsed_type, row_id)?;
        let Some((sid_opt, base_hlc)) = existing else {
            return Ok(true);
        };
        let sid = sid_opt.unwrap_or_else(|| Uuid::new_v4().to_string());
        soft_delete_sync_meta(&self.conn, parsed_type, row_id, &sid, &hlc)?;
        insert_outbox_conn(
            &self.conn,
            parsed_type,
            &sid,
            SyncOp::Tombstone,
            &hlc,
            base_hlc.as_deref(),
            None,
        )?;
        Ok(true)
    }

    fn ensure_row_sync_id(
        &self,
        entity_type: EntityType,
        row_id: i64,
        hlc: &str,
    ) -> Result<(String, Option<String>), String> {
        let existing = select_sync_meta(&self.conn, entity_type, row_id)?;
        let Some((sid_opt, prev_hlc)) = existing else {
            return Err("row not found".to_string());
        };
        let sid = if entity_type == EntityType::FocusSitting {
            CANONICAL_FOCUS_SITTING_SYNC_ID.to_string()
        } else {
            sid_opt.unwrap_or_else(|| Uuid::new_v4().to_string())
        };
        stamp_sync_meta(&self.conn, entity_type, row_id, &sid, hlc)?;
        Ok((sid, prev_hlc))
    }

    fn enqueue_sync_upsert_inner(
        &self,
        entity_type: EntityType,
        row_id: i64,
        device_id: &str,
    ) -> Result<(), String> {
        let hlc = self.advance_sync_hlc(device_id)?;
        let (sid, base_hlc) = self.ensure_row_sync_id(entity_type, row_id, &hlc)?;
        let Some(payload) = SyncCodec::encode_row(&self.conn, entity_type, row_id)? else {
            return Ok(());
        };
        let payload_json = SyncCodec::to_json_string(&payload)?;
        insert_outbox_conn(
            &self.conn,
            entity_type,
            &sid,
            SyncOp::Upsert,
            &hlc,
            base_hlc.as_deref(),
            Some(&payload_json),
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod outbox_filter_tests {
    use super::*;

    fn temp_store(label: &str) -> (Store, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!(
            "valdorian-sync-outbox-{label}-{}.db",
            Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");
        (store, path)
    }

    #[test]
    fn list_outbox_batch_excluding_preserves_topological_order_and_leaves_excluded_intact() {
        let (store, path) = temp_store("topo");
        insert_outbox_conn(
            &store.conn,
            EntityType::BoardCard,
            "card-1",
            SyncOp::Upsert,
            "1000:000001:dev",
            None,
            Some("{}"),
        )
        .expect("enqueue card");
        insert_outbox_conn(
            &store.conn,
            EntityType::BoardColumn,
            "col-1",
            SyncOp::Upsert,
            "1000:000002:dev",
            None,
            Some("{}"),
        )
        .expect("enqueue column");
        insert_outbox_conn(
            &store.conn,
            EntityType::BoardAssignee,
            "assignee-1",
            SyncOp::Upsert,
            "1000:000003:dev",
            None,
            Some("{}"),
        )
        .expect("enqueue assignee");

        let filtered = store
            .list_outbox_batch_excluding(100, &["board_assignee".to_string()])
            .expect("filtered batch");
        let types: Vec<&str> = filtered.iter().map(|d| d.entity_type.as_str()).collect();
        assert_eq!(types, vec!["board_column", "board_card"]);

        // Excluded row remains safely in sync_outbox
        assert_eq!(store.count_outbox().expect("count"), 3);

        // Empty exclusion list delegates cleanly
        let all = store.list_outbox_batch_excluding(100, &[]).expect("all");
        assert_eq!(all.len(), 3);

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn list_outbox_batch_excluding_rejects_more_than_64_excluded_types() {
        let (store, path) = temp_store("cap");
        let too_many: Vec<String> = (0..65).map(|i| format!("type_{i}")).collect();
        let err = store
            .list_outbox_batch_excluding(100, &too_many)
            .expect_err("must reject > 64 excluded types");
        assert!(err.contains("Too many excluded entity types"));
        let _ = std::fs::remove_file(&path);
    }
}
