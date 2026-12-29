use rusqlite::params;

use super::*;

const BOARD_LANES: &[&str] = &["today", "week", "routines"];

fn parse_tags_json(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw)
        .map(|items| {
            items
                .into_iter()
                .map(|tag| tag.trim().to_string())
                .filter(|tag| !tag.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

fn encode_tags(tags: &[String]) -> String {
    let cleaned: Vec<&str> = tags
        .iter()
        .map(|tag| tag.trim())
        .filter(|tag| !tag.is_empty())
        .collect();
    serde_json::to_string(&cleaned).unwrap_or_else(|_| "[]".to_string())
}

fn draft_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Draft> {
    let tags_raw: String = row.get(4)?;
    Ok(Draft {
        id: row.get(0)?,
        title: row.get(1)?,
        body: row.get(2)?,
        folder: row.get(3)?,
        tags: parse_tags_json(&tags_raw),
        updated_at: row.get(5)?,
    })
}

fn build_draft_summary(draft: Draft) -> DraftSummary {
    let review_date = extract_frontmatter_review_date(&draft.body);
    let (_, prose_body) = split_yaml_frontmatter(&draft.body);
    let word_count = prose_body.split_whitespace().count();
    let collapsed = prose_body.split_whitespace().collect::<Vec<_>>().join(" ");
    let excerpt = if collapsed.chars().count() <= 240 {
        collapsed
    } else {
        collapsed.chars().take(240).collect()
    };
    DraftSummary {
        id: draft.id,
        title: draft.title,
        folder: draft.folder,
        tags: draft.tags,
        updated_at: draft.updated_at,
        word_count,
        excerpt,
        review_date,
    }
}

impl Store {
    pub fn latest_draft(&self) -> Result<Option<Draft>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, title, body, folder, tags_json, updated_at
                 FROM drafts
                 WHERE deleted_at IS NULL
                 ORDER BY updated_at DESC, id DESC LIMIT 1",
            )
            .map_err(|err| err.to_string())?;
        let mut rows = statement
            .query_map([], draft_from_row)
            .map_err(|err| err.to_string())?;
        match rows.next() {
            Some(row) => Ok(Some(row.map_err(|err| err.to_string())?)),
            None => Ok(None),
        }
    }

    fn query_drafts_inner(
        &self,
        query: Option<&str>,
        limit: Option<usize>,
    ) -> Result<Vec<Draft>, String> {
        let needle = query.map(str::trim).filter(|q| !q.is_empty());
        let Some(needle) = needle else {
            let Some(cap) = limit else {
                let mut statement = self
                    .conn
                    .prepare(
                        "SELECT id, title, body, folder, tags_json, updated_at
                         FROM drafts
                         WHERE deleted_at IS NULL
                         ORDER BY updated_at DESC, id DESC",
                    )
                    .map_err(|err| err.to_string())?;
                let rows = statement
                    .query_map([], draft_from_row)
                    .map_err(|err| err.to_string())?;
                return rows
                    .collect::<Result<Vec<_>, _>>()
                    .map_err(|err| err.to_string());
            };
            let mut statement = self
                .conn
                .prepare(
                    "SELECT id, title, body, folder, tags_json, updated_at
                     FROM drafts
                     WHERE deleted_at IS NULL
                     ORDER BY updated_at DESC, id DESC
                     LIMIT ?1",
                )
                .map_err(|err| err.to_string())?;
            let rows = statement
                .query_map([cap as i64], draft_from_row)
                .map_err(|err| err.to_string())?;
            return rows
                .collect::<Result<Vec<_>, _>>()
                .map_err(|err| err.to_string());
        };

        let effective_limit = limit.unwrap_or(500).clamp(1, 500) as i64;
        let like_pattern = escape_like_pattern(needle);
        let needs_punct_filter = has_search_punctuation(needle);

        if let Some(fts_query) = build_fts5_prefix_query(needle) {
            let sql = if needs_punct_filter {
                "SELECT d.id, d.title, d.body, d.folder, d.tags_json, d.updated_at
                 FROM drafts_fts f
                 JOIN drafts d ON d.id = f.rowid
                 WHERE drafts_fts MATCH ?1 AND d.deleted_at IS NULL
                   AND (LOWER(d.title) LIKE ?2 ESCAPE '\\'
                     OR LOWER(d.body) LIKE ?2 ESCAPE '\\'
                     OR LOWER(d.folder) LIKE ?2 ESCAPE '\\'
                     OR LOWER(d.tags_json) LIKE ?2 ESCAPE '\\')
                 ORDER BY d.updated_at DESC, d.id DESC
                 LIMIT ?3"
            } else {
                "SELECT d.id, d.title, d.body, d.folder, d.tags_json, d.updated_at
                 FROM drafts_fts f
                 JOIN drafts d ON d.id = f.rowid
                 WHERE drafts_fts MATCH ?1 AND d.deleted_at IS NULL
                 ORDER BY d.updated_at DESC, d.id DESC
                 LIMIT ?3"
            };
            let mut statement = self.conn.prepare(sql).map_err(|err| err.to_string())?;
            let rows = statement
                .query_map(params![fts_query, like_pattern, effective_limit], draft_from_row)
                .map_err(|err| err.to_string())?;
            let fts_hits = rows
                .collect::<Result<Vec<_>, _>>()
                .map_err(|err| err.to_string())?;
            if !fts_hits.is_empty() {
                return Ok(fts_hits);
            }
        }

        // Bounded LIKE fallback for pure-punctuation queries or 0-hit infix substrings.
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, title, body, folder, tags_json, updated_at
                 FROM drafts
                 WHERE deleted_at IS NULL
                   AND (LOWER(title) LIKE ?1 ESCAPE '\\'
                     OR LOWER(body) LIKE ?1 ESCAPE '\\'
                     OR LOWER(folder) LIKE ?1 ESCAPE '\\'
                     OR LOWER(tags_json) LIKE ?1 ESCAPE '\\')
                 ORDER BY updated_at DESC, id DESC
                 LIMIT ?2",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map(params![like_pattern, effective_limit], draft_from_row)
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// List drafts newest first, optionally filtered via FTS5 + safe LIKE fallback.
    /// `None`/empty returns all drafts uncapped for legacy callers; non-empty queries cap at 500.
    pub fn list_drafts(&self, query: Option<&str>) -> Result<Vec<Draft>, String> {
        self.query_drafts_inner(query, None)
    }

    /// List lightweight draft summaries (omitting full prose body) newest first.
    /// `limit == 0` defaults to `200`, clamped to `1..=500`.
    pub fn list_draft_summaries(
        &self,
        query: Option<&str>,
        limit: usize,
    ) -> Result<Vec<DraftSummary>, String> {
        let effective = if limit == 0 { 200 } else { limit.clamp(1, 500) };
        let drafts = self.query_drafts_inner(query, Some(effective))?;
        Ok(drafts.into_iter().map(build_draft_summary).collect())
    }

    /// Read one draft by id.
    pub fn get_draft(&self, id: i64) -> Result<Draft, String> {
        self.draft(id)
    }

    pub fn save_draft(&self, id: Option<i64>, title: &str, body: &str) -> Result<Draft, String> {
        if let Some(existing_id) = id {
            if let Ok(existing) = self.draft(existing_id) {
                return self.save_draft_meta(
                    Some(existing_id),
                    title,
                    body,
                    &existing.folder,
                    &existing.tags,
                );
            }
        }
        self.save_draft_meta(id, title, body, "", &[])
    }

    /// Create or update one Lyceum draft with tri-state `folder` and `tags` patches.
    /// Fails closed when `id` is `Some(missing_id)` instead of silently inserting a new row.
    pub fn patch_draft(
        &self,
        id: Option<i64>,
        title: &str,
        body: &str,
        folder: FieldPatch<String>,
        tags: FieldPatch<Vec<String>>,
    ) -> Result<Draft, String> {
        run_immediate_tx(&self.conn, || {
            let sync_device = self.sync_device_id_strict()?;
            if let Some(existing_id) = id {
                let existing = self.draft(existing_id)?;
                let next_folder = match folder {
                    FieldPatch::Unchanged => existing.folder,
                    FieldPatch::Clear => String::new(),
                    FieldPatch::Set(value) => value.trim().to_string(),
                };
                let next_tags_json = match tags {
                    FieldPatch::Unchanged => encode_tags(&existing.tags),
                    FieldPatch::Clear => "[]".to_string(),
                    FieldPatch::Set(list) => encode_tags(&list),
                };
                self.conn
                    .execute(
                        "UPDATE drafts
                         SET title = ?1, body = ?2, folder = ?3, tags_json = ?4,
                             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = ?5 AND deleted_at IS NULL",
                        params![title, body, next_folder, next_tags_json, existing_id],
                    )
                    .map_err(|err| err.to_string())?;
                if let Some(ref device_id) = sync_device {
                    self.enqueue_sync_upsert_inner(EntityType::Draft, existing_id, device_id)?;
                }
                return self.draft(existing_id);
            }
            let next_folder = match folder {
                FieldPatch::Unchanged | FieldPatch::Clear => String::new(),
                FieldPatch::Set(value) => value.trim().to_string(),
            };
            let next_tags_json = match tags {
                FieldPatch::Unchanged | FieldPatch::Clear => "[]".to_string(),
                FieldPatch::Set(list) => encode_tags(&list),
            };
            self.conn
                .execute(
                    "INSERT INTO drafts (title, body, folder, tags_json, created_at, updated_at)
                     SELECT ?1, ?2, ?3, ?4, stamp, stamp
                     FROM (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AS stamp)",
                    params![title, body, next_folder, next_tags_json],
                )
                .map_err(|err| err.to_string())?;
            let new_id = self.conn.last_insert_rowid();
            if let Some(ref device_id) = sync_device {
                self.enqueue_sync_upsert_inner(EntityType::Draft, new_id, device_id)?;
            }
            self.draft(new_id)
        })
    }

    /// Create or update one Lyceum draft with folder and tag metadata.
    pub fn save_draft_meta(
        &self,
        id: Option<i64>,
        title: &str,
        body: &str,
        folder: &str,
        tags: &[String],
    ) -> Result<Draft, String> {
        let folder = folder.trim();
        let tags_json = encode_tags(tags);
        if let Some(id) = id {
            if self.draft(id).is_ok() {
                self.conn
                    .execute(
                        "UPDATE drafts
                         SET title = ?1, body = ?2, folder = ?3, tags_json = ?4,
                             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = ?5 AND deleted_at IS NULL",
                        params![title, body, folder, tags_json, id],
                    )
                    .map_err(|err| err.to_string())?;
                self.maybe_enqueue_sync_upsert("draft", id);
                return self.draft(id);
            }
        }
        self.conn
            .execute(
                "INSERT INTO drafts (title, body, folder, tags_json, created_at, updated_at)
                 SELECT ?1, ?2, ?3, ?4, stamp, stamp
                 FROM (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now') AS stamp)",
                params![title, body, folder, tags_json],
            )
            .map_err(|err| err.to_string())?;
        let new_id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("draft", new_id);
        self.draft(new_id)
    }

    /// Delete one Lyceum draft by id.
    pub fn delete_draft(&self, id: i64) -> Result<(), String> {
        let _ = self.draft(id)?;
        if self.maybe_soft_delete_sync_row("drafts", "draft", id)? {
            return Ok(());
        }
        self.conn
            .execute("DELETE FROM drafts WHERE id = ?1", [id])
            .map_err(|err| err.to_string())?;
        Ok(())
    }

    /// Copy the draft title onto a board column. The board is not read back.
    pub fn push_draft_to_board(&self, id: i64, lane: &str) -> Result<(), String> {
        let draft = self.draft(id)?;
        let title = draft.title.trim();
        if title.is_empty() {
            return Err("A card needs a title.".to_string());
        }
        board_lane(lane)?;
        let board = self
            .list_boards()?
            .into_iter()
            .next()
            .ok_or_else(|| "A board is missing.".to_string())?;
        let columns = self.list_columns(board.id)?;
        let slot = match lane {
            "week" => 1,
            "routines" => 2,
            _ => 0,
        };
        let column = columns
            .iter()
            .find(|column| column.position == slot)
            .or_else(|| columns.first())
            .ok_or_else(|| "A column is missing.".to_string())?;
        self.add_board_card(board.id, column.id, title)?;
        Ok(())
    }

    /// Push a draft to a chosen board and column, optionally copying a body excerpt into the card description.
    pub fn push_draft_to_board_column(
        &self,
        draft_id: i64,
        board_id: i64,
        column_id: i64,
        include_body: bool,
    ) -> Result<BoardCard, String> {
        let draft = self.draft(draft_id)?;
        let title = draft.title.trim();
        if title.is_empty() {
            return Err("A card needs a title.".to_string());
        }
        let card = self.add_board_card(board_id, column_id, title)?;
        if include_body {
            let excerpt: String = draft.body.trim().chars().take(500).collect();
            if !excerpt.is_empty() {
                return self.set_board_card_description(card.id, &excerpt);
            }
        }
        Ok(card)
    }

    fn draft(&self, id: i64) -> Result<Draft, String> {
        self.conn
            .query_row(
                "SELECT id, title, body, folder, tags_json, updated_at
                 FROM drafts WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                draft_from_row,
            )
            .map_err(|_| format!("No draft with id {id}"))
    }
}

fn board_lane(lane: &str) -> Result<(), String> {
    if BOARD_LANES.contains(&lane) {
        Ok(())
    } else {
        Err("A card sits on Today, Week, or Routines.".to_string())
    }
}
