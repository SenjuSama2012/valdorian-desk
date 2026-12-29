fn db_card_err(_err: rusqlite::Error) -> String {
    "Board card database operation failed.".to_string()
}

use std::collections::{HashMap, HashSet};

use rusqlite::{params, Connection, OptionalExtension};

use super::agents::blank;
use super::sync_codec::{
    MAX_CARD_ASSIGNEES, decode_assignees_column, normalize_agent_pulse, normalize_assignee_key,
    normalize_assignees, normalize_mirror_fields,
};
use super::*;

const MAX_SNAPSHOT_TASKS: usize = 50;
const MAX_SNAPSHOT_ARCHIVES: usize = 50;
const MAX_PRIORITY_SHIFTS: usize = 99;
const MAX_BULK_CARDS: usize = 200;

macro_rules! card_sql {
    ($suffix:literal) => {
        concat!(
            "SELECT c.id, c.column_id, c.title, c.position, c.card_date, c.at_time, c.description, ",
            "c.card_type, c.board_id, b.name, c.completed_at, c.archived_at, c.lane, c.diablo_marked_at, ",
            "c.remind_minutes, c.reminded_at, c.cadence, c.assignee, c.priority, ",
            "c.assignees_json, c.external_source, c.external_key, c.agent_pulse, c.pulse_note, c.pulse_updated_at, ",
            "c.forgejo_ref, c.linked_doc_kind, c.linked_doc_ref, d.id ",
            "FROM board_cards c ",
            "JOIN boards b ON b.id = c.board_id ",
            "LEFT JOIN drafts d ON c.linked_doc_kind = 'draft' AND d.sync_id = c.linked_doc_ref AND d.deleted_at IS NULL ",
            $suffix
        )
    };
}

fn is_valid_forgejo_segment(seg: &str) -> bool {
    if seg.is_empty() || seg.len() > 64 {
        return false;
    }
    if seg == "." || seg == ".." || seg.starts_with('.') || seg.ends_with('.') {
        return false;
    }
    seg.bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'))
}

/// Validates and canonicalizes a Forgejo issue/PR reference of the form `owner/repo#number`.
/// `owner` and `repo` must be 1..=64 chars from `[A-Za-z0-9_.-]` (rejecting `.`, `..`, and
/// leading/trailing `.`), and `number` must be an unsigned integer in `1..=99_999_999` (no `+`).
pub fn validate_forgejo_ref(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let Some((repo_part, num_part)) = trimmed.split_once('#') else {
        return Err("Forgejo ref must be in the form owner/repo#number.".to_string());
    };
    let Some((owner, repo)) = repo_part.split_once('/') else {
        return Err("Forgejo ref must be in the form owner/repo#number.".to_string());
    };
    if !is_valid_forgejo_segment(owner) || !is_valid_forgejo_segment(repo) {
        return Err(
            "Forgejo owner and repo must be 1-64 chars of [A-Za-z0-9_.-] without leading or trailing dots."
                .to_string(),
        );
    }
    if num_part.is_empty() || !num_part.bytes().all(|b| b.is_ascii_digit()) {
        return Err("Forgejo issue/PR number must be digits between 1 and 99999999.".to_string());
    }
    let number: u64 = num_part
        .parse()
        .map_err(|_| "Forgejo issue/PR number must be between 1 and 99999999.".to_string())?;
    if !(1..=99_999_999).contains(&number) {
        return Err("Forgejo issue/PR number must be between 1 and 99999999.".to_string());
    }
    Ok(format!("{owner}/{repo}#{number}"))
}

impl Store {
    pub fn list_board_cards(&self, board_id: i64) -> Result<Vec<BoardCard>, String> {
        let _board = self.board(board_id)?;
        let mut statement = self
            .conn
            .prepare(card_sql!(
                "WHERE c.board_id = ?1 AND c.archived_at IS NULL AND c.deleted_at IS NULL AND b.deleted_at IS NULL ORDER BY c.position, c.id"
            ))
            .map_err(db_card_err)?;
        let rows = statement
            .query_map([board_id], map_card)
            .map_err(db_card_err)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(db_card_err)
    }

    pub fn add_board_card(
        &self,
        board_id: i64,
        column_id: i64,
        title: &str,
    ) -> Result<BoardCard, String> {
        let title = title.trim();
        if title.is_empty() {
            return Err("A card needs a title.".to_string());
        }
        let column = self.column(column_id)?;
        if column.board_id != board_id {
            return Err("A card stays on its board.".to_string());
        }
        let position = self.next_board_position(column_id)?;
        self.conn
            .execute(
                "INSERT INTO board_cards (lane, title, position, board_id, column_id, card_date, card_type, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, NULL, 'simple', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![column.name, title, position, board_id, column_id],
            )
            .map_err(db_card_err)?;
        let id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("board_card", id);
        self.board_card(id)
    }

