use rusqlite::{params, OptionalExtension};

use super::sync_codec::{
    MAX_BOARD_ASSIGNEES, derive_assignee_slug, normalize_assignee_kind, normalize_template_columns,
    normalize_template_input,
};
use super::*;

const MAX_BOARD_TEMPLATES: i64 = 100;

pub const BOARD_COLUMN_ACCENTS: &[&str] = &[
    "slate", "indigo", "sky", "emerald", "amber", "coral", "violet", "rose",
];

pub fn normalize_column_accent(raw: Option<&str>) -> Result<Option<String>, String> {
    let Some(value) = raw else {
        return Ok(None);
    };
    let trimmed = value.trim().to_ascii_lowercase();
    if trimmed.is_empty() || trimmed == "neutral" {
        return Ok(None);
    }
    if BOARD_COLUMN_ACCENTS.contains(&trimmed.as_str()) {
        Ok(Some(trimmed))
    } else {
        Err("Unsupported board column accent.".to_string())
    }
}

fn db_board_err(_err: rusqlite::Error) -> String {
    "Board database operation failed.".to_string()
}

impl Store {
    /// Load a board's metadata, group, columns, open cards, and optionally archived cards in one call.
    /// `max_open_cards` / `max_archived_cards` apply optional caps (`Some(500)`/`Some(200)` for MCP, `None` for UI).
    pub fn get_board_snapshot(
        &self,
        board_id: i64,
        include_archived: bool,
        max_open_cards: Option<usize>,
        max_archived_cards: Option<usize>,
    ) -> Result<BoardSnapshot, String> {
        let board = self.board(board_id)?;
        let group = self
            .conn
            .query_row(
                "SELECT id, name, position FROM board_groups WHERE id = ?1 AND deleted_at IS NULL",
                [board.group_id],
                |row| {
                    Ok(BoardGroup {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        position: row.get(2)?,
                    })
                },
            )
            .optional()
            .map_err(db_board_err)?;
        let columns = self.list_columns(board_id)?;
        let mut cards = self.list_board_cards(board_id)?;
        let cards_truncated = if let Some(cap) = max_open_cards {
            if cards.len() > cap {
                cards.truncate(cap);
                true
            } else {
                false
            }
        } else {
            false
        };
        let (archived_cards, archived_truncated) = if include_archived {
            let mut archived = self.list_archived_board_cards(board_id)?;
            let truncated = if let Some(cap) = max_archived_cards {
                if archived.len() > cap {
                    archived.truncate(cap);
                    true
                } else {
                    false
                }
            } else {
                false
            };
            (Some(archived), truncated)
        } else {
            (None, false)
        };
        Ok(BoardSnapshot {
            board,
            group,
            columns,
            cards,
            archived_cards,
            cards_truncated,
            archived_truncated,
        })
    }

