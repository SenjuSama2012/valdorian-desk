mod boards;
mod calendar;
mod catalog;
mod conclave;
pub(crate) mod vaults;
mod workspace;

use catalog::build_catalog;
use std::collections::HashMap;
use std::sync::OnceLock;

use focus_core::{
    Board, BoardCardPatch, BoardColumn, BookSummary, FieldPatch, LibrarySearchResult,
    OfflineOutboxItem, Store, parse_rfc3339_utc,
};
use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::diagnostics::redact_secrets;
use crate::library_adler::{AudioBookmark, AudiobookTrack, BookAdlerState, BookArgument, BookTerm, BookXRay, FourQuestionsState, MarkMeta, ReadingSitting, ReturnPin};
use crate::vaults::MountedVault;

use super::proposals::{ConfirmFail, Proposal, ProposalDraft, StoreChange, VersionSnapshot, snapshot_matches};

/// Redacted agent summary for MCP callers (physically omits `env_path`, `hermes_session_id`, `endpoint`, `port`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct McpAgentSummary {
    pub(crate) id: i64,
    pub(crate) name: String,
    pub(crate) role: String,
    pub(crate) model: Option<String>,
    pub(crate) profile: Option<String>,
    pub(crate) last_active: Option<String>,
    pub(crate) prompt_tokens: i64,
    pub(crate) completion_tokens: i64,
    pub(crate) reasoning_effort: Option<String>,
    pub(crate) position: i64,
    pub(crate) has_endpoint: bool,
}

impl From<focus_core::AgentSummary> for McpAgentSummary {
    fn from(agent: focus_core::AgentSummary) -> Self {
        let has_endpoint = agent
            .endpoint
            .as_deref()
            .is_some_and(|ep| !ep.trim().is_empty());
        Self {
            id: agent.id,
            name: agent.name,
            role: agent.role,
            model: agent.model,
            profile: agent.profile,
            last_active: agent.last_active,
            prompt_tokens: agent.prompt_tokens,
            completion_tokens: agent.completion_tokens,
            reasoning_effort: agent.reasoning_effort,
            position: agent.position,
            has_endpoint,
        }
    }
}

/// Redacted desk settings for MCP callers (omits raw `netbird_bind_ip`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct McpDeskSettings {
    pub(crate) mcp_port: i64,
    pub(crate) has_mesh_bind: bool,
}

impl From<focus_core::DeskSettings> for McpDeskSettings {
    fn from(settings: focus_core::DeskSettings) -> Self {
        let has_mesh_bind = settings
            .netbird_bind_ip
            .as_deref()
            .is_some_and(|ip| !ip.trim().is_empty());
        Self {
            mcp_port: settings.mcp_port,
            has_mesh_bind,
        }
    }
}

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
pub(super) struct McpBoardsStructureBoard {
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

pub(super) fn parse_limit(raw: Option<i64>, default: i64, max: i64) -> Result<usize, String> {
    match raw {
        None => Ok(default as usize),
        Some(v) if v <= 0 => Err("limit must be a positive integer.".to_string()),
        Some(v) => Ok(v.min(max) as usize),
    }
}

fn check_clear_flag(args: &Value, clear_key: &str) -> Result<bool, String> {
    match object(args)?.get(clear_key) {
        None => Ok(false),
        Some(Value::Bool(b)) => Ok(*b),
        Some(_) => Err(format!("{clear_key} must be a boolean.")),
    }
}

pub(super) fn patch_field_str_opt_clear(
    args: &Value,
    key: &str,
    clear_key: &str,
) -> Result<FieldPatch<String>, String> {
    let clearing = check_clear_flag(args, clear_key)?;
    let has_val = object(args)?.get(key);
    if clearing && matches!(has_val, Some(v) if !v.is_null()) {
        return Err(format!("Cannot supply both {key} and {clear_key}: true."));
    }
    if clearing {
        return Ok(FieldPatch::Clear);
    }
    patch_field_str_opt(args, key)
}

pub(super) fn patch_field_i64_opt_clear(
    args: &Value,
    key: &str,
    clear_key: &str,
) -> Result<FieldPatch<i64>, String> {
    let clearing = check_clear_flag(args, clear_key)?;
    let has_val = object(args)?.get(key);
    if clearing && matches!(has_val, Some(v) if !v.is_null()) {
        return Err(format!("Cannot supply both {key} and {clear_key}: true."));
    }
    if clearing {
        return Ok(FieldPatch::Clear);
    }
    patch_field_i64_opt(args, key)
}

pub(super) fn patch_field_str_list_clear(
    args: &Value,
    key: &str,
    clear_key: &str,
) -> Result<FieldPatch<Vec<String>>, String> {
    let clearing = check_clear_flag(args, clear_key)?;
    let has_val = object(args)?.get(key);
    if clearing && matches!(has_val, Some(v) if !v.is_null()) {
        return Err(format!("Cannot supply both {key} and {clear_key}: true."));
    }
    if clearing {
        return Ok(FieldPatch::Clear);
    }
    patch_field_str_list(args, key)
}

pub(super) fn resolve_single_setter_str<'a>(
    args: &'a Value,
    key: &str,
    clear_key: &str,
) -> Result<Option<&'a str>, String> {
    let clearing = check_clear_flag(args, clear_key)?;
    let raw = object(args)?.get(key);
    if clearing && matches!(raw, Some(v) if !v.is_null()) {
        return Err(format!("Cannot supply both {key} and {clear_key}: true."));
    }
    if clearing || matches!(raw, Some(Value::Null)) {
        return Ok(None);
    }
    match raw {
        Some(Value::String(s)) => Ok(Some(s.as_str())),
        Some(_) => Err(format!("{key} must be a string.")),
        None => Err(format!("Supply either {key} or {clear_key}: true.")),
    }
}