    pub fn add_board_card_with_details(
        &self,
        board_id: i64,
        column_id: i64,
        title: &str,
        description: Option<&str>,
        priority: Option<i64>,
        assignees: Option<&[String]>,
    ) -> Result<BoardCard, String> {
        let title = title.trim();
        let title_len = title.chars().count();
        if title_len == 0 {
            return Err("A card needs a title.".to_string());
        }
        if title_len > 200 {
            return Err("Card title must be 200 characters or fewer.".to_string());
        }
        let clean_description = description
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if let Some(desc) = clean_description {
            if desc.chars().count() > 10_000 {
                return Err("Card description must be 10,000 characters or fewer.".to_string());
            }
        }
        if let Some(p) = priority {
            if !(1..=99).contains(&p) {
                return Err("Priority must be between 1 and 99.".to_string());
            }
        }
        let clean_assignees = match assignees {
            Some(list) => normalize_assignees(list)?,
            None => Vec::new(),
        };
        let primary_assignee = clean_assignees.first().cloned();
        let assignees_json = encode_assignees_json(&clean_assignees)?;

        let column = self.column(column_id)?;
        if column.board_id != board_id {
            return Err("A card stays on its board.".to_string());
        }

        let tx = self.conn.unchecked_transaction().map_err(db_card_err)?;
        let shifted_ids: Vec<i64> = {
            let mut stmt = tx
                .prepare(
                    "SELECT id FROM board_cards
                     WHERE column_id = ?1 AND archived_at IS NULL AND deleted_at IS NULL
                     ORDER BY position, id",
                )
                .map_err(db_card_err)?;
            let rows = stmt
                .query_map([column_id], |r| r.get(0))
                .map_err(db_card_err)?;
            rows.collect::<Result<Vec<_>, _>>().map_err(db_card_err)?
        };
        tx.execute(
            "UPDATE board_cards
             SET position = position + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             WHERE column_id = ?1 AND archived_at IS NULL AND deleted_at IS NULL",
            [column_id],
        )
        .map_err(db_card_err)?;
        tx.execute(
            "INSERT INTO board_cards (
                lane, title, description, priority, assignee, assignees_json,
                position, board_id, column_id, card_date, card_type, created_at, updated_at
             )
             VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6,
                0, ?7, ?8, NULL, 'simple',
                strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
             )",
            params![
                column.name,
                title,
                clean_description,
                priority,
                primary_assignee,
                assignees_json,
                board_id,
                column_id
            ],
        )
        .map_err(db_card_err)?;
        let id = tx.last_insert_rowid();
        tx.commit().map_err(db_card_err)?;

        self.maybe_enqueue_sync_upsert("board_card", id);
        for shifted_id in shifted_ids {
            self.maybe_enqueue_sync_upsert("board_card", shifted_id);
        }
        self.board_card(id)
    }

    pub fn move_board_card(
        &self,
        id: i64,
        column_id: i64,
        index: Option<i64>,
    ) -> Result<BoardCard, String> {
        let current = self.board_card(id)?;
        let column = self.column(column_id)?;
        if column.board_id != current.board_id {
            return Err("A card stays on its board.".to_string());
        }
        if current.column_id == column_id && index.is_none() {
            return Ok(current);
        }
        let rows = self.column_card_rows(column_id)?;
        let mut placed = Vec::new();
        let mut seen_open = 0_i64;
        let mut inserted = false;
        for (card_id, archived) in rows {
            if card_id == id {
                continue;
            }
            if let Some(slot) = index {
                if !inserted && !archived && seen_open == slot {
                    placed.push(id);
                    inserted = true;
                }
            }
            if !archived {
                seen_open += 1;
            }
            placed.push(card_id);
        }
        if index.is_none() || !inserted {
            placed.push(id);
        }
        for (position, card_id) in placed.iter().enumerate() {
            let position =
                i64::try_from(position).map_err(|_| "A column holds too many cards.".to_string())?;
            if *card_id == id {
                self.conn
                    .execute(
                        "UPDATE board_cards
                         SET column_id = ?1, lane = ?2, position = ?3, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = ?4",
                        params![column_id, column.name, position, id],
                    )
                    .map_err(db_card_err)?;
            } else {
                self.conn
                    .execute(
                        "UPDATE board_cards SET position = ?1 WHERE id = ?2",
                        params![position, card_id],
                    )
                    .map_err(db_card_err)?;
            }
            self.maybe_enqueue_sync_upsert("board_card", *card_id);
        }
        let next = self.board_card(id)?;
        let old_column = current.column_id.to_string();
        let new_column = next.column_id.to_string();
        let old_position = current.position.to_string();
        let new_position = next.position.to_string();
        self.record(id, "column", Some(&old_column), Some(&new_column))?;
        self.record(id, "position", Some(&old_position), Some(&new_position))?;
        Ok(next)
    }

    /// Atomically transfers an active (non-deleted, non-archived) card to another board and column.
    pub fn move_board_card_to_board(
        &self,
        card_id: i64,
        target_board_id: i64,
        target_column_id: i64,
    ) -> Result<BoardCard, String> {
        let current = self.board_card(card_id)?;
        if current.archived_at.is_some() {
            return Err("Archived cards cannot be moved to another board.".to_string());
        }
        let target_board = self.board(target_board_id)?;
        let target_column = self.column(target_column_id)?;
        if target_column.board_id != target_board_id {
            return Err("Target column does not belong to target board.".to_string());
        }

        self.conn
            .execute("SAVEPOINT move_board_card_to_board", [])
            .map_err(db_card_err)?;

        let result: Result<Vec<i64>, String> = (|| {
            let mut shifted_stmt = self
                .conn
                .prepare(
                    "SELECT id FROM board_cards
                     WHERE column_id = ?1 AND deleted_at IS NULL AND id != ?2",
                )
                .map_err(db_card_err)?;
            let shifted_ids = shifted_stmt
                .query_map(params![target_column_id, card_id], |row| row.get::<_, i64>(0))
                .map_err(db_card_err)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_card_err)?;

            self.conn
                .execute(
                    "UPDATE board_cards
                     SET position = position + 1
                     WHERE column_id = ?1 AND deleted_at IS NULL AND id != ?2",
                    params![target_column_id, card_id],
                )
                .map_err(db_card_err)?;

            let updated = self
                .conn
                .execute(
                    "UPDATE board_cards
                     SET board_id = ?1, column_id = ?2, lane = ?3, position = 0,
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?4 AND deleted_at IS NULL AND archived_at IS NULL",
                    params![target_board_id, target_column_id, target_column.name, card_id],
                )
                .map_err(db_card_err)?;
            if updated == 0 {
                return Err(format!("No active board card with id {card_id}"));
            }

            self.record(
                card_id,
                "board",
                Some(&current.board_name),
                Some(&target_board.name),
            )?;
            self.record(
                card_id,
                "column",
                Some(&current.lane),
                Some(&target_column.name),
            )?;

            Ok(shifted_ids)
        })();

        match result {
            Ok(shifted_ids) => {
                self.conn
                    .execute("RELEASE move_board_card_to_board", [])
                    .map_err(db_card_err)?;
                self.maybe_enqueue_sync_upsert("board_card", card_id);
                for shifted_id in shifted_ids {
                    self.maybe_enqueue_sync_upsert("board_card", shifted_id);
                }
                self.board_card(card_id)
            }
            Err(err) => {
                let _ = self
                    .conn
                    .execute("ROLLBACK TO move_board_card_to_board", []);
                let _ = self.conn.execute("RELEASE move_board_card_to_board", []);
                Err(err)
            }
        }
    }

    fn commit_audited_card_update(
        &self,
        id: i64,
        field: &str,
        old: Option<&str>,
        update: impl FnOnce(&Connection) -> rusqlite::Result<usize>,
        new_value: impl FnOnce(&BoardCard) -> Option<String>,
    ) -> Result<BoardCard, String> {
        update(&self.conn).map_err(db_card_err)?;
        self.maybe_enqueue_sync_upsert("board_card", id);
        let next = self.board_card(id)?;
        let new = new_value(&next);
        self.record(id, field, old, new.as_deref())?;
        Ok(next)
    }

    pub fn update_board_card(&self, id: i64, title: &str) -> Result<BoardCard, String> {
        let title = title.trim();
        if title.is_empty() {
            return Err("A card needs a title.".to_string());
        }
        let current = self.board_card(id)?;
        self.commit_audited_card_update(
            id,
            "title",
            Some(&current.title),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET title = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![title, id],
                )
            },
            |next| Some(next.title.clone()),
        )
    }

    pub fn set_board_card_date(&self, id: i64, day: Option<&str>) -> Result<BoardCard, String> {
        let current = self.board_card(id)?;
        let day = match day.map(str::trim).filter(|text| !text.is_empty()) {
            Some(day) => {
                calendar_day(day)?;
                Some(day.to_string())
            }
            None => None,
        };
        self.commit_audited_card_update(
            id,
            "date",
            current.card_date.as_deref(),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET card_date = ?1, reminded_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![day, id],
                )
            },
            |next| next.card_date.clone(),
        )
    }

    pub fn set_board_card_time(&self, id: i64, at: Option<&str>) -> Result<BoardCard, String> {
        let current = self.board_card(id)?;
        let at = match at.map(str::trim).filter(|text| !text.is_empty()) {
            Some(at) => {
                calendar_time(at)?;
                Some(at.to_string())
            }
            None => None,
        };
        self.commit_audited_card_update(
            id,
            "time",
            current.at_time.as_deref(),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET at_time = ?1, reminded_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![at, id],
                )
            },
            |next| next.at_time.clone(),
        )
    }

    pub fn set_board_card_description(&self, id: i64, description: &str) -> Result<BoardCard, String> {
        let current = self.board_card(id)?;
        let description = blank(Some(description));
        self.commit_audited_card_update(
            id,
            "description",
            current.description.as_deref(),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET description = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![description, id],
                )
            },
            |next| next.description.clone(),
        )
    }

    pub fn set_board_card_type(&self, id: i64, card_type: &str) -> Result<BoardCard, String> {
        if card_type != "simple" && card_type != "advanced" {
            return Err("A card is simple or advanced.".to_string());
        }
        let current = self.board_card(id)?;
        self.commit_audited_card_update(
            id,
            "type",
            Some(&current.card_type),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET card_type = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![card_type, id],
                )
            },
            |next| Some(next.card_type.clone()),
        )
    }

    pub fn set_board_card_cadence(&self, id: i64, cadence: Option<&str>) -> Result<BoardCard, String> {
        let cadence = match cadence.map(str::trim).filter(|text| !text.is_empty()) {
            Some("day" | "week" | "month") => cadence.map(str::trim),
            Some(_) => return Err("Cadence is day, week, or month.".to_string()),
            None => None,
        };
        let current = self.board_card(id)?;
        if current.cadence.as_deref() == cadence {
            return Ok(current);
        }
        self.commit_audited_card_update(
            id,
            "cadence",
            current.cadence.as_deref(),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET cadence = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![cadence, id],
                )
            },
            |next| next.cadence.clone(),
        )
    }

    pub fn set_board_card_assignee(&self, id: i64, assignee: Option<&str>) -> Result<BoardCard, String> {
        let list = match checked_assignee(assignee)? {
            Some(slug) => vec![slug],
            None => Vec::new(),
        };
        self.set_board_card_assignees(id, &list)
    }

    pub fn set_board_card_assignees(
        &self,
        id: i64,
        assignees: &[String],
    ) -> Result<BoardCard, String> {
        let clean = normalize_assignees(assignees)?;
        let current = self.board_card(id)?;
        if current.assignees == clean {
            return Ok(current);
        }
        let primary = clean.first().cloned();
        let assignees_json = encode_assignees_json(&clean)?;
        let old_summary = format_assignees_event(&current.assignees);
        self.commit_audited_card_update(
            id,
            "assignee",
            old_summary.as_deref(),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET assignee = ?1, assignees_json = ?2, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?3",
                    params![primary, assignees_json, id],
                )
            },
            |next| format_assignees_event(&next.assignees),
        )
    }

    pub fn add_board_card_assignee(&self, id: i64, assignee: &str) -> Result<BoardCard, String> {
        let slug = normalize_assignee_key(assignee)?;
        let current = self.board_card(id)?;
        if current.assignees.iter().any(|existing| existing == &slug) {
            return Ok(current);
        }
        if current.assignees.len() >= MAX_CARD_ASSIGNEES {
            return Err("A card can have at most 5 assignees.".to_string());
        }
        let mut next = current.assignees;
        next.push(slug);
        self.set_board_card_assignees(id, &next)
    }

    pub fn remove_board_card_assignee(&self, id: i64, assignee: &str) -> Result<BoardCard, String> {
        let slug = normalize_assignee_key(assignee)?;
        let current = self.board_card(id)?;
        if !current.assignees.iter().any(|existing| existing == &slug) {
            return Ok(current);
        }
        let next: Vec<String> = current
            .assignees
            .into_iter()
            .filter(|existing| existing != &slug)
            .collect();
        self.set_board_card_assignees(id, &next)
    }

    /// Sets a card's priority to 1 through 99, or clears it.
    pub fn set_board_card_priority(&self, id: i64, priority: Option<i64>) -> Result<BoardCard, String> {
        let priority = match priority {
            Some(value) if (1..=99).contains(&value) => Some(value),
            Some(_) => return Err("Priority is 1 through 99, or empty.".to_string()),
            None => None,
        };
        let current = self.board_card(id)?;
        if current.priority == priority {
            return Ok(current);
        }
        let old = current.priority.map(|value| value.to_string());
        self.commit_audited_card_update(
            id,
            "priority",
            old.as_deref(),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET priority = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![priority, id],
                )
            },
            |next| next.priority.map(|value| value.to_string()),
        )
    }

    /// Sets or clears a card's validated Forgejo issue/PR reference (`owner/repo#number`).
    pub fn set_board_card_forgejo_ref(
        &self,
        card_id: i64,
        forgejo_ref: Option<&str>,
    ) -> Result<BoardCard, String> {
        let normalized = match forgejo_ref.map(str::trim).filter(|s| !s.is_empty()) {
            Some(raw) => Some(validate_forgejo_ref(raw)?),
            None => None,
        };
        let current = self.board_card(card_id)?;
        if current.forgejo_ref == normalized {
            return Ok(current);
        }
        let old = current.forgejo_ref.clone();
        self.commit_audited_card_update(
            card_id,
            "forgejo_ref",
            old.as_deref(),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET forgejo_ref = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![normalized, card_id],
                )
            },
            |next| next.forgejo_ref.clone(),
        )
    }

    /// Sets or clears a card's two-way Content Pipeline Binding (`draft` sync_id or `vault` ref).
    /// When passed an integer draft id whose `sync_id` is NULL, backfills a UUID `sync_id` and
    /// enqueues a `Draft` sync upsert inside the same `BEGIN IMMEDIATE` transaction.
    pub fn set_board_card_linked_doc(
        &self,
        card_id: i64,
        doc_kind: Option<&str>,
        doc_ref: Option<&str>,
    ) -> Result<BoardCard, String> {
        let k_opt = doc_kind.map(str::trim).filter(|s| !s.is_empty());
        let r_opt = doc_ref.map(str::trim).filter(|s| !s.is_empty());
        let normalized_input = super::sync_codec::validate_linked_doc_pair(k_opt, r_opt)
            .map_err(|_| "Invalid linked document reference.".to_string())?;
        let sync_device = self.sync_device_id_strict()?;

        run_immediate_tx(&self.conn, || {
            let current = self.board_card(card_id)?;
            let resolved = match normalized_input {
                None => None,
                Some((k, r)) if k == "draft" => {
                    let sid = self.resolve_or_backfill_draft_sync_id_in_tx(
                        &r,
                        sync_device.as_deref(),
                    )?;
                    Some((k, sid))
                }
                Some(pair) => Some(pair),
            };
            let next_kind = resolved.as_ref().map(|(k, _)| k.as_str());
            let next_ref = resolved.as_ref().map(|(_, r)| r.as_str());
            if current.linked_doc_kind.as_deref() == next_kind
                && current.linked_doc_ref.as_deref() == next_ref
            {
                return Ok(current);
            }
            let old_val = current
                .linked_doc_kind
                .as_deref()
                .zip(current.linked_doc_ref.as_deref())
                .map(|(k, r)| format!("{k}:{r}"));
            let new_val = next_kind.zip(next_ref).map(|(k, r)| format!("{k}:{r}"));
            self.conn
                .execute(
                    "UPDATE board_cards
                     SET linked_doc_kind = ?1, linked_doc_ref = ?2,
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?3",
                    params![next_kind, next_ref, card_id],
                )
                .map_err(db_card_err)?;
            self.record_event_in_tx(
                card_id,
                "linked_doc",
                old_val.as_deref(),
                new_val.as_deref(),
            )?;
            if let Some(device_id) = sync_device.as_deref() {
                self.enqueue_sync_upsert_inner(EntityType::BoardCard, card_id, device_id)?;
            }
            self.board_card(card_id)
        })
    }

    /// Read-only list of open cards linked to a Lyceum Draft (`id` or `sync_id`) or Vault note.
    pub fn list_cards_for_linked_doc(
        &self,
        doc_kind: &str,
        doc_ref: &str,
    ) -> Result<Vec<LinkedBoardCardSummary>, String> {
        let Some((norm_kind, norm_ref)) =
            super::sync_codec::validate_linked_doc_pair(Some(doc_kind), Some(doc_ref))
                .map_err(|_| "Invalid linked document reference.".to_string())?
        else {
            return Ok(Vec::new());
        };
        let effective_ref = if norm_kind == "draft" {
            match self.resolve_draft_sync_id_readonly(&norm_ref)? {
                Some(sid) => sid,
                None => return Ok(Vec::new()),
            }
        } else {
            norm_ref
        };
        let mut stmt = self
            .conn
            .prepare(
                "SELECT c.id, c.board_id, b.name, c.column_id, col.name,
                        c.title, c.card_date, c.completed_at, c.updated_at
                 FROM board_cards c
                 JOIN boards b ON b.id = c.board_id
                 JOIN board_columns col ON col.id = c.column_id
                 WHERE c.deleted_at IS NULL
                   AND b.deleted_at IS NULL
                   AND col.deleted_at IS NULL
                   AND c.archived_at IS NULL
                   AND c.linked_doc_kind = ?1
                   AND c.linked_doc_ref = ?2
                 ORDER BY c.updated_at DESC, c.id DESC
                 LIMIT 50",
            )
            .map_err(db_card_err)?;
        let rows = stmt
            .query_map(params![norm_kind, effective_ref], |r| {
                Ok(LinkedBoardCardSummary {
                    card_id: r.get(0)?,
                    board_id: r.get(1)?,
                    board_name: r.get(2)?,
                    column_id: r.get(3)?,
                    column_name: r.get(4)?,
                    title: r.get(5)?,
                    card_date: r.get(6)?,
                    completed_at: r.get(7)?,
                    updated_at: r.get(8)?,
                })
            })
            .map_err(db_card_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_card_err)
    }

    /// Creates a board card in `(board_id, column_id)` pre-bound to a Draft or Vault note
    /// inside one atomic `BEGIN IMMEDIATE` transaction (excerpt capped at 500 chars).
    pub fn spawn_card_for_doc(
        &self,
        doc_kind: &str,
        doc_ref: &str,
        board_id: i64,
        column_id: i64,
        title: &str,
        excerpt: &str,
    ) -> Result<BoardCard, String> {
        let trimmed_title = title.trim();
        if trimmed_title.is_empty() {
            return Err("A card needs a title.".to_string());
        }
        let Some((norm_kind, norm_ref)) =
            super::sync_codec::validate_linked_doc_pair(Some(doc_kind), Some(doc_ref))
                .map_err(|_| "Invalid linked document reference.".to_string())?
        else {
            return Err("Invalid linked document reference.".to_string());
        };
        let clean_excerpt: String = excerpt.trim().chars().take(500).collect();
        let sync_device = self.sync_device_id_strict()?;

        run_immediate_tx(&self.conn, || {
            let effective_ref = if norm_kind == "draft" {
                self.resolve_or_backfill_draft_sync_id_in_tx(&norm_ref, sync_device.as_deref())?
            } else {
                norm_ref
            };
            let lane: String = self
                .conn
                .query_row(
                    "SELECT name FROM board_columns WHERE id = ?1 AND board_id = ?2 AND deleted_at IS NULL",
                    params![column_id, board_id],
                    |r| r.get(0),
                )
                .map_err(|_| "Target column was not found on that board.".to_string())?;
            let max_pos: i64 = self
                .conn
                .query_row(
                    "SELECT COALESCE(MAX(position), -1) FROM board_cards WHERE column_id = ?1 AND archived_at IS NULL AND deleted_at IS NULL",
                    [column_id],
                    |r| r.get(0),
                )
                .map_err(db_card_err)?;
            let desc_opt = if clean_excerpt.is_empty() {
                None
            } else {
                Some(clean_excerpt.as_str())
            };
            self.conn
                .execute(
                    "INSERT INTO board_cards (
                        board_id, column_id, title, description, position, lane, card_type,
                        linked_doc_kind, linked_doc_ref, created_at, updated_at
                     ) VALUES (
                        ?1, ?2, ?3, ?4, ?5, ?6, 'simple',
                        ?7, ?8, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     )",
                    params![
                        board_id,
                        column_id,
                        trimmed_title,
                        desc_opt,
                        max_pos + 1,
                        lane,
                        norm_kind,
                        effective_ref,
                    ],
                )
                .map_err(db_card_err)?;
            let card_id = self.conn.last_insert_rowid();
            let link_val = format!("{norm_kind}:{effective_ref}");
            self.record_event_in_tx(
                card_id,
                "linked_doc",
                None,
                Some(&link_val),
            )?;
            if let Some(device_id) = sync_device.as_deref() {
                self.enqueue_sync_upsert_inner(EntityType::BoardCard, card_id, device_id)?;
            }
            self.board_card(card_id)
        })
    }

    pub(super) fn resolve_or_backfill_draft_sync_id_in_tx(
        &self,
        raw_ref: &str,
        sync_device: Option<&str>,
    ) -> Result<String, String> {
        if let Ok(draft_id) = raw_ref.parse::<i64>() {
            if draft_id > 0 {
                let row: Option<Option<String>> = self
                    .conn
                    .query_row(
                        "SELECT sync_id FROM drafts WHERE id = ?1 AND deleted_at IS NULL",
                        [draft_id],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(db_card_err)?;
                let Some(existing_opt) = row else {
                    return Err(format!("No draft with id {draft_id}"));
                };
                if let Some(sid) = existing_opt.filter(|s| !s.trim().is_empty()) {
                    return Ok(sid);
                }
                let new_sid = uuid::Uuid::new_v4().to_string();
                self.conn
                    .execute(
                        "UPDATE drafts SET sync_id = ?1 WHERE id = ?2",
                        params![new_sid, draft_id],
                    )
                    .map_err(db_card_err)?;
                if let Some(device_id) = sync_device {
                    self.enqueue_sync_upsert_inner(EntityType::Draft, draft_id, device_id)?;
                }
                return Ok(new_sid);
            }
        }
        Ok(raw_ref.to_string())
    }

    pub(super) fn resolve_draft_sync_id_readonly(
        &self,
        raw_ref: &str,
    ) -> Result<Option<String>, String> {
        if let Ok(draft_id) = raw_ref.parse::<i64>() {
            if draft_id > 0 {
                let sid: Option<Option<String>> = self
                    .conn
                    .query_row(
                        "SELECT sync_id FROM drafts WHERE id = ?1 AND deleted_at IS NULL",
                        [draft_id],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(db_card_err)?;
                return Ok(sid.flatten().filter(|s| !s.trim().is_empty()));
            }
        }
        Ok(Some(raw_ref.to_string()))
    }

    /// Move a card and set its assignee in one savepoint, so neither write can land alone.
    pub fn place_board_card(
        &self,
        id: i64,
        column_id: i64,
        index: Option<i64>,
        assignee: Option<&str>,
    ) -> Result<BoardCard, String> {
        let assignee = checked_assignee(assignee)?;
        self.conn
            .execute("SAVEPOINT place_board_card", [])
            .map_err(db_card_err)?;
        if let Err(err) = self.move_board_card(id, column_id, index) {
            let _ = self.conn.execute("ROLLBACK TO place_board_card", []);
            let _ = self.conn.execute("RELEASE place_board_card", []);
            return Err(err);
        }
        match self.set_board_card_assignee(id, assignee.as_deref()) {
            Ok(card) => {
                self.conn
                    .execute("RELEASE place_board_card", [])
                    .map_err(db_card_err)?;
                Ok(card)
            }
            Err(err) => {
                let _ = self.conn.execute("ROLLBACK TO place_board_card", []);
                let _ = self.conn.execute("RELEASE place_board_card", []);
                Err(err)
            }
        }
    }

    /// Atomically move a card, update its multi-assignee list, apply a priority patch,
    /// and apply any neighbor priority shifts in a single SQLite transaction.
    pub fn place_board_card_with_assignees(
        &self,
        id: i64,
        column_id: i64,
        index: Option<i64>,
        assignees: &[String],
        priority: PriorityPatch,
        shifted_priorities: &[PriorityShift],
    ) -> Result<BoardCard, String> {
        let current = self.board_card(id)?;
        if current.archived_at.is_some() {
            return Err("Archived cards cannot be placed.".to_string());
        }
        if index.is_some_and(|slot| slot < 0) {
            return Err("Card index cannot be negative.".to_string());
        }
        let column = self.column(column_id)?;
        if column.board_id != current.board_id {
            return Err("A card stays on its board.".to_string());
        }
        let clean_assignees = normalize_assignees(assignees)?;
        let next_priority = match priority {
            PriorityPatch::Keep => current.priority,
            PriorityPatch::Clear => None,
            PriorityPatch::Set { value } => {
                if !(1..=99).contains(&value) {
                    return Err("Priority must be between 1 and 99.".to_string());
                }
                Some(value)
            }
        };
        if shifted_priorities.len() > MAX_PRIORITY_SHIFTS {
            return Err("Too many shifted priorities in one placement.".to_string());
        }
        let mut validated_shifts: Vec<(i64, Option<i64>, i64)> =
            Vec::with_capacity(shifted_priorities.len());
        let mut seen_shift_ids = HashSet::new();
        for shift in shifted_priorities {
            if !(1..=99).contains(&shift.priority) {
                return Err("Shifted priority must be between 1 and 99.".to_string());
            }
            if shift.id == id || !seen_shift_ids.insert(shift.id) {
                continue;
            }
            let target = self.board_card(shift.id)?;
            if target.board_id != current.board_id || target.archived_at.is_some() {
                return Err("Shifted priority card must be active on the same board.".to_string());
            }
            validated_shifts.push((shift.id, target.priority, shift.priority));
        }

        let primary_assignee = clean_assignees.first().cloned();
        let assignees_json = encode_assignees_json(&clean_assignees)?;
        let old_assignee_summary = format_assignees_event(&current.assignees);
        let new_assignee_summary = format_assignees_event(&clean_assignees);

        self.conn
            .execute("SAVEPOINT place_card_multi", [])
            .map_err(db_card_err)?;

        let result: Result<Vec<i64>, String> = (|| {
            let mut touched_ids = vec![id];
            if current.column_id != column_id || index.is_some() {
                let rows = self.column_card_rows(column_id)?;
                let mut placed = Vec::new();
                let mut seen_open = 0_i64;
                let mut inserted = false;
                for (card_id, archived) in rows {
                    if card_id == id {
                        continue;
                    }
                    if let Some(slot) = index {
                        if !inserted && !archived && seen_open == slot {
                            placed.push(id);
                            inserted = true;
                        }
                    }
                    if !archived {
                        seen_open += 1;
                    }
                    placed.push(card_id);
                }
                if index.is_none() || !inserted {
                    placed.push(id);
                }
                for (position, card_id) in placed.iter().enumerate() {
                    let position = i64::try_from(position)
                        .map_err(|_| "A column holds too many cards.".to_string())?;
                    if *card_id == id {
                        self.conn
                            .execute(
                                "UPDATE board_cards
                                 SET column_id = ?1, lane = ?2, position = ?3,
                                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                                 WHERE id = ?4",
                                params![column_id, column.name, position, id],
                            )
                            .map_err(db_card_err)?;
                    } else {
                        self.conn
                            .execute(
                                "UPDATE board_cards SET position = ?1 WHERE id = ?2",
                                params![position, card_id],
                            )
                            .map_err(db_card_err)?;
                        touched_ids.push(*card_id);
                    }
                }
                if current.column_id != column_id {
                    self.record(id, "column", Some(&current.lane), Some(&column.name))?;
                }
            }

            if current.assignees != clean_assignees {
                self.conn
                    .execute(
                        "UPDATE board_cards
                         SET assignee = ?1, assignees_json = ?2,
                             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = ?3",
                        params![primary_assignee, assignees_json, id],
                    )
                    .map_err(db_card_err)?;
                self.record(
                    id,
                    "assignee",
                    old_assignee_summary.as_deref(),
                    new_assignee_summary.as_deref(),
                )?;
            }

            if current.priority != next_priority {
                self.conn
                    .execute(
                        "UPDATE board_cards
                         SET priority = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = ?2",
                        params![next_priority, id],
                    )
                    .map_err(db_card_err)?;
                let old_p = current.priority.map(|v| v.to_string());
                let new_p = next_priority.map(|v| v.to_string());
                self.record(id, "priority", old_p.as_deref(), new_p.as_deref())?;
            }

            for (shift_id, old_p, new_p) in &validated_shifts {
                if *old_p == Some(*new_p) {
                    continue;
                }
                self.conn
                    .execute(
                        "UPDATE board_cards
                         SET priority = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = ?2",
                        params![new_p, shift_id],
                    )
                    .map_err(db_card_err)?;
                let old_str = old_p.map(|v| v.to_string());
                let new_str = new_p.to_string();
                self.record(*shift_id, "priority", old_str.as_deref(), Some(&new_str))?;
                touched_ids.push(*shift_id);
            }

            Ok(touched_ids)
        })();

        match result {
            Ok(touched_ids) => {
                self.conn
                    .execute("RELEASE place_card_multi", [])
                    .map_err(db_card_err)?;
                let mut enqueued = HashSet::new();
                for card_id in touched_ids {
                    if enqueued.insert(card_id) {
                        self.maybe_enqueue_sync_upsert("board_card", card_id);
                    }
                }
                self.board_card(id)
            }
            Err(err) => {
                let _ = self.conn.execute("ROLLBACK TO place_card_multi", []);
                let _ = self.conn.execute("RELEASE place_card_multi", []);
                Err(err)
            }
        }
    }

    /// List open (non-archived, non-deleted) cards assigned to a normalized assignee slug.
    pub fn list_assigned_cards(
        &self,
        assignee: &str,
        board_id: Option<i64>,
        include_completed: bool,
    ) -> Result<Vec<BoardCard>, String> {
        let slug = normalize_assignee_key(assignee)?;
        if let Some(bid) = board_id {
            let _ = self.board(bid)?;
        }
        let sql = match (board_id.is_some(), include_completed) {
            (false, false) => card_sql!(
                "WHERE c.archived_at IS NULL AND c.deleted_at IS NULL AND b.deleted_at IS NULL
                   AND c.completed_at IS NULL
                   AND (
                       (c.assignees_json IS NOT NULL AND json_valid(c.assignees_json)
                        AND EXISTS (SELECT 1 FROM json_each(c.assignees_json) WHERE LOWER(value) = ?1))
                       OR (c.assignees_json IS NULL AND LOWER(COALESCE(c.assignee, '')) = ?1)
                   )
                 ORDER BY COALESCE(c.priority, 999), c.updated_at DESC, c.id ASC
                 LIMIT 200"
            ),
            (false, true) => card_sql!(
                "WHERE c.archived_at IS NULL AND c.deleted_at IS NULL AND b.deleted_at IS NULL
                   AND (
                       (c.assignees_json IS NOT NULL AND json_valid(c.assignees_json)
                        AND EXISTS (SELECT 1 FROM json_each(c.assignees_json) WHERE LOWER(value) = ?1))
                       OR (c.assignees_json IS NULL AND LOWER(COALESCE(c.assignee, '')) = ?1)
                   )
                 ORDER BY COALESCE(c.priority, 999), c.updated_at DESC, c.id ASC
                 LIMIT 200"
            ),
            (true, false) => card_sql!(
                "WHERE c.board_id = ?2 AND c.archived_at IS NULL AND c.deleted_at IS NULL AND b.deleted_at IS NULL
                   AND c.completed_at IS NULL
                   AND (
                       (c.assignees_json IS NOT NULL AND json_valid(c.assignees_json)
                        AND EXISTS (SELECT 1 FROM json_each(c.assignees_json) WHERE LOWER(value) = ?1))
                       OR (c.assignees_json IS NULL AND LOWER(COALESCE(c.assignee, '')) = ?1)
                   )
                 ORDER BY COALESCE(c.priority, 999), c.updated_at DESC, c.id ASC
                 LIMIT 200"
            ),
            (true, true) => card_sql!(
                "WHERE c.board_id = ?2 AND c.archived_at IS NULL AND c.deleted_at IS NULL AND b.deleted_at IS NULL
                   AND (
                       (c.assignees_json IS NOT NULL AND json_valid(c.assignees_json)
                        AND EXISTS (SELECT 1 FROM json_each(c.assignees_json) WHERE LOWER(value) = ?1))
                       OR (c.assignees_json IS NULL AND LOWER(COALESCE(c.assignee, '')) = ?1)
                   )
                 ORDER BY COALESCE(c.priority, 999), c.updated_at DESC, c.id ASC
                 LIMIT 200"
            ),
        };
        let mut statement = self.conn.prepare(sql).map_err(db_card_err)?;
        let rows = if let Some(bid) = board_id {
            statement
                .query_map(params![slug, bid], map_card)
                .map_err(db_card_err)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_card_err)?
        } else {
            statement
                .query_map(params![slug], map_card)
                .map_err(db_card_err)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_card_err)?
        };
        Ok(rows)
    }

    /// Idempotently create or update one externally mirrored task card on `board_id`.
    pub fn upsert_mirrored_card(
        &self,
        board_id: i64,
        external_source: &str,
        input: &MirroredCardInput,
    ) -> Result<(BoardCard, bool), String> {
        let _board = self.board(board_id)?;
        let columns = self.list_columns(board_id)?;
        if columns.is_empty() {
            return Err("Board has no columns.".to_string());
        }
        let validated = validate_mirrored_input(external_source, input)?;
        let target_col = resolve_target_column(&columns, &validated.column_name);

        let tx = self.conn.unchecked_transaction().map_err(db_card_err)?;
        let existing: Option<(i64, i64, Option<String>)> = tx
            .query_row(
                "SELECT id, column_id, archived_at
                 FROM board_cards
                 WHERE board_id = ?1 AND external_source = ?2 AND external_key = ?3 AND deleted_at IS NULL
                 ORDER BY id ASC
                 LIMIT 1",
                params![board_id, validated.external_source, validated.external_key],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()
            .map_err(db_card_err)?;

        let mut shifted_ids: Vec<i64> = Vec::new();
        let (card_id, created) = if let Some((id, existing_col_id, archived_at)) = existing {
            let needs_reposition = existing_col_id != target_col.id || archived_at.is_some();
            if needs_reposition {
                let mut stmt = tx
                    .prepare(
                        "SELECT id FROM board_cards
                         WHERE column_id = ?1 AND id != ?2 AND archived_at IS NULL AND deleted_at IS NULL
                         ORDER BY position, id",
                    )
                    .map_err(db_card_err)?;
                shifted_ids = stmt
                    .query_map(params![target_col.id, id], |r| r.get(0))
                    .map_err(db_card_err)?
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(db_card_err)?;
                tx.execute(
                    "UPDATE board_cards
                     SET position = position + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE column_id = ?1 AND id != ?2 AND archived_at IS NULL AND deleted_at IS NULL",
                    params![target_col.id, id],
                )
                .map_err(db_card_err)?;
            }

            let cur_row: (
                Option<String>,
                Option<i64>,
                Option<String>,
                Option<String>,
                Option<String>,
                Option<String>,
                i64,
            ) = tx
                .query_row(
                    "SELECT description, priority, assignee, assignees_json, agent_pulse, pulse_note, position
                     FROM board_cards
                     WHERE id = ?1",
                    [id],
                    |r| {
                        Ok((
                            r.get(0)?,
                            r.get(1)?,
                            r.get(2)?,
                            r.get(3)?,
                            r.get(4)?,
                            r.get(5)?,
                            r.get(6)?,
                        ))
                    },
                )
                .map_err(db_card_err)?;

            let next_desc = match validated.description {
                FieldPatch::Keep => cur_row.0,
                FieldPatch::Clear => None,
                FieldPatch::Set(v) => Some(v),
            };
            let next_priority = match validated.priority {
                Some(p) => Some(p),
                None => cur_row.1,
            };
            let (next_assignee, next_assignees_json) = match validated.assignees {
                Some(list) => (list.first().cloned(), encode_assignees_json(&list)?),
                None => (cur_row.2, cur_row.3),
            };
            let next_pulse = match validated.agent_pulse {
                FieldPatch::Keep => cur_row.4,
                FieldPatch::Clear => None,
                FieldPatch::Set(v) => Some(v),
            };
            let next_pulse_note = match validated.pulse_note {
                FieldPatch::Keep => cur_row.5,
                FieldPatch::Clear => None,
                FieldPatch::Set(v) => Some(v),
            };
            let next_position = if needs_reposition { 0 } else { cur_row.6 };

            tx.execute(
                "UPDATE board_cards
                 SET column_id = ?1, lane = ?2, position = ?3, archived_at = NULL,
                     title = ?4, description = ?5, priority = ?6,
                     assignee = ?7, assignees_json = ?8,
                     agent_pulse = ?9, pulse_note = ?10,
                     pulse_updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?11",
                params![
                    target_col.id,
                    target_col.name,
                    next_position,
                    validated.title,
                    next_desc,
                    next_priority,
                    next_assignee,
                    next_assignees_json,
                    next_pulse,
                    next_pulse_note,
                    id
                ],
            )
            .map_err(db_card_err)?;
            (id, false)
        } else {
            let mut stmt = tx
                .prepare(
                    "SELECT id FROM board_cards
                     WHERE column_id = ?1 AND archived_at IS NULL AND deleted_at IS NULL
                     ORDER BY position, id",
                )
                .map_err(db_card_err)?;
            shifted_ids = stmt
                .query_map([target_col.id], |r| r.get(0))
                .map_err(db_card_err)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_card_err)?;
            tx.execute(
                "UPDATE board_cards
                 SET position = position + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE column_id = ?1 AND archived_at IS NULL AND deleted_at IS NULL",
                [target_col.id],
            )
            .map_err(db_card_err)?;

            let desc = match validated.description {
                FieldPatch::Set(v) => Some(v),
                _ => None,
            };
            let (primary_assignee, assignees_json) = match validated.assignees {
                Some(list) => (list.first().cloned(), encode_assignees_json(&list)?),
                None => (None, None),
            };
            let pulse = match validated.agent_pulse {
                FieldPatch::Set(v) => Some(v),
                _ => None,
            };
            let pulse_note = match validated.pulse_note {
                FieldPatch::Set(v) => Some(v),
                _ => None,
            };

            tx.execute(
                "INSERT INTO board_cards (
                    lane, title, description, priority, assignee, assignees_json,
                    position, board_id, column_id, card_date, card_type,
                    external_source, external_key, agent_pulse, pulse_note, pulse_updated_at,
                    created_at, updated_at
                 ) VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6,
                    0, ?7, ?8, NULL, 'simple',
                    ?9, ?10, ?11, ?12, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                    strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 )",
                params![
                    target_col.name,
                    validated.title,
                    desc,
                    validated.priority,
                    primary_assignee,
                    assignees_json,
                    board_id,
                    target_col.id,
                    validated.external_source,
                    validated.external_key,
                    pulse,
                    pulse_note
                ],
            )
            .map_err(db_card_err)?;
            (tx.last_insert_rowid(), true)
        };

        tx.commit().map_err(db_card_err)?;
        self.maybe_enqueue_sync_upsert("board_card", card_id);
        for sid in shifted_ids {
            self.maybe_enqueue_sync_upsert("board_card", sid);
        }
        Ok((self.board_card(card_id)?, created))
    }

    /// Reconcile a batch of up to 50 external tasks onto `board_id` in one atomic transaction
    /// with O(N+M) per-column position shifting.
    pub fn sync_kanban_snapshot(
        &self,
        board_id: i64,
        external_source: &str,
        tasks: &[MirroredCardInput],
        archive_missing: bool,
    ) -> Result<SnapshotSyncResult, String> {
        let _board = self.board(board_id)?;
        let columns = self.list_columns(board_id)?;
        if columns.is_empty() {
            return Err("Board has no columns.".to_string());
        }
        if tasks.len() > MAX_SNAPSHOT_TASKS {
            return Err("A kanban snapshot may contain at most 50 tasks.".to_string());
        }
        if tasks.is_empty() && archive_missing {
            return Err(
                "Refusing to archive all mirrored cards with an empty task list.".to_string(),
            );
        }
        let clean_source = normalize_mirror_fields(Some(external_source), Some("k"), None, None, None)?
            .external_source
            .ok_or_else(|| "external_source is required.".to_string())?;

        let mut validated_tasks = Vec::with_capacity(tasks.len());
        let mut seen_keys = HashSet::new();
        for task in tasks {
            let v = validate_mirrored_input(&clean_source, task)?;
            if !seen_keys.insert(v.external_key.clone()) {
                return Err(format!("Duplicate external_key '{}' in snapshot.", v.external_key));
            }
            let target_col = resolve_target_column(&columns, &v.column_name);
            validated_tasks.push((v, target_col.id, target_col.name.clone()));
        }

        let tx = self.conn.unchecked_transaction().map_err(db_card_err)?;

        // Map existing mirrored cards on this board for this source.
        struct ExistingMirror {
            id: i64,
            column_id: i64,
            archived_at: Option<String>,
            position: i64,
            description: Option<String>,
            priority: Option<i64>,
            assignee: Option<String>,
            assignees_json: Option<String>,
            agent_pulse: Option<String>,
            pulse_note: Option<String>,
        }
        let mut existing_by_key: HashMap<String, ExistingMirror> = HashMap::new();
        {
            let mut stmt = tx
                .prepare(
                    "SELECT id, external_key, column_id, archived_at, position,
                            description, priority, assignee, assignees_json, agent_pulse, pulse_note
                     FROM board_cards
                     WHERE board_id = ?1 AND external_source = ?2 AND external_key IS NOT NULL AND deleted_at IS NULL
                     ORDER BY id ASC",
                )
                .map_err(db_card_err)?;
            let rows = stmt
                .query_map(params![board_id, clean_source], |r| {
                    Ok((
                        r.get::<_, String>(1)?,
                        ExistingMirror {
                            id: r.get(0)?,
                            column_id: r.get(2)?,
                            archived_at: r.get(3)?,
                            position: r.get(4)?,
                            description: r.get(5)?,
                            priority: r.get(6)?,
                            assignee: r.get(7)?,
                            assignees_json: r.get(8)?,
                            agent_pulse: r.get(9)?,
                            pulse_note: r.get(10)?,
                        },
                    ))
                })
                .map_err(db_card_err)?;
            for item in rows {
                let (key, row) = item.map_err(db_card_err)?;
                existing_by_key.entry(key).or_insert(row);
            }
        }

        // Count K = inserted + moved_into_column + restored_into_column per target column.
        let mut col_shifts: HashMap<i64, i64> = HashMap::new();
        let mut moving_ids: HashSet<i64> = HashSet::new();
        for (v, target_col_id, _) in &validated_tasks {
            match existing_by_key.get(&v.external_key) {
                Some(ex) if ex.column_id == *target_col_id && ex.archived_at.is_none() => {}
                Some(ex) => {
                    *col_shifts.entry(*target_col_id).or_insert(0) += 1;
                    moving_ids.insert(ex.id);
                }
                None => {
                    *col_shifts.entry(*target_col_id).or_insert(0) += 1;
                }
            }
        }

        // Shift existing unaffected open cards once per affected column (+K).
        let mut shifted_ids: Vec<i64> = Vec::new();
        for (&col_id, &shift_k) in &col_shifts {
            if shift_k <= 0 {
                continue;
            }
            let mut stmt = tx
                .prepare(
                    "SELECT id FROM board_cards
                     WHERE column_id = ?1 AND archived_at IS NULL AND deleted_at IS NULL
                     ORDER BY position, id",
                )
                .map_err(db_card_err)?;
            let ids: Vec<i64> = stmt
                .query_map([col_id], |r| r.get(0))
                .map_err(db_card_err)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_card_err)?;
            for cid in ids {
                if moving_ids.contains(&cid) {
                    continue;
                }
                tx.execute(
                    "UPDATE board_cards
                     SET position = position + ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![shift_k, cid],
                )
                .map_err(db_card_err)?;
                shifted_ids.push(cid);
            }
        }

        let mut next_slot_by_col: HashMap<i64, i64> = HashMap::new();
        let mut created = 0usize;
        let mut updated = 0usize;
        let mut touched_card_ids: Vec<i64> = Vec::new();

        for (v, target_col_id, target_col_name) in validated_tasks {
            if let Some(ex) = existing_by_key.get(&v.external_key) {
                let needs_reposition = ex.column_id != target_col_id || ex.archived_at.is_some();
                let next_pos = if needs_reposition {
                    let slot = next_slot_by_col.entry(target_col_id).or_insert(0);
                    let pos = *slot;
                    *slot += 1;
                    pos
                } else {
                    ex.position
                };
                let next_desc = match v.description {
                    FieldPatch::Keep => ex.description.clone(),
                    FieldPatch::Clear => None,
                    FieldPatch::Set(val) => Some(val),
                };
                let next_priority = v.priority.or(ex.priority);
                let (next_assignee, next_assignees_json) = match v.assignees {
                    Some(list) => (list.first().cloned(), encode_assignees_json(&list)?),
                    None => (ex.assignee.clone(), ex.assignees_json.clone()),
                };
                let next_pulse = match v.agent_pulse {
                    FieldPatch::Keep => ex.agent_pulse.clone(),
                    FieldPatch::Clear => None,
                    FieldPatch::Set(val) => Some(val),
                };
                let next_pulse_note = match v.pulse_note {
                    FieldPatch::Keep => ex.pulse_note.clone(),
                    FieldPatch::Clear => None,
                    FieldPatch::Set(val) => Some(val),
                };

                tx.execute(
                    "UPDATE board_cards
                     SET column_id = ?1, lane = ?2, position = ?3, archived_at = NULL,
                         title = ?4, description = ?5, priority = ?6,
                         assignee = ?7, assignees_json = ?8,
                         agent_pulse = ?9, pulse_note = ?10,
                         pulse_updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?11",
                    params![
                        target_col_id,
                        target_col_name,
                        next_pos,
                        v.title,
                        next_desc,
                        next_priority,
                        next_assignee,
                        next_assignees_json,
                        next_pulse,
                        next_pulse_note,
                        ex.id
                    ],
                )
                .map_err(db_card_err)?;
                updated += 1;
                touched_card_ids.push(ex.id);
            } else {
                let slot = next_slot_by_col.entry(target_col_id).or_insert(0);
                let pos = *slot;
                *slot += 1;
                let desc = match v.description {
                    FieldPatch::Set(val) => Some(val),
                    _ => None,
                };
                let (primary_assignee, assignees_json) = match v.assignees {
                    Some(list) => (list.first().cloned(), encode_assignees_json(&list)?),
                    None => (None, None),
                };
                let pulse = match v.agent_pulse {
                    FieldPatch::Set(val) => Some(val),
                    _ => None,
                };
                let pulse_note = match v.pulse_note {
                    FieldPatch::Set(val) => Some(val),
                    _ => None,
                };

                tx.execute(
                    "INSERT INTO board_cards (
                        lane, title, description, priority, assignee, assignees_json,
                        position, board_id, column_id, card_date, card_type,
                        external_source, external_key, agent_pulse, pulse_note, pulse_updated_at,
                        created_at, updated_at
                     ) VALUES (
                        ?1, ?2, ?3, ?4, ?5, ?6,
                        ?7, ?8, ?9, NULL, 'simple',
                        ?10, ?11, ?12, ?13, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                        strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     )",
                    params![
                        target_col_name,
                        v.title,
                        desc,
                        v.priority,
                        primary_assignee,
                        assignees_json,
                        pos,
                        board_id,
                        target_col_id,
                        clean_source,
                        v.external_key,
                        pulse,
                        pulse_note
                    ],
                )
                .map_err(db_card_err)?;
                created += 1;
                touched_card_ids.push(tx.last_insert_rowid());
            }
        }

        let mut archived = 0usize;
        if archive_missing {
            let to_archive: Vec<i64> = existing_by_key
                .iter()
                .filter(|(k, ex)| ex.archived_at.is_none() && !seen_keys.contains(*k))
                .map(|(_, ex)| ex.id)
                .collect();
            if to_archive.len() > MAX_SNAPSHOT_ARCHIVES {
                return Err(
                    "Refusing to archive more than 50 mirrored cards in one snapshot.".to_string(),
                );
            }
            for archive_id in to_archive {
                tx.execute(
                    "UPDATE board_cards
                     SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?1",
                    [archive_id],
                )
                .map_err(db_card_err)?;
                archived += 1;
                touched_card_ids.push(archive_id);
            }
        }

        tx.commit().map_err(db_card_err)?;

        let mut enqueued = HashSet::new();
        for cid in touched_card_ids.iter().chain(shifted_ids.iter()) {
            if enqueued.insert(*cid) {
                self.maybe_enqueue_sync_upsert("board_card", *cid);
            }
        }

        Ok(SnapshotSyncResult {
            created,
            updated,
            archived,
            board_id,
            touched_card_ids,
        })
    }

    pub fn set_board_card_completed(&self, id: i64, completed: bool) -> Result<BoardCard, String> {
        let current = self.board_card(id)?;
        if completed {
            if let (Some(cadence), Some(day)) = (current.cadence.as_deref(), current.card_date.as_deref())
            {
                let next_day = advance_date(day, cadence)?;
                self.conn
                    .execute(
                        "UPDATE board_cards
                         SET card_date = ?1, completed_at = NULL, reminded_at = NULL,
                             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = ?2",
                        params![next_day, id],
                    )
                    .map_err(db_card_err)?;
                let next = self.board_card(id)?;
                self.maybe_enqueue_sync_upsert("board_card", id);
                self.record(id, "date", current.card_date.as_deref(), next.card_date.as_deref())?;
                return Ok(next);
            }
            if current.completed_at.is_some() {
                return Ok(current);
            }
            self.conn
                .execute(
                    "UPDATE board_cards
                     SET completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?1",
                    [id],
                )
                .map_err(db_card_err)?;
        } else if current.completed_at.is_none() {
            return Ok(current);
        } else {
            self.conn
                .execute(
                    "UPDATE board_cards
                     SET completed_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?1",
                    [id],
                )
                .map_err(db_card_err)?;
        }
        let next = self.board_card(id)?;
        self.maybe_enqueue_sync_upsert("board_card", id);
        self.record(
            id,
            "completion",
            current.completed_at.as_deref(),
            next.completed_at.as_deref(),
        )?;
        Ok(next)
    }

    pub fn set_board_card_diablo_mark(&self, id: i64, marked: bool) -> Result<BoardCard, String> {
        let current = self.board_card(id)?;
        if marked == current.diablo_marked_at.is_some() {
            return Ok(current);
        }
        self.commit_audited_card_update(
            id,
            "diablo",
            current.diablo_marked_at.as_deref(),
            |conn| {
                if marked {
                    conn.execute(
                        "UPDATE board_cards
                         SET diablo_marked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = ?1",
                        [id],
                    )
                } else {
                    conn.execute(
                        "UPDATE board_cards
                         SET diablo_marked_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = ?1",
                        [id],
                    )
                }
            },
            |next| next.diablo_marked_at.clone(),
        )
    }

    pub fn diablo_calendar_request(&self, id: i64) -> Result<String, String> {
        let card = self.board_card(id)?;
        diablo_calendar_message(&card)
    }

    /// Clear the queue mark and remember that Diablo accepted this card.
    pub fn record_diablo_sync(&self, id: i64) -> Result<BoardCard, String> {
        let _card = self.board_card(id)?;
        self.conn
            .execute(
                "UPDATE board_cards
                 SET diablo_marked_at = NULL,
                     diablo_synced_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?1",
                [id],
            )
            .map_err(db_card_err)?;
        self.maybe_enqueue_sync_upsert("board_card", id);
        self.board_card(id)
    }

    /// Cards marked for Diablo whose latest mark has not been synced.
    pub fn queued_diablo_cards(&self) -> Result<Vec<BoardCard>, String> {
        let mut statement = self
            .conn
            .prepare(card_sql!(
                "WHERE c.diablo_marked_at IS NOT NULL
                   AND c.deleted_at IS NULL
                   AND b.deleted_at IS NULL
                   AND (
                        c.diablo_synced_at IS NULL
                        OR c.diablo_marked_at >= c.diablo_synced_at
                   )
                 ORDER BY c.diablo_marked_at, c.id"
            ))
            .map_err(db_card_err)?;
        let rows = statement
            .query_map([], map_card)
            .map_err(db_card_err)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(db_card_err)
    }

    pub fn list_card_diablo_lines(&self, card_id: i64) -> Result<Vec<CardDiabloLine>, String> {
        let _card = self.board_card(card_id)?;
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, card_id, role, content FROM card_diablo_lines
                 WHERE card_id = ?1 AND deleted_at IS NULL ORDER BY id",
            )
            .map_err(db_card_err)?;
        let rows = statement
            .query_map([card_id], |row| {
                Ok(CardDiabloLine {
                    id: row.get(0)?,
                    card_id: row.get(1)?,
                    role: row.get(2)?,
                    content: row.get(3)?,
                })
            })
            .map_err(db_card_err)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(db_card_err)
    }

    pub fn card_diablo_turns(&self, card_id: i64) -> Result<Vec<(String, String)>, String> {
        Ok(self
            .list_card_diablo_lines(card_id)?
            .into_iter()
            .map(|line| (line.role, line.content))
            .collect())
    }

    pub fn append_card_diablo_line(
        &self,
        card_id: i64,
        role: &str,
        content: &str,
    ) -> Result<CardDiabloLine, String> {
        let _card = self.board_card(card_id)?;
        if role != "user" && role != "assistant" {
            return Err("A Diablo turn is from the user or from Diablo.".to_string());
        }
        let content = content.trim();
        if content.is_empty() {
            return Err("Say something to Diablo.".to_string());
        }
        self.conn
            .execute(
                "INSERT INTO card_diablo_lines (card_id, role, content) VALUES (?1, ?2, ?3)",
                params![card_id, role, content],
            )
            .map_err(db_card_err)?;
        let id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("card_diablo_line", id);
        self.list_card_diablo_lines(card_id)?
            .into_iter()
            .find(|line| line.id == id)
            .ok_or_else(|| format!("No Diablo line with id {id}"))
    }

    pub fn set_board_card_reminder(&self, id: i64, minutes: Option<i64>) -> Result<BoardCard, String> {
        let current = self.board_card(id)?;
        if let Some(minutes) = minutes {
            if minutes < 0 {
                return Err("A reminder lead is zero or more minutes.".to_string());
            }
        }
        if current.remind_minutes == minutes {
            return Ok(current);
        }
        let old_minutes = current.remind_minutes.map(|value| value.to_string());
        self.commit_audited_card_update(
            id,
            "reminder",
            old_minutes.as_deref(),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET remind_minutes = ?1, reminded_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![minutes, id],
                )
            },
            |next| next.remind_minutes.map(|value| value.to_string()),
        )
    }

    pub fn dismiss_board_card_reminder(&self, id: i64) -> Result<BoardCard, String> {
        let current = self.board_card(id)?;
        if current.reminded_at.is_some() {
            return Ok(current);
        }
        self.conn
            .execute(
                "UPDATE board_cards
                 SET reminded_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?1",
                [id],
            )
            .map_err(db_card_err)?;
        self.maybe_enqueue_sync_upsert("board_card", id);
        self.board_card(id)
    }

    pub fn due_board_cards(&self, now: &str) -> Result<Vec<BoardCard>, String> {
        let mut statement = self
            .conn
            .prepare(card_sql!(
                "WHERE c.card_type = 'advanced'
                   AND c.card_date IS NOT NULL
                   AND c.at_time IS NOT NULL
                   AND c.completed_at IS NULL
                   AND c.archived_at IS NULL
                   AND c.deleted_at IS NULL
                   AND b.deleted_at IS NULL
                   AND c.remind_minutes IS NOT NULL
                   AND c.reminded_at IS NULL
                   AND datetime(c.card_date || ' ' || c.at_time, '-' || c.remind_minutes || ' minutes')
                       <= datetime(?1)
                 ORDER BY c.card_date, c.at_time, c.id"
            ))
            .map_err(db_card_err)?;
        let rows = statement
            .query_map([now], map_card)
            .map_err(db_card_err)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(db_card_err)
    }

    pub fn list_card_events(&self, card_id: i64) -> Result<Vec<CardEvent>, String> {
        let _card = self.board_card(card_id)?;
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, card_id, at, field, old_value, new_value, actor
                 FROM board_card_events WHERE card_id = ?1 AND deleted_at IS NULL ORDER BY id",
            )
            .map_err(db_card_err)?;
        let rows = statement
            .query_map([card_id], |row| {
                Ok(CardEvent {
                    id: row.get(0)?,
                    card_id: row.get(1)?,
                    at: row.get(2)?,
                    field: row.get(3)?,
                    old_value: row.get(4)?,
                    new_value: row.get(5)?,
                    actor: row.get(6)?,
                })
            })
            .map_err(db_card_err)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(db_card_err)
    }

    pub fn list_archived_board_cards(&self, board_id: i64) -> Result<Vec<BoardCard>, String> {
        let _board = self.board(board_id)?;
        let mut statement = self
            .conn
            .prepare(card_sql!(
                "WHERE c.board_id = ?1 AND c.archived_at IS NOT NULL AND c.deleted_at IS NULL AND b.deleted_at IS NULL ORDER BY c.archived_at, c.id"
            ))
            .map_err(db_card_err)?;
        let rows = statement
            .query_map([board_id], map_card)
            .map_err(db_card_err)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(db_card_err)
    }

    pub fn archive_board_card(&self, id: i64) -> Result<BoardCard, String> {
        let current = self.board_card(id)?;
        if current.archived_at.is_some() {
            return Ok(current);
        }
        self.commit_audited_card_update(
            id,
            "archive",
            current.archived_at.as_deref(),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?1",
                    [id],
                )
            },
            |next| next.archived_at.clone(),
        )
    }

    pub fn restore_board_card(&self, id: i64) -> Result<BoardCard, String> {
        let current = self.board_card(id)?;
        if current.archived_at.is_none() {
            return Ok(current);
        }
        self.commit_audited_card_update(
            id,
            "archive",
            current.archived_at.as_deref(),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET archived_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?1",
                    [id],
                )
            },
            |next| next.archived_at.clone(),
        )
    }

    pub fn dated_board_cards(&self) -> Result<Vec<BoardCard>, String> {
        let mut statement = self
            .conn
            .prepare(card_sql!(
                "WHERE c.card_type = 'advanced' AND c.card_date IS NOT NULL AND c.archived_at IS NULL AND c.deleted_at IS NULL AND b.deleted_at IS NULL ORDER BY c.card_date, c.id"
            ))
            .map_err(db_card_err)?;
        let rows = statement
            .query_map([], map_card)
            .map_err(db_card_err)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(db_card_err)
    }


    pub fn delete_board_card(&self, id: i64) -> Result<Vec<BoardCard>, String> {
        let current = self.board_card(id)?;
        if current.archived_at.is_none() {
            return Err("Archive a card before deleting it.".to_string());
        }
        if self.is_sync_active() {
            let ev_ids: Vec<i64> = {
                let mut stmt = self
                    .conn
                    .prepare("SELECT id FROM board_card_events WHERE card_id = ?1 AND deleted_at IS NULL")
                    .map_err(db_card_err)?;
                stmt.query_map([id], |r| r.get(0))
                    .map_err(db_card_err)?
                    .filter_map(Result::ok)
                    .collect()
            };
            for eid in ev_ids {
                self.maybe_soft_delete_sync_row("board_card_events", "board_card_event", eid)?;
            }
            let line_ids: Vec<i64> = {
                let mut stmt = self
                    .conn
                    .prepare("SELECT id FROM card_diablo_lines WHERE card_id = ?1 AND deleted_at IS NULL")
                    .map_err(db_card_err)?;
                stmt.query_map([id], |r| r.get(0))
                    .map_err(db_card_err)?
                    .filter_map(Result::ok)
                    .collect()
            };
            for lid in line_ids {
                self.maybe_soft_delete_sync_row("card_diablo_lines", "card_diablo_line", lid)?;
            }
            self.maybe_soft_delete_sync_row("board_cards", "board_card", id)?;
            return self.list_archived_board_cards(current.board_id);
        }
        self.conn
            .execute("DELETE FROM board_card_events WHERE card_id = ?1", [id])
            .map_err(db_card_err)?;
        self.conn
            .execute("DELETE FROM board_cards WHERE id = ?1", [id])
            .map_err(db_card_err)?;
        self.list_archived_board_cards(current.board_id)
    }


    /// Applies one atomic bulk mutation across selected active cards on `board_id`
    /// inside an explicit `BEGIN IMMEDIATE` transaction with parent-before-child
    /// transactional sync outbox enqueueing.
    pub fn bulk_update_board_cards(
        &self,
        board_id: i64,
        card_ids: &[i64],
        patch: BulkCardPatch,
    ) -> Result<BulkCardUpdateResult, String> {
        if card_ids.is_empty() {
            return Err("Select at least one card.".to_string());
        }
        if card_ids.len() > MAX_BULK_CARDS {
            return Err(format!("Bulk updates are limited to {MAX_BULK_CARDS} cards at a time."));
        }
        let mut seen_ids = HashSet::with_capacity(card_ids.len());
        let mut unique_ids = Vec::with_capacity(card_ids.len());
        for &cid in card_ids {
            if seen_ids.insert(cid) {
                unique_ids.push(cid);
            }
        }

        let normalized_patch = match &patch {
            BulkCardPatch::SetPriority { priority: Some(p) } if !(1..=99).contains(p) => {
                return Err("Priority must be between 1 and 99.".to_string());
            }
            BulkCardPatch::UpdateAssignees { mode, assignees } => {
                if assignees.len() > MAX_CARD_ASSIGNEES {
                    return Err(format!(
                        "A card can have at most {MAX_CARD_ASSIGNEES} assignees."
                    ));
                }
                match mode {
                    BulkAssigneeMode::Clear => {
                        if !assignees.is_empty() {
                            return Err("Clear mode requires an empty assignee list.".to_string());
                        }
                        Vec::new()
                    }
                    BulkAssigneeMode::Add | BulkAssigneeMode::Replace => {
                        if assignees.is_empty() {
                            return Err("Pick at least one assignee.".to_string());
                        }
                        normalize_assignees(assignees)?
                    }
                }
            }
            _ => Vec::new(),
        };

        run_immediate_tx(&self.conn, || {
            let sync_device = self.sync_device_id_strict()?;
            if sync_device.is_some() {
                let board_sync_id: Option<String> = self
                    .conn
                    .query_row(
                        "SELECT sync_id FROM boards WHERE id = ?1 AND deleted_at IS NULL",
                        [board_id],
                        |row| row.get(0),
                    )
                    .optional()
                    .map_err(db_card_err)?
                    .flatten();
                if board_sync_id.as_deref().is_none_or(|s| s.trim().is_empty()) {
                    return Err("Board is missing sync metadata; retry after sync backfill.".to_string());
                }
            }

            let mut loaded: Vec<BoardCard> = Vec::with_capacity(unique_ids.len());
            for &cid in &unique_ids {
                let card = self
                    .board_card(cid)
                    .map_err(|_| format!("Card #{cid} was not found."))?;
                if card.board_id != board_id {
                    return Err(format!("Card \"{}\" belongs to another board.", card.title));
                }
                if card.archived_at.is_some() {
                    return Err(format!(
                        "Card \"{}\" is archived. Restore it before bulk editing.",
                        card.title
                    ));
                }
                loaded.push(card);
            }

            let mut column_names: HashMap<i64, String> = HashMap::new();
            let mut target_col_info: Option<(i64, String)> = None;
            if let BulkCardPatch::MoveColumn { column_id } = patch {
                let col_row: Option<(String, Option<String>)> = self
                    .conn
                    .query_row(
                        "SELECT name, sync_id FROM board_columns
                         WHERE id = ?1 AND board_id = ?2 AND deleted_at IS NULL",
                        params![column_id, board_id],
                        |row| Ok((row.get(0)?, row.get(1)?)),
                    )
                    .optional()
                    .map_err(db_card_err)?;
                let Some((col_name, col_sync_id)) = col_row else {
                    return Err("That target column does not exist on this board.".to_string());
                };
                if sync_device.is_some()
                    && col_sync_id.as_deref().is_none_or(|s| s.trim().is_empty())
                {
                    return Err(
                        "Target column is missing sync metadata; retry after sync backfill."
                            .to_string(),
                    );
                }
                let mut stmt = self
                    .conn
                    .prepare("SELECT id, name FROM board_columns WHERE board_id = ?1 AND deleted_at IS NULL")
                    .map_err(db_card_err)?;
                let rows = stmt
                    .query_map([board_id], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)))
                    .map_err(db_card_err)?;
                for pair in rows {
                    let (cid, cname) = pair.map_err(db_card_err)?;
                    column_names.insert(cid, cname);
                }
                target_col_info = Some((column_id, col_name));
            } else if sync_device.is_some() {
                for card in &loaded {
                    let col_sync_id: Option<String> = self
                        .conn
                        .query_row(
                            "SELECT sync_id FROM board_columns WHERE id = ?1 AND deleted_at IS NULL",
                            [card.column_id],
                            |row| row.get(0),
                        )
                        .optional()
                        .map_err(db_card_err)?
                        .flatten();
                    if col_sync_id.as_deref().is_none_or(|s| s.trim().is_empty()) {
                        return Err(format!(
                            "Card \"{}\"'s column is missing sync metadata; retry after sync backfill.",
                            card.title
                        ));
                    }
                }
            }

            let mut updated_count = 0usize;
            let mut skipped_count = 0usize;
            let mut pending_events: Vec<(i64, i64)> = Vec::new(); // (card_id, event_id)

            match patch {
                BulkCardPatch::MoveColumn { column_id } => {
                    let (_, ref target_name) = target_col_info
                        .ok_or_else(|| "Target column missing.".to_string())?;
                    let mut to_move: Vec<&BoardCard> = loaded
                        .iter()
                        .filter(|c| c.column_id != column_id)
                        .collect();
                    skipped_count = loaded.len() - to_move.len();
                    to_move.sort_by_key(|c| (c.position, c.id));
                    if !to_move.is_empty() {
                        let mut next_pos: i64 = self
                            .conn
                            .query_row(
                                "SELECT COALESCE(MAX(position), -1) + 1
                                 FROM board_cards WHERE column_id = ?1 AND deleted_at IS NULL",
                                [column_id],
                                |row| row.get(0),
                            )
                            .map_err(db_card_err)?;
                        for card in to_move {
                            let from_name = column_names
                                .get(&card.column_id)
                                .map(String::as_str)
                                .unwrap_or(card.lane.as_str());
                            self.conn
                                .execute(
                                    "UPDATE board_cards
                                     SET column_id = ?1, lane = ?2, position = ?3,
                                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                                     WHERE id = ?4",
                                    params![column_id, target_name, next_pos, card.id],
                                )
                                .map_err(db_card_err)?;
                            next_pos += 1;
                            if let Some(event_id) =
                                self.record_event_in_tx(card.id, "column", Some(from_name), Some(target_name))?
                            {
                                pending_events.push((card.id, event_id));
                            } else {
                                pending_events.push((card.id, 0));
                            }
                            updated_count += 1;
                        }
                    }
                }
                BulkCardPatch::SetPriority { priority } => {
                    for card in &loaded {
                        if card.priority == priority {
                            skipped_count += 1;
                            continue;
                        }
                        self.conn
                            .execute(
                                "UPDATE board_cards
                                 SET priority = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                                 WHERE id = ?2",
                                params![priority, card.id],
                            )
                            .map_err(db_card_err)?;
                        let old_p = card.priority.map(|p| p.to_string());
                        let new_p = priority.map(|p| p.to_string());
                        let event_id = self
                            .record_event_in_tx(card.id, "priority", old_p.as_deref(), new_p.as_deref())?
                            .unwrap_or(0);
                        pending_events.push((card.id, event_id));
                        updated_count += 1;
                    }
                }
                BulkCardPatch::UpdateAssignees { mode, .. } => {
                    // Pre-validate Add cap fail-closed before mutating any card.
                    let mut computed: Vec<(&BoardCard, Vec<String>)> = Vec::with_capacity(loaded.len());
                    for card in &loaded {
                        let next_list = match mode {
                            BulkAssigneeMode::Clear => Vec::new(),
                            BulkAssigneeMode::Replace => normalized_patch.clone(),
                            BulkAssigneeMode::Add => {
                                let mut merged = card.assignees.clone();
                                for slug in &normalized_patch {
                                    let lower = slug.to_ascii_lowercase();
                                    if !merged
                                        .iter()
                                        .any(|existing| existing.to_ascii_lowercase() == lower)
                                    {
                                        merged.push(lower);
                                    }
                                }
                                if merged.len() > MAX_CARD_ASSIGNEES {
                                    return Err(format!(
                                        "Adding assignees would give \"{}\" more than {MAX_CARD_ASSIGNEES} assignees.",
                                        card.title
                                    ));
                                }
                                merged
                            }
                        };
                        computed.push((card, next_list));
                    }
                    for (card, next_list) in computed {
                        if card.assignees == next_list {
                            skipped_count += 1;
                            continue;
                        }
                        let primary = next_list.first().map(String::as_str);
                        let json_val = if next_list.is_empty() {
                            None
                        } else {
                            Some(serde_json::to_string(&next_list).map_err(|err| err.to_string())?)
                        };
                        self.conn
                            .execute(
                                "UPDATE board_cards
                                 SET assignee = ?1, assignees_json = ?2,
                                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                                 WHERE id = ?3",
                                params![primary, json_val, card.id],
                            )
                            .map_err(db_card_err)?;
                        let old_a = if card.assignees.is_empty() {
                            None
                        } else {
                            Some(card.assignees.join(", "))
                        };
                        let new_a = if next_list.is_empty() {
                            None
                        } else {
                            Some(next_list.join(", "))
                        };
                        let event_id = self
                            .record_event_in_tx(card.id, "assignee", old_a.as_deref(), new_a.as_deref())?
                            .unwrap_or(0);
                        pending_events.push((card.id, event_id));
                        updated_count += 1;
                    }
                }
                BulkCardPatch::SetCompleted { completed } => {
                    for card in &loaded {
                        if completed {
                            if let (Some(cadence), Some(day)) =
                                (card.cadence.as_deref(), card.card_date.as_deref())
                            {
                                let next_day = advance_date(day, cadence)?;
                                self.conn
                                    .execute(
                                        "UPDATE board_cards
                                         SET card_date = ?1, completed_at = NULL, reminded_at = NULL,
                                             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                                         WHERE id = ?2",
                                        params![next_day, card.id],
                                    )
                                    .map_err(db_card_err)?;
                                let event_id = self
                                    .record_event_in_tx(card.id, "date", Some(day), Some(&next_day))?
                                    .unwrap_or(0);
                                pending_events.push((card.id, event_id));
                                updated_count += 1;
                                continue;
                            }
                            if card.completed_at.is_some() {
                                skipped_count += 1;
                                continue;
                            }
                            self.conn
                                .execute(
                                    "UPDATE board_cards
                                     SET completed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                                     WHERE id = ?1",
                                    [card.id],
                                )
                                .map_err(db_card_err)?;
                            let new_ts: Option<String> = self
                                .conn
                                .query_row(
                                    "SELECT completed_at FROM board_cards WHERE id = ?1",
                                    [card.id],
                                    |row| row.get(0),
                                )
                                .map_err(db_card_err)?;
                            let event_id = self
                                .record_event_in_tx(card.id, "completion", None, new_ts.as_deref())?
                                .unwrap_or(0);
                            pending_events.push((card.id, event_id));
                            updated_count += 1;
                        } else if card.completed_at.is_none() {
                            skipped_count += 1;
                        } else {
                            self.conn
                                .execute(
                                    "UPDATE board_cards
                                     SET completed_at = NULL,
                                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                                     WHERE id = ?1",
                                    [card.id],
                                )
                                .map_err(db_card_err)?;
                            let event_id = self
                                .record_event_in_tx(
                                    card.id,
                                    "completion",
                                    card.completed_at.as_deref(),
                                    None,
                                )?
                                .unwrap_or(0);
                            pending_events.push((card.id, event_id));
                            updated_count += 1;
                        }
                    }
                }
                BulkCardPatch::Archive => {
                    for card in &loaded {
                        self.conn
                            .execute(
                                "UPDATE board_cards
                                 SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                                 WHERE id = ?1",
                                [card.id],
                            )
                            .map_err(db_card_err)?;
                        let new_ts: Option<String> = self
                            .conn
                            .query_row(
                                "SELECT archived_at FROM board_cards WHERE id = ?1",
                                [card.id],
                                |row| row.get(0),
                            )
                            .map_err(db_card_err)?;
                        let event_id = self
                            .record_event_in_tx(card.id, "archive", None, new_ts.as_deref())?
                            .unwrap_or(0);
                        pending_events.push((card.id, event_id));
                        updated_count += 1;
                    }
                }
            }

            if let Some(device_id) = sync_device {
                // Strict parent-before-child order: BoardCard stamps sync_id before BoardCardEvent encodes it.
                for (card_id, event_id) in pending_events {
                    self.enqueue_sync_upsert_inner(EntityType::BoardCard, card_id, &device_id)?;
                    if event_id > 0 {
                        self.enqueue_sync_upsert_inner(
                            EntityType::BoardCardEvent,
                            event_id,
                            &device_id,
                        )?;
                    }
                }
            }

            Ok(BulkCardUpdateResult {
                updated_count,
                skipped_count,
                cards: self.list_board_cards(board_id)?,
            })
        })
    }

    /// Atomically patch multiple fields on one board card inside `BEGIN IMMEDIATE`.
    /// Preserves all co-assignees 2–5 on `column_id` moves unless `patch.assignees` is `Some(...)`,
    /// never clears stored `card_date`/`at_time` on `card_type` toggles, advances recurring cards
    /// when `completed: Some(true)` with a date, and enqueues strict transactional sync deltas.
    pub fn patch_board_card(&self, id: i64, patch: &BoardCardPatch) -> Result<BoardCard, String> {
        run_immediate_tx(&self.conn, || {
            let current = self.board_card(id)?;
            let sync_device = self.sync_device_id_strict()?;

            let next_title = match &patch.title {
                Some(raw) => {
                    let trimmed = raw.trim();
                    let len = trimmed.chars().count();
                    if len == 0 {
                        return Err("A card needs a title.".to_string());
                    }
                    if len > 200 {
                        return Err("Card title must be 200 characters or fewer.".to_string());
                    }
                    trimmed.to_string()
                }
                None => current.title.clone(),
            };

            let next_description = match &patch.description {
                Some(raw) => {
                    let trimmed = raw.trim();
                    if trimmed.chars().count() > 10_000 {
                        return Err("Card description must be 10,000 characters or fewer.".to_string());
                    }
                    if trimmed.is_empty() {
                        None
                    } else {
                        Some(trimmed.to_string())
                    }
                }
                None => current.description.clone(),
            };

            let next_card_type = match &patch.card_type {
                Some(raw) => {
                    let trimmed = raw.trim();
                    if trimmed != "simple" && trimmed != "advanced" {
                        return Err("A card is simple or advanced.".to_string());
                    }
                    trimmed.to_string()
                }
                None => current.card_type.clone(),
            };

            let mut next_card_date = match &patch.card_date {
                super::FieldPatch::Unchanged => current.card_date.clone(),
                super::FieldPatch::Clear => None,
                super::FieldPatch::Set(raw) => {
                    let trimmed = raw.trim();
                    if trimmed.is_empty() {
                        None
                    } else {
                        calendar_day(trimmed)?;
                        Some(trimmed.to_string())
                    }
                }
            };

            let next_at_time = match &patch.at_time {
                super::FieldPatch::Unchanged => current.at_time.clone(),
                super::FieldPatch::Clear => None,
                super::FieldPatch::Set(raw) => {
                    let trimmed = raw.trim();
                    if trimmed.is_empty() {
                        None
                    } else {
                        calendar_time(trimmed)?;
                        Some(trimmed.to_string())
                    }
                }
            };

            let next_cadence = match &patch.cadence {
                super::FieldPatch::Unchanged => current.cadence.clone(),
                super::FieldPatch::Clear => None,
                super::FieldPatch::Set(raw) => {
                    let trimmed = raw.trim();
                    if trimmed.is_empty() {
                        None
                    } else if matches!(trimmed, "day" | "week" | "month") {
                        Some(trimmed.to_string())
                    } else {
                        return Err("Cadence is day, week, or month.".to_string());
                    }
                }
            };

            let next_priority = match patch.priority {
                super::FieldPatch::Unchanged => current.priority,
                super::FieldPatch::Clear => None,
                super::FieldPatch::Set(value) => {
                    if !(1..=99).contains(&value) {
                        return Err("Priority must be between 1 and 99.".to_string());
                    }
                    Some(value)
                }
            };

            let next_remind_minutes = match patch.remind_minutes {
                super::FieldPatch::Unchanged => current.remind_minutes,
                super::FieldPatch::Clear => None,
                super::FieldPatch::Set(minutes) => {
                    if minutes < 0 {
                        return Err("A reminder cannot be after the card.".to_string());
                    }
                    Some(minutes)
                }
            };

            let next_forgejo_ref = match &patch.forgejo_ref {
                super::FieldPatch::Unchanged => current.forgejo_ref.clone(),
                super::FieldPatch::Clear => None,
                super::FieldPatch::Set(raw) => {
                    let trimmed = raw.trim();
                    if trimmed.is_empty() {
                        None
                    } else {
                        Some(validate_forgejo_ref(trimmed)?)
                    }
                }
            };

            let next_assignees = match &patch.assignees {
                Some(list) => normalize_assignees(list)?,
                None => current.assignees.clone(),
            };
            let next_primary_assignee = next_assignees.first().cloned();
            let next_assignees_json = encode_assignees_json(&next_assignees)?;

            let mut next_reminded_at = current.reminded_at.clone();
            if next_card_date != current.card_date
                || next_at_time != current.at_time
                || next_remind_minutes != current.remind_minutes
            {
                next_reminded_at = None;
            }

            let mut next_completed_at = current.completed_at.clone();
            let mut advanced_recurring_from: Option<(String, String)> = None;
            if let Some(completed) = patch.completed {
                if completed {
                    if let (Some(cadence), Some(day)) =
                        (next_cadence.as_deref(), next_card_date.as_deref())
                    {
                        let next_day = advance_date(day, cadence)?;
                        advanced_recurring_from = Some((day.to_string(), next_day.clone()));
                        next_card_date = Some(next_day);
                        next_completed_at = None;
                        next_reminded_at = None;
                    } else if next_completed_at.is_none() {
                        let now_ts: String = self
                            .conn
                            .query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now')", [], |r| {
                                r.get(0)
                            })
                            .map_err(db_card_err)?;
                        next_completed_at = Some(now_ts);
                    }
                } else {
                    next_completed_at = None;
                }
            }

            let next_diablo_marked_at = match patch.diablo_marked {
                Some(true) => {
                    if current.diablo_marked_at.is_some() {
                        current.diablo_marked_at.clone()
                    } else {
                        let now_ts: String = self
                            .conn
                            .query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now')", [], |r| {
                                r.get(0)
                            })
                            .map_err(db_card_err)?;
                        Some(now_ts)
                    }
                }
                Some(false) => None,
                None => current.diablo_marked_at.clone(),
            };

            let target_column_id = patch.column_id.unwrap_or(current.column_id);
            let target_column = self.column(target_column_id)?;
            if target_column.board_id != current.board_id {
                return Err("A card stays on its board.".to_string());
            }

            let mut moved_neighbors: Vec<i64> = Vec::new();
            let next_position = if target_column_id != current.column_id || patch.position.is_some() {
                let rows = self.column_card_rows(target_column_id)?;
                let mut placed = Vec::new();
                let mut seen_open = 0_i64;
                let mut inserted = false;
                for (card_id, archived) in rows {
                    if card_id == id {
                        continue;
                    }
                    if let Some(slot) = patch.position {
                        if !inserted && !archived && seen_open == slot {
                            placed.push(id);
                            inserted = true;
                        }
                    }
                    if !archived {
                        seen_open += 1;
                    }
                    placed.push(card_id);
                }
                if patch.position.is_none() || !inserted {
                    placed.push(id);
                }
                let mut target_pos = current.position;
                for (idx, cid) in placed.iter().enumerate() {
                    let pos = i64::try_from(idx)
                        .map_err(|_| "A column holds too many cards.".to_string())?;
                    if *cid == id {
                        target_pos = pos;
                    } else {
                        self.conn
                            .execute(
                                "UPDATE board_cards SET position = ?1 WHERE id = ?2",
                                params![pos, cid],
                            )
                            .map_err(db_card_err)?;
                        moved_neighbors.push(*cid);
                    }
                }
                target_pos
            } else {
                current.position
            };

            self.conn
                .execute(
                    "UPDATE board_cards
                     SET column_id = ?1,
                         lane = ?2,
                         position = ?3,
                         title = ?4,
                         description = ?5,
                         card_type = ?6,
                         card_date = ?7,
                         at_time = ?8,
                         cadence = ?9,
                         priority = ?10,
                         remind_minutes = ?11,
                         reminded_at = ?12,
                         completed_at = ?13,
                         diablo_marked_at = ?14,
                         forgejo_ref = ?15,
                         assignee = ?16,
                         assignees_json = ?17,
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?18",
                    params![
                        target_column_id,
                        target_column.name,
                        next_position,
                        next_title,
                        next_description,
                        next_card_type,
                        next_card_date,
                        next_at_time,
                        next_cadence,
                        next_priority,
                        next_remind_minutes,
                        next_reminded_at,
                        next_completed_at,
                        next_diablo_marked_at,
                        next_forgejo_ref,
                        next_primary_assignee,
                        next_assignees_json,
                        id,
                    ],
                )
                .map_err(db_card_err)?;

            let mut event_ids: Vec<i64> = Vec::new();
            let mut push_event = |field: &str, old: Option<&str>, new: Option<&str>| -> Result<(), String> {
                if let Some(eid) = self.record_event_in_tx(id, field, old, new)? {
                    event_ids.push(eid);
                }
                Ok(())
            };

            if next_title != current.title {
                push_event("title", Some(&current.title), Some(&next_title))?;
            }
            if next_description != current.description {
                push_event(
                    "description",
                    current.description.as_deref(),
                    next_description.as_deref(),
                )?;
            }
            if next_card_type != current.card_type {
                push_event("type", Some(&current.card_type), Some(&next_card_type))?;
            }
            if let Some((old_d, new_d)) = advanced_recurring_from {
                push_event("date", Some(&old_d), Some(&new_d))?;
            } else if next_card_date != current.card_date {
                push_event("date", current.card_date.as_deref(), next_card_date.as_deref())?;
            }
            if next_at_time != current.at_time {
                push_event("time", current.at_time.as_deref(), next_at_time.as_deref())?;
            }
            if next_cadence != current.cadence {
                push_event("cadence", current.cadence.as_deref(), next_cadence.as_deref())?;
            }
            if next_priority != current.priority {
                let old_p = current.priority.map(|p| p.to_string());
                let new_p = next_priority.map(|p| p.to_string());
                push_event("priority", old_p.as_deref(), new_p.as_deref())?;
            }
            if next_remind_minutes != current.remind_minutes {
                let old_r = current.remind_minutes.map(|m| m.to_string());
                let new_r = next_remind_minutes.map(|m| m.to_string());
                push_event("reminder", old_r.as_deref(), new_r.as_deref())?;
            }
            if next_completed_at != current.completed_at {
                push_event(
                    "completion",
                    current.completed_at.as_deref(),
                    next_completed_at.as_deref(),
                )?;
            }
            if next_diablo_marked_at != current.diablo_marked_at {
                push_event(
                    "diablo_mark",
                    current.diablo_marked_at.as_deref(),
                    next_diablo_marked_at.as_deref(),
                )?;
            }
            if next_forgejo_ref != current.forgejo_ref {
                push_event(
                    "forgejo_ref",
                    current.forgejo_ref.as_deref(),
                    next_forgejo_ref.as_deref(),
                )?;
            }
            if next_assignees != current.assignees {
                let old_a = format_assignees_event(&current.assignees);
                let new_a = format_assignees_event(&next_assignees);
                push_event("assignee", old_a.as_deref(), new_a.as_deref())?;
            }
            if target_column_id != current.column_id {
                let old_c = current.column_id.to_string();
                let new_c = target_column_id.to_string();
                push_event("column", Some(&old_c), Some(&new_c))?;
            }
            if next_position != current.position {
                let old_pos = current.position.to_string();
                let new_pos = next_position.to_string();
                push_event("position", Some(&old_pos), Some(&new_pos))?;
            }

            if let Some(ref device_id) = sync_device {
                self.enqueue_sync_upsert_inner(EntityType::BoardCard, id, device_id)?;
                for neighbor_id in moved_neighbors {
                    self.enqueue_sync_upsert_inner(EntityType::BoardCard, neighbor_id, device_id)?;
                }
                for eid in event_ids {
                    self.enqueue_sync_upsert_inner(EntityType::BoardCardEvent, eid, device_id)?;
                }
            }

            self.board_card(id)
        })
    }

    /// Search board cards across boards using local FTS5 with punctuation refinement
    /// and bounded parameterized SQL `LIKE ... ESCAPE '\'` fallback for 0-hit infix queries.
    /// Clamps `limit` to `1..=100` (default `50`) and rejects queries longer than 200 chars.
    pub fn search_board_cards(
        &self,
        query: &str,
        board_id: Option<i64>,
        assignee: Option<&str>,
        include_completed: bool,
        include_archived: bool,
        limit: i64,
    ) -> Result<Vec<BoardCard>, String> {
        let trimmed = query.trim();
        if trimmed.chars().count() > 200 {
            return Err("Search query must be 200 characters or fewer.".to_string());
        }
        let effective_limit = if limit <= 0 {
            50
        } else {
            limit.clamp(1, 100)
        };
        let like_pattern = escape_like_pattern(trimmed);
        let assignee_filter = match assignee.map(str::trim).filter(|s| !s.is_empty()) {
            Some(raw) => Some(normalize_assignee_key(raw)?),
            None => None,
        };
        let assignee_json_pattern = assignee_filter
            .as_deref()
            .map(|slug| format!("%\"{}\"%", slug.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")));

        if !trimmed.is_empty() {
            if let Some(fts_query) = build_fts5_prefix_query(trimmed) {
                let needs_punct_filter = has_search_punctuation(trimmed);
                let sql = if needs_punct_filter {
                    "SELECT c.id, c.column_id, c.title, c.position, c.card_date, c.at_time, c.description, \
                            c.card_type, c.board_id, b.name, c.completed_at, c.archived_at, c.lane, c.diablo_marked_at, \
                            c.remind_minutes, c.reminded_at, c.cadence, c.assignee, c.priority, \
                            c.assignees_json, c.external_source, c.external_key, c.agent_pulse, c.pulse_note, c.pulse_updated_at, \
                            c.forgejo_ref, c.linked_doc_kind, c.linked_doc_ref, d.id \
                     FROM board_cards_fts f \
                     JOIN board_cards c ON c.id = f.rowid \
                     JOIN boards b ON b.id = c.board_id \
                     LEFT JOIN drafts d ON c.linked_doc_kind = 'draft' AND d.sync_id = c.linked_doc_ref AND d.deleted_at IS NULL \
                     WHERE board_cards_fts MATCH ?1 \
                       AND c.deleted_at IS NULL AND b.deleted_at IS NULL \
                       AND (LOWER(c.title) LIKE ?2 ESCAPE '\\' OR LOWER(COALESCE(c.description, '')) LIKE ?2 ESCAPE '\\') \
                       AND (?3 IS NULL OR c.board_id = ?3) \
                       AND (?4 IS NULL OR LOWER(COALESCE(c.assignee, '')) = ?4 OR LOWER(COALESCE(c.assignees_json, '')) LIKE ?5 ESCAPE '\\') \
                       AND (?6 = 1 OR c.completed_at IS NULL) \
                       AND (?7 = 1 OR c.archived_at IS NULL) \
                     ORDER BY c.updated_at DESC, c.id DESC \
                     LIMIT ?8"
                } else {
                    "SELECT c.id, c.column_id, c.title, c.position, c.card_date, c.at_time, c.description, \
                            c.card_type, c.board_id, b.name, c.completed_at, c.archived_at, c.lane, c.diablo_marked_at, \
                            c.remind_minutes, c.reminded_at, c.cadence, c.assignee, c.priority, \
                            c.assignees_json, c.external_source, c.external_key, c.agent_pulse, c.pulse_note, c.pulse_updated_at, \
                            c.forgejo_ref, c.linked_doc_kind, c.linked_doc_ref, d.id \
                     FROM board_cards_fts f \
                     JOIN board_cards c ON c.id = f.rowid \
                     JOIN boards b ON b.id = c.board_id \
                     LEFT JOIN drafts d ON c.linked_doc_kind = 'draft' AND d.sync_id = c.linked_doc_ref AND d.deleted_at IS NULL \
                     WHERE board_cards_fts MATCH ?1 \
                       AND c.deleted_at IS NULL AND b.deleted_at IS NULL \
                       AND (?3 IS NULL OR c.board_id = ?3) \
                       AND (?4 IS NULL OR LOWER(COALESCE(c.assignee, '')) = ?4 OR LOWER(COALESCE(c.assignees_json, '')) LIKE ?5 ESCAPE '\\') \
                       AND (?6 = 1 OR c.completed_at IS NULL) \
                       AND (?7 = 1 OR c.archived_at IS NULL) \
                     ORDER BY c.updated_at DESC, c.id DESC \
                     LIMIT ?8"
                };
                let mut statement = self.conn.prepare(sql).map_err(db_card_err)?;
                let rows = statement
                    .query_map(
                        params![
                            fts_query,
                            like_pattern,
                            board_id,
                            assignee_filter,
                            assignee_json_pattern,
                            i64::from(include_completed),
                            i64::from(include_archived),
                            effective_limit,
                        ],
                        map_card,
                    )
                    .map_err(db_card_err)?;
                let fts_hits = rows
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(db_card_err)?;
                if !fts_hits.is_empty() {
                    return Ok(fts_hits);
                }
            }
        }

        let mut statement = self
            .conn
            .prepare(card_sql!(
                "WHERE c.deleted_at IS NULL AND b.deleted_at IS NULL
                   AND (?1 = '' OR LOWER(c.title) LIKE ?2 ESCAPE '\\' OR LOWER(COALESCE(c.description, '')) LIKE ?2 ESCAPE '\\')
                   AND (?3 IS NULL OR c.board_id = ?3)
                   AND (?4 IS NULL OR LOWER(COALESCE(c.assignee, '')) = ?4 OR LOWER(COALESCE(c.assignees_json, '')) LIKE ?5 ESCAPE '\\')
                   AND (?6 = 1 OR c.completed_at IS NULL)
                   AND (?7 = 1 OR c.archived_at IS NULL)
                 ORDER BY c.updated_at DESC, c.id DESC
                 LIMIT ?8"
            ))
            .map_err(db_card_err)?;
        let rows = statement
            .query_map(
                params![
                    trimmed,
                    like_pattern,
                    board_id,
                    assignee_filter,
                    assignee_json_pattern,
                    i64::from(include_completed),
                    i64::from(include_archived),
                    effective_limit,
                ],
                map_card,
            )
            .map_err(db_card_err)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(db_card_err)
    }

    fn record_event_in_tx(
        &self,
        card_id: i64,
        field: &str,
        old: Option<&str>,
        new: Option<&str>,
    ) -> Result<Option<i64>, String> {
        if old == new {
            return Ok(None);
        }
        self.conn
            .execute(
                "INSERT INTO board_card_events (card_id, at, field, old_value, new_value, actor)
                 VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?2, ?3, ?4, 'desk')",
                params![card_id, field, old, new],
            )
            .map_err(db_card_err)?;
        Ok(Some(self.conn.last_insert_rowid()))
    }

    fn record(
        &self,
        card_id: i64,
        field: &str,
        old: Option<&str>,
        new: Option<&str>,
    ) -> Result<(), String> {
        if old == new {
            return Ok(());
        }
        self.conn
            .execute(
                "INSERT INTO board_card_events (card_id, at, field, old_value, new_value, actor)
                 VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?2, ?3, ?4, 'desk')",
                params![card_id, field, old, new],
            )
            .map_err(db_card_err)?;
        self.maybe_enqueue_sync_upsert("board_card_event", self.conn.last_insert_rowid());
        Ok(())
    }

    pub fn board_card(&self, id: i64) -> Result<BoardCard, String> {
        self.conn
            .query_row(
                card_sql!("WHERE c.id = ?1 AND c.deleted_at IS NULL AND b.deleted_at IS NULL"),
                [id],
                map_card,
            )
            .map_err(|_| format!("No board card with id {id}"))
    }


    fn column_card_rows(&self, column_id: i64) -> Result<Vec<(i64, bool)>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, archived_at IS NOT NULL
                 FROM board_cards WHERE column_id = ?1 AND deleted_at IS NULL ORDER BY position, id",
            )
            .map_err(db_card_err)?;
        let rows = statement
            .query_map([column_id], |row| {
                let archived: i64 = row.get(1)?;
                Ok((row.get(0)?, archived != 0))
            })
            .map_err(db_card_err)?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(db_card_err)
    }

    fn next_board_position(&self, column_id: i64) -> Result<i64, String> {
        self.conn
            .query_row(
                "SELECT COALESCE(MAX(position), 0) + 1 FROM board_cards WHERE column_id = ?1 AND deleted_at IS NULL",
                [column_id],
                |row| row.get(0),
            )
            .map_err(db_card_err)
    }

}