    pub fn list_board_groups(&self) -> Result<Vec<BoardGroup>, String> {
        let mut statement = self
            .conn
            .prepare("SELECT id, name, position FROM board_groups WHERE deleted_at IS NULL ORDER BY position, id")
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok(BoardGroup {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    position: row.get(2)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    pub fn create_board_group(&self, name: &str) -> Result<BoardGroup, String> {
        let name = name.trim();
        if name.is_empty() {
            return Err("A group needs a name.".to_string());
        }
        let position: i64 = self
            .conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM board_groups WHERE deleted_at IS NULL",
                [],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())?;
        self.conn
            .execute(
                "INSERT INTO board_groups (name, position, created_at, updated_at)
                 VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![name, position],
            )
            .map_err(|err| err.to_string())?;
        let id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("board_group", id);
        self.conn
            .query_row(
                "SELECT id, name, position FROM board_groups WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                |row| {
                    Ok(BoardGroup {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        position: row.get(2)?,
                    })
                },
            )
            .map_err(|err| err.to_string())
    }

    pub fn list_boards(&self) -> Result<Vec<Board>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT b.id, b.name, b.group_id, b.position
                 FROM boards b
                 LEFT JOIN board_groups g ON g.id = b.group_id
                 WHERE b.deleted_at IS NULL
                 ORDER BY COALESCE(g.position, 0), COALESCE(g.id, 0), b.position, b.id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok(Board {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    group_id: row.get(2)?,
                    position: row.get(3)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    pub fn create_board(&self, name: &str) -> Result<Board, String> {
        self.create_board_in(name, None)
    }

    pub fn create_board_in(&self, name: &str, group_id: Option<i64>) -> Result<Board, String> {
        let name = name.trim();
        if name.is_empty() {
            return Err("A board needs a name.".to_string());
        }
        let group_id = match group_id {
            Some(id) => id,
            None => self
                .conn
                .query_row(
                    "SELECT id FROM board_groups WHERE deleted_at IS NULL ORDER BY position, id LIMIT 1",
                    [],
                    |row| row.get(0),
                )
                .map_err(|_| "A board needs a group.".to_string())?,
        };
        let position: i64 = self
            .conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM boards WHERE group_id = ?1 AND deleted_at IS NULL",
                [group_id],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())?;
        self.conn
            .execute(
                "INSERT INTO boards (name, group_id, position, created_at, updated_at)
                 VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![name, group_id, position],
            )
            .map_err(|err| err.to_string())?;
        let id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("board", id);
        self.seed_columns(id)?;
        for col in self.list_columns(id)? {
            self.maybe_enqueue_sync_upsert("board_column", col.id);
        }
        self.board(id)
    }

    pub fn create_board_with_columns(
        &self,
        name: &str,
        group_id: Option<i64>,
        columns: &[String],
    ) -> Result<Board, String> {
        let name = name.trim();
        let name_len = name.chars().count();
        if name_len == 0 {
            return Err("A board needs a name.".to_string());
        }
        if name_len > 120 {
            return Err("Board name must be 120 characters or fewer.".to_string());
        }
        let clean_columns = normalize_template_columns(columns)?;
        let group_id = match group_id {
            Some(id) => {
                let exists: Option<i64> = self
                    .conn
                    .query_row(
                        "SELECT id FROM board_groups WHERE id = ?1 AND deleted_at IS NULL",
                        [id],
                        |row| row.get(0),
                    )
                    .optional()
                    .map_err(db_board_err)?;
                exists.ok_or_else(|| "That board group does not exist.".to_string())?
            }
            None => self
                .conn
                .query_row(
                    "SELECT id FROM board_groups WHERE deleted_at IS NULL ORDER BY position, id LIMIT 1",
                    [],
                    |row| row.get(0),
                )
                .map_err(|_| "A board needs a group.".to_string())?,
        };

        let tx = self.conn.unchecked_transaction().map_err(db_board_err)?;
        let position: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM boards WHERE group_id = ?1 AND deleted_at IS NULL",
                [group_id],
                |row| row.get(0),
            )
            .map_err(db_board_err)?;
        tx.execute(
            "INSERT INTO boards (name, group_id, position, created_at, updated_at)
             VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
            params![name, group_id, position],
        )
        .map_err(db_board_err)?;
        let board_id = tx.last_insert_rowid();
        let mut created_column_ids = Vec::with_capacity(clean_columns.len());
        for (idx, col_name) in clean_columns.iter().enumerate() {
            let col_pos = i64::try_from(idx)
                .map_err(|_| "Too many columns for one board.".to_string())?;
            tx.execute(
                "INSERT INTO board_columns (board_id, name, position, created_at, updated_at)
                 VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![board_id, col_name, col_pos],
            )
            .map_err(db_board_err)?;
            created_column_ids.push(tx.last_insert_rowid());
        }
        tx.commit().map_err(db_board_err)?;

        self.maybe_enqueue_sync_upsert("board", board_id);
        for col_id in created_column_ids {
            self.maybe_enqueue_sync_upsert("board_column", col_id);
        }
        self.board(board_id)
    }

    pub fn move_board_group(&self, id: i64, index: i64) -> Result<Vec<BoardGroup>, String> {
        let mut groups = self.list_board_groups()?;
        let Some(current_idx) = groups.iter().position(|g| g.id == id) else {
            return Err("That board group does not exist.".to_string());
        };
        let moved = groups.remove(current_idx);
        let max_index = groups.len();
        let clamped = if index <= 0 {
            0
        } else {
            usize::try_from(index).unwrap_or(max_index).min(max_index)
        };
        groups.insert(clamped, moved);

        let mut changed_ids = Vec::new();
        let tx = self.conn.unchecked_transaction().map_err(db_board_err)?;
        for (pos, group) in groups.iter().enumerate() {
            let next_pos =
                i64::try_from(pos).map_err(|_| "Too many board groups.".to_string())?;
            if group.position != next_pos {
                tx.execute(
                    "UPDATE board_groups
                     SET position = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2 AND deleted_at IS NULL",
                    params![next_pos, group.id],
                )
                .map_err(db_board_err)?;
                changed_ids.push(group.id);
            }
        }
        tx.commit().map_err(db_board_err)?;
        for changed_id in changed_ids {
            self.maybe_enqueue_sync_upsert("board_group", changed_id);
        }
        self.list_board_groups()
    }

    pub fn list_board_templates(&self) -> Result<Vec<BoardTemplate>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, name, columns_json, created_at, updated_at
                 FROM board_templates
                 WHERE deleted_at IS NULL
                 ORDER BY name COLLATE NOCASE, id
                 LIMIT 100",
            )
            .map_err(db_board_err)?;
        let rows = statement
            .query_map([], |row| {
                let columns_json: String = row.get(2)?;
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    columns_json,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                ))
            })
            .map_err(db_board_err)?;
        let mut out = Vec::new();
        for item in rows {
            let (id, name, columns_json, created_at, updated_at) = item.map_err(db_board_err)?;
            let columns: Vec<String> = serde_json::from_str(&columns_json)
                .map_err(|_| "Stored board template columns are invalid.".to_string())?;
            out.push(BoardTemplate {
                id,
                name,
                columns,
                created_at,
                updated_at,
            });
        }
        Ok(out)
    }

    pub fn create_board_template(
        &self,
        name: &str,
        columns: &[String],
    ) -> Result<BoardTemplate, String> {
        let (clean_name, clean_columns) = normalize_template_input(name, columns)?;
        let count: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM board_templates WHERE deleted_at IS NULL",
                [],
                |row| row.get(0),
            )
            .map_err(db_board_err)?;
        if count >= MAX_BOARD_TEMPLATES {
            return Err("You can save at most 100 custom board templates.".to_string());
        }
        let columns_json = serde_json::to_string(&clean_columns)
            .map_err(|_| "Failed to encode template columns.".to_string())?;
        self.conn
            .execute(
                "INSERT INTO board_templates (name, columns_json, created_at, updated_at)
                 VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![clean_name, columns_json],
            )
            .map_err(db_board_err)?;
        let id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("board_template", id);
        let (created_at, updated_at): (String, String) = self
            .conn
            .query_row(
                "SELECT created_at, updated_at FROM board_templates WHERE id = ?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(db_board_err)?;
        Ok(BoardTemplate {
            id,
            name: clean_name,
            columns: clean_columns,
            created_at,
            updated_at,
        })
    }

    pub fn delete_board_template(&self, id: i64) -> Result<Vec<BoardTemplate>, String> {
        let exists: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM board_templates WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                |row| row.get(0),
            )
            .optional()
            .map_err(db_board_err)?;
        if exists.is_some() {
            let soft_deleted =
                self.maybe_soft_delete_sync_row("board_templates", "board_template", id)?;
            if !soft_deleted {
                self.conn
                    .execute("DELETE FROM board_templates WHERE id = ?1", [id])
                    .map_err(db_board_err)?;
            }
        }
        self.list_board_templates()
    }

    pub fn list_board_assignees(&self) -> Result<Vec<BoardAssignee>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, slug, display_name, kind, created_at, updated_at
                 FROM board_assignees
                 WHERE deleted_at IS NULL
                 ORDER BY display_name COLLATE NOCASE, id
                 LIMIT 100",
            )
            .map_err(db_board_err)?;
        let rows = statement
            .query_map([], |row| {
                Ok(BoardAssignee {
                    id: row.get(0)?,
                    slug: row.get(1)?,
                    display_name: row.get(2)?,
                    kind: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                })
            })
            .map_err(db_board_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_board_err)
    }

    pub fn list_assignee_roster(&self) -> Result<Vec<AssigneeOption>, String> {
        let mut roster = Vec::new();
        let mut seen = std::collections::HashSet::new();

        for agent in self.list_agents()? {
            let source = agent
                .profile
                .as_deref()
                .map(str::trim)
                .filter(|p| !p.is_empty())
                .unwrap_or(agent.name.as_str());
            if let Ok(slug) = derive_assignee_slug(source) {
                if seen.insert(slug.clone()) {
                    roster.push(AssigneeOption {
                        slug,
                        display_name: agent.name,
                        kind: "agent".to_string(),
                        agent_id: Some(agent.id),
                        custom_id: None,
                    });
                }
            }
        }

        let mut custom = self.list_board_assignees()?;
        custom.sort_by_key(|a| a.id);
        for item in custom {
            let key = item.slug.to_ascii_lowercase();
            if seen.insert(key) {
                roster.push(AssigneeOption {
                    slug: item.slug,
                    display_name: item.display_name,
                    kind: item.kind,
                    agent_id: None,
                    custom_id: Some(item.id),
                });
            }
        }
        Ok(roster)
    }

    pub fn create_board_assignee(
        &self,
        display_name: &str,
        kind: Option<&str>,
    ) -> Result<BoardAssignee, String> {
        let clean_name = display_name.trim();
        let name_len = clean_name.chars().count();
        if name_len == 0 || name_len > 64 || clean_name.chars().any(|c| c.is_control()) {
            return Err("Assignee name must be 1 to 64 characters.".to_string());
        }
        let clean_kind = normalize_assignee_kind(kind)?;
        let slug = derive_assignee_slug(clean_name)?;

        for agent in self.list_agents()? {
            let source = agent
                .profile
                .as_deref()
                .map(str::trim)
                .filter(|p| !p.is_empty())
                .unwrap_or(agent.name.as_str());
            if let Ok(agent_slug) = derive_assignee_slug(source) {
                if agent_slug == slug {
                    return Err("An agent with that assignee slug already exists.".to_string());
                }
            }
        }

        let existing: Option<(i64, Option<String>)> = self
            .conn
            .query_row(
                "SELECT id, deleted_at FROM board_assignees
                 WHERE LOWER(slug) = ?1
                 ORDER BY CASE WHEN deleted_at IS NULL THEN 0 ELSE 1 END, id ASC
                 LIMIT 1",
                params![slug],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(db_board_err)?;

        if let Some((_, None)) = existing {
            return Err("An assignee with that slug already exists.".to_string());
        }

        let count: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM board_assignees WHERE deleted_at IS NULL",
                [],
                |row| row.get(0),
            )
            .map_err(db_board_err)?;
        if count >= MAX_BOARD_ASSIGNEES {
            return Err("You can save at most 100 custom assignees.".to_string());
        }

        let id = if let Some((tomb_id, Some(_))) = existing {
            self.conn
                .execute(
                    "UPDATE board_assignees
                     SET display_name = ?1, kind = ?2, deleted_at = NULL,
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?3",
                    params![clean_name, clean_kind, tomb_id],
                )
                .map_err(db_board_err)?;
            tomb_id
        } else {
            self.conn
                .execute(
                    "INSERT INTO board_assignees (slug, display_name, kind, created_at, updated_at)
                     VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                    params![slug, clean_name, clean_kind],
                )
                .map_err(db_board_err)?;
            self.conn.last_insert_rowid()
        };

        self.maybe_enqueue_sync_upsert("board_assignee", id);
        self.conn
            .query_row(
                "SELECT id, slug, display_name, kind, created_at, updated_at
                 FROM board_assignees
                 WHERE id = ?1",
                [id],
                |row| {
                    Ok(BoardAssignee {
                        id: row.get(0)?,
                        slug: row.get(1)?,
                        display_name: row.get(2)?,
                        kind: row.get(3)?,
                        created_at: row.get(4)?,
                        updated_at: row.get(5)?,
                    })
                },
            )
            .map_err(db_board_err)
    }

    pub fn delete_board_assignee(&self, id: i64) -> Result<Vec<BoardAssignee>, String> {
        let exists: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM board_assignees WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                |row| row.get(0),
            )
            .optional()
            .map_err(db_board_err)?;
        if exists.is_some() {
            let soft_deleted =
                self.maybe_soft_delete_sync_row("board_assignees", "board_assignee", id)?;
            if !soft_deleted {
                self.conn
                    .execute("DELETE FROM board_assignees WHERE id = ?1", [id])
                    .map_err(db_board_err)?;
            }
        }
        self.list_board_assignees()
    }

    pub fn rename_board(&self, id: i64, name: &str) -> Result<Board, String> {
        let name = name.trim();
        if name.is_empty() {
            return Err("A board needs a name.".to_string());
        }
        let _board = self.board(id)?;
        self.conn
            .execute(
                "UPDATE boards
                 SET name = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?2 AND deleted_at IS NULL",
                params![name, id],
            )
            .map_err(|err| err.to_string())?;
        self.maybe_enqueue_sync_upsert("board", id);
        self.board(id)
    }

    pub fn rename_board_group(&self, id: i64, name: &str) -> Result<BoardGroup, String> {
        let name = name.trim();
        if name.is_empty() {
            return Err("A group needs a name.".to_string());
        }
        let groups = self.list_board_groups()?;
        if !groups.iter().any(|group| group.id == id) {
            return Err(format!("No group with id {id}"));
        }
        self.conn
            .execute(
                "UPDATE board_groups
                 SET name = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?2 AND deleted_at IS NULL",
                params![name, id],
            )
            .map_err(|err| err.to_string())?;
        self.maybe_enqueue_sync_upsert("board_group", id);
        self.list_board_groups()?
            .into_iter()
            .find(|group| group.id == id)
            .ok_or_else(|| format!("No group with id {id}"))
    }

    /// A new board in `group_id` with the same columns and cards. History stays on the original.
    pub fn copy_board(&self, id: i64, group_id: i64) -> Result<Board, String> {
        run_immediate_tx(&self.conn, || {
            let source = self.board(id)?;
            self.clone_board_inner(id, &source.name, group_id, true, true, false)
        })
    }

    /// Duplicates a board inside an explicit `BEGIN IMMEDIATE` transaction with
    /// fresh `sync_id`s and strict parent-before-child transactional outbox enqueueing.
    pub fn duplicate_board(
        &self,
        source_board_id: i64,
        name: &str,
        group_id: Option<i64>,
        options: DuplicateBoardOptions,
    ) -> Result<Board, String> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err("A board needs a name.".to_string());
        }
        if trimmed.chars().count() > 120 {
            return Err("Board name must be 120 characters or fewer.".to_string());
        }
        if trimmed.chars().any(char::is_control) {
            return Err("Board name cannot contain control characters.".to_string());
        }
        run_immediate_tx(&self.conn, || {
            let source = self.board(source_board_id)?;
            let target_group_id = group_id.unwrap_or(source.group_id);
            self.clone_board_inner(
                source_board_id,
                trimmed,
                target_group_id,
                options.include_active_cards,
                options.include_card_assignees_and_dates,
                true,
            )
        })
    }

    fn clone_board_inner(
        &self,
        id: i64,
        name: &str,
        group_id: i64,
        include_cards: bool,
        include_card_assignees_and_dates: bool,
        active_only_fresh_metadata: bool,
    ) -> Result<Board, String> {
        let group_exists: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM board_groups WHERE id = ?1 AND deleted_at IS NULL",
                [group_id],
                |row| row.get(0),
            )
            .map_err(db_board_err)?;
        if group_exists == 0 {
            return Err("That group is gone.".to_string());
        }
        let columns = self.list_columns(id)?;
        let cards = if include_cards {
            self.card_snapshots_filtered(id, active_only_fresh_metadata)?
        } else {
            Vec::new()
        };
        let position: i64 = self
            .conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM boards WHERE group_id = ?1 AND deleted_at IS NULL",
                [group_id],
                |row| row.get(0),
            )
            .map_err(db_board_err)?;
        self.conn
            .execute(
                "INSERT INTO boards (name, group_id, position, created_at, updated_at)
                 VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![name, group_id, position],
            )
            .map_err(db_board_err)?;
        let new_id = self.conn.last_insert_rowid();
        let mut column_ids: std::collections::HashMap<i64, (i64, String)> =
            std::collections::HashMap::new();
        let mut new_col_ids: Vec<i64> = Vec::with_capacity(columns.len());
        for column in &columns {
            self.conn
                .execute(
                    "INSERT INTO board_columns (board_id, name, position, accent, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                    params![new_id, column.name, column.position, column.accent],
                )
                .map_err(db_board_err)?;
            let new_col_id = self.conn.last_insert_rowid();
            column_ids.insert(column.id, (new_col_id, column.name.clone()));
            new_col_ids.push(new_col_id);
        }
        let mut new_card_ids: Vec<i64> = Vec::with_capacity(cards.len());
        for card in &cards {
            let Some((column_id, col_name)) = column_ids.get(&card.column_id) else {
                if active_only_fresh_metadata {
                    continue;
                }
                return Err("A card lost its column.".to_string());
            };
            let (lane, card_type, card_date, at_time, remind_minutes, cadence, assignee, assignees_json) =
                if active_only_fresh_metadata {
                    if include_card_assignees_and_dates {
                        (
                            col_name.as_str(),
                            card.card_type.as_str(),
                            card.card_date.as_deref(),
                            card.at_time.as_deref(),
                            card.remind_minutes,
                            card.cadence.as_deref(),
                            card.assignee.as_deref(),
                            card.assignees_json.as_deref(),
                        )
                    } else {
                        (col_name.as_str(), "simple", None, None, None, None, None, None)
                    }
                } else {
                    (
                        card.lane.as_str(),
                        card.card_type.as_str(),
                        card.card_date.as_deref(),
                        card.at_time.as_deref(),
                        card.remind_minutes,
                        card.cadence.as_deref(),
                        card.assignee.as_deref(),
                        card.assignees_json.as_deref(),
                    )
                };
            let (completed_at, archived_at, diablo_marked_at, reminded_at, forgejo_ref) =
                if active_only_fresh_metadata {
                    (None, None, None, None, None)
                } else {
                    (
                        card.completed_at.as_deref(),
                        card.archived_at.as_deref(),
                        card.diablo_marked_at.as_deref(),
                        card.reminded_at.as_deref(),
                        card.forgejo_ref.as_deref(),
                    )
                };
            self.conn
                .execute(
                    "INSERT INTO board_cards (
                        lane, title, position, board_id, column_id, card_date, at_time, description,
                        card_type, completed_at, archived_at, diablo_marked_at, remind_minutes,
                        reminded_at, cadence, assignee, assignees_json, priority, forgejo_ref,
                        created_at, updated_at
                     ) VALUES (
                        ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19,
                        strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     )",
                    params![
                        lane,
                        card.title,
                        card.position,
                        new_id,
                        column_id,
                        card_date,
                        at_time,
                        card.description,
                        card_type,
                        completed_at,
                        archived_at,
                        diablo_marked_at,
                        remind_minutes,
                        reminded_at,
                        cadence,
                        assignee,
                        assignees_json,
                        card.priority,
                        forgejo_ref,
                    ],
                )
                .map_err(db_board_err)?;
            new_card_ids.push(self.conn.last_insert_rowid());
        }
        if let Some(device_id) = self.sync_device_id_strict()? {
            self.enqueue_sync_upsert_inner(EntityType::Board, new_id, &device_id)?;
            for cid in &new_col_ids {
                self.enqueue_sync_upsert_inner(EntityType::BoardColumn, *cid, &device_id)?;
            }
            for card_id in &new_card_ids {
                self.enqueue_sync_upsert_inner(EntityType::BoardCard, *card_id, &device_id)?;
            }
        }
        self.board(new_id)
    }

    fn card_snapshots_filtered(
        &self,
        board_id: i64,
        active_only: bool,
    ) -> Result<Vec<CardSnapshot>, String> {
        let sql = if active_only {
            "SELECT column_id, lane, title, position, card_date, at_time, description, card_type,
                    completed_at, archived_at, diablo_marked_at, remind_minutes, reminded_at,
                    cadence, assignee, assignees_json, priority, forgejo_ref
             FROM board_cards
             WHERE board_id = ?1 AND deleted_at IS NULL AND archived_at IS NULL AND completed_at IS NULL
             ORDER BY position, id"
        } else {
            "SELECT column_id, lane, title, position, card_date, at_time, description, card_type,
                    completed_at, archived_at, diablo_marked_at, remind_minutes, reminded_at,
                    cadence, assignee, assignees_json, priority, forgejo_ref
             FROM board_cards
             WHERE board_id = ?1 AND deleted_at IS NULL
             ORDER BY position, id"
        };
        let mut statement = self.conn.prepare(sql).map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([board_id], |row| {
                Ok(CardSnapshot {
                    column_id: row.get(0)?,
                    lane: row.get(1)?,
                    title: row.get(2)?,
                    position: row.get(3)?,
                    card_date: row.get(4)?,
                    at_time: row.get(5)?,
                    description: row.get(6)?,
                    card_type: row.get(7)?,
                    completed_at: row.get(8)?,
                    archived_at: row.get(9)?,
                    diablo_marked_at: row.get(10)?,
                    remind_minutes: row.get(11)?,
                    reminded_at: row.get(12)?,
                    cadence: row.get(13)?,
                    assignee: row.get(14)?,
                    assignees_json: row.get(15)?,
                    priority: row.get(16)?,
                    forgejo_ref: row.get(17)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    pub fn move_board(&self, id: i64, group_id: i64, index: i64) -> Result<Vec<Board>, String> {
        let current = self.board(id)?;
        let group_exists: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM board_groups WHERE id = ?1 AND deleted_at IS NULL",
                [group_id],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())?;
        if group_exists == 0 {
            return Err("That group is gone.".to_string());
        }
        let mut target = self.group_board_ids(group_id)?;
        target.retain(|board_id| *board_id != id);
        let slot = usize::try_from(index.max(0)).unwrap_or(target.len());
        let slot = slot.min(target.len());
        target.insert(slot, id);
        for (position, board_id) in target.iter().enumerate() {
            let position = i64::try_from(position).map_err(|_| "A group holds too many boards.".to_string())?;
            self.conn
                .execute(
                    "UPDATE boards SET group_id = ?1, position = ?2, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?3",
                    params![group_id, position, board_id],
                )
                .map_err(|err| err.to_string())?;
            self.maybe_enqueue_sync_upsert("board", *board_id);
        }
        if current.group_id != group_id {
            let left = self.group_board_ids(current.group_id)?;
            for (position, board_id) in left.iter().enumerate() {
                let position = i64::try_from(position).map_err(|_| "A group holds too many boards.".to_string())?;
                self.conn
                    .execute(
                        "UPDATE boards SET position = ?1 WHERE id = ?2",
                        params![position, board_id],
                    )
                    .map_err(|err| err.to_string())?;
                self.maybe_enqueue_sync_upsert("board", *board_id);
            }
        }
        self.list_boards()
    }

    /// Move this group's boards onto General, then remove the group.
    /// General itself stays, so a board always has a home.
    pub fn delete_board_group(&self, id: i64) -> Result<Vec<BoardGroup>, String> {
        let groups = self.list_board_groups()?;
        if !groups.iter().any(|group| group.id == id) {
            return Err(format!("No group with id {id}"));
        }
        let home_id = match groups
            .iter()
            .find(|group| group.name == "General")
            .or_else(|| groups.first())
        {
            Some(group) => group.id,
            None => return Err("A board needs a group.".to_string()),
        };
        if home_id == id {
            return Err("General stays so boards have a home.".to_string());
        }
        let moving = self.group_board_ids(id)?;
        let start: i64 = self
            .conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM boards WHERE group_id = ?1 AND deleted_at IS NULL",
                [home_id],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())?;
        self.conn
            .execute("SAVEPOINT delete_board_group", [])
            .map_err(|err| err.to_string())?;
        let moved = (|| -> Result<(), String> {
            for (offset, board_id) in moving.iter().enumerate() {
                let offset = i64::try_from(offset).map_err(|_| "A group holds too many boards.".to_string())?;
                let position = start
                    .checked_add(offset)
                    .ok_or_else(|| "A group holds too many boards.".to_string())?;
                self.conn
                    .execute(
                        "UPDATE boards
                         SET group_id = ?1, position = ?2, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = ?3",
                        params![home_id, position, board_id],
                    )
                    .map_err(|err| err.to_string())?;
                self.maybe_enqueue_sync_upsert("board", *board_id);
            }
            if !self.maybe_soft_delete_sync_row("board_groups", "board_group", id)? {
                self.conn
                    .execute("DELETE FROM board_groups WHERE id = ?1", [id])
                    .map_err(|err| err.to_string())?;
            }
            Ok(())
        })();
        if let Err(err) = moved {
            let _ = self.conn.execute("ROLLBACK TO delete_board_group", []);
            let _ = self.conn.execute("RELEASE delete_board_group", []);
            return Err(err);
        }
        self.conn
            .execute("RELEASE delete_board_group", [])
            .map_err(|err| err.to_string())?;
        self.list_board_groups()
    }

    pub fn delete_board(&self, id: i64) -> Result<Vec<Board>, String> {
        let _board = self.board(id)?;
        if self.is_sync_active() {
            let card_ids: Vec<i64> = {
                let mut stmt = self
                    .conn
                    .prepare("SELECT id FROM board_cards WHERE board_id = ?1 AND deleted_at IS NULL")
                    .map_err(|err| err.to_string())?;
                stmt.query_map([id], |r| r.get(0))
                    .map_err(|err| err.to_string())?
                    .filter_map(Result::ok)
                    .collect()
            };
            for cid in card_ids {
                self.maybe_soft_delete_sync_row("board_cards", "board_card", cid)?;
            }
            let col_ids = self.column_ids(id)?;
            for col_id in col_ids {
                self.maybe_soft_delete_sync_row("board_columns", "board_column", col_id)?;
            }
            self.maybe_soft_delete_sync_row("boards", "board", id)?;
            return self.list_boards();
        }
        self.conn
            .execute("DELETE FROM board_cards WHERE board_id = ?1", [id])
            .map_err(|err| err.to_string())?;
        self.conn
            .execute("DELETE FROM board_columns WHERE board_id = ?1", [id])
            .map_err(|err| err.to_string())?;
        self.conn
            .execute("DELETE FROM boards WHERE id = ?1", [id])
            .map_err(|err| err.to_string())?;
        self.list_boards()
    }

    pub fn list_columns(&self, board_id: i64) -> Result<Vec<BoardColumn>, String> {
        let _board = self.board(board_id)?;
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, board_id, name, position, accent
                 FROM board_columns WHERE board_id = ?1 AND deleted_at IS NULL ORDER BY position, id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([board_id], |row| {
                Ok(BoardColumn {
                    id: row.get(0)?,
                    board_id: row.get(1)?,
                    name: row.get(2)?,
                    position: row.get(3)?,
                    accent: row.get(4)?,
                })
            })
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    pub fn set_column_accent(
        &self,
        column_id: i64,
        accent: Option<&str>,
    ) -> Result<Vec<BoardColumn>, String> {
        let normalized = normalize_column_accent(accent)?;
        let board_id = run_immediate_tx(&self.conn, || {
            let column = self.column(column_id)?;
            self.conn
                .execute(
                    "UPDATE board_columns
                     SET accent = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2 AND deleted_at IS NULL",
                    params![normalized, column_id],
                )
                .map_err(|err| err.to_string())?;
            if let Some(device_id) = self.sync_device_id_strict()? {
                self.enqueue_sync_upsert_inner(EntityType::BoardColumn, column_id, &device_id)?;
            }
            Ok(column.board_id)
        })?;
        self.list_columns(board_id)
    }

    pub fn rename_column(&self, id: i64, name: &str) -> Result<Vec<BoardColumn>, String> {
        let name = name.trim();
        if name.is_empty() {
            return Err("A column needs a name.".to_string());
        }
        let column = self.column(id)?;
        self.conn
            .execute(
                "UPDATE board_columns
                 SET name = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?2",
                params![name, id],
            )
            .map_err(|err| err.to_string())?;
        self.conn
            .execute(
                "UPDATE board_cards SET lane = ?1 WHERE column_id = ?2 AND deleted_at IS NULL",
                params![name, id],
            )
            .map_err(|err| err.to_string())?;
        self.maybe_enqueue_sync_upsert("board_column", id);
        self.list_columns(column.board_id)
    }

    pub fn move_column(&self, id: i64, index: i64) -> Result<Vec<BoardColumn>, String> {
        let column = self.column(id)?;
        let mut ids = self.column_ids(column.board_id)?;
        ids.retain(|column_id| *column_id != id);
        let slot = usize::try_from(index.max(0)).unwrap_or(ids.len());
        let slot = slot.min(ids.len());
        ids.insert(slot, id);
        for (position, column_id) in ids.iter().enumerate() {
            let position =
                i64::try_from(position).map_err(|_| "A board holds too many columns.".to_string())?;
            self.conn
                .execute(
                    "UPDATE board_columns
                     SET position = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?2",
                    params![position, column_id],
                )
                .map_err(|err| err.to_string())?;
            self.maybe_enqueue_sync_upsert("board_column", *column_id);
        }
        self.list_columns(column.board_id)
    }

    pub fn create_column(&self, board_id: i64, name: &str) -> Result<Vec<BoardColumn>, String> {
        let name = name.trim();
        if name.is_empty() {
            return Err("A column needs a name.".to_string());
        }
        let _board = self.board(board_id)?;
        let position = self.next_column_position(board_id)?;
        self.conn
            .execute(
                "INSERT INTO board_columns (board_id, name, position, created_at, updated_at)
                 VALUES (?1, ?2, ?3, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![board_id, name, position],
            )
            .map_err(|err| err.to_string())?;
        self.maybe_enqueue_sync_upsert("board_column", self.conn.last_insert_rowid());
        self.list_columns(board_id)
    }

    pub fn delete_column(&self, id: i64) -> Result<Vec<BoardColumn>, String> {
        let column = self.column(id)?;
        let occupied: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM board_cards WHERE column_id = ?1 AND deleted_at IS NULL",
                [id],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())?;
        if occupied > 0 {
            return Err("Move the cards off this column first.".to_string());
        }
        let total: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM board_columns WHERE board_id = ?1 AND deleted_at IS NULL",
                [column.board_id],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())?;
        if total <= 1 {
            return Err("A board keeps at least one column.".to_string());
        }
        if !self.maybe_soft_delete_sync_row("board_columns", "board_column", id)? {
            self.conn
                .execute("DELETE FROM board_columns WHERE id = ?1", [id])
                .map_err(|err| err.to_string())?;
        }
        self.list_columns(column.board_id)
    }


    fn group_board_ids(&self, group_id: i64) -> Result<Vec<i64>, String> {
        let mut statement = self
            .conn
            .prepare("SELECT id FROM boards WHERE group_id = ?1 AND deleted_at IS NULL ORDER BY position, id")
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([group_id], |row| row.get(0))
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    pub(super) fn board(&self, id: i64) -> Result<Board, String> {
        self.conn
            .query_row(
                "SELECT id, name, group_id, position FROM boards WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                |row| {
                    Ok(Board {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        group_id: row.get(2)?,
                        position: row.get(3)?,
                    })
                },
            )
            .map_err(|_| format!("No board with id {id}"))
    }

    pub(super) fn column(&self, id: i64) -> Result<BoardColumn, String> {
        self.conn
            .query_row(
                "SELECT id, board_id, name, position, accent FROM board_columns WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                |row| {
                    Ok(BoardColumn {
                        id: row.get(0)?,
                        board_id: row.get(1)?,
                        name: row.get(2)?,
                        position: row.get(3)?,
                        accent: row.get(4)?,
                    })
                },
            )
            .map_err(|_| format!("No column with id {id}"))
    }


    fn column_ids(&self, board_id: i64) -> Result<Vec<i64>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id FROM board_columns WHERE board_id = ?1 AND deleted_at IS NULL ORDER BY position, id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([board_id], |row| row.get(0))
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }


    fn next_column_position(&self, board_id: i64) -> Result<i64, String> {
        self.conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM board_columns WHERE board_id = ?1 AND deleted_at IS NULL",
                [board_id],
                |row| row.get(0),
            )
            .map_err(|err| err.to_string())
    }

}

