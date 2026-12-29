mod agents;
mod auth;
mod boards;
mod calendar;
mod cards;
mod focus;
mod mastery;
mod onboarding;
mod outbox;
mod platform;
mod reader;
mod schema;
mod sync;
mod sync_codec;
mod writer;

pub use agents::{
    extract_profile_slug_from_url, normalize_agent_identity, parse_profile_endpoint_path,
};
pub use auth::{LocalAppLockRow, SyncAccountState, is_valid_idle_timeout};
pub use calendar::validate_calendar_duration;
pub use cards::{diablo_calendar_body, diablo_calendar_message, validate_forgejo_ref};
pub use mastery::{
    AgentTelemetryRow, FsrsReviewUpdate, MasteryItem, MasteryItemInput, MasteryRating,
    UtcTimestamp, compute_fsrs_review, parse_rfc3339_utc, validate_mastery_fields,
    validate_mastery_source_ref, validate_rfc3339_ts,
};
pub use onboarding::OnboardingStateRow;
pub use outbox::OfflineOutboxItem;
pub use reader::is_valid_book_status;
pub use sync::{
    ApplyOutcome, DecryptedRemoteDelta, OutboxDelta, SyncCursorState, SyncQuarantineRecord,
    clamp_remote_hlc, next_hlc,
};
pub use sync_codec::{
    BoardAssigneePayload, BoardTemplatePayload, EntityType, LyceumMarginaliaPayload,
    LyceumResearchItemPayload, LyceumSnippetPayload, LyceumVoiceProfilePayload,
    MasteryItemPayload, SyncCodec, SyncOp, SyncPayload, derive_conflict_sync_id,
    is_reserved_snippet_trigger, is_valid_source_url, is_valid_vault_doc_rel_path,
    validate_linked_doc_pair, validate_lyceum_marginalia_payload, validate_lyceum_research_payload,
    validate_lyceum_snippet_payload, validate_lyceum_voice_profile_payload,
    validate_research_item_url,
};

use std::path::Path;

use rusqlite::Connection;

/// A note the reader typed for one book, at a marker they chose.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct BookNote {
    pub id: i64,
    pub book_id: i64,
    pub content: String,
    pub location: String,
}

/// A highlight on one book. The location is a marker, not a tracked page.
/// `updated_at` stays off the serialized payload so the glass highlight shape does not change.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct BookHighlight {
    pub id: i64,
    pub book_id: i64,
    pub text: String,
    pub location: String,
    #[serde(skip_serializing)]
    pub updated_at: String,
}

/// One book, plus how many notes are attached to it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct BookSummary {
    pub id: i64,
    pub title: String,
    pub author: String,
    pub status: String,
    pub note_count: i64,
    pub source_kind: String,
    pub source_path: String,
    pub source_url: String,
    pub updated_at: String,
}

/// Cross-entity Library search hits across books, notes, and highlights.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct LibrarySearchResult {
    pub books: Vec<BookSummary>,
    pub notes: Vec<BookNote>,
    pub highlights: Vec<BookHighlight>,
}

/// One Focus sheet line stored in SQLite.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct FocusLine {
    pub id: i64,
    pub text: String,
    pub done: bool,
    pub position: i64,
    pub created_at: String,
    pub updated_at: String,
}

/// The active Focus sitting note and optional pinned board card.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct FocusSitting {
    pub id: i64,
    pub body: String,
    pub pinned_card_id: Option<i64>,
    pub updated_at: String,
}

/// One persisted tool call inside a completed Turn Record.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct PersistedToolCall {
    pub id: String,
    pub name: String,
    pub status: String,
    pub summary: Option<String>,
    pub duration_ms: Option<i64>,
}

/// Optional Turn Record metadata saved alongside an assistant reply.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct TurnMetadata {
    pub reasoning: Option<String>,
    pub tool_calls: Vec<PersistedToolCall>,
    pub prompt_tokens: Option<i64>,
    pub completion_tokens: Option<i64>,
    pub elapsed_ms: Option<i64>,
    pub stopped: bool,
}

pub(crate) const MAX_REASONING_BYTES: usize = 256 * 1024;
pub(crate) const MAX_TOOL_CALLS: usize = 64;
pub(crate) const MAX_TOOL_SUMMARY_BYTES: usize = 4 * 1024;
pub(crate) const MAX_TOOL_CALLS_JSON_BYTES: usize = 64 * 1024;

pub(crate) fn validate_message_role(role: &str) -> Result<(), String> {
    match role {
        "user" | "assistant" | "system" => Ok(()),
        other => Err(format!("Invalid message role '{other}'.")),
    }
}

pub(crate) fn validate_message_content(
    role: &str,
    content: &str,
    meta: &TurnMetadata,
) -> Result<(), String> {
    if !content.trim().is_empty() {
        return Ok(());
    }
    let has_meta = meta
        .reasoning
        .as_deref()
        .is_some_and(|r| !r.trim().is_empty())
        || !meta.tool_calls.is_empty();
    if role == "assistant" && has_meta {
        return Ok(());
    }
    Err("Message content cannot be empty.".to_string())
}

pub(crate) fn truncate_utf8_bytes(input: &str, max_bytes: usize) -> String {
    if input.len() <= max_bytes {
        return input.to_string();
    }
    let mut end = max_bytes;
    while end > 0 && !input.is_char_boundary(end) {
        end -= 1;
    }
    input[..end].to_string()
}

pub(crate) fn normalize_turn_metadata(
    meta: &TurnMetadata,
) -> (Option<String>, Option<String>, Option<i64>, Option<i64>, Option<i64>, i64) {
    let reasoning = meta
        .reasoning
        .as_deref()
        .filter(|r| !r.trim().is_empty())
        .map(|r| truncate_utf8_bytes(r, MAX_REASONING_BYTES));

    let tool_calls_json = if meta.tool_calls.is_empty() {
        None
    } else {
        let mut calls: Vec<PersistedToolCall> = meta
            .tool_calls
            .iter()
            .take(MAX_TOOL_CALLS)
            .map(|c| {
                let status = match c.status.as_str() {
                    "running" | "ok" | "error" => c.status.clone(),
                    _ => "ok".to_string(),
                };
                PersistedToolCall {
                    id: truncate_utf8_bytes(&c.id, 128),
                    name: truncate_utf8_bytes(&c.name, 128),
                    status,
                    summary: c
                        .summary
                        .as_deref()
                        .map(|s| truncate_utf8_bytes(s, MAX_TOOL_SUMMARY_BYTES)),
                    duration_ms: c.duration_ms.filter(|d| *d >= 0),
                }
            })
            .collect();

        let mut serialized = serde_json::to_string(&calls).unwrap_or_else(|_| "[]".to_string());
        if serialized.len() > MAX_TOOL_CALLS_JSON_BYTES {
            for limit in [1024usize, 256, 64, 0] {
                for call in &mut calls {
                    call.summary = if limit == 0 {
                        None
                    } else {
                        call.summary.as_deref().map(|s| truncate_utf8_bytes(s, limit))
                    };
                }
                serialized = serde_json::to_string(&calls).unwrap_or_else(|_| "[]".to_string());
                if serialized.len() <= MAX_TOOL_CALLS_JSON_BYTES {
                    break;
                }
            }
            while serialized.len() > MAX_TOOL_CALLS_JSON_BYTES && !calls.is_empty() {
                calls.pop();
                serialized = serde_json::to_string(&calls).unwrap_or_else(|_| "[]".to_string());
            }
        }
        if calls.is_empty() {
            None
        } else {
            Some(serialized)
        }
    };

    let prompt_tokens = meta.prompt_tokens.filter(|v| *v >= 0);
    let completion_tokens = meta.completion_tokens.filter(|v| *v >= 0);
    let elapsed_ms = meta.elapsed_ms.filter(|v| *v >= 0);
    let stopped = if meta.stopped { 1 } else { 0 };
    (
        reasoning,
        tool_calls_json,
        prompt_tokens,
        completion_tokens,
        elapsed_ms,
        stopped,
    )
}

pub(crate) fn parse_tool_calls_json(raw: Option<String>) -> Vec<PersistedToolCall> {
    raw.and_then(|s| serde_json::from_str::<Vec<PersistedToolCall>>(&s).ok())
        .unwrap_or_default()
}

/// One stored line in an agent thread. Keyed by `agent_id` (`agents.id`).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct AgentMessage {
    pub id: i64,
    pub agent_id: i64,
    pub role: String,
    pub content: String,
    pub created_at: String,
    pub reasoning: Option<String>,
    pub tool_calls: Vec<PersistedToolCall>,
    pub prompt_tokens: Option<i64>,
    pub completion_tokens: Option<i64>,
    pub elapsed_ms: Option<i64>,
    pub stopped: bool,
}

/// A shared room. Messages belong to the room, not to one agent.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct RoomSummary {
    pub id: i64,
    pub name: String,
    pub description: String,
    pub created_at: String,
    pub updated_at: String,
}

/// A parent row in the board pane. Boards sit under one group.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct BoardGroup {
    pub id: i64,
    pub name: String,
    pub position: i64,
}

/// A named, ordered list of column titles used to seed a new board in one click.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct BoardTemplate {
    pub id: i64,
    pub name: String,
    pub columns: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

/// One named board. Cards and columns belong to it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Board {
    pub id: i64,
    pub name: String,
    pub group_id: i64,
    pub position: i64,
}

/// One column on a board. The name is whatever the user last wrote.
/// `accent` is `None` (neutral) or one of the 8 allowlisted semantic tokens in `BOARD_COLUMN_ACCENTS`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct BoardColumn {
    pub id: i64,
    pub board_id: i64,
    pub name: String,
    pub position: i64,
    pub accent: Option<String>,
}

/// A user-created custom board assignee (person or role) synced across devices.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct BoardAssignee {
    pub id: i64,
    pub slug: String,
    pub display_name: String,
    pub kind: String,
    pub created_at: String,
    pub updated_at: String,
}

/// Unified assignee roster item merging registered Hermes agents with custom assignees.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct AssigneeOption {
    pub slug: String,
    pub display_name: String,
    pub kind: String,
    pub agent_id: Option<i64>,
    pub custom_id: Option<i64>,
}

/// Tagged priority patch used by atomic card placement.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum PriorityPatch {
    Keep,
    Clear,
    Set { value: i64 },
}

/// Neighbor card priority shift applied atomically during priority drag-sync.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct PriorityShift {
    pub id: i64,
    pub priority: i64,
}

/// One external task item mirrored into a Valdorian Desk board from Hermes.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct MirroredCardInput {
    pub external_key: String,
    pub column_name: String,
    pub title: String,
    pub description: Option<String>,
    pub assignees: Option<Vec<String>>,
    pub priority: Option<i64>,
    pub agent_pulse: Option<String>,
    pub pulse_note: Option<String>,
}

/// Summary returned by `Store::sync_kanban_snapshot`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct SnapshotSyncResult {
    pub created: usize,
    pub updated: usize,
    pub archived: usize,
    pub board_id: i64,
    pub touched_card_ids: Vec<i64>,
}

/// Options controlling what `Store::duplicate_board` clones from the source board.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub struct DuplicateBoardOptions {
    pub include_active_cards: bool,
    pub include_card_assignees_and_dates: bool,
}

/// Mode for `BulkCardPatch::UpdateAssignees`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BulkAssigneeMode {
    Add,
    Replace,
    Clear,
}

/// Tri-state patch value distinguishing omitted fields (`Unchanged`),
/// explicit JSON `null` (`Clear`), and replacement values (`Set`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum FieldPatch<T> {
    #[default]
    Unchanged,
    Clear,
    Set(T),
}

/// Multi-field patch applied atomically by `Store::patch_board_card`.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct BoardCardPatch {
    pub title: Option<String>,
    pub description: Option<String>,
    pub card_type: Option<String>,
    pub card_date: FieldPatch<String>,
    pub at_time: FieldPatch<String>,
    pub cadence: FieldPatch<String>,
    pub priority: FieldPatch<i64>,
    pub remind_minutes: FieldPatch<i64>,
    pub completed: Option<bool>,
    pub diablo_marked: Option<bool>,
    pub forgejo_ref: FieldPatch<String>,
    pub column_id: Option<i64>,
    pub position: Option<i64>,
    pub assignees: Option<Vec<String>>,
}

/// Tagged bulk mutation applied atomically by `Store::bulk_update_board_cards`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum BulkCardPatch {
    MoveColumn {
        column_id: i64,
    },
    SetPriority {
        priority: Option<i64>,
    },
    UpdateAssignees {
        mode: BulkAssigneeMode,
        assignees: Vec<String>,
    },
    SetCompleted {
        completed: bool,
    },
    Archive,
}

/// Summary returned by `Store::bulk_update_board_cards`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct BulkCardUpdateResult {
    pub updated_count: usize,
    pub skipped_count: usize,
    pub cards: Vec<BoardCard>,
}

/// Runs a closure inside an explicit `BEGIN IMMEDIATE` SQLite transaction so
/// validation reads never perform deferred write upgrades bypassing `busy_timeout`.
pub(super) fn run_immediate_tx<T>(
    conn: &Connection,
    f: impl FnOnce() -> Result<T, String>,
) -> Result<T, String> {
    struct RollbackGuard<'a> {
        conn: &'a Connection,
        committed: bool,
    }
    impl Drop for RollbackGuard<'_> {
        fn drop(&mut self) {
            if !self.committed {
                let _ = self.conn.execute_batch("ROLLBACK");
            }
        }
    }

    conn.execute_batch("BEGIN IMMEDIATE")
        .map_err(|err| err.to_string())?;
    let mut guard = RollbackGuard {
        conn,
        committed: false,
    };
    let result = f()?;
    conn.execute_batch("COMMIT")
        .map_err(|err| err.to_string())?;
    guard.committed = true;
    Ok(result)
}

/// One kanban card. It sits on one column of one board.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct BoardCard {
    pub id: i64,
    pub column_id: i64,
    pub title: String,
    pub position: i64,
    pub card_date: Option<String>,
    pub at_time: Option<String>,
    pub description: Option<String>,
    pub card_type: String,
    pub board_id: i64,
    pub board_name: String,
    pub completed_at: Option<String>,
    pub archived_at: Option<String>,
    pub lane: String,
    pub diablo_marked_at: Option<String>,
    pub remind_minutes: Option<i64>,
    pub reminded_at: Option<String>,
    pub cadence: Option<String>,
    pub assignee: Option<String>,
    pub assignees: Vec<String>,
    pub priority: Option<i64>,
    pub external_source: Option<String>,
    pub external_key: Option<String>,
    pub agent_pulse: Option<String>,
    pub pulse_note: Option<String>,
    pub pulse_updated_at: Option<String>,
    pub forgejo_ref: Option<String>,
    pub linked_doc_kind: Option<String>,
    pub linked_doc_ref: Option<String>,
    pub linked_draft_id: Option<i64>,
}

/// Summary of an open board card bound to a Lyceum Draft or Vault note.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct LinkedBoardCardSummary {
    pub card_id: i64,
    pub board_id: i64,
    pub board_name: String,
    pub column_id: i64,
    pub column_name: String,
    pub title: String,
    pub card_date: Option<String>,
    pub completed_at: Option<String>,
    pub updated_at: String,
}

/// One Sources Basket entry attached to a Lyceum Draft or Vault note.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct LyceumResearchItem {
    pub id: i64,
    pub doc_kind: String,
    pub doc_ref: String,
    pub item_kind: String,
    pub title: String,
    pub url: Option<String>,
    pub excerpt: String,
    pub note: String,
    pub author: String,
    pub source_meta: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub struct LyceumResearchItemInput {
    pub doc_kind: String,
    pub doc_ref: String,
    pub item_kind: String,
    pub title: String,
    pub url: Option<String>,
    #[serde(default)]
    pub excerpt: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub source_meta: String,
}

/// Reusable editorial style guide attached to Lyceum AI turns.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct LyceumVoiceProfile {
    pub id: i64,
    pub name: String,
    pub audience: String,
    pub pov: String,
    pub cadence: String,
    pub banned_phrases: String,
    pub sample_excerpt: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub struct LyceumVoiceProfileInput {
    pub id: Option<i64>,
    pub name: String,
    #[serde(default)]
    pub audience: String,
    #[serde(default)]
    pub pov: String,
    #[serde(default)]
    pub cadence: String,
    #[serde(default)]
    pub banned_phrases: String,
    #[serde(default)]
    pub sample_excerpt: String,
}

/// User-defined `/` slash snippet or reusable Markdown macro.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct LyceumSnippet {
    pub id: i64,
    pub trigger: String,
    pub label: String,
    pub body: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub struct LyceumSnippetInput {
    pub id: Option<i64>,
    pub trigger: String,
    pub label: String,
    pub body: String,
}

/// Quote-anchored editorial margin note attached to a Draft or Vault note.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct LyceumMarginalia {
    pub id: i64,
    pub doc_kind: String,
    pub doc_ref: String,
    pub quote_text: String,
    pub prefix_context: String,
    pub suffix_context: String,
    pub body: String,
    pub resolved: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub struct LyceumMarginaliaInput {
    pub doc_kind: String,
    pub doc_ref: String,
    pub quote_text: String,
    #[serde(default)]
    pub prefix_context: String,
    #[serde(default)]
    pub suffix_context: String,
    pub body: String,
}

/// Partial update for an existing Marginalia row; `None` fields leave stored values unchanged.
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
pub struct LyceumMarginaliaUpdate {
    pub id: i64,
    pub body: Option<String>,
    pub resolved: Option<bool>,
}

struct CardSnapshot {
    column_id: i64,
    lane: String,
    title: String,
    position: i64,
    card_date: Option<String>,
    at_time: Option<String>,
    description: Option<String>,
    card_type: String,
    completed_at: Option<String>,
    archived_at: Option<String>,
    diablo_marked_at: Option<String>,
    remind_minutes: Option<i64>,
    reminded_at: Option<String>,
    cadence: Option<String>,
    assignee: Option<String>,
    assignees_json: Option<String>,
    priority: Option<i64>,
    forgejo_ref: Option<String>,
}

/// One turn in a card's Diablo thread. It is not Talk, and it is not another card's thread.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct CardDiabloLine {
    pub id: i64,
    pub card_id: i64,
    pub role: String,
    pub content: String,
}

/// One stored change to a card. The actor is the desk, because there is no user table.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct CardEvent {
    pub id: i64,
    pub card_id: i64,
    pub at: String,
    pub field: String,
    pub old_value: Option<String>,
    pub new_value: Option<String>,
    pub actor: String,
}

/// One conversation in Chat. Last talk is a thread here, not its own room.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ChatThread {
    pub id: i64,
    pub title: String,
    pub updated_at: String,
}

/// One stored line in a Chat thread.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ChatLine {
    pub id: i64,
    pub thread_id: i64,
    pub role: String,
    pub content: String,
}



/// A note or task kept on a calendar day. The board does not read these.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct CalendarEvent {
    pub id: i64,
    pub day: String,
    pub kind: String,
    pub text: String,
    pub at_time: Option<String>,
    pub duration_minutes: Option<i64>,
}



/// One saved draft. Pushing it onto a board does not read the board back.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Draft {
    pub id: i64,
    pub title: String,
    pub body: String,
    pub folder: String,
    pub tags: Vec<String>,
    pub updated_at: String,
}

/// Lightweight draft projection omitting the full prose body.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct DraftSummary {
    pub id: i64,
    pub title: String,
    pub folder: String,
    pub tags: Vec<String>,
    pub updated_at: String,
    pub word_count: usize,
    pub excerpt: String,
    pub review_date: Option<String>,
}

/// Composite board read shared by Desk MCP and the window UI.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct BoardSnapshot {
    pub board: Board,
    pub group: Option<BoardGroup>,
    pub columns: Vec<BoardColumn>,
    pub cards: Vec<BoardCard>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archived_cards: Option<Vec<BoardCard>>,
    pub cards_truncated: bool,
    pub archived_truncated: bool,
}

const MAX_FTS5_TOKENS: usize = 16;
const MAX_FTS5_BYTES: usize = 256;