pub(super) fn calendar_time(at: &str) -> Result<(), String> {
    let bytes = at.as_bytes();
    if bytes.len() == 5
        && bytes[2] == b':'
        && at.chars().all(|ch| ch.is_ascii_digit() || ch == ':')
    {
        let hour: i32 = at[..2].parse().unwrap_or(99);
        let minute: i32 = at[3..].parse().unwrap_or(99);
        if (0..24).contains(&hour) && (0..60).contains(&minute) {
            return Ok(());
        }
    }
    Err("A time looks like 09:30.".to_string())
}

/// The text a confirm sends to Diablo. The skill compares the calendars and gates the write.
pub fn diablo_calendar_message(card: &BoardCard) -> Result<String, String> {
    if card.diablo_marked_at.is_none() {
        return Err("Mark the card for Diablo first.".to_string());
    }
    diablo_calendar_body(card)
}

/// Calendar fields Diablo is asked to write. A later update can use this after the mark is cleared.
pub fn diablo_calendar_body(card: &BoardCard) -> Result<String, String> {
    if card.card_type != "advanced" {
        return Err("A simple card stays off Diablo's calendar.".to_string());
    }
    let Some(day) = card.card_date.as_deref() else {
        return Err("A card needs a date before Diablo can see it.".to_string());
    };
    let time = card.at_time.as_deref().unwrap_or("none");
    let description = one_line(card.description.as_deref().unwrap_or("none"));
    let title = one_line(&card.title);
    Ok(format!(
        "/workspace-calendar\ncard_id: {}\ntitle: {title}\ndate: {day}\ntime: {time}\ndescription: {description}",
        card.id
    ))
}

