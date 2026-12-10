use std::sync::OnceLock;

use focus_core::Store;
use serde::Serialize;
use serde_json::{Map, Value, json};

use super::proposals::{ConfirmFail, Proposal, ProposalDraft, StoreChange, VersionSnapshot, snapshot_matches};

#[derive(Clone, Copy, PartialEq, Eq)]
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
            "Lists calendar notes and tasks.",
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
            "Moves a card to a column and an optional slot.",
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
            "place_board_card",
            "Moves a card and sets its assignee together. Null assignee clears it.",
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
                    schema_opt_str("default, frey, gabiru, or null."),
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
            "Sets the assignee to default, frey, gabiru, or empty.",
            ToolClass::Write,
            &[
                ("id", schema_int("Card id.")),
                (
                    "assignee",
                    schema_opt_str("default, frey, gabiru, or null."),
                ),
            ],
            &["id"],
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
            "Adds a calendar note or task.",
            ToolClass::Write,
            &[
                ("day", schema_str("YYYY-MM-DD.")),
                ("kind", schema_str("note or task.")),
                ("text", schema_str("Entry text.")),
                ("at", schema_opt_str("HH:MM, or null.")),
            ],
            &["day", "kind", "text"],
        ),
        spec(
            "update_calendar_event",
            "Updates a calendar note or task.",
            ToolClass::Write,
            &[
                ("id", schema_int("Event id.")),
                ("text", schema_str("Entry text.")),
                ("at", schema_opt_str("HH:MM, or null.")),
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
            "Lists Focus sheet lines in order.",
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

pub(crate) fn perform(store: &Store, name: &str, args: &Value) -> Result<WriteDone, String> {
    match name {
        "list_board_groups" => finish_read(&store.list_board_groups()?),
        "list_boards" => finish_read(&store.list_boards()?),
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
        "add_board_card" => {
            let card = store.add_board_card(
                req_i64(args, "board_id")?,
                req_i64(args, "column_id")?,
                req_str(args, "title")?,
            )?;
            finish_mutation(store, name, args, "boards", "board_card", card.id, &card)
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
            let event = store.add_calendar_event(
                req_str(args, "day")?,
                req_str(args, "kind")?,
                req_str(args, "text")?,
                opt_str(args, "at")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "calendar",
                "calendar_event",
                event.id,
                &event,
            )
        }
        "update_calendar_event" => {
            let event = store.update_calendar_event(
                req_i64(args, "id")?,
                req_str(args, "text")?,
                opt_str(args, "at")?,
            )?;
            finish_mutation(
                store,
                name,
                args,
                "calendar",
                "calendar_event",
                event.id,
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

fn finish_read(value: &impl Serialize) -> Result<WriteDone, String> {
    Ok(WriteDone {
        text: to_text(value)?,
        change: None,
    })
}

fn finish_mutation(
    store: &Store,
    tool: &str,
    args: &Value,
    domain: &str,
    kind: &str,
    id: i64,
    value: &impl Serialize,
) -> Result<WriteDone, String> {
    audit(store, tool, &args_json(args), "ok");
    Ok(WriteDone {
        text: to_text(value)?,
        change: Some(StoreChange {
            domain: domain.to_string(),
            action: tool.to_string(),
            ids: vec![id],
            updated_at: stamp(store, kind, id),
        }),
    })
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
    audit(store, &proposal.tool, &proposal.args_json, "approved");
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

pub(crate) fn audit(store: &Store, tool: &str, args_json: &str, outcome: &str) {
    if let Err(err) = store.append_mcp_audit(tool, args_json, outcome) {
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
