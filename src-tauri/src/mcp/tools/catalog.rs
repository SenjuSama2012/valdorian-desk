use serde_json::{Map, Value, json};

use super::{ToolClass, ToolSpec};

fn schema_int(description: &str) -> Value {
    json!({"type": "integer", "description": description})
}

fn schema_str(description: &str) -> Value {
    json!({"type": "string", "description": description})
}

fn schema_bool(description: &str) -> Value {
    json!({"type": "boolean", "description": description})
}

fn schema_opt_int(description: &str) -> Value {
    json!({"type": "integer", "description": description})
}

fn schema_opt_str(description: &str) -> Value {
    json!({"type": "string", "description": description})
}

fn schema_enum(description: &str, values: &[&str]) -> Value {
    json!({"type": "string", "enum": values, "description": description})
}

fn schema_opt_enum(description: &str, values: &[&str]) -> Value {
    json!({"type": "string", "enum": values, "description": description})
}

fn spec(
    name: &'static str,
    description: &'static str,
    class: ToolClass,
    properties: &[(&str, Value)],
    required: &[&str],
) -> ToolSpec {
    let mut map = Map::new();
    for (key, value) in properties {
        map.insert((*key).to_string(), value.clone());
    }
    ToolSpec {
        name,
        description,
        class,
        schema: json!({
            "type": "object",
            "properties": map,
            "required": required,
        }),
    }
}

