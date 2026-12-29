use focus_core::{
    FieldPatch, MasteryItemInput, MasteryRating, Store, is_valid_book_status, parse_rfc3339_utc,
};
use serde_json::{Value, json};

use crate::net_guard::validate_public_http_url;

use super::super::trust::utc_now_iso;
use super::*;

const TOOLS: &[&str] = &["list_focus_lines", "get_focus_sitting", "add_focus_line", "update_focus_line", "set_focus_line_done", "reorder_focus_lines", "save_focus_sitting", "set_focus_pinned_card", "graduate_focus_line", "list_drafts", "get_draft", "save_draft", "push_draft_to_board_column", "get_book", "list_books", "list_book_notes", "list_book_highlights", "search_library", "add_book", "update_book", "add_book_note", "update_book_note", "add_book_highlight", "update_book_highlight", "list_mastery_items", "list_due_mastery_items", "upsert_mastery_item", "record_mastery_review"];

pub(super) fn handle(
    store: &Store,
    name: &str,
    args: &Value,
) -> Option<Result<(WriteDone, Option<String>), String>> {
    if !TOOLS.contains(&name) {
        return None;
    }
    Some(handle_inner(store, name, args))
}

fn handle_inner(
    store: &Store,
    name: &str,
    args: &Value,
) -> Result<(WriteDone, Option<String>), String> {
    match name {
        "list_focus_lines" => finish_read(&store.list_focus_lines()?),
        "get_focus_sitting" => finish_read(&store.focus_sitting()?),
        "add_focus_line" => {
            let line = store.add_focus_line(req_str(args, "text")?)?;
            let summary = json!({ "line_id": line.id }).to_string();
            finish_mutation(store, name, &summary, "focus", "focus_line", line.id, &line)
        }
        "update_focus_line" => {
            let line = store.update_focus_line(req_i64(args, "id")?, req_str(args, "text")?)?;
            let summary = json!({ "line_id": line.id }).to_string();
            finish_mutation(store, name, &summary, "focus", "focus_line", line.id, &line)
        }
        "set_focus_line_done" => {
            let done = req_bool(args, "done")?;
            let line = store.set_focus_line_done(req_i64(args, "id")?, done)?;
            let summary = json!({ "line_id": line.id, "done": done }).to_string();
            finish_mutation(store, name, &summary, "focus", "focus_line", line.id, &line)
        }
        "reorder_focus_lines" => {
            let ordered_ids = req_i64_list(args, "ordered_ids")?;
            let lines = store.reorder_focus_lines(&ordered_ids)?;
            let summary = json!({ "count": ordered_ids.len() }).to_string();
            let ids: Vec<i64> = lines.iter().map(|line| line.id).collect();
            finish_multi_mutation(
                store,
                name,
                &summary,
                "focus",
                "focus_line",
                ids,
                &lines,
            )
        }
        "save_focus_sitting" => {
            let body = req_str(args, "body")?;
            let sitting = store.save_focus_sitting(body)?;
            let summary = json!({
                "sitting_id": sitting.id,
                "has_body": !body.trim().is_empty(),
            })
            .to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "focus",
                "focus_sitting",
                sitting.id,
                &sitting,
            )
        }
        "set_focus_pinned_card" => {
            let card_id = resolve_single_setter_i64(args, "card_id", "clear_card_id")?;
            let sitting = store.set_focus_pinned_card(card_id)?;
            let summary = json!({
                "sitting_id": sitting.id,
                "card_id": card_id,
            })
            .to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "focus",
                "focus_sitting",
                sitting.id,
                &sitting,
            )
        }
        "graduate_focus_line" => {
            let line_id = req_i64(args, "line_id")?;
            let board_id = req_i64(args, "board_id")?;
            let column_id = req_i64(args, "column_id")?;
            let card = store.graduate_focus_line(line_id, board_id, column_id)?;
            let summary = json!({
                "line_id": line_id,
                "board_id": board_id,
                "column_id": column_id,
                "card_id": card.id,
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "list_drafts" => {
            let limit = parse_limit(opt_i64(args, "limit")?, 100, 500)?;
            let include_body = opt_bool(args, "include_body")?.unwrap_or(true);
            let mut drafts = store.list_drafts(opt_str(args, "query")?)?;
            drafts.truncate(limit);
            if !include_body {
                for draft in &mut drafts {
                    draft.body.clear();
                }
            }
            finish_read(&drafts)
        }
        "get_draft" => {
            let draft = store.get_draft(req_i64(args, "id")?)?;
            let (capped_body, truncated) = cap_utf8_bytes(&draft.body, MAX_GET_DRAFT_BYTES);
            let mut payload = json!({
                "id": draft.id,
                "title": draft.title,
                "body": capped_body,
                "folder": draft.folder,
                "tags": draft.tags,
                "updated_at": draft.updated_at,
                "truncated": truncated,
            });
            if truncated {
                payload["continuation_hint"] = Value::String(
                    "Draft body exceeded 256 KiB and was truncated on a UTF-8 boundary.".to_string(),
                );
            }
            finish_read(&payload)
        }
        "save_draft" => {
            let folder_patch = patch_field_str_opt_clear(args, "folder", "clear_folder")?;
            let tags_patch = patch_field_str_list_clear(args, "tags", "clear_tags")?;
            let id = opt_i64(args, "id")?;
            let has_folder = matches!(folder_patch, FieldPatch::Set(_));
            let tag_count = match &tags_patch {
                FieldPatch::Set(v) => Some(v.len()),
                FieldPatch::Clear => Some(0),
                FieldPatch::Unchanged => None,
            };
            let draft = store.patch_draft(
                id,
                req_str(args, "title")?,
                req_str(args, "body")?,
                folder_patch,
                tags_patch,
            )?;
            let summary = json!({
                "draft_id": draft.id,
                "created": id.is_none(),
                "has_folder": has_folder,
                "tag_count": tag_count,
            })
            .to_string();
            finish_mutation(store, name, &summary, "lyceum", "draft", draft.id, &draft)
        }
        "push_draft_to_board_column" => {
            let draft_id = req_i64(args, "draft_id")?;
            let board_id = req_i64(args, "board_id")?;
            let column_id = req_i64(args, "column_id")?;
            let include_body = opt_bool(args, "include_body")?.unwrap_or(false);
            let card = store.push_draft_to_board_column(draft_id, board_id, column_id, include_body)?;
            let summary = json!({
                "draft_id": draft_id,
                "board_id": board_id,
                "column_id": column_id,
                "card_id": card.id,
                "include_body": include_body,
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "get_book" => {
            let book = McpBookSummary::from(store.get_book(req_i64(args, "id")?)?);
            finish_read(&book)
        }
        "list_books" => {
            let books: Vec<McpBookSummary> = store
                .list_books()?
                .into_iter()
                .map(McpBookSummary::from)
                .collect();
            finish_read(&books)
        }
        "list_book_notes" => finish_read(&store.list_book_notes(req_i64(args, "book_id")?)?),
        "list_book_highlights" => {
            finish_read(&store.list_book_highlights(req_i64(args, "book_id")?)?)
        }
        "search_library" => {
            let res = McpLibrarySearchResult::from(store.search_library(req_str(args, "query")?)?);
            finish_read(&res)
        }
        "add_book" => {
            let map = object(args)?;
            if map.contains_key("source_path") {
                return Err("MCP add_book does not accept source_path.".to_string());
            }
            let title = req_str(args, "title")?;
            let author = req_str(args, "author")?;
            let source_kind = opt_str(args, "source_kind")?.unwrap_or("manual");
            if source_kind != "manual" && source_kind != "url" {
                return Err("MCP add_book source_kind must be manual or url.".to_string());
            }
            let source_url = opt_str(args, "source_url")?.unwrap_or("");
            if source_kind == "url" && source_url.trim().is_empty() {
                return Err("source_url is required when source_kind is url.".to_string());
            }
            if !source_url.trim().is_empty() {
                validate_public_http_url(source_url)?;
            }
            let created = store.add_book_with_source(title, author, source_kind, "", source_url)?;
            let redacted = McpBookSummary::from(created);
            let summary = json!({
                "book_id": redacted.id,
                "source_kind": redacted.source_kind,
                "has_url": !redacted.source_url.is_empty(),
            })
            .to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "library",
                "book",
                redacted.id,
                &redacted,
            )
        }
        "update_book" => {
            let map = object(args)?;
            if map.contains_key("source_path") {
                return Err("MCP update_book does not accept source_path.".to_string());
            }
            let id = req_i64(args, "id")?;
            let existing = store.get_book(id)?;
            let next_title = opt_str(args, "title")?.unwrap_or(existing.title.as_str());
            let author_patch = patch_field_str_opt_clear(args, "author", "clear_author")?;
            let next_author = match &author_patch {
                FieldPatch::Unchanged => existing.author.as_str(),
                FieldPatch::Clear => "",
                FieldPatch::Set(s) => s.as_str(),
            };
            let next_status = match opt_str(args, "status")? {
                Some(raw) => {
                    if !is_valid_book_status(raw) {
                        return Err(
                            "Book status must be reading, queued, finished, or reference."
                                .to_string(),
                        );
                    }
                    raw
                }
                None => existing.status.as_str(),
            };
            let next_url_owned: Option<String> =
                match patch_field_str_opt_clear(args, "source_url", "clear_source_url")? {
                    FieldPatch::Unchanged => None,
                    FieldPatch::Clear => {
                        if existing.source_kind == "url" {
                            return Err("Cannot clear source_url on a url-backed book.".to_string());
                        }
                        Some(String::new())
                    }
                    FieldPatch::Set(raw) => {
                        let trimmed = raw.trim();
                        validate_public_http_url(trimmed)?;
                        Some(trimmed.to_string())
                    }
                };
            let next_url = next_url_owned.as_deref();
            let updated = store.update_book(id, next_title, next_author, next_status, None, next_url)?;
            let redacted = McpBookSummary::from(updated);
            let summary = json!({
                "book_id": redacted.id,
                "fields": present_keys(map, &["id"]),
            })
            .to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "library",
                "book",
                redacted.id,
                &redacted,
            )
        }
        "add_book_note" => {
            let book_id = req_i64(args, "book_id")?;
            let note = store.add_book_note(
                book_id,
                req_str(args, "content")?,
                req_str(args, "location")?,
            )?;
            let summary = json!({ "book_id": note.book_id, "note_id": note.id }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "library",
                "book_note",
                note.id,
                &note,
            )
        }
        "update_book_note" => {
            let id = req_i64(args, "id")?;
            let note = store.update_book_note(
                id,
                req_str(args, "content")?,
                req_str(args, "location")?,
            )?;
            let summary = json!({ "book_id": note.book_id, "note_id": note.id }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "library",
                "book_note",
                note.id,
                &note,
            )
        }
        "add_book_highlight" => {
            let book_id = req_i64(args, "book_id")?;
            let mark = store.add_book_highlight(
                book_id,
                req_str(args, "text")?,
                req_str(args, "location")?,
            )?;
            let summary = json!({ "book_id": mark.book_id, "highlight_id": mark.id }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "library",
                "book_highlight",
                mark.id,
                &mark,
            )
        }
        "update_book_highlight" => {
            let id = req_i64(args, "id")?;
            let mark = store.update_book_highlight(
                id,
                req_str(args, "text")?,
                req_str(args, "location")?,
            )?;
            let summary = json!({ "book_id": mark.book_id, "highlight_id": mark.id }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "library",
                "book_highlight",
                mark.id,
                &mark,
            )
        }
        "list_mastery_items" => {
            let cap = parse_limit(opt_i64(args, "limit")?, 100, 200)? as i64;
            finish_read(&store.list_mastery_items(Some(cap))?)
        }
        "list_due_mastery_items" => {
            let now_raw = opt_str(args, "now_iso")?
                .map(str::to_string)
                .unwrap_or_else(utc_now_iso);
            let now_canonical = parse_rfc3339_utc(&now_raw)?.to_rfc3339();
            let cap = parse_limit(opt_i64(args, "limit")?, 100, 200)? as i64;
            finish_read(&store.list_due_mastery_items(&now_canonical, Some(cap))?)
        }
        "upsert_mastery_item" => {
            let id = opt_i64(args, "id")?;
            let input = MasteryItemInput {
                id,
                title: req_str(args, "title")?.to_string(),
                prompt: req_str(args, "prompt")?.to_string(),
                reference_answer: opt_raw_str(args, "reference_answer")?.map(str::to_string),
                source_ref: opt_raw_str(args, "source_ref")?.map(str::to_string),
                rung: opt_i64(args, "rung")?,
            };
            let item = store.upsert_mastery_item(&input)?;
            let summary = json!({
                "mastery_item_id": item.id,
                "rung": item.rung,
                "created": id.is_none(),
            })
            .to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "mastery",
                "mastery_item",
                item.id,
                &item,
            )
        }
        "record_mastery_review" => {
            let id = req_i64(args, "id")?;
            let rating_str = req_str(args, "rating")?;
            let rating = match rating_str {
                "again" => MasteryRating::Again,
                "hard" => MasteryRating::Hard,
                "good" => MasteryRating::Good,
                "easy" => MasteryRating::Easy,
                _ => return Err("rating must be again, hard, good, or easy.".to_string()),
            };
            let advance_rung = opt_bool(args, "advance_rung")?.unwrap_or(false);
            let now_raw = opt_str(args, "now_iso")?
                .map(str::to_string)
                .unwrap_or_else(utc_now_iso);
            let now_canonical = parse_rfc3339_utc(&now_raw)?.to_rfc3339();
            let item = store.record_mastery_review(id, rating, advance_rung, &now_canonical)?;
            let summary = json!({
                "mastery_item_id": item.id,
                "rating": rating_str,
                "advance_rung": advance_rung,
                "rung": item.rung,
            })
            .to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "mastery",
                "mastery_item",
                item.id,
                &item,
            )
        }
        other => Err(format!("Unknown tool {other}.")),
    }
}