fn one_line(value: &str) -> String {
    value.replace(['\n', '\r'], " ")
}

pub(super) fn calendar_day(day: &str) -> Result<(), String> {
    let bytes = day.as_bytes();
    if bytes.len() != 10
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || !day.chars().all(|ch| ch.is_ascii_digit() || ch == '-')
    {
        return Err("A date looks like 2026-12-01.".to_string());
    }
    let year: i32 = day[0..4].parse().unwrap_or(0);
    let month: i32 = day[5..7].parse().unwrap_or(0);
    let day_of_month: i32 = day[8..10].parse().unwrap_or(0);
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let length = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => 0,
    };
    if (1..=length).contains(&day_of_month) {
        return Ok(());
    }
    Err("A date looks like 2026-12-01.".to_string())
}

fn days_in_month(year: i64, month: i64) -> i64 {
    match month {
        2 => {
            if year % 400 == 0 || (year % 4 == 0 && year % 100 != 0) {
                29
            } else {
                28
            }
        }
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

fn add_days(mut year: i64, mut month: i64, mut day: i64, mut count: i64) -> (i64, i64, i64) {
    while count > 0 {
        let span = days_in_month(year, month);
        if day + count <= span {
            day += count;
            count = 0;
        } else {
            count -= span - day + 1;
            day = 1;
            month += 1;
            if month > 12 {
                month = 1;
                year += 1;
            }
        }
    }
    (year, month, day)
}

fn checked_assignee(assignee: Option<&str>) -> Result<Option<String>, String> {
    match assignee.map(str::trim).filter(|text| !text.is_empty()) {
        Some(value) => Ok(Some(normalize_assignee_key(value)?)),
        None => Ok(None),
    }
}

fn encode_assignees_json(list: &[String]) -> Result<Option<String>, String> {
    if list.is_empty() {
        Ok(None)
    } else {
        serde_json::to_string(list)
            .map(Some)
            .map_err(|_| "Failed to encode assignees.".to_string())
    }
}

fn format_assignees_event(list: &[String]) -> Option<String> {
    if list.is_empty() {
        return None;
    }
    let mut sorted = list.to_vec();
    sorted.sort();
    Some(sorted.join(", "))
}

enum FieldPatch {
    Keep,
    Clear,
    Set(String),
}

struct ValidatedMirroredInput {
    external_source: String,
    external_key: String,
    column_name: String,
    title: String,
    description: FieldPatch,
    assignees: Option<Vec<String>>,
    priority: Option<i64>,
    agent_pulse: FieldPatch,
    pulse_note: FieldPatch,
}

fn validate_mirrored_input(
    external_source: &str,
    input: &MirroredCardInput,
) -> Result<ValidatedMirroredInput, String> {
    let col_name = input.column_name.trim();
    if col_name.chars().count() > 60 || col_name.chars().any(|c| c.is_control()) {
        return Err("Column name must be 60 characters or fewer.".to_string());
    }
    let title = input.title.trim();
    let title_len = title.chars().count();
    if title_len == 0 || title_len > 200 {
        return Err("Card title must be 1 to 200 characters.".to_string());
    }
    let description = match input.description.as_deref() {
        None => FieldPatch::Keep,
        Some(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                FieldPatch::Clear
            } else if trimmed.chars().count() > 10_000 {
                return Err("Card description must be 10,000 characters or fewer.".to_string());
            } else {
                FieldPatch::Set(trimmed.to_string())
            }
        }
    };
    if let Some(p) = input.priority {
        if !(1..=99).contains(&p) {
            return Err("Priority must be between 1 and 99.".to_string());
        }
    }
    let assignees = match input.assignees.as_deref() {
        Some(list) => Some(normalize_assignees(list)?),
        None => None,
    };
    let agent_pulse = match input.agent_pulse.as_deref() {
        None => FieldPatch::Keep,
        Some(raw) if raw.trim().is_empty() => FieldPatch::Clear,
        Some(raw) => match normalize_agent_pulse(Some(raw))? {
            Some(valid) => FieldPatch::Set(valid),
            None => FieldPatch::Clear,
        },
    };
    let pulse_note_raw = match input.pulse_note.as_deref() {
        None => None,
        Some(raw) if raw.trim().is_empty() => None,
        Some(raw) => Some(raw),
    };
    let mirror = normalize_mirror_fields(
        Some(external_source),
        Some(input.external_key.as_str()),
        match &agent_pulse {
            FieldPatch::Set(v) => Some(v.as_str()),
            _ => None,
        },
        pulse_note_raw,
        None,
    )?;
    let pulse_note = match input.pulse_note.as_deref() {
        None => FieldPatch::Keep,
        Some(raw) if raw.trim().is_empty() => FieldPatch::Clear,
        Some(_) => match mirror.pulse_note {
            Some(clean) => FieldPatch::Set(clean),
            None => FieldPatch::Clear,
        },
    };
    let clean_source = mirror
        .external_source
        .ok_or_else(|| "external_source is required.".to_string())?;
    let clean_key = mirror
        .external_key
        .ok_or_else(|| "external_key is required.".to_string())?;

    Ok(ValidatedMirroredInput {
        external_source: clean_source,
        external_key: clean_key,
        column_name: col_name.to_string(),
        title: title.to_string(),
        description,
        assignees,
        priority: input.priority,
        agent_pulse,
        pulse_note,
    })
}

fn resolve_target_column<'a>(columns: &'a [BoardColumn], column_name: &str) -> &'a BoardColumn {
    columns
        .iter()
        .find(|col| col.name.trim().eq_ignore_ascii_case(column_name))
        .unwrap_or(&columns[0])
}

