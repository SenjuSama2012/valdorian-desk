use std::collections::HashMap;
use std::sync::OnceLock;

use focus_core::{
    Board, BoardCardPatch, BoardColumn, BookSummary, BulkAssigneeMode, BulkCardPatch,
    DuplicateBoardOptions, FieldPatch, LibrarySearchResult, MasteryItemInput, MasteryRating,
    OfflineOutboxItem, Store, is_valid_book_status, parse_rfc3339_utc,
};
use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::diagnostics::redact_secrets;
use crate::library_adler::{AudioBookmark, AudiobookTrack, BookAdlerState, BookArgument, BookTerm, BookXRay, FourQuestionsState, MarkMeta, ReadingSitting, ReturnPin};
use crate::net_guard::validate_public_http_url;
use crate::vaults::MountedVault;

use super::proposals::{ConfirmFail, Proposal, ProposalDraft, StoreChange, VersionSnapshot, snapshot_matches};
use super::trust::utc_now_iso;

/// Redacted Library book summary for MCP callers (physically omits OS `source_path`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct McpBookSummary {
    pub(crate) id: i64,
    pub(crate) title: String,
    pub(crate) author: String,
    pub(crate) status: String,
    pub(crate) note_count: i64,
    pub(crate) source_kind: String,
    pub(crate) source_url: String,
    pub(crate) updated_at: String,
}

impl From<BookSummary> for McpBookSummary {
    fn from(book: BookSummary) -> Self {
        Self {
            id: book.id,
            title: book.title,
            author: book.author,
            status: book.status,
            note_count: book.note_count,
            source_kind: book.source_kind,
            source_url: book.source_url,
            updated_at: book.updated_at,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct McpLibrarySearchResult {
    pub(crate) books: Vec<McpBookSummary>,
    pub(crate) notes: Vec<focus_core::BookNote>,
    pub(crate) highlights: Vec<focus_core::BookHighlight>,
}

impl From<LibrarySearchResult> for McpLibrarySearchResult {
    fn from(res: LibrarySearchResult) -> Self {
        Self {
            books: res.books.into_iter().map(McpBookSummary::from).collect(),
            notes: res.notes,
            highlights: res.highlights,
        }
    }
}

/// Redacted audiobook state for MCP callers (physically omits OS `source_path`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct McpAudiobookState {
    pub(crate) source_kind: String,
    pub(crate) tracks: Vec<AudiobookTrack>,
    pub(crate) track_index: usize,
    pub(crate) position_seconds: f64,
    pub(crate) playback_rate: f64,
    pub(crate) audio_bookmarks: Vec<AudioBookmark>,
}

/// Redacted Library Adler study state for MCP callers (`audiobook.source_path` stripped).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct McpBookAdlerState {
    pub(crate) pinned: bool,
    pub(crate) description: String,
    pub(crate) cover_data_url: String,
    pub(crate) adler_level: String,
    pub(crate) genre: String,
    pub(crate) pyramid_tier: String,
    pub(crate) last_location: String,
    pub(crate) progress_percent: f64,
    pub(crate) xray: BookXRay,
    pub(crate) four_questions: FourQuestionsState,
    pub(crate) terms: Vec<BookTerm>,
    pub(crate) arguments: Vec<BookArgument>,
    pub(crate) return_pins: Vec<ReturnPin>,
    pub(crate) sittings: Vec<ReadingSitting>,
    pub(crate) mark_metas: HashMap<String, MarkMeta>,
    pub(crate) audiobook: Option<McpAudiobookState>,
}

impl From<BookAdlerState> for McpBookAdlerState {
    fn from(state: BookAdlerState) -> Self {
        Self {
            pinned: state.pinned,
            description: state.description,
            cover_data_url: state.cover_data_url,
            adler_level: state.adler_level,
            genre: state.genre,
            pyramid_tier: state.pyramid_tier,
            last_location: state.last_location,
            progress_percent: state.progress_percent,
            xray: state.xray,
            four_questions: state.four_questions,
            terms: state.terms,
            arguments: state.arguments,
            return_pins: state.return_pins,
            sittings: state.sittings,
            mark_metas: state.mark_metas,
            audiobook: state.audiobook.map(|ab| McpAudiobookState {
                source_kind: ab.source_kind,
                tracks: ab.tracks,
                track_index: ab.track_index,
                position_seconds: ab.position_seconds,
                playback_rate: ab.playback_rate,
                audio_bookmarks: ab.audio_bookmarks,
            }),
        }
    }
}

/// Redacted offline outbox item for MCP callers (omits `gateway_origin`, scrubs & caps prose).
#[derive(Debug, Clone, Serialize)]
pub(crate) struct McpOfflineOutboxItem {
    pub(crate) id: i64,
    pub(crate) agent_id: i64,
    pub(crate) scope_kind: String,
    pub(crate) scope_id: Option<String>,
    pub(crate) prompt: String,
    pub(crate) created_at: String,
    pub(crate) status: String,
    pub(crate) last_error: Option<String>,
}

impl From<OfflineOutboxItem> for McpOfflineOutboxItem {
    fn from(item: OfflineOutboxItem) -> Self {
        Self {
            id: item.id,
            agent_id: item.agent_id,
            scope_kind: item.scope_kind,
            scope_id: item.scope_id,
            prompt: redact_and_cap(&item.prompt, 200),
            created_at: item.created_at,
            status: item.status,
            last_error: item.last_error.map(|err| redact_and_cap(&err, 240)),
        }
    }
}

/// Redacted mounted vault descriptor for MCP callers (omits OS `root_path`).
#[derive(Debug, Clone, Serialize)]
pub(crate) struct McpVaultSummary {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) read_only: bool,
}

