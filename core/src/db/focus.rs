use rusqlite::{OptionalExtension, params};

use super::*;

impl Store {
    /// List Focus lines in position order, newest first when positions match.
    pub fn list_focus_lines(&self) -> Result<Vec<FocusLine>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, text, done, position, created_at, updated_at
                 FROM focus_lines
                 WHERE deleted_at IS NULL
                 ORDER BY position ASC, id DESC",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([], |row| {
                let done_int: i64 = row.get(2)?;
                Ok(FocusLine {
                    id: row.get(0)?,
                    text: row.get(1)?,
                    done: done_int != 0,
                    position: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Add one Focus line at the top of the sheet.
    pub fn add_focus_line(&self, text: &str) -> Result<FocusLine, String> {
        let trimmed = text.trim();
        if trimmed.is_empty() {
            return Err("A Focus line needs text.".to_string());
        }
        let min_pos: Option<i64> = self
            .conn
            .query_row("SELECT MIN(position) FROM focus_lines WHERE deleted_at IS NULL", [], |row| row.get(0))
            .map_err(|err| err.to_string())?;
        let next_pos = min_pos.map_or(0, |pos| pos - 1);
        self.conn
            .execute(
                "INSERT INTO focus_lines (text, done, position, created_at, updated_at)
                 SELECT ?1, 0, ?2, stamp, stamp
                 FROM (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AS stamp)",
                params![trimmed, next_pos],
            )
            .map_err(|err| err.to_string())?;
        let id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("focus_line", id);
        self.focus_line(id)
    }

    /// Mark one Focus line open or done.
    pub fn set_focus_line_done(&self, id: i64, done: bool) -> Result<FocusLine, String> {
        let changed = self
            .conn
            .execute(
                "UPDATE focus_lines
                 SET done = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?2 AND deleted_at IS NULL",
                params![i64::from(done), id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No Focus line with id {id}"));
        }
        self.maybe_enqueue_sync_upsert("focus_line", id);
        self.focus_line(id)
    }

    /// Edit the text of one Focus line.
    pub fn update_focus_line(&self, id: i64, text: &str) -> Result<FocusLine, String> {
        let trimmed = text.trim();
        if trimmed.is_empty() {
            return Err("A Focus line needs text.".to_string());
        }
        let changed = self
            .conn
            .execute(
                "UPDATE focus_lines
                 SET text = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?2 AND deleted_at IS NULL",
                params![trimmed, id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No Focus line with id {id}"));
        }
        self.maybe_enqueue_sync_upsert("focus_line", id);
        self.focus_line(id)
    }

    /// Delete one Focus line.
    pub fn delete_focus_line(&self, id: i64) -> Result<(), String> {
        let _ = self.focus_line(id)?;
        if self.maybe_soft_delete_sync_row("focus_lines", "focus_line", id)? {
            return Ok(());
        }
        self.conn
            .execute("DELETE FROM focus_lines WHERE id = ?1", [id])
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    /// Reorder Focus sheet lines to match `ordered_ids` (rejecting duplicates and > 512 items).
    pub fn reorder_focus_lines(&self, ordered_ids: &[i64]) -> Result<Vec<FocusLine>, String> {
        const MAX_REORDER_FOCUS_LINES: usize = 512;
        if ordered_ids.len() > MAX_REORDER_FOCUS_LINES {
            return Err("Cannot reorder more than 512 Focus lines at once.".to_string());
        }
        let mut seen = std::collections::HashSet::with_capacity(ordered_ids.len());
        for &id in ordered_ids {
            if !seen.insert(id) {
                return Err(format!("Duplicate Focus line id {id} in reorder request."));
            }
        }
        if ordered_ids.is_empty() {
            return self.list_focus_lines();
        }

        let existing = self.list_focus_lines()?;
        let existing_pos: std::collections::HashMap<i64, i64> = existing
            .iter()
            .map(|line| (line.id, line.position))
            .collect();

        let mut target_order: Vec<i64> = Vec::with_capacity(existing.len());
        let mut placed = std::collections::HashSet::with_capacity(existing.len());
        for &id in ordered_ids {
            if existing_pos.contains_key(&id) && placed.insert(id) {
                target_order.push(id);
            }
        }
        for line in &existing {
            if placed.insert(line.id) {
                target_order.push(line.id);
            }
        }

        let mut updated_ids: Vec<i64> = Vec::new();
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|err| err.to_string())?;
        for (idx, id) in target_order.iter().enumerate() {
            let new_pos = i64::try_from(idx).unwrap_or(i64::MAX);
            if existing_pos.get(id).copied() == Some(new_pos) {
                continue;
            }
            let changed = tx
                .execute(
                    "UPDATE focus_lines
                     SET position = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2 AND deleted_at IS NULL",
                    params![new_pos, id],
                )
                .map_err(|err| err.to_string())?;
            if changed > 0 {
                updated_ids.push(*id);
            }
        }
        tx.commit().map_err(|err| err.to_string())?;

        for id in updated_ids {
            self.maybe_enqueue_sync_upsert("focus_line", id);
        }
        self.list_focus_lines()
    }

    /// Return the current Focus sitting note and pinned board card strictly read-only.
    /// Returns a default empty sitting if row 1 does not yet exist, and clears archived/deleted
    /// pins in memory only without mutating SQLite.
    pub fn focus_sitting(&self) -> Result<FocusSitting, String> {
        let row: Option<(String, Option<i64>, String)> = self
            .conn
            .query_row(
                "SELECT body, pinned_card_id, updated_at FROM focus_sittings WHERE id = 1",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()
            .map_err(|err| err.to_string())?;
        let Some((body, pinned_card_id, updated_at)) = row else {
            return Ok(FocusSitting {
                id: 1,
                body: String::new(),
                pinned_card_id: None,
                updated_at: String::new(),
            });
        };
        let pinned_card_id = match pinned_card_id {
            Some(card_id) => {
                let active: i64 = self
                    .conn
                    .query_row(
                        "SELECT COUNT(*) FROM board_cards WHERE id = ?1 AND archived_at IS NULL AND deleted_at IS NULL",
                        [card_id],
                        |row| row.get(0),
                    )
                    .map_err(|err| err.to_string())?;
                if active > 0 { Some(card_id) } else { None }
            }
            None => None,
        };
        Ok(FocusSitting {
            id: 1,
            body,
            pinned_card_id,
            updated_at,
        })
    }

    /// Save the Focus sitting note body.
    pub fn save_focus_sitting(&self, body: &str) -> Result<FocusSitting, String> {
        self.ensure_focus_sitting_row()?;
        self.conn
            .execute(
                "UPDATE focus_sittings
                 SET body = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = 1",
                [body],
            )
            .map_err(|err| err.to_string())?;
        self.maybe_enqueue_focus_sitting();
        self.focus_sitting()
    }

    /// Atomically append one sanitized summary line (<= 500 chars; total body <= 64 KiB)
    /// to the singleton `focus_sittings` row inside `BEGIN IMMEDIATE` without clobbering edits.
    pub fn append_focus_sitting_line(&self, line: &str) -> Result<FocusSitting, String> {
        const MAX_LINE_CHARS: usize = 500;
        const MAX_BODY_BYTES: usize = 64 * 1024;
        let cleaned: String = line
            .chars()
            .map(|c| if c.is_control() { ' ' } else { c })
            .collect::<String>()
            .trim()
            .chars()
            .take(MAX_LINE_CHARS)
            .collect();
        if cleaned.is_empty() {
            return Err("Sprint summary line cannot be empty.".to_string());
        }
        let sitting = run_immediate_tx(&self.conn, || {
            self.ensure_focus_sitting_row()?;
            let current: String = self
                .conn
                .query_row("SELECT body FROM focus_sittings WHERE id = 1", [], |r| r.get(0))
                .map_err(|err| err.to_string())?;
            let next_body = if current.trim().is_empty() {
                cleaned.clone()
            } else {
                format!("{}\n{}", current.trim_end_matches('\n'), cleaned)
            };
            if next_body.len() > MAX_BODY_BYTES {
                return Err("Focus sitting log has reached its 64 KiB limit.".to_string());
            }
            self.conn
                .execute(
                    "UPDATE focus_sittings
                     SET body = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = 1",
                    [next_body],
                )
                .map_err(|err| err.to_string())?;
            if let Some(device_id) = self.sync_device_id_strict()? {
                self.enqueue_sync_upsert_inner(EntityType::FocusSitting, 1, &device_id)?;
            }
            self.focus_sitting()
        })?;
        Ok(sitting)
    }

    /// Pin or unpin one live board card on the Focus sitting.
    pub fn set_focus_pinned_card(&self, card_id: Option<i64>) -> Result<FocusSitting, String> {
        self.ensure_focus_sitting_row()?;
        if let Some(id) = card_id {
            let active: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM board_cards WHERE id = ?1 AND archived_at IS NULL AND deleted_at IS NULL",
                    [id],
                    |row| row.get(0),
                )
                .map_err(|err| err.to_string())?;
            if active == 0 {
                return Err(format!("No active board card with id {id}"));
            }
        }
        self.conn
            .execute(
                "UPDATE focus_sittings
                 SET pinned_card_id = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = 1",
                [card_id],
            )
            .map_err(|err| err.to_string())?;
        self.maybe_enqueue_focus_sitting();
        self.focus_sitting()
    }

    /// Create a board card from a Focus line and mark the Focus line done.
    pub fn graduate_focus_line(
        &self,
        line_id: i64,
        board_id: i64,
        column_id: i64,
    ) -> Result<BoardCard, String> {
        let line = self.focus_line(line_id)?;
        let card = self.add_board_card(board_id, column_id, &line.text)?;
        self.set_focus_line_done(line_id, true)?;
        Ok(card)
    }

    /// Merge legacy localStorage Focus lines and sitting note into SQLite without overwriting existing rows.
    pub fn import_focus_legacy(
        &self,
        lines: &[(String, bool)],
        sitting_body: &str,
    ) -> Result<Vec<FocusLine>, String> {
        run_immediate_tx(&self.conn, || {
            self.ensure_focus_sitting_row()?;
            let existing = self.list_focus_lines()?;
            let mut max_pos = existing
                .iter()
                .map(|line| line.position)
                .max()
                .unwrap_or(-1);
            let sync_device = self.sync_device_id_strict()?;
            for (raw_text, done) in lines {
                let trimmed = raw_text.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let duplicate = existing
                    .iter()
                    .any(|line| line.text.eq_ignore_ascii_case(trimmed));
                if duplicate {
                    continue;
                }
                max_pos += 1;
                self.conn
                    .execute(
                        "INSERT INTO focus_lines (text, done, position, created_at, updated_at)
                         SELECT ?1, ?2, ?3, stamp, stamp
                         FROM (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AS stamp)",
                        params![trimmed, i64::from(*done), max_pos],
                    )
                    .map_err(|err| err.to_string())?;
                let line_id = self.conn.last_insert_rowid();
                if let Some(ref device_id) = sync_device {
                    self.enqueue_sync_upsert_inner(EntityType::FocusLine, line_id, device_id)?;
                }
            }
            let current = self.focus_sitting()?;
            if current.body.trim().is_empty() && !sitting_body.trim().is_empty() {
                self.conn
                    .execute(
                        "UPDATE focus_sittings
                         SET body = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = 1",
                        [sitting_body],
                    )
                    .map_err(|err| err.to_string())?;
                if let Some(ref device_id) = sync_device {
                    self.enqueue_sync_upsert_inner(EntityType::FocusSitting, 1, device_id)?;
                }
            }
            self.list_focus_lines()
        })
    }

    fn focus_line(&self, id: i64) -> Result<FocusLine, String> {
        self.conn
            .query_row(
                "SELECT id, text, done, position, created_at, updated_at
                 FROM focus_lines WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                |row| {
                    let done_int: i64 = row.get(2)?;
                    Ok(FocusLine {
                        id: row.get(0)?,
                        text: row.get(1)?,
                        done: done_int != 0,
                        position: row.get(3)?,
                        created_at: row.get(4)?,
                        updated_at: row.get(5)?,
                    })
                },
            )
            .map_err(|_| format!("No Focus line with id {id}"))
    }

    fn ensure_focus_sitting_row(&self) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT OR IGNORE INTO focus_sittings (id, body, pinned_card_id, updated_at)
                 VALUES (1, '', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                [],
            )
            .map_err(|err| err.to_string())?;
        Ok(())
    }
}