/// Strict positive-allowlist FTS5 prefix query builder.
/// Splits on non-alphanumeric characters, keeps up to 16 tokens within 256 UTF-8 bytes,
/// and emits `"<token>"*` terms joined by spaces so FTS5 operators cannot inject syntax.
pub fn build_fts5_prefix_query(raw: &str) -> Option<String> {
    let mut tokens: Vec<String> = Vec::new();
    let mut used_bytes = 0usize;
    let mut current = String::new();
    for ch in raw.chars() {
        if ch.is_alphanumeric() {
            current.push(ch);
        } else if !current.is_empty() {
            if tokens.len() >= MAX_FTS5_TOKENS {
                current.clear();
                break;
            }
            let added = current.len() + 3 + usize::from(!tokens.is_empty());
            if used_bytes + added > MAX_FTS5_BYTES {
                current.clear();
                break;
            }
            used_bytes += added;
            tokens.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() && tokens.len() < MAX_FTS5_TOKENS {
        let added = current.len() + 3 + usize::from(!tokens.is_empty());
        if used_bytes + added <= MAX_FTS5_BYTES {
            tokens.push(current);
        }
    }
    if tokens.is_empty() {
        return None;
    }
    Some(
        tokens
            .into_iter()
            .map(|t| format!("\"{t}\"*"))
            .collect::<Vec<_>>()
            .join(" "),
    )
}

pub(crate) fn has_search_punctuation(raw: &str) -> bool {
    raw.chars()
        .any(|ch| !ch.is_alphanumeric() && !ch.is_whitespace())
}

pub(crate) fn escape_like_pattern(raw: &str) -> String {
    let escaped = raw
        .to_lowercase()
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

/// Validates a real Gregorian `YYYY-MM-DD` calendar date.
pub fn is_valid_calendar_date(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return false;
    }
    if !bytes[..4].iter().all(u8::is_ascii_digit)
        || !bytes[5..7].iter().all(u8::is_ascii_digit)
        || !bytes[8..10].iter().all(u8::is_ascii_digit)
    {
        return false;
    }
    let (Ok(year), Ok(month), Ok(day)) = (
        raw[..4].parse::<i32>(),
        raw[5..7].parse::<u32>(),
        raw[8..10].parse::<u32>(),
    ) else {
        return false;
    };
    if !(1..=12).contains(&month) || day == 0 {
        return false;
    }
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let max_day = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    day <= max_day
}

/// Splits strict byte-0 YAML frontmatter (`---\r?\n...\r?\n---`) from a Markdown body.
pub(crate) fn split_yaml_frontmatter(text: &str) -> (Option<&str>, &str) {
    let rest = if let Some(stripped) = text.strip_prefix("---\r\n") {
        stripped
    } else if let Some(stripped) = text.strip_prefix("---\n") {
        stripped
    } else {
        return (None, text);
    };
    let mut offset = 0usize;
    for line in rest.split_inclusive('\n') {
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed == "---" {
            let fm = &rest[..offset];
            let body = &rest[offset + line.len()..];
            return (Some(fm), body);
        }
        offset += line.len();
    }
    // Check final line without trailing newline
    let tail = &rest[offset..];
    if tail.trim_end_matches('\r') == "---" {
        return (Some(&rest[..offset]), "");
    }
    (None, text)
}

/// Extracts and calendar-validates `reviewDate: YYYY-MM-DD` from strict byte-0 YAML frontmatter.
pub fn extract_frontmatter_review_date(text: &str) -> Option<String> {
    let (Some(fm), _) = split_yaml_frontmatter(text) else {
        return None;
    };
    for line in fm.lines() {
        let trimmed = line.trim();
        let Some(value) = trimmed.strip_prefix("reviewDate:") else {
            continue;
        };
        let candidate = value.trim().trim_matches(['"', '\'']);
        if candidate.len() >= 10 {
            let date_part = &candidate[..10];
            if (candidate.len() == 10
                || candidate
                    .as_bytes()
                    .get(10)
                    .is_some_and(|b| *b == b' ' || *b == b'\t' || *b == b'T'))
                && is_valid_calendar_date(date_part)
            {
                return Some(date_part.to_string());
            }
        }
    }
    None
}

/// One seated agent in a room, in position order when listed.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct RoomSeat {
    pub room_id: i64,
    pub agent_id: i64,
    pub position: i64,
    pub hermes_session_id: Option<String>,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
}

/// One line stored on a room. Broadcast to members is separate.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct RoomMessage {
    pub id: i64,
    pub room_id: i64,
    pub role: String,
    pub speaker: String,
    pub content: String,
    pub created_at: String,
    pub reasoning: Option<String>,
    pub tool_calls: Vec<PersistedToolCall>,
    pub prompt_tokens: Option<i64>,
    pub completion_tokens: Option<i64>,
    pub elapsed_ms: Option<i64>,
    pub stopped: bool,
}

/// Desk agent row, including the Hermes API base for that room.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct AgentSummary {
    pub id: i64,
    pub name: String,
    pub role: String,
    pub endpoint: Option<String>,
    pub port: Option<i64>,
    pub model: Option<String>,
    pub profile: Option<String>,
    pub env_path: Option<String>,
    pub last_active: Option<String>,
    pub hermes_session_id: Option<String>,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub reasoning_effort: Option<String>,
    pub position: i64,
}

/// MCP listener settings stored on the desk.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct DeskSettings {
    pub mcp_port: i64,
    pub netbird_bind_ip: Option<String>,
}

/// One drawer thread for a scope and one agent.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ScopedThread {
    pub id: i64,
    pub scope_type: String,
    pub scope_id: String,
    pub agent_id: i64,
    pub hermes_session_id: Option<String>,
    pub model: Option<String>,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub updated_at: String,
}

/// One append-only MCP audit row.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct McpAuditEntry {
    pub id: i64,
    pub tool_name: String,
    pub args_json: String,
    pub outcome: String,
    pub created_at: String,
    pub actor: Option<String>,
}

/// Version of one row captured before a confirm-gated MCP delete.
/// Container targets also record how many children they have and the newest child stamp.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct McpGuard {
    pub updated_at: String,
    pub child_count: i64,
    pub max_child_updated_at: Option<String>,
}

/// The row a confirm-gated MCP delete snapshots. Callers pass this instead of a label string.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum McpGuardTarget {
    Board,
    BoardGroup,
    BoardTemplate,
    BoardAssignee,
    Column,
    BoardCard,
    CalendarEvent,
    FocusLine,
    FocusSitting,
    MasteryItem,
    Room,
    Agent,
    ScopedThread,
    Draft,
    Book,
    BookNote,
    BookHighlight,
}

impl McpGuardTarget {
    pub fn from_name(name: &str) -> Result<Self, String> {
        match name {
            "board" => Ok(Self::Board),
            "board_group" => Ok(Self::BoardGroup),
            "board_template" => Ok(Self::BoardTemplate),
            "board_assignee" => Ok(Self::BoardAssignee),
            "column" => Ok(Self::Column),
            "board_card" => Ok(Self::BoardCard),
            "calendar_event" => Ok(Self::CalendarEvent),
            "focus_line" => Ok(Self::FocusLine),
            "focus_sitting" => Ok(Self::FocusSitting),
            "mastery_item" => Ok(Self::MasteryItem),
            "room" => Ok(Self::Room),
            "agent" => Ok(Self::Agent),
            "scoped_thread" => Ok(Self::ScopedThread),
            "draft" => Ok(Self::Draft),
            "book" => Ok(Self::Book),
            "book_note" => Ok(Self::BookNote),
            "book_highlight" => Ok(Self::BookHighlight),
            other => Err(format!("Unknown guard target '{other}'.")),
        }
    }
}

/// One line on a drawer thread, oldest first when listed.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ScopedMessage {
    pub id: i64,
    pub thread_id: i64,
    pub role: String,
    pub content: String,
    pub created_at: String,
    pub reasoning: Option<String>,
    pub tool_calls: Vec<PersistedToolCall>,
    pub prompt_tokens: Option<i64>,
    pub completion_tokens: Option<i64>,
    pub elapsed_ms: Option<i64>,
    pub stopped: bool,
}

/// SQLite handle for the desk.
pub struct Store {
    conn: Connection,
}


pub const DEFAULT_MAINRIG_BASE: &str = "http://127.0.0.1:8642";
pub const DEFAULT_AKANE_BASE: &str = "http://127.0.0.1:8642";
pub const DEFAULT_OPTIPLEX_BASE: &str = "http://127.0.0.1:8642";


impl Store {
    /// Open or create the database, migrate, and seed when the desk is empty.
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }

        let conn = Connection::open(path).map_err(|err| err.to_string())?;
        conn.pragma_update(None, "foreign_keys", "ON")
            .map_err(|err| err.to_string())?;
        conn.pragma_update(None, "journal_mode", "WAL")
            .map_err(|err| err.to_string())?;
        conn.pragma_update(None, "synchronous", "NORMAL")
            .map_err(|err| err.to_string())?;
        conn.pragma_update(None, "busy_timeout", 5000_i64)
            .map_err(|err| err.to_string())?;

        let store = Self { conn };
        store.migrate()?;
        store.seed_if_empty()?;
        Ok(store)
    }

    /// Open an existing WAL SQLite database strictly read-only (`PRAGMA query_only = ON`).
    /// Performs zero migrations or schema writes.
    pub fn open_readonly(path: &Path) -> Result<Self, String> {
        let flags = rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY
            | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX;
        let conn = Connection::open_with_flags(path, flags)
            .map_err(|_| "Could not open read-only workspace database.".to_string())?;
        conn.pragma_update(None, "query_only", "ON")
            .map_err(|_| "Could not enable read-only database guard.".to_string())?;
        conn.pragma_update(None, "foreign_keys", "ON")
            .map_err(|_| "Could not configure read-only foreign key guard.".to_string())?;
        conn.pragma_update(None, "busy_timeout", 5000_i64)
            .map_err(|_| "Could not configure read-only busy timeout.".to_string())?;
        Ok(Self { conn })
    }

}

#[cfg(test)]
mod tests {
    use super::{McpGuardTarget, Store};

    fn seed_fixture_agents(store: &Store) {
        let _ = store.insert_agent(
            "Constantine Valdor",
            "main agent",
            Some("http://127.0.0.1:8642/v1"),
            Some(8642),
            None,
            None,
            None,
        );
        let _ = store.insert_agent(
            "Chat",
            "One-on-one conversation",
            Some("http://127.0.0.1:8642/v1"),
            Some(8642),
            None,
            None,
            None,
        );
        let _ = store.insert_agent(
            "Diablo",
            "calendar",
            Some("http://127.0.0.1:8642/v1"),
            Some(8642),
            None,
            Some("diablo"),
            Some("peers/optiplex.env"),
        );
        let _ = store.insert_agent(
            "Frey",
            "agent",
            Some("http://127.0.0.1:8642/p/frey/v1"),
            Some(8642),
            None,
            Some("frey"),
            Some("profiles/frey/.env"),
        );
        let _ = store.insert_agent(
            "Code",
            "Code view",
            Some("http://127.0.0.1:8642/p/gabiru/v1"),
            Some(8642),
            None,
            Some("gabiru"),
            None,
        );
    }