impl From<MountedVault> for McpVaultSummary {
    fn from(vault: MountedVault) -> Self {
        Self {
            id: vault.id,
            name: vault.name,
            read_only: vault.read_only,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
struct McpBoardsStructureBoard {
    #[serde(flatten)]
    board: Board,
    columns: Vec<BoardColumn>,
    open_card_count: usize,
}

fn redact_and_cap(raw: &str, max_chars: usize) -> String {
    redact_secrets(raw).chars().take(max_chars).collect()
}

pub(crate) fn tool_annotations(name: &str, class: ToolClass) -> Value {
    match class {
        ToolClass::Read => json!({
            "readOnlyHint": true,
            "destructiveHint": false,
            "idempotentHint": true,
            "openWorldHint": false,
        }),
        ToolClass::Write => {
            let idempotent = name.starts_with("set_")
                || name.starts_with("rename_")
                || name.starts_with("update_")
                || name.starts_with("patch_")
                || name.starts_with("move_")
                || name.starts_with("restore_")
                || name.starts_with("dismiss_")
                || name.starts_with("upsert_")
                || name.starts_with("reorder_")
                || matches!(
                    name,
                    "save_focus_sitting"
                        | "save_book_adler_study"
                        | "add_board_card_assignee"
                        | "remove_board_card_assignee"
                        | "sync_kanban_snapshot"
                );
            json!({
                "readOnlyHint": false,
                "destructiveHint": false,
                "idempotentHint": idempotent,
                "openWorldHint": false,
            })
        }
        ToolClass::Confirm => json!({
            "readOnlyHint": false,
            "destructiveHint": true,
            "idempotentHint": false,
            "openWorldHint": name == "dispatch_diablo_calendar",
        }),
    }
}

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

fn schema_enum(description: &str, values: &[&str]) -> Value {
    json!({"type": "string", "enum": values, "description": description})
}

fn schema_opt_enum(description: &str, values: &[&str]) -> Value {
    let mut allowed: Vec<Value> = values.iter().map(|v| Value::String((*v).to_string())).collect();
    allowed.push(Value::Null);
    json!({"type": ["string", "null"], "enum": allowed, "description": description})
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
                ("cadence", schema_opt_enum("day, week, month, or null.", &["day", "week", "month"])),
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
                ("agent_pulse", schema_opt_enum("idle, running, blocked, needs_review, done, or null to clear.", &["idle", "running", "blocked", "needs_review", "done"])),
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
                                "agent_pulse": {"type": ["string", "null"], "enum": ["idle", "running", "blocked", "needs_review", "done", null]},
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
                ("at", schema_opt_str("Optional HH:MM start time, or null to clear.")),
                (
                    "duration_minutes",
                    schema_opt_int("Optional duration in minutes (1..=1440), or null to clear."),
                ),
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
            &[("card_id", schema_opt_int("Board card id, or null to unpin."))],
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
                ("folder", schema_opt_str("Optional folder name (null or empty clears when updating).")),
                (
                    "tags",
                    json!({"type": ["array", "null"], "items": {"type": "string"}, "description": "Optional tag list (null or [] clears when updating)."}),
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
                ("card_type", schema_enum("simple or advanced (never clears stored dates).", &["simple", "advanced"])),
                ("day", schema_opt_str("YYYY-MM-DD, or null to clear.")),
                ("at", schema_opt_str("HH:MM, or null to clear.")),
                ("cadence", schema_opt_enum("day, week, month, or null to clear.", &["day", "week", "month"])),
                ("priority", schema_opt_int("1 through 99, or null to clear.")),
                ("remind_minutes", schema_opt_int("Non-negative minutes before card, or null to clear.")),
                ("completed", schema_bool("True to complete (advances recurring dated cards).")),
                ("diablo_marked", schema_bool("True to queue for Hermes Calendar.")),
                ("forgejo_ref", schema_opt_str("owner/repo#number, or null to clear.")),
                ("column_id", schema_int("Destination column id on the same board.")),
                ("index", schema_opt_int("Open-card slot when moving columns, or null to append.")),
                ("assignees", json!({"type": "array", "items": {"type": "string"}, "description": "Replaces co-assignees (up to 5 normalized slugs)."})),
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
                            "priority": {"type": ["integer", "null"]},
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
                ("forgejo_ref", schema_opt_str("owner/repo#number, or null to clear.")),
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
                ("status", schema_opt_enum("reading, queued, finished, or reference.", &["reading", "queued", "finished", "reference"])),
                ("source_url", schema_opt_str("Optional public http/https URL, or null/empty to clear (unless source_kind is url).")),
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

pub(crate) struct WriteDone {
    pub(crate) text: String,
    pub(crate) change: Option<StoreChange>,
}

pub(crate) fn perform_read(store: &Store, name: &str, args: &Value) -> Result<String, String> {
    let (done, _) = perform_inner(store, name, args)?;
    Ok(done.text)
}

pub(crate) fn perform_write(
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

#[cfg(test)]
pub(crate) fn perform(
    store: &Store,
    name: &str,
    args: &Value,
    actor: Option<&str>,
) -> Result<WriteDone, String> {
    perform_write(store, name, args, actor)
}

fn validate_day_str(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.len() != 10 {
        return Err("Day must be YYYY-MM-DD.".to_string());
    }
    let _ = parse_rfc3339_utc(&format!("{trimmed}T00:00:00Z"))?;
    Ok(trimmed.to_string())
}

fn clamp_limit(raw: Option<i64>, default: i64, max: i64) -> usize {
    let value = match raw {
        Some(v) if v <= 0 => default,
        Some(v) => v.clamp(1, max),
        None => default,
    };
    value as usize
}

fn newest_chronological<T>(mut items: Vec<T>, limit: usize) -> Vec<T> {
    if items.len() > limit {
        let start = items.len() - limit;
        items.drain(..start);
    }
    items
}

fn filter_dated_cards(
    cards: Vec<focus_core::BoardCard>,
    from_day: Option<&str>,
    to_day: Option<&str>,
    limit: usize,
) -> Result<Vec<focus_core::BoardCard>, String> {
    let from_bound = match from_day {
        Some(raw) => Some(validate_day_str(raw)?),
        None => None,
    };
    let to_bound = match to_day {
        Some(raw) => Some(validate_day_str(raw)?),
        None => None,
    };
    let filtered = cards
        .into_iter()
        .filter(|card| {
            let Some(day) = card.card_date.as_deref() else {
                return false;
            };
            if let Some(ref f) = from_bound
                && day < f.as_str()
            {
                return false;
            }
            if let Some(ref t) = to_bound
                && day > t.as_str()
            {
                return false;
            }
            true
        })
        .take(limit)
        .collect();
    Ok(filtered)
}

fn patch_field_str_opt(args: &Value, key: &str) -> Result<FieldPatch<String>, String> {
    match object(args)?.get(key) {
        None => Ok(FieldPatch::Unchanged),
        Some(Value::Null) => Ok(FieldPatch::Clear),
        Some(Value::String(text)) if text.trim().is_empty() => Ok(FieldPatch::Clear),
        Some(Value::String(text)) => Ok(FieldPatch::Set(text.to_string())),
        Some(_) => Err(format!("{key} must be a string or null.")),
    }
}

fn patch_field_i64_opt(args: &Value, key: &str) -> Result<FieldPatch<i64>, String> {
    match object(args)?.get(key) {
        None => Ok(FieldPatch::Unchanged),
        Some(Value::Null) => Ok(FieldPatch::Clear),
        Some(value) => value
            .as_i64()
            .map(FieldPatch::Set)
            .ok_or_else(|| format!("{key} must be an integer or null.")),
    }
}

fn patch_field_str_list(args: &Value, key: &str) -> Result<FieldPatch<Vec<String>>, String> {
    match object(args)?.get(key) {
        None => Ok(FieldPatch::Unchanged),
        Some(Value::Null) => Ok(FieldPatch::Clear),
        Some(Value::Array(items)) => {
            let parsed = items
                .iter()
                .map(|item| {
                    item.as_str()
                        .map(str::to_string)
                        .ok_or_else(|| format!("{key} entries must be strings."))
                })
                .collect::<Result<Vec<_>, _>>()?;
            if parsed.is_empty() {
                Ok(FieldPatch::Clear)
            } else {
                Ok(FieldPatch::Set(parsed))
            }
        }
        Some(_) => Err(format!("{key} must be an array of strings or null.")),
    }
}

fn present_keys(map: &Map<String, Value>, exclude: &[&str]) -> Vec<String> {
    let mut keys: Vec<String> = map
        .keys()
        .filter(|k| !exclude.contains(&k.as_str()))
        .cloned()
        .collect();
    keys.sort();
    keys
}

const PATCH_BOARD_CARD_ALL_KEYS: &[&str] = &[
    "id",
    "title",
    "description",
    "card_type",
    "day",
    "at",
    "cadence",
    "priority",
    "remind_minutes",
    "completed",
    "diablo_marked",
    "forgejo_ref",
    "column_id",
    "index",
    "assignees",
];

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
        "dated_board_cards" => {
            let limit = clamp_limit(opt_i64(args, "limit")?, 200, 500);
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
        "list_calendar_events" => {
            let limit = opt_i64(args, "limit")?.unwrap_or(200);
            let events = store.list_calendar_events_range(
                opt_str(args, "from_day")?,
                opt_str(args, "to_day")?,
                limit,
            )?;
            finish_read(&events)
        }
        "list_agents" => finish_read(&store.list_agents()?),
        "agent_thread" => {
            let limit = clamp_limit(opt_i64(args, "limit")?, 100, 500);
            let lines = newest_chronological(store.agent_thread(req_i64(args, "agent_id")?)?, limit);
            finish_read(&lines)
        }
        "list_rooms" => finish_read(&store.list_rooms()?),
        "room" => finish_read(&store.room(req_i64(args, "id")?)?),
        "room_agent_ids" => finish_read(&store.room_agent_ids(req_i64(args, "room_id")?)?),
        "room_thread" => {
            let limit = clamp_limit(opt_i64(args, "limit")?, 100, 500);
            let lines = newest_chronological(store.room_thread(req_i64(args, "room_id")?)?, limit);
            finish_read(&lines)
        }
        "scoped_messages" => {
            let limit = clamp_limit(opt_i64(args, "limit")?, 100, 500);
            let lines = newest_chronological(store.scoped_messages(req_i64(args, "thread_id")?)?, limit);
            finish_read(&lines)
        }
        "desk_settings" => finish_read(&store.desk_settings()?),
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
            let board = store
                .list_boards()?
                .into_iter()
                .find(|b| b.id == board_id)
                .ok_or_else(|| format!("No board with id {board_id}"))?;
            let group = store
                .list_board_groups()?
                .into_iter()
                .find(|g| g.id == board.group_id);
            let columns = store.list_columns(board_id)?;
            let mut cards = store.list_board_cards(board_id)?;
            cards.truncate(500);
            let mut out = json!({
                "board": board,
                "group": group,
                "columns": columns,
                "cards": cards,
            });
            if include_archived {
                let mut archived = store.list_archived_board_cards(board_id)?;
                archived.truncate(200);
                out["archived_cards"] = serde_json::to_value(archived).map_err(|e| e.to_string())?;
            }
            finish_read(&out)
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
            let limit = opt_i64(args, "limit")?.unwrap_or(50);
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
            let description = match map.get("description") {
                None => None,
                Some(Value::Null) => Some(String::new()),
                Some(Value::String(s)) => Some(s.to_string()),
                Some(_) => return Err("description must be a string or null.".to_string()),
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
            let assignees = match map.get("assignees") {
                None => None,
                Some(Value::Array(items)) => Some(
                    items
                        .iter()
                        .map(|item| {
                            item.as_str()
                                .map(str::to_string)
                                .ok_or_else(|| "assignees entries must be strings.".to_string())
                        })
                        .collect::<Result<Vec<_>, _>>()?,
                ),
                Some(_) => return Err("assignees must be an array of strings.".to_string()),
            };
            let patch = BoardCardPatch {
                title,
                description,
                card_type,
                card_date: patch_field_str_opt(args, "day")?,
                at_time: patch_field_str_opt(args, "at")?,
                cadence: patch_field_str_opt(args, "cadence")?,
                priority: patch_field_i64_opt(args, "priority")?,
                remind_minutes: patch_field_i64_opt(args, "remind_minutes")?,
                completed,
                diablo_marked,
                forgejo_ref: patch_field_str_opt(args, "forgejo_ref")?,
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
            let patch_val = object(args)?
                .get("patch")
                .cloned()
                .ok_or_else(|| "patch object is required.".to_string())?;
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
            let forgejo_ref = opt_str(args, "forgejo_ref")?;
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
            let assignee = opt_str(args, "assignee")?;
            let card = store.place_board_card(id, column_id, index, assignee)?;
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
            let day = opt_str(args, "day")?;
            let card = store.set_board_card_date(id, day)?;
            let summary = json!({ "card_id": card.id, "has_date": day.is_some() }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "set_board_card_time" => {
            let id = req_i64(args, "id")?;
            let at = opt_str(args, "at")?;
            let card = store.set_board_card_time(id, at)?;
            let summary = json!({ "card_id": card.id, "has_time": at.is_some() }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "set_board_card_description" => {
            let id = req_i64(args, "id")?;
            let desc = req_str(args, "description")?;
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
            let cadence = opt_str(args, "cadence")?;
            let card = store.set_board_card_cadence(id, cadence)?;
            let summary = json!({ "card_id": card.id, "cadence": card.cadence }).to_string();
            finish_mutation(store, name, &summary, "boards", "board_card", card.id, &card)
        }
        "set_board_card_assignee" => {
            let id = req_i64(args, "id")?;
            let assignee = opt_str(args, "assignee")?;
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
            let priority = opt_i64(args, "priority")?;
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
            let minutes = opt_i64(args, "minutes")?;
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
            let id = req_i64(args, "id")?;
            let event = store.patch_calendar_event(
                id,
                opt_str(args, "day")?,
                opt_str(args, "text")?,
                patch_field_str_opt(args, "at")?,
                patch_field_i64_opt(args, "duration_minutes")?,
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
            let role = req_str(args, "role")?;
            let lines = store.append_room_message(
                room_id,
                role,
                req_str(args, "speaker")?,
                req_str(args, "content")?,
            )?;
            let summary = json!({ "room_id": room_id, "role": role }).to_string();
            finish_mutation(store, name, &summary, "rooms", "room", room_id, &lines)
        }
        "append_agent_message" => {
            let agent_id = req_i64(args, "agent_id")?;
            let role = req_str(args, "role")?;
            store.append_agent_message(agent_id, role, req_str(args, "content")?)?;
            let summary = json!({ "agent_id": agent_id, "role": role }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "agents",
                "agent",
                agent_id,
                &json!({"ok": true}),
            )
        }
        "open_scoped_thread" => {
            let scope_type = req_str(args, "scope_type")?;
            let agent_id = req_i64(args, "agent_id")?;
            let thread = store.open_scoped_thread(
                scope_type,
                req_str(args, "scope_id")?,
                agent_id,
            )?;
            let summary = json!({
                "thread_id": thread.id,
                "scope_type": scope_type,
                "agent_id": agent_id,
            })
            .to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "scoped",
                "scoped_thread",
                thread.id,
                &thread,
            )
        }
        "append_scoped_message" => {
            let thread_id = req_i64(args, "thread_id")?;
            let role = req_str(args, "role")?;
            store.append_scoped_message(thread_id, role, req_str(args, "content")?)?;
            let summary = json!({ "thread_id": thread_id, "role": role }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "scoped",
                "scoped_thread",
                thread_id,
                &json!({"ok": true}),
            )
        }
        "create_room" => {
            let room = store.create_room(
                req_str(args, "name")?,
                opt_str(args, "description")?.unwrap_or(""),
            )?;
            let summary = json!({ "room_id": room.id }).to_string();
            finish_mutation(store, name, &summary, "rooms", "room", room.id, &room)
        }
        "rename_room" => {
            let room = store.rename_room(req_i64(args, "room_id")?, req_str(args, "name")?)?;
            let summary = json!({ "room_id": room.id }).to_string();
            finish_mutation(store, name, &summary, "rooms", "room", room.id, &room)
        }
        "list_room_seats" => {
            let mut seats = store.room_seats(req_i64(args, "room_id")?)?;
            seats.truncate(64);
            finish_read(&seats)
        }
        "add_room_agent" => {
            let room_id = req_i64(args, "room_id")?;
            let agent_id = req_i64(args, "agent_id")?;
            store.add_room_agent(room_id, agent_id)?;
            let summary = json!({ "room_id": room_id, "agent_id": agent_id }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "rooms",
                "room",
                room_id,
                &json!({"ok": true}),
            )
        }
        "remove_room_agent" => {
            let room_id = req_i64(args, "room_id")?;
            let agent_id = req_i64(args, "agent_id")?;
            store.remove_room_agent(room_id, agent_id)?;
            let summary = json!({ "room_id": room_id, "agent_id": agent_id }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "rooms",
                "room",
                room_id,
                &json!({"ok": true}),
            )
        }
        "reorder_room_agents" => {
            let room_id = req_i64(args, "room_id")?;
            let agent_ids = req_i64_list(args, "agent_ids")?;
            store.reorder_room_agents(room_id, &agent_ids)?;
            let summary = json!({ "room_id": room_id, "count": agent_ids.len() }).to_string();
            finish_mutation(
                store,
                name,
                &summary,
                "rooms",
                "room",
                room_id,
                &json!({"ok": true}),
            )
        }
        "get_scoped_thread" => finish_read(&store.scoped_thread(req_i64(args, "thread_id")?)?),
        "agent_telemetry_summary" => finish_read(&store.agent_telemetry_summary()?),
        "list_offline_outbox" => {
            let redacted: Vec<McpOfflineOutboxItem> = store
                .list_offline_outbox()?
                .into_iter()
                .map(McpOfflineOutboxItem::from)
                .collect();
            finish_read(&redacted)
        }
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
            let card_id = opt_i64(args, "card_id")?;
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
            let limit = clamp_limit(opt_i64(args, "limit")?, 100, 500);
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
        "get_draft" => finish_read(&store.get_draft(req_i64(args, "id")?)?),
        "save_draft" => {
            let folder_patch = patch_field_str_opt(args, "folder")?;
            let tags_patch = patch_field_str_list(args, "tags")?;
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
            let next_author = match map.get("author") {
                None => existing.author.as_str(),
                Some(Value::Null) => "",
                Some(Value::String(s)) => s.as_str(),
                Some(_) => return Err("author must be a string or null.".to_string()),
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
            let next_url: Option<&str> = match map.get("source_url") {
                None => None,
                Some(Value::Null) => {
                    if existing.source_kind == "url" {
                        return Err("Cannot clear source_url on a url-backed book.".to_string());
                    }
                    Some("")
                }
                Some(Value::String(raw)) if raw.trim().is_empty() => {
                    if existing.source_kind == "url" {
                        return Err("Cannot clear source_url on a url-backed book.".to_string());
                    }
                    Some("")
                }
                Some(Value::String(raw)) => {
                    let trimmed = raw.trim();
                    validate_public_http_url(trimmed)?;
                    Some(trimmed)
                }
                Some(_) => return Err("source_url must be a string or null.".to_string()),
            };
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
            let cap = clamp_limit(opt_i64(args, "limit")?, 100, 200) as i64;
            finish_read(&store.list_mastery_items(Some(cap))?)
        }
        "list_due_mastery_items" => {
            let now_raw = opt_str(args, "now_iso")?
                .map(str::to_string)
                .unwrap_or_else(utc_now_iso);
            let now_canonical = parse_rfc3339_utc(&now_raw)?.to_rfc3339();
            let cap = clamp_limit(opt_i64(args, "limit")?, 100, 200) as i64;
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
    audit_summary_json: &str,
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
        Some(audit_summary_json.to_string()),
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
            let summary_json = json!({ "board_id": id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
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
            let summary_json = json!({ "group_id": id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
                "boards",
                "board_group",
                id,
                format!("Delete group \"{}\".", group.name),
            )
        }
        "delete_board_template" => {
            let id = req_i64(args, "id")?;
            let template = store
                .list_board_templates()?
                .into_iter()
                .find(|t| t.id == id)
                .ok_or_else(|| format!("No board template with id {id}"))?;
            let summary_json = json!({ "template_id": id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
                "boards",
                "board_template",
                id,
                format!("Delete board template \"{}\".", template.name),
            )
        }
        "delete_board_assignee" => {
            let id = req_i64(args, "id")?;
            let assignee = store
                .list_board_assignees()?
                .into_iter()
                .find(|a| a.id == id)
                .ok_or_else(|| format!("No board assignee with id {id}"))?;
            let summary_json = json!({ "assignee_id": id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
                "boards",
                "board_assignee",
                id,
                format!("Delete custom assignee \"{}\".", assignee.display_name),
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
            let summary_json = json!({ "column_id": id, "board_id": column.board_id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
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
            let summary_json = json!({ "card_id": id, "board_id": card.board_id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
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
            let summary_json = json!({ "event_id": id, "day": event.day }).to_string();
            guarded(
                store,
                name,
                &summary_json,
                "calendar",
                "calendar_event",
                id,
                format!("Delete calendar entry \"{}\".", event.text),
            )
        }
        "delete_room" => {
            let id = req_i64(args, "room_id")?;
            let room = store.room(id)?;
            let summary_json = json!({ "room_id": id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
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
            let summary_json = json!({ "agent_id": id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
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
            let summary_json = json!({ "card_id": id, "board_id": card.board_id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
                "calendar",
                "board_card",
                id,
                format!("Send \"{}\" to Hermes Calendar.", card.title),
            )
        }
        "delete_focus_line" => {
            let id = req_i64(args, "id")?;
            let _ = store
                .list_focus_lines()?
                .into_iter()
                .find(|line| line.id == id)
                .ok_or_else(|| format!("No focus line with id {id}"))?;
            let summary_json = json!({ "line_id": id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
                "focus",
                "focus_line",
                id,
                format!("Delete Focus line #{id}."),
            )
        }
        "delete_draft" => {
            let id = req_i64(args, "id")?;
            let draft = store.get_draft(id)?;
            let summary_json = json!({ "draft_id": id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
                "lyceum",
                "draft",
                id,
                format!("Delete Lyceum draft \"{}\".", draft.title),
            )
        }
        "delete_book" => {
            let id = req_i64(args, "id")?;
            let book = store.get_book(id)?;
            let summary_json = json!({ "book_id": id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
                "library",
                "book",
                id,
                format!("Delete Library book \"{}\" and its notes.", book.title),
            )
        }
        "delete_book_note" => {
            let id = req_i64(args, "id")?;
            let summary_json = json!({ "note_id": id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
                "library",
                "book_note",
                id,
                format!("Delete Library note #{id}."),
            )
        }
        "delete_book_highlight" => {
            let id = req_i64(args, "id")?;
            let summary_json = json!({ "highlight_id": id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
                "library",
                "book_highlight",
                id,
                format!("Delete Library highlight #{id}."),
            )
        }
        "delete_mastery_item" => {
            let id = req_i64(args, "id")?;
            let item = store
                .list_mastery_items(Some(2000))?
                .into_iter()
                .find(|m| m.id == id)
                .ok_or_else(|| format!("No mastery item with id {id}"))?;
            let summary_json = json!({ "mastery_item_id": id }).to_string();
            guarded(
                store,
                name,
                &summary_json,
                "mastery",
                "mastery_item",
                id,
                format!("Delete Mastery item \"{}\".", item.title),
            )
        }
        other => Err(format!("Unknown tool {other}.")),
    }
}

fn guarded(
    store: &Store,
    tool: &str,
    audit_summary_json: &str,
    domain: &str,
    kind: &str,
    id: i64,
    summary: String,
) -> Result<ProposalDraft, String> {
    let guard = store.mcp_guard(focus_core::McpGuardTarget::from_name(kind)?, id)?;
    Ok(ProposalDraft {
        tool: tool.to_string(),
        summary,
        args_json: audit_summary_json.to_string(),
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
        "delete_board_template" => store.delete_board_template(proposal.target_id).map(|_| ()),
        "delete_board_assignee" => store.delete_board_assignee(proposal.target_id).map(|_| ()),
        "delete_column" => store.delete_column(proposal.target_id).map(|_| ()),
        "delete_board_card" => store.delete_board_card(proposal.target_id).map(|_| ()),
        "delete_calendar_event" => store.delete_calendar_event(proposal.target_id),
        "delete_room" => store.delete_room(proposal.target_id),
        "delete_agent" => store.delete_agent(proposal.target_id),
        "delete_focus_line" => store.delete_focus_line(proposal.target_id),
        "delete_draft" => store.delete_draft(proposal.target_id),
        "delete_book" => store.delete_book(proposal.target_id),
        "delete_book_note" => store.delete_book_note(proposal.target_id),
        "delete_book_highlight" => store.delete_book_highlight(proposal.target_id),
        "delete_mastery_item" => store.delete_mastery_item(proposal.target_id).map(|_| ()),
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
    if let Err(err) = store.record_mcp_audit(tool, args_json, outcome, actor) {
        eprintln!("MCP audit failed for {tool}: {err}");
    }
}

pub(crate) fn to_text(value: &impl Serialize) -> Result<String, String> {
    serde_json::to_string(value).map_err(|err| err.to_string())
}

pub(crate) fn object<'a>(args: &'a Value) -> Result<&'a Map<String, Value>, String> {
    args.as_object()
        .ok_or_else(|| "Arguments must be an object.".to_string())
}

pub(crate) fn req_i64(args: &Value, key: &str) -> Result<i64, String> {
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

pub(crate) fn opt_i64(args: &Value, key: &str) -> Result<Option<i64>, String> {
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
