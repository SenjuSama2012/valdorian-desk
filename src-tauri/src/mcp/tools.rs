use std::sync::OnceLock;

use focus_core::Store;
use serde::Serialize;
use serde_json::{Map, Value, json};

use super::proposals::{ConfirmFail, Proposal, ProposalDraft, StoreChange, VersionSnapshot, snapshot_matches};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ToolClass {
    Read,
    Write,
    Confirm,
}

pub(crate) struct ToolSpec {
    pub(crate) name: &'static str,
    pub(crate) description: &'static str,
    pub(crate) class: ToolClass,
    pub(crate) schema: Value,
}

pub(crate) fn catalog() -> &'static [ToolSpec] {
    static CATALOG: OnceLock<Vec<ToolSpec>> = OnceLock::new();
    CATALOG.get_or_init(build_catalog).as_slice()
}

pub(crate) fn tool_class(name: &str) -> Option<ToolClass> {
    catalog()
        .iter()
        .find(|tool| tool.name == name)
        .map(|tool| tool.class)
}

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
    json!({"type": ["integer", "null"], "description": description})
}

fn schema_opt_str(description: &str) -> Value {
    json!({"type": ["string", "null"], "description": description})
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

fn build_catalog() -> Vec<ToolSpec> {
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
            "Lists dated Advanced cards for the calendar.",
            ToolClass::Read,
            &[],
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
            "Lists calendar notes and tasks (including optional HH:MM start time and duration_minutes).",
            ToolClass::Read,
            &[],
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
            "Lists the saved messages with one agent.",
            ToolClass::Read,
            &[("agent_id", schema_int("Agent id."))],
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
            "Lists the messages in a room.",
            ToolClass::Read,
            &[("room_id", schema_int("Room id."))],
            &["room_id"],
        ),
        spec(
            "scoped_messages",
            "Lists the lines on a drawer thread, oldest first.",
            ToolClass::Read,
            &[("thread_id", schema_int("Scoped thread id."))],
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
                    json!({"type": ["array", "null"], "items": {"type": "string"}, "description": "Optional list of up to 5 assignee slugs."}),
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
                    schema_opt_str("Normalized assignee slug (agent or custom person/role), or null."),
                ),
            ],
            &["id", "column_id"],
        ),
        spec(
            "set_board_card_date",
            "Sets or clears a card date.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("day", schema_opt_str("YYYY-MM-DD, or null to clear.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_time",
            "Sets or clears a card time.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("at", schema_opt_str("HH:MM, or null to clear.")),
            ],
            &["id"],
        ),
        spec(
            "set_board_card_description",
            "Sets a card description.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("description", schema_str("Description.")),
            ],
            &["id", "description"],
        ),
        spec(
            "set_board_card_type",
            "Sets a card to simple or advanced.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("card_type", schema_str("simple or advanced.")),
            ],
            &["id", "card_type"],
        ),
        spec(
            "set_board_card_cadence",
            "Sets a daily, weekly, or monthly repeat, or clears it.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                ("cadence", schema_opt_str("day, week, month, or null.")),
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
                    schema_opt_str("Normalized assignee slug, or null to clear."),
                ),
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
                    json!({"type": ["array", "null"], "items": {"type": "string"}, "description": "Optional list of up to 5 assignee slugs."}),
                ),
                ("priority", schema_opt_int("Optional priority 1..=99.")),
                ("agent_pulse", schema_opt_str("idle, running, blocked, needs_review, done, or empty string to clear.")),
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
                                "description": {"type": ["string", "null"]},
                                "assignees": {"type": ["array", "null"], "items": {"type": "string"}},
                                "priority": {"type": ["integer", "null"]},
                                "agent_pulse": {"type": ["string", "null"]},
                                "pulse_note": {"type": ["string", "null"]}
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
                ("priority", schema_opt_int("1 through 99, or null.")),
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
                    schema_opt_int("Minutes before the card, or null."),
                ),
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
                ("kind", schema_str("note or task.")),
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
            "Updates a calendar note or task's text, optional HH:MM start time, and optional duration in minutes (1..=1440; null clears).",
            ToolClass::Write,
            &[
                ("id", schema_int("Event id.")),
                ("text", schema_str("Entry text.")),
                ("at", schema_opt_str("Optional HH:MM start time, or null to clear.")),
                (
                    "duration_minutes",
                    schema_opt_int("Optional duration in minutes (1..=1440), or null to clear."),
                ),
            ],
            &["id", "text"],
        ),
        spec(
            "append_room_message",
            "Appends one message in a room.",
            ToolClass::Write,
            &[
                ("room_id", schema_int("Room id.")),
                ("role", schema_str("Message role.")),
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
                ("role", schema_str("Message role.")),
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
                    schema_str("card, board, focus, draft, book, calendar, or home."),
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
                ("role", schema_str("Message role.")),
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
            &[("card_id", schema_opt_int("Board card id, or null to unpin."))],
            &[],
        ),
        spec(
            "list_drafts",
            "Lists Lyceum drafts newest first, with optional search query.",
            ToolClass::Read,
            &[("query", schema_str("Optional search filter."))],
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
            "Creates or updates a Lyceum draft with optional folder and tags.",
            ToolClass::Write,
            &[
                ("id", schema_opt_int("Optional existing draft id.")),
                ("title", schema_str("Draft title.")),
                ("body", schema_str("Draft markdown body.")),
                ("folder", schema_str("Optional folder name.")),
                (
                    "tags",
                    json!({"type": "array", "items": {"type": "string"}, "description": "Optional tag list."}),
                ),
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
    ]
}

pub(crate) struct WriteDone {
    pub(crate) text: String,
    pub(crate) change: Option<StoreChange>,
}

pub(crate) fn perform(
    store: &Store,
    name: &str,
    args: &Value,
    actor: Option<&str>,
) -> Result<WriteDone, String> {
    let (done, audit_payload) = perform_inner(store, name, args)?;
    if let Some(payload) = audit_payload {
        audit(store, name, &payload, "ok", actor);
    }
    Ok(done)
}

fn perform_inner(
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
        "dated_board_cards" => finish_read(&store.dated_board_cards()?),
        "due_board_cards" => finish_read(&store.due_board_cards(req_str(args, "now")?)?),
        "list_card_diablo_lines" => {
            finish_read(&store.list_card_diablo_lines(req_i64(args, "card_id")?)?)
        }
        "list_calendar_events" => finish_read(&store.list_calendar_events()?),
        "list_agents" => finish_read(&store.list_agents()?),
        "agent_thread" => finish_read(&store.agent_thread(req_i64(args, "agent_id")?)?),
        "list_rooms" => finish_read(&store.list_rooms()?),
        "room" => finish_read(&store.room(req_i64(args, "id")?)?),
        "room_agent_ids" => finish_read(&store.room_agent_ids(req_i64(args, "room_id")?)?),
        "room_thread" => finish_read(&store.room_thread(req_i64(args, "room_id")?)?),
        "scoped_messages" => finish_read(&store.scoped_messages(req_i64(args, "thread_id")?)?),
        "desk_settings" => finish_read(&store.desk_settings()?),
        "create_board_group" => {
            let group = store.create_board_group(req_str(args, "name")?)?;
            let summary = json!({
                "group_id": group.id,
            })
            .to_string();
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
            let summary = json!({
                "group_id": group.id,
            })
            .to_string();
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
        "add_board_card" => {
            let card = store.add_board_card(
                req_i64(args, "board_id")?,
                req_i64(args, "column_id")?,
                req_str(args, "title")?,
            )?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "create_board_with_columns" => {
            let columns = req_str_list(args, "columns")?;
            let board = store.create_board_with_columns(
                req_str(args, "name")?,
                opt_i64(args, "group_id")?,
                &columns,
            )?;
            finish_mutation(store, name, args, "boards", "board", board.id, &board)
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
            let card = store.update_board_card(req_i64(args, "id")?, req_str(args, "title")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "move_board_card" => {
            let card = store.move_board_card(
                req_i64(args, "id")?,
                req_i64(args, "column_id")?,
                opt_i64(args, "index")?,
            )?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "place_board_card" => {
            let card = store.place_board_card(
                req_i64(args, "id")?,
                req_i64(args, "column_id")?,
                opt_i64(args, "index")?,
                opt_str(args, "assignee")?,
            )?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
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
            let card = store.set_board_card_date(req_i64(args, "id")?, opt_str(args, "day")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_time" => {
            let card = store.set_board_card_time(req_i64(args, "id")?, opt_str(args, "at")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_description" => {
            let card = store
                .set_board_card_description(req_i64(args, "id")?, req_str(args, "description")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_type" => {
            let card =
                store.set_board_card_type(req_i64(args, "id")?, req_str(args, "card_type")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_cadence" => {
            let card =
                store.set_board_card_cadence(req_i64(args, "id")?, opt_str(args, "cadence")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_assignee" => {
            let card =
                store.set_board_card_assignee(req_i64(args, "id")?, opt_str(args, "assignee")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_assignees" => {
            let assignees = req_str_list(args, "assignees")?;
            let card = store.set_board_card_assignees(req_i64(args, "id")?, &assignees)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "add_board_card_assignee" => {
            let card =
                store.add_board_card_assignee(req_i64(args, "id")?, req_str(args, "assignee")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "remove_board_card_assignee" => {
            let card = store
                .remove_board_card_assignee(req_i64(args, "id")?, req_str(args, "assignee")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "upsert_mirrored_card" => {
            let board_id = req_i64(args, "board_id")?;
            let external_source = req_str(args, "external_source")?;
            let input = parse_mirrored_task(args)?;
            let external_key = input.external_key.clone();
            let (card, created) = store.upsert_mirrored_card(board_id, external_source, &input)?;
            let summary = json!({
                "board_id": board_id,
                "external_source": external_source,
                "external_key": external_key,
                "card_id": card.id,
                "created": created,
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
                "external_source": external_source,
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
            let card =
                store.set_board_card_priority(req_i64(args, "id")?, opt_i64(args, "priority")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_completed" => {
            let card = store
                .set_board_card_completed(req_i64(args, "id")?, req_bool(args, "completed")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_reminder" => {
            let card =
                store.set_board_card_reminder(req_i64(args, "id")?, opt_i64(args, "minutes")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "set_board_card_diablo_mark" => {
            let card = store
                .set_board_card_diablo_mark(req_i64(args, "id")?, req_bool(args, "marked")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "dismiss_board_card_reminder" => {
            let card = store.dismiss_board_card_reminder(req_i64(args, "id")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "archive_board_card" => {
            let card = store.archive_board_card(req_i64(args, "id")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "restore_board_card" => {
            let card = store.restore_board_card(req_i64(args, "id")?)?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
        }
        "add_calendar_event" => {
            let event = store.add_calendar_event_with_duration(
                req_str(args, "day")?,
                req_str(args, "kind")?,
                req_str(args, "text")?,
                opt_str(args, "at")?,
                opt_i64(args, "duration_minutes")?,
            )?;
            let summary = json!({
                "event_id": event.id,
                "day": event.day,
                "kind": event.kind,
                "has_time": event.at_time.is_some(),
                "duration_minutes": event.duration_minutes,
            })
            .to_string();
            finish_multi_mutation(
                store,
                name,
                &summary,
                "calendar",
                "calendar_event",
                vec![event.id],
                &event,
            )
        }
        "update_calendar_event" => {
            let event = store.update_calendar_event_with_duration(
                req_i64(args, "id")?,
                req_str(args, "text")?,
                opt_str(args, "at")?,
                opt_i64(args, "duration_minutes")?,
            )?;
            let summary = json!({
                "event_id": event.id,
                "day": event.day,
                "kind": event.kind,
                "has_time": event.at_time.is_some(),
                "duration_minutes": event.duration_minutes,
            })
            .to_string();
            finish_multi_mutation(
                store,
                name,
                &summary,
                "calendar",
                "calendar_event",
                vec![event.id],
                &event,
            )
        }
        "append_room_message" => {
            let room_id = req_i64(args, "room_id")?;
            let lines = store.append_room_message(
                room_id,
                req_str(args, "role")?,
                req_str(args, "speaker")?,
                req_str(args, "content")?,
            )?;
            finish_mutation(store, name, args, "rooms", "room", room_id, &lines)
        }
        "append_agent_message" => {
            let agent_id = req_i64(args, "agent_id")?;
            store.append_agent_message(
                agent_id,
                req_str(args, "role")?,
                req_str(args, "content")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "agents",
                "agent",
                agent_id,
                &json!({"ok": true}),
            )
        }
        "open_scoped_thread" => {
            let thread = store.open_scoped_thread(
                req_str(args, "scope_type")?,
                req_str(args, "scope_id")?,
                req_i64(args, "agent_id")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "scoped",
                "scoped_thread",
                thread.id,
                &thread,
            )
        }
        "append_scoped_message" => {
            let thread_id = req_i64(args, "thread_id")?;
            store.append_scoped_message(
                thread_id,
                req_str(args, "role")?,
                req_str(args, "content")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "scoped",
                "scoped_thread",
                thread_id,
                &json!({"ok": true}),
            )
        }
        "rename_room" => {
            let room = store.rename_room(req_i64(args, "room_id")?, req_str(args, "name")?)?;
            finish_mutation(store, name, args, "rooms", "room", room.id, &room)
        }
        "list_focus_lines" => finish_read(&store.list_focus_lines()?),
        "get_focus_sitting" => finish_read(&store.focus_sitting()?),
        "add_focus_line" => {
            let line = store.add_focus_line(req_str(args, "text")?)?;
            finish_mutation(store, name, args, "focus", "focus_line", line.id, &line)
        }
        "update_focus_line" => {
            let line = store.update_focus_line(req_i64(args, "id")?, req_str(args, "text")?)?;
            finish_mutation(store, name, args, "focus", "focus_line", line.id, &line)
        }
        "set_focus_line_done" => {
            let line = store.set_focus_line_done(req_i64(args, "id")?, req_bool(args, "done")?)?;
            finish_mutation(store, name, args, "focus", "focus_line", line.id, &line)
        }
        "reorder_focus_lines" => {
            let ordered_ids = req_i64_list(args, "ordered_ids")?;
            let lines = store.reorder_focus_lines(&ordered_ids)?;
            let summary = json!({
                "count": ordered_ids.len(),
            })
            .to_string();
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
            let sitting = store.save_focus_sitting(req_str(args, "body")?)?;
            finish_mutation(store, name, args, "focus", "focus_sitting", sitting.id, &sitting)
        }
        "set_focus_pinned_card" => {
            let sitting = store.set_focus_pinned_card(opt_i64(args, "card_id")?)?;
            finish_mutation(store, name, args, "focus", "focus_sitting", sitting.id, &sitting)
        }
        "list_drafts" => finish_read(&store.list_drafts(opt_str(args, "query")?)?),
        "get_draft" => finish_read(&store.get_draft(req_i64(args, "id")?)?),
        "save_draft" => {
            let tags = opt_str_list(args, "tags")?;
            let draft = store.save_draft_meta(
                opt_i64(args, "id")?,
                req_str(args, "title")?,
                req_str(args, "body")?,
                opt_str(args, "folder")?.unwrap_or(""),
                &tags,
            )?;
            finish_mutation(store, name, args, "lyceum", "draft", draft.id, &draft)
        }
        "list_books" => finish_read(&store.list_books()?),
        "list_book_notes" => finish_read(&store.list_book_notes(req_i64(args, "book_id")?)?),
        "list_book_highlights" => {
            finish_read(&store.list_book_highlights(req_i64(args, "book_id")?)?)
        }
        "search_library" => finish_read(&store.search_library(req_str(args, "query")?)?),
        "add_book_note" => {
            let note = store.add_book_note(
                req_i64(args, "book_id")?,
                req_str(args, "content")?,
                req_str(args, "location")?,
            )?;
            finish_mutation(store, name, args, "library", "book_note", note.book_id, &note)
        }
        "update_book_note" => {
            let note = store.update_book_note(
                req_i64(args, "id")?,
                req_str(args, "content")?,
                req_str(args, "location")?,
            )?;
            finish_mutation(store, name, args, "library", "book_note", note.book_id, &note)
        }
        "add_book_highlight" => {
            let mark = store.add_book_highlight(
                req_i64(args, "book_id")?,
                req_str(args, "text")?,
                req_str(args, "location")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "library",
                "book_highlight",
                mark.book_id,
                &mark,
            )
        }
        "update_book_highlight" => {
            let mark = store.update_book_highlight(
                req_i64(args, "id")?,
                req_str(args, "text")?,
                req_str(args, "location")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "library",
                "book_highlight",
                mark.book_id,
                &mark,
            )
        }
        other => Err(format!("Unknown tool {other}.")),
    }
}

fn finish_read(value: &impl Serialize) -> Result<(WriteDone, Option<String>), String> {
    Ok((
        WriteDone {
            text: to_text(value)?,
            change: None,
        },
        None,
    ))
}

fn finish_mutation(
    store: &Store,
    tool: &str,
    args: &Value,
    domain: &str,
    kind: &str,
    id: i64,
    value: &impl Serialize,
) -> Result<(WriteDone, Option<String>), String> {
    Ok((
        WriteDone {
            text: to_text(value)?,
            change: Some(StoreChange {
                domain: domain.to_string(),
                action: tool.to_string(),
                ids: vec![id],
                updated_at: stamp(store, kind, id),
            }),
        },
        Some(args_json(args)),
    ))
}

fn finish_multi_mutation(
    store: &Store,
    tool: &str,
    audit_summary_json: &str,
    domain: &str,
    kind: &str,
    ids: Vec<i64>,
    value: &impl Serialize,
) -> Result<(WriteDone, Option<String>), String> {
    let updated_at = ids
        .first()
        .map(|id| stamp(store, kind, *id))
        .unwrap_or_default();
    Ok((
        WriteDone {
            text: to_text(value)?,
            change: Some(StoreChange {
                domain: domain.to_string(),
                action: tool.to_string(),
                ids,
                updated_at,
            }),
        },
        Some(audit_summary_json.to_string()),
    ))
}

pub(crate) fn prepare_confirm(store: &Store, name: &str, args: &Value) -> Result<ProposalDraft, String> {
    match name {
        "delete_board" => {
            let id = req_i64(args, "id")?;
            let board = store
                .list_boards()?
                .into_iter()
                .find(|board| board.id == id)
                .ok_or_else(|| format!("No board with id {id}"))?;
            guarded(
                store,
                name,
                args,
                "boards",
                "board",
                id,
                format!("Delete board \"{}\".", board.name),
            )
        }
        "delete_board_group" => {
            let id = req_i64(args, "id")?;
            let groups = store.list_board_groups()?;
            let group = groups
                .iter()
                .find(|group| group.id == id)
                .ok_or_else(|| format!("No group with id {id}"))?;
            let home = groups
                .iter()
                .find(|group| group.name == "General")
                .or_else(|| groups.first());
            if home.is_some_and(|home| home.id == id) {
                return Err("General stays so boards have a home.".to_string());
            }
            guarded(
                store,
                name,
                args,
                "boards",
                "board_group",
                id,
                format!("Delete group \"{}\".", group.name),
            )
        }
        "delete_column" => {
            let id = req_i64(args, "id")?;
            let (column, columns) = find_column(store, id)?;
            let open = store.list_board_cards(column.board_id)?;
            let archived = store.list_archived_board_cards(column.board_id)?;
            if open
                .iter()
                .chain(archived.iter())
                .any(|card| card.column_id == id)
            {
                return Err("Move the cards off this column first.".to_string());
            }
            if columns.len() <= 1 {
                return Err("A board keeps at least one column.".to_string());
            }
            guarded(
                store,
                name,
                args,
                "boards",
                "column",
                id,
                format!("Delete column \"{}\".", column.name),
            )
        }
        "delete_board_card" => {
            let id = req_i64(args, "id")?;
            let card = store.board_card(id)?;
            if card.archived_at.is_none() {
                return Err("Archive a card before deleting it.".to_string());
            }
            guarded(
                store,
                name,
                args,
                "boards",
                "board_card",
                id,
                format!("Delete archived card \"{}\".", card.title),
            )
        }
        "delete_calendar_event" => {
            let id = req_i64(args, "id")?;
            let event = store
                .list_calendar_events()?
                .into_iter()
                .find(|event| event.id == id)
                .ok_or_else(|| format!("No calendar entry with id {id}"))?;
            guarded(
                store,
                name,
                args,
                "calendar",
                "calendar_event",
                id,
                format!("Delete calendar entry \"{}\".", event.text),
            )
        }
        "delete_room" => {
            let id = req_i64(args, "room_id")?;
            let room = store.room(id)?;
            guarded(
                store,
                name,
                args,
                "rooms",
                "room",
                id,
                format!("Delete room \"{}\".", room.name),
            )
        }
        "delete_agent" => {
            let id = req_i64(args, "agent_id")?;
            let agent = store
                .list_agents()?
                .into_iter()
                .find(|agent| agent.id == id)
                .ok_or_else(|| format!("No agent with id {id}"))?;
            guarded(
                store,
                name,
                args,
                "agents",
                "agent",
                id,
                format!("Delete agent \"{}\".", agent.name),
            )
        }
        "dispatch_diablo_calendar" => {
            let id = req_i64(args, "id")?;
            let card = store.board_card(id)?;
            store.diablo_calendar_request(id)?;
            guarded(
                store,
                name,
                args,
                "calendar",
                "board_card",
                id,
                format!("Send \"{}\" to Diablo's calendar.", card.title),
            )
        }
        "delete_draft" => {
            let id = req_i64(args, "id")?;
            let draft = store.get_draft(id)?;
            guarded(
                store,
                name,
                args,
                "lyceum",
                "draft",
                id,
                format!("Delete Lyceum draft \"{}\".", draft.title),
            )
        }
        "delete_book" => {
            let id = req_i64(args, "id")?;
            let book = store.get_book(id)?;
            guarded(
                store,
                name,
                args,
                "library",
                "book",
                id,
                format!("Delete Library book \"{}\" and its notes.", book.title),
            )
        }
        "delete_book_note" => {
            let id = req_i64(args, "id")?;
            guarded(
                store,
                name,
                args,
                "library",
                "book_note",
                id,
                format!("Delete Library note #{id}."),
            )
        }
        "delete_book_highlight" => {
            let id = req_i64(args, "id")?;
            guarded(
                store,
                name,
                args,
                "library",
                "book_highlight",
                id,
                format!("Delete Library highlight #{id}."),
            )
        }
        other => Err(format!("Unknown tool {other}.")),
    }
}

fn guarded(
    store: &Store,
    tool: &str,
    args: &Value,
    domain: &str,
    kind: &str,
    id: i64,
    summary: String,
) -> Result<ProposalDraft, String> {
    let guard = store.mcp_guard(focus_core::McpGuardTarget::from_name(kind)?, id)?;
    Ok(ProposalDraft {
        tool: tool.to_string(),
        summary,
        args_json: args_json(args),
        domain: domain.to_string(),
        kind: kind.to_string(),
        target_id: id,
        snapshot: VersionSnapshot::from(guard),
        actor: None,
    })
}

pub(crate) fn apply_delete_direct(store: &Store, proposal: &Proposal) -> Result<StoreChange, ConfirmFail> {
    recheck(store, proposal)?;
    let deleted = match proposal.tool.as_str() {
        "delete_board" => store.delete_board(proposal.target_id).map(|_| ()),
        "delete_board_group" => store.delete_board_group(proposal.target_id).map(|_| ()),
        "delete_column" => store.delete_column(proposal.target_id).map(|_| ()),
        "delete_board_card" => store.delete_board_card(proposal.target_id).map(|_| ()),
        "delete_calendar_event" => store.delete_calendar_event(proposal.target_id),
        "delete_room" => store.delete_room(proposal.target_id),
        "delete_agent" => store.delete_agent(proposal.target_id),
        "delete_draft" => store.delete_draft(proposal.target_id),
        "delete_book" => store.delete_book(proposal.target_id),
        "delete_book_note" => store.delete_book_note(proposal.target_id),
        "delete_book_highlight" => store.delete_book_highlight(proposal.target_id),
        other => Err(format!("Cannot approve {other}.")),
    };
    deleted.map_err(ConfirmFail::Message)?;
    audit(
        store,
        &proposal.tool,
        &proposal.args_json,
        "approved",
        proposal.actor.as_deref(),
    );
    Ok(StoreChange {
        domain: proposal.domain.clone(),
        action: proposal.tool.clone(),
        ids: vec![proposal.target_id],
        updated_at: proposal.snapshot.updated_at.clone(),
    })
}

pub(crate) fn recheck(store: &Store, proposal: &Proposal) -> Result<(), ConfirmFail> {
    let target =
        focus_core::McpGuardTarget::from_name(&proposal.kind).map_err(ConfirmFail::Message)?;
    let guard = match store.mcp_guard(target, proposal.target_id) {
        Ok(guard) => guard,
        Err(err) if err.starts_with("No ") => return Err(ConfirmFail::Stale),
        Err(err) => return Err(ConfirmFail::Message(err)),
    };
    if snapshot_matches(&proposal.snapshot, &VersionSnapshot::from(guard)) {
        Ok(())
    } else {
        Err(ConfirmFail::Stale)
    }
}

fn find_column(
    store: &Store,
    id: i64,
) -> Result<(focus_core::BoardColumn, Vec<focus_core::BoardColumn>), String> {
    for board in store.list_boards()? {
        let columns = store.list_columns(board.id)?;
        if let Some(column) = columns.iter().find(|column| column.id == id) {
            return Ok((column.clone(), columns));
        }
    }
    Err(format!("No column with id {id}"))
}

pub(crate) fn stamp(store: &Store, kind: &str, id: i64) -> String {
    let Ok(target) = focus_core::McpGuardTarget::from_name(kind) else {
        return String::new();
    };
    match store.mcp_guard(target, id) {
        Ok(guard) if !guard.updated_at.is_empty() => guard.updated_at,
        Ok(guard) => guard.max_child_updated_at.unwrap_or_default(),
        Err(_) => String::new(),
    }
}

pub(crate) fn audit(
    store: &Store,
    tool: &str,
    args_json: &str,
    outcome: &str,
    actor: Option<&str>,
) {
    if let Err(err) = store.append_mcp_audit_with_actor(tool, args_json, outcome, actor) {
        eprintln!("MCP audit failed for {tool}: {err}");
    }
}

fn args_json(args: &Value) -> String {
    serde_json::to_string(args).unwrap_or_else(|_| "{}".to_string())
}

pub(crate) fn to_text(value: &impl Serialize) -> Result<String, String> {
    serde_json::to_string(value).map_err(|err| err.to_string())
}

fn object<'a>(args: &'a Value) -> Result<&'a Map<String, Value>, String> {
    args.as_object()
        .ok_or_else(|| "Arguments must be an object.".to_string())
}

fn req_i64(args: &Value, key: &str) -> Result<i64, String> {
    object(args)?
        .get(key)
        .and_then(Value::as_i64)
        .ok_or_else(|| format!("{key} must be an integer."))
}

pub(crate) fn req_str<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    object(args)?
        .get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("{key} must be a string."))
}

fn req_bool(args: &Value, key: &str) -> Result<bool, String> {
    object(args)?
        .get(key)
        .and_then(Value::as_bool)
        .ok_or_else(|| format!("{key} must be a boolean."))
}

fn opt_i64(args: &Value, key: &str) -> Result<Option<i64>, String> {
    match object(args)?.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_i64()
            .map(Some)
            .ok_or_else(|| format!("{key} must be an integer.")),
    }
}

fn opt_str<'a>(args: &'a Value, key: &str) -> Result<Option<&'a str>, String> {
    match object(args)?.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) if text.trim().is_empty() => Ok(None),
        Some(Value::String(text)) => Ok(Some(text.as_str())),
        Some(_) => Err(format!("{key} must be a string.")),
    }
}

fn opt_bool(args: &Value, key: &str) -> Result<Option<bool>, String> {
    match object(args)?.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_bool()
            .map(Some)
            .ok_or_else(|| format!("{key} must be a boolean.")),
    }
}

fn opt_raw_str<'a>(args: &'a Value, key: &str) -> Result<Option<&'a str>, String> {
    match object(args)?.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) => Ok(Some(text.as_str())),
        Some(_) => Err(format!("{key} must be a string.")),
    }
}

fn req_i64_list(args: &Value, key: &str) -> Result<Vec<i64>, String> {
    match object(args)?.get(key) {
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| {
                item.as_i64()
                    .ok_or_else(|| format!("{key} entries must be integers."))
            })
            .collect(),
        _ => Err(format!("{key} must be an array of integers.")),
    }
}

fn req_str_list(args: &Value, key: &str) -> Result<Vec<String>, String> {
    match object(args)?.get(key) {
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| {
                item.as_str()
                    .map(str::to_string)
                    .ok_or_else(|| format!("{key} entries must be strings."))
            })
            .collect(),
        _ => Err(format!("{key} must be an array of strings.")),
    }
}

fn opt_str_list_opt(args: &Value, key: &str) -> Result<Option<Vec<String>>, String> {
    match object(args)?.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| {
                item.as_str()
                    .map(str::to_string)
                    .ok_or_else(|| format!("{key} entries must be strings."))
            })
            .collect::<Result<Vec<_>, _>>()
            .map(Some),
        Some(_) => Err(format!("{key} must be an array of strings.")),
    }
}

fn parse_mirrored_task(value: &Value) -> Result<focus_core::MirroredCardInput, String> {
    Ok(focus_core::MirroredCardInput {
        external_key: req_str(value, "external_key")?.to_string(),
        column_name: req_str(value, "column_name")?.to_string(),
        title: req_str(value, "title")?.to_string(),
        description: opt_raw_str(value, "description")?.map(str::to_string),
        assignees: opt_str_list_opt(value, "assignees")?,
        priority: opt_i64(value, "priority")?,
        agent_pulse: opt_raw_str(value, "agent_pulse")?.map(str::to_string),
        pulse_note: opt_raw_str(value, "pulse_note")?.map(str::to_string),
    })
}

fn opt_str_list(args: &Value, key: &str) -> Result<Vec<String>, String> {
    match object(args)?.get(key) {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(items)) => items
            .iter()
            .map(|item| {
                item.as_str()
                    .map(str::to_string)
                    .ok_or_else(|| format!("{key} entries must be strings."))
            })
            .collect(),
        Some(_) => Err(format!("{key} must be an array of strings.")),
    }
}

#[cfg(test)]
mod phase8_tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_store(label: &str) -> (Store, std::path::PathBuf) {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!(
            "valdorian-mcp-phase8-{label}-{}-{nanos}.db",
            std::process::id()
        ));
        let store = Store::open(&path).expect("open store");
        (store, path)
    }

    #[test]
    fn phase8_mcp_assignee_mirror_and_redacted_audit_tests() {
        let (store, path) = temp_store("dispatch");
        store.create_board_assignee("Me", Some("person")).expect("assignee");
        let board = store.list_boards().expect("boards").remove(0);
        let col = store.list_columns(board.id).expect("cols").remove(0);

        let roster_done = perform(&store, "list_assignees", &json!({}), None).expect("list_assignees");
        assert!(roster_done.text.contains("\"slug\":\"me\""));

        let added = perform(
            &store,
            "add_board_card_with_details",
            &json!({
                "board_id": board.id,
                "column_id": col.id,
                "title": "Secret Card Title",
                "description": "SUPER_SECRET_PROSE_BODY",
                "priority": 2,
                "assignees": ["me"]
            }),
            None,
        )
        .expect("add_board_card_with_details");
        let added_json: Value = serde_json::from_str(&added.text).expect("parse card");
        let card_id = added_json["id"].as_i64().expect("card_id");

        perform(
            &store,
            "add_board_card_assignee",
            &json!({"id": card_id, "assignee": "rimuru"}),
            None,
        )
        .expect("add assignee");

        let assigned = perform(
            &store,
            "list_assigned_cards",
            &json!({"assignee": "rimuru", "board_id": board.id}),
            None,
        )
        .expect("list_assigned_cards");
        assert!(assigned.text.contains("Secret Card Title"));

        perform(
            &store,
            "remove_board_card_assignee",
            &json!({"id": card_id, "assignee": "rimuru"}),
            None,
        )
        .expect("remove assignee");

        let upserted = perform(
            &store,
            "upsert_mirrored_card",
            &json!({
                "board_id": board.id,
                "external_source": "hermes",
                "external_key": "k-1",
                "column_name": col.name,
                "title": "Mirror Task",
                "description": "CONFIDENTIAL_DESCRIPTION_TEXT",
                "agent_pulse": "running",
                "pulse_note": "PRIVATE_PULSE_NOTE"
            }),
            None,
        )
        .expect("upsert_mirrored_card");
        assert!(upserted.change.is_some());

        // Empty tasks + archive_missing rejected.
        assert!(perform(
            &store,
            "sync_kanban_snapshot",
            &json!({
                "board_id": board.id,
                "external_source": "hermes",
                "tasks": [],
                "archive_missing": true
            }),
            None,
        )
        .is_err());

        // 51 tasks rejected.
        let too_many: Vec<Value> = (0..51)
            .map(|i| {
                json!({
                    "external_key": format!("k-{i}"),
                    "column_name": col.name,
                    "title": format!("T{i}")
                })
            })
            .collect();
        assert!(perform(
            &store,
            "sync_kanban_snapshot",
            &json!({
                "board_id": board.id,
                "external_source": "hermes",
                "tasks": too_many
            }),
            None,
        )
        .is_err());

        // Redacted audit log must never contain raw prose from description/title/pulse_note.
        let audits = store
            .append_mcp_audit("test_probe", "{}", "ok")
            .expect("audit");
        for entry in audits {
            assert!(!entry.args_json.contains("SUPER_SECRET_PROSE_BODY"));
            assert!(!entry.args_json.contains("CONFIDENTIAL_DESCRIPTION_TEXT"));
            assert!(!entry.args_json.contains("PRIVATE_PULSE_NOTE"));
        }

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn move_board_card_to_board_mcp_tool_transfers_and_logs_id_only_audit() {
        let path = std::env::temp_dir().join(format!(
            "valdorian-mcp-move-card-board-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");
        let board_a = store.list_boards().expect("boards").remove(0);
        let col_a = store.list_columns(board_a.id).expect("cols a").remove(0);
        let board_b = store.create_board("Destination").expect("board b");
        let col_b = store.list_columns(board_b.id).expect("cols b").remove(0);
        let card = store
            .add_board_card(board_a.id, col_a.id, "SECRET_TRANSFER_TITLE")
            .expect("card");

        let outcome = perform(
            &store,
            "move_board_card_to_board",
            &json!({
                "card_id": card.id,
                "target_board_id": board_b.id,
                "target_column_id": col_b.id
            }),
            None,
        )
        .expect("move_board_card_to_board");
        assert!(outcome.change.is_some());
        let moved = store.board_card(card.id).expect("moved card");
        assert_eq!(moved.board_id, board_b.id);
        assert_eq!(moved.column_id, col_b.id);

        let audits = store
            .append_mcp_audit("test_probe", "{}", "ok")
            .expect("audit");
        let entry = audits
            .iter()
            .find(|e| e.tool_name == "move_board_card_to_board")
            .expect("audit entry");
        assert!(!entry.args_json.contains("SECRET_TRANSFER_TITLE"));
        assert!(entry.args_json.contains(&format!("\"card_id\":{}", card.id)));
        assert!(entry
            .args_json
            .contains(&format!("\"target_board_id\":{}", board_b.id)));
        assert!(entry
            .args_json
            .contains(&format!("\"target_column_id\":{}", col_b.id)));

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn phase13_calendar_duration_and_reorder_focus_lines_mcp_tools_log_redacted_audits() {
        let path = std::env::temp_dir().join(format!(
            "valdorian-mcp-phase13-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");

        // Calendar add with duration + fail-closed validation
        assert!(perform(
            &store,
            "add_calendar_event",
            &json!({
                "day": "2026-12-12",
                "kind": "task",
                "text": "Invalid Duration Event",
                "at": "09:00",
                "duration_minutes": 1441
            }),
            None,
        )
        .is_err());

        let added = perform(
            &store,
            "add_calendar_event",
            &json!({
                "day": "2026-12-12",
                "kind": "task",
                "text": "PRIVATE_CALENDAR_SECRET_NOTE",
                "at": "09:30",
                "duration_minutes": 90
            }),
            None,
        )
        .expect("add_calendar_event");
        assert!(added.change.is_some());
        let created_ev: serde_json::Value =
            serde_json::from_str(&added.text).expect("parse created event");
        let ev_id = created_ev["id"].as_i64().expect("event id");
        assert_eq!(created_ev["duration_minutes"].as_i64(), Some(90));

        // Update duration and text
        let updated = perform(
            &store,
            "update_calendar_event",
            &json!({
                "id": ev_id,
                "text": "UPDATED_PRIVATE_CALENDAR_BODY",
                "at": "10:00",
                "duration_minutes": 120
            }),
            None,
        )
        .expect("update_calendar_event");
        assert!(updated.change.is_some());
        let updated_ev: serde_json::Value =
            serde_json::from_str(&updated.text).expect("parse updated event");
        assert_eq!(updated_ev["duration_minutes"].as_i64(), Some(120));

        // Focus reorder via MCP
        let f1 = store.add_focus_line("SECRET_FOCUS_LINE_ONE").expect("f1");
        let f2 = store.add_focus_line("SECRET_FOCUS_LINE_TWO").expect("f2");
        let f3 = store.add_focus_line("SECRET_FOCUS_LINE_THREE").expect("f3");

        assert!(perform(
            &store,
            "reorder_focus_lines",
            &json!({"ordered_ids": [f1.id, f1.id]}),
            None,
        )
        .is_err());

        let reordered = perform(
            &store,
            "reorder_focus_lines",
            &json!({"ordered_ids": [f1.id, f3.id, f2.id]}),
            None,
        )
        .expect("reorder_focus_lines");
        assert!(reordered.change.is_some());
        let ordered_ids: Vec<i64> = store
            .list_focus_lines()
            .expect("list focus")
            .into_iter()
            .map(|l| l.id)
            .collect();
        assert_eq!(ordered_ids, vec![f1.id, f3.id, f2.id]);

        // Verify metadata-only redacted audits (zero raw prose)
        let audits = store
            .append_mcp_audit("test_probe", "{}", "ok")
            .expect("audits");
        let add_audit = audits
            .iter()
            .find(|e| e.tool_name == "add_calendar_event")
            .expect("add_calendar_event audit");
        assert!(!add_audit.args_json.contains("PRIVATE_CALENDAR_SECRET_NOTE"));
        assert!(add_audit.args_json.contains(&format!("\"event_id\":{ev_id}")));
        assert!(add_audit.args_json.contains("\"duration_minutes\":90"));
        assert!(add_audit.args_json.contains("\"has_time\":true"));

        let upd_audit = audits
            .iter()
            .find(|e| e.tool_name == "update_calendar_event")
            .expect("update_calendar_event audit");
        assert!(!upd_audit.args_json.contains("UPDATED_PRIVATE_CALENDAR_BODY"));
        assert!(upd_audit.args_json.contains(&format!("\"event_id\":{ev_id}")));
        assert!(upd_audit.args_json.contains("\"duration_minutes\":120"));

        let reorder_audit = audits
            .iter()
            .find(|e| e.tool_name == "reorder_focus_lines")
            .expect("reorder_focus_lines audit");
        assert!(!reorder_audit.args_json.contains("SECRET_FOCUS_LINE"));
        assert_eq!(reorder_audit.args_json, "{\"count\":3}");

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn board_group_mcp_tools_create_rename_move_and_log_redacted_audits() {
        let path = std::env::temp_dir().join(format!(
            "valdorian-mcp-board-groups-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");
        let initial_board = store.list_boards().expect("boards").remove(0);

        let created = perform(
            &store,
            "create_board_group",
            &json!({ "name": "SECRET_ALPHA_GROUP" }),
            None,
        )
        .expect("create_board_group");
        assert!(created.change.is_some());
        let created_group: Value = serde_json::from_str(&created.text).expect("parse group");
        let group_id = created_group["id"].as_i64().expect("group_id");
        assert_eq!(created_group["name"].as_str(), Some("SECRET_ALPHA_GROUP"));

        let renamed = perform(
            &store,
            "rename_board_group",
            &json!({ "id": group_id, "name": "SECRET_BETA_GROUP" }),
            None,
        )
        .expect("rename_board_group");
        assert!(renamed.change.is_some());
        let renamed_group: Value = serde_json::from_str(&renamed.text).expect("parse renamed");
        assert_eq!(renamed_group["name"].as_str(), Some("SECRET_BETA_GROUP"));

        let moved_board = perform(
            &store,
            "move_board_to_group",
            &json!({ "board_id": initial_board.id, "group_id": group_id }),
            None,
        )
        .expect("move_board_to_group");
        assert!(moved_board.change.is_some());
        let boards_after = store.list_boards().expect("list boards");
        let moved_row = boards_after
            .iter()
            .find(|b| b.id == initial_board.id)
            .expect("board still exists");
        assert_eq!(moved_row.group_id, group_id);

        let moved_group = perform(
            &store,
            "move_board_group",
            &json!({ "id": group_id, "index": 0 }),
            None,
        )
        .expect("move_board_group");
        assert!(moved_group.change.is_some());
        let groups_after = store.list_board_groups().expect("list groups");
        assert_eq!(groups_after[0].id, group_id);

        // Verify metadata-only redacted audits (zero raw group names)
        let audits = store
            .append_mcp_audit("test_probe", "{}", "ok")
            .expect("audits");

        let create_audit = audits
            .iter()
            .find(|e| e.tool_name == "create_board_group")
            .expect("create_board_group audit");
        assert!(!create_audit.args_json.contains("SECRET_ALPHA_GROUP"));
        assert!(create_audit.args_json.contains(&format!("\"group_id\":{group_id}")));

        let rename_audit = audits
            .iter()
            .find(|e| e.tool_name == "rename_board_group")
            .expect("rename_board_group audit");
        assert!(!rename_audit.args_json.contains("SECRET_BETA_GROUP"));
        assert!(rename_audit.args_json.contains(&format!("\"group_id\":{group_id}")));

        let move_board_audit = audits
            .iter()
            .find(|e| e.tool_name == "move_board_to_group")
            .expect("move_board_to_group audit");
        assert!(move_board_audit
            .args_json
            .contains(&format!("\"board_id\":{}", initial_board.id)));
        assert!(move_board_audit
            .args_json
            .contains(&format!("\"group_id\":{group_id}")));
        assert!(move_board_audit.args_json.contains("\"index\":0"));

        let move_group_audit = audits
            .iter()
            .find(|e| e.tool_name == "move_board_group")
            .expect("move_board_group audit");
        assert!(move_group_audit
            .args_json
            .contains(&format!("\"group_id\":{group_id}")));
        assert!(move_group_audit.args_json.contains("\"index\":0"));

        let _ = std::fs::remove_file(&path);
    }
}
