use focus_core::{
    BulkAssigneeMode, BulkCardPatch, DuplicateBoardOptions, FieldPatch, Store,
};
use serde_json::{Value, json};

use super::super::trust::utc_now_iso;
use super::*;

const TOOLS: &[&str] = &["list_board_groups", "list_boards", "list_board_templates", "list_assignees", "list_assigned_cards", "list_columns", "list_board_cards", "list_archived_board_cards", "list_card_events", "dated_board_cards", "due_board_cards", "list_card_diablo_lines", "get_boards_structure", "get_board_snapshot", "get_daily_brief", "get_board_card", "search_board_cards", "list_queued_diablo_cards", "create_board_group", "rename_board_group", "move_board_to_group", "move_board_group", "create_column", "rename_column", "move_column", "rename_board", "duplicate_board", "create_board_template", "create_board_assignee", "add_board_card", "create_board_with_columns", "add_board_card_with_details", "update_board_card", "patch_board_card", "bulk_update_board_cards", "set_board_card_forgejo_ref", "move_board_card", "place_board_card", "move_board_card_to_board", "set_board_card_date", "set_board_card_time", "set_board_card_description", "set_board_card_type", "set_board_card_cadence", "set_board_card_assignee", "set_board_card_assignees", "add_board_card_assignee", "remove_board_card_assignee", "upsert_mirrored_card", "sync_kanban_snapshot", "set_board_card_priority", "set_board_card_completed", "set_board_card_reminder", "set_board_card_diablo_mark", "dismiss_board_card_reminder", "archive_board_card", "restore_board_card"];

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
        "list_board_groups" => finish_read(&store.list_board_groups()?),
        "list_boards" => finish_read(&store.list_boards()?),
        "list_board_templates" => finish_read(&store.list_board_templates()?),
        "list_assignees" => finish_read(&store.list_assignee_roster()?),
        "list_assigned_cards" => {
            let cards = store.list_assigned_cards(
                req_str(args, "assignee")?,
                opt_i64(args, "board_id")?,
                opt_bool(args, "include_completed")?.unwrap_or(false),
            )?;
            finish_read(&cards)
        }
        "list_columns" => finish_read(&store.list_columns(req_i64(args, "board_id")?)?),
        "list_board_cards" => finish_read(&store.list_board_cards(req_i64(args, "board_id")?)?),
        "list_archived_board_cards" => {
            finish_read(&store.list_archived_board_cards(req_i64(args, "board_id")?)?)
        }
        "list_card_events" => finish_read(&store.list_card_events(req_i64(args, "card_id")?)?),
        "dated_board_cards" => {
            let limit = parse_limit(opt_i64(args, "limit")?, 200, 500)?;
            let cards = filter_dated_cards(
                store.dated_board_cards()?,
                opt_str(args, "from_day")?,
                opt_str(args, "to_day")?,
                limit,
            )?;
            finish_read(&cards)
        }
        "due_board_cards" => finish_read(&store.due_board_cards(req_str(args, "now")?)?),
        "list_card_diablo_lines" => {
            finish_read(&store.list_card_diablo_lines(req_i64(args, "card_id")?)?)
        }
        "get_boards_structure" => {
            let mut groups = store.list_board_groups()?;
            groups.truncate(100);
            let mut raw_boards = store.list_boards()?;
            raw_boards.truncate(200);
            let mut boards = Vec::with_capacity(raw_boards.len());
            for board in raw_boards {
                let mut columns = store.list_columns(board.id)?;
                columns.truncate(50);
                let open_card_count = store.list_board_cards(board.id)?.len();
                boards.push(McpBoardsStructureBoard {
                    board,
                    columns,
                    open_card_count,
                });
            }
            finish_read(&json!({ "groups": groups, "boards": boards }))
        }
        "get_board_snapshot" => {
            let board_id = req_i64(args, "board_id")?;
            let include_archived = opt_bool(args, "include_archived")?.unwrap_or(false);
            let snapshot =
                store.get_board_snapshot(board_id, include_archived, Some(500), Some(200))?;
            finish_read(&snapshot)
        }
        "get_daily_brief" => {
            let now_raw = opt_str(args, "now_iso")?
                .map(str::to_string)
                .unwrap_or_else(utc_now_iso);
            let now_ts = parse_rfc3339_utc(&now_raw)?;
            let now_canonical = now_ts.to_rfc3339();
            let day = match opt_str(args, "day")? {
                Some(raw) => validate_day_str(raw)?,
                None => now_canonical.chars().take(10).collect(),
            };
            let mut focus_lines = store.list_focus_lines()?;
            focus_lines.truncate(100);
            let focus_sitting = store.focus_sitting()?;
            let calendar_events =
                store.list_calendar_events_range(Some(&day), Some(&day), 100)?;
            let dated_cards =
                filter_dated_cards(store.dated_board_cards()?, Some(&day), Some(&day), 100)?;
            let mut due_reminders = store.due_board_cards(&now_canonical)?;
            due_reminders.truncate(100);
            let due_mastery_items = store.list_due_mastery_items(&now_canonical, Some(100))?;
            finish_read(&json!({
                "day": day,
                "focus_lines": focus_lines,
                "focus_sitting": focus_sitting,
                "calendar_events": calendar_events,
                "dated_cards": dated_cards,
                "due_reminders": due_reminders,
                "due_mastery_items": due_mastery_items,
            }))
        }
        "get_board_card" => finish_read(&store.board_card(req_i64(args, "id")?)?),
        "search_board_cards" => {
            let query = req_str(args, "query")?;
            let board_id = opt_i64(args, "board_id")?;
            let assignee = opt_str(args, "assignee")?;
            let include_completed = opt_bool(args, "include_completed")?.unwrap_or(false);
            let include_archived = opt_bool(args, "include_archived")?.unwrap_or(false);
            let limit = parse_limit(opt_i64(args, "limit")?, 50, 100)? as i64;
            let cards = store.search_board_cards(
                query,
                board_id,
                assignee,
                include_completed,
                include_archived,
                limit,
            )?;
            finish_read(&cards)
        }
        "list_queued_diablo_cards" => finish_read(&store.queued_diablo_cards()?),
        "create_board_group" => {
            let group = store.create_board_group(req_str(args, "name")?)?;
            let summary = json!({ "group_id": group.id }).to_string();
            finish_multi_mutation(
                store,
                name,
                &summary,
                "boards",
                "board_group",
                vec![group.id],
                &group,
            )
        }
        "rename_board_group" => {
            let id = req_i64(args, "id")?;
            let group = store.rename_board_group(id, req_str(args, "name")?)?;
            let summary = json!({ "group_id": group.id }).to_string();
            finish_multi_mutation(
                store,
                name,
                &summary,
                "boards",
                "board_group",
                vec![group.id],
                &group,
            )
        }
        "move_board_to_group" => {
            let board_id = req_i64(args, "board_id")?;
            let group_id = req_i64(args, "group_id")?;
            let index = opt_i64(args, "index")?.unwrap_or(0);
            let boards = store.move_board(board_id, group_id, index)?;
            let summary = json!({
                "board_id": board_id,
                "group_id": group_id,
                "index": index,
            })
            .to_string();
            finish_multi_mutation(
                store,
                name,
                &summary,
                "boards",
                "board",
                vec![board_id],
                &boards,
            )
        }
        "move_board_group" => {
            let id = req_i64(args, "id")?;
            let index = req_i64(args, "index")?;
            let groups = store.move_board_group(id, index)?;
            let summary = json!({
                "group_id": id,
                "index": index,
            })
            .to_string();
            finish_multi_mutation(
                store,
                name,
                &summary,
                "boards",
                "board_group",
                vec![id],
                &groups,
            )
        }
        "create_column" => {
            let board_id = req_i64(args, "board_id")?;
            let columns = store.create_column(board_id, req_str(args, "name")?)?;
            let summary = json!({ "board_id": board_id, "column_count": columns.len() }).to_string();
            finish_mutation(store, name, &summary, "boards", "board", board_id, &columns)
        }
        "rename_column" => {
            let id = req_i64(args, "id")?;
            let columns = store.rename_column(id, req_str(args, "name")?)?;
            let summary = json!({ "column_id": id }).to_string();
            finish_mutation(store, name, &summary, "boards", "column", id, &columns)
        }
        "move_column" => {
            let id = req_i64(args, "id")?;
            let index = req_i64(args, "index")?;
            let columns = store.move_column(id, index)?;
            let summary = json!({ "column_id": id, "index": index }).to_string();
            finish_mutation(store, name, &summary, "boards", "column", id, &columns)
        }
        "rename_board" => {
            let id = req_i64(args, "id")?;
            let board = store.rename_board(id, req_str(args, "name")?)?;
            let summary = json!({ "board_id": board.id }).to_string();
            finish_mutation(store, name, &summary, "boards", "board", board.id, &board)
        }
        "duplicate_board" => {
            let source_board_id = req_i64(args, "source_board_id")?;
            let group_id = opt_i64(args, "group_id")?;
            let include_cards = opt_bool(args, "include_cards")?.unwrap_or(true);
            let include_assignees = opt_bool(args, "include_assignees")?.unwrap_or(false);
            let include_dates = opt_bool(args, "include_dates")?.unwrap_or(false);
            let board = store.duplicate_board(
                source_board_id,
                req_str(args, "name")?,
                group_id,
                DuplicateBoardOptions {
                    include_active_cards: include_cards,
                    include_card_assignees_and_dates: include_assignees || include_dates,
                },
            )?;
            let summary = json!({
                "source_board_id": source_board_id,
                "board_id": board.id,
                "group_id": board.group_id,
                "include_cards": include_cards,
                "include_assignees": include_assignees,
                "include_dates": include_dates,
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board", board.id, &board)
        }
        "create_board_template" => {
            let columns = req_str_list(args, "columns")?;
            let template = store.create_board_template(req_str(args, "name")?, &columns)?;
            let summary = json!({
                "template_id": template.id,
                "column_count": template.columns.len(),
            })
            .to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "boards",
                "board_template",
                template.id,
                &template,
            )
        }
        "create_board_assignee" => {
            let assignee = store.create_board_assignee(
                req_str(args, "display_name")?,
                opt_str(args, "kind")?,
            )?;
            let summary = json!({
                "assignee_id": assignee.id,
                "kind": assignee.kind,
            })
            .to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "boards",
                "board_assignee",
                assignee.id,
                &assignee,
            )
        }
        "add_board_card" => {
            let board_id = req_i64(args, "board_id")?;
            let column_id = req_i64(args, "column_id")?;
            let card = store.add_board_card(board_id, column_id, req_str(args, "title")?)?;
            let summary = json!({
                "board_id": board_id,
                "column_id": column_id,
                "card_id": card.id,
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "create_board_with_columns" => {
            let columns = req_str_list(args, "columns")?;
            let board = store.create_board_with_columns(
                req_str(args, "name")?,
                opt_i64(args, "group_id")?,
                &columns,
            )?;
            let summary = json!({
                "board_id": board.id,
                "group_id": board.group_id,
                "column_count": columns.len(),
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board", board.id, &board)
        }
        "add_board_card_with_details" => {
            let board_id = req_i64(args, "board_id")?;
            let column_id = req_i64(args, "column_id")?;
            let assignees = opt_str_list_opt(args, "assignees")?;
            let card = store.add_board_card_with_details(
                board_id,
                column_id,
                req_str(args, "title")?,
                opt_str(args, "description")?,
                opt_i64(args, "priority")?,
                assignees.as_deref(),
            )?;
            let summary = json!({
                "board_id": board_id,
                "column_id": column_id,
                "card_id": card.id,
                "assignee_count": card.assignees.len(),
            })
            .to_string();
            finish_multi_mutation(
                store,
                name,
                &summary,
                "boards",
                "board_card",
                vec![card.id],
                &card,
            )
        }
        "update_board_card" => {
            let id = req_i64(args, "id")?;
            let card = store.update_board_card(id, req_str(args, "title")?)?;
            let summary = json!({ "card_id": card.id, "board_id": card.board_id }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "patch_board_card" => {
            let map = object(args)?;
            if let Some(unknown) = map
                .keys()
                .find(|k| !PATCH_BOARD_CARD_ALL_KEYS.contains(&k.as_str()))
            {
                return Err(format!("Unknown patch_board_card field: {unknown}"));
            }
            let id = req_i64(args, "id")?;
            let title = match map.get("title") {
                None => None,
                Some(Value::String(s)) => Some(s.to_string()),
                Some(_) => return Err("title must be a string.".to_string()),
            };
            let description = match patch_field_str_opt_clear(args, "description", "clear_description")? {
                FieldPatch::Unchanged => None,
                FieldPatch::Clear => Some(String::new()),
                FieldPatch::Set(s) => Some(s),
            };
            let card_type = match map.get("card_type") {
                None => None,
                Some(Value::String(s)) => Some(s.to_string()),
                Some(_) => return Err("card_type must be a string.".to_string()),
            };
            let completed = match map.get("completed") {
                None => None,
                Some(Value::Bool(b)) => Some(*b),
                Some(_) => return Err("completed must be a boolean.".to_string()),
            };
            let diablo_marked = match map.get("diablo_marked") {
                None => None,
                Some(Value::Bool(b)) => Some(*b),
                Some(_) => return Err("diablo_marked must be a boolean.".to_string()),
            };
            let column_id = match map.get("column_id") {
                None => None,
                Some(Value::Number(n)) => n
                    .as_i64()
                    .ok_or_else(|| "column_id must be an integer.".to_string())
                    .map(Some)?,
                Some(_) => return Err("column_id must be an integer.".to_string()),
            };
            let position = match map.get("index") {
                None | Some(Value::Null) => None,
                Some(Value::Number(n)) => n
                    .as_i64()
                    .ok_or_else(|| "index must be an integer or null.".to_string())
                    .map(Some)?,
                Some(_) => return Err("index must be an integer or null.".to_string()),
            };
            let assignees = match patch_field_str_list_clear(args, "assignees", "clear_assignees")? {
                FieldPatch::Unchanged => None,
                FieldPatch::Clear => Some(Vec::new()),
                FieldPatch::Set(list) => Some(list),
            };
            let patch = BoardCardPatch {
                title,
                description,
                card_type,
                card_date: patch_field_str_opt_clear(args, "day", "clear_day")?,
                at_time: patch_field_str_opt_clear(args, "at", "clear_at")?,
                cadence: patch_field_str_opt_clear(args, "cadence", "clear_cadence")?,
                priority: patch_field_i64_opt_clear(args, "priority", "clear_priority")?,
                remind_minutes: patch_field_i64_opt_clear(args, "remind_minutes", "clear_remind_minutes")?,
                completed,
                diablo_marked,
                forgejo_ref: patch_field_str_opt_clear(args, "forgejo_ref", "clear_forgejo_ref")?,
                column_id,
                position,
                assignees,
            };
            let card = store.patch_board_card(id, &patch)?;
            let summary = json!({
                "card_id": card.id,
                "board_id": card.board_id,
                "fields": present_keys(map, &["id"]),
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "bulk_update_board_cards" => {
            let board_id = req_i64(args, "board_id")?;
            let card_ids = req_i64_list(args, "card_ids")?;
            let mut patch_val = object(args)?
                .get("patch")
                .cloned()
                .ok_or_else(|| "patch object is required.".to_string())?;
            if let Some(patch_obj) = patch_val.as_object_mut()
                && patch_obj.get("kind").and_then(Value::as_str) == Some("set_priority")
            {
                let clear_priority = match patch_obj.remove("clear_priority") {
                    None => false,
                    Some(Value::Bool(b)) => b,
                    Some(_) => return Err("clear_priority must be a boolean.".to_string()),
                };
                let has_priority = matches!(patch_obj.get("priority"), Some(v) if !v.is_null());
                if clear_priority && has_priority {
                    return Err("Cannot supply both priority and clear_priority: true.".to_string());
                }
                if clear_priority {
                    patch_obj.insert("priority".to_string(), Value::Null);
                } else if !patch_obj.contains_key("priority") {
                    return Err("set_priority requires priority or clear_priority: true.".to_string());
                }
            }
            let patch: BulkCardPatch =
                serde_json::from_value(patch_val).map_err(|_| "Invalid BulkCardPatch.".to_string())?;
            let (kind, mode) = match &patch {
                BulkCardPatch::MoveColumn { .. } => ("move_column", None),
                BulkCardPatch::SetPriority { .. } => ("set_priority", None),
                BulkCardPatch::SetCompleted { .. } => ("set_completed", None),
                BulkCardPatch::Archive => ("archive", None),
                BulkCardPatch::UpdateAssignees { mode, .. } => {
                    let m = match mode {
                        BulkAssigneeMode::Add => "add",
                        BulkAssigneeMode::Replace => "replace",
                        BulkAssigneeMode::Clear => "clear",
                    };
                    ("update_assignees", Some(m))
                }
            };
            let result = store.bulk_update_board_cards(board_id, &card_ids, patch)?;
            let mut summary_obj = json!({
                "board_id": board_id,
                "count": card_ids.len(),
                "kind": kind,
            });
            if let Some(m) = mode {
                summary_obj["mode"] = Value::String(m.to_string());
            }
            finish_multi_mutation(
                store,
                name,
                &summary_obj.to_string(),
                "boards",
                "board_card",
                card_ids,
                &result,
            )
        }
        "set_board_card_forgejo_ref" => {
            let card_id = req_i64(args, "card_id")?;
            let forgejo_ref = resolve_single_setter_str(args, "forgejo_ref", "clear_forgejo_ref")?;
            let card = store.set_board_card_forgejo_ref(card_id, forgejo_ref)?;
            let summary = json!({
                "card_id": card.id,
                "board_id": card.board_id,
                "has_ref": card.forgejo_ref.is_some(),
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "move_board_card" => {
            let id = req_i64(args, "id")?;
            let column_id = req_i64(args, "column_id")?;
            let index = opt_i64(args, "index")?;
            let card = store.move_board_card(id, column_id, index)?;
            let summary = json!({
                "card_id": card.id,
                "column_id": column_id,
                "index": index,
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "place_board_card" => {
            let id = req_i64(args, "id")?;
            let column_id = req_i64(args, "column_id")?;
            let index = opt_i64(args, "index")?;
            let assignee = match patch_field_str_opt_clear(args, "assignee", "clear_assignee")? {
                FieldPatch::Unchanged => {
                    return Err("Supply either assignee or clear_assignee: true.".to_string());
                }
                FieldPatch::Clear => None,
                FieldPatch::Set(s) => Some(s),
            };
            let card = store.place_board_card(id, column_id, index, assignee.as_deref())?;
            let summary = json!({
                "card_id": card.id,
                "column_id": column_id,
                "index": index,
                "has_assignee": assignee.is_some(),
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "move_board_card_to_board" => {
            let card_id = req_i64(args, "card_id")?;
            let target_board_id = req_i64(args, "target_board_id")?;
            let target_column_id = req_i64(args, "target_column_id")?;
            let card = store.move_board_card_to_board(card_id, target_board_id, target_column_id)?;
            let summary = json!({
                "card_id": card_id,
                "target_board_id": target_board_id,
                "target_column_id": target_column_id,
            })
            .to_string();
            finish_multi_mutation(
                store,
                name,
                &summary,
                "boards",
                "board_card",
                vec![card.id],
                &card,
            )
        }
        "set_board_card_date" => {
            let id = req_i64(args, "id")?;
            let day = resolve_single_setter_str(args, "day", "clear_day")?;
            let card = store.set_board_card_date(id, day)?;
            let summary = json!({ "card_id": card.id, "has_date": day.is_some() }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "set_board_card_time" => {
            let id = req_i64(args, "id")?;
            let at = resolve_single_setter_str(args, "at", "clear_at")?;
            let card = store.set_board_card_time(id, at)?;
            let summary = json!({ "card_id": card.id, "has_time": at.is_some() }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "set_board_card_description" => {
            let id = req_i64(args, "id")?;
            let desc = resolve_single_setter_str(args, "description", "clear_description")?.unwrap_or("");
            let card = store.set_board_card_description(id, desc)?;
            let summary = json!({
                "card_id": card.id,
                "has_description": !desc.trim().is_empty(),
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "set_board_card_type" => {
            let id = req_i64(args, "id")?;
            let card_type = req_str(args, "card_type")?;
            let card = store.set_board_card_type(id, card_type)?;
            let summary = json!({ "card_id": card.id, "card_type": card.card_type }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "set_board_card_cadence" => {
            let id = req_i64(args, "id")?;
            let cadence = resolve_single_setter_str(args, "cadence", "clear_cadence")?;
            let card = store.set_board_card_cadence(id, cadence)?;
            let summary = json!({ "card_id": card.id, "cadence": card.cadence }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "set_board_card_assignee" => {
            let id = req_i64(args, "id")?;
            let assignee = resolve_single_setter_str(args, "assignee", "clear_assignee")?;
            let card = store.set_board_card_assignee(id, assignee)?;
            let summary = json!({
                "card_id": card.id,
                "assignee_count": card.assignees.len(),
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "set_board_card_assignees" => {
            let id = req_i64(args, "id")?;
            let assignees = req_str_list(args, "assignees")?;
            let card = store.set_board_card_assignees(id, &assignees)?;
            let summary = json!({
                "card_id": card.id,
                "assignee_count": card.assignees.len(),
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "add_board_card_assignee" => {
            let id = req_i64(args, "id")?;
            let card = store.add_board_card_assignee(id, req_str(args, "assignee")?)?;
            let summary = json!({
                "card_id": card.id,
                "assignee_count": card.assignees.len(),
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "remove_board_card_assignee" => {
            let id = req_i64(args, "id")?;
            let card = store.remove_board_card_assignee(id, req_str(args, "assignee")?)?;
            let summary = json!({
                "card_id": card.id,
                "assignee_count": card.assignees.len(),
            })
            .to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "upsert_mirrored_card" => {
            let board_id = req_i64(args, "board_id")?;
            let external_source = req_str(args, "external_source")?;
            let input = parse_mirrored_task(args)?;
            let (card, created) = store.upsert_mirrored_card(board_id, external_source, &input)?;
            let summary = json!({
                "board_id": board_id,
                "card_id": card.id,
                "created": created,
                "assignee_count": card.assignees.len(),
            })
            .to_string();
            finish_multi_mutation(
                store,
                name,
                &summary,
                "boards",
                "board_card",
                vec![card.id],
                &json!({ "card": card, "created": created }),
            )
        }
        "sync_kanban_snapshot" => {
            let board_id = req_i64(args, "board_id")?;
            let external_source = req_str(args, "external_source")?;
            let archive_missing = opt_bool(args, "archive_missing")?.unwrap_or(false);
            let raw_tasks = object(args)?
                .get("tasks")
                .and_then(Value::as_array)
                .ok_or_else(|| "tasks must be an array.".to_string())?;
            if raw_tasks.len() > 50 {
                return Err("A kanban snapshot may contain at most 50 tasks.".to_string());
            }
            let mut tasks = Vec::with_capacity(raw_tasks.len());
            for item in raw_tasks {
                tasks.push(parse_mirrored_task(item)?);
            }
            let result =
                store.sync_kanban_snapshot(board_id, external_source, &tasks, archive_missing)?;
            let summary = json!({
                "board_id": board_id,
                "task_count": tasks.len(),
                "archive_missing": archive_missing,
                "created": result.created,
                "updated": result.updated,
                "archived": result.archived,
            })
            .to_string();
            finish_multi_mutation(
                store,
                name,
                &summary,
                "boards",
                "board_card",
                result.touched_card_ids.clone(),
                &result,
            )
        }
        "set_board_card_priority" => {
            let id = req_i64(args, "id")?;
            let priority = resolve_single_setter_i64(args, "priority", "clear_priority")?;
            let card = store.set_board_card_priority(id, priority)?;
            let summary = json!({ "card_id": card.id, "priority": card.priority }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "set_board_card_completed" => {
            let id = req_i64(args, "id")?;
            let completed = req_bool(args, "completed")?;
            let card = store.set_board_card_completed(id, completed)?;
            let summary = json!({ "card_id": card.id, "completed": completed }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "set_board_card_reminder" => {
            let id = req_i64(args, "id")?;
            let minutes = resolve_single_setter_i64(args, "minutes", "clear_minutes")?;
            let card = store.set_board_card_reminder(id, minutes)?;
            let summary = json!({ "card_id": card.id, "minutes": minutes }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "set_board_card_diablo_mark" => {
            let id = req_i64(args, "id")?;
            let marked = req_bool(args, "marked")?;
            let card = store.set_board_card_diablo_mark(id, marked)?;
            let summary = json!({ "card_id": card.id, "marked": marked }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "dismiss_board_card_reminder" => {
            let id = req_i64(args, "id")?;
            let card = store.dismiss_board_card_reminder(id)?;
            let summary = json!({ "card_id": card.id }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "archive_board_card" => {
            let id = req_i64(args, "id")?;
            let card = store.archive_board_card(id)?;
            let summary = json!({ "card_id": card.id, "board_id": card.board_id }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "restore_board_card" => {
            let id = req_i64(args, "id")?;
            let card = store.restore_board_card(id)?;
            let summary = json!({ "card_id": card.id, "board_id": card.board_id }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        other => Err(format!("Unknown tool {other}.")),
    }
}