fn advance_date(day: &str, cadence: &str) -> Result<String, String> {
    let parts: Vec<i64> = day.split('-').filter_map(|part| part.parse().ok()).collect();
    if parts.len() != 3 {
        return Err("A date looks like 2026-12-01.".to_string());
    }
    let (year, month, day) = match cadence {
        "day" => add_days(parts[0], parts[1], parts[2], 1),
        "week" => add_days(parts[0], parts[1], parts[2], 7),
        "month" => {
            let mut next_month = parts[1] + 1;
            let mut next_year = parts[0];
            if next_month > 12 {
                next_month = 1;
                next_year += 1;
            }
            let capped = parts[2].min(days_in_month(next_year, next_month));
            (next_year, next_month, capped)
        }
        _ => return Err("Cadence is day, week, or month.".to_string()),
    };
    Ok(format!("{year:04}-{month:02}-{day:02}"))
}

fn map_card(row: &rusqlite::Row<'_>) -> rusqlite::Result<BoardCard> {
    let assignee: Option<String> = row.get(17)?;
    let assignees_json: Option<String> = row.get(19)?;
    let assignees = decode_assignees_column(assignees_json.as_deref(), assignee.as_deref());
    let primary_assignee = assignees.first().cloned().or(assignee);
    Ok(BoardCard {
        id: row.get(0)?,
        column_id: row.get(1)?,
        title: row.get(2)?,
        position: row.get(3)?,
        card_date: row.get(4)?,
        at_time: row.get(5)?,
        description: row.get(6)?,
        card_type: row.get(7)?,
        board_id: row.get(8)?,
        board_name: row.get(9)?,
        completed_at: row.get(10)?,
        archived_at: row.get(11)?,
        lane: row.get(12)?,
        diablo_marked_at: row.get(13)?,
        remind_minutes: row.get(14)?,
        reminded_at: row.get(15)?,
        cadence: row.get(16)?,
        assignee: primary_assignee,
        assignees,
        priority: row.get(18)?,
        external_source: row.get(20)?,
        external_key: row.get(21)?,
        agent_pulse: row.get(22)?,
        pulse_note: row.get(23)?,
        pulse_updated_at: row.get(24)?,
        forgejo_ref: row.get(25)?,
        linked_doc_kind: row.get(26)?,
        linked_doc_ref: row.get(27)?,
        linked_draft_id: row.get(28)?,
    })
}