pub(super) fn build_catalog() -> Vec<ToolSpec> {
    vec![
        spec(
            "list_board_groups",
            "Lists the board groups.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "list_boards",
            "Lists the boards.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "list_board_templates",
            "Lists saved custom board templates.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "list_assignees",
            "Lists the unified assignee roster (registered Hermes agents plus custom people/roles).",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "list_assigned_cards",
            "Lists up to 200 open cards assigned to a normalized assignee slug across all boards or one board.",
            ToolClass::Read,
            &[
                ("assignee", schema_str("Normalized assignee slug (e.g. rimuru, me, qa-lead).")),
                ("board_id", schema_opt_int("Optional board id filter.")),
                ("include_completed", schema_bool("Include completed cards (defaults false).")),
            ],
            &["assignee"],
        ),
        spec(
            "list_columns",
            "Lists one board's columns.",
            ToolClass::Read,
            &[("board_id", schema_int("Board id."))],
            &["board_id"],
        ),
        spec(
            "list_board_cards",
            "Lists the open cards on a board.",
            ToolClass::Read,
            &[("board_id", schema_int("Board id."))],
            &["board_id"],
        ),
        spec(
            "list_archived_board_cards",
            "Lists the archived cards on a board.",
            ToolClass::Read,
            &[("board_id", schema_int("Board id."))],
            &["board_id"],
        ),
        spec(
            "list_card_events",
            "Lists one card's history, oldest first.",
            ToolClass::Read,
            &[("card_id", schema_int("Card id."))],
            &["card_id"],
        ),
        spec(
            "dated_board_cards",
            "Lists dated Advanced cards for the calendar, with optional inclusive YYYY-MM-DD bounds and limit (default 200, max 500).",
            ToolClass::Read,
            &[
                ("from_day", schema_opt_str("Optional inclusive start day (YYYY-MM-DD).")),
                ("to_day", schema_opt_str("Optional inclusive end day (YYYY-MM-DD).")),
                ("limit", schema_opt_int("Optional max rows (default 200, max 500).")),
            ],
            &[],
        ),
        spec(
            "due_board_cards",
            "Lists cards whose reminder is due.",
            ToolClass::Read,
            &[("now", schema_str("Current timestamp."))],
            &["now"],
        ),
        spec(
            "list_card_diablo_lines",
            "Lists the Diablo lines stored on a card.",
            ToolClass::Read,
            &[("card_id", schema_int("Card id."))],
            &["card_id"],
        ),
        spec(
            "list_calendar_events",
            "Lists calendar notes and tasks (including optional HH:MM start time and duration_minutes), with optional inclusive YYYY-MM-DD bounds and limit (default 200, max 500).",
            ToolClass::Read,
            &[
                ("from_day", schema_opt_str("Optional inclusive start day (YYYY-MM-DD).")),
                ("to_day", schema_opt_str("Optional inclusive end day (YYYY-MM-DD).")),
                ("limit", schema_opt_int("Optional max rows (default 200, max 500).")),
            ],
            &[],
        ),
        spec(
            "list_agents",
            "Lists the desk agents.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "agent_thread",
            "Lists the saved messages with one agent (newest N returned chronologically; default 100, max 500).",
            ToolClass::Read,
            &[
                ("agent_id", schema_int("Agent id.")),
                ("limit", schema_opt_int("Optional max newest messages to return chronologically (default 100, max 500).")),
            ],
            &["agent_id"],
        ),
        spec("list_rooms", "Lists the rooms.", ToolClass::Read, &[], &[]),
        spec(
            "room",
            "Loads one room.",
            ToolClass::Read,
            &[("id", schema_int("Room id."))],
            &["id"],
        ),
        spec(
            "room_agent_ids",
            "Lists the agents seated in a room.",
            ToolClass::Read,
            &[("room_id", schema_int("Room id."))],
            &["room_id"],
        ),
        spec(
            "room_thread",
            "Lists the messages in a room (newest N returned chronologically; default 100, max 500).",
            ToolClass::Read,
            &[
                ("room_id", schema_int("Room id.")),
                ("limit", schema_opt_int("Optional max newest messages to return chronologically (default 100, max 500).")),
            ],
            &["room_id"],
        ),
        spec(
            "scoped_messages",
            "Lists the lines on a drawer thread, oldest first (newest N returned chronologically; default 100, max 500).",
            ToolClass::Read,
            &[
                ("thread_id", schema_int("Scoped thread id.")),
                ("limit", schema_opt_int("Optional max newest messages to return chronologically (default 100, max 500).")),
            ],
            &["thread_id"],
        ),
        spec(
            "desk_settings",
            "Reads the MCP port and optional NetBird bind address.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "get_proposal_status",
            "Reads a confirm-gated proposal. Missing ids are not_found, including after a restart.",
            ToolClass::Read,
            &[("proposal_id", schema_str("Proposal id."))],
            &["proposal_id"],
        ),
        spec(
            "create_board_group",
            "Creates a board group with the given name.",
            ToolClass::Write,
            &[("name", schema_str("Board group name."))],
            &["name"],
        ),
        spec(
            "rename_board_group",
            "Renames a board group.",
            ToolClass::Write,
            &[
                ("id", schema_int("Board group id.")),
                ("name", schema_str("New board group name.")),
            ],
            &["id", "name"],
        ),
        spec(
            "move_board_to_group",
            "Moves a board into a target board group at an optional position index.",
            ToolClass::Write,
            &[
                ("board_id", schema_int("Board id.")),
                ("group_id", schema_int("Target board group id.")),
                (
                    "index",
                    schema_opt_int("Optional zero-based position index in the target group (defaults to 0)."),
                ),
            ],
            &["board_id", "group_id"],
        ),
        spec(
            "move_board_group",
            "Reorders a board group to a zero-based position index.",
            ToolClass::Write,
            &[
                ("id", schema_int("Board group id.")),
                ("index", schema_int("Zero-based target position index.")),
            ],
            &["id", "index"],
        ),
        spec(
            "add_board_card",
            "Adds a Simple card with a title and no date.",
            ToolClass::Write,
            &[
                ("board_id", schema_int("Board id.")),
                ("column_id", schema_int("Column id.")),
                ("title", schema_str("Card title.")),
            ],
            &["board_id", "column_id", "title"],
        ),
        spec(
            "create_board_with_columns",
            "Creates a board in an optional group with an ordered list of column names (empty list allowed for a blank board).",
            ToolClass::Write,
            &[
                ("name", schema_str("Board name.")),
                ("group_id", schema_opt_int("Optional group id.")),
                (
                    "columns",
                    json!({"type": "array", "items": {"type": "string"}, "description": "Ordered column names."}),
                ),
            ],
            &["name", "columns"],
        ),
        spec(
            "add_board_card_with_details",
            "Adds a Simple card at the top of a column with optional description, priority, and assignees.",
            ToolClass::Write,
            &[
                ("board_id", schema_int("Board id.")),
                ("column_id", schema_int("Column id.")),
                ("title", schema_str("Card title (1..=200 chars).")),
                ("description", schema_opt_str("Optional markdown description.")),
                ("priority", schema_opt_int("Optional priority 1..=99.")),
                (
                    "assignees",
                    json!({"type": "array", "items": {"type": "string"}, "description": "Optional list of up to 5 assignee slugs."}),
                ),
            ],
            &["board_id", "column_id", "title"],
        ),
        spec(
            "update_board_card",
            "Renames a card.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("title", schema_str("New title.")),
            ],
            &["id", "title"],
        ),
        spec(
            "move_board_card",
            "Moves a card to a column and an optional open-card slot while preserving all co-assignees.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("column_id", schema_int("Column id.")),
                (
                    "index",
                    schema_opt_int("Open-card slot, or null to append."),
                ),
            ],
            &["id", "column_id"],
        ),
        spec(
            "move_board_card_to_board",
            "Transfers an active card to a destination column on another board at position 0, shifting target cards down and preserving co-assignees and card history.",
            ToolClass::Write,
            &[
                ("card_id", schema_int("Card id.")),
                ("target_board_id", schema_int("Destination board id.")),
                ("target_column_id", schema_int("Destination column id.")),
            ],
            &["card_id", "target_board_id", "target_column_id"],
        ),
        spec(
            "place_board_card",
            "Moves a card and replaces its assignee with one primary assignee slug (null clears assignees). Use move_board_card or set_board_card_assignees to preserve multiple co-assignees.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("column_id", schema_int("Column id.")),
                (
                    "index",
                    schema_opt_int("Open-card slot, or null to append."),
                ),
                (
                    "assignee",
                    schema_opt_str("Normalized assignee slug (agent or custom person/role)."),
                ),
                ("clear_assignee", schema_bool("Set true to clear assignees.")),
            ],
            &["id", "column_id"],
        ),
        spec(
            "set_board_card_date",
            "Sets or clears a card date.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("day", schema_opt_str("YYYY-MM-DD.")),
                ("clear_day", schema_bool("Set true to clear card date.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_time",
            "Sets or clears a card time.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("at", schema_opt_str("HH:MM.")),
                ("clear_at", schema_bool("Set true to clear card time.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_description",
            "Sets or clears a card description.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("description", schema_str("Description.")),
                ("clear_description", schema_bool("Set true to clear card description.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_type",
            "Sets a card to simple or advanced.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("card_type", schema_enum("simple or advanced.", &["simple", "advanced"])),
            ],
            &["id", "card_type"],
        ),
        spec(
            "set_board_card_cadence",
            "Sets a daily, weekly, or monthly repeat, or clears it.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("cadence", schema_opt_enum("day, week, or month.", &["day", "week", "month"])),
                ("clear_cadence", schema_bool("Set true to clear repeat cadence.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_assignee",
            "Sets one normalized assignee slug on a card (agent or custom person/role), or clears assignees.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                (
                    "assignee",
                    schema_opt_str("Normalized assignee slug."),
                ),
                ("clear_assignee", schema_bool("Set true to clear assignees.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_assignees",
            "Replaces a card's co-assignee list with up to 5 normalized assignee slugs (registered Hermes agents or custom people/roles) and mirrors the primary assignee.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                (
                    "assignees",
                    json!({"type": "array", "items": {"type": "string"}, "description": "Up to 5 normalized assignee slugs."}),
                ),
            ],
            &["id", "assignees"],
        ),
        spec(
            "add_board_card_assignee",
            "Idempotently adds one normalized assignee slug to a card's co-assignees (up to 5 total).",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("assignee", schema_str("Normalized assignee slug.")),
            ],
            &["id", "assignee"],
        ),
        spec(
            "remove_board_card_assignee",
            "Idempotently removes one normalized assignee slug from a card's co-assignees.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("assignee", schema_str("Normalized assignee slug.")),
            ],
            &["id", "assignee"],
        ),
        spec(
            "upsert_mirrored_card",
            "Idempotently creates or updates one externally mirrored card keyed by (board_id, external_source, external_key), with optional co-assignees, priority, and agent pulse telemetry.",
            ToolClass::Write,
            &[
                ("board_id", schema_int("Target board id.")),
                ("external_source", schema_str("Source identifier (e.g. hermes).")),
                ("external_key", schema_str("Stable external task key.")),
                ("column_name", schema_str("Target column name (case-insensitive; falls back to first column).")),
                ("title", schema_str("Card title (1..=200 chars).")),
                ("description", schema_opt_str("Optional markdown description (empty string clears).")),
                (
                    "assignees",
                    json!({"type": "array", "items": {"type": "string"}, "description": "Optional list of up to 5 assignee slugs."}),
                ),
                ("priority", schema_opt_int("Optional priority 1..=99.")),
                ("agent_pulse", schema_opt_enum("idle, running, blocked, needs_review, or done.", &["idle", "running", "blocked", "needs_review", "done"])),
                ("clear_agent_pulse", schema_bool("Set true to clear agent_pulse.")),
                ("pulse_note", schema_opt_str("Short 1-line status note (<= 240 chars; empty string clears).")),
            ],
            &["board_id", "external_source", "external_key", "column_name", "title"],
        ),
        spec(
            "sync_kanban_snapshot",
            "Reconciles up to 50 externally mirrored tasks onto a board in one atomic transaction, preserving mirrored card IDs by external_key and optionally archiving missing tasks.",
            ToolClass::Write,
            &[
                ("board_id", schema_int("Target board id.")),
                ("external_source", schema_str("Source identifier (e.g. hermes).")),
                (
                    "tasks",
                    json!({
                        "type": "array",
                        "description": "Up to 50 external task objects.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "external_key": {"type": "string"},
                                "column_name": {"type": "string"},
                                "title": {"type": "string"},
                                "description": {"type": "string"},
                                "assignees": {"type": "array", "items": {"type": "string"}},
                                "priority": {"type": "integer"},
                                "agent_pulse": {"type": "string", "enum": ["idle", "running", "blocked", "needs_review", "done"]},
                                "clear_agent_pulse": {"type": "boolean"},
                                "pulse_note": {"type": "string"}
                            },
                            "required": ["external_key", "column_name", "title"]
                        }
                    }),
                ),
                ("archive_missing", schema_bool("Archive previously mirrored cards from this source absent from tasks (defaults false).")),
            ],
            &["board_id", "external_source", "tasks"],
        ),
        spec(
            "set_board_card_priority",
            "Sets priority from 1 through 99, or clears it.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("priority", schema_opt_int("1 through 99.")),
                ("clear_priority", schema_bool("Set true to clear priority.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_completed",
            "Completes a card, or advances it when it repeats and has a date.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("completed", schema_bool("True to complete.")),
            ],
            &["id", "completed"],
        ),
        spec(
            "set_board_card_reminder",
            "Sets reminder minutes, or clears the reminder.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                (
                    "minutes",
                    schema_opt_int("Minutes before the card."),
                ),
                ("clear_minutes", schema_bool("Set true to clear reminder.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_diablo_mark",
            "Queues a card for Diablo, or clears that queue.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("marked", schema_bool("True to queue.")),
            ],
            &["id", "marked"],
        ),
        spec(
            "dismiss_board_card_reminder",
            "Marks a reminder as already shown.",
            ToolClass::Write,
            &[("id", schema_int("Card id."))],
            &["id"],
        ),
        spec(
            "archive_board_card",
            "Archives a card.",
            ToolClass::Write,
            &[("id", schema_int("Card id."))],
            &["id"],
        ),
        spec(
            "restore_board_card",
            "Restores an archived card.",
            ToolClass::Write,
            &[("id", schema_int("Card id."))],
            &["id"],
        ),
        spec(
            "add_calendar_event",
            "Adds a calendar note or task on a YYYY-MM-DD day with optional HH:MM start time and optional duration in minutes (1..=1440).",
            ToolClass::Write,
            &[
                ("day", schema_str("YYYY-MM-DD.")),
                ("kind", schema_enum("note or task.", &["note", "task"])),
                ("text", schema_str("Entry text.")),
                ("at", schema_opt_str("Optional HH:MM start time, or null.")),
                (
                    "duration_minutes",
                    schema_opt_int("Optional duration in minutes (1..=1440), or null."),
                ),
            ],
            &["day", "kind", "text"],
        ),
        spec(
            "update_calendar_event",
            "Updates a calendar note or task, preserving omitted fields (supports optional day reschedule; explicit null clears at or duration_minutes).",
            ToolClass::Write,
            &[
                ("id", schema_int("Event id.")),
                ("day", schema_opt_str("Optional YYYY-MM-DD day reschedule.")),
                ("text", schema_opt_str("Optional updated entry text.")),
                ("at", schema_opt_str("Optional HH:MM start time.")),
                ("clear_at", schema_bool("Set true to clear start time.")),
                (
                    "duration_minutes",
                    schema_opt_int("Optional duration in minutes (1..=1440)."),
                ),
                ("clear_duration_minutes", schema_bool("Set true to clear duration.")),
            ],
            &["id"],
        ),
        spec(
            "append_room_message",
            "Appends one message in a room.",
            ToolClass::Write,
            &[
                ("room_id", schema_int("Room id.")),
                ("role", schema_enum("Message role.", &["user", "assistant", "system"])),
                ("speaker", schema_str("Who the line is attributed to.")),
                ("content", schema_str("Message text.")),
            ],
            &["room_id", "role", "speaker", "content"],
        ),
        spec(
            "append_agent_message",
            "Appends one message on an agent thread.",
            ToolClass::Write,
            &[
                ("agent_id", schema_int("Agent id.")),
                ("role", schema_enum("Message role.", &["user", "assistant", "system"])),
                ("content", schema_str("Message text.")),
            ],
            &["agent_id", "role", "content"],
        ),
        spec(
            "open_scoped_thread",
            "Opens the drawer thread for one scope and one agent, or starts it.",
            ToolClass::Write,
            &[
                (
                    "scope_type",
                    schema_enum(
                        "card, board, focus, draft, book, calendar, or home.",
                        &["card", "board", "focus", "draft", "book", "calendar", "home"],
                    ),
                ),
                ("scope_id", schema_str("Item id or global.")),
                ("agent_id", schema_int("Agent id.")),
            ],
            &["scope_type", "scope_id", "agent_id"],
        ),
        spec(
            "append_scoped_message",
            "Adds a line to a drawer thread.",
            ToolClass::Write,
            &[
                ("thread_id", schema_int("Scoped thread id.")),
                ("role", schema_enum("Message role.", &["user", "assistant", "system"])),
                ("content", schema_str("Message text.")),
            ],
            &["thread_id", "role", "content"],
        ),
        spec(
            "rename_room",
            "Renames a room.",
            ToolClass::Write,
            &[
                ("room_id", schema_int("Room id.")),
                ("name", schema_str("New name.")),
            ],
            &["room_id", "name"],
        ),
        spec(
            "delete_board",
            "Asks to delete a board and its columns and cards.",
            ToolClass::Confirm,
            &[("id", schema_int("Board id."))],
            &["id"],
        ),
        spec(
            "delete_board_group",
            "Asks to move a group's boards onto General and delete the group.",
            ToolClass::Confirm,
            &[("id", schema_int("Group id."))],
            &["id"],
        ),
        spec(
            "delete_column",
            "Asks to delete an empty column when the board would still have one.",
            ToolClass::Confirm,
            &[("id", schema_int("Column id."))],
            &["id"],
        ),
        spec(
            "delete_board_card",
            "Asks to delete a card that is already archived.",
            ToolClass::Confirm,
            &[("id", schema_int("Card id."))],
            &["id"],
        ),
        spec(
            "delete_calendar_event",
            "Asks to delete a calendar note or task.",
            ToolClass::Confirm,
            &[("id", schema_int("Event id."))],
            &["id"],
        ),
        spec(
            "delete_room",
            "Asks to delete a room and its seated agents and messages.",
            ToolClass::Confirm,
            &[("room_id", schema_int("Room id."))],
            &["room_id"],
        ),
        spec(
            "delete_agent",
            "Asks to delete any Desk agent by id.",
            ToolClass::Confirm,
            &[("agent_id", schema_int("Agent id."))],
            &["agent_id"],
        ),
        spec(
            "dispatch_diablo_calendar",
            "Asks to send one marked Advanced card to Diablo. The HTTP call returns pending and does not wait.",
            ToolClass::Confirm,
            &[("id", schema_int("Card id."))],
            &["id"],
        ),
        spec(
            "list_focus_lines",
            "Lists Focus sheet lines in position order.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "get_focus_sitting",
            "Returns the Focus sitting note and pinned board card id.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "add_focus_line",
            "Adds a Focus line to the top of the sheet.",
            ToolClass::Write,
            &[("text", schema_str("Focus line text."))],
            &["text"],
        ),
        spec(
            "update_focus_line",
            "Edits the text of one Focus line.",
            ToolClass::Write,
            &[
                ("id", schema_int("Focus line id.")),
                ("text", schema_str("Updated line text.")),
            ],
            &["id", "text"],
        ),
        spec(
            "set_focus_line_done",
            "Marks a Focus line open or done.",
            ToolClass::Write,
            &[
                ("id", schema_int("Focus line id.")),
                ("done", schema_bool("True to mark done.")),
            ],
            &["id", "done"],
        ),
        spec(
            "reorder_focus_lines",
            "Reorders Focus sheet lines to match an explicit ordered list of unique line IDs (up to 512).",
            ToolClass::Write,
            &[(
                "ordered_ids",
                json!({
                    "type": "array",
                    "items": {"type": "integer"},
                    "description": "Ordered unique Focus line IDs (up to 512)."
                }),
            )],
            &["ordered_ids"],
        ),
        spec(
            "save_focus_sitting",
            "Saves the Focus sitting note body.",
            ToolClass::Write,
            &[("body", schema_str("Sitting note text."))],
            &["body"],
        ),
        spec(
            "set_focus_pinned_card",
            "Pins or unpins one active board card on the Focus sheet.",
            ToolClass::Write,
            &[
                ("card_id", schema_opt_int("Board card id.")),
                ("clear_card_id", schema_bool("Set true to unpin the current card.")),
            ],
            &[],
        ),
        spec(
            "list_drafts",
            "Lists Lyceum drafts newest first, with optional search query, limit (default 100, max 500), and include_body toggle.",
            ToolClass::Read,
            &[
                ("query", schema_opt_str("Optional search filter.")),
                ("limit", schema_opt_int("Optional max rows (default 100, max 500).")),
                ("include_body", schema_bool("Include markdown body (defaults true; false returns empty body).")),
            ],
            &[],
        ),
        spec(
            "get_draft",
            "Reads one Lyceum draft by id.",
            ToolClass::Read,
            &[("id", schema_int("Draft id."))],
            &["id"],
        ),
        spec(
            "save_draft",
            "Creates or updates a Lyceum draft, preserving omitted folder/tags on updates (explicit null or empty value clears).",
            ToolClass::Write,
            &[
                ("id", schema_opt_int("Optional existing draft id.")),
                ("title", schema_str("Draft title.")),
                ("body", schema_str("Draft markdown body.")),
                ("folder", schema_opt_str("Optional folder name (empty string clears when updating).")),
                ("clear_folder", schema_bool("Set true to clear folder on update.")),
                (
                    "tags",
                    json!({"type": "array", "items": {"type": "string"}, "description": "Optional tag list ([] clears when updating)."}),
                ),
                ("clear_tags", schema_bool("Set true to clear tags on update.")),
            ],
            &["title", "body"],
        ),
        spec(
            "delete_draft",
            "Asks to delete a Lyceum draft.",
            ToolClass::Confirm,
            &[("id", schema_int("Draft id."))],
            &["id"],
        ),
        spec(
            "list_books",
            "Lists Library books and metadata (never reads local filesystem bytes).",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "list_book_notes",
            "Lists notes for one Library book.",
            ToolClass::Read,
            &[("book_id", schema_int("Book id."))],
            &["book_id"],
        ),
        spec(
            "list_book_highlights",
            "Lists highlights for one Library book.",
            ToolClass::Read,
            &[("book_id", schema_int("Book id."))],
            &["book_id"],
        ),
        spec(
            "search_library",
            "Searches Library books, notes, and highlights by query.",
            ToolClass::Read,
            &[("query", schema_str("Search text."))],
            &["query"],
        ),
        spec(
            "add_book_note",
            "Adds a note to a Library book.",
            ToolClass::Write,
            &[
                ("book_id", schema_int("Book id.")),
                ("content", schema_str("Note text.")),
                ("location", schema_str("Chapter or page marker.")),
            ],
            &["book_id", "content", "location"],
        ),
        spec(
            "update_book_note",
            "Edits an existing Library note.",
            ToolClass::Write,
            &[
                ("id", schema_int("Note id.")),
                ("content", schema_str("Updated note text.")),
                ("location", schema_str("Chapter or page marker.")),
            ],
            &["id", "content", "location"],
        ),
        spec(
            "add_book_highlight",
            "Adds a highlight to a Library book.",
            ToolClass::Write,
            &[
                ("book_id", schema_int("Book id.")),
                ("text", schema_str("Highlight text.")),
                ("location", schema_str("Chapter or page marker.")),
            ],
            &["book_id", "text", "location"],
        ),
        spec(
            "update_book_highlight",
            "Edits an existing Library highlight.",
            ToolClass::Write,
            &[
                ("id", schema_int("Highlight id.")),
                ("text", schema_str("Updated highlight text.")),
                ("location", schema_str("Chapter or page marker.")),
            ],
            &["id", "text", "location"],
        ),
        spec(
            "delete_book",
            "Asks to delete a Library book and its notes and highlights.",
            ToolClass::Confirm,
            &[("id", schema_int("Book id."))],
            &["id"],
        ),
        spec(
            "delete_book_note",
            "Asks to delete a Library book note.",
            ToolClass::Confirm,
            &[("id", schema_int("Note id."))],
            &["id"],
        ),
        spec(
            "delete_book_highlight",
            "Asks to delete a Library book highlight.",
            ToolClass::Confirm,
            &[("id", schema_int("Highlight id."))],
            &["id"],
        ),
        // --- Wave 3 A. Composite & Ergonomic Tools ---
        spec(
            "get_boards_structure",
            "Returns board groups and boards with their columns and open card counts in one round-trip.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "get_board_snapshot",
            "Returns one board's metadata, group, columns, open cards (cap 500), and optionally archived cards (cap 200).",
            ToolClass::Read,
            &[
                ("board_id", schema_int("Board id.")),
                ("include_archived", schema_bool("Include up to 200 archived cards (defaults false).")),
            ],
            &["board_id"],
        ),
        spec(
            "get_daily_brief",
            "Returns a daily snapshot combining Focus sheet, calendar events, dated Advanced cards, due reminders, and due Mastery items.",
            ToolClass::Read,
            &[
                ("day", schema_opt_str("Optional YYYY-MM-DD day (defaults to UTC today).")),
                ("now_iso", schema_opt_str("Optional RFC 3339 UTC timestamp (defaults to UTC now).")),
            ],
            &[],
        ),
        spec(
            "patch_board_card",
            "Atomically updates multiple fields on one board card. Omitted keys stay unchanged; explicit null clears nullable fields. Moving column_id preserves co-assignees 2..5 unless assignees is set.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("title", schema_str("Card title (1..=200 chars).")),
                ("description", schema_str("Markdown description (empty string clears).")),
                ("clear_description", schema_bool("Set true to clear description.")),
                ("card_type", schema_enum("simple or advanced (never clears stored dates).", &["simple", "advanced"])),
                ("day", schema_opt_str("YYYY-MM-DD.")),
                ("clear_day", schema_bool("Set true to clear card date.")),
                ("at", schema_opt_str("HH:MM.")),
                ("clear_at", schema_bool("Set true to clear card time.")),
                ("cadence", schema_opt_enum("day, week, or month.", &["day", "week", "month"])),
                ("clear_cadence", schema_bool("Set true to clear repeat cadence.")),
                ("priority", schema_opt_int("1 through 99.")),
                ("clear_priority", schema_bool("Set true to clear priority.")),
                ("remind_minutes", schema_opt_int("Non-negative minutes before card.")),
                ("clear_remind_minutes", schema_bool("Set true to clear reminder.")),
                ("completed", schema_bool("True to complete (advances recurring dated cards).")),
                ("diablo_marked", schema_bool("True to queue for Hermes Calendar.")),
                ("forgejo_ref", schema_opt_str("owner/repo#number.")),
                ("clear_forgejo_ref", schema_bool("Set true to clear forgejo_ref.")),
                ("column_id", schema_int("Destination column id on the same board.")),
                ("index", schema_opt_int("Open-card slot when moving columns.")),
                ("assignees", json!({"type": "array", "items": {"type": "string"}, "description": "Replaces co-assignees (up to 5 normalized slugs)."})),
                ("clear_assignees", schema_bool("Set true to clear all assignees.")),
            ],
            &["id"],
        ),
        spec(
            "search_board_cards",
            "Searches board cards across boards by title or description.",
            ToolClass::Read,
            &[
                ("query", schema_str("Search text (max 200 chars).")),
                ("board_id", schema_opt_int("Optional board id filter.")),
                ("assignee", schema_opt_str("Optional normalized assignee slug filter.")),
                ("include_completed", schema_bool("Include completed cards (defaults false).")),
                ("include_archived", schema_bool("Include archived cards (defaults false).")),
                ("limit", schema_opt_int("Optional max rows (default 50, max 100).")),
            ],
            &["query"],
        ),
        // --- Wave 3 B. Boards, Columns, Templates, Cards & Assignees Parity ---
        spec(
            "create_column",
            "Adds a new column to a board.",
            ToolClass::Write,
            &[
                ("board_id", schema_int("Board id.")),
                ("name", schema_str("Column name.")),
            ],
            &["board_id", "name"],
        ),
        spec(
            "rename_column",
            "Renames a board column.",
            ToolClass::Write,
            &[
                ("id", schema_int("Column id.")),
                ("name", schema_str("New column name.")),
            ],
            &["id", "name"],
        ),
        spec(
            "move_column",
            "Reorders a board column to a zero-based index.",
            ToolClass::Write,
            &[
                ("id", schema_int("Column id.")),
                ("index", schema_int("Zero-based destination position index.")),
            ],
            &["id", "index"],
        ),
        spec(
            "rename_board",
            "Renames a board.",
            ToolClass::Write,
            &[
                ("id", schema_int("Board id.")),
                ("name", schema_str("New board name.")),
            ],
            &["id", "name"],
        ),
        spec(
            "duplicate_board",
            "Duplicates a board with optional group, active cards, assignees, and dates.",
            ToolClass::Write,
            &[
                ("source_board_id", schema_int("Source board id.")),
                ("name", schema_str("Name for the duplicated board.")),
                ("group_id", schema_opt_int("Optional target board group id.")),
                ("include_cards", schema_bool("Copy active cards (defaults true).")),
                ("include_assignees", schema_bool("Copy card assignees (defaults false).")),
                ("include_dates", schema_bool("Copy card dates (defaults false).")),
            ],
            &["source_board_id", "name"],
        ),
        spec(
            "create_board_template",
            "Creates a custom board template with ordered column names.",
            ToolClass::Write,
            &[
                ("name", schema_str("Template name.")),
                ("columns", json!({"type": "array", "items": {"type": "string"}, "description": "Ordered column names."})),
            ],
            &["name", "columns"],
        ),
        spec(
            "delete_board_template",
            "Asks to delete a custom board template.",
            ToolClass::Confirm,
            &[("id", schema_int("Board template id."))],
            &["id"],
        ),
        spec(
            "get_board_card",
            "Reads one board card by id.",
            ToolClass::Read,
            &[("id", schema_int("Card id."))],
            &["id"],
        ),
        spec(
            "bulk_update_board_cards",
            "Applies one atomic bulk mutation across up to 200 active cards on a board.",
            ToolClass::Write,
            &[
                ("board_id", schema_int("Board id.")),
                ("card_ids", json!({"type": "array", "items": {"type": "integer"}, "description": "Up to 200 card IDs."})),
                (
                    "patch",
                    json!({
                        "type": "object",
                        "description": "Tagged BulkCardPatch object.",
                        "properties": {
                            "kind": {
                                "type": "string",
                                "enum": ["move_column", "set_priority", "update_assignees", "set_completed", "archive"]
                            },
                            "column_id": {"type": "integer"},
                            "priority": {"type": "integer"},
                            "clear_priority": {"type": "boolean"},
                            "mode": {"type": "string", "enum": ["add", "replace", "clear"]},
                            "assignees": {"type": "array", "items": {"type": "string"}},
                            "completed": {"type": "boolean"}
                        },
                        "required": ["kind"]
                    }),
                ),
            ],
            &["board_id", "card_ids", "patch"],
        ),
        spec(
            "set_board_card_forgejo_ref",
            "Links or clears a Forgejo issue/PR ref (owner/repo#number) on a card.",
            ToolClass::Write,
            &[
                ("card_id", schema_int("Card id.")),
                ("forgejo_ref", schema_opt_str("owner/repo#number.")),
                ("clear_forgejo_ref", schema_bool("Set true to clear forgejo_ref.")),
            ],
            &["card_id"],
        ),
        spec(
            "list_queued_diablo_cards",
            "Lists board cards queued for Hermes Calendar dispatch.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "create_board_assignee",
            "Creates a custom board assignee (person or role).",
            ToolClass::Write,
            &[
                ("display_name", schema_str("Display name (1..=64 chars).")),
                ("kind", schema_opt_enum("person or role (defaults person).", &["person", "role"])),
            ],
            &["display_name"],
        ),
        spec(
            "delete_board_assignee",
            "Asks to delete a custom board assignee.",
            ToolClass::Confirm,
            &[("id", schema_int("Board assignee id."))],
            &["id"],
        ),
        // --- Wave 3 C. Focus, Lyceum Drafts, Library, Mastery & Conclave Parity ---
        spec(
            "graduate_focus_line",
            "Creates a board card from a Focus line and marks that Focus line done.",
            ToolClass::Write,
            &[
                ("line_id", schema_int("Focus line id.")),
                ("board_id", schema_int("Destination board id.")),
                ("column_id", schema_int("Destination column id.")),
            ],
            &["line_id", "board_id", "column_id"],
        ),
        spec(
            "delete_focus_line",
            "Asks to delete a Focus line.",
            ToolClass::Confirm,
            &[("id", schema_int("Focus line id."))],
            &["id"],
        ),
        spec(
            "push_draft_to_board_column",
            "Creates a board card from a Lyceum draft in the target column, optionally copying a body excerpt.",
            ToolClass::Write,
            &[
                ("draft_id", schema_int("Draft id.")),
                ("board_id", schema_int("Destination board id.")),
                ("column_id", schema_int("Destination column id.")),
                ("include_body", schema_bool("Copy a body excerpt into the card description (defaults false).")),
            ],
            &["draft_id", "board_id", "column_id"],
        ),
        spec(
            "get_book",
            "Reads one Library book summary by id (never exposes local source_path).",
            ToolClass::Read,
            &[("id", schema_int("Book id."))],
            &["id"],
        ),
        spec(
            "add_book",
            "Adds a Library book with source_kind manual or url (public http/https URL only; never accepts source_path).",
            ToolClass::Write,
            &[
                ("title", schema_str("Book title.")),
                ("author", schema_str("Book author.")),
                ("source_kind", schema_opt_enum("manual or url (defaults manual).", &["manual", "url"])),
                ("source_url", schema_opt_str("Public http/https URL (required when source_kind is url).")),
            ],
            &["title", "author"],
        ),
        spec(
            "update_book",
            "Updates a Library book's metadata, preserving omitted fields (never reads or modifies source_path).",
            ToolClass::Write,
            &[
                ("id", schema_int("Book id.")),
                ("title", schema_opt_str("Optional updated title.")),
                ("author", schema_opt_str("Optional updated author.")),
                ("clear_author", schema_bool("Set true to clear author.")),
                ("status", schema_opt_enum("reading, queued, finished, or reference.", &["reading", "queued", "finished", "reference"])),
                ("source_url", schema_opt_str("Optional public http/https URL (unless source_kind is url).")),
                ("clear_source_url", schema_bool("Set true to clear source_url (unless source_kind is url).")),
            ],
            &["id"],
        ),
        spec(
            "get_book_adler_state",
            "Reads a book's Adler study metadata (strips local audiobook source_path).",
            ToolClass::Read,
            &[("book_id", schema_int("Book id."))],
            &["book_id"],
        ),
        spec(
            "save_book_adler_study",
            "Atomically merges partial Adler study fields for a book (leaves non-study metadata and audiobook paths untouched).",
            ToolClass::Write,
            &[
                ("book_id", schema_int("Book id.")),
                ("xray", json!({"type": "object", "description": "Optional partial BookXRay (classification, wholeSummary, skeletonOutline)."})),
                ("four_questions", json!({"type": "object", "description": "Optional partial FourQuestionsState (q1Whole, q2Detail, q3Truth, q4Significance, understoodClaimed, verdict, criteria)."})),
                ("terms", json!({"type": "array", "items": {"type": "object"}, "description": "Optional replacement list of BookTerm items."})),
                ("arguments", json!({"type": "array", "items": {"type": "object"}, "description": "Optional replacement list of BookArgument items."})),
                ("return_pins", json!({"type": "array", "items": {"type": "object"}, "description": "Optional replacement list of ReturnPin items."})),
            ],
            &["book_id"],
        ),
        spec(
            "list_mastery_items",
            "Lists Mastery Ladder (FSRS) items (default 100, max 200).",
            ToolClass::Read,
            &[("limit", schema_opt_int("Optional max rows (default 100, max 200)."))],
            &[],
        ),
        spec(
            "list_due_mastery_items",
            "Lists Mastery Ladder (FSRS) items due at or before now_iso (default 100, max 200).",
            ToolClass::Read,
            &[
                ("now_iso", schema_opt_str("Optional RFC 3339 UTC timestamp (defaults to UTC now).")),
                ("limit", schema_opt_int("Optional max rows (default 100, max 200).")),
            ],
            &[],
        ),
        spec(
            "upsert_mastery_item",
            "Creates or updates a Mastery Ladder (FSRS) item while preserving existing review state.",
            ToolClass::Write,
            &[
                ("id", schema_opt_int("Optional existing mastery item id.")),
                ("title", schema_str("Item title.")),
                ("prompt", schema_str("Recall prompt.")),
                ("reference_answer", schema_opt_str("Optional reference answer.")),
                ("source_ref", schema_opt_str("Optional source reference.")),
                ("rung", schema_opt_int("Optional mastery rung (1..=4).")),
            ],
            &["title", "prompt"],
        ),
        spec(
            "record_mastery_review",
            "Records one FSRS review for a Mastery Ladder item.",
            ToolClass::Write,
            &[
                ("id", schema_int("Mastery item id.")),
                ("rating", schema_enum("again, hard, good, or easy.", &["again", "hard", "good", "easy"])),
                ("advance_rung", schema_bool("Advance rung on review (defaults false).")),
                ("now_iso", schema_opt_str("Optional RFC 3339 UTC timestamp (defaults to UTC now).")),
            ],
            &["id", "rating"],
        ),
        spec(
            "delete_mastery_item",
            "Asks to delete a Mastery Ladder item.",
            ToolClass::Confirm,
            &[("id", schema_int("Mastery item id."))],
            &["id"],
        ),
        spec(
            "create_room",
            "Creates a Conclave room.",
            ToolClass::Write,
            &[
                ("name", schema_str("Room name.")),
                ("description", schema_opt_str("Optional room description.")),
            ],
            &["name"],
        ),
        spec(
            "list_room_seats",
            "Lists agents seated in a Conclave room with seat metadata (cap 64).",
            ToolClass::Read,
            &[("room_id", schema_int("Room id."))],
            &["room_id"],
        ),
        spec(
            "add_room_agent",
            "Seats an agent in a Conclave room.",
            ToolClass::Write,
            &[
                ("room_id", schema_int("Room id.")),
                ("agent_id", schema_int("Agent id.")),
            ],
            &["room_id", "agent_id"],
        ),
        spec(
            "remove_room_agent",
            "Removes an agent from a Conclave room.",
            ToolClass::Write,
            &[
                ("room_id", schema_int("Room id.")),
                ("agent_id", schema_int("Agent id.")),
            ],
            &["room_id", "agent_id"],
        ),
        spec(
            "reorder_room_agents",
            "Reorders agents seated in a Conclave room.",
            ToolClass::Write,
            &[
                ("room_id", schema_int("Room id.")),
                ("agent_ids", json!({"type": "array", "items": {"type": "integer"}, "description": "Ordered agent IDs."})),
            ],
            &["room_id", "agent_ids"],
        ),
        spec(
            "get_scoped_thread",
            "Reads metadata for one scoped drawer thread.",
            ToolClass::Read,
            &[("thread_id", schema_int("Scoped thread id."))],
            &["thread_id"],
        ),
        spec(
            "agent_telemetry_summary",
            "Returns aggregated token and latency telemetry per Desk agent.",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "list_offline_outbox",
            "Lists queued offline agent turns with redacted origins and truncated prompt/error previews.",
            ToolClass::Read,
            &[],
            &[],
        ),
        // --- Wave 3 D. Opt-In Read-Only Mounted Vaults ---
        spec(
            "vault_list_mounted",
            "Lists mounted Obsidian vaults without exposing OS root paths (requires allow_vault_read).",
            ToolClass::Read,
            &[],
            &[],
        ),
        spec(
            "vault_list_files",
            "Lists up to 500 markdown notes in a mounted vault (requires allow_vault_read).",
            ToolClass::Read,
            &[
                ("vault_id", schema_str("Mounted vault id.")),
                ("limit", schema_opt_int("Optional max files (default 500, max 500).")),
            ],
            &["vault_id"],
        ),
        spec(
            "vault_list_folders",
            "Lists up to 2000 folders in a mounted vault (requires allow_vault_read).",
            ToolClass::Read,
            &[("vault_id", schema_str("Mounted vault id."))],
            &["vault_id"],
        ),
        spec(
            "vault_read_note",
            "Reads one markdown note inside a mounted vault as untrusted data (requires allow_vault_read).",
            ToolClass::Read,
            &[
                ("vault_id", schema_str("Mounted vault id.")),
                ("rel_path", schema_str("Vault-relative .md path.")),
            ],
            &["vault_id", "rel_path"],
        ),
        spec(
            "vault_search_files",
            "Searches markdown notes inside a mounted vault as untrusted data (cap 50 hits; requires allow_vault_read).",
            ToolClass::Read,
            &[
                ("vault_id", schema_str("Mounted vault id.")),
                ("query", schema_str("Search text (max 200 chars).")),
                ("limit", schema_opt_int("Optional max hits (default 20, max 50).")),
            ],
            &["vault_id", "query"],
        ),
    ]
}