pub(super) fn resolve_single_setter_i64(
    args: &Value,
    key: &str,
    clear_key: &str,
) -> Result<Option<i64>, String> {
    let clearing = check_clear_flag(args, clear_key)?;
    let raw = object(args)?.get(key);
    if clearing && matches!(raw, Some(v) if !v.is_null()) {
        return Err(format!("Cannot supply both {key} and {clear_key}: true."));
    }
    if clearing || matches!(raw, Some(Value::Null)) {
        return Ok(None);
    }
    match raw {
        Some(Value::Number(n)) => n
            .as_i64()
            .map(Some)
            .ok_or_else(|| format!("{key} must be an integer.")),
        Some(_) => Err(format!("{key} must be an integer.")),
        None => Err(format!("Supply either {key} or {clear_key}: true.")),
    }
}

pub(super) const MAX_GET_DRAFT_BYTES: usize = 256 * 1024;

pub(super) fn cap_utf8_bytes(s: &str, max_bytes: usize) -> (&str, bool) {
    if s.len() <= max_bytes {
        return (s, false);
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    (&s[..end], true)
}

fn newest_chronological<T>(mut items: Vec<T>, limit: usize) -> Vec<T> {
    if items.len() > limit {
        let start = items.len() - limit;
        items.drain(..start);
    }
    items
}

pub(super) fn filter_dated_cards(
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

pub(super) fn patch_field_str_opt(args: &Value, key: &str) -> Result<FieldPatch<String>, String> {
    match object(args)?.get(key) {
        None => Ok(FieldPatch::Unchanged),
        Some(Value::Null) => Ok(FieldPatch::Clear),
        Some(Value::String(text)) if text.trim().is_empty() => Ok(FieldPatch::Clear),
        Some(Value::String(text)) => Ok(FieldPatch::Set(text.to_string())),
        Some(_) => Err(format!("{key} must be a string or null.")),
    }
}

pub(super) fn patch_field_i64_opt(args: &Value, key: &str) -> Result<FieldPatch<i64>, String> {
    match object(args)?.get(key) {
        None => Ok(FieldPatch::Unchanged),
        Some(Value::Null) => Ok(FieldPatch::Clear),
        Some(value) => value
            .as_i64()
            .map(FieldPatch::Set)
            .ok_or_else(|| format!("{key} must be an integer or null.")),
    }
}

pub(super) fn patch_field_str_list(args: &Value, key: &str) -> Result<FieldPatch<Vec<String>>, String> {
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

pub(super) fn present_keys(map: &Map<String, Value>, exclude: &[&str]) -> Vec<String> {
    let mut keys: Vec<String> = map
        .keys()
        .filter(|k| !exclude.contains(&k.as_str()))
        .cloned()
        .collect();
    keys.sort();
    keys
}

pub(super) const PATCH_BOARD_CARD_ALL_KEYS: &[&str] = &[
    "id",
    "title",
    "description",
    "clear_description",
    "card_type",
    "day",
    "clear_day",
    "at",
    "clear_at",
    "cadence",
    "clear_cadence",
    "priority",
    "clear_priority",
    "remind_minutes",
    "clear_remind_minutes",
    "completed",
    "diablo_marked",
    "forgejo_ref",
    "clear_forgejo_ref",
    "column_id",
    "index",
    "assignees",
    "clear_assignees",
];

fn perform_inner(
    store: &Store,
    name: &str,
    args: &Value,
) -> Result<(WriteDone, Option<String>), String> {
    if let Some(res) = boards::handle(store, name, args) {
        return res;
    }
    if let Some(res) = calendar::handle(store, name, args) {
        return res;
    }
    if let Some(res) = conclave::handle(store, name, args) {
        return res;
    }
    if let Some(res) = workspace::handle(store, name, args) {
        return res;
    }
    Err(format!("Unknown tool {name}."))
}

pub(super) fn finish_read(value: &impl Serialize) -> Result<(WriteDone, Option<String>), String> {
    Ok((
        WriteDone {
            text: to_text(value)?,
            change: None,
        },
        None,
    ))
}

pub(super) fn finish_mutation(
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

pub(super) fn finish_multi_mutation(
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

pub(crate) fn apply_delete_direct(
    store: &Store,
    proposal: &Proposal,
    app_data_dir: Option<&std::path::Path>,
) -> Result<StoreChange, ConfirmFail> {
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
        "delete_draft" => {
            crate::lyceum_assets::delete_draft_with_assets(store, app_data_dir, proposal.target_id)
        }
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

pub(super) fn req_bool(args: &Value, key: &str) -> Result<bool, String> {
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

pub(super) fn opt_str<'a>(args: &'a Value, key: &str) -> Result<Option<&'a str>, String> {
    match object(args)?.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) if text.trim().is_empty() => Ok(None),
        Some(Value::String(text)) => Ok(Some(text.as_str())),
        Some(_) => Err(format!("{key} must be a string.")),
    }
}

pub(super) fn opt_bool(args: &Value, key: &str) -> Result<Option<bool>, String> {
    match object(args)?.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(value) => value
            .as_bool()
            .map(Some)
            .ok_or_else(|| format!("{key} must be a boolean.")),
    }
}

pub(super) fn opt_raw_str<'a>(args: &'a Value, key: &str) -> Result<Option<&'a str>, String> {
    match object(args)?.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(text)) => Ok(Some(text.as_str())),
        Some(_) => Err(format!("{key} must be a string.")),
    }
}

pub(super) fn req_i64_list(args: &Value, key: &str) -> Result<Vec<i64>, String> {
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

pub(super) fn req_str_list(args: &Value, key: &str) -> Result<Vec<String>, String> {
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

pub(super) fn opt_str_list_opt(args: &Value, key: &str) -> Result<Option<Vec<String>>, String> {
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

pub(super) fn parse_mirrored_task(value: &Value) -> Result<focus_core::MirroredCardInput, String> {
    let agent_pulse = match patch_field_str_opt_clear(value, "agent_pulse", "clear_agent_pulse")? {
        FieldPatch::Unchanged => None,
        FieldPatch::Clear => Some(String::new()),
        FieldPatch::Set(s) => Some(s),
    };
    Ok(focus_core::MirroredCardInput {
        external_key: req_str(value, "external_key")?.to_string(),
        column_name: req_str(value, "column_name")?.to_string(),
        title: req_str(value, "title")?.to_string(),
        description: opt_raw_str(value, "description")?.map(str::to_string),
        assignees: opt_str_list_opt(value, "assignees")?,
        priority: opt_i64(value, "priority")?,
        agent_pulse,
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
