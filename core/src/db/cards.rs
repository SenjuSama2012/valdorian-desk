fn db_card_err(_err: rusqlite::Error) -> String {
    "Board card database operation failed.".to_string()
}

use rusqlite::{params, Connection};

use super::agents::blank;
use super::*;

macro_rules! card_sql {
    ($suffix:literal) => {
        concat!(
            "SELECT c.id, c.column_id, c.title, c.position, c.card_date, c.at_time, c.description, ",
            "c.card_type, c.board_id, b.name, c.completed_at, c.archived_at, c.lane, c.diablo_marked_at, ",
            "c.remind_minutes, c.reminded_at, c.cadence, c.assignee, c.priority ",
            "FROM board_cards c ",
            "JOIN boards b ON b.id = c.board_id ",
            $suffix
        )
    };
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
            "INSERT INTO board_cards (lane, title, description, priority, position, board_id, column_id, card_date, card_type, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6, NULL, 'simple', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
            params![column.name, title, clean_description, priority, board_id, column_id],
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
        let assignee = match assignee.map(str::trim).filter(|text| !text.is_empty()) {
            Some("default" | "frey" | "gabiru") => assignee.map(str::trim),
            Some(_) => return Err("Assignee is default, frey, or gabiru.".to_string()),
            None => None,
        };
        let current = self.board_card(id)?;
        if current.assignee.as_deref() == assignee {
            return Ok(current);
        }
        self.commit_audited_card_update(
            id,
            "assignee",
            current.assignee.as_deref(),
            |conn| {
                conn.execute(
                    "UPDATE board_cards
                     SET assignee = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![assignee, id],
                )
            },
            |next| next.assignee.clone(),
        )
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
        match self.set_board_card_assignee(id, assignee) {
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

fn checked_assignee(assignee: Option<&str>) -> Result<Option<&str>, String> {
    match assignee.map(str::trim).filter(|text| !text.is_empty()) {
        Some(value @ ("default" | "frey" | "gabiru")) => Ok(Some(value)),
        Some(_) => Err("Assignee is default, frey, or gabiru.".to_string()),
        None => Ok(None),
    }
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
        assignee: row.get(17)?,
        priority: row.get(18)?,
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
}

