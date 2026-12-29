use rusqlite::{params, OptionalExtension};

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

    /// Delete one Lyceum draft by id and atomically remove/soft-delete matching marginalia.
    pub fn delete_draft(&self, id: i64) -> Result<(), String> {
        run_immediate_tx(&self.conn, || {
            let _ = self.draft(id)?;
            let draft_sync_id: Option<String> = self
                .conn
                .query_row(
                    "SELECT sync_id FROM drafts WHERE id = ?1",
                    [id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(|err| err.to_string())?
                .flatten()
                .filter(|s: &String| !s.trim().is_empty());

            // Collect matching active marginalia rows (by sync_id if assigned, or raw integer id).
            let mut marginalia_ids: Vec<i64> = Vec::new();
            let id_str = id.to_string();
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT id FROM lyceum_marginalia
                     WHERE doc_kind = 'draft' AND deleted_at IS NULL
                       AND (doc_ref = ?1 OR (?2 IS NOT NULL AND doc_ref = ?2))",
                )
                .map_err(|err| err.to_string())?;
            let rows = stmt
                .query_map(params![id_str, draft_sync_id], |r| r.get::<_, i64>(0))
                .map_err(|err| err.to_string())?;
            for row in rows {
                marginalia_ids.push(row.map_err(|err| err.to_string())?);
            }
            drop(stmt);

            for mid in marginalia_ids {
                if !self.maybe_soft_delete_sync_row("lyceum_marginalia", "lyceum_marginalia", mid)?
                {
                    self.conn
                        .execute("DELETE FROM lyceum_marginalia WHERE id = ?1", [mid])
                        .map_err(|err| err.to_string())?;
                }
            }

            if self.maybe_soft_delete_sync_row("drafts", "draft", id)? {
                return Ok(());
            }
            self.conn
                .execute("DELETE FROM drafts WHERE id = ?1", [id])
                .map_err(|err| err.to_string())?;
            Ok(())
        })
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

    /// Push a draft to a chosen board and column, pre-binding the card to the draft
    /// and optionally copying a body excerpt (capped at 500 chars) into its description.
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
        let excerpt = if include_body {
            draft.body.trim()
        } else {
            ""
        };
        self.spawn_card_for_doc(
            "draft",
            &draft_id.to_string(),
            board_id,
            column_id,
            title,
            excerpt,
        )
    }

    /// Read-only lookup resolving a synced draft `sync_id` to the local `Draft`.
    pub fn get_draft_by_sync_id(&self, sync_id: &str) -> Result<Option<Draft>, String> {
        let trimmed = sync_id.trim();
        if trimmed.is_empty() || trimmed.chars().count() > 200 || trimmed.chars().any(|c| c.is_control()) {
            return Ok(None);
        }
        self.conn
            .query_row(
                "SELECT id, title, body, folder, tags_json, updated_at
                 FROM drafts WHERE sync_id = ?1 AND deleted_at IS NULL",
                [trimmed],
                draft_from_row,
            )
            .optional()
            .map_err(|err| err.to_string())
    }

    /// Lists active Sources Basket items attached to a Draft (`id` or `sync_id`) or Vault note.
    pub fn list_lyceum_research_items(
        &self,
        doc_kind: &str,
        doc_ref: &str,
    ) -> Result<Vec<LyceumResearchItem>, String> {
        let Some((norm_kind, norm_ref)) =
            super::sync_codec::validate_linked_doc_pair(Some(doc_kind), Some(doc_ref))
                .map_err(|_| "Invalid document reference.".to_string())?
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
                "SELECT id, doc_kind, doc_ref, item_kind, title, url, excerpt, note,
                        author, source_meta, created_at, updated_at
                 FROM lyceum_research_items
                 WHERE doc_kind = ?1 AND doc_ref = ?2 AND deleted_at IS NULL
                 ORDER BY updated_at DESC, id DESC
                 LIMIT ?3",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map(
                params![
                    norm_kind,
                    effective_ref,
                    super::sync_codec::MAX_LYCEUM_RESEARCH_ITEMS_PER_DOC as i64
                ],
                map_research_item,
            )
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Validates and inserts a Sources Basket item, enforcing the local 200-item per-doc cap
    /// and atomically backfilling a draft's `sync_id` when called with an integer draft id.
    pub fn add_lyceum_research_item(
        &self,
        input: &LyceumResearchItemInput,
    ) -> Result<LyceumResearchItem, String> {
        let validated = super::sync_codec::validate_lyceum_research_payload(&LyceumResearchItemPayload {
            doc_kind: input.doc_kind.clone(),
            doc_ref: input.doc_ref.clone(),
            item_kind: input.item_kind.clone(),
            title: input.title.clone(),
            url: input.url.clone(),
            excerpt: input.excerpt.clone(),
            note: input.note.clone(),
            author: input.author.clone(),
            source_meta: input.source_meta.clone(),
            created_at: None,
            updated_at: None,
        })
        .map_err(|field| format!("Invalid research item field: {field}."))?;
        let sync_device = self.sync_device_id_strict()?;

        run_immediate_tx(&self.conn, || {
            let effective_ref = if validated.doc_kind == "draft" {
                self.resolve_or_backfill_draft_sync_id_in_tx(
                    &validated.doc_ref,
                    sync_device.as_deref(),
                )?
            } else {
                validated.doc_ref.clone()
            };
            let count: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM lyceum_research_items
                     WHERE doc_kind = ?1 AND doc_ref = ?2 AND deleted_at IS NULL",
                    params![validated.doc_kind, effective_ref],
                    |r| r.get(0),
                )
                .map_err(|err| err.to_string())?;
            if count as usize >= super::sync_codec::MAX_LYCEUM_RESEARCH_ITEMS_PER_DOC {
                return Err(format!(
                    "Sources Basket limit reached ({} items per document).",
                    super::sync_codec::MAX_LYCEUM_RESEARCH_ITEMS_PER_DOC
                ));
            }
            self.conn
                .execute(
                    "INSERT INTO lyceum_research_items (
                        doc_kind, doc_ref, item_kind, title, url, excerpt, note,
                        author, source_meta, created_at, updated_at
                     ) VALUES (
                        ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9,
                        strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                        strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     )",
                    params![
                        validated.doc_kind,
                        effective_ref,
                        validated.item_kind,
                        validated.title,
                        validated.url,
                        validated.excerpt,
                        validated.note,
                        validated.author,
                        validated.source_meta,
                    ],
                )
                .map_err(|err| err.to_string())?;
            let id = self.conn.last_insert_rowid();
            if let Some(device_id) = sync_device.as_deref() {
                self.enqueue_sync_upsert_inner(EntityType::LyceumResearchItem, id, device_id)?;
            }
            self.research_item_by_id(id)
        })
    }

    /// Updates an existing active Sources Basket item and enqueues a sync upsert.
    #[allow(clippy::too_many_arguments)]
    pub fn update_lyceum_research_item(
        &self,
        id: i64,
        title: &str,
        excerpt: &str,
        note: &str,
        author: &str,
        url: Option<&str>,
        source_meta: &str,
    ) -> Result<LyceumResearchItem, String> {
        let sync_device = self.sync_device_id_strict()?;
        run_immediate_tx(&self.conn, || {
            let existing = self.research_item_by_id(id)?;
            let validated =
                super::sync_codec::validate_lyceum_research_payload(&LyceumResearchItemPayload {
                    doc_kind: existing.doc_kind,
                    doc_ref: existing.doc_ref,
                    item_kind: existing.item_kind,
                    title: title.to_string(),
                    url: url.map(str::to_string),
                    excerpt: excerpt.to_string(),
                    note: note.to_string(),
                    author: author.to_string(),
                    source_meta: source_meta.to_string(),
                    created_at: None,
                    updated_at: None,
                })
                .map_err(|field| format!("Invalid research item field: {field}."))?;
            self.conn
                .execute(
                    "UPDATE lyceum_research_items
                     SET title = ?1, excerpt = ?2, note = ?3, author = ?4,
                         url = ?5, source_meta = ?6,
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?7 AND deleted_at IS NULL",
                    params![
                        validated.title,
                        validated.excerpt,
                        validated.note,
                        validated.author,
                        validated.url,
                        validated.source_meta,
                        id
                    ],
                )
                .map_err(|err| err.to_string())?;
            if let Some(device_id) = sync_device.as_deref() {
                self.enqueue_sync_upsert_inner(EntityType::LyceumResearchItem, id, device_id)?;
            }
            self.research_item_by_id(id)
        })
    }

    /// Soft-deletes a Sources Basket item (with sync tombstone when Sync is active).
    pub fn delete_lyceum_research_item(&self, id: i64) -> Result<(), String> {
        run_immediate_tx(&self.conn, || {
            let _existing = self.research_item_by_id(id)?;
            if !self.maybe_soft_delete_sync_row(
                "lyceum_research_items",
                "lyceum_research_item",
                id,
            )? {
                self.conn
                    .execute("DELETE FROM lyceum_research_items WHERE id = ?1", [id])
                    .map_err(|err| err.to_string())?;
            }
            Ok(())
        })
    }

    fn research_item_by_id(&self, id: i64) -> Result<LyceumResearchItem, String> {
        self.conn
            .query_row(
                "SELECT id, doc_kind, doc_ref, item_kind, title, url, excerpt, note,
                        author, source_meta, created_at, updated_at
                 FROM lyceum_research_items
                 WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                map_research_item,
            )
            .map_err(|_| format!("No Sources Basket item with id {id}"))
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

    // ─── Wave 5B: Voice Profiles, Snippets & Marginalia ─────────────────────

    /// Lists active Voice Profiles (`name ASC, id ASC`, read limit 500).
    pub fn list_lyceum_voice_profiles(&self) -> Result<Vec<LyceumVoiceProfile>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, name, audience, pov, cadence, banned_phrases, sample_excerpt,
                        created_at, updated_at
                 FROM lyceum_voice_profiles
                 WHERE deleted_at IS NULL
                 ORDER BY name COLLATE NOCASE ASC, id ASC
                 LIMIT ?1",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map(
                params![super::sync_codec::MAX_LYCEUM_CRAFT_READ_LIMIT],
                map_voice_profile,
            )
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Creates (when `id` is `None`, enforcing cap 50) or updates a Voice Profile.
    pub fn upsert_lyceum_voice_profile(
        &self,
        input: &LyceumVoiceProfileInput,
    ) -> Result<LyceumVoiceProfile, String> {
        let validated =
            super::sync_codec::validate_lyceum_voice_profile_payload(&LyceumVoiceProfilePayload {
                name: input.name.clone(),
                audience: input.audience.clone(),
                pov: input.pov.clone(),
                cadence: input.cadence.clone(),
                banned_phrases: input.banned_phrases.clone(),
                sample_excerpt: input.sample_excerpt.clone(),
                created_at: None,
                updated_at: None,
            })
            .map_err(|field| format!("Invalid voice profile field: {field}."))?;
        let sync_device = self.sync_device_id_strict()?;

        run_immediate_tx(&self.conn, || {
            let id = if let Some(existing_id) = input.id {
                let _ = self.voice_profile_by_id(existing_id)?;
                self.conn
                    .execute(
                        "UPDATE lyceum_voice_profiles
                         SET name = ?1, audience = ?2, pov = ?3, cadence = ?4,
                             banned_phrases = ?5, sample_excerpt = ?6,
                             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = ?7 AND deleted_at IS NULL",
                        params![
                            validated.name,
                            validated.audience,
                            validated.pov,
                            validated.cadence,
                            validated.banned_phrases,
                            validated.sample_excerpt,
                            existing_id
                        ],
                    )
                    .map_err(|err| err.to_string())?;
                existing_id
            } else {
                let count: i64 = self
                    .conn
                    .query_row(
                        "SELECT COUNT(*) FROM lyceum_voice_profiles WHERE deleted_at IS NULL",
                        [],
                        |r| r.get(0),
                    )
                    .map_err(|err| err.to_string())?;
                if count as usize >= super::sync_codec::MAX_LYCEUM_VOICE_PROFILES {
                    return Err(format!(
                        "Voice profile limit reached ({}).",
                        super::sync_codec::MAX_LYCEUM_VOICE_PROFILES
                    ));
                }
                self.conn
                    .execute(
                        "INSERT INTO lyceum_voice_profiles (
                            name, audience, pov, cadence, banned_phrases, sample_excerpt,
                            created_at, updated_at
                         ) VALUES (
                            ?1, ?2, ?3, ?4, ?5, ?6,
                            strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                            strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         )",
                        params![
                            validated.name,
                            validated.audience,
                            validated.pov,
                            validated.cadence,
                            validated.banned_phrases,
                            validated.sample_excerpt,
                        ],
                    )
                    .map_err(|err| err.to_string())?;
                self.conn.last_insert_rowid()
            };
            if let Some(device_id) = sync_device.as_deref() {
                self.enqueue_sync_upsert_inner(EntityType::LyceumVoiceProfile, id, device_id)?;
            }
            self.voice_profile_by_id(id)
        })
    }

    /// Soft-deletes a Voice Profile (with sync tombstone when Sync is active).
    pub fn delete_lyceum_voice_profile(&self, id: i64) -> Result<(), String> {
        run_immediate_tx(&self.conn, || {
            let _ = self.voice_profile_by_id(id)?;
            if !self.maybe_soft_delete_sync_row(
                "lyceum_voice_profiles",
                "lyceum_voice_profile",
                id,
            )? {
                self.conn
                    .execute("DELETE FROM lyceum_voice_profiles WHERE id = ?1", [id])
                    .map_err(|err| err.to_string())?;
            }
            Ok(())
        })
    }

    fn voice_profile_by_id(&self, id: i64) -> Result<LyceumVoiceProfile, String> {
        self.conn
            .query_row(
                "SELECT id, name, audience, pov, cadence, banned_phrases, sample_excerpt,
                        created_at, updated_at
                 FROM lyceum_voice_profiles
                 WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                map_voice_profile,
            )
            .map_err(|_| format!("No voice profile with id {id}"))
    }

    /// Lists active custom `/` Snippets (`trigger ASC, id ASC`, read limit 500).
    pub fn list_lyceum_snippets(&self) -> Result<Vec<LyceumSnippet>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, trigger, label, body, created_at, updated_at
                 FROM lyceum_snippets
                 WHERE deleted_at IS NULL
                 ORDER BY trigger ASC, id ASC
                 LIMIT ?1",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map(
                params![super::sync_codec::MAX_LYCEUM_CRAFT_READ_LIMIT],
                map_snippet,
            )
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Creates or updates a custom `/` Snippet. Rejects reserved built-in triggers on insert,
    /// updates by `id` (or newest matching `trigger` when `id` is `None`), enforces cap 100.
    pub fn upsert_lyceum_snippet(
        &self,
        input: &LyceumSnippetInput,
    ) -> Result<LyceumSnippet, String> {
        let validated =
            super::sync_codec::validate_lyceum_snippet_payload(&LyceumSnippetPayload {
                trigger: input.trigger.clone(),
                label: input.label.clone(),
                body: input.body.clone(),
                created_at: None,
                updated_at: None,
            })
            .map_err(|field| format!("Invalid snippet field: {field}."))?;
        if input.id.is_none() && super::sync_codec::is_reserved_snippet_trigger(&validated.trigger)
        {
            return Err(format!(
                "Trigger '/{}' is reserved for a built-in command.",
                validated.trigger
            ));
        }
        let sync_device = self.sync_device_id_strict()?;

        run_immediate_tx(&self.conn, || {
            let target_id = if let Some(existing_id) = input.id {
                let _ = self.snippet_by_id(existing_id)?;
                if super::sync_codec::is_reserved_snippet_trigger(&validated.trigger) {
                    return Err(format!(
                        "Trigger '/{}' is reserved for a built-in command.",
                        validated.trigger
                    ));
                }
                Some(existing_id)
            } else {
                self.conn
                    .query_row(
                        "SELECT id FROM lyceum_snippets
                         WHERE trigger = ?1 AND deleted_at IS NULL
                         ORDER BY updated_at DESC, id DESC
                         LIMIT 1",
                        params![validated.trigger],
                        |r| r.get::<_, i64>(0),
                    )
                    .optional()
                    .map_err(|err| err.to_string())?
            };

            let id = if let Some(existing_id) = target_id {
                self.conn
                    .execute(
                        "UPDATE lyceum_snippets
                         SET trigger = ?1, label = ?2, body = ?3,
                             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         WHERE id = ?4 AND deleted_at IS NULL",
                        params![validated.trigger, validated.label, validated.body, existing_id],
                    )
                    .map_err(|err| err.to_string())?;
                existing_id
            } else {
                let count: i64 = self
                    .conn
                    .query_row(
                        "SELECT COUNT(*) FROM lyceum_snippets WHERE deleted_at IS NULL",
                        [],
                        |r| r.get(0),
                    )
                    .map_err(|err| err.to_string())?;
                if count as usize >= super::sync_codec::MAX_LYCEUM_SNIPPETS {
                    return Err(format!(
                        "Snippet limit reached ({}).",
                        super::sync_codec::MAX_LYCEUM_SNIPPETS
                    ));
                }
                self.conn
                    .execute(
                        "INSERT INTO lyceum_snippets (
                            trigger, label, body, created_at, updated_at
                         ) VALUES (
                            ?1, ?2, ?3,
                            strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                            strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                         )",
                        params![validated.trigger, validated.label, validated.body],
                    )
                    .map_err(|err| err.to_string())?;
                self.conn.last_insert_rowid()
            };
            if let Some(device_id) = sync_device.as_deref() {
                self.enqueue_sync_upsert_inner(EntityType::LyceumSnippet, id, device_id)?;
            }
            self.snippet_by_id(id)
        })
    }

    /// Soft-deletes a custom `/` Snippet (with sync tombstone when Sync is active).
    pub fn delete_lyceum_snippet(&self, id: i64) -> Result<(), String> {
        run_immediate_tx(&self.conn, || {
            let _ = self.snippet_by_id(id)?;
            if !self.maybe_soft_delete_sync_row("lyceum_snippets", "lyceum_snippet", id)? {
                self.conn
                    .execute("DELETE FROM lyceum_snippets WHERE id = ?1", [id])
                    .map_err(|err| err.to_string())?;
            }
            Ok(())
        })
    }

    fn snippet_by_id(&self, id: i64) -> Result<LyceumSnippet, String> {
        self.conn
            .query_row(
                "SELECT id, trigger, label, body, created_at, updated_at
                 FROM lyceum_snippets
                 WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                map_snippet,
            )
            .map_err(|_| format!("No snippet with id {id}"))
    }

    /// Lists active Marginalia notes attached to a Draft or Vault note (`created_at ASC, id ASC`, limit 500).
    pub fn list_lyceum_marginalia(
        &self,
        doc_kind: &str,
        doc_ref: &str,
    ) -> Result<Vec<LyceumMarginalia>, String> {
        let Some((norm_kind, norm_ref)) =
            super::sync_codec::validate_linked_doc_pair(Some(doc_kind), Some(doc_ref))
                .map_err(|_| "Invalid document reference.".to_string())?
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
                "SELECT id, doc_kind, doc_ref, quote_text, prefix_context, suffix_context,
                        body, resolved, created_at, updated_at
                 FROM lyceum_marginalia
                 WHERE doc_kind = ?1 AND doc_ref = ?2 AND deleted_at IS NULL
                 ORDER BY created_at ASC, id ASC
                 LIMIT ?3",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map(
                params![
                    norm_kind,
                    effective_ref,
                    super::sync_codec::MAX_LYCEUM_CRAFT_READ_LIMIT
                ],
                map_marginalia,
            )
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Validates and inserts a quote-anchored Marginalia note (enforcing cap 200 per document).
    pub fn add_lyceum_marginalia(
        &self,
        input: &LyceumMarginaliaInput,
    ) -> Result<LyceumMarginalia, String> {
        let validated =
            super::sync_codec::validate_lyceum_marginalia_payload(&LyceumMarginaliaPayload {
                doc_kind: input.doc_kind.clone(),
                doc_ref: input.doc_ref.clone(),
                quote_text: input.quote_text.clone(),
                prefix_context: input.prefix_context.clone(),
                suffix_context: input.suffix_context.clone(),
                body: input.body.clone(),
                resolved: 0,
                created_at: None,
                updated_at: None,
            })
            .map_err(|field| format!("Invalid marginalia field: {field}."))?;
        let sync_device = self.sync_device_id_strict()?;

        run_immediate_tx(&self.conn, || {
            let effective_ref = if validated.doc_kind == "draft" {
                self.resolve_or_backfill_draft_sync_id_in_tx(
                    &validated.doc_ref,
                    sync_device.as_deref(),
                )?
            } else {
                validated.doc_ref.clone()
            };
            let count: i64 = self
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM lyceum_marginalia
                     WHERE doc_kind = ?1 AND doc_ref = ?2 AND deleted_at IS NULL",
                    params![validated.doc_kind, effective_ref],
                    |r| r.get(0),
                )
                .map_err(|err| err.to_string())?;
            if count as usize >= super::sync_codec::MAX_LYCEUM_MARGINALIA_PER_DOC {
                return Err(format!(
                    "Marginalia limit reached ({} notes per document).",
                    super::sync_codec::MAX_LYCEUM_MARGINALIA_PER_DOC
                ));
            }
            self.conn
                .execute(
                    "INSERT INTO lyceum_marginalia (
                        doc_kind, doc_ref, quote_text, prefix_context, suffix_context,
                        body, resolved, created_at, updated_at
                     ) VALUES (
                        ?1, ?2, ?3, ?4, ?5, ?6, 0,
                        strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                        strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     )",
                    params![
                        validated.doc_kind,
                        effective_ref,
                        validated.quote_text,
                        validated.prefix_context,
                        validated.suffix_context,
                        validated.body,
                    ],
                )
                .map_err(|err| err.to_string())?;
            let id = self.conn.last_insert_rowid();
            if let Some(device_id) = sync_device.as_deref() {
                self.enqueue_sync_upsert_inner(EntityType::LyceumMarginalia, id, device_id)?;
            }
            self.marginalia_by_id(id)
        })
    }

    /// Partially updates `body` and/or `resolved` on an active Marginalia note.
    pub fn update_lyceum_marginalia(
        &self,
        input: &LyceumMarginaliaUpdate,
    ) -> Result<LyceumMarginalia, String> {
        let sync_device = self.sync_device_id_strict()?;
        run_immediate_tx(&self.conn, || {
            let existing = self.marginalia_by_id(input.id)?;
            let next_body = match input.body.as_deref() {
                Some(raw) => {
                    let trimmed = raw.trim();
                    if trimmed.is_empty() || trimmed.chars().count() > 4096 {
                        return Err("Invalid marginalia field: body.".to_string());
                    }
                    trimmed.to_string()
                }
                None => existing.body,
            };
            let next_resolved = match input.resolved {
                Some(flag) => i64::from(flag),
                None => i64::from(existing.resolved),
            };
            self.conn
                .execute(
                    "UPDATE lyceum_marginalia
                     SET body = ?1, resolved = ?2,
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?3 AND deleted_at IS NULL",
                    params![next_body, next_resolved, input.id],
                )
                .map_err(|err| err.to_string())?;
            if let Some(device_id) = sync_device.as_deref() {
                self.enqueue_sync_upsert_inner(EntityType::LyceumMarginalia, input.id, device_id)?;
            }
            self.marginalia_by_id(input.id)
        })
    }

    /// Soft-deletes a Marginalia note (with sync tombstone when Sync is active).
    pub fn delete_lyceum_marginalia(&self, id: i64) -> Result<(), String> {
        run_immediate_tx(&self.conn, || {
            let _ = self.marginalia_by_id(id)?;
            if !self.maybe_soft_delete_sync_row("lyceum_marginalia", "lyceum_marginalia", id)? {
                self.conn
                    .execute("DELETE FROM lyceum_marginalia WHERE id = ?1", [id])
                    .map_err(|err| err.to_string())?;
            }
            Ok(())
        })
    }

    fn marginalia_by_id(&self, id: i64) -> Result<LyceumMarginalia, String> {
        self.conn
            .query_row(
                "SELECT id, doc_kind, doc_ref, quote_text, prefix_context, suffix_context,
                        body, resolved, created_at, updated_at
                 FROM lyceum_marginalia
                 WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                map_marginalia,
            )
            .map_err(|_| format!("No marginalia with id {id}"))
    }
}