#[cfg(test)]
mod sync_tests {
    use super::super::Store;

    #[test]
    fn queued_diablo_cards_drop_out_after_sync_and_return_when_marked_again() {
        let path = std::env::temp_dir().join(format!(
            "focus-diablo-sync-{}.db",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let column = store.list_columns(board.id).expect("columns").remove(0);
        let card = store
            .add_board_card(board.id, column.id, "Pay taxes")
            .expect("card");
        store
            .set_board_card_type(card.id, "advanced")
            .expect("advanced");
        store
            .set_board_card_date(card.id, Some("2026-12-10"))
            .expect("date");
        store
            .set_board_card_diablo_mark(card.id, true)
            .expect("mark");

        let queued = store.queued_diablo_cards().expect("queued");
        assert_eq!(queued.len(), 1);
        assert_eq!(queued[0].id, card.id);
        assert!(queued[0].diablo_marked_at.is_some());

        let synced = store.record_diablo_sync(card.id).expect("sync");
        assert!(synced.diablo_marked_at.is_none());
        assert!(store.queued_diablo_cards().expect("after sync").is_empty());

        store
            .set_board_card_diablo_mark(card.id, true)
            .expect("remark");
        let again = store.queued_diablo_cards().expect("remarked");
        assert_eq!(again.len(), 1);
        assert_eq!(again[0].id, card.id);

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn move_board_card_to_board_transfers_shifts_records_and_enforces_guards() {
        let path = std::env::temp_dir().join(format!(
            "focus-move-card-board-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open");
        let board_a = store.list_boards().expect("boards").remove(0);
        let col_a = store.list_columns(board_a.id).expect("cols a").remove(0);
        let board_b = store.create_board("Target Board").expect("board b");
        let col_b = store.list_columns(board_b.id).expect("cols b").remove(0);

        let existing_b = store
            .add_board_card(board_b.id, col_b.id, "Existing on B")
            .expect("existing b");
        let moving = store
            .add_board_card(board_a.id, col_a.id, "Transfer me")
            .expect("moving");

        let moved = store
            .move_board_card_to_board(moving.id, board_b.id, col_b.id)
            .expect("transfer");
        assert_eq!(moved.board_id, board_b.id);
        assert_eq!(moved.column_id, col_b.id);
        assert_eq!(moved.lane, col_b.name);
        assert_eq!(moved.position, 0);

        let shifted_b = store.board_card(existing_b.id).expect("shifted");
        assert_eq!(shifted_b.position, existing_b.position + 1);

        let events = store.list_card_events(moving.id).expect("events");
        assert!(events.iter().any(|e| {
            e.field == "board"
                && e.old_value.as_deref() == Some(board_a.name.as_str())
                && e.new_value.as_deref() == Some(board_b.name.as_str())
        }));

        // Guard: column not belonging to target board
        assert!(
            store
                .move_board_card_to_board(moving.id, board_b.id, col_a.id)
                .is_err()
        );

        // Guard: archived card cannot be transferred
        store.archive_board_card(moving.id).expect("archive");
        assert!(
            store
                .move_board_card_to_board(moving.id, board_a.id, col_a.id)
                .is_err()
        );

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn bulk_update_board_cards_enforces_bounds_dedupe_overflow_and_preserves_co_assignees() {
        use super::{BulkAssigneeMode, BulkCardPatch};
        let path = std::env::temp_dir().join(format!(
            "valdorian-bulk-cards-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open");
        let groups = store.list_board_groups().expect("groups");
        let board = store
            .create_board_with_columns(
                "Bulk Board",
                Some(groups[0].id),
                &["Backlog".to_string(), "Doing".to_string()],
            )
            .expect("board");
        let cols = store.list_columns(board.id).expect("cols");
        store.add_board_card(board.id, cols[0].id, "One").expect("c1");
        store.add_board_card(board.id, cols[0].id, "Two").expect("c2");
        store.add_board_card(board.id, cols[0].id, "Recurring").expect("c3");
        let cards = store.list_board_cards(board.id).expect("cards");
        let c1 = cards.iter().find(|c| c.title == "One").expect("1");
        let c2 = cards.iter().find(|c| c.title == "Two").expect("2");
        let c3 = cards.iter().find(|c| c.title == "Recurring").expect("3");

        // Raw > 200 rejected before dedupe
        let too_many = vec![c1.id; 201];
        assert!(store
            .bulk_update_board_cards(
                board.id,
                &too_many,
                BulkCardPatch::SetPriority { priority: Some(1) },
            )
            .is_err());

        // Set priority with duplicate & no-op count
        let res = store
            .bulk_update_board_cards(
                board.id,
                &[c1.id, c1.id, c2.id],
                BulkCardPatch::SetPriority { priority: Some(2) },
            )
            .expect("bulk prio");
        assert_eq!(res.updated_count, 2);
        assert_eq!(res.skipped_count, 0);
        let res2 = store
            .bulk_update_board_cards(
                board.id,
                &[c1.id, c2.id],
                BulkCardPatch::SetPriority { priority: Some(2) },
            )
            .expect("bulk prio noop");
        assert_eq!(res2.updated_count, 0);
        assert_eq!(res2.skipped_count, 2);

        // Co-assignees preserved on MoveColumn
        store
            .set_board_card_assignees(
                c1.id,
                &["a".to_string(), "b".to_string(), "c".to_string(), "d".to_string()],
            )
            .expect("4 assignees");
        let moved = store
            .bulk_update_board_cards(
                board.id,
                &[c1.id, c2.id],
                BulkCardPatch::MoveColumn { column_id: cols[1].id },
            )
            .expect("bulk move");
        assert_eq!(moved.updated_count, 2);
        let c1_after = store.board_card(c1.id).expect("c1 after");
        assert_eq!(c1_after.column_id, cols[1].id);
        assert_eq!(c1_after.assignees, vec!["a", "b", "c", "d"]);

        // Add overflow (> 5) fails closed with zero partial edits
        assert!(store
            .bulk_update_board_cards(
                board.id,
                &[c2.id, c1.id],
                BulkCardPatch::UpdateAssignees {
                    mode: BulkAssigneeMode::Add,
                    assignees: vec!["e".to_string(), "f".to_string()],
                },
            )
            .is_err());
        assert!(store.board_card(c2.id).expect("c2 untouched").assignees.is_empty());

        // Recurring card deduplicated so [c3, c3] advances only once
        store.set_board_card_date(c3.id, Some("2026-12-01")).expect("date");
        store.set_board_card_cadence(c3.id, Some("day")).expect("cadence");
        let completed = store
            .bulk_update_board_cards(
                board.id,
                &[c3.id, c3.id],
                BulkCardPatch::SetCompleted { completed: true },
            )
            .expect("complete deduped");
        assert_eq!(completed.updated_count, 1);
        assert_eq!(
            store.board_card(c3.id).expect("c3 after").card_date.as_deref(),
            Some("2026-12-02")
        );

        // Archived card fails closed
        store.archive_board_card(c2.id).expect("archive c2");
        assert!(store
            .bulk_update_board_cards(
                board.id,
                &[c1.id, c2.id],
                BulkCardPatch::SetPriority { priority: Some(1) },
            )
            .is_err());

        let _ = std::fs::remove_file(&path);
    }
}