    #[test]
    fn fresh_database_seeds_sample_book_and_zero_placeholder_agents() {
        let path = std::env::temp_dir().join(format!("focus-schema-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);

        let store = Store::open(&path).expect("open");
        let books = store.list_books().expect("list books");
        let agents = store.list_agents().expect("list agents");

        assert!(books.is_empty(), "fresh DB must start with zero seeded sample books");
        assert!(agents.is_empty(), "fresh DB must start with zero placeholder agents");

        let added = store
            .insert_agent(
                "Diablo",
                "calendar",
                Some("http://127.0.0.1:8642/v1"),
                Some(8642),
                None,
                Some("diablo"),
                Some("peers/optiplex.env"),
            )
            .expect("insert");
        store.delete_agent(added.id).expect("delete last agent");
        drop(store);

        let reopened = Store::open(&path).expect("reopen");
        let after_reopen = reopened.list_agents().expect("list after reopen");
        let _ = std::fs::remove_file(&path);
        assert!(after_reopen.is_empty(), "reopen must not resurrect placeholder agents");
    }

    #[test]
    fn migration_adds_diablo_and_frey_when_agents_already_exist() {
        let path = std::env::temp_dir().join(format!("focus-v28-agents-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let conn = rusqlite::Connection::open(&path).expect("fixture");
            conn.execute_batch(
                "CREATE TABLE agents (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    role TEXT NOT NULL,
                    endpoint TEXT,
                    port INTEGER,
                    model TEXT,
                    profile TEXT,
                    env_path TEXT,
                    last_active TEXT
                );
                INSERT INTO agents (name, role, endpoint, port, model, profile, last_active)
                VALUES ('OptiPlex', 'main agent', 'http://127.0.0.1:8642/v1', 8642, 'hermes-agent', NULL, NULL);
                PRAGMA user_version = 27;",
            )
            .expect("fixture schema");
        }

        let store = Store::open(&path).expect("open");
        let agents = store.list_agents().expect("agents");
        let _ = std::fs::remove_file(&path);

        assert!(agents.iter().any(|agent| agent.name == "OptiPlex"));
        assert_eq!(agents.iter().filter(|agent| agent.name == "Diablo").count(), 1);
        assert_eq!(agents.iter().filter(|agent| agent.name == "Frey").count(), 1);
        let diablo = agents.iter().find(|agent| agent.name == "Diablo").expect("diablo");
        assert_eq!(diablo.role, "calendar");
        assert_eq!(
            diablo.endpoint.as_deref(),
            Some("http://127.0.0.1:8642/v1")
        );
        assert_eq!(diablo.port, Some(8642));
        assert_eq!(diablo.profile.as_deref(), Some("diablo"));
        assert_eq!(diablo.env_path.as_deref(), Some("peers/optiplex.env"));
        let frey = agents.iter().find(|agent| agent.name == "Frey").expect("frey");
        assert_eq!(frey.role, "agent");
        assert_eq!(
            frey.endpoint.as_deref(),
            Some("http://127.0.0.1:8642/p/frey/v1")
        );
        assert_eq!(frey.port, Some(8642));
        assert_eq!(frey.profile.as_deref(), Some("frey"));
        assert_eq!(frey.env_path.as_deref(), Some("profiles/frey/.env"));
        let optiplex = agents
            .iter()
            .find(|agent| agent.name == "OptiPlex")
            .expect("optiplex");
        assert_eq!(optiplex.role, "main agent");
        assert!(optiplex.profile.is_none());
    }

    #[test]
    fn migration_keeps_an_existing_diablo_row() {
        let path = std::env::temp_dir().join(format!(
            "focus-v28-keep-diablo-{}.db",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        {
            let conn = rusqlite::Connection::open(&path).expect("fixture");
            conn.execute_batch(
                "CREATE TABLE agents (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    role TEXT NOT NULL,
                    endpoint TEXT,
                    port INTEGER,
                    model TEXT,
                    profile TEXT,
                    env_path TEXT,
                    last_active TEXT
                );
                INSERT INTO agents (name, role, endpoint, port, profile)
                VALUES ('Diablo', 'kept', 'http://127.0.0.1:8642/kept', 8642, NULL);
                PRAGMA user_version = 27;",
            )
            .expect("fixture schema");
        }

        let store = Store::open(&path).expect("open");
        let agents = store.list_agents().expect("agents");
        let _ = std::fs::remove_file(&path);

        let diablos: Vec<_> = agents.iter().filter(|agent| agent.name == "Diablo").collect();
        assert_eq!(diablos.len(), 1);
        assert_eq!(diablos[0].role, "kept");
        assert_eq!(
            diablos[0].endpoint.as_deref(),
            Some("http://127.0.0.1:8642/kept")
        );
        assert!(diablos[0].profile.is_none());
        assert!(agents.iter().any(|agent| agent.name == "Frey"));
    }

    #[test]
    fn desk_settings_keep_the_mcp_port_and_netbird_bind() {
        let path = std::env::temp_dir().join(format!("focus-desk-settings-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");

        let settings = store.desk_settings().expect("settings");
        assert_eq!(settings.mcp_port, 14210);
        assert!(settings.netbird_bind_ip.is_none());

        let port_err = store.set_desk_settings(0, None).expect_err("port zero");
        assert!(port_err.to_lowercase().contains("port"));
        assert!(store.set_desk_settings(65536, None).is_err());
        assert!(store.set_desk_settings(-1, None).is_err());
        let ip_err = store
            .set_desk_settings(14210, Some("0.0.0.0"))
            .expect_err("wildcard");
        assert!(ip_err.contains("RFC 6598"));
        let lan_a = std::net::Ipv4Addr::new(192, 168, 1, 10).to_string();
        let lan_b = std::net::Ipv4Addr::new(10, 1, 2, 3).to_string();
        assert!(store.set_desk_settings(14210, Some("127.0.0.1")).is_err());
        assert!(store.set_desk_settings(14210, Some(&lan_a)).is_err());
        assert!(store.set_desk_settings(14210, Some(&lan_b)).is_err());
        assert!(store.set_desk_settings(14210, Some("100.63.255.255")).is_err());
        assert!(store.set_desk_settings(14210, Some("100.128.0.0")).is_err());
        assert!(store.set_desk_settings(14210, Some("not-an-ip")).is_err());

        let stayed = store.desk_settings().expect("unchanged");
        assert_eq!(stayed.mcp_port, 14210);
        assert!(stayed.netbird_bind_ip.is_none());

        let cgnat_1 = std::net::Ipv4Addr::new(100, 64, 0, 1).to_string();
        let cgnat_low = std::net::Ipv4Addr::new(100, 64, 0, 0).to_string();
        let cgnat_high = std::net::Ipv4Addr::new(100, 127, 255, 255).to_string();
        let cgnat_mid = std::net::Ipv4Addr::new(100, 100, 1, 1).to_string();
        let cgnat_8 = std::net::Ipv4Addr::new(100, 64, 0, 8).to_string();

        let padded = format!(" {cgnat_1} ");
        let saved = store
            .set_desk_settings(14211, Some(&padded))
            .expect("save");
        assert_eq!(saved.mcp_port, 14211);
        assert_eq!(saved.netbird_bind_ip.as_deref(), Some(cgnat_1.as_str()));
        let low = store
            .set_desk_settings(1, Some(&cgnat_low))
            .expect("low port");
        assert_eq!(low.mcp_port, 1);
        assert_eq!(low.netbird_bind_ip.as_deref(), Some(cgnat_low.as_str()));
        let high = store
            .set_desk_settings(65535, Some(&cgnat_high))
            .expect("high port");
        assert_eq!(high.mcp_port, 65535);
        assert_eq!(high.netbird_bind_ip.as_deref(), Some(cgnat_high.as_str()));
        let inside = store
            .set_desk_settings(14210, Some(&cgnat_mid))
            .expect("inside");
        assert_eq!(inside.netbird_bind_ip.as_deref(), Some(cgnat_mid.as_str()));

        let cleared = store.set_desk_settings(14210, Some("  ")).expect("blank");
        assert_eq!(cleared.mcp_port, 14210);
        assert!(cleared.netbird_bind_ip.is_none());
        store
            .set_desk_settings(14212, Some(&cgnat_8))
            .expect("set again");
        let none = store.set_desk_settings(14212, None).expect("none");
        assert_eq!(none.mcp_port, 14212);
        assert!(none.netbird_bind_ip.is_none());

        let reopened = Store::open(&path).expect("reopen");
        let again = reopened.desk_settings().expect("reload");
        let _ = std::fs::remove_file(&path);
        assert_eq!(again.mcp_port, 14212);
        assert!(again.netbird_bind_ip.is_none());
    }

    #[test]
    fn scoped_thread_keeps_one_drawer_per_scope_and_agent() {
        let path = std::env::temp_dir().join(format!("focus-scoped-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        seed_fixture_agents(&store);
        let agents = store.list_agents().expect("agents");
        let diablo = agents.iter().find(|agent| agent.name == "Diablo").expect("diablo");
        let frey = agents.iter().find(|agent| agent.name == "Frey").expect("frey");

        let scope_err = store
            .open_scoped_thread("conclave", "1", diablo.id)
            .expect_err("scope");
        assert!(scope_err.to_lowercase().contains("scope"));
        assert!(store.open_scoped_thread("Card", "1", diablo.id).is_err());
        assert!(store.open_scoped_thread("card", "  ", diablo.id).is_err());
        let missing_agent = store
            .open_scoped_thread("card", "1", i64::MAX)
            .expect_err("agent");
        assert!(missing_agent.contains("agent"));

        for scope in ["card", "board", "focus", "draft", "book", "calendar", "home"] {
            store
                .open_scoped_thread(scope, "global", diablo.id)
                .expect(scope);
        }

        let first = store
            .open_scoped_thread("card", "42", diablo.id)
            .expect("open");
        assert_eq!(first.scope_type, "card");
        assert_eq!(first.scope_id, "42");
        assert_eq!(first.agent_id, diablo.id);
        assert!(first.hermes_session_id.is_none());
        assert_eq!(first.prompt_tokens, 0);
        assert_eq!(first.completion_tokens, 0);
        assert!(!first.updated_at.is_empty());
        let again = store
            .open_scoped_thread("card", "42", diablo.id)
            .expect("again");
        assert_eq!(again.id, first.id);
        let other_agent = store
            .open_scoped_thread("card", "42", frey.id)
            .expect("frey thread");
        assert_ne!(other_agent.id, first.id);

        assert!(store.scoped_messages(first.id).expect("empty").is_empty());
        let missing_thread = store
            .append_scoped_message(i64::MAX, "user", "nope")
            .expect_err("missing thread");
        assert!(missing_thread.to_lowercase().contains("thread"));

        let opened_at = first.updated_at.clone();
        std::thread::sleep(std::time::Duration::from_millis(50));
        store
            .append_scoped_message(first.id, "user", "first")
            .expect("user");
        store
            .append_scoped_message(first.id, "assistant", "second")
            .expect("assistant");
        let messages = store.scoped_messages(first.id).expect("messages");
        assert_eq!(messages.len(), 2);
        assert!(messages[0].id < messages[1].id);
        assert_eq!(messages[0].thread_id, first.id);
        assert_eq!(messages[0].role, "user");
        assert_eq!(messages[0].content, "first");
        assert_eq!(messages[1].role, "assistant");
        assert_eq!(messages[1].content, "second");
        let touched = store
            .open_scoped_thread("card", "42", diablo.id)
            .expect("touched");
        assert_ne!(touched.updated_at, opened_at);
        assert!(store
            .scoped_messages(other_agent.id)
            .expect("other messages")
            .is_empty());

        let with_session = store
            .set_scoped_session(first.id, "sess-1")
            .expect("session");
        assert_eq!(with_session.hermes_session_id.as_deref(), Some("sess-1"));
        assert!(store.set_scoped_session(i64::MAX, "sess-1").is_err());

        let counted = store.add_scoped_tokens(first.id, 10, 4).expect("tokens");
        assert_eq!(counted.prompt_tokens, 10);
        assert_eq!(counted.completion_tokens, 4);
        let saturated = store
            .add_scoped_tokens(first.id, i64::MAX, 1)
            .expect("saturate");
        assert_eq!(saturated.prompt_tokens, i64::MAX);
        assert_eq!(saturated.completion_tokens, 5);
        assert!(store.add_scoped_tokens(i64::MAX, 1, 1).is_err());

        let reopened = Store::open(&path).expect("reopen");
        let thread = reopened
            .open_scoped_thread("card", "42", diablo.id)
            .expect("reload");
        let lines = reopened.scoped_messages(thread.id).expect("lines");
        let _ = std::fs::remove_file(&path);
        assert_eq!(thread.id, first.id);
        assert_eq!(thread.hermes_session_id.as_deref(), Some("sess-1"));
        assert_eq!(thread.prompt_tokens, i64::MAX);
        assert_eq!(thread.completion_tokens, 5);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].content, "first");
        assert_eq!(lines[1].content, "second");
    }

    #[test]
    fn mcp_audit_log_appends_and_keeps_every_row() {
        let path = std::env::temp_dir().join(format!("focus-mcp-audit-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let first = store
            .append_mcp_audit("add_board_card", "{\"title\":\"Milk\"}", "ok")
            .expect("first");
        assert_eq!(first.len(), 1);
        assert_eq!(first[0].tool_name, "add_board_card");
        assert_eq!(first[0].args_json, "{\"title\":\"Milk\"}");
        assert_eq!(first[0].outcome, "ok");
        assert!(!first[0].created_at.is_empty());
        let second = store
            .append_mcp_audit("delete_board", "{}", "pending")
            .expect("second");
        assert_eq!(second.len(), 2);
        assert!(second[0].id < second[1].id);
        assert_eq!(second[0].tool_name, "add_board_card");
        assert_eq!(second[1].tool_name, "delete_board");
        assert_eq!(second[1].outcome, "pending");

        let reopened = Store::open(&path).expect("reopen");
        let third = reopened
            .append_mcp_audit("list_boards", "{}", "ok")
            .expect("third");
        let _ = std::fs::remove_file(&path);
        assert_eq!(third.len(), 3);
        assert_eq!(third[0].args_json, "{\"title\":\"Milk\"}");
        assert_eq!(third[1].outcome, "pending");
        assert_eq!(third[2].tool_name, "list_boards");
    }

    #[test]
    fn mcp_guard_counts_a_new_card_on_its_board() {
        let path = std::env::temp_dir().join(format!("focus-mcp-guard-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let before = store
            .mcp_guard(McpGuardTarget::Board, board.id)
            .expect("before");
        assert!(before.child_count > 0);
        let column = store.list_columns(board.id).expect("columns").remove(0);
        let card = store
            .add_board_card(board.id, column.id, "Milk")
            .expect("card");
        let after = store
            .mcp_guard(McpGuardTarget::Board, board.id)
            .expect("after");
        assert_eq!(after.child_count, before.child_count + 1);
        assert!(after.max_child_updated_at.is_some());
        let card_guard = store
            .mcp_guard(McpGuardTarget::BoardCard, card.id)
            .expect("card guard");
        assert_eq!(card_guard.child_count, 0);
        assert!(!card_guard.updated_at.is_empty());
        assert!(store
            .mcp_guard(McpGuardTarget::Board, i64::MAX)
            .is_err());
        assert!(McpGuardTarget::from_name("nope").is_err());
        assert!(store
            .mcp_guard(McpGuardTarget::Column, column.id)
            .is_ok());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn highlights_backfill_updated_at_and_new_rows_write_it() {
        let legacy = std::env::temp_dir().join(format!(
            "focus-highlight-backfill-{}.db",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&legacy);
        {
            let conn = rusqlite::Connection::open(&legacy).expect("fixture");
            conn.execute_batch(
                "CREATE TABLE agents (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    role TEXT NOT NULL,
                    endpoint TEXT,
                    port INTEGER,
                    model TEXT,
                    profile TEXT,
                    env_path TEXT,
                    last_active TEXT
                );
                CREATE TABLE highlights (
                    id INTEGER PRIMARY KEY,
                    book_id INTEGER NOT NULL,
                    text TEXT NOT NULL,
                    location TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                INSERT INTO highlights (book_id, text, location, created_at)
                VALUES (7, 'kept line', 'Page 3', '2026-03-04T05:06:07.000Z');
                PRAGMA user_version = 27;",
            )
            .expect("fixture schema");
        }
        let store = Store::open(&legacy).expect("open legacy");
        let marks = store.list_book_highlights(7).expect("marks");
        let _ = std::fs::remove_file(&legacy);
        assert_eq!(marks.len(), 1);
        assert_eq!(marks[0].text, "kept line");
        assert_eq!(marks[0].location, "Page 3");
        assert_eq!(marks[0].updated_at, "2026-03-04T05:06:07.000Z");

        let path = std::env::temp_dir().join(format!("focus-highlight-new-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let book = store
            .add_book("How to Read a Book", "Mortimer J. Adler")
            .expect("book");
        let mark = store
            .add_book_highlight(book.id, "new line", "Page 9")
            .expect("add");
        assert!(!mark.updated_at.is_empty());
        let reopened = Store::open(&path).expect("reopen");
        let saved = reopened
            .list_book_highlights(book.id)
            .expect("list")
            .into_iter()
            .find(|item| item.id == mark.id)
            .expect("saved");
        let _ = std::fs::remove_file(&path);
        assert_eq!(saved.text, "new line");
        assert_eq!(saved.updated_at, mark.updated_at);
    }

    #[test]
    fn room_seats_follow_position_and_can_be_reordered() {
        let path = std::env::temp_dir().join(format!("focus-room-order-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        seed_fixture_agents(&store);
        let agents = store.list_agents().expect("agents");
        let diablo = agents.iter().find(|agent| agent.name == "Diablo").expect("diablo");
        let frey = agents.iter().find(|agent| agent.name == "Frey").expect("frey");
        let gabiru = agents
            .iter()
            .find(|agent| agent.profile.as_deref() == Some("gabiru"))
            .expect("gabiru");
        let room = store.create_room("Conclave", "Seats").expect("room");
        store.add_room_agent(room.id, frey.id).expect("seat frey");
        store.add_room_agent(room.id, diablo.id).expect("seat diablo");
        store.add_room_agent(room.id, gabiru.id).expect("seat gabiru");
        store.add_room_agent(room.id, frey.id).expect("seat frey again");
        assert_eq!(
            store.room_agent_ids(room.id).expect("seated"),
            vec![frey.id, diablo.id, gabiru.id]
        );

        store
            .reorder_room_agents(room.id, &[gabiru.id, frey.id, diablo.id])
            .expect("reorder");
        assert_eq!(
            store.room_agent_ids(room.id).expect("reordered"),
            vec![gabiru.id, frey.id, diablo.id]
        );

        let scribe = store
            .insert_agent(
                "Scribe",
                "notes",
                Some("http://127.0.0.1:8642/v1"),
                Some(8642),
                None,
                None,
                None,
            )
            .expect("scribe");
        store.add_room_agent(room.id, scribe.id).expect("seat scribe");
        assert_eq!(
            store.room_agent_ids(room.id).expect("with scribe"),
            vec![gabiru.id, frey.id, diablo.id, scribe.id]
        );

        let missing = store
            .reorder_room_agents(room.id, &[gabiru.id, frey.id])
            .expect_err("missing seats");
        assert!(missing.to_lowercase().contains("seated"));
        assert!(store
            .reorder_room_agents(room.id, &[gabiru.id, frey.id, diablo.id, scribe.id, scribe.id])
            .is_err());
        assert!(store
            .reorder_room_agents(room.id, &[gabiru.id, frey.id, diablo.id, i64::MAX])
            .is_err());
        assert!(store.reorder_room_agents(i64::MAX, &[gabiru.id]).is_err());
        assert_eq!(
            store.room_agent_ids(room.id).expect("unchanged"),
            vec![gabiru.id, frey.id, diablo.id, scribe.id]
        );

        let reopened = Store::open(&path).expect("reopen");
        let _ = std::fs::remove_file(&path);
        assert_eq!(
            reopened.room_agent_ids(room.id).expect("reload"),
            vec![gabiru.id, frey.id, diablo.id, scribe.id]
        );
    }

    #[test]
    fn rename_and_delete_room_drop_members_and_messages() {
        let path = std::env::temp_dir().join(format!("focus-room-delete-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        seed_fixture_agents(&store);
        let diablo = store
            .list_agents()
            .expect("agents")
            .into_iter()
            .find(|agent| agent.name == "Diablo")
            .expect("diablo");
        let room = store.create_room("Draft name", "A room").expect("room");
        store.add_room_agent(room.id, diablo.id).expect("seat");
        store
            .append_room_message(room.id, "user", "You", "hello")
            .expect("say");

        assert!(store.rename_room(room.id, "   ").is_err());
        let renamed = store.rename_room(room.id, "  Conclave  ").expect("rename");
        assert_eq!(renamed.id, room.id);
        assert_eq!(renamed.name, "Conclave");
        let missing = store.rename_room(i64::MAX, "Nope").expect_err("missing room");
        assert!(missing.contains("room"));
        assert_eq!(store.room(room.id).expect("still there").name, "Conclave");

        let reopened = Store::open(&path).expect("reopen");
        assert_eq!(reopened.room(room.id).expect("reloaded").name, "Conclave");
        assert_eq!(reopened.room_agent_ids(room.id).expect("seats").len(), 1);
        assert_eq!(reopened.room_thread(room.id).expect("lines").len(), 1);

        reopened.delete_room(room.id).expect("delete");
        assert!(reopened.room(room.id).is_err());
        assert!(reopened
            .list_rooms()
            .expect("rooms")
            .iter()
            .all(|item| item.id != room.id));
        assert!(reopened.room_agent_ids(room.id).expect("seats gone").is_empty());
        assert!(reopened.room_thread(room.id).expect("lines gone").is_empty());
        assert!(reopened.delete_room(room.id).is_err());

        let again = Store::open(&path).expect("still open");
        let _ = std::fs::remove_file(&path);
        assert!(again
            .list_rooms()
            .expect("rooms")
            .iter()
            .all(|item| item.id != room.id));
        assert!(again.room_thread(room.id).expect("still empty").is_empty());
        assert!(again.room_agent_ids(room.id).expect("still unseated").is_empty());
    }

    #[test]
    fn delete_agent_allows_deleting_any_agent_and_cascades() {
        let path = std::env::temp_dir().join(format!("focus-delete-agent-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        seed_fixture_agents(&store);
        let agents = store.list_agents().expect("agents");
        let diablo = agents.iter().find(|agent| agent.name == "Diablo").expect("diablo");
        let frey = agents.iter().find(|agent| agent.name == "Frey").expect("frey");
        let gabiru = agents
            .iter()
            .find(|agent| agent.profile.as_deref() == Some("gabiru"))
            .expect("gabiru");

        let missing = store.delete_agent(i64::MAX).expect_err("missing");
        assert!(missing.contains("No agent"));

        for agent in [diablo, frey, gabiru] {
            store.delete_agent(agent.id).expect("any agent can be deleted");
        }

        let endpoint = Some("http://127.0.0.1:8642/v1");
        let scribe = store
            .insert_agent("Scribe", "notes", endpoint, Some(8642), None, None, None)
            .expect("scribe");
        let room = store.create_room("Desk", "").expect("room");
        store.add_room_agent(room.id, scribe.id).expect("seat");
        store
            .append_agent_message(scribe.id, "user", "hello")
            .expect("line");
        let thread = store
            .open_scoped_thread("home", "global", scribe.id)
            .expect("thread");
        store
            .append_scoped_message(thread.id, "user", "note")
            .expect("scoped");
        store.delete_agent(scribe.id).expect("delete scribe");
        assert!(store
            .list_agents()
            .expect("after scribe")
            .iter()
            .all(|agent| agent.id != scribe.id));
        assert!(store.agent_thread(scribe.id).expect("thread gone").is_empty());
        assert!(store
            .room_agent_ids(room.id)
            .expect("seats")
            .iter()
            .all(|id| *id != scribe.id));
        assert!(store.set_scoped_session(thread.id, "gone").is_err());
        let gone = store.delete_agent(scribe.id).expect_err("already gone");
        assert!(gone.contains("No agent"));

        let reopened = Store::open(&path).expect("reopen");
        let names: Vec<_> = reopened
            .list_agents()
            .expect("reload")
            .into_iter()
            .map(|agent| agent.name)
            .collect();
        let _ = std::fs::remove_file(&path);
        assert!(names.iter().all(|name| name != "Diablo"));
        assert!(names.iter().all(|name| name != "Frey"));
        assert!(names.iter().all(|name| name != "Code"));
        assert!(names.iter().all(|name| name != "Scribe"));
    }

    #[test]
    fn migration_copies_card_diablo_lines_once() {
        let path = std::env::temp_dir().join(format!(
            "focus-diablo-copy-{}.db",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        let (card_id, other_id, diablo_id) = {
            let store = Store::open(&path).expect("open");
            seed_fixture_agents(&store);
            let diablo = store
                .list_agents()
                .expect("agents")
                .into_iter()
                .find(|agent| agent.name == "Diablo")
                .expect("diablo");
            let board = store.list_boards().expect("boards").remove(0);
            let column = store.list_columns(board.id).expect("columns").remove(0);
            let card = store
                .add_board_card(board.id, column.id, "Queue")
                .expect("card");
            let other = store
                .add_board_card(board.id, column.id, "Other")
                .expect("other");
            store
                .append_card_diablo_line(card.id, "user", "queue this")
                .expect("user");
            store
                .append_card_diablo_line(card.id, "assistant", "Create, compare, or ignore.")
                .expect("assistant");
            store
                .append_card_diablo_line(other.id, "user", "other card")
                .expect("other line");
            (card.id, other.id, diablo.id)
        };
        {
            let conn = rusqlite::Connection::open(&path).expect("rewind");
            conn.pragma_update(None, "user_version", 27)
                .expect("version");
        }

        let store = Store::open(&path).expect("copied");
        let thread = store
            .open_scoped_thread("card", &card_id.to_string(), diablo_id)
            .expect("thread");
        let messages = store.scoped_messages(thread.id).expect("messages");
        assert_eq!(messages.len(), 2);
        assert_eq!(messages[0].role, "user");
        assert_eq!(messages[0].content, "queue this");
        assert_eq!(messages[1].role, "assistant");
        assert_eq!(messages[1].content, "Create, compare, or ignore.");
        let other = store
            .open_scoped_thread("card", &other_id.to_string(), diablo_id)
            .expect("other thread");
        assert_ne!(other.id, thread.id);
        let other_messages = store.scoped_messages(other.id).expect("other messages");
        assert_eq!(other_messages.len(), 1);
        assert_eq!(other_messages[0].content, "other card");
        let legacy = store.list_card_diablo_lines(card_id).expect("legacy");
        assert_eq!(legacy.len(), 2);

        store
            .append_card_diablo_line(card_id, "user", "create")
            .expect("still on the old table");
        assert_eq!(store.list_card_diablo_lines(card_id).expect("legacy grew").len(), 3);
        assert_eq!(store.scoped_messages(thread.id).expect("not switched").len(), 2);
        drop(store);

        {
            let conn = rusqlite::Connection::open(&path).expect("rewind again");
            conn.pragma_update(None, "user_version", 27)
                .expect("version");
        }
        let store = Store::open(&path).expect("idempotent");
        let thread = store
            .open_scoped_thread("card", &card_id.to_string(), diablo_id)
            .expect("same thread");
        let messages = store.scoped_messages(thread.id).expect("still two");
        let _ = std::fs::remove_file(&path);
        assert_eq!(messages.len(), 2);
        assert_eq!(messages[0].content, "queue this");
        assert_eq!(messages[1].content, "Create, compare, or ignore.");
    }

    #[test]
    fn thread_reloads_for_the_same_agent_row() {
        let path = std::env::temp_dir().join(format!("focus-thread-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);

        let orchestrator_id = {
            let store = Store::open(&path).expect("open");
            seed_fixture_agents(&store);
            let agents = store.list_agents().expect("agents");
            let orchestrator = agents
                .iter()
                .find(|agent| agent.name == "Constantine Valdor")
                .expect("orchestrator");
            let other = agents.iter().find(|agent| agent.name == "Chat").expect("chat");
            store
                .append_agent_message(orchestrator.id, "user", "Stay on this row.")
                .expect("user");
            store
                .append_agent_message(orchestrator.id, "assistant", "Kept.")
                .expect("assistant");
            assert!(store.agent_thread(other.id).expect("other").is_empty());
            orchestrator.id
        };

        let store = Store::open(&path).expect("reopen");
        let thread = store.agent_thread(orchestrator_id).expect("reload");
        let _ = std::fs::remove_file(&path);

        assert_eq!(thread.len(), 2);
        assert_eq!(thread[0].agent_id, orchestrator_id);
        assert_eq!(thread[0].content, "Stay on this row.");
        assert_eq!(thread[1].role, "assistant");
        assert_eq!(thread[1].content, "Kept.");
    }

    #[test]
    fn edits_agent_fields_and_keeps_mainrig() {
        let path = std::env::temp_dir().join(format!("focus-edit-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        seed_fixture_agents(&store);
        let orchestrator = store
            .list_agents()
            .expect("agents")
            .into_iter()
            .find(|agent| agent.name == "Constantine Valdor")
            .expect("orchestrator");
        let saved = store
            .update_agent(
                orchestrator.id,
                "Constantine Valdor",
                "orchestrator",
                Some("http://127.0.0.1:8642/v1"),
                Some(8642),
                Some("hermes-agent"),
                None,
                None,
            )
            .expect("save");
        let reloaded = Store::open(&path)
            .expect("reopen")
            .list_agents()
            .expect("list")
            .into_iter()
            .find(|agent| agent.id == orchestrator.id)
            .expect("row");
        assert_eq!(saved.role, "orchestrator");
        assert_eq!(reloaded.role, "orchestrator");
        assert_eq!(reloaded.model.as_deref(), Some("hermes-agent"));

        let added = store
            .insert_agent(
                "Akane",
                "laptop",
                Some("http://127.0.0.1:8642/v1"),
                Some(8642),
                None,
                None,
                Some("/home/user/.hermes/peers/peer.env"),
            )
            .expect("add");
        let found = store
            .list_agents()
            .expect("list after add")
            .into_iter()
            .find(|agent| agent.id == added.id)
            .expect("new row");
        let room = store
            .create_room("Desk", "Shared room for the agents on this desk.")
            .expect("room");
        store
            .add_room_agent(room.id, orchestrator.id)
            .expect("add member");
        store.add_room_agent(room.id, added.id).expect("add second");
        store
            .remove_room_agent(room.id, added.id)
            .expect("remove");
        let members = store.room_agent_ids(room.id).expect("members");
        assert_eq!(members, vec![orchestrator.id]);
        store
            .append_room_message(room.id, "user", "You", "This stays on the room.")
            .expect("say");
        let reopened = Store::open(&path).expect("reopen room");
        let lines = reopened.room_thread(room.id).expect("room thread");
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].content, "This stays on the room.");
        assert_eq!(found.name, "Akane");
        assert_eq!(
            found.env_path.as_deref(),
            Some("/home/user/.hermes/peers/peer.env")
        );
        assert!(store
            .update_agent(
                orchestrator.id,
                "Constantine Valdor",
                "orchestrator",
                Some("http://127.0.0.1:9/v1"),
                Some(9),
                None,
                None,
                None,
            )
            .is_err());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    #[ignore = "touches the user's live Focus database"]
    fn upgrade_user_database() {
        let home = std::env::var("HOME").expect("HOME");
        let path = std::path::PathBuf::from(home).join(".local/share/calibrate.desk.focus/focus.db");
        if !path.exists() {
            return;
        }
        let store = Store::open(&path).expect("open");
        let agents = store.list_agents().expect("agents");
        for agent in &agents {
            eprintln!(
                "{} | {} | {:?} | {:?}",
                agent.id, agent.name, agent.role, agent.endpoint
            );
        }
        assert!(agents.iter().any(|a| a.name == "Constantine Valdor"));
    }

    #[test]
    fn board_card_moves_and_reloads() {
        let path = std::env::temp_dir().join(format!("focus-board-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let columns = store.list_columns(board.id).expect("columns");
        let today = columns.iter().find(|column| column.name == "Today").expect("today");
        let week = columns.iter().find(|column| column.name == "Week").expect("week");
        let routines = columns
            .iter()
            .find(|column| column.name == "Routines")
            .expect("routines");
        let note = store
            .add_board_card(board.id, today.id, " Write the note ")
            .expect("add today");
        let water = store
            .add_board_card(board.id, routines.id, "Water")
            .expect("add routines");
        assert!(store.add_board_card(board.id, today.id, "  ").is_err());
        assert!(store.add_board_card(board.id, 0, "Later").is_err());
        let moved = store.move_board_card(note.id, week.id, None).expect("move");
        assert_eq!(moved.column_id, week.id);
        assert_eq!(moved.title, "Write the note");
        let reopened = Store::open(&path).expect("reopen");
        let cards = reopened.list_board_cards(board.id).expect("list");
        let _ = std::fs::remove_file(&path);
        assert_eq!(cards.len(), 2);
        assert!(cards.iter().any(|card| card.id == moved.id && card.column_id == week.id));
        assert!(cards
            .iter()
            .any(|card| card.id == water.id && card.column_id == routines.id));
        assert!(cards.iter().all(|card| card.column_id != today.id));
    }

    #[test]
    fn boards_keep_their_own_columns() {
        let path = std::env::temp_dir().join(format!("focus-boards-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let first = store.list_boards().expect("boards").remove(0);
        let second = store.create_board("Kitchen").expect("create");
        let renamed = store
            .rename_column(
                store.list_columns(second.id).expect("cols").remove(0).id,
                "Prep",
            )
            .expect("rename");
        assert_eq!(renamed[0].name, "Prep");
        let first_names: Vec<_> = store
            .list_columns(first.id)
            .expect("first")
            .into_iter()
            .map(|column| column.name)
            .collect();
        assert_eq!(first_names, vec!["Today", "Week", "Routines"]);
        let prep = store.list_columns(second.id).expect("second").remove(0);
        store
            .add_board_card(second.id, prep.id, "Stock")
            .expect("card");
        assert!(store.list_board_cards(first.id).expect("empty").is_empty());
        let stock = store.list_board_cards(second.id).expect("one");
        assert_eq!(stock.len(), 1);
        assert!(stock[0].card_date.is_none());
        assert!(stock[0].at_time.is_none());
        assert!(stock[0].description.is_none());
        store
            .set_board_card_date(stock[0].id, Some("2026-12-05"))
            .expect("date");
        assert!(store.dated_board_cards().expect("hidden").is_empty());
        store
            .set_board_card_type(stock[0].id, "advanced")
            .expect("advanced");
        store
            .set_board_card_time(stock[0].id, Some("09:30"))
            .expect("time");
        store
            .set_board_card_description(stock[0].id, "Buy flour")
            .expect("note");
        assert_eq!(store.dated_board_cards().expect("dated").len(), 1);
        store
            .set_board_card_type(stock[0].id, "simple")
            .expect("simple");
        assert!(store.dated_board_cards().expect("hidden again").is_empty());
        store
            .set_board_card_type(stock[0].id, "advanced")
            .expect("advanced again");
        let gone = store.delete_board(second.id).expect("delete board");
        assert!(gone.iter().all(|board| board.id != second.id));
        assert!(store.dated_board_cards().expect("dated").is_empty());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn board_card_edits_and_deletes() {
        let path = std::env::temp_dir().join(format!("focus-board-edit-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let columns = store.list_columns(board.id).expect("columns");
        let today = columns.iter().find(|column| column.name == "Today").expect("today");
        let week = columns.iter().find(|column| column.name == "Week").expect("week");
        let note = store
            .add_board_card(board.id, today.id, "Write the note")
            .expect("add");
        let kept = store
            .add_board_card(board.id, week.id, "Keep")
            .expect("keep");
        assert!(store.update_board_card(note.id, "  ").is_err());
        let edited = store
            .update_board_card(note.id, " Revise the note ")
            .expect("edit");
        assert_eq!(edited.title, "Revise the note");
        assert_eq!(edited.column_id, today.id);
        assert!(store.delete_board_card(note.id).is_err());
        store.archive_board_card(note.id).expect("archive");
        store.delete_board_card(note.id).expect("delete");
        assert!(store.delete_board_card(note.id).is_err());
        let cards = Store::open(&path)
            .expect("reopen")
            .list_board_cards(board.id)
            .expect("list");
        let _ = std::fs::remove_file(&path);
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0].id, kept.id);
        assert_eq!(cards[0].title, "Keep");
    }

    #[test]
    fn draft_saves_and_pushes_one_way() {
        let path = std::env::temp_dir().join(format!("focus-draft-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        assert!(store.latest_draft().expect("empty").is_none());
        let created = store
            .save_draft(None, "Note", "# Hello")
            .expect("create");
        let saved = store
            .save_draft(Some(created.id), "Note", "# Hello\n\nMore")
            .expect("update");
        assert_eq!(saved.id, created.id);
        let reopened = Store::open(&path).expect("reopen");
        let loaded = reopened.latest_draft().expect("latest").expect("row");
        assert_eq!(loaded.body, "# Hello\n\nMore");
        reopened
            .push_draft_to_board(loaded.id, "week")
            .expect("push");
        assert!(reopened.push_draft_to_board(loaded.id, "dump").is_err());
        let board = reopened.list_boards().expect("boards").remove(0);
        let cards = reopened.list_board_cards(board.id).expect("cards");
        let still = reopened.latest_draft().expect("still").expect("row");
        let _ = std::fs::remove_file(&path);
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0].title, "Note");
        let columns = reopened.list_columns(board.id).expect("columns");
        let week = columns.iter().find(|column| column.position == 1).expect("week");
        assert_eq!(cards[0].column_id, week.id);
        assert_eq!(still.body, "# Hello\n\nMore");
    }

    #[test]
    fn calendar_keeps_entries_and_reads_dated_cards() {
        let path = std::env::temp_dir().join(format!("focus-calendar-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let today = store
            .list_columns(board.id)
            .expect("columns")
            .into_iter()
            .find(|column| column.name == "Today")
            .expect("today");
        let card = store
            .add_board_card(board.id, today.id, "Pay the bill")
            .expect("card");
        store
            .set_board_card_type(card.id, "advanced")
            .expect("advanced");
        store
            .set_board_card_date(card.id, Some("2026-12-01"))
            .expect("date");
        assert!(store
            .set_board_card_date(card.id, Some("tomorrow"))
            .is_err());
        let entry = store
            .add_calendar_event("2026-12-01", "task", " Call Diablo ", Some("09:30"))
            .expect("entry");
        assert!(store
            .add_calendar_event("2026-12-01", "reminder", "no", None)
            .is_err());
        assert!(store
            .add_calendar_event("2026-12-01", "note", "Late", Some("25:00"))
            .is_err());
        let reopened = Store::open(&path).expect("reopen");
        let events = reopened.list_calendar_events().expect("events");
        let dated = reopened.dated_board_cards().expect("dated");
        let _ = std::fs::remove_file(&path);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].id, entry.id);
        assert_eq!(events[0].text, "Call Diablo");
        assert_eq!(events[0].kind, "task");
        assert_eq!(events[0].at_time.as_deref(), Some("09:30"));
        assert_eq!(dated.len(), 1);
        assert_eq!(dated[0].card_date.as_deref(), Some("2026-12-01"));
        assert_eq!(dated[0].title, "Pay the bill");
        assert!(store
            .set_board_card_date(card.id, Some("2026-02-31"))
            .is_err());
        let edited = reopened
            .update_calendar_event(entry.id, " Call again ", None)
            .expect("edit entry");
        assert_eq!(edited.text, "Call again");
        assert!(edited.at_time.is_none());
        reopened.delete_calendar_event(entry.id).expect("delete entry");
        assert!(reopened.list_calendar_events().expect("gone").is_empty());
        assert!(reopened.delete_calendar_event(entry.id).is_err());
    }

    #[test]
    fn diablo_mark_history_and_reminder() {
        let path = std::env::temp_dir().join(format!("focus-diablo-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let today = store
            .list_columns(board.id)
            .expect("columns")
            .into_iter()
            .find(|column| column.name == "Today")
            .expect("today");
        let card = store
            .add_board_card(board.id, today.id, "Pay the bill")
            .expect("card");
        assert!(store.diablo_calendar_request(card.id).is_err());
        store
            .set_board_card_diablo_mark(card.id, true)
            .expect("mark");
        assert!(store.diablo_calendar_request(card.id).is_err());
        store
            .set_board_card_type(card.id, "advanced")
            .expect("advanced");
        store
            .set_board_card_date(card.id, Some("2026-12-01"))
            .expect("date");
        store
            .set_board_card_time(card.id, Some("09:30"))
            .expect("time");
        let message = store.diablo_calendar_request(card.id).expect("message");
        assert!(message.starts_with("/workspace-calendar\n"));
        assert!(message.contains(&format!("card_id: {}", card.id)));
        assert!(message.contains("date: 2026-12-01"));
        assert!(message.contains("time: 09:30"));
        store
            .set_board_card_reminder(card.id, Some(15))
            .expect("lead");
        assert!(store
            .set_board_card_reminder(card.id, Some(-1))
            .is_err());
        assert!(store
            .due_board_cards("2026-12-01 09:00")
            .expect("early")
            .is_empty());
        assert_eq!(
            store
                .due_board_cards("2026-12-01 09:15")
                .expect("due")
                .len(),
            1
        );
        store
            .set_board_card_completed(card.id, true)
            .expect("complete");
        assert!(store
            .due_board_cards("2026-12-01 09:15")
            .expect("quiet")
            .is_empty());
        let events = store.list_card_events(card.id).expect("events");
        assert!(events.iter().any(|event| event.field == "diablo" && event.actor == "desk"));
        assert!(events.iter().any(|event| event.field == "completion"));
        assert!(events.iter().any(|event| event.field == "date"));
        store
            .set_board_card_completed(card.id, false)
            .expect("reopen");
        store.archive_board_card(card.id).expect("archive");
        assert!(store
            .due_board_cards("2026-12-01 12:00")
            .expect("archived")
            .is_empty());
        let filed = store.list_card_events(card.id).expect("filed");
        assert!(filed.iter().any(|event| event.field == "archive"));
        store.delete_board_card(card.id).expect("delete");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_card_keeps_its_own_diablo_thread() {
        let path = std::env::temp_dir().join(format!("focus-diablo-thread-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let today = store
            .list_columns(board.id)
            .expect("columns")
            .into_iter()
            .find(|column| column.name == "Today")
            .expect("today");
        let first = store.add_board_card(board.id, today.id, "Pay the bill").expect("first");
        let second = store.add_board_card(board.id, today.id, "Walk").expect("second");
        store
            .append_card_diablo_line(first.id, "user", "/workspace-calendar\ncard_id: 1")
            .expect("open");
        store
            .append_card_diablo_line(first.id, "assistant", "Create, compare, or ignore.")
            .expect("reply");
        store
            .append_card_diablo_line(first.id, "user", "create")
            .expect("choice");
        let turns = store.card_diablo_turns(first.id).expect("turns");
        assert_eq!(turns.len(), 3);
        assert_eq!(turns[2], ("user".to_string(), "create".to_string()));
        assert!(store.list_card_diablo_lines(second.id).expect("other").is_empty());
        assert!(store.append_card_diablo_line(first.id, "note", "no").is_err());
        store.archive_board_card(first.id).expect("archive");
        store.delete_board_card(first.id).expect("delete");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn completing_a_card_keeps_its_column_and_calendar() {
        let path = std::env::temp_dir().join(format!("focus-complete-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let today = store
            .list_columns(board.id)
            .expect("columns")
            .into_iter()
            .find(|column| column.name == "Today")
            .expect("today");
        let card = store
            .add_board_card(board.id, today.id, "Pay the bill")
            .expect("card");
        assert!(card.completed_at.is_none());
        store
            .set_board_card_type(card.id, "advanced")
            .expect("advanced");
        store
            .set_board_card_date(card.id, Some("2026-12-01"))
            .expect("date");
        let done = store
            .set_board_card_completed(card.id, true)
            .expect("complete");
        let again = store
            .set_board_card_completed(card.id, true)
            .expect("complete again");
        assert_eq!(again.completed_at, done.completed_at);
        assert!(again.completed_at.is_some());
        assert_eq!(again.column_id, today.id);
        assert_eq!(again.position, card.position);
        assert_eq!(again.card_type, "advanced");
        assert_eq!(again.card_date.as_deref(), Some("2026-12-01"));
        assert!(store
            .list_board_cards(board.id)
            .expect("list")
            .iter()
            .any(|item| item.id == card.id && item.completed_at.is_some()));
        assert_eq!(store.dated_board_cards().expect("dated").len(), 1);
        assert_eq!(
            store.delete_column(today.id).expect_err("occupied"),
            "Move the cards off this column first."
        );
        let reopened = store
            .set_board_card_completed(card.id, false)
            .expect("reopen");
        assert!(reopened.completed_at.is_none());
        assert_eq!(reopened.column_id, today.id);
        assert_eq!(reopened.card_date.as_deref(), Some("2026-12-01"));
        assert!(store.set_board_card_completed(0, true).is_err());
        let persisted = Store::open(&path)
            .expect("reload")
            .list_board_cards(board.id)
            .expect("list");
        let _ = std::fs::remove_file(&path);
        assert!(persisted.iter().any(|item| item.id == card.id && item.completed_at.is_none()));
    }

    #[test]
    fn archiving_a_card_hides_it_until_restore() {
        let path = std::env::temp_dir().join(format!("focus-archive-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let today = store
            .list_columns(board.id)
            .expect("columns")
            .into_iter()
            .find(|column| column.name == "Today")
            .expect("today");
        let card = store
            .add_board_card(board.id, today.id, "Pay the bill")
            .expect("card");
        store
            .set_board_card_type(card.id, "advanced")
            .expect("advanced");
        store
            .set_board_card_date(card.id, Some("2026-12-01"))
            .expect("date");
        store
            .set_board_card_completed(card.id, true)
            .expect("complete");
        assert_eq!(
            store.delete_board_card(card.id).expect_err("active"),
            "Archive a card before deleting it."
        );
        let archived = store.archive_board_card(card.id).expect("archive");
        let again = store.archive_board_card(card.id).expect("archive again");
        assert_eq!(again.archived_at, archived.archived_at);
        assert!(again.archived_at.is_some());
        assert_eq!(again.column_id, today.id);
        assert_eq!(again.completed_at, archived.completed_at);
        assert_eq!(again.card_date.as_deref(), Some("2026-12-01"));
        assert!(store.list_board_cards(board.id).expect("open").is_empty());
        assert!(store.dated_board_cards().expect("calendar").is_empty());
        assert_eq!(store.list_archived_board_cards(board.id).expect("archived").len(), 1);
        assert_eq!(
            store.delete_column(today.id).expect_err("occupied"),
            "Move the cards off this column first."
        );
        let restored = store.restore_board_card(card.id).expect("restore");
        assert!(restored.archived_at.is_none());
        assert_eq!(restored.column_id, today.id);
        assert!(restored.completed_at.is_some());
        assert_eq!(store.dated_board_cards().expect("back").len(), 1);
        store.archive_board_card(card.id).expect("archive again");
        let left = store.delete_board_card(card.id).expect("delete");
        assert!(left.is_empty());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_card_can_take_a_slot_and_a_column_can_move() {
        let path = std::env::temp_dir().join(format!("focus-slot-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let columns = store.list_columns(board.id).expect("columns");
        let today = columns.iter().find(|column| column.name == "Today").expect("today");
        let week = columns.iter().find(|column| column.name == "Week").expect("week");
        let first = store.add_board_card(board.id, today.id, "First").expect("first");
        let second = store.add_board_card(board.id, today.id, "Second").expect("second");
        store
            .move_board_card(second.id, today.id, Some(0))
            .expect("slot");
        let ordered = store.list_board_cards(board.id).expect("list");
        let today_titles: Vec<_> = ordered
            .iter()
            .filter(|card| card.column_id == today.id)
            .map(|card| card.title.as_str())
            .collect();
        assert_eq!(today_titles, vec!["Second", "First"]);
        store.move_board_card(first.id, today.id, None).expect("same");
        let still = store.list_board_cards(board.id).expect("still");
        assert_eq!(
            still.iter().find(|card| card.id == first.id).expect("first").position,
            ordered.iter().find(|card| card.id == first.id).expect("was").position
        );
        let moved = store
            .move_board_card(second.id, week.id, Some(0))
            .expect("week");
        assert_eq!(moved.column_id, week.id);
        assert_eq!(moved.lane, "Week");
        store.rename_column(week.id, "Soon").expect("rename");
        let renamed = store.list_board_cards(board.id).expect("renamed");
        assert_eq!(
            renamed.iter().find(|card| card.id == second.id).expect("second").lane,
            "Soon"
        );
        let shifted = store.move_column(week.id, 0).expect("column");
        assert_eq!(shifted[0].id, week.id);
        let placed = store
            .place_board_card(first.id, week.id, None, Some("frey"))
            .expect("place");
        assert_eq!(placed.column_id, week.id);
        assert_eq!(placed.assignee.as_deref(), Some("frey"));
        let stayed = store.list_board_cards(board.id).expect("stayed");
        let before = stayed
            .iter()
            .find(|card| card.id == second.id)
            .expect("second")
            .column_id;
        assert!(
            store
                .place_board_card(second.id, today.id, None, Some("!!!"))
                .is_err()
        );
        let after = store.list_board_cards(board.id).expect("after");
        assert_eq!(
            after.iter().find(|card| card.id == second.id).expect("second").column_id,
            before
        );
        assert!(after
            .iter()
            .find(|card| card.id == second.id)
            .expect("second")
            .assignee
            .is_none());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_card_priority_is_one_through_five() {
        let path = std::env::temp_dir().join(format!("focus-priority-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let today = store
            .list_columns(board.id)
            .expect("columns")
            .into_iter()
            .next()
            .expect("column");
        let card = store.add_board_card(board.id, today.id, "Rank").expect("add");
        assert!(card.priority.is_none());
        let set = store.set_board_card_priority(card.id, Some(99)).expect("set");
        assert_eq!(set.priority, Some(99));
        assert_eq!(
            store
                .set_board_card_priority(card.id, Some(100))
                .expect_err("range"),
            "Priority is 1 through 99, or empty."
        );
        let cleared = store.set_board_card_priority(card.id, None).expect("clear");
        assert!(cleared.priority.is_none());
        let events = store.list_card_events(card.id).expect("events");
        assert!(events.iter().any(|event| event.field == "priority"));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn existing_boards_sit_in_general_and_can_move() {
        let path = std::env::temp_dir().join(format!("focus-groups-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let groups = store.list_board_groups().expect("groups");
        assert_eq!(groups[0].name, "General");
        let boards = store.list_boards().expect("boards");
        assert!(boards.iter().all(|board| board.group_id == groups[0].id));
        let house = store.create_board_group("House").expect("house");
        let first = boards[0].id;
        let moved = store.move_board(first, house.id, 0).expect("move");
        assert_eq!(
            moved.iter().find(|board| board.id == first).expect("moved").group_id,
            house.id
        );
        let software = store.create_board_in("Desk", Some(groups[0].id)).expect("desk");
        assert_eq!(software.group_id, groups[0].id);
        let housed = store.create_board_in("Kitchen", Some(house.id)).expect("kitchen");
        let left = store.delete_board_group(house.id).expect("delete group");
        assert!(left.iter().all(|group| group.id != house.id));
        let boards = store.list_boards().expect("boards");
        assert_eq!(
            boards.iter().find(|board| board.id == first).expect("first").group_id,
            groups[0].id
        );
        assert_eq!(
            boards.iter().find(|board| board.id == housed.id).expect("housed").group_id,
            groups[0].id
        );
        assert!(store.delete_board_group(groups[0].id).is_err());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn rename_and_copy_keep_the_board_cards() {
        let path = std::env::temp_dir().join(format!("focus-copy-board-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let today = store
            .list_columns(board.id)
            .expect("columns")
            .into_iter()
            .find(|column| column.name == "Today")
            .expect("today");
        store
            .add_board_card(board.id, today.id, "Milk")
            .expect("card");
        let renamed = store.rename_board(board.id, " Groceries ").expect("rename");
        assert_eq!(renamed.name, "Groceries");
        assert!(store.rename_board(board.id, "  ").is_err());
        let copy = store.copy_board(board.id, board.group_id).expect("copy");
        assert_ne!(copy.id, board.id);
        assert_eq!(copy.name, "Groceries");
        assert_eq!(copy.group_id, board.group_id);
        let cards = store.list_board_cards(copy.id).expect("cards");
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0].title, "Milk");
        assert_ne!(cards[0].column_id, today.id);
        let house = store.rename_board_group(board.group_id, "Pantry").expect("group");
        assert_eq!(house.name, "Pantry");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn send_chat_does_not_append_to_an_archived_thread() {
        let path = std::env::temp_dir().join(format!(
            "focus-chat-readonly-{}.db",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let thread = store.create_chat_thread().expect("thread");
        store
            .conn
            .execute(
                "INSERT INTO chat_messages (thread_id, role, content, created_at)
                 VALUES (?1, 'user', 'Kept line', '2026-12-01T00:00:00.000Z')",
                [thread.id],
            )
            .expect("seed");
        let err = store
            .send_chat(thread.id, "A new line")
            .expect_err("read only");
        assert_eq!(err, "This chat thread is read-only.");
        let lines = store.chat_lines(thread.id).expect("lines");
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].role, "user");
        assert_eq!(lines[0].content, "Kept line");
        let threads = store.list_chat_threads().expect("threads");
        assert_eq!(threads[0].id, thread.id);
        assert_eq!(threads[0].title, "New chat");
        let reopened = Store::open(&path).expect("reopen");
        let _ = std::fs::remove_file(&path);
        let kept = reopened.chat_lines(thread.id).expect("kept");
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].content, "Kept line");
        assert_eq!(
            reopened.list_chat_threads().expect("listed")[0].id,
            thread.id
        );
    }

    #[test]
    fn reader_notes_and_highlights_keep_a_marker() {
        let path = std::env::temp_dir().join(format!("focus-reader-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let book = store
            .add_book("How to Read a Book", "Mortimer J. Adler")
            .expect("book");
        assert!(store.add_book_note(book.id, "  ", "Chapter 1").is_err());
        store
            .add_book_note(book.id, "The first level includes the ones under it.", "Chapter 1")
            .expect("note");
        store
            .add_book_highlight(book.id, "Inspectional reading", "Page 18")
            .expect("highlight");
        let reopened = Store::open(&path).expect("reopen");
        let notes = reopened.list_book_notes(book.id).expect("notes");
        let marks = reopened.list_book_highlights(book.id).expect("marks");
        let _ = std::fs::remove_file(&path);
        let added = notes.iter().find(|note| note.location == "Chapter 1").expect("added");
        assert_eq!(added.content, "The first level includes the ones under it.");
        assert_eq!(marks.len(), 1);
        assert_eq!(marks[0].location, "Page 18");
        assert_eq!(marks[0].book_id, book.id);
    }

    #[test]
    fn shelf_adds_a_book_by_title() {
        let path = std::env::temp_dir().join(format!("focus-shelf-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        assert!(store.add_book("  ", "Someone").is_err());
        let added = store.add_book(" The Iliad ", "Homer").expect("add");
        let reopened = Store::open(&path).expect("reopen");
        let books = reopened.list_books().expect("books");
        let _ = std::fs::remove_file(&path);
        assert_eq!(added.title, "The Iliad");
        assert!(books.iter().any(|book| book.id == added.id && book.author == "Homer"));
    }

    #[test]
    fn renames_fil_on_migration() {
        let path = std::env::temp_dir().join(format!("focus-fil-migrate-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);

        {
            let conn = rusqlite::Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE agents (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    role TEXT NOT NULL,
                    last_active TEXT
                );
                INSERT INTO agents (name, role) VALUES ('FIL', 'main agent');
                PRAGMA user_version = 1;",
            )
            .unwrap();
        }

        let store = Store::open(&path).expect("open");
        let agents = store.list_agents().expect("list");
        let _ = std::fs::remove_file(&path);

        assert!(agents.iter().any(|a| a.name == "Constantine Valdor"));
        assert!(!agents.iter().any(|a| a.name == "FIL"));
    }

    #[test]
    fn audited_card_updates_record_events_and_reset_reminded_at() {
        let path = std::env::temp_dir().join(format!("focus-audited-card-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");
        let board = store.list_boards().expect("boards").remove(0);
        let column = store.list_columns(board.id).expect("columns").remove(0);
        let card = store
            .add_board_card(board.id, column.id, "Check alarm")
            .expect("add");
        store.set_board_card_type(card.id, "advanced").expect("type");
        store.set_board_card_date(card.id, Some("2026-12-08")).expect("date");
        store.set_board_card_time(card.id, Some("10:00")).expect("time");
        store.set_board_card_reminder(card.id, Some(15)).expect("reminder");

        let events_before_dismiss = store.list_card_events(card.id).expect("events").len();
        let dismissed = store.dismiss_board_card_reminder(card.id).expect("dismiss");
        assert!(dismissed.reminded_at.is_some());
        // dismiss_board_card_reminder stays unaudited per ADR-0012
        assert_eq!(
            store.list_card_events(card.id).expect("events").len(),
            events_before_dismiss
        );

        // No-op reminder call keeps reminded_at intact and writes no duplicate event
        let same = store.set_board_card_reminder(card.id, Some(15)).expect("same");
        assert!(same.reminded_at.is_some());
        assert_eq!(
            store.list_card_events(card.id).expect("events").len(),
            events_before_dismiss
        );

        // Changing reminder lead clears reminded_at (ADR-0013) and records an event (ADR-0012)
        let updated = store.set_board_card_reminder(card.id, Some(30)).expect("lead");
        assert!(updated.reminded_at.is_none());
        let events = store.list_card_events(card.id).expect("events");
        assert_eq!(events.len(), events_before_dismiss + 1);
        assert_eq!(events.last().expect("last").field, "reminder");
        assert_eq!(events.last().expect("last").old_value.as_deref(), Some("15"));
        assert_eq!(events.last().expect("last").new_value.as_deref(), Some("30"));

        // Re-dismiss then change date -> reminded_at cleared again
        let dismissed_again = store.dismiss_board_card_reminder(card.id).expect("dismiss2");
        assert!(dismissed_again.reminded_at.is_some());
        let moved_date = store
            .set_board_card_date(card.id, Some("2026-12-09"))
            .expect("new date");
        assert!(moved_date.reminded_at.is_none());

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn focus_lines_sitting_pin_graduate_and_idempotent_legacy_import() {
        let path = std::env::temp_dir().join(format!("focus-phase3-focus-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");

        let line = store.add_focus_line("Review Phase 3 spec").expect("add");
        assert!(!line.done);
        let renamed = store.update_focus_line(line.id, "Review Phase 3").expect("rename");
        assert_eq!(renamed.text, "Review Phase 3");

        let imported = store
            .import_focus_legacy(
                &[
                    ("Review Phase 3".to_string(), false),
                    ("Legacy line".to_string(), true),
                ],
                "Legacy sitting notes",
            )
            .expect("import");
        assert_eq!(imported.len(), 2);
        let sitting = store.focus_sitting().expect("sitting");
        assert_eq!(sitting.body, "Legacy sitting notes");

        // Re-importing does not duplicate or overwrite existing sitting text
        store.save_focus_sitting("Updated sitting").expect("save sitting");
        let imported_again = store
            .import_focus_legacy(&[("Legacy line".to_string(), true)], "Old text")
            .expect("import2");
        assert_eq!(imported_again.len(), 2);
        assert_eq!(store.focus_sitting().expect("sitting2").body, "Updated sitting");

        // Pin card, archive card -> pin clears gracefully
        let board = store.list_boards().expect("boards").remove(0);
        let column = store.list_columns(board.id).expect("columns").remove(0);
        let card = store.add_board_card(board.id, column.id, "Pinned task").expect("card");
        let pinned = store.set_focus_pinned_card(Some(card.id)).expect("pin");
        assert_eq!(pinned.pinned_card_id, Some(card.id));
        store.archive_board_card(card.id).expect("archive");
        assert_eq!(store.focus_sitting().expect("cleared").pinned_card_id, None);

        // Graduate Focus line -> creates board card and marks line done
        let grad = store
            .graduate_focus_line(line.id, board.id, column.id)
            .expect("graduate");
        assert_eq!(grad.title, "Review Phase 3");
        let lines = store.list_focus_lines().expect("lines");
        assert!(lines.iter().any(|l| l.id == line.id && l.done));

        store.delete_focus_line(line.id).expect("delete");
        assert_eq!(store.list_focus_lines().expect("after delete").len(), 1);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn lyceum_multi_draft_and_board_column_push() {
        let path = std::env::temp_dir().join(format!("focus-phase3-lyceum-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");

        let d1 = store
            .save_draft_meta(
                None,
                "Custodes Notes",
                "Golden armor and vigil.",
                "Lore",
                &["40k".to_string(), "custodes".to_string()],
            )
            .expect("d1");
        let d2 = store
            .save_draft_meta(None, "Shopping List", "Coffee beans", "Personal", &[])
            .expect("d2");
        assert_eq!(store.list_drafts(None).expect("all").len(), 2);
        assert_eq!(store.list_drafts(Some("custodes")).expect("search").len(), 1);
        assert_eq!(store.get_draft(d1.id).expect("get").folder, "Lore");

        let guard = store.mcp_guard(McpGuardTarget::Draft, d1.id).expect("guard");
        assert!(!guard.updated_at.is_empty());

        let board = store.list_boards().expect("boards").remove(0);
        let column = store.list_columns(board.id).expect("columns").remove(0);
        let pushed = store
            .push_draft_to_board_column(d1.id, board.id, column.id, true)
            .expect("push");
        assert_eq!(pushed.title, "Custodes Notes");
        assert_eq!(pushed.description.as_deref(), Some("Golden armor and vigil."));

        store.delete_draft(d2.id).expect("delete");
        assert_eq!(store.list_drafts(None).expect("left").len(), 1);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn library_crud_sources_search_and_guards() {
        let path = std::env::temp_dir().join(format!("focus-phase3-library-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");

        let book = store
            .add_book_with_source(
                "Meditations",
                "Marcus Aurelius",
                "pdf",
                "/tmp/meditations.pdf",
                "",
            )
            .expect("add");
        assert_eq!(book.source_kind, "pdf");
        let updated = store
            .update_book(book.id, "Meditations (Hays)", "Marcus Aurelius", "finished", None, None)
            .expect("update");
        assert_eq!(updated.status, "finished");

        let note = store.add_book_note(book.id, "Obstacle is the way", "Book 5").expect("note");
        let note = store
            .update_book_note(note.id, "The obstacle becomes the way", "Book 5.20")
            .expect("edit note");
        assert_eq!(note.location, "Book 5.20");

        let mark = store
            .add_book_highlight(book.id, "Waste no more time", "Book 10")
            .expect("mark");
        let mark = store
            .update_book_highlight(mark.id, "Waste no more time arguing", "Book 10.16")
            .expect("edit mark");
        assert_eq!(mark.location, "Book 10.16");

        let hits = store.search_library("obstacle").expect("search");
        assert_eq!(hits.notes.len(), 1);
        let book_guard = store.mcp_guard(McpGuardTarget::Book, book.id).expect("book guard");
        assert_eq!(book_guard.child_count, 2);
        assert!(store.mcp_guard(McpGuardTarget::BookNote, note.id).is_ok());
        assert!(store.mcp_guard(McpGuardTarget::BookHighlight, mark.id).is_ok());

        store.delete_book_note(note.id).expect("del note");
        store.delete_book_highlight(mark.id).expect("del mark");
        store.delete_book(book.id).expect("del book");
        assert!(store.get_book(book.id).is_err());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn phase5_v34_migration_turn_metadata_and_clear_verbs() {
        use super::{PersistedToolCall, TurnMetadata};

        let path = std::env::temp_dir().join(format!("focus-phase5-v34-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let store = Store::open(&path).expect("open");

        let version: i64 = store
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("user_version");
        assert!(version >= 34);

        // Idempotent re-run of migrate_v34 succeeds without error.
        store.migrate_v34().expect("idempotent v34");

        let agent = store
            .insert_agent(
                "Zero-Two",
                "pilot",
                Some("http://127.0.0.1:8642/v1"),
                Some(8642),
                None,
                None,
                None,
            )
            .expect("agent");
        store
            .set_agent_session(agent.id, "sess-agent-1")
            .expect("set agent session");

        let room = store.create_room("Conclave", "Test room").expect("room");
        store.add_room_agent(room.id, agent.id).expect("seat");
        store
            .set_room_agent_session(room.id, agent.id, "sess-room-1")
            .expect("set room session");

        let thread = store
            .open_scoped_thread("home", "home", agent.id)
            .expect("scoped thread");
        store
            .set_scoped_session(thread.id, "sess-scoped-1")
            .expect("set scoped session");

        // Role allowlist + empty content defense-in-depth.
        assert!(store
            .append_agent_message_with_meta(agent.id, "hacker", "nope", &TurnMetadata::default())
            .is_err());
        assert!(store
            .append_agent_message_with_meta(agent.id, "user", "   ", &TurnMetadata::default())
            .is_err());

        // Empty content allowed for assistant when reasoning or tool_calls exist (partial stop).
        let partial_meta = TurnMetadata {
            reasoning: Some("Thinking through the deployment steps".to_string()),
            tool_calls: vec![PersistedToolCall {
                id: "call_1".to_string(),
                name: "terminal".to_string(),
                status: "error".to_string(),
                summary: Some("Interrupted mid-command".to_string()),
                duration_ms: Some(1250),
            }],
            prompt_tokens: Some(420),
            completion_tokens: Some(88),
            elapsed_ms: Some(1400),
            stopped: true,
        };

        store
            .append_agent_message_with_meta(agent.id, "assistant", "", &partial_meta)
            .expect("append agent partial");
        let agent_msgs = store.agent_thread(agent.id).expect("agent_thread");
        assert_eq!(agent_msgs.len(), 1);
        assert_eq!(agent_msgs[0].content, "");
        assert_eq!(
            agent_msgs[0].reasoning.as_deref(),
            Some("Thinking through the deployment steps")
        );
        assert_eq!(agent_msgs[0].tool_calls.len(), 1);
        assert_eq!(agent_msgs[0].tool_calls[0].name, "terminal");
        assert_eq!(agent_msgs[0].prompt_tokens, Some(420));
        assert_eq!(agent_msgs[0].completion_tokens, Some(88));
        assert_eq!(agent_msgs[0].elapsed_ms, Some(1400));
        assert!(agent_msgs[0].stopped);

        // Room and Scoped metadata round-trip.
        let room_msgs = store
            .append_room_message_with_meta(room.id, "assistant", "Zero-Two", "", &partial_meta)
            .expect("append room partial");
        assert_eq!(room_msgs.len(), 1);
        assert!(room_msgs[0].stopped);
        assert_eq!(room_msgs[0].tool_calls.len(), 1);

        let scoped_msg = store
            .append_scoped_message_with_meta(thread.id, "assistant", "", &partial_meta)
            .expect("append scoped partial");
        assert!(scoped_msg.stopped);
        assert_eq!(scoped_msg.tool_calls.len(), 1);

        // Oversized tool_calls_json trims summaries to fit <= 64 KiB without failing insert.
        let big_tools: Vec<PersistedToolCall> = (0..64)
            .map(|i| PersistedToolCall {
                id: format!("c{i}"),
                name: "shell".to_string(),
                status: "ok".to_string(),
                summary: Some("x".repeat(4000)),
                duration_ms: Some(10),
            })
            .collect();
        let big_meta = TurnMetadata {
            tool_calls: big_tools,
            ..TurnMetadata::default()
        };
        store
            .append_agent_message_with_meta(agent.id, "assistant", "done", &big_meta)
            .expect("oversized tool_calls_json trimmed cleanly");
        let raw_json: String = store
            .conn
            .query_row(
                "SELECT tool_calls_json FROM agent_messages WHERE agent_id = ?1 ORDER BY id DESC LIMIT 1",
                [agent.id],
                |row| row.get(0),
            )
            .expect("raw tool_calls_json");
        assert!(raw_json.len() <= 64 * 1024);

        // Corrupted tool_calls_json fails open to empty Vec.
        store
            .conn
            .execute(
                "UPDATE agent_messages SET tool_calls_json = '{not valid json' WHERE agent_id = ?1",
                [agent.id],
            )
            .expect("corrupt json");
        let after_corrupt = store.agent_thread(agent.id).expect("fail-open read");
        assert!(after_corrupt[0].tool_calls.is_empty());

        // Clear verbs require valid parent and preserve hermes_session_id.
        assert!(store.clear_agent_messages(999_999).is_err());
        assert!(store.clear_room_messages(999_999).is_err());
        assert!(store.clear_scoped_thread_messages(999_999).is_err());

        store.clear_agent_messages(agent.id).expect("clear agent");
        assert!(store.agent_thread(agent.id).expect("empty agent").is_empty());
        let saved_agent = store
            .list_agents()
            .expect("list agents")
            .into_iter()
            .find(|a| a.id == agent.id)
            .expect("saved agent");
        assert_eq!(saved_agent.hermes_session_id.as_deref(), Some("sess-agent-1"));

        store.clear_room_messages(room.id).expect("clear room");
        assert!(store.room_thread(room.id).expect("empty room").is_empty());
        let seats = store.room_seats(room.id).expect("seats");
        assert_eq!(seats[0].hermes_session_id.as_deref(), Some("sess-room-1"));

        store
            .clear_scoped_thread_messages(thread.id)
            .expect("clear scoped");
        assert!(store
            .scoped_messages(thread.id)
            .expect("empty scoped")
            .is_empty());
        assert_eq!(
            store
                .scoped_thread(thread.id)
                .expect("scoped")
                .hermes_session_id
                .as_deref(),
            Some("sess-scoped-1")
        );

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn phase13_migrate_v38_calendar_duration_crud_sync_and_fail_closed() {
        use super::{
            ApplyOutcome, DecryptedRemoteDelta, EntityType, SyncCodec, SyncPayload,
            validate_calendar_duration,
        };
        let path = std::env::temp_dir().join(format!(
            "valdorian-phase13-v38-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");

        let version: i64 = store
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("user_version");
        assert!(version >= 38);
        // Idempotent re-run
        store.migrate_v38().expect("idempotent migrate_v38");

        // Canonical validator boundaries
        assert_eq!(validate_calendar_duration(None), Ok(None));
        assert_eq!(validate_calendar_duration(Some(1)), Ok(Some(1)));
        assert_eq!(validate_calendar_duration(Some(90)), Ok(Some(90)));
        assert_eq!(validate_calendar_duration(Some(1440)), Ok(Some(1440)));
        assert!(validate_calendar_duration(Some(0)).is_err());
        assert!(validate_calendar_duration(Some(-30)).is_err());
        assert!(validate_calendar_duration(Some(1441)).is_err());

        // CRUD with duration
        let ev = store
            .add_calendar_event_with_duration("2026-12-12", "task", "Deep Work", Some("09:00"), Some(90))
            .expect("add with duration");
        assert_eq!(ev.duration_minutes, Some(90));

        assert!(store
            .add_calendar_event_with_duration("2026-12-12", "task", "Bad Zero", Some("10:00"), Some(0))
            .is_err());
        assert!(store
            .add_calendar_event_with_duration("2026-12-12", "task", "Bad Over", Some("10:00"), Some(1441))
            .is_err());

        let updated = store
            .update_calendar_event_with_duration(ev.id, "Deep Work Updated", Some("09:30"), Some(120))
            .expect("update duration");
        assert_eq!(updated.duration_minutes, Some(120));

        assert!(store
            .update_calendar_event_with_duration(ev.id, "Bad", Some("09:30"), Some(-5))
            .is_err());

        let cleared = store
            .update_calendar_event_with_duration(ev.id, "Deep Work Cleared", Some("09:30"), None)
            .expect("clear duration");
        assert_eq!(cleared.duration_minutes, None);

        // SyncCodec encode/decode roundtrip + fail-closed
        let ev2 = store
            .add_calendar_event_with_duration("2026-12-13", "note", "Sync Duration", Some("14:00"), Some(45))
            .expect("add ev2");
        let encoded = SyncCodec::encode_row(&store.conn, EntityType::CalendarEvent, ev2.id)
            .expect("encode")
            .expect("some payload");
        let encoded_json = SyncCodec::to_json_string(&encoded).expect("encode json");
        let val: serde_json::Value = serde_json::from_str(&encoded_json).expect("parse json");
        let decoded = SyncCodec::decode_payload(EntityType::CalendarEvent, &val).expect("decode");
        match decoded {
            SyncPayload::CalendarEvent(p) => assert_eq!(p.duration_minutes, Some(45)),
            other => panic!("unexpected payload: {other:?}"),
        }

        // Legacy payload without duration_minutes decodes cleanly to None
        let legacy_val = serde_json::json!({
            "day": "2026-12-14",
            "kind": "note",
            "text": "Legacy",
            "at_time": "11:00"
        });
        let legacy_decoded =
            SyncCodec::decode_payload(EntityType::CalendarEvent, &legacy_val).expect("legacy");
        match legacy_decoded {
            SyncPayload::CalendarEvent(p) => assert_eq!(p.duration_minutes, None),
            other => panic!("unexpected payload: {other:?}"),
        }

        // Fail-closed SyncCodec::decode_payload on invalid duration_minutes
        for bad in [0i64, -1, 1441, 99999] {
            let bad_val = serde_json::json!({
                "day": "2026-12-14",
                "kind": "task",
                "text": "Bad",
                "at_time": "11:00",
                "duration_minutes": bad
            });
            assert!(
                SyncCodec::decode_payload(EntityType::CalendarEvent, &bad_val).is_err(),
                "expected decode_payload to reject duration_minutes={bad}"
            );
        }

        // apply_calendar_event INSERT, UPDATE, and fail-closed rejection
        let insert_delta = DecryptedRemoteDelta {
            delta_id: "d-cal-1".to_string(),
            entity_type: "calendar_event".to_string(),
            entity_sync_id: "cal-sync-13".to_string(),
            op: "upsert".to_string(),
            hlc: "2026-12-12T01:00:00.000Z-0001-peer".to_string(),
            base_hlc: None,
            device_name: "Peer".to_string(),
            payload: Some(serde_json::json!({
                "day": "2026-12-15",
                "kind": "task",
                "text": "Remote Block",
                "at_time": "08:00",
                "duration_minutes": 60
            })),
        };
        assert_eq!(
            store.apply_remote_delta(&insert_delta).expect("apply insert"),
            ApplyOutcome::Applied
        );
        let synced_ev = store
            .list_calendar_events()
            .expect("list")
            .into_iter()
            .find(|e| e.text == "Remote Block")
            .expect("remote block inserted");
        assert_eq!(synced_ev.duration_minutes, Some(60));

        let update_delta = DecryptedRemoteDelta {
            delta_id: "d-cal-2".to_string(),
            entity_type: "calendar_event".to_string(),
            entity_sync_id: "cal-sync-13".to_string(),
            op: "upsert".to_string(),
            hlc: "2026-12-12T02:00:00.000Z-0001-peer".to_string(),
            base_hlc: Some("2026-12-12T01:00:00.000Z-0001-peer".to_string()),
            device_name: "Peer".to_string(),
            payload: Some(serde_json::json!({
                "day": "2026-12-15",
                "kind": "task",
                "text": "Remote Block Longer",
                "at_time": "08:00",
                "duration_minutes": 180
            })),
        };
        assert_eq!(
            store.apply_remote_delta(&update_delta).expect("apply update"),
            ApplyOutcome::Applied
        );
        let synced_ev2 = store
            .list_calendar_events()
            .expect("list")
            .into_iter()
            .find(|e| e.id == synced_ev.id)
            .expect("remote block updated");
        assert_eq!(synced_ev2.duration_minutes, Some(180));

        let bad_delta = DecryptedRemoteDelta {
            delta_id: "d-cal-3".to_string(),
            entity_type: "calendar_event".to_string(),
            entity_sync_id: "cal-sync-13".to_string(),
            op: "upsert".to_string(),
            hlc: "2026-12-12T03:00:00.000Z-0001-peer".to_string(),
            base_hlc: Some("2026-12-12T02:00:00.000Z-0001-peer".to_string()),
            device_name: "Peer".to_string(),
            payload: Some(serde_json::json!({
                "day": "2026-12-15",
                "kind": "task",
                "text": "Invalid Duration",
                "at_time": "08:00",
                "duration_minutes": 1500
            })),
        };
        assert!(store.apply_remote_delta(&bad_delta).is_err());

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn phase13_reorder_focus_lines_validation_and_sync_outbox() {
        use super::SyncAccountState;
        let path = std::env::temp_dir().join(format!(
            "valdorian-phase13-focus-reorder-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");

        let l1 = store.add_focus_line("First").expect("l1");
        let l2 = store.add_focus_line("Second").expect("l2");
        let l3 = store.add_focus_line("Third").expect("l3");

        // Enable sync so reorder enqueues focus_line upsert deltas
        store
            .set_sync_account_state(&SyncAccountState {
                server_url: "https://sync.example.invalid".to_string(),
                account_id: "acct-p13".to_string(),
                username: "senju".to_string(),
                device_id: "dev-p13".to_string(),
                device_name: "Main".to_string(),
                is_owner: true,
                totp_enabled: false,
                using_local_http: false,
                signed_in_at: "2026-12-12T00:00:00Z".to_string(),
            })
            .expect("set sync");
        store.backfill_sync_ids("dev-p13", false).expect("backfill");
        let initial_outbox = store.list_outbox_batch(100).expect("outbox");
        let ack_ids: Vec<String> = initial_outbox.iter().map(|d| d.delta_id.clone()).collect();
        store.ack_outbox_deltas(&ack_ids).expect("ack");

        // Reject duplicates
        assert!(store.reorder_focus_lines(&[l1.id, l1.id]).is_err());
        // Reject > 512 items
        let too_many: Vec<i64> = (1..=513).collect();
        assert!(store.reorder_focus_lines(&too_many).is_err());

        // Reorder [l1, l3, l2] (ignoring non-existent id 999999)
        let reordered = store
            .reorder_focus_lines(&[l1.id, 999_999, l3.id, l2.id])
            .expect("reorder");
        let ids: Vec<i64> = reordered.iter().map(|l| l.id).collect();
        assert_eq!(ids, vec![l1.id, l3.id, l2.id]);
        assert_eq!(reordered[0].position, 0);
        assert_eq!(reordered[1].position, 1);
        assert_eq!(reordered[2].position, 2);

        // Verify persisted order
        let listed: Vec<i64> = store
            .list_focus_lines()
            .expect("list")
            .into_iter()
            .map(|l| l.id)
            .collect();
        assert_eq!(listed, vec![l1.id, l3.id, l2.id]);

        // Verify sync outbox received focus_line upsert deltas
        let outbox = store.list_outbox_batch(100).expect("outbox after reorder");
        let focus_deltas: Vec<_> = outbox
            .iter()
            .filter(|d| d.entity_type == "focus_line" && d.op == "upsert")
            .collect();
        assert!(
            !focus_deltas.is_empty(),
            "expected reorder_focus_lines to enqueue focus_line sync upserts"
        );

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn v39_agents_migration_identity_and_store_verbs() {
        use super::normalize_agent_identity;
        let path = std::env::temp_dir().join(format!(
            "valdorian-v39-agents-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");

        let version: i64 = store
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("user_version");
        assert!(version >= 39);
        // Idempotent re-run
        store.migrate_v39().expect("idempotent migrate_v39");

        // normalize_agent_identity tests
        assert_eq!(normalize_agent_identity(None, None), None);
        assert_eq!(normalize_agent_identity(Some("   "), None), None);
        assert_eq!(normalize_agent_identity(Some("not-a-url"), None), None);
        assert_eq!(
            normalize_agent_identity(Some("HTTP://192.0.2.1:8642/v1"), Some("default")),
            Some(("http://192.0.2.1:8642".to_string(), "".to_string()))
        );
        assert_eq!(
            normalize_agent_identity(Some("http://192.0.2.1:8642/v1"), None),
            Some(("http://192.0.2.1:8642".to_string(), "".to_string()))
        );
        assert_eq!(
            normalize_agent_identity(Some("http://192.0.2.1:8642/p/Frey/v1"), Some("default")),
            Some(("http://192.0.2.1:8642".to_string(), "frey".to_string()))
        );
        assert_eq!(
            normalize_agent_identity(Some("http://192.0.2.1:8642/v1"), Some("  Gabiru ")),
            Some(("http://192.0.2.1:8642".to_string(), "gabiru".to_string()))
        );

        // Insert agents and verify sequential position assignment
        let a1 = store
            .insert_agent(
                "RootBox",
                "Lead",
                Some("http://192.0.2.10:8642/v1"),
                Some(8642),
                Some("model-a"),
                Some("default"),
                Some("peers/box.env"),
            )
            .expect("insert a1");
        let a2 = store
            .insert_agent(
                "Frey",
                "Scout",
                Some("http://192.0.2.10:8642/p/frey/v1"),
                Some(8642),
                Some("model-b"),
                Some("frey"),
                Some("peers/box.env"),
            )
            .expect("insert a2");
        let a3 = store
            .insert_agent(
                "Other",
                "Worker",
                Some("http://192.0.2.20:8642/v1"),
                Some(8642),
                None,
                None,
                None,
            )
            .expect("insert a3");
        assert!(a1.position > 0);
        assert_eq!(a2.position, a1.position + 1);
        assert_eq!(a3.position, a2.position + 1);
        assert_eq!(a1.reasoning_effort, None);

        // find_duplicate_agent: "default" aliases "", URL slug matches profile, exclude_id works
        let dup_root = store
            .find_duplicate_agent("http://192.0.2.10:8642", "", None)
            .expect("find dup root")
            .expect("should match a1");
        assert_eq!(dup_root.id, a1.id);
        assert!(store
            .find_duplicate_agent("http://192.0.2.10:8642", "default", Some(a1.id))
            .expect("exclude self")
            .is_none());
        let dup_frey = store
            .find_duplicate_agent("http://192.0.2.10:8642", "FREY", None)
            .expect("find dup frey")
            .expect("should match a2");
        assert_eq!(dup_frey.id, a2.id);

        // set_agent_model_and_effort validation and persistence
        let updated = store
            .set_agent_model_and_effort(a1.id, Some("  claude-sonnet-4  "), Some("HIGH"))
            .expect("set model and effort");
        assert_eq!(updated.model.as_deref(), Some("claude-sonnet-4"));
        assert_eq!(updated.reasoning_effort.as_deref(), Some("high"));

        // update_agent must preserve reasoning_effort and position
        let after_update = store
            .update_agent(
                a1.id,
                "RootBox Renamed",
                "Lead",
                Some("http://192.0.2.10:8642/v1"),
                Some(8642),
                Some("claude-sonnet-4"),
                Some("default"),
                Some("peers/box.env"),
            )
            .expect("update_agent");
        assert_eq!(after_update.reasoning_effort.as_deref(), Some("high"));
        assert_eq!(after_update.position, a1.position);

        // Reject invalid reasoning_effort, overlong model, control chars in model
        assert!(store
            .set_agent_model_and_effort(a1.id, Some("ok"), Some("ultra"))
            .is_err());
        let long_model = "m".repeat(129);
        assert!(store
            .set_agent_model_and_effort(a1.id, Some(&long_model), None)
            .is_err());
        assert!(store
            .set_agent_model_and_effort(a1.id, Some("bad\nmodel"), None)
            .is_err());
        let cleared = store
            .set_agent_model_and_effort(a1.id, Some("  "), Some(""))
            .expect("clear model and effort");
        assert_eq!(cleared.model, None);
        assert_eq!(cleared.reasoning_effort, None);

        // reorder_agents: exact set required
        let all_ids: Vec<i64> = store.list_agents().expect("list").into_iter().map(|a| a.id).collect();
        assert!(store.reorder_agents(&[a1.id, a1.id]).is_err());
        assert!(store.reorder_agents(&[a1.id]).is_err());
        let mut with_extra = all_ids.clone();
        with_extra.push(999_999);
        assert!(store.reorder_agents(&with_extra).is_err());

        let mut reversed = all_ids.clone();
        reversed.reverse();
        let reordered = store.reorder_agents(&reversed).expect("reorder");
        let reordered_ids: Vec<i64> = reordered.iter().map(|a| a.id).collect();
        assert_eq!(reordered_ids, reversed);
        assert_eq!(reordered[0].position, 1);

        // set_agents_env_path_by_origin updates all matching origin agents only
        let count = store
            .set_agents_env_path_by_origin("http://192.0.2.10:8642", "peers/new-box.env")
            .expect("set env path");
        assert_eq!(count, 2);
        let listed = store.list_agents().expect("list after env update");
        for ag in &listed {
            if ag.id == a1.id || ag.id == a2.id {
                assert_eq!(ag.env_path.as_deref(), Some("peers/new-box.env"));
            } else if ag.id == a3.id {
                assert_eq!(ag.env_path, None);
            }
        }
        let cleared_count = store
            .set_agents_env_path_by_origin("http://192.0.2.10:8642", "")
            .expect("clear env path");
        assert_eq!(cleared_count, 2);

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn v40_migration_upgrade_from_v39_is_idempotent() {
        let path = std::env::temp_dir().join(format!(
            "valdorian-v40-upgrade-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");
        let version: i64 = store
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("user_version");
        assert!(version >= 40);
        assert!(store.list_books().expect("books").is_empty());

        // Simulate a v39 database by dropping the new table and rolling user_version back to 39,
        // then reopening to verify idempotent transactional v39 -> v40 upgrade.
        store
            .conn
            .execute_batch(
                "DROP TABLE IF EXISTS hermes_offline_outbox;
                 PRAGMA user_version = 39;",
            )
            .expect("simulate v39");
        drop(store);

        let upgraded = Store::open(&path).expect("reopen upgraded store");
        let upgraded_version: i64 = upgraded
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("upgraded user_version");
        assert!(upgraded_version >= 40);
        // Re-running migrate_v40 directly must be idempotent.
        upgraded.migrate_v40().expect("idempotent migrate_v40");

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn validate_forgejo_ref_enforces_traversal_safe_grammar() {
        use super::validate_forgejo_ref;
        assert_eq!(
            validate_forgejo_ref("  org-1/repo_name.rs#42  ").expect("valid ref"),
            "org-1/repo_name.rs#42"
        );
        assert_eq!(
            validate_forgejo_ref("a/b#1").expect("min ref"),
            "a/b#1"
        );
        assert_eq!(
            validate_forgejo_ref("a/b#99999999").expect("max number"),
            "a/b#99999999"
        );

        let seg64 = "a".repeat(64);
        assert!(validate_forgejo_ref(&format!("{seg64}/{seg64}#7")).is_ok());
        let seg65 = "a".repeat(65);
        assert!(validate_forgejo_ref(&format!("{seg65}/repo#7")).is_err());
        assert!(validate_forgejo_ref(&format!("owner/{seg65}#7")).is_err());

        for bad in [
            "",
            "owner/repo",
            "owner#1",
            "/repo#1",
            "owner/#1",
            "a/b/c#1",
            "./repo#1",
            "../repo#1",
            "owner/..#1",
            ".owner/repo#1",
            "owner./repo#1",
            "owner/.repo#1",
            "owner/repo.#1",
            "owner/repo#0",
            "owner/repo#100000000",
            "owner/repo#+1",
            "owner/repo#-5",
            "owner/repo#1a",
            "owner/repo#1#2",
            "owner name/repo#1",
        ] {
            assert!(
                validate_forgejo_ref(bad).is_err(),
                "expected invalid forgejo_ref to be rejected: {bad:?}"
            );
        }
    }

    #[test]
    fn board_card_forgejo_ref_crud_and_sync_fail_closed() {
        use super::{ApplyOutcome, DecryptedRemoteDelta, SyncAccountState};
        let path = std::env::temp_dir().join(format!(
            "valdorian-v40-forgejo-card-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");
        store
            .set_sync_account_state(&SyncAccountState {
                server_url: "https://sync.example.test".to_string(),
                account_id: "acct-1".to_string(),
                username: "tester".to_string(),
                device_id: "dev-1".to_string(),
                device_name: "TestBox".to_string(),
                is_owner: true,
                totp_enabled: false,
                using_local_http: false,
                signed_in_at: "2026-12-15T00:00:00Z".to_string(),
            })
            .expect("enable sync");
        store.backfill_sync_ids("dev-1", true).expect("backfill");

        let board = store.create_board("Factory").expect("board");
        let cols = store.list_columns(board.id).expect("cols");
        let card = store
            .add_board_card(board.id, cols[0].id, "Ship Wave 3")
            .expect("card");
        assert_eq!(card.forgejo_ref, None);

        assert!(store
            .set_board_card_forgejo_ref(card.id, Some("../evil/repo#1"))
            .is_err());

        let updated = store
            .set_board_card_forgejo_ref(card.id, Some("  senju/valdorian-desk#39  "))
            .expect("set forgejo_ref");
        assert_eq!(
            updated.forgejo_ref.as_deref(),
            Some("senju/valdorian-desk#39")
        );

        // Verify sync outbox captured the forgejo_ref payload.
        let outbox = store.list_outbox_batch(100).expect("outbox");
        let card_delta = outbox
            .iter()
            .rev()
            .find(|d| d.entity_type == "board_card" && d.op == "upsert")
            .expect("board_card delta");
        let payload: serde_json::Value =
            serde_json::from_str(card_delta.payload_json.as_deref().expect("payload json"))
                .expect("parse payload");
        assert_eq!(
            payload.get("forgejo_ref").and_then(|v| v.as_str()),
            Some("senju/valdorian-desk#39")
        );

        // Fail-closed remote sync delta with invalid forgejo_ref must be rejected.
        let mut poisoned_payload = payload.clone();
        poisoned_payload["forgejo_ref"] = serde_json::json!("../escape/repo#1");
        let poisoned_delta = DecryptedRemoteDelta {
            delta_id: "delta-poisoned".to_string(),
            entity_type: "board_card".to_string(),
            entity_sync_id: card_delta.entity_sync_id.clone(),
            op: "upsert".to_string(),
            hlc: "9999999999999:000001:remote".to_string(),
            base_hlc: None,
            device_name: "RemoteBox".to_string(),
            payload: Some(poisoned_payload),
        };
        assert!(
            store.apply_remote_delta(&poisoned_delta).is_err(),
            "malformed remote forgejo_ref must fail closed"
        );
        assert_eq!(
            store.board_card(card.id).expect("reload").forgejo_ref.as_deref(),
            Some("senju/valdorian-desk#39")
        );

        // Valid remote delta updates forgejo_ref cleanly.
        let mut valid_payload = payload;
        valid_payload["forgejo_ref"] = serde_json::json!("senju/valdorian-desk#213");
        let valid_delta = DecryptedRemoteDelta {
            delta_id: "delta-valid".to_string(),
            entity_type: "board_card".to_string(),
            entity_sync_id: card_delta.entity_sync_id.clone(),
            op: "upsert".to_string(),
            hlc: "9999999999999:000002:remote".to_string(),
            base_hlc: None,
            device_name: "RemoteBox".to_string(),
            payload: Some(valid_payload),
        };
        assert_eq!(
            store
                .apply_remote_delta(&valid_delta)
                .expect("apply valid"),
            ApplyOutcome::Applied
        );
        assert_eq!(
            store.board_card(card.id).expect("reload 2").forgejo_ref.as_deref(),
            Some("senju/valdorian-desk#213")
        );

        // Clearing via empty string or None sets forgejo_ref to None.
        let cleared = store
            .set_board_card_forgejo_ref(card.id, Some("   "))
            .expect("clear with spaces");
        assert_eq!(cleared.forgejo_ref, None);

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn mcp_audit_log_supports_optional_actor() {
        let path = std::env::temp_dir().join(format!(
            "valdorian-v40-mcp-actor-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");

        let log = store
            .append_mcp_audit("list_boards", "{}", "ok")
            .expect("append without actor");
        assert_eq!(log.len(), 1);
        assert_eq!(log[0].actor, None);

        let log = store
            .append_mcp_audit_with_actor(
                "add_board_card",
                "{}",
                "ok",
                Some("  External: Antigravity  "),
            )
            .expect("append with actor");
        assert_eq!(log.len(), 2);
        assert_eq!(log[1].actor.as_deref(), Some("External: Antigravity"));

        let log = store
            .append_mcp_audit_with_actor("list_rooms", "{}", "ok", Some("   "))
            .expect("append blank actor");
        assert_eq!(log.len(), 3);
        assert_eq!(log[2].actor, None);

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn offline_outbox_lifecycle_guards_cap_and_cascades() {
        let path = std::env::temp_dir().join(format!(
            "valdorian-v40-outbox-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");

        let agent1 = store
            .insert_agent(
                "Frey",
                "Scout",
                Some("HTTP://192.0.2.10:8642/p/frey/v1"),
                Some(8642),
                None,
                Some("frey"),
                None,
            )
            .expect("insert agent1");
        let agent2 = store
            .insert_agent(
                "CloudBox",
                "Lead",
                Some("https://hermes.example.test:8642/v1"),
                Some(8642),
                None,
                None,
                None,
            )
            .expect("insert agent2");
        let bad_agent = store
            .insert_agent("NoEndpoint", "Idle", None, None, None, None, None)
            .expect("insert bad_agent");
        let room = store.create_room("War Room", "Ops").expect("create room");

        // Fail-closed validation checks
        assert!(store
            .enqueue_offline_turn(999_999, "agent", None, "hello")
            .is_err());
        assert!(store
            .enqueue_offline_turn(bad_agent.id, "agent", None, "hello")
            .is_err());
        assert!(store
            .enqueue_offline_turn(agent1.id, "invalid", None, "hello")
            .is_err());
        assert!(store
            .enqueue_offline_turn(agent1.id, "agent", Some("1"), "hello")
            .is_err());
        assert!(store
            .enqueue_offline_turn(agent1.id, "room", None, "hello")
            .is_err());
        assert!(store
            .enqueue_offline_turn(agent1.id, "room", Some("  "), "hello")
            .is_err());
        assert!(store
            .enqueue_offline_turn(agent1.id, "scoped", Some("bad\nid"), "hello")
            .is_err());
        let long_scope = "s".repeat(129);
        assert!(store
            .enqueue_offline_turn(agent1.id, "scoped", Some(&long_scope), "hello")
            .is_err());
        assert!(store
            .enqueue_offline_turn(agent1.id, "agent", None, "   ")
            .is_err());
        let oversized_prompt = "x".repeat(32 * 1024 + 1);
        assert!(store
            .enqueue_offline_turn(agent1.id, "agent", None, &oversized_prompt)
            .is_err());

        // Authoritative gateway_origin normalization
        let item1 = store
            .enqueue_offline_turn(agent1.id, "agent", None, "First prompt")
            .expect("enqueue item1");
        assert_eq!(item1.gateway_origin, "http://192.0.2.10:8642");
        assert_eq!(item1.status, "queued");
        assert_eq!(item1.last_error, None);

        let room_id_str = room.id.to_string();
        let item2 = store
            .enqueue_offline_turn(agent2.id, "room", Some(&room_id_str), "Room prompt")
            .expect("enqueue item2");
        assert_eq!(item2.gateway_origin, "https://hermes.example.test:8642");

        let listed = store.list_offline_outbox().expect("list");
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].id, item1.id);
        assert_eq!(listed[1].id, item2.id);

        // Claim next item for agent1's gateway
        let claimed = store
            .claim_next_offline_outbox_item("http://192.0.2.10:8642/v1")
            .expect("claim")
            .expect("should claim item1");
        assert_eq!(claimed.id, item1.id);
        assert_eq!(claimed.status, "sending");
        assert!(store
            .claim_next_offline_outbox_item("http://192.0.2.10:8642")
            .expect("second claim")
            .is_none());

        // TOCTOU sending guards
        assert!(
            store
                .update_offline_outbox_prompt(item1.id, "Edited while sending")
                .is_err(),
            "cannot edit sending item"
        );
        assert!(
            !store
                .delete_offline_outbox_item(item1.id)
                .expect("delete sending returns false"),
            "cannot delete sending item"
        );

        // Startup/lock recovery transitions sending -> failed
        let recovered = store
            .recover_stale_sending_outbox_items()
            .expect("recover");
        assert_eq!(recovered, 1);
        let after_recover = store
            .list_offline_outbox()
            .expect("list after recover")
            .into_iter()
            .find(|i| i.id == item1.id)
            .expect("item1 present");
        assert_eq!(after_recover.status, "failed");
        assert_eq!(
            after_recover.last_error.as_deref(),
            Some("Interrupted before delivery")
        );

        // Editing a failed item re-queues it and clears last_error
        let requeued = store
            .update_offline_outbox_prompt(item1.id, "Updated prompt")
            .expect("edit failed item");
        assert_eq!(requeued.prompt, "Updated prompt");
        assert_eq!(requeued.status, "queued");
        assert_eq!(requeued.last_error, None);

        // Status validation & 240-char error cap
        assert!(store
            .update_offline_outbox_status(item1.id, "bogus", None)
            .is_err());
        let long_err = "e".repeat(300);
        let failed = store
            .update_offline_outbox_status(item1.id, "failed", Some(&long_err))
            .expect("mark failed");
        assert_eq!(failed.status, "failed");
        assert_eq!(failed.last_error.as_deref().map(str::len), Some(240));

        // Cascade delete on delete_room removes only matching room items
        store.delete_room(room.id).expect("delete room");
        let after_room_del = store.list_offline_outbox().expect("list after room del");
        assert_eq!(after_room_del.len(), 1);
        assert_eq!(after_room_del[0].id, item1.id);

        // Cascade delete on delete_agent removes matching agent items
        store.delete_agent(agent1.id).expect("delete agent1");
        assert!(store.list_offline_outbox().expect("list after agent del").is_empty());

        // Cap of 50 total rows
        for i in 0..50 {
            store
                .enqueue_offline_turn(agent2.id, "agent", None, &format!("Prompt {i}"))
                .expect("enqueue within cap");
        }
        assert!(
            store
                .enqueue_offline_turn(agent2.id, "agent", None, "Prompt 51")
                .is_err(),
            "51st outbox item must be rejected"
        );

        // Deleting one frees a slot
        let first_id = store.list_offline_outbox().expect("list 50")[0].id;
        assert!(store.delete_offline_outbox_item(first_id).expect("delete queued"));
        assert!(!store.delete_offline_outbox_item(first_id).expect("delete missing"));
        store
            .enqueue_offline_turn(agent2.id, "agent", None, "Prompt 51 ok")
            .expect("enqueue after delete");

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn v41_sync_quarantine_table_and_sanitized_decode_field_paths() {
        use super::{ApplyOutcome, DecryptedRemoteDelta};
        let path = std::env::temp_dir().join(format!(
            "valdorian-v41-sync-quarantine-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");
        let version: i64 = store
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("user_version");
        assert!(version >= 41);
        store.migrate_v41().expect("idempotent migrate_v41");

        // Null `title` on a board_card returns Quarantined with sanitized field path (no user text).
        let null_title = DecryptedRemoteDelta {
            delta_id: "d-null-title".to_string(),
            entity_type: "board_card".to_string(),
            entity_sync_id: "c7f3eb25-9c9f-4116-a382-df5be4a568a6".to_string(),
            op: "upsert".to_string(),
            hlc: "1765320001000:000001:peer".to_string(),
            base_hlc: None,
            device_name: "OldLaptop".to_string(),
            payload: Some(serde_json::json!({
                "board_sync_id": "b-1",
                "column_sync_id": "c-1",
                "title": null,
                "description": "SUPER_SECRET_USER_BODY",
                "lane": "default"
            })),
        };
        let outcome = store.apply_remote_delta(&null_title).expect("quarantined");
        assert_eq!(
            outcome,
            ApplyOutcome::Quarantined {
                field_path: "board_card.title".to_string(),
            }
        );

        // Null `lane` on a board_card returns Quarantined with board_card.lane.
        let null_lane = DecryptedRemoteDelta {
            delta_id: "d-null-lane".to_string(),
            entity_type: "board_card".to_string(),
            entity_sync_id: "c7f3eb25-9c9f-4116-a382-df5be4a568a6".to_string(),
            op: "upsert".to_string(),
            hlc: "1765320002000:000001:peer".to_string(),
            base_hlc: None,
            device_name: "OldLaptop".to_string(),
            payload: Some(serde_json::json!({
                "board_sync_id": "b-1",
                "column_sync_id": "c-1",
                "title": "Secret Card Title",
                "lane": null
            })),
        };
        let outcome_lane = store.apply_remote_delta(&null_lane).expect("quarantined");
        assert_eq!(
            outcome_lane,
            ApplyOutcome::Quarantined {
                field_path: "board_card.lane".to_string(),
            }
        );

        // Record & list quarantine metadata (no payload body column exists).
        store
            .record_sync_quarantine(
                42,
                "board_card",
                "c7f3eb25-9c9f-4116-a382-df5be4a568a6",
                "board_card.title",
            )
            .expect("record quarantine");
        let rows = store.list_sync_quarantine().expect("list quarantine");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].seq, 42);
        assert_eq!(rows[0].entity_type, "board_card");
        assert_eq!(rows[0].entity_sync_id, "c7f3eb25-9c9f-4116-a382-df5be4a568a6");
        assert_eq!(rows[0].field_path, "board_card.title");
        assert!(!rows[0].quarantined_at.is_empty());

        // clear_sync_state removes quarantine records on sign-out/switch.
        store.clear_sync_state().expect("clear sync state");
        assert!(store.list_sync_quarantine().expect("empty after clear").is_empty());

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn board_card_writer_guard_refuses_blank_parent_sync_ids() {
        use super::sync_codec::{BoardCardPayload, EntityType, SyncCodec, SyncPayload};
        use crate::db::SyncAccountState;

        let path = std::env::temp_dir().join(format!(
            "focus-card-writer-guard-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");

        // 1. SyncCodec::to_json_string must reject blank/whitespace board_sync_id or column_sync_id.
        let make_payload = |board_sid: &str, col_sid: &str| {
            SyncPayload::BoardCard(BoardCardPayload {
                board_sync_id: board_sid.to_string(),
                column_sync_id: col_sid.to_string(),
                title: "Guard Test".to_string(),
                description: None,
                position: 0,
                lane: "default".to_string(),
                card_date: None,
                at_time: None,
                card_type: "simple".to_string(),
                completed_at: None,
                archived_at: None,
                diablo_marked_at: None,
                cadence: None,
                assignee: None,
                assignees: None,
                external_source: None,
                external_key: None,
                agent_pulse: None,
                pulse_note: None,
                pulse_updated_at: None,
                forgejo_ref: None,
                linked_doc_kind: None,
                linked_doc_ref: None,
                priority: None,
                remind_minutes: None,
                reminded_at: None,
                created_at: None,
                updated_at: None,
            })
        };
        for (b_sid, c_sid) in [
            ("", "col-1"),
            ("   ", "col-1"),
            ("board-1", ""),
            ("board-1", " \t "),
        ] {
            let err = SyncCodec::to_json_string(&make_payload(b_sid, c_sid))
                .expect_err("blank parent sync_id must fail serialization");
            assert_eq!(
                err,
                "Cannot serialize board_card without board_sync_id and column_sync_id"
            );
        }
        assert!(SyncCodec::to_json_string(&make_payload("board-1", "col-1")).is_ok());

        // 2. SyncCodec::encode_row must return Ok(None) when parent board or column sync_id is NULL/blank/whitespace.
        let board = store.create_board("Guard Board").expect("create board");
        let cols = store.list_columns(board.id).expect("list columns");
        let col_id = cols[0].id;
        let card = store
            .add_board_card(board.id, col_id, "Card Without Parent Sync ID")
            .expect("add card");

        // Enable sync so local card mutations attempt to enqueue into sync_outbox.
        store
            .set_sync_account_state(&SyncAccountState {
                server_url: "https://sync.example.invalid".to_string(),
                using_local_http: false,
                account_id: "acct-guard".to_string(),
                username: "guard".to_string(),
                is_owner: true,
                totp_enabled: false,
                device_id: "dev-guard".to_string(),
                device_name: "GuardRig".to_string(),
                signed_in_at: "2026-12-16T00:00:00Z".to_string(),
            })
            .expect("enable sync");

        for (board_sid, col_sid) in [
            (None, Some("col-sync-1")),
            (Some(""), Some("col-sync-1")),
            (Some("   "), Some("col-sync-1")),
            (Some("board-sync-1"), None),
            (Some("board-sync-1"), Some("")),
            (Some("board-sync-1"), Some("  \t ")),
        ] {
            store
                .conn
                .execute(
                    "UPDATE boards SET sync_id = ?1 WHERE id = ?2",
                    rusqlite::params![board_sid, board.id],
                )
                .expect("update board sync_id");
            store
                .conn
                .execute(
                    "UPDATE board_columns SET sync_id = ?1 WHERE id = ?2",
                    rusqlite::params![col_sid, col_id],
                )
                .expect("update column sync_id");

            let encoded = SyncCodec::encode_row(&store.conn, EntityType::BoardCard, card.id)
                .expect("encode_row");
            assert!(
                encoded.is_none(),
                "encode_row must refuse board_card when board_sync_id={board_sid:?}, column_sync_id={col_sid:?}"
            );

            // Mutating the card while sync is active must never enqueue a poison board_card delta into sync_outbox.
            store
                .update_board_card(card.id, "Mutated While Missing Parent Sync ID")
                .expect("update card");
            let outbox = store.list_outbox_batch(50).expect("list outbox");
            assert!(
                !outbox.iter().any(|d| d.entity_type == "board_card"),
                "poison board_card delta must never enter sync_outbox"
            );
        }

        // Once both parent sync_ids are valid, encode_row succeeds and trims cleanly.
        store
            .conn
            .execute(
                "UPDATE boards SET sync_id = 'board-sync-ok' WHERE id = ?1",
                rusqlite::params![board.id],
            )
            .expect("valid board sync_id");
        store
            .conn
            .execute(
                "UPDATE board_columns SET sync_id = 'col-sync-ok' WHERE id = ?1",
                rusqlite::params![col_id],
            )
            .expect("valid col sync_id");
        let encoded = SyncCodec::encode_row(&store.conn, EntityType::BoardCard, card.id)
            .expect("encode_row valid")
            .expect("payload present");
        match encoded {
            SyncPayload::BoardCard(p) => {
                assert_eq!(p.board_sync_id, "board-sync-ok");
                assert_eq!(p.column_sync_id, "col-sync-ok");
            }
            other => panic!("expected BoardCard payload, got {other:?}"),
        }

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn checkpoint_wal_passive_succeeds_cleanly() {
        let path = std::env::temp_dir().join(format!(
            "focus-wal-checkpoint-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");
        let _ = store.create_board("WAL Board").expect("create board");
        store
            .checkpoint_wal_passive()
            .expect("passive WAL checkpoint succeeds");
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(path.with_extension("db-wal"));
        let _ = std::fs::remove_file(path.with_extension("db-shm"));
    }

    fn temp_wave3_store(label: &str) -> (Store, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!(
            "focus-wave3-s1-{label}-{}.db",
            uuid::Uuid::new_v4()
        ));
        let store = Store::open(&path).expect("open store");
        (store, path)
    }

    fn cleanup_wave3_store(path: &std::path::Path) {
        let _ = std::fs::remove_file(path);
        let _ = std::fs::remove_file(path.with_extension("db-wal"));
        let _ = std::fs::remove_file(path.with_extension("db-shm"));
    }

    #[test]
    fn wave3_schema_v42_creates_expected_indexes() {
        let (store, path) = temp_wave3_store("v42");
        let version: i64 = store
            .conn
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .expect("user_version");
        assert!(version >= 42);
        for idx in [
            "idx_board_cards_board_id",
            "idx_boards_group_id",
            "idx_mcp_audit_log_outcome_id",
        ] {
            let exists: i64 = store
                .conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = ?1",
                    [idx],
                    |r| r.get(0),
                )
                .expect("query index");
            assert_eq!(exists, 1, "missing index {idx}");
        }
        cleanup_wave3_store(&path);
    }

    #[test]
    fn wave3_mcp_audit_record_paginate_filter_and_actors() {
        let (store, path) = temp_wave3_store("audit");
        assert!(store.record_mcp_audit("t", "{}", "bogus", None).is_err());
        let id1 = store.record_mcp_audit("t1", "{}", "ok", None).expect("r1");
        let id2 = store
            .record_mcp_audit("t2", "{}", "pending", Some("Agent #3"))
            .expect("r2");
        let id3 = store
            .record_mcp_audit("t3", "{}", "stale", Some("External: ci"))
            .expect("r3");
        let _id4 = store
            .record_mcp_audit("t4", "{}", "ok", Some("Agent #3"))
            .expect("r4");
        assert!(id1 < id2 && id2 < id3);

        let page1 = store
            .list_mcp_audit_log(2, None, None, None)
            .expect("page1");
        assert_eq!(page1.len(), 2);
        assert_eq!(page1[0].tool_name, "t4");
        assert_eq!(page1[1].tool_name, "t3");

        let page2 = store
            .list_mcp_audit_log(2, Some(page1[1].id), None, None)
            .expect("page2");
        assert_eq!(page2.len(), 2);
        assert_eq!(page2[0].tool_name, "t2");
        assert_eq!(page2[1].tool_name, "t1");

        let shared = store
            .list_mcp_audit_log(25, None, None, Some("__shared__"))
            .expect("shared");
        assert_eq!(shared.len(), 1);
        assert_eq!(shared[0].tool_name, "t1");

        let pending = store
            .list_mcp_audit_log(25, None, Some("pending"), None)
            .expect("pending");
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].actor.as_deref(), Some("Agent #3"));

        assert!(store
            .list_mcp_audit_log(25, None, Some("invalid"), None)
            .is_err());

        let actors = store.list_mcp_audit_actors().expect("actors");
        assert_eq!(actors, vec!["Agent #3", "External: ci"]);
        cleanup_wave3_store(&path);
    }

    #[test]
    fn wave3_mcp_guard_covers_five_new_targets_and_rejects_soft_deleted() {
        let (store, path) = temp_wave3_store("guards");
        let tpl = store
            .create_board_template("Sprint", &["Todo".to_string(), "Done".to_string()])
            .expect("tpl");
        let assignee = store
            .create_board_assignee("Alex Rivera", Some("person"))
            .expect("assignee");
        let focus_line = store.add_focus_line("Ship Wave 3").expect("focus line");
        let _sitting = store.save_focus_sitting("Deep work").expect("sitting");
        let mastery = store
            .upsert_mastery_item(&crate::MasteryItemInput {
                id: None,
                title: "FSRS".to_string(),
                prompt: "What is stability?".to_string(),
                reference_answer: Some("Interval length at R=0.9".to_string()),
                source_ref: None,
                rung: Some(1),
            })
            .expect("mastery");

        for (name, id) in [
            ("board_template", tpl.id),
            ("board_assignee", assignee.id),
            ("focus_line", focus_line.id),
            ("focus_sitting", 1),
            ("mastery_item", mastery.id),
        ] {
            let target = McpGuardTarget::from_name(name).expect("target");
            let guard = store.mcp_guard(target, id).expect("guard live");
            assert!(!guard.updated_at.is_empty(), "empty stamp for {name}");
            assert_eq!(guard.child_count, 0);
        }

        // Enable sync so deletes soft-delete rows with deleted_at IS NOT NULL.
        store
            .set_sync_account_state(&crate::SyncAccountState {
                server_url: "https://sync.example.invalid".to_string(),
                account_id: "acct-1".to_string(),
                username: "owner".to_string(),
                device_id: "dev-1".to_string(),
                device_name: "Desk".to_string(),
                is_owner: true,
                totp_enabled: false,
                using_local_http: false,
                signed_in_at: "2026-12-26T00:00:00.000Z".to_string(),
            })
            .expect("sync state");
        store.delete_board_template(tpl.id).expect("del tpl");
        store.delete_board_assignee(assignee.id).expect("del assignee");
        store.delete_focus_line(focus_line.id).expect("del focus");
        store.delete_mastery_item(mastery.id).expect("del mastery");

        assert!(store.mcp_guard(McpGuardTarget::BoardTemplate, tpl.id).is_err());
        assert!(store.mcp_guard(McpGuardTarget::BoardAssignee, assignee.id).is_err());
        assert!(store.mcp_guard(McpGuardTarget::FocusLine, focus_line.id).is_err());
        assert!(store.mcp_guard(McpGuardTarget::MasteryItem, mastery.id).is_err());
        cleanup_wave3_store(&path);
    }

    #[test]
    fn wave3_focus_pinned_card_rejects_deleted_and_legacy_import_enqueues_sync() {
        let (store, path) = temp_wave3_store("focus");
        let board = store.create_board("Focus").expect("board");
        let col = store.list_columns(board.id).expect("cols")[0].id;
        let card = store.add_board_card(board.id, col, "Pinned").expect("card");
        store
            .conn
            .execute(
                "UPDATE board_cards SET deleted_at = '2026-12-26T00:00:00.000Z' WHERE id = ?1",
                [card.id],
            )
            .expect("soft delete");
        assert!(store.set_focus_pinned_card(Some(card.id)).is_err());

        store
            .set_sync_account_state(&crate::SyncAccountState {
                server_url: "https://sync.example.invalid".to_string(),
                account_id: "acct-2".to_string(),
                username: "owner".to_string(),
                device_id: "dev-2".to_string(),
                device_name: "Desk".to_string(),
                is_owner: true,
                totp_enabled: false,
                using_local_http: false,
                signed_in_at: "2026-12-26T00:00:00.000Z".to_string(),
            })
            .expect("sync state");
        let imported = store
            .import_focus_legacy(
                &[
                    ("First legacy".to_string(), false),
                    ("Second legacy".to_string(), true),
                ],
                "Sitting note",
            )
            .expect("import");
        assert_eq!(imported.len(), 2);
        let deltas = store.list_outbox_batch(50).expect("outbox");
        let focus_line_count = deltas.iter().filter(|d| d.entity_type == "focus_line").count();
        let sitting_count = deltas.iter().filter(|d| d.entity_type == "focus_sitting").count();
        assert_eq!(focus_line_count, 2);
        assert_eq!(sitting_count, 1);
        cleanup_wave3_store(&path);
    }

    #[test]
    fn wave3_copy_board_enqueues_parent_before_child_outbox_deltas() {
        let (store, path) = temp_wave3_store("copy-board");
        let board = store.create_board("Orig").expect("board");
        let col = store.list_columns(board.id).expect("cols")[0].id;
        let _ = store.add_board_card(board.id, col, "Task A").expect("card");
        store
            .set_sync_account_state(&crate::SyncAccountState {
                server_url: "https://sync.example.invalid".to_string(),
                account_id: "acct-3".to_string(),
                username: "owner".to_string(),
                device_id: "dev-3".to_string(),
                device_name: "Desk".to_string(),
                is_owner: true,
                totp_enabled: false,
                using_local_http: false,
                signed_in_at: "2026-12-26T00:00:00.000Z".to_string(),
            })
            .expect("sync state");
        let copied = store.copy_board(board.id, board.group_id).expect("copy");
        assert_ne!(copied.id, board.id);
        let deltas = store.list_outbox_batch(50).expect("outbox");
        let b_idx = deltas.iter().position(|d| d.entity_type == "board").expect("board");
        let c_idx = deltas
            .iter()
            .position(|d| d.entity_type == "board_column")
            .expect("col");
        let card_idx = deltas
            .iter()
            .position(|d| d.entity_type == "board_card")
            .expect("card");
        assert!(b_idx < c_idx && c_idx < card_idx);
        cleanup_wave3_store(&path);
    }

    #[test]
    fn wave3_patch_board_card_and_search_board_cards_and_bulk_case_dedupe() {
        let (store, path) = temp_wave3_store("cards");
        let board = store.create_board("Work").expect("board");
        let cols = store.list_columns(board.id).expect("cols");
        let card = store.add_board_card(board.id, cols[0].id, "Initial 100%_done\\now").expect("card");
        let card = store
            .set_board_card_assignees(
                card.id,
                &["alpha".to_string(), "beta".to_string(), "gamma".to_string()],
            )
            .expect("assignees");
        assert_eq!(card.assignees, vec!["alpha", "beta", "gamma"]);

        // Move column without assignees preserves co-assignees 2-5.
        let patched = store
            .patch_board_card(
                card.id,
                &super::BoardCardPatch {
                    column_id: Some(cols[1].id),
                    card_type: Some("advanced".to_string()),
                    card_date: super::FieldPatch::Set("2026-12-26".to_string()),
                    at_time: super::FieldPatch::Set("09:30".to_string()),
                    cadence: super::FieldPatch::Set("week".to_string()),
                    priority: super::FieldPatch::Set(5),
                    ..Default::default()
                },
            )
            .expect("patch 1");
        assert_eq!(patched.column_id, cols[1].id);
        assert_eq!(patched.assignees, vec!["alpha", "beta", "gamma"]);
        assert_eq!(patched.card_date.as_deref(), Some("2026-12-26"));
        assert_eq!(patched.at_time.as_deref(), Some("09:30"));

        // Toggling card_type back to simple never clears stored date/time.
        let toggled = store
            .patch_board_card(
                card.id,
                &super::BoardCardPatch {
                    card_type: Some("simple".to_string()),
                    completed: Some(true), // recurring week card advances date instead of completing
                    ..Default::default()
                },
            )
            .expect("patch 2");
        assert_eq!(toggled.card_type, "simple");
        assert_eq!(toggled.card_date.as_deref(), Some("2027-01-02"));
        assert_eq!(toggled.at_time.as_deref(), Some("09:30"));
        assert!(toggled.completed_at.is_none());

        // Case-insensitive Add dedupe in bulk_update_board_cards.
        store
            .conn
            .execute(
                "UPDATE board_cards SET assignee = 'Alpha', assignees_json = '[\"Alpha\",\"Beta\"]' WHERE id = ?1",
                [card.id],
            )
            .expect("legacy mixed case");
        let bulk = store
            .bulk_update_board_cards(
                board.id,
                &[card.id],
                crate::BulkCardPatch::UpdateAssignees {
                    mode: crate::BulkAssigneeMode::Add,
                    assignees: vec!["ALPHA".to_string(), "delta".to_string()],
                },
            )
            .expect("bulk add");
        assert_eq!(bulk.updated_count, 1);
        let reloaded = store.board_card(card.id).expect("reload");
        assert_eq!(reloaded.assignees, vec!["alpha", "beta", "delta"]);

        // Escaped search matches literal 100%_done\now and rejects >200 chars.
        let hits = store
            .search_board_cards("100%_done\\now", Some(board.id), Some("delta"), false, false, 10)
            .expect("search");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, card.id);
        let miss = store
            .search_board_cards("100XXdone", Some(board.id), None, false, false, 10)
            .expect("search miss");
        assert!(miss.is_empty());
        assert!(store
            .search_board_cards(&"x".repeat(201), None, None, false, false, 10)
            .is_err());

        // Explicit empty assignees clears.
        let cleared = store
            .patch_board_card(
                card.id,
                &super::BoardCardPatch {
                    assignees: Some(Vec::new()),
                    ..Default::default()
                },
            )
            .expect("clear assignees");
        assert!(cleared.assignees.is_empty());
        cleanup_wave3_store(&path);
    }

    #[test]
    fn wave3_calendar_draft_and_reader_fixes() {
        let (store, path) = temp_wave3_store("misc");
        let ev = store
            .add_calendar_event_with_duration("2026-12-26", "task", "Standup", Some("09:00"), Some(30))
            .expect("ev");
        let moved = store
            .patch_calendar_event(
                ev.id,
                Some("2026-12-27"),
                None,
                super::FieldPatch::Unchanged,
                super::FieldPatch::Clear,
            )
            .expect("patch ev");
        assert_eq!(moved.day, "2026-12-27");
        assert_eq!(moved.text, "Standup");
        assert_eq!(moved.at_time.as_deref(), Some("09:00"));
        assert_eq!(moved.duration_minutes, None);

        let range = store
            .list_calendar_events_range(Some("2026-12-27"), Some("2026-12-27"), 10)
            .expect("range");
        assert_eq!(range.len(), 1);
        let empty_range = store
            .list_calendar_events_range(Some("2026-12-26"), Some("2026-12-26"), 10)
            .expect("empty range");
        assert!(empty_range.is_empty());

        // Draft patch preserves omitted metadata, errors on missing explicit id, and round-trips special chars.
        let draft = store
            .patch_draft(
                None,
                "Note",
                "Body",
                super::FieldPatch::Set("Journal".to_string()),
                super::FieldPatch::Set(vec!["a\"b".to_string(), "c\\d".to_string()]),
            )
            .expect("draft create");
        assert_eq!(draft.folder, "Journal");
        assert_eq!(draft.tags, vec!["a\"b", "c\\d"]);
        let draft2 = store
            .patch_draft(
                Some(draft.id),
                "Note 2",
                "Body 2",
                super::FieldPatch::Unchanged,
                super::FieldPatch::Unchanged,
            )
            .expect("draft preserve");
        assert_eq!(draft2.folder, "Journal");
        assert_eq!(draft2.tags, vec!["a\"b", "c\\d"]);
        assert!(store
            .patch_draft(
                Some(999_999),
                "Missing",
                "Body",
                super::FieldPatch::Unchanged,
                super::FieldPatch::Unchanged,
            )
            .is_err());

        // Book status allowlist enforced inside update_book.
        let book = store.add_book("Dune", "Frank Herbert").expect("book");
        assert!(store
            .update_book(book.id, "Dune", "Frank Herbert", "bogus", None, None)
            .is_err());
        let updated = store
            .update_book(book.id, "Dune", "Frank Herbert", "finished", None, None)
            .expect("valid status");
        assert_eq!(updated.status, "finished");
        let note = store.add_book_note(book.id, "Spice", "Ch 1").expect("note");
        assert_eq!(note.content, "Spice");
        let hl = store
            .add_book_highlight(book.id, "Fear is the mind-killer", "Ch 1")
            .expect("hl");
        assert_eq!(hl.text, "Fear is the mind-killer");

        cleanup_wave3_store(&path);
    }

    #[test]
    fn wave4_wal_readonly_focus_sitting_fts5_draft_summaries_and_board_snapshot() {
        let (writer, path) = temp_wave3_store("wal-fts5");
        let version: i64 = writer
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("user_version");
        assert!(version >= 43, "expected user_version >= 43, got {version}");

        // Verify FTS5 module is enabled.
        let has_fts5: i64 = writer
            .conn
            .query_row(
                "SELECT COUNT(*) FROM pragma_compile_options WHERE compile_options LIKE '%FTS5%'",
                [],
                |row| row.get(0),
            )
            .expect("fts5 pragma");
        assert!(has_fts5 > 0, "bundled SQLite must enable FTS5");

        // Verify synchronous=NORMAL on writer.
        let sync_mode: i64 = writer
            .conn
            .pragma_query_value(None, "synchronous", |row| row.get(0))
            .expect("synchronous");
        assert_eq!(sync_mode, 1, "synchronous should be NORMAL (1)");

        // Read-only focus_sitting on empty DB (row 1 absent) and archived pinned card.
        let ro = Store::open_readonly(&path).expect("open readonly");
        let empty_sitting = ro.focus_sitting().expect("readonly empty sitting");
        assert_eq!(empty_sitting.id, 1);
        assert_eq!(empty_sitting.pinned_card_id, None);
        assert!(ro.add_focus_line("should fail").is_err(), "readonly must reject writes");

        let board = writer.create_board("SnapBoard").expect("board");
        let col = writer.list_columns(board.id).expect("cols")[0].clone();
        let card = writer.add_board_card(board.id, col.id, "Custodes Plan").expect("card");
        let card_id = card.id;
        writer.set_focus_pinned_card(Some(card_id)).expect("pin");
        assert_eq!(ro.focus_sitting().expect("ro pinned").pinned_card_id, Some(card_id));
        writer.archive_board_card(card_id).expect("archive");
        assert_eq!(ro.focus_sitting().expect("ro archived pin").pinned_card_id, None);

        // BoardSnapshot truncation & archived toggle.
        let snap = ro
            .get_board_snapshot(board.id, true, Some(500), Some(200))
            .expect("snapshot");
        assert_eq!(snap.board.id, board.id);
        assert_eq!(snap.cards.len(), 0);
        assert_eq!(snap.archived_cards.as_ref().map(Vec::len), Some(1));
        assert!(!snap.cards_truncated);
        assert!(!snap.archived_truncated);
        let snap_no_arch = ro
            .get_board_snapshot(board.id, false, None, None)
            .expect("snapshot no arch");
        assert!(snap_no_arch.archived_cards.is_none());

        // Safe positive-allowlist FTS5 query builder.
        assert_eq!(
            super::build_fts5_prefix_query("alpha \"OR\" NOT* (beta): +gamma^ {x}"),
            Some("\"alpha\"* \"OR\"* \"NOT\"* \"beta\"* \"gamma\"* \"x\"*".to_string())
        );
        assert_eq!(super::build_fts5_prefix_query("!!!%%%"), None);
        let many_words = (0..25).map(|i| format!("w{i}")).collect::<Vec<_>>().join(" ");
        let built = super::build_fts5_prefix_query(&many_words).expect("many");
        assert_eq!(built.split_whitespace().count(), 16);

        // Drafts FTS5 + infix fallback + DraftSummary frontmatter parsing.
        let d1 = writer
            .save_draft(
                None,
                "Decision Note",
                "---\nreviewDate: 2026-12-30\n---\nThis mentions Custodes and android order nearby.",
            )
            .expect("d1");
        let _d2 = writer
            .save_draft(None, "Bad Date", "---\nreviewDate: 2026-02-30\n---\nPlain prose.")
            .expect("d2");
        let summaries = ro.list_draft_summaries(None, 0).expect("summaries");
        let s1 = summaries.iter().find(|s| s.id == d1.id).expect("s1");
        assert_eq!(s1.review_date.as_deref(), Some("2026-12-30"));
        assert!(!s1.excerpt.contains("reviewDate:"));
        assert_eq!(s1.word_count, 7);
        let s2 = summaries.iter().find(|s| s.title == "Bad Date").expect("s2");
        assert_eq!(s2.review_date, None);
        // Prefix + infix fallback.
        assert_eq!(ro.list_draft_summaries(Some("android"), 10).expect("fts").len(), 1);
        assert_eq!(ro.list_draft_summaries(Some("stodes"), 10).expect("infix").len(), 1);

        // Library FTS5 includes source_url, notes, highlights.
        let book = writer
            .add_book_with_source("Meditations", "Marcus Aurelius", "url", "", "https://example.test/stoic")
            .expect("book");
        writer.add_book_note(book.id, "Inner citadel reflection", "Book IV").expect("note");
        writer.add_book_highlight(book.id, "Waste no more time arguing", "Book X").expect("hl");
        assert_eq!(ro.search_library("example.test").expect("url").books.len(), 1);
        assert_eq!(ro.search_library("citadel").expect("note").notes.len(), 1);
        assert_eq!(ro.search_library("arguing").expect("hl").highlights.len(), 1);

        // Board cards FTS5 excludes lane ("today" must not match lane alone).
        let c2 = writer.add_board_card(board.id, col.id, "Alpha Task").expect("c2");
        let lane_hits = ro
            .search_board_cards(&col.name, Some(board.id), None, false, false, 10)
            .expect("lane search");
        assert!(lane_hits.is_empty(), "board_cards_fts must exclude lane");
        let title_hits = ro
            .search_board_cards("Alpha", Some(board.id), None, false, false, 10)
            .expect("title search");
        assert_eq!(title_hits.len(), 1);
        assert_eq!(title_hits[0].id, c2.id);

        // Verify delete trigger removes row from FTS5.
        writer.delete_draft(d1.id).expect("del draft");
        assert!(ro.list_draft_summaries(Some("Custodes"), 10).expect("after del").is_empty());

        cleanup_wave3_store(&path);
    }

    #[test]
    fn wave_6a_column_accent_migration_sync_and_quarantine() {
        use serde_json::json;
        use super::sync::{ApplyOutcome, DecryptedRemoteDelta};
        use super::sync_codec::{DecodePayloadError, EntityType, OptionalAccentField, SyncCodec, SyncPayload};

        let (store, path) = temp_wave3_store("wave6a_column_accent");
        let version: i64 = store
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .expect("user_version");
        assert!(version >= 46, "expected user_version >= 46, got {version}");

        // Idempotency: re-running migrate_v46 on an already-migrated DB succeeds cleanly.
        store.migrate_v46().expect("idempotent migrate_v46");

        let board = store.create_board("Accent Board").expect("board");
        let cols = store.list_columns(board.id).expect("cols");
        assert!(cols[0].accent.is_none());

        // Valid set + case normalization + invalid rejection.
        let updated = store
            .set_column_accent(cols[0].id, Some(" INDIGO "))
            .expect("set indigo");
        assert_eq!(updated[0].accent.as_deref(), Some("indigo"));
        assert!(store.set_column_accent(cols[0].id, Some("#ff0000")).is_err());
        assert!(store.set_column_accent(cols[0].id, Some("url(evil)")).is_err());

        // duplicate_board preserves column accents.
        let dup = store
            .duplicate_board(
                board.id,
                "Accent Copy",
                Some(board.group_id),
                super::DuplicateBoardOptions {
                    include_active_cards: true,
                    include_card_assignees_and_dates: true,
                },
            )
            .expect("dup");
        let dup_cols = store.list_columns(dup.id).expect("dup cols");
        assert_eq!(dup_cols[0].accent.as_deref(), Some("indigo"));

        // Clear via "neutral" normalizes to None in DB.
        let cleared = store
            .set_column_accent(cols[0].id, Some("neutral"))
            .expect("clear");
        assert_eq!(cleared[0].accent, None);

        // SyncCodec 3-state decode: Missing vs Clear vs Set vs invalid quarantine.
        let base_board_sid = "board-sid-1";
        match SyncCodec::decode_payload_detailed(
            EntityType::BoardColumn,
            &json!({ "board_sync_id": base_board_sid, "name": "Legacy", "position": 0 }),
        )
        .expect("missing accent decodes")
        {
            SyncPayload::BoardColumn(p) => assert_eq!(p.accent, OptionalAccentField::Missing),
            _ => panic!("expected BoardColumn"),
        }
        match SyncCodec::decode_payload_detailed(
            EntityType::BoardColumn,
            &json!({ "board_sync_id": base_board_sid, "name": "Clear", "position": 0, "accent": null }),
        )
        .expect("null accent decodes")
        {
            SyncPayload::BoardColumn(p) => assert_eq!(p.accent, OptionalAccentField::Clear),
            _ => panic!("expected BoardColumn"),
        }
        match SyncCodec::decode_payload_detailed(
            EntityType::BoardColumn,
            &json!({ "board_sync_id": base_board_sid, "name": "Emerald", "position": 0, "accent": "EMERALD" }),
        )
        .expect("valid accent decodes")
        {
            SyncPayload::BoardColumn(p) => {
                assert_eq!(p.accent, OptionalAccentField::Set("emerald".to_string()))
            }
            _ => panic!("expected BoardColumn"),
        }
        match SyncCodec::decode_payload_detailed(
            EntityType::BoardColumn,
            &json!({ "board_sync_id": base_board_sid, "name": "Neutral", "position": 0, "accent": "neutral" }),
        )
        .expect("neutral accent decodes")
        {
            SyncPayload::BoardColumn(p) => assert_eq!(p.accent, OptionalAccentField::Clear),
            _ => panic!("expected BoardColumn"),
        }
        // Invalid token quarantines with exact field_path "board_column.accent".
        let err = SyncCodec::decode_payload_detailed(
            EntityType::BoardColumn,
            &json!({ "board_sync_id": base_board_sid, "name": "Bad", "position": 0, "accent": "#ff00ff" }),
        )
        .expect_err("invalid hex must quarantine");
        assert_eq!(
            err,
            DecodePayloadError::Serde {
                field_path: "board_column.accent".to_string()
            }
        );
        let type_err = SyncCodec::decode_payload_detailed(
            EntityType::BoardColumn,
            &json!({ "board_sync_id": base_board_sid, "name": "BadType", "position": 0, "accent": 123 }),
        )
        .expect_err("wrong type must quarantine");
        assert_eq!(
            type_err,
            DecodePayloadError::Serde {
                field_path: "board_column.accent".to_string()
            }
        );

        // Apply remote delta tests: Missing preserves existing accent, Clear wipes to NULL.
        let col_id = cols[0].id;
        store
            .set_column_accent(col_id, Some("violet"))
            .expect("seed violet");
        store
            .conn
            .execute(
                "UPDATE boards SET sync_id = 'b-sync-w6a' WHERE id = ?1",
                [board.id],
            )
            .expect("stamp board sync_id");
        store
            .conn
            .execute(
                "UPDATE board_columns SET sync_id = 'c-sync-w6a', sync_hlc = '0000000000001-0001-devA' WHERE id = ?1",
                [col_id],
            )
            .expect("stamp col sync_id");

        // Legacy peer omits accent -> local "violet" preserved.
        let legacy_delta = DecryptedRemoteDelta {
            delta_id: "d-legacy".to_string(),
            entity_type: "board_column".to_string(),
            entity_sync_id: "c-sync-w6a".to_string(),
            op: "upsert".to_string(),
            hlc: "0000000000002-0001-devB".to_string(),
            base_hlc: None,
            device_name: "devB".to_string(),
            payload: Some(json!({ "board_sync_id": "b-sync-w6a", "name": "Renamed Legacy", "position": 0 })),
        };
        let outcome1 = store.apply_remote_delta(&legacy_delta).expect("apply legacy");
        assert_eq!(outcome1, ApplyOutcome::Applied);
        let after_legacy = store.list_columns(board.id).expect("after legacy");
        assert_eq!(after_legacy[0].name, "Renamed Legacy");
        assert_eq!(after_legacy[0].accent.as_deref(), Some("violet"));

        // v0.13 peer sends explicit null -> clears local "violet" to None.
        let clear_delta = DecryptedRemoteDelta {
            delta_id: "d-clear".to_string(),
            entity_type: "board_column".to_string(),
            entity_sync_id: "c-sync-w6a".to_string(),
            op: "upsert".to_string(),
            hlc: "0000000000003-0001-devB".to_string(),
            base_hlc: None,
            device_name: "devB".to_string(),
            payload: Some(json!({ "board_sync_id": "b-sync-w6a", "name": "Renamed Clear", "position": 0, "accent": null })),
        };
        let outcome2 = store.apply_remote_delta(&clear_delta).expect("apply clear");
        assert_eq!(outcome2, ApplyOutcome::Applied);
        let after_clear = store.list_columns(board.id).expect("after clear");
        assert_eq!(after_clear[0].accent, None);

        // Encode SQL emits explicit `"accent": null` for NULL rows (not omitted!).
        let encoded = SyncCodec::encode_row(&store.conn, EntityType::BoardColumn, col_id)
            .expect("encode ok")
            .expect("row exists");
        let encoded_json = match encoded {
            SyncPayload::BoardColumn(p) => {
                assert_eq!(p.accent, OptionalAccentField::Clear);
                serde_json::to_value(&p).expect("serialize")
            }
            _ => panic!("expected BoardColumn"),
        };
        assert!(encoded_json.get("accent").is_some(), "encoded NULL must include explicit accent: null");
        assert!(encoded_json.get("accent").unwrap().is_null());

        cleanup_wave3_store(&path);
    }
}