fn map_voice_profile(row: &rusqlite::Row<'_>) -> rusqlite::Result<LyceumVoiceProfile> {
    Ok(LyceumVoiceProfile {
        id: row.get(0)?,
        name: row.get(1)?,
        audience: row.get(2)?,
        pov: row.get(3)?,
        cadence: row.get(4)?,
        banned_phrases: row.get(5)?,
        sample_excerpt: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

fn map_snippet(row: &rusqlite::Row<'_>) -> rusqlite::Result<LyceumSnippet> {
    Ok(LyceumSnippet {
        id: row.get(0)?,
        trigger: row.get(1)?,
        label: row.get(2)?,
        body: row.get(3)?,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
    })
}

fn map_marginalia(row: &rusqlite::Row<'_>) -> rusqlite::Result<LyceumMarginalia> {
    Ok(LyceumMarginalia {
        id: row.get(0)?,
        doc_kind: row.get(1)?,
        doc_ref: row.get(2)?,
        quote_text: row.get(3)?,
        prefix_context: row.get(4)?,
        suffix_context: row.get(5)?,
        body: row.get(6)?,
        resolved: row.get::<_, i64>(7)? != 0,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

fn map_research_item(row: &rusqlite::Row<'_>) -> rusqlite::Result<LyceumResearchItem> {
    Ok(LyceumResearchItem {
        id: row.get(0)?,
        doc_kind: row.get(1)?,
        doc_ref: row.get(2)?,
        item_kind: row.get(3)?,
        title: row.get(4)?,
        url: row.get(5)?,
        excerpt: row.get(6)?,
        note: row.get(7)?,
        author: row.get(8)?,
        source_meta: row.get(9)?,
        created_at: row.get(10)?,
        updated_at: row.get(11)?,
    })
}

fn board_lane(lane: &str) -> Result<(), String> {
    if BOARD_LANES.contains(&lane) {
        Ok(())
    } else {
        Err("A card sits on Today, Week, or Routines.".to_string())
    }
}

#[cfg(test)]
mod wave5a_tests {
    use super::super::sync_codec::MAX_LYCEUM_RESEARCH_ITEMS_PER_DOC;
    use super::*;

    fn temp_store(label: &str) -> (Store, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!(
            "valdorian-wave5a-{label}-{}-{}.db",
            std::process::id(),
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");
        (store, path)
    }

    #[test]
    fn linked_doc_backfills_draft_sync_id_and_resolves_left_join() {
        let (store, path) = temp_store("linked-doc");
        store
            .set_sync_account_state(&SyncAccountState {
                server_url: "https://sync.example.com".to_string(),
                account_id: "acct-1".to_string(),
                device_id: "dev-1".to_string(),
                device_name: "Desk".to_string(),
                username: "tester".to_string(),
                is_owner: false,
                totp_enabled: false,
                using_local_http: false,
                signed_in_at: "2026-12-28T00:00:00Z".to_string(),
            })
            .expect("sync state");
        let draft = store
            .save_draft(None, "Pipeline Essay", "Body text")
            .expect("save draft");
        let board = store
            .create_board_with_columns("Content", None, &["Ideas".to_string(), "Drafting".to_string()])
            .expect("create board");
        let cols = store.list_columns(board.id).expect("cols");

        let card = store
            .spawn_card_for_doc(
                "draft",
                &draft.id.to_string(),
                board.id,
                cols[0].id,
                "Pipeline Essay",
                "Excerpt",
            )
            .expect("spawn card");
        assert_eq!(card.linked_doc_kind.as_deref(), Some("draft"));
        assert_eq!(card.linked_draft_id, Some(draft.id));
        let sid = card.linked_doc_ref.clone().expect("sync_id");
        assert_eq!(
            store.get_draft_by_sync_id(&sid).expect("by sync_id").map(|d| d.id),
            Some(draft.id)
        );

        let linked = store
            .list_cards_for_linked_doc("draft", &draft.id.to_string())
            .expect("list linked");
        assert_eq!(linked.len(), 1);
        assert_eq!(linked[0].column_name, "Ideas");

        // Vault link on same card swaps cleanly and clears linked_draft_id.
        let vault_card = store
            .set_board_card_linked_doc(card.id, Some("vault"), Some("vault-1:notes/essay.md"))
            .expect("link vault");
        assert_eq!(vault_card.linked_doc_kind.as_deref(), Some("vault"));
        assert_eq!(vault_card.linked_draft_id, None);

        // Asymmetric pair rejected cleanly.
        assert!(store
            .set_board_card_linked_doc(card.id, Some("vault"), None)
            .is_err());

        // Clearing restores NULL/NULL.
        let cleared = store
            .set_board_card_linked_doc(card.id, None, None)
            .expect("clear link");
        assert_eq!(cleared.linked_doc_kind, None);
        assert_eq!(cleared.linked_doc_ref, None);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn research_items_enforce_local_cap_but_remote_sync_is_exempt_and_quarantines_bad_fields() {
        let (store, path) = temp_store("research-items");
        let draft = store.save_draft(None, "Notes", "Text").expect("draft");
        for i in 0..MAX_LYCEUM_RESEARCH_ITEMS_PER_DOC {
            store
                .add_lyceum_research_item(&LyceumResearchItemInput {
                    doc_kind: "draft".to_string(),
                    doc_ref: draft.id.to_string(),
                    item_kind: "clipping".to_string(),
                    title: format!("Item {i}"),
                    url: Some("https://example.com/article".to_string()),
                    excerpt: "Quote".to_string(),
                    note: String::new(),
                    author: "Author".to_string(),
                    source_meta: r#"{"year":"2026"}"#.to_string(),
                })
                .expect("add item");
        }
        // 201st local write fails closed.
        assert!(store
            .add_lyceum_research_item(&LyceumResearchItemInput {
                doc_kind: "draft".to_string(),
                doc_ref: draft.id.to_string(),
                item_kind: "takeaway".to_string(),
                title: "Over cap".to_string(),
                url: None,
                excerpt: String::new(),
                note: String::new(),
                author: String::new(),
                source_meta: String::new(),
            })
            .is_err());

        // Remote sync upsert #201 is exempt and applies cleanly.
        let remote_ok = DecryptedRemoteDelta {
            delta_id: "d-201".to_string(),
            entity_type: "lyceum_research_item".to_string(),
            entity_sync_id: uuid::Uuid::new_v4().to_string(),
            op: "upsert".to_string(),
            hlc: "0000000000001000-00000001-remote".to_string(),
            base_hlc: None,
            device_name: "Peer".to_string(),
            payload: Some(serde_json::json!({
                "doc_kind": "vault",
                "doc_ref": "v1:notes/a.md",
                "item_kind": "citation",
                "title": "Remote citation",
                "url": "https://example.org/cite",
                "excerpt": "Excerpt",
                "note": "Note",
                "author": "A. Author",
                "source_meta": "{}"
            })),
        };
        assert_eq!(
            store.apply_remote_delta(&remote_ok).expect("remote ok"),
            ApplyOutcome::Applied
        );

        // Bad doc_ref quarantines via Serde with static field name (never leaks raw value).
        let bad_remote = DecryptedRemoteDelta {
            delta_id: "d-bad".to_string(),
            entity_type: "lyceum_research_item".to_string(),
            entity_sync_id: uuid::Uuid::new_v4().to_string(),
            op: "upsert".to_string(),
            hlc: "0000000000001001-00000001-remote".to_string(),
            base_hlc: None,
            device_name: "Peer".to_string(),
            payload: Some(serde_json::json!({
                "doc_kind": "vault",
                "doc_ref": "v1:../../secret.md",
                "item_kind": "clipping",
                "title": "Bad"
            })),
        };
        assert_eq!(
            store.apply_remote_delta(&bad_remote).expect("bad quarantined"),
            ApplyOutcome::Quarantined {
                field_path: "lyceum_research_item.doc_ref".to_string(),
            }
        );

        // Bad board_card asymmetric linked_doc pair also quarantines cleanly.
        let bad_card = DecryptedRemoteDelta {
            delta_id: "c-bad".to_string(),
            entity_type: "board_card".to_string(),
            entity_sync_id: uuid::Uuid::new_v4().to_string(),
            op: "upsert".to_string(),
            hlc: "0000000000001002-00000001-remote".to_string(),
            base_hlc: None,
            device_name: "Peer".to_string(),
            payload: Some(serde_json::json!({
                "board_sync_id": "seed:board:default",
                "column_sync_id": "seed:col:today",
                "title": "Bad link",
                "linked_doc_kind": "vault"
            })),
        };
        assert_eq!(
            store.apply_remote_delta(&bad_card).expect("card quarantined"),
            ApplyOutcome::Quarantined {
                field_path: "board_card.linked_doc_ref".to_string(),
            }
        );

        // Focus sitting atomic append + control-char scrub + 64 KiB cap.
        let s1 = store
            .append_focus_sitting_line("Sprint\n+120w [[draft:1]]")
            .expect("append 1");
        assert_eq!(s1.body, "Sprint +120w [[draft:1]]");
        let giant = "a".repeat(500);
        let mut hit_cap = false;
        for _ in 0..140 {
            if store.append_focus_sitting_line(&giant).is_err() {
                hit_cap = true;
                break;
            }
        }
        assert!(hit_cap, "expected 64 KiB focus_sittings.body cap to trigger");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn wave_5b_craft_store_verbs_caps_reserved_triggers_and_delete_draft_cascade() {
        let (store, path) = temp_store("wave-5b-craft");

        // Voice Profiles CRUD + cap 50 + remote sync exemption.
        let vp = store
            .upsert_lyceum_voice_profile(&LyceumVoiceProfileInput {
                id: None,
                name: "Technical Essayist".to_string(),
                audience: "Engineers".to_string(),
                pov: "First-person plural".to_string(),
                cadence: "Crisp short sentences".to_string(),
                banned_phrases: "delve\ntapestry".to_string(),
                sample_excerpt: "Keep it concrete.".to_string(),
            })
            .expect("create vp");
        let vp_updated = store
            .upsert_lyceum_voice_profile(&LyceumVoiceProfileInput {
                id: Some(vp.id),
                name: "Technical Editor".to_string(),
                audience: vp.audience.clone(),
                pov: vp.pov.clone(),
                cadence: vp.cadence.clone(),
                banned_phrases: vp.banned_phrases.clone(),
                sample_excerpt: vp.sample_excerpt.clone(),
            })
            .expect("update vp");
        assert_eq!(vp_updated.name, "Technical Editor");
        for i in 1..super::super::sync_codec::MAX_LYCEUM_VOICE_PROFILES {
            store
                .upsert_lyceum_voice_profile(&LyceumVoiceProfileInput {
                    id: None,
                    name: format!("Voice {i}"),
                    audience: String::new(),
                    pov: String::new(),
                    cadence: String::new(),
                    banned_phrases: String::new(),
                    sample_excerpt: String::new(),
                })
                .expect("fill vp cap");
        }
        assert!(store
            .upsert_lyceum_voice_profile(&LyceumVoiceProfileInput {
                id: None,
                name: "Over cap".to_string(),
                audience: String::new(),
                pov: String::new(),
                cadence: String::new(),
                banned_phrases: String::new(),
                sample_excerpt: String::new(),
            })
            .is_err());
        let remote_vp = DecryptedRemoteDelta {
            delta_id: "vp-51".to_string(),
            entity_type: "lyceum_voice_profile".to_string(),
            entity_sync_id: uuid::Uuid::new_v4().to_string(),
            op: "upsert".to_string(),
            hlc: "0000000000002000-00000001-remote".to_string(),
            base_hlc: None,
            device_name: "Peer".to_string(),
            payload: Some(serde_json::json!({
                "name": "Remote 51"
            })),
        };
        assert_eq!(
            store.apply_remote_delta(&remote_vp).expect("remote vp"),
            ApplyOutcome::Applied
        );
        assert_eq!(store.list_lyceum_voice_profiles().expect("list vp").len(), 51);
        store.delete_lyceum_voice_profile(vp.id).expect("del vp");
        assert_eq!(store.list_lyceum_voice_profiles().expect("list vp").len(), 50);

        // Snippets CRUD + reserved trigger rejection + bad remote quarantine.
        assert!(store
            .upsert_lyceum_snippet(&LyceumSnippetInput {
                id: None,
                trigger: "callout".to_string(),
                label: "Collision".to_string(),
                body: "nope".to_string(),
            })
            .is_err());
        let sn = store
            .upsert_lyceum_snippet(&LyceumSnippetInput {
                id: None,
                trigger: "newsletter-intro".to_string(),
                label: "Newsletter Intro".to_string(),
                body: "Welcome to {{title}} ({{date}})".to_string(),
            })
            .expect("add snippet");
        let sn2 = store
            .upsert_lyceum_snippet(&LyceumSnippetInput {
                id: None,
                trigger: "newsletter-intro".to_string(),
                label: "Newsletter Intro v2".to_string(),
                body: "Updated {{cursor}}".to_string(),
            })
            .expect("upsert by trigger");
        assert_eq!(sn.id, sn2.id);
        assert_eq!(sn2.label, "Newsletter Intro v2");
        let bad_sn = DecryptedRemoteDelta {
            delta_id: "sn-bad".to_string(),
            entity_type: "lyceum_snippet".to_string(),
            entity_sync_id: uuid::Uuid::new_v4().to_string(),
            op: "upsert".to_string(),
            hlc: "0000000000002001-00000001-remote".to_string(),
            base_hlc: None,
            device_name: "Peer".to_string(),
            payload: Some(serde_json::json!({
                "trigger": "BAD TRIGGER!",
                "label": "Bad",
                "body": "secret text"
            })),
        };
        assert_eq!(
            store.apply_remote_delta(&bad_sn).expect("quarantine sn"),
            ApplyOutcome::Quarantined {
                field_path: "lyceum_snippet.trigger".to_string(),
            }
        );
        store.delete_lyceum_snippet(sn.id).expect("del snippet");
        assert!(store.list_lyceum_snippets().expect("empty snippets").is_empty());

        // Marginalia CRUD + partial update + delete_draft cascade.
        let draft = store.save_draft(None, "Essay", "The quick brown fox jumps.").expect("draft");
        let m = store
            .add_lyceum_marginalia(&LyceumMarginaliaInput {
                doc_kind: "draft".to_string(),
                doc_ref: draft.id.to_string(),
                quote_text: "brown fox".to_string(),
                prefix_context: "The quick ".to_string(),
                suffix_context: " jumps.".to_string(),
                body: "Tighten adjective".to_string(),
            })
            .expect("add marginalia");
        assert!(!m.resolved);
        let m_res = store
            .update_lyceum_marginalia(&LyceumMarginaliaUpdate {
                id: m.id,
                body: None,
                resolved: Some(true),
            })
            .expect("resolve marginalia");
        assert!(m_res.resolved);
        assert_eq!(m_res.body, "Tighten adjective");
        let m_edit = store
            .update_lyceum_marginalia(&LyceumMarginaliaUpdate {
                id: m.id,
                body: Some("Keep it vivid".to_string()),
                resolved: None,
            })
            .expect("edit marginalia");
        assert!(m_edit.resolved);
        assert_eq!(m_edit.body, "Keep it vivid");

        // Deleting the draft removes matching marginalia atomically.
        store.delete_draft(draft.id).expect("delete draft");
        let remaining: i64 = store
            .conn
            .query_row(
                "SELECT COUNT(*) FROM lyceum_marginalia WHERE id = ?1 AND deleted_at IS NULL",
                [m.id],
                |r| r.get(0),
            )
            .expect("count remaining");
        assert_eq!(remaining, 0);

        let _ = std::fs::remove_file(&path);
    }
}