#[cfg(test)]
mod duplicate_board_tests {
    use super::*;

    fn temp_store(label: &str) -> (Store, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!(
            "valdorian-dup-board-{label}-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");
        (store, path)
    }

    #[test]
    fn duplicate_board_clones_columns_and_optionally_active_cards_clearing_live_metadata() {
        let (store, path) = temp_store("basic");
        let groups = store.list_board_groups().expect("groups");
        let src = store
            .create_board_with_columns(
                "Source Sprint",
                Some(groups[0].id),
                &["Todo".to_string(), "Done".to_string()],
            )
            .expect("create src");
        let cols = store.list_columns(src.id).expect("cols");
        store.add_board_card(src.id, cols[0].id, "Active Card").expect("active");
        store.add_board_card(src.id, cols[0].id, "Completed Card").expect("completed");
        store.add_board_card(src.id, cols[0].id, "Archived Card").expect("archived");
        let cards = store.list_board_cards(src.id).expect("cards");
        let active = cards.iter().find(|c| c.title == "Active Card").expect("a");
        let completed = cards.iter().find(|c| c.title == "Completed Card").expect("c");
        let archived = cards.iter().find(|c| c.title == "Archived Card").expect("ar");

        store
            .set_board_card_assignees(active.id, &["frey".to_string(), "gabiru".to_string()])
            .expect("assignees");
        store.set_board_card_date(active.id, Some("2026-12-25")).expect("date");
        store.set_board_card_priority(active.id, Some(2)).expect("prio");
        store.set_board_card_completed(completed.id, true).expect("complete");
        store.archive_board_card(archived.id).expect("archive");

        // Rejects control characters and empty names
        assert!(store
            .duplicate_board(
                src.id,
                "Bad\nName",
                None,
                DuplicateBoardOptions {
                    include_active_cards: false,
                    include_card_assignees_and_dates: false,
                },
            )
            .is_err());

        // Columns only
        let cols_only = store
            .duplicate_board(
                src.id,
                "Cols Only",
                None,
                DuplicateBoardOptions {
                    include_active_cards: false,
                    include_card_assignees_and_dates: true,
                },
            )
            .expect("dup cols only");
        assert_eq!(store.list_columns(cols_only.id).expect("c").len(), 2);
        assert!(store.list_board_cards(cols_only.id).expect("cards").is_empty());

        // Active cards without assignees/dates
        let bare_cards = store
            .duplicate_board(
                src.id,
                "Bare Cards",
                None,
                DuplicateBoardOptions {
                    include_active_cards: true,
                    include_card_assignees_and_dates: false,
                },
            )
            .expect("dup bare cards");
        let cloned_bare = store.list_board_cards(bare_cards.id).expect("bare");
        assert_eq!(cloned_bare.len(), 1);
        assert_eq!(cloned_bare[0].title, "Active Card");
        assert_eq!(cloned_bare[0].priority, Some(2));
        assert!(cloned_bare[0].assignees.is_empty());
        assert!(cloned_bare[0].card_date.is_none());
        assert_eq!(cloned_bare[0].card_type, "simple");

        // Active cards with assignees/dates
        let full_cards = store
            .duplicate_board(
                src.id,
                "Full Cards",
                None,
                DuplicateBoardOptions {
                    include_active_cards: true,
                    include_card_assignees_and_dates: true,
                },
            )
            .expect("dup full cards");
        let cloned_full = store.list_board_cards(full_cards.id).expect("full");
        assert_eq!(cloned_full.len(), 1);
        assert_eq!(cloned_full[0].assignees, vec!["frey", "gabiru"]);
        assert_eq!(cloned_full[0].card_date.as_deref(), Some("2026-12-25"));
        assert!(cloned_full[0].forgejo_ref.is_none());
        assert!(cloned_full[0].diablo_marked_at.is_none());

        // 0-column board duplicates cleanly
        let empty = store
            .create_board_with_columns("Empty", Some(groups[0].id), &[])
            .expect("empty");
        let empty_dup = store
            .duplicate_board(
                empty.id,
                "Empty Copy",
                None,
                DuplicateBoardOptions {
                    include_active_cards: true,
                    include_card_assignees_and_dates: false,
                },
            )
            .expect("dup empty");
        assert!(store.list_columns(empty_dup.id).expect("ec2").is_empty());

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn duplicate_board_enqueues_parent_before_child_in_sync_outbox() {
        let path = std::env::temp_dir().join(format!(
            "valdorian-dup-sync-order-{}-{}.db",
            std::process::id(),
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open");
        store
            .set_sync_account_state(&SyncAccountState {
                server_url: "https://sync.example.test".to_string(),
                account_id: "acct-test".to_string(),
                username: "test-user".to_string(),
                device_id: "dev-test".to_string(),
                device_name: "Test".to_string(),
                is_owner: true,
                totp_enabled: false,
                using_local_http: false,
                signed_in_at: "2026-12-28T00:00:00Z".to_string(),
            })
            .expect("sync state");
        let groups = store.list_board_groups().expect("groups");
        let src = store
            .create_board_with_columns(
                "Source",
                Some(groups[0].id),
                &["Todo".to_string(), "Done".to_string()],
            )
            .expect("src");
        let cols = store.list_columns(src.id).expect("cols");
        store
            .add_board_card(src.id, cols[0].id, "Task 1")
            .expect("card");
        store.conn.execute("DELETE FROM sync_outbox", []).expect("clear outbox");

        store
            .duplicate_board(
                src.id,
                "Clone",
                None,
                DuplicateBoardOptions {
                    include_active_cards: true,
                    include_card_assignees_and_dates: true,
                },
            )
            .expect("duplicate");

        let mut stmt = store
            .conn
            .prepare("SELECT entity_type FROM sync_outbox ORDER BY rowid ASC")
            .expect("prepare");
        let types: Vec<String> = stmt
            .query_map([], |r| r.get(0))
            .expect("query")
            .collect::<Result<Vec<_>, _>>()
            .expect("collect");
        assert_eq!(types, vec!["board", "board_column", "board_column", "board_card"]);

        let _ = std::fs::remove_file(&path);
    }
}
