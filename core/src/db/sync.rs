use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use super::Store;

pub const SYNCED_TABLES: &[&str] = &[
    "board_groups",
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
];

pub const MAX_DEFERRED_DELTAS: i64 = 500;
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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ApplyOutcome {
    Applied,
    IgnoredOlder,
    ConflictCopyCreated,
    DeferredMissingParent,
}

fn now_wall_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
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

fn is_valid_source_url(url: &str) -> bool {
    let t = url.trim();
    t.is_empty() || t.starts_with("http://") || t.starts_with("https://")
}

pub fn topo_tier_for_entity(entity_type: &str) -> i64 {
    match entity_type {
        "board_group" | "focus_line" | "draft" | "book" | "calendar_event" => 1,
        "board" | "note" => 2,
        "board_column" | "highlight" => 3,
        "board_card" => 4,
        "board_card_event" | "card_diablo_line" | "focus_sitting" => 5,
        _ => 5,
    }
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
        self.conn
            .execute(
                "INSERT INTO sync_cursor_state (id, last_pulled_seq, last_synced_at, initial_backfill, last_hlc)
                 VALUES (1, ?1, ?2, 1, ?3)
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
        Ok(())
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
                Ok(OutboxDelta {
                    delta_id: row.get(0)?,
                    topo_tier: row.get(1)?,
                    entity_type: row.get(2)?,
                    entity_sync_id: row.get(3)?,
                    op: row.get(4)?,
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

    pub fn ack_outbox_deltas(&self, delta_ids: &[String]) -> Result<(), String> {
        for id in delta_ids {
            self.conn
                .execute("DELETE FROM sync_outbox WHERE delta_id = ?1", params![id])
                .map_err(|_| "Failed to acknowledge outbox delta".to_string())?;
        }
        Ok(())
    }

    /// Assigns deterministic `sync_id`s to seeded defaults & `focus_sittings`, UUIDs to user rows,
    /// enqueues rows into `sync_outbox` (skipping unmodified seeded defaults when `enqueue_seeded == false`),
    /// and sets `initial_backfill = 1`.
    pub fn backfill_sync_ids(&self, device_id: &str, enqueue_seeded: bool) -> Result<usize, String> {
        let mut cursor = self.get_sync_cursor()?;
        let mut enqueued = 0usize;

        // 1. board_groups
        {
            let mut stmt = self
                .conn
                .prepare("SELECT id, name, position, sync_id FROM board_groups WHERE deleted_at IS NULL")
                .map_err(|_| "backfill board_groups".to_string())?;
            let rows: Vec<(i64, String, i64, Option<String>)> = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
                .map_err(|_| "query".to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);
            for (id, name, position, existing_sid) in rows {
                let is_seed = id == 1 && name == "General";
                let sid = existing_sid.unwrap_or_else(|| {
                    if is_seed {
                        "seed:board-group:general".to_string()
                    } else {
                        Uuid::new_v4().to_string()
                    }
                });
                let hlc = next_hlc(&cursor.last_hlc, device_id);
                cursor.last_hlc = hlc.clone();
                self.conn
                    .execute(
                        "UPDATE board_groups SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                        params![sid, hlc, id],
                    )
                    .map_err(|_| "update".to_string())?;
                if enqueue_seeded || !is_seed {
                    let payload = serde_json::json!({ "name": name, "position": position }).to_string();
                    self.insert_outbox("board_group", &sid, "upsert", &hlc, None, Some(&payload))?;
                    enqueued += 1;
                }
            }
        }

        // 2. boards
        {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT b.id, b.name, b.position, b.sync_id, bg.sync_id
                     FROM boards b
                     LEFT JOIN board_groups bg ON bg.id = b.group_id
                     WHERE b.deleted_at IS NULL",
                )
                .map_err(|_| "backfill boards".to_string())?;
            let rows: Vec<(i64, String, i64, Option<String>, Option<String>)> = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
                .map_err(|_| "query".to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);
            for (id, name, position, existing_sid, group_sid) in rows {
                let is_seed = id == 1 && name == "Board";
                let sid = existing_sid.unwrap_or_else(|| {
                    if is_seed {
                        "seed:board:default".to_string()
                    } else {
                        Uuid::new_v4().to_string()
                    }
                });
                let hlc = next_hlc(&cursor.last_hlc, device_id);
                cursor.last_hlc = hlc.clone();
                self.conn
                    .execute(
                        "UPDATE boards SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                        params![sid, hlc, id],
                    )
                    .map_err(|_| "update".to_string())?;
                if enqueue_seeded || !is_seed {
                    let payload = serde_json::json!({
                        "name": name,
                        "position": position,
                        "group_sync_id": group_sid.unwrap_or_else(|| "seed:board-group:general".to_string()),
                    })
                    .to_string();
                    self.insert_outbox("board", &sid, "upsert", &hlc, None, Some(&payload))?;
                    enqueued += 1;
                }
            }
        }

        // 3. board_columns (scope seed:col:<slug> strictly to seed:board:default)
        {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT c.id, c.name, c.position, c.sync_id, b.sync_id
                     FROM board_columns c
                     JOIN boards b ON b.id = c.board_id
                     WHERE c.deleted_at IS NULL",
                )
                .map_err(|_| "backfill board_columns".to_string())?;
            let rows: Vec<(i64, String, i64, Option<String>, String)> = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
                .map_err(|_| "query".to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);
            for (id, name, position, existing_sid, board_sid) in rows {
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
                let sid = existing_sid.unwrap_or_else(|| match seed_slug {
                    Some(slug) => format!("seed:col:{slug}"),
                    None => Uuid::new_v4().to_string(),
                });
                let hlc = next_hlc(&cursor.last_hlc, device_id);
                cursor.last_hlc = hlc.clone();
                self.conn
                    .execute(
                        "UPDATE board_columns SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                        params![sid, hlc, id],
                    )
                    .map_err(|_| "update".to_string())?;
                if enqueue_seeded || seed_slug.is_none() {
                    let payload = serde_json::json!({
                        "name": name,
                        "position": position,
                        "board_sync_id": board_sid,
                    })
                    .to_string();
                    self.insert_outbox("board_column", &sid, "upsert", &hlc, None, Some(&payload))?;
                    enqueued += 1;
                }
            }
        }

        // 4. board_cards (exact schema.rs column names; excludes diablo_synced_at)
        {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT bc.id, bc.title, bc.description, bc.position, bc.card_date, bc.at_time,
                            bc.card_type, bc.priority, bc.completed_at, bc.archived_at,
                            bc.diablo_marked_at, bc.cadence, bc.assignee, bc.lane,
                            bc.remind_minutes, bc.reminded_at, bc.created_at, bc.updated_at,
                            bc.sync_id, c.sync_id, b.sync_id
                     FROM board_cards bc
                     JOIN board_columns c ON c.id = bc.column_id
                     JOIN boards b ON b.id = bc.board_id
                     WHERE bc.deleted_at IS NULL",
                )
                .map_err(|_| "backfill board_cards".to_string())?;
            let rows: Vec<(i64, Option<String>, Value)> = stmt
                .query_map([], |r| {
                    let id: i64 = r.get(0)?;
                    let sid: Option<String> = r.get(18)?;
                    let val = serde_json::json!({
                        "title": r.get::<_, String>(1)?,
                        "description": r.get::<_, String>(2)?,
                        "position": r.get::<_, i64>(3)?,
                        "card_date": r.get::<_, Option<String>>(4)?,
                        "at_time": r.get::<_, Option<String>>(5)?,
                        "card_type": r.get::<_, String>(6)?,
                        "priority": r.get::<_, String>(7)?,
                        "completed_at": r.get::<_, Option<String>>(8)?,
                        "archived_at": r.get::<_, Option<String>>(9)?,
                        "diablo_marked_at": r.get::<_, Option<String>>(10)?,
                        "cadence": r.get::<_, Option<String>>(11)?,
                        "assignee": r.get::<_, String>(12)?,
                        "lane": r.get::<_, String>(13)?,
                        "remind_minutes": r.get::<_, Option<i64>>(14)?,
                        "reminded_at": r.get::<_, Option<String>>(15)?,
                        "created_at": r.get::<_, String>(16)?,
                        "updated_at": r.get::<_, String>(17)?,
                        "column_sync_id": r.get::<_, String>(19)?,
                        "board_sync_id": r.get::<_, String>(20)?,
                    });
                    Ok((id, sid, val))
                })
                .map_err(|_| "query".to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);
            for (id, existing_sid, payload) in rows {
                let sid = existing_sid.unwrap_or_else(|| Uuid::new_v4().to_string());
                let hlc = next_hlc(&cursor.last_hlc, device_id);
                cursor.last_hlc = hlc.clone();
                self.conn
                    .execute(
                        "UPDATE board_cards SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                        params![sid, hlc, id],
                    )
                    .map_err(|_| "update".to_string())?;
                self.insert_outbox("board_card", &sid, "upsert", &hlc, None, Some(&payload.to_string()))?;
                enqueued += 1;
            }
        }

        // 5. drafts
        {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT id, title, body, tags_json, created_at, updated_at, sync_id
                     FROM drafts WHERE deleted_at IS NULL",
                )
                .map_err(|_| "backfill drafts".to_string())?;
            let rows: Vec<(i64, Option<String>, Value)> = stmt
                .query_map([], |r| {
                    let id: i64 = r.get(0)?;
                    let sid: Option<String> = r.get(6)?;
                    let val = serde_json::json!({
                        "title": r.get::<_, String>(1)?,
                        "body": r.get::<_, String>(2)?,
                        "tags_json": r.get::<_, String>(3)?,
                        "created_at": r.get::<_, String>(4)?,
                        "updated_at": r.get::<_, String>(5)?,
                    });
                    Ok((id, sid, val))
                })
                .map_err(|_| "query".to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);
            for (id, existing_sid, payload) in rows {
                let sid = existing_sid.unwrap_or_else(|| Uuid::new_v4().to_string());
                let hlc = next_hlc(&cursor.last_hlc, device_id);
                cursor.last_hlc = hlc.clone();
                self.conn
                    .execute(
                        "UPDATE drafts SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                        params![sid, hlc, id],
                    )
                    .map_err(|_| "update".to_string())?;
                self.insert_outbox("draft", &sid, "upsert", &hlc, None, Some(&payload.to_string()))?;
                enqueued += 1;
            }
        }

        // 6. books (strictly excludes source_path!)
        {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT id, title, author, status, source_kind, source_url, updated_at, sync_id
                     FROM books WHERE deleted_at IS NULL",
                )
                .map_err(|_| "backfill books".to_string())?;
            let rows: Vec<(i64, String, Option<String>, Value)> = stmt
                .query_map([], |r| {
                    let id: i64 = r.get(0)?;
                    let title: String = r.get(1)?;
                    let sid: Option<String> = r.get(7)?;
                    let val = serde_json::json!({
                        "title": title,
                        "author": r.get::<_, String>(2)?,
                        "status": r.get::<_, String>(3)?,
                        "source_kind": r.get::<_, String>(4)?,
                        "source_url": r.get::<_, String>(5)?,
                        "updated_at": r.get::<_, String>(6)?,
                    });
                    Ok((id, title, sid, val))
                })
                .map_err(|_| "query".to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);
            for (id, title, existing_sid, payload) in rows {
                let is_seed = title == "How to Read a Book";
                let sid = existing_sid.unwrap_or_else(|| {
                    if is_seed {
                        "seed:book:how-to-read".to_string()
                    } else {
                        Uuid::new_v4().to_string()
                    }
                });
                let hlc = next_hlc(&cursor.last_hlc, device_id);
                cursor.last_hlc = hlc.clone();
                self.conn
                    .execute(
                        "UPDATE books SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                        params![sid, hlc, id],
                    )
                    .map_err(|_| "update".to_string())?;
                if enqueue_seeded || !is_seed {
                    self.insert_outbox("book", &sid, "upsert", &hlc, None, Some(&payload.to_string()))?;
                    enqueued += 1;
                }
            }
        }

        // 7. notes (deterministic seed:note:how-to-read-1 for seeded sample note)
        {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT n.id, n.content, n.location, n.created_at, n.updated_at, n.sync_id, b.sync_id
                     FROM notes n
                     JOIN books b ON b.id = n.book_id
                     WHERE n.deleted_at IS NULL",
                )
                .map_err(|_| "backfill notes".to_string())?;
            let rows: Vec<(i64, String, Option<String>, String, Value)> = stmt
                .query_map([], |r| {
                    let id: i64 = r.get(0)?;
                    let content: String = r.get(1)?;
                    let sid: Option<String> = r.get(5)?;
                    let book_sid: String = r.get(6)?;
                    let val = serde_json::json!({
                        "book_sync_id": book_sid,
                        "content": content,
                        "location": r.get::<_, String>(2)?,
                        "created_at": r.get::<_, String>(3)?,
                        "updated_at": r.get::<_, String>(4)?,
                    });
                    Ok((id, content, sid, book_sid, val))
                })
                .map_err(|_| "query".to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);
            for (id, content, existing_sid, book_sid, payload) in rows {
                let is_seed = book_sid == "seed:book:how-to-read"
                    && content.starts_with("Inspectional. The four levels");
                let sid = existing_sid.unwrap_or_else(|| {
                    if is_seed {
                        "seed:note:how-to-read-1".to_string()
                    } else {
                        Uuid::new_v4().to_string()
                    }
                });
                let hlc = next_hlc(&cursor.last_hlc, device_id);
                cursor.last_hlc = hlc.clone();
                self.conn
                    .execute(
                        "UPDATE notes SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                        params![sid, hlc, id],
                    )
                    .map_err(|_| "update".to_string())?;
                if enqueue_seeded || !is_seed {
                    self.insert_outbox("note", &sid, "upsert", &hlc, None, Some(&payload.to_string()))?;
                    enqueued += 1;
                }
            }
        }

        // 8. focus_sittings singleton (deterministic sync_id = "singleton:focus-sitting:1")
        {
            let row: Option<(String, Option<String>, String)> = self
                .conn
                .query_row(
                    "SELECT fs.body, bc.sync_id, fs.updated_at
                     FROM focus_sittings fs
                     LEFT JOIN board_cards bc ON bc.id = fs.pinned_card_id
                     WHERE fs.id = 1",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()
                .map_err(|_| "focus_sittings".to_string())?;
            if let Some((body, pinned_sid, updated_at)) = row {
                let sid = "singleton:focus-sitting:1";
                let hlc = next_hlc(&cursor.last_hlc, device_id);
                cursor.last_hlc = hlc.clone();
                self.conn
                    .execute(
                        "UPDATE focus_sittings SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = 1",
                        params![sid, hlc],
                    )
                    .map_err(|_| "update".to_string())?;
                if enqueue_seeded || !body.is_empty() || pinned_sid.is_some() {
                    let payload = serde_json::json!({
                        "body": body,
                        "pinned_card_sync_id": pinned_sid,
                        "updated_at": updated_at,
                    })
                    .to_string();
                    self.insert_outbox("focus_sitting", sid, "upsert", &hlc, None, Some(&payload))?;
                    enqueued += 1;
                }
            }
        }

        // 9. focus_lines & calendar_events
        {
            let mut stmt = self
                .conn
                .prepare("SELECT id, text, done, position, created_at, sync_id FROM focus_lines WHERE deleted_at IS NULL")
                .map_err(|_| "focus_lines".to_string())?;
            let rows: Vec<(i64, Option<String>, Value)> = stmt
                .query_map([], |r| {
                    Ok((
                        r.get(0)?,
                        r.get(5)?,
                        serde_json::json!({
                            "text": r.get::<_, String>(1)?,
                            "done": r.get::<_, i64>(2)? != 0,
                            "position": r.get::<_, i64>(3)?,
                            "created_at": r.get::<_, String>(4)?,
                        }),
                    ))
                })
                .map_err(|_| "q".to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);
            for (id, existing_sid, payload) in rows {
                let sid = existing_sid.unwrap_or_else(|| Uuid::new_v4().to_string());
                let hlc = next_hlc(&cursor.last_hlc, device_id);
                cursor.last_hlc = hlc.clone();
                let _ = self.conn.execute(
                    "UPDATE focus_lines SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                    params![sid, hlc, id],
                );
                self.insert_outbox("focus_line", &sid, "upsert", &hlc, None, Some(&payload.to_string()))?;
                enqueued += 1;
            }
        }
        {
            let mut stmt = self
                .conn
                .prepare("SELECT id, day, kind, text, at_time, created_at, updated_at, sync_id FROM calendar_events WHERE deleted_at IS NULL")
                .map_err(|_| "calendar_events".to_string())?;
            let rows: Vec<(i64, Option<String>, Value)> = stmt
                .query_map([], |r| {
                    Ok((
                        r.get(0)?,
                        r.get(7)?,
                        serde_json::json!({
                            "day": r.get::<_, String>(1)?,
                            "kind": r.get::<_, String>(2)?,
                            "text": r.get::<_, String>(3)?,
                            "at_time": r.get::<_, Option<String>>(4)?,
                            "created_at": r.get::<_, String>(5)?,
                            "updated_at": r.get::<_, String>(6)?,
                        }),
                    ))
                })
                .map_err(|_| "q".to_string())?
                .filter_map(Result::ok)
                .collect();
            drop(stmt);
            for (id, existing_sid, payload) in rows {
                let sid = existing_sid.unwrap_or_else(|| Uuid::new_v4().to_string());
                let hlc = next_hlc(&cursor.last_hlc, device_id);
                cursor.last_hlc = hlc.clone();
                let _ = self.conn.execute(
                    "UPDATE calendar_events SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3",
                    params![sid, hlc, id],
                );
                self.insert_outbox("calendar_event", &sid, "upsert", &hlc, None, Some(&payload.to_string()))?;
                enqueued += 1;
            }
        }

        // Mark initial_backfill = 1
        self.conn
            .execute(
                "INSERT INTO sync_cursor_state (id, last_pulled_seq, last_synced_at, initial_backfill, last_hlc)
                 VALUES (1, ?1, ?2, 1, ?3)
                 ON CONFLICT(id) DO UPDATE SET initial_backfill = 1, last_hlc = excluded.last_hlc",
                params![cursor.last_pulled_seq, cursor.last_synced_at, cursor.last_hlc],
            )
            .map_err(|_| "Failed to mark initial_backfill".to_string())?;

        Ok(enqueued)
    }

    fn insert_outbox(
        &self,
        entity_type: &str,
        entity_sync_id: &str,
        op: &str,
        hlc: &str,
        base_hlc: Option<&str>,
        payload_json: Option<&str>,
    ) -> Result<(), String> {
        let delta_id = Uuid::new_v4().to_string();
        let tier = topo_tier_for_entity(entity_type);
        self.conn
            .execute(
                "INSERT INTO sync_outbox (delta_id, topo_tier, entity_type, entity_sync_id, op, hlc, base_hlc, payload_json, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![delta_id, tier, entity_type, entity_sync_id, op, hlc, base_hlc, payload_json],
            )
            .map_err(|_| "Failed to enqueue sync delta".to_string())?;
        Ok(())
    }

    /// Applies one authenticated, decrypted remote delta via static Rust `match` dispatch (zero dynamic SQL).
    pub fn apply_remote_delta(&self, delta: &DecryptedRemoteDelta) -> Result<ApplyOutcome, String> {
        let effective_hlc = clamp_remote_hlc(&delta.hlc);
        let outcome = self.apply_single_delta(delta, &effective_hlc)?;
        if matches!(outcome, ApplyOutcome::Applied | ApplyOutcome::ConflictCopyCreated) {
            self.drain_deferred_deltas()?;
        }
        Ok(outcome)
    }

    fn defer_delta(&self, delta: &DecryptedRemoteDelta) -> Result<(), String> {
        let payload_str = delta.payload.as_ref().map(|v| v.to_string());
        self.conn
            .execute(
                "INSERT OR REPLACE INTO sync_deferred (delta_id, entity_type, entity_sync_id, op, hlc, base_hlc, device_name, payload_json, deferred_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![
                    delta.delta_id,
                    delta.entity_type,
                    delta.entity_sync_id,
                    delta.op,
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
        let mut stmt = self
            .conn
            .prepare(
                "SELECT delta_id, entity_type, entity_sync_id, op, hlc, base_hlc, device_name, payload_json
                 FROM sync_deferred ORDER BY deferred_at ASC LIMIT 100",
            )
            .map_err(|_| "Failed to read deferred deltas".to_string())?;
        let items: Vec<DecryptedRemoteDelta> = stmt
            .query_map([], |r| {
                let payload_str: Option<String> = r.get(7)?;
                let payload = payload_str.and_then(|s| serde_json::from_str(&s).ok());
                Ok(DecryptedRemoteDelta {
                    delta_id: r.get(0)?,
                    entity_type: r.get(1)?,
                    entity_sync_id: r.get(2)?,
                    op: r.get(3)?,
                    hlc: r.get(4)?,
                    base_hlc: r.get(5)?,
                    device_name: r.get(6)?,
                    payload,
                })
            })
            .map_err(|_| "query deferred".to_string())?
            .filter_map(Result::ok)
            .collect();
        drop(stmt);

        for item in items {
            let eff = clamp_remote_hlc(&item.hlc);
            if let Ok(outcome) = self.apply_single_delta(&item, &eff) {
                if outcome != ApplyOutcome::DeferredMissingParent {
                    let _ = self.conn.execute(
                        "DELETE FROM sync_deferred WHERE delta_id = ?1",
                        params![item.delta_id],
                    );
                }
            }
        }
        Ok(())
    }

    fn apply_single_delta(
        &self,
        delta: &DecryptedRemoteDelta,
        eff_hlc: &str,
    ) -> Result<ApplyOutcome, String> {
        match delta.entity_type.as_str() {
            "board_group" => self.apply_board_group(delta, eff_hlc),
            "board" => self.apply_board(delta, eff_hlc),
            "board_column" => self.apply_board_column(delta, eff_hlc),
            "board_card" => self.apply_board_card(delta, eff_hlc),
            "board_card_event" => self.apply_board_card_event(delta),
            "card_diablo_line" => self.apply_card_diablo_line(delta, eff_hlc),
            "calendar_event" => self.apply_calendar_event(delta, eff_hlc),
            "focus_sitting" => self.apply_focus_sitting(delta, eff_hlc),
            "focus_line" => self.apply_focus_line(delta, eff_hlc),
            "draft" => self.apply_draft(delta, eff_hlc),
            "book" => self.apply_book(delta, eff_hlc),
            "note" => self.apply_note(delta, eff_hlc),
            "highlight" => self.apply_highlight(delta, eff_hlc),
            _ => Err("Unknown sync entity_type".to_string()),
        }
    }

    fn apply_board_group(&self, d: &DecryptedRemoteDelta, hlc: &str) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM board_groups WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "db".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if d.op == "tombstone" {
            if let Some((id, _)) = local {
                self.conn
                    .execute(
                        "UPDATE board_groups SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                        params![hlc, id],
                    )
                    .map_err(|_| "tombstone".to_string())?;
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let name = p.get("name").and_then(Value::as_str).unwrap_or("Group");
        let position = p.get("position").and_then(Value::as_i64).unwrap_or(0);
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE board_groups SET name = ?1, position = ?2, sync_hlc = ?3, deleted_at = NULL WHERE id = ?4",
                    params![name, position, hlc, id],
                )
                .map_err(|_| "update".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO board_groups (name, position, sync_id, sync_hlc) VALUES (?1, ?2, ?3, ?4)",
                    params![name, position, d.entity_sync_id, hlc],
                )
                .map_err(|_| "insert".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_board(&self, d: &DecryptedRemoteDelta, hlc: &str) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM boards WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "db".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if d.op == "tombstone" {
            if let Some((id, _)) = local {
                self.conn
                    .execute(
                        "UPDATE boards SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                        params![hlc, id],
                    )
                    .map_err(|_| "tombstone".to_string())?;
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let name = p.get("name").and_then(Value::as_str).unwrap_or("Board");
        let position = p.get("position").and_then(Value::as_i64).unwrap_or(0);
        let group_sid = p.get("group_sync_id").and_then(Value::as_str).unwrap_or("seed:board-group:general");
        let group_id: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM board_groups WHERE sync_id = ?1",
                params![group_sid],
                |r| r.get(0),
            )
            .optional()
            .map_err(|_| "db".to_string())?;
        let Some(gid) = group_id else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE boards SET name = ?1, position = ?2, group_id = ?3, sync_hlc = ?4, deleted_at = NULL WHERE id = ?5",
                    params![name, position, gid, hlc, id],
                )
                .map_err(|_| "update".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO boards (name, position, group_id, sync_id, sync_hlc) VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![name, position, gid, d.entity_sync_id, hlc],
                )
                .map_err(|_| "insert".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_board_column(&self, d: &DecryptedRemoteDelta, hlc: &str) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM board_columns WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "db".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if d.op == "tombstone" {
            if let Some((id, _)) = local {
                self.conn
                    .execute(
                        "UPDATE board_columns SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                        params![hlc, id],
                    )
                    .map_err(|_| "tombstone".to_string())?;
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let name = p.get("name").and_then(Value::as_str).unwrap_or("Column");
        let position = p.get("position").and_then(Value::as_i64).unwrap_or(0);
        let board_sid = p.get("board_sync_id").and_then(Value::as_str).unwrap_or("");
        let board_id: Option<i64> = self
            .conn
            .query_row("SELECT id FROM boards WHERE sync_id = ?1", params![board_sid], |r| r.get(0))
            .optional()
            .map_err(|_| "db".to_string())?;
        let Some(bid) = board_id else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE board_columns SET name = ?1, position = ?2, board_id = ?3, sync_hlc = ?4, deleted_at = NULL WHERE id = ?5",
                    params![name, position, bid, hlc, id],
                )
                .map_err(|_| "update".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO board_columns (board_id, name, position, sync_id, sync_hlc) VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![bid, name, position, d.entity_sync_id, hlc],
                )
                .map_err(|_| "insert".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_board_card(&self, d: &DecryptedRemoteDelta, hlc: &str) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM board_cards WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "db".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if d.op == "tombstone" {
            if let Some((id, _)) = local {
                self.conn
                    .execute(
                        "UPDATE board_cards SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                        params![hlc, id],
                    )
                    .map_err(|_| "tombstone".to_string())?;
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let col_sid = p.get("column_sync_id").and_then(Value::as_str).unwrap_or("");
        let board_sid = p.get("board_sync_id").and_then(Value::as_str).unwrap_or("");
        let col_id: Option<i64> = self
            .conn
            .query_row("SELECT id FROM board_columns WHERE sync_id = ?1", params![col_sid], |r| r.get(0))
            .optional()
            .map_err(|_| "db".to_string())?;
        let board_id: Option<i64> = self
            .conn
            .query_row("SELECT id FROM boards WHERE sync_id = ?1", params![board_sid], |r| r.get(0))
            .optional()
            .map_err(|_| "db".to_string())?;
        let (Some(cid), Some(bid)) = (col_id, board_id) else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };

        let title = p.get("title").and_then(Value::as_str).unwrap_or("");
        let description = p.get("description").and_then(Value::as_str).unwrap_or("");
        let position = p.get("position").and_then(Value::as_i64).unwrap_or(0);
        let card_date = p.get("card_date").and_then(Value::as_str);
        let at_time = p.get("at_time").and_then(Value::as_str);
        let card_type = p.get("card_type").and_then(Value::as_str).unwrap_or("simple");
        let priority = p.get("priority").and_then(Value::as_str).unwrap_or("normal");
        let completed_at = p.get("completed_at").and_then(Value::as_str);
        let archived_at = p.get("archived_at").and_then(Value::as_str);
        let diablo_marked_at = p.get("diablo_marked_at").and_then(Value::as_str);
        let cadence = p.get("cadence").and_then(Value::as_str);
        let assignee = p.get("assignee").and_then(Value::as_str).unwrap_or("");
        let lane = p.get("lane").and_then(Value::as_str).unwrap_or("Today");
        let remind_minutes = p.get("remind_minutes").and_then(Value::as_i64);
        let reminded_at = p.get("reminded_at").and_then(Value::as_str);
        let created_at = p.get("created_at").and_then(Value::as_str).unwrap_or("");
        let updated_at = p.get("updated_at").and_then(Value::as_str).unwrap_or("");

        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE board_cards
                     SET board_id = ?1, column_id = ?2, title = ?3, description = ?4, position = ?5,
                         card_date = ?6, at_time = ?7, card_type = ?8, priority = ?9,
                         completed_at = ?10, archived_at = ?11, diablo_marked_at = ?12,
                         cadence = ?13, assignee = ?14, lane = ?15, remind_minutes = ?16,
                         reminded_at = ?17, updated_at = ?18, sync_hlc = ?19, deleted_at = NULL
                     WHERE id = ?20",
                    params![
                        bid, cid, title, description, position,
                        card_date, at_time, card_type, priority,
                        completed_at, archived_at, diablo_marked_at,
                        cadence, assignee, lane, remind_minutes,
                        reminded_at, updated_at, hlc, id
                    ],
                )
                .map_err(|_| "update card".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO board_cards (
                        board_id, column_id, title, description, position,
                        card_date, at_time, card_type, priority,
                        completed_at, archived_at, diablo_marked_at,
                        cadence, assignee, lane, remind_minutes, reminded_at,
                        created_at, updated_at, sync_id, sync_hlc
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)",
                    params![
                        bid, cid, title, description, position,
                        card_date, at_time, card_type, priority,
                        completed_at, archived_at, diablo_marked_at,
                        cadence, assignee, lane, remind_minutes, reminded_at,
                        created_at, updated_at, d.entity_sync_id, hlc
                    ],
                )
                .map_err(|_| "insert card".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_board_card_event(&self, d: &DecryptedRemoteDelta) -> Result<ApplyOutcome, String> {
        // Append-only union (ADR 0012): INSERT OR IGNORE by sync_id
        if d.op == "tombstone" {
            return Ok(ApplyOutcome::IgnoredOlder);
        }
        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let card_sid = p.get("card_sync_id").and_then(Value::as_str).unwrap_or("");
        let card_id: Option<i64> = self
            .conn
            .query_row("SELECT id FROM board_cards WHERE sync_id = ?1", params![card_sid], |r| r.get(0))
            .optional()
            .map_err(|_| "db".to_string())?;
        let Some(cid) = card_id else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };
        let kind = p.get("kind").and_then(Value::as_str).unwrap_or("edited");
        let field = p.get("field").and_then(Value::as_str).unwrap_or("");
        let translate_col = |raw: Option<&str>| -> Option<String> {
            let val = raw?;
            if field == "column" {
                if let Ok(Some(local_col)) = self
                    .conn
                    .query_row("SELECT id FROM board_columns WHERE sync_id = ?1", params![val], |r| r.get::<_, i64>(0))
                    .optional()
                {
                    return Some(local_col.to_string());
                }
            }
            Some(val.to_string())
        };
        let old_val = translate_col(p.get("old_value").and_then(Value::as_str));
        let new_val = translate_col(p.get("new_value").and_then(Value::as_str));
        let actor = p.get("actor").and_then(Value::as_str).unwrap_or("user");
        let created_at = p.get("created_at").and_then(Value::as_str).unwrap_or("");
        self.conn
            .execute(
                "INSERT OR IGNORE INTO board_card_events (card_id, kind, field, old_value, new_value, actor, created_at, sync_id, sync_hlc)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![cid, kind, field, old_val, new_val, actor, created_at, d.entity_sync_id, d.hlc],
            )
            .map_err(|_| "insert card event".to_string())?;
        Ok(ApplyOutcome::Applied)
    }

    fn apply_card_diablo_line(&self, d: &DecryptedRemoteDelta, hlc: &str) -> Result<ApplyOutcome, String> {
        if d.op == "tombstone" {
            let _ = self.conn.execute(
                "UPDATE card_diablo_lines SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE sync_id = ?2",
                params![hlc, d.entity_sync_id],
            );
            return Ok(ApplyOutcome::Applied);
        }
        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let card_sid = p.get("card_sync_id").and_then(Value::as_str).unwrap_or("");
        let card_id: Option<i64> = self
            .conn
            .query_row("SELECT id FROM board_cards WHERE sync_id = ?1", params![card_sid], |r| r.get(0))
            .optional()
            .map_err(|_| "db".to_string())?;
        let Some(cid) = card_id else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };
        let sender = p.get("sender").and_then(Value::as_str).unwrap_or("user");
        let body = p.get("body").and_then(Value::as_str).unwrap_or("");
        let created_at = p.get("created_at").and_then(Value::as_str).unwrap_or("");
        self.conn
            .execute(
                "INSERT OR IGNORE INTO card_diablo_lines (card_id, sender, body, created_at, sync_id, sync_hlc)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![cid, sender, body, created_at, d.entity_sync_id, hlc],
            )
            .map_err(|_| "insert diablo line".to_string())?;
        Ok(ApplyOutcome::Applied)
    }

    fn apply_calendar_event(&self, d: &DecryptedRemoteDelta, hlc: &str) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM calendar_events WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "db".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if d.op == "tombstone" {
            if let Some((id, _)) = local {
                let _ = self.conn.execute(
                    "UPDATE calendar_events SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                    params![hlc, id],
                );
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let day = p.get("day").and_then(Value::as_str).unwrap_or("");
        let kind = p.get("kind").and_then(Value::as_str).unwrap_or("event");
        let text = p.get("text").and_then(Value::as_str).unwrap_or("");
        let at_time = p.get("at_time").and_then(Value::as_str);
        let created_at = p.get("created_at").and_then(Value::as_str).unwrap_or("");
        let updated_at = p.get("updated_at").and_then(Value::as_str).unwrap_or("");
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE calendar_events SET day = ?1, kind = ?2, text = ?3, at_time = ?4, updated_at = ?5, sync_hlc = ?6, deleted_at = NULL WHERE id = ?7",
                    params![day, kind, text, at_time, updated_at, hlc, id],
                )
                .map_err(|_| "update".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO calendar_events (day, kind, text, at_time, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![day, kind, text, at_time, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "insert".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_focus_sitting(&self, d: &DecryptedRemoteDelta, hlc: &str) -> Result<ApplyOutcome, String> {
        // Singleton id=1: ignore tombstones so focus_sittings row 1 is never deleted
        if d.op == "tombstone" {
            return Ok(ApplyOutcome::IgnoredOlder);
        }
        let local_hlc: Option<String> = self
            .conn
            .query_row("SELECT sync_hlc FROM focus_sittings WHERE id = 1", [], |r| r.get(0))
            .optional()
            .map_err(|_| "db".to_string())?
            .flatten();
        if let Some(ref lhlc) = local_hlc {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let body = p.get("body").and_then(Value::as_str).unwrap_or("");
        let updated_at = p.get("updated_at").and_then(Value::as_str).unwrap_or("");
        let pinned_card_id: Option<i64> = match p.get("pinned_card_sync_id").and_then(Value::as_str) {
            Some(csid) if !csid.is_empty() => self
                .conn
                .query_row("SELECT id FROM board_cards WHERE sync_id = ?1", params![csid], |r| r.get(0))
                .optional()
                .map_err(|_| "db".to_string())?,
            _ => None,
        };
        self.conn
            .execute(
                "INSERT INTO focus_sittings (id, body, pinned_card_id, updated_at, sync_id, sync_hlc)
                 VALUES (1, ?1, ?2, ?3, 'singleton:focus-sitting:1', ?4)
                 ON CONFLICT(id) DO UPDATE SET
                    body = excluded.body,
                    pinned_card_id = excluded.pinned_card_id,
                    updated_at = excluded.updated_at,
                    sync_id = 'singleton:focus-sitting:1',
                    sync_hlc = excluded.sync_hlc,
                    deleted_at = NULL",
                params![body, pinned_card_id, updated_at, hlc],
            )
            .map_err(|_| "upsert focus_sitting".to_string())?;
        Ok(ApplyOutcome::Applied)
    }

    fn apply_focus_line(&self, d: &DecryptedRemoteDelta, hlc: &str) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM focus_lines WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "db".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if d.op == "tombstone" {
            if let Some((id, _)) = local {
                let _ = self.conn.execute(
                    "UPDATE focus_lines SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                    params![hlc, id],
                );
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let text = p.get("text").and_then(Value::as_str).unwrap_or("");
        let done = if p.get("done").and_then(Value::as_bool).unwrap_or(false) { 1 } else { 0 };
        let position = p.get("position").and_then(Value::as_i64).unwrap_or(0);
        let created_at = p.get("created_at").and_then(Value::as_str).unwrap_or("");
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE focus_lines SET text = ?1, done = ?2, position = ?3, sync_hlc = ?4, deleted_at = NULL WHERE id = ?5",
                    params![text, done, position, hlc, id],
                )
                .map_err(|_| "update".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO focus_lines (text, done, position, created_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![text, done, position, created_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "insert".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    /// Winning-device Conflict Copy for `drafts`: if local HLC > remote HLC AND remote.base_hlc != local.sync_hlc
    /// AND body differs, create deterministic Conflict Copy `conflict:<entity_sync_id>:<delta_id[..16]>` and enqueue.
    fn apply_draft(&self, d: &DecryptedRemoteDelta, hlc: &str) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, String, String, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, title, body, sync_hlc FROM drafts WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .map_err(|_| "db".to_string())?;

        if d.op == "tombstone" {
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

        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let remote_title = p.get("title").and_then(Value::as_str).unwrap_or("Untitled");
        let remote_body = p.get("body").and_then(Value::as_str).unwrap_or("");
        let tags_json = p.get("tags_json").and_then(Value::as_str).unwrap_or("[]");
        let created_at = p.get("created_at").and_then(Value::as_str).unwrap_or("");
        let updated_at = p.get("updated_at").and_then(Value::as_str).unwrap_or("");

        if let Some((id, _local_title, local_body, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                // Winning device detects true concurrent offline edit via base_hlc != local.sync_hlc
                let is_concurrent = d.base_hlc.as_deref() != Some(lhlc.as_str()) && remote_body != local_body;
                if is_concurrent && d.delta_id.len() >= 16 && d.delta_id.is_ascii() {
                    let conflict_sid = format!("conflict:{}:{}", d.entity_sync_id, &d.delta_id[..16]);
                    let losing_dev = sanitize_device_name(&d.device_name);
                    let conflict_title = format!("{remote_title} (Conflict from {losing_dev})");
                    let inserted = self
                        .conn
                        .execute(
                            "INSERT OR IGNORE INTO drafts (title, body, tags_json, created_at, updated_at, sync_id, sync_hlc)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                            params![conflict_title, remote_body, tags_json, created_at, updated_at, conflict_sid, lhlc],
                        )
                        .map_err(|_| "insert conflict copy".to_string())?;
                    if inserted == 1 {
                        let cp = serde_json::json!({
                            "title": conflict_title,
                            "body": remote_body,
                            "tags_json": tags_json,
                            "created_at": created_at,
                            "updated_at": updated_at,
                        })
                        .to_string();
                        let _ = self.insert_outbox("draft", &conflict_sid, "upsert", lhlc, None, Some(&cp));
                    }
                    return Ok(ApplyOutcome::ConflictCopyCreated);
                }
                return Ok(ApplyOutcome::IgnoredOlder);
            }
            self.conn
                .execute(
                    "UPDATE drafts SET title = ?1, body = ?2, tags_json = ?3, updated_at = ?4, sync_hlc = ?5, deleted_at = NULL WHERE id = ?6",
                    params![remote_title, remote_body, tags_json, updated_at, hlc, id],
                )
                .map_err(|_| "update draft".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO drafts (title, body, tags_json, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![remote_title, remote_body, tags_json, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "insert draft".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    /// Applies `books` metadata ONLY — strictly excludes `source_path` (defaults `""` on insert, preserved on update).
    fn apply_book(&self, d: &DecryptedRemoteDelta, hlc: &str) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM books WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "db".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if d.op == "tombstone" {
            if let Some((id, _)) = local {
                let _ = self.conn.execute(
                    "UPDATE books SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                    params![hlc, id],
                );
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let title = p.get("title").and_then(Value::as_str).unwrap_or("");
        let author = p.get("author").and_then(Value::as_str).unwrap_or("");
        let status = p.get("status").and_then(Value::as_str).unwrap_or("reading");
        let source_kind = p.get("source_kind").and_then(Value::as_str).unwrap_or("none");
        let source_url = p.get("source_url").and_then(Value::as_str).unwrap_or("");
        if !is_valid_source_url(source_url) {
            return Err("Rejected remote book with invalid source_url scheme".to_string());
        }
        let created_at = p
            .get("created_at")
            .and_then(Value::as_str)
            .unwrap_or_else(|| p.get("updated_at").and_then(Value::as_str).unwrap_or(""));
        let updated_at = p.get("updated_at").and_then(Value::as_str).unwrap_or("");
        if let Some((id, _)) = local {
            // Note: source_path is intentionally NOT touched on update
            self.conn
                .execute(
                    "UPDATE books SET title = ?1, author = ?2, status = ?3, source_kind = ?4, source_url = ?5, updated_at = ?6, sync_hlc = ?7, deleted_at = NULL WHERE id = ?8",
                    params![title, author, status, source_kind, source_url, updated_at, hlc, id],
                )
                .map_err(|_| "update book".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO books (title, author, status, source_kind, source_path, source_url, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, '', ?5, ?6, ?7, ?8, ?9)",
                    params![title, author, status, source_kind, source_url, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "insert book".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_note(&self, d: &DecryptedRemoteDelta, hlc: &str) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, i64, String, String, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, book_id, content, location, sync_hlc FROM notes WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .optional()
            .map_err(|_| "db".to_string())?;

        if d.op == "tombstone" {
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

        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let book_sid = p.get("book_sync_id").and_then(Value::as_str).unwrap_or("");
        let book_id: Option<i64> = self
            .conn
            .query_row("SELECT id FROM books WHERE sync_id = ?1", params![book_sid], |r| r.get(0))
            .optional()
            .map_err(|_| "db".to_string())?;
        let Some(bid) = book_id else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };
        let remote_content = p.get("content").and_then(Value::as_str).unwrap_or("");
        let location = p.get("location").and_then(Value::as_str).unwrap_or("");
        let created_at = p.get("created_at").and_then(Value::as_str).unwrap_or("");
        let updated_at = p.get("updated_at").and_then(Value::as_str).unwrap_or("");

        if let Some((id, local_bid, local_content, _loc, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                let is_concurrent = d.base_hlc.as_deref() != Some(lhlc.as_str()) && remote_content != local_content;
                if is_concurrent && d.delta_id.len() >= 16 && d.delta_id.is_ascii() {
                    let conflict_sid = format!("conflict:{}:{}", d.entity_sync_id, &d.delta_id[..16]);
                    let losing_dev = sanitize_device_name(&d.device_name);
                    let conflict_content = format!("[Conflict from {losing_dev}]\n\n{remote_content}");
                    let inserted = self
                        .conn
                        .execute(
                            "INSERT OR IGNORE INTO notes (book_id, content, location, created_at, updated_at, sync_id, sync_hlc)
                             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                            params![local_bid, conflict_content, location, created_at, updated_at, conflict_sid, lhlc],
                        )
                        .map_err(|_| "insert note conflict".to_string())?;
                    if inserted == 1 {
                        let cp = serde_json::json!({
                            "book_sync_id": book_sid,
                            "content": conflict_content,
                            "location": location,
                            "created_at": created_at,
                            "updated_at": updated_at,
                        })
                        .to_string();
                        let _ = self.insert_outbox("note", &conflict_sid, "upsert", lhlc, None, Some(&cp));
                    }
                    return Ok(ApplyOutcome::ConflictCopyCreated);
                }
                return Ok(ApplyOutcome::IgnoredOlder);
            }
            self.conn
                .execute(
                    "UPDATE notes SET book_id = ?1, content = ?2, location = ?3, updated_at = ?4, sync_hlc = ?5, deleted_at = NULL WHERE id = ?6",
                    params![bid, remote_content, location, updated_at, hlc, id],
                )
                .map_err(|_| "update note".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO notes (book_id, content, location, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![bid, remote_content, location, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "insert note".to_string())?;
        }
        Ok(ApplyOutcome::Applied)
    }

    fn apply_highlight(&self, d: &DecryptedRemoteDelta, hlc: &str) -> Result<ApplyOutcome, String> {
        let local: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, sync_hlc FROM highlights WHERE sync_id = ?1",
                params![d.entity_sync_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|_| "db".to_string())?;
        if let Some((_, Some(ref lhlc))) = local {
            if hlc <= lhlc.as_str() {
                return Ok(ApplyOutcome::IgnoredOlder);
            }
        }
        if d.op == "tombstone" {
            if let Some((id, _)) = local {
                let _ = self.conn.execute(
                    "UPDATE highlights SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2",
                    params![hlc, id],
                );
            }
            return Ok(ApplyOutcome::Applied);
        }
        let p = d.payload.as_ref().ok_or_else(|| "Missing payload".to_string())?;
        let book_sid = p.get("book_sync_id").and_then(Value::as_str).unwrap_or("");
        let book_id: Option<i64> = self
            .conn
            .query_row("SELECT id FROM books WHERE sync_id = ?1", params![book_sid], |r| r.get(0))
            .optional()
            .map_err(|_| "db".to_string())?;
        let Some(bid) = book_id else {
            self.defer_delta(d)?;
            return Ok(ApplyOutcome::DeferredMissingParent);
        };
        let note_id: Option<i64> = match p.get("note_sync_id").and_then(Value::as_str) {
            Some(nsid) if !nsid.is_empty() => self
                .conn
                .query_row("SELECT id FROM notes WHERE sync_id = ?1", params![nsid], |r| r.get(0))
                .optional()
                .map_err(|_| "db".to_string())?,
            _ => None,
        };
        let text = p.get("text").and_then(Value::as_str).unwrap_or("");
        let location = p.get("location").and_then(Value::as_str).unwrap_or("");
        let created_at = p.get("created_at").and_then(Value::as_str).unwrap_or("");
        let updated_at = p.get("updated_at").and_then(Value::as_str).unwrap_or("");
        if let Some((id, _)) = local {
            self.conn
                .execute(
                    "UPDATE highlights SET book_id = ?1, note_id = ?2, text = ?3, location = ?4, updated_at = ?5, sync_hlc = ?6, deleted_at = NULL WHERE id = ?7",
                    params![bid, note_id, text, location, updated_at, hlc, id],
                )
                .map_err(|_| "update highlight".to_string())?;
        } else {
            self.conn
                .execute(
                    "INSERT INTO highlights (book_id, note_id, text, location, created_at, updated_at, sync_id, sync_hlc)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![bid, note_id, text, location, created_at, updated_at, d.entity_sync_id, hlc],
                )
                .map_err(|_| "insert highlight".to_string())?;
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
        let _ = self.enqueue_sync_upsert_inner(entity_type, row_id, &device_id);
    }

    pub(crate) fn maybe_enqueue_focus_sitting(&self) {
        let Some(device_id) = self.sync_device_id() else {
            return;
        };
        let Ok(hlc) = self.advance_sync_hlc(&device_id) else {
            return;
        };
        let row: Option<(String, Option<i64>, String, Option<String>, Option<String>)> = self
            .conn
            .query_row(
                "SELECT body, pinned_card_id, updated_at, sync_id, sync_hlc FROM focus_sittings WHERE id = 1 AND deleted_at IS NULL",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .optional()
            .ok()
            .flatten();
        let Some((body, pinned_card_id, updated_at, existing_sid, base_hlc)) = row else {
            return;
        };
        let sid = existing_sid.unwrap_or_else(|| "seed:focus-sitting:main".to_string());
        let card_sid: Option<String> = pinned_card_id.and_then(|cid| {
            self.conn
                .query_row("SELECT sync_id FROM board_cards WHERE id = ?1", params![cid], |r| r.get(0))
                .optional()
                .ok()
                .flatten()
        });
        let _ = self.conn.execute(
            "UPDATE focus_sittings SET sync_id = ?1, sync_hlc = ?2 WHERE id = 1",
            params![sid, hlc],
        );
        let payload = serde_json::json!({
            "body": body,
            "pinned_card_sync_id": card_sid,
            "updated_at": updated_at,
        })
        .to_string();
        let _ = self.insert_outbox(
            "focus_sitting",
            &sid,
            "upsert",
            &hlc,
            base_hlc.as_deref(),
            Some(&payload),
        );
    }

    /// Soft-deletes a synced row and enqueues a `delete` delta when Sync is active.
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
        let hlc = self.advance_sync_hlc(&device_id)?;
        let query_sql = format!("SELECT sync_id, sync_hlc FROM {table} WHERE id = ?1");
        let existing: Option<(Option<String>, Option<String>)> = self
            .conn
            .query_row(&query_sql, params![row_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()
            .map_err(|_| "Failed to look up sync row for delete".to_string())?;
        let Some((sid_opt, base_hlc)) = existing else {
            return Ok(true);
        };
        let sid = sid_opt.unwrap_or_else(|| Uuid::new_v4().to_string());
        let update_sql = format!(
            "UPDATE {table} SET sync_id = ?1, sync_hlc = ?2, deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?3"
        );
        self.conn
            .execute(&update_sql, params![sid, hlc, row_id])
            .map_err(|_| "Failed to soft-delete synced row".to_string())?;
        self.insert_outbox(entity_type, &sid, "delete", &hlc, base_hlc.as_deref(), None)?;
        Ok(true)
    }

    fn ensure_row_sync_id(&self, table: &str, row_id: i64, hlc: &str) -> Result<(String, Option<String>), String> {
        let select_sql = format!("SELECT sync_id, sync_hlc FROM {table} WHERE id = ?1");
        let existing: Option<(Option<String>, Option<String>)> = self
            .conn
            .query_row(&select_sql, params![row_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()
            .map_err(|_| "sync lookup failed".to_string())?;
        let Some((sid_opt, prev_hlc)) = existing else {
            return Err("row not found".to_string());
        };
        let sid = sid_opt.unwrap_or_else(|| Uuid::new_v4().to_string());
        let update_sql = format!("UPDATE {table} SET sync_id = ?1, sync_hlc = ?2 WHERE id = ?3");
        self.conn
            .execute(&update_sql, params![sid, hlc, row_id])
            .map_err(|_| "sync stamp failed".to_string())?;
        Ok((sid, prev_hlc))
    }

    fn enqueue_sync_upsert_inner(
        &self,
        entity_type: &str,
        row_id: i64,
        device_id: &str,
    ) -> Result<(), String> {
        let hlc = self.advance_sync_hlc(device_id)?;
        match entity_type {
            "board_group" => {
                let (sid, base_hlc) = self.ensure_row_sync_id("board_groups", row_id, &hlc)?;
                let (name, position): (String, i64) = self
                    .conn
                    .query_row("SELECT name, position FROM board_groups WHERE id = ?1", params![row_id], |r| Ok((r.get(0)?, r.get(1)?)))
                    .map_err(|_| "read board_group".to_string())?;
                let payload = serde_json::json!({ "name": name, "position": position }).to_string();
                self.insert_outbox("board_group", &sid, "upsert", &hlc, base_hlc.as_deref(), Some(&payload))?;
            }
            "board" => {
                let (sid, base_hlc) = self.ensure_row_sync_id("boards", row_id, &hlc)?;
                let (name, position, group_sid): (String, i64, Option<String>) = self
                    .conn
                    .query_row(
                        "SELECT b.name, b.position, bg.sync_id FROM boards b LEFT JOIN board_groups bg ON bg.id = b.group_id WHERE b.id = ?1",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                    )
                    .map_err(|_| "read board".to_string())?;
                let payload = serde_json::json!({
                    "name": name,
                    "position": position,
                    "group_sync_id": group_sid.unwrap_or_else(|| "seed:board-group:general".to_string()),
                })
                .to_string();
                self.insert_outbox("board", &sid, "upsert", &hlc, base_hlc.as_deref(), Some(&payload))?;
            }
            "board_column" => {
                let (sid, base_hlc) = self.ensure_row_sync_id("board_columns", row_id, &hlc)?;
                let (name, position, board_sid): (String, i64, Option<String>) = self
                    .conn
                    .query_row(
                        "SELECT c.name, c.position, b.sync_id FROM board_columns c JOIN boards b ON b.id = c.board_id WHERE c.id = ?1",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                    )
                    .map_err(|_| "read board_column".to_string())?;
                let Some(bsid) = board_sid else { return Ok(()); };
                let payload = serde_json::json!({
                    "board_sync_id": bsid,
                    "name": name,
                    "position": position,
                })
                .to_string();
                self.insert_outbox("board_column", &sid, "upsert", &hlc, base_hlc.as_deref(), Some(&payload))?;
            }
            "board_card" => {
                let (sid, base_hlc) = self.ensure_row_sync_id("board_cards", row_id, &hlc)?;
                let payload_val: Option<Value> = self
                    .conn
                    .query_row(
                        "SELECT c.sync_id, k.title, k.position, k.card_date, k.at_time, k.description,
                                k.card_type, k.completed_at, k.archived_at, k.lane, k.diablo_marked_at,
                                k.remind_minutes, k.reminded_at, k.cadence, k.assignee, k.priority
                         FROM board_cards k
                         JOIN board_columns c ON c.id = k.column_id
                         WHERE k.id = ?1",
                        params![row_id],
                        |r| {
                            let col_sid: Option<String> = r.get(0)?;
                            Ok(col_sid.map(|csid| {
                                serde_json::json!({
                                    "column_sync_id": csid,
                                    "title": r.get::<_, String>(1).unwrap_or_default(),
                                    "position": r.get::<_, i64>(2).unwrap_or(0),
                                    "card_date": r.get::<_, Option<String>>(3).unwrap_or(None),
                                    "at_time": r.get::<_, Option<String>>(4).unwrap_or(None),
                                    "description": r.get::<_, Option<String>>(5).unwrap_or(None),
                                    "card_type": r.get::<_, String>(6).unwrap_or_else(|_| "simple".to_string()),
                                    "completed_at": r.get::<_, Option<String>>(7).unwrap_or(None),
                                    "archived_at": r.get::<_, Option<String>>(8).unwrap_or(None),
                                    "lane": r.get::<_, String>(9).unwrap_or_default(),
                                    "diablo_marked_at": r.get::<_, Option<String>>(10).unwrap_or(None),
                                    "remind_minutes": r.get::<_, Option<i64>>(11).unwrap_or(None),
                                    "reminded_at": r.get::<_, Option<String>>(12).unwrap_or(None),
                                    "cadence": r.get::<_, Option<String>>(13).unwrap_or(None),
                                    "assignee": r.get::<_, Option<String>>(14).unwrap_or(None),
                                    "priority": r.get::<_, Option<i64>>(15).unwrap_or(None),
                                })
                            }))
                        },
                    )
                    .map_err(|_| "read board_card".to_string())?;
                if let Some(pv) = payload_val {
                    self.insert_outbox("board_card", &sid, "upsert", &hlc, base_hlc.as_deref(), Some(&pv.to_string()))?;
                }
            }
            "board_card_event" => {
                let (sid, base_hlc) = self.ensure_row_sync_id("board_card_events", row_id, &hlc)?;
                let row: Option<(Option<String>, String, Option<String>, Option<String>, String)> = self
                    .conn
                    .query_row(
                        "SELECT k.sync_id, e.field, e.old_value, e.new_value, e.at
                         FROM board_card_events e JOIN board_cards k ON k.id = e.card_id WHERE e.id = ?1",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
                    )
                    .optional()
                    .map_err(|_| "read card event".to_string())?;
                if let Some((Some(card_sid), field, old_val, new_val, at)) = row {
                    let payload = serde_json::json!({
                        "card_sync_id": card_sid,
                        "field": field,
                        "old_value": old_val,
                        "new_value": new_val,
                        "at": at,
                    })
                    .to_string();
                    self.insert_outbox("board_card_event", &sid, "upsert", &hlc, base_hlc.as_deref(), Some(&payload))?;
                }
            }
            "card_diablo_line" => {
                let (sid, base_hlc) = self.ensure_row_sync_id("card_diablo_lines", row_id, &hlc)?;
                let row: Option<(Option<String>, String, String)> = self
                    .conn
                    .query_row(
                        "SELECT k.sync_id, l.role, l.content FROM card_diablo_lines l JOIN board_cards k ON k.id = l.card_id WHERE l.id = ?1",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                    )
                    .optional()
                    .map_err(|_| "read diablo line".to_string())?;
                if let Some((Some(card_sid), role, content)) = row {
                    let payload = serde_json::json!({
                        "card_sync_id": card_sid,
                        "role": role,
                        "content": content,
                    })
                    .to_string();
                    self.insert_outbox("card_diablo_line", &sid, "upsert", &hlc, base_hlc.as_deref(), Some(&payload))?;
                }
            }
            "calendar_event" => {
                let (sid, base_hlc) = self.ensure_row_sync_id("calendar_events", row_id, &hlc)?;
                let (day, kind, text, at_time): (String, String, String, Option<String>) = self
                    .conn
                    .query_row(
                        "SELECT day, kind, text, at_time FROM calendar_events WHERE id = ?1",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                    )
                    .map_err(|_| "read calendar_event".to_string())?;
                let payload = serde_json::json!({
                    "day": day,
                    "kind": kind,
                    "text": text,
                    "at_time": at_time,
                })
                .to_string();
                self.insert_outbox("calendar_event", &sid, "upsert", &hlc, base_hlc.as_deref(), Some(&payload))?;
            }
            "focus_line" => {
                let (sid, base_hlc) = self.ensure_row_sync_id("focus_lines", row_id, &hlc)?;
                let (text, done, position, created_at, updated_at): (String, i64, i64, String, String) = self
                    .conn
                    .query_row(
                        "SELECT text, done, position, created_at, updated_at FROM focus_lines WHERE id = ?1",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
                    )
                    .map_err(|_| "read focus_line".to_string())?;
                let payload = serde_json::json!({
                    "text": text,
                    "done": done != 0,
                    "position": position,
                    "created_at": created_at,
                    "updated_at": updated_at,
                })
                .to_string();
                self.insert_outbox("focus_line", &sid, "upsert", &hlc, base_hlc.as_deref(), Some(&payload))?;
            }
            "draft" => {
                let (sid, base_hlc) = self.ensure_row_sync_id("drafts", row_id, &hlc)?;
                let (title, body, folder, tags_json, updated_at): (String, String, String, String, String) = self
                    .conn
                    .query_row(
                        "SELECT title, body, folder, tags_json, updated_at FROM drafts WHERE id = ?1",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
                    )
                    .map_err(|_| "read draft".to_string())?;
                let payload = serde_json::json!({
                    "title": title,
                    "body": body,
                    "folder": folder,
                    "tags_json": tags_json,
                    "updated_at": updated_at,
                })
                .to_string();
                self.insert_outbox("draft", &sid, "upsert", &hlc, base_hlc.as_deref(), Some(&payload))?;
            }
            "book" => {
                let (sid, base_hlc) = self.ensure_row_sync_id("books", row_id, &hlc)?;
                // Intentionally excludes `source_path` (Spec 4.2 §3.2)
                let (title, author, status, source_kind, source_url, created_at, updated_at): (
                    String,
                    String,
                    String,
                    String,
                    String,
                    String,
                    String,
                ) = self
                    .conn
                    .query_row(
                        "SELECT title, author, status, source_kind, source_url, created_at, updated_at FROM books WHERE id = ?1",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?)),
                    )
                    .map_err(|_| "read book".to_string())?;
                let payload = serde_json::json!({
                    "title": title,
                    "author": author,
                    "status": status,
                    "source_kind": source_kind,
                    "source_url": source_url,
                    "created_at": created_at,
                    "updated_at": updated_at,
                })
                .to_string();
                self.insert_outbox("book", &sid, "upsert", &hlc, base_hlc.as_deref(), Some(&payload))?;
            }
            "note" => {
                let (sid, base_hlc) = self.ensure_row_sync_id("notes", row_id, &hlc)?;
                let row: Option<(Option<String>, String, String, String)> = self
                    .conn
                    .query_row(
                        "SELECT b.sync_id, n.content, n.location, n.updated_at FROM notes n JOIN books b ON b.id = n.book_id WHERE n.id = ?1",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                    )
                    .optional()
                    .map_err(|_| "read note".to_string())?;
                if let Some((Some(book_sid), content, location, updated_at)) = row {
                    let payload = serde_json::json!({
                        "book_sync_id": book_sid,
                        "content": content,
                        "location": location,
                        "updated_at": updated_at,
                    })
                    .to_string();
                    self.insert_outbox("note", &sid, "upsert", &hlc, base_hlc.as_deref(), Some(&payload))?;
                }
            }
            "highlight" => {
                let (sid, base_hlc) = self.ensure_row_sync_id("highlights", row_id, &hlc)?;
                let row: Option<(Option<String>, Option<String>, String, String, String, String)> = self
                    .conn
                    .query_row(
                        "SELECT b.sync_id, n.sync_id, h.text, h.location, h.created_at, h.updated_at
                         FROM highlights h
                         JOIN books b ON b.id = h.book_id
                         LEFT JOIN notes n ON n.id = h.note_id
                         WHERE h.id = ?1",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
                    )
                    .optional()
                    .map_err(|_| "read highlight".to_string())?;
                if let Some((Some(book_sid), note_sid, text, location, created_at, updated_at)) = row {
                    let payload = serde_json::json!({
                        "book_sync_id": book_sid,
                        "note_sync_id": note_sid,
                        "text": text,
                        "location": location,
                        "created_at": created_at,
                        "updated_at": updated_at,
                    })
                    .to_string();
                    self.insert_outbox("highlight", &sid, "upsert", &hlc, base_hlc.as_deref(), Some(&payload))?;
                }
            }
            _ => {}
        }
        Ok(())
    }
}
