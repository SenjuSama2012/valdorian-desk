use std::net::{Ipv4Addr, Ipv6Addr};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use url::{Host, Url};

pub const CANONICAL_FOCUS_SITTING_SYNC_ID: &str = "singleton:focus-sitting:1";
pub const LEGACY_FOCUS_SITTING_SYNC_ID: &str = "seed:focus-sitting:main";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SyncOp {
    Upsert,
    Tombstone,
}

impl SyncOp {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Upsert => "upsert",
            Self::Tombstone => "tombstone",
        }
    }

    pub fn from_canonical_str(raw: &str) -> Result<Self, String> {
        match raw {
            "upsert" => Ok(Self::Upsert),
            "tombstone" => Ok(Self::Tombstone),
            _ => Err("Invalid sync op".to_string()),
        }
    }

    pub fn from_legacy_str(raw: &str) -> Result<Self, String> {
        match raw {
            "upsert" => Ok(Self::Upsert),
            "tombstone" | "delete" => Ok(Self::Tombstone),
            _ => Err("Invalid sync op".to_string()),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[repr(usize)]
pub enum EntityType {
    BoardGroup = 0,
    BoardTemplate = 1,
    BoardAssignee = 2,
    FocusLine = 3,
    Draft = 4,
    Book = 5,
    CalendarEvent = 6,
    MasteryItem = 7,
    Board = 8,
    Note = 9,
    BoardColumn = 10,
    Highlight = 11,
    BoardCard = 12,
    BoardCardEvent = 13,
    CardDiabloLine = 14,
    FocusSitting = 15,
    LyceumResearchItem = 16,
    LyceumVoiceProfile = 17,
    LyceumSnippet = 18,
    LyceumMarginalia = 19,
}

/// How `backfill_sync_ids` scans and assigns deterministic or UUID `sync_id`s for an entity.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BackfillKind {
    /// Standard UUID backfill using a static `SELECT id, sync_id FROM ...` query.
    Standard { select_sql: &'static str },
    /// Seeded `General` group (`seed:board-group:general`) plus UUIDs for user groups.
    SeedBoardGroup,
    /// Seeded default `Board` (`seed:board:default`) plus UUIDs for user boards.
    SeedBoard,
    /// Seeded default columns (`Today`, `Week`, `Routines`) plus UUIDs for user columns.
    SeedBoardColumn,
    /// Singleton `id = 1` row stamped with `CANONICAL_FOCUS_SITTING_SYNC_ID`.
    SingletonFocusSitting,
}

/// How remote `SyncOp::Tombstone` deltas are applied to an entity.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TombstoneMode {
    /// Standard LWW soft-delete: ignore if `hlc <= local.sync_hlc`, else set `deleted_at` and `sync_hlc`.
    LwwSoftDelete,
    /// Append-only or singleton entities that ignore remote tombstones.
    Ignore,
    /// Soft-delete directly by `sync_id` without an HLC lookup.
    DirectSoftDelete,
}

/// Canonical per-entity sync metadata. Single source of truth for wire names, SQLite tables,
/// topological dependency tiers, static metadata SQL, backfill strategy, and tombstone behavior.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EntitySyncDescriptor {
    pub entity_type: EntityType,
    pub as_str: &'static str,
    pub table: &'static str,
    pub topo_tier: u8,
    pub select_sync_meta_sql: &'static str,
    pub stamp_sync_meta_sql: &'static str,
    pub soft_delete_sync_meta_sql: &'static str,
    pub select_by_sync_id_sql: &'static str,
    pub tombstone_by_id_sql: &'static str,
    pub tombstone_by_sync_id_sql: &'static str,
    pub backfill_stamp_sql: &'static str,
    pub backfill: BackfillKind,
    pub tombstone_mode: TombstoneMode,
}

macro_rules! entity_descriptor {
    (
        $variant:ident,
        $as_str:literal,
        $table:literal,
        $topo_tier:literal,
        $backfill:expr,
        $tombstone_mode:expr
    ) => {
        EntitySyncDescriptor {
            entity_type: EntityType::$variant,
            as_str: $as_str,
            table: $table,
            topo_tier: $topo_tier,
            select_sync_meta_sql: concat!(
                "SELECT sync_id, sync_hlc FROM ",
                $table,
                " WHERE id = ?1"
            ),
            stamp_sync_meta_sql: concat!(
                "UPDATE ",
                $table,
                " SET sync_id = ?1, sync_hlc = ?2 WHERE id = ?3"
            ),
            soft_delete_sync_meta_sql: concat!(
                "UPDATE ",
                $table,
                " SET sync_id = ?1, sync_hlc = ?2, deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?3"
            ),
            select_by_sync_id_sql: concat!(
                "SELECT id, sync_hlc FROM ",
                $table,
                " WHERE sync_id = ?1"
            ),
            tombstone_by_id_sql: concat!(
                "UPDATE ",
                $table,
                " SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE id = ?2"
            ),
            tombstone_by_sync_id_sql: concat!(
                "UPDATE ",
                $table,
                " SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), sync_hlc = ?1 WHERE sync_id = ?2"
            ),
            backfill_stamp_sql: concat!(
                "UPDATE ",
                $table,
                " SET sync_id = ?1, sync_hlc = COALESCE(sync_hlc, ?2) WHERE id = ?3"
            ),
            backfill: $backfill,
            tombstone_mode: $tombstone_mode,
        }
    };
}

/// All 20 synced entities in topological parent-first order.
pub const ENTITY_DESCRIPTORS: [EntitySyncDescriptor; 20] = [
    entity_descriptor!(
        BoardGroup,
        "board_group",
        "board_groups",
        1,
        BackfillKind::SeedBoardGroup,
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        BoardTemplate,
        "board_template",
        "board_templates",
        1,
        BackfillKind::Standard {
            select_sql: "SELECT id, sync_id FROM board_templates WHERE deleted_at IS NULL ORDER BY id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        BoardAssignee,
        "board_assignee",
        "board_assignees",
        1,
        BackfillKind::Standard {
            select_sql: "SELECT id, sync_id FROM board_assignees WHERE deleted_at IS NULL ORDER BY id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        FocusLine,
        "focus_line",
        "focus_lines",
        1,
        BackfillKind::Standard {
            select_sql: "SELECT id, sync_id FROM focus_lines WHERE deleted_at IS NULL ORDER BY id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        Draft,
        "draft",
        "drafts",
        1,
        BackfillKind::Standard {
            select_sql: "SELECT id, sync_id FROM drafts WHERE deleted_at IS NULL ORDER BY id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        Book,
        "book",
        "books",
        1,
        BackfillKind::Standard {
            select_sql: "SELECT id, sync_id FROM books WHERE deleted_at IS NULL ORDER BY id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        CalendarEvent,
        "calendar_event",
        "calendar_events",
        1,
        BackfillKind::Standard {
            select_sql: "SELECT id, sync_id FROM calendar_events WHERE deleted_at IS NULL ORDER BY id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        MasteryItem,
        "mastery_item",
        "mastery_items",
        1,
        BackfillKind::Standard {
            select_sql: "SELECT id, sync_id FROM mastery_items WHERE deleted_at IS NULL ORDER BY id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        Board,
        "board",
        "boards",
        2,
        BackfillKind::SeedBoard,
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        Note,
        "note",
        "notes",
        2,
        BackfillKind::Standard {
            select_sql: "SELECT n.id, n.sync_id
                         FROM notes n
                         JOIN books b ON b.id = n.book_id
                         WHERE n.deleted_at IS NULL AND b.deleted_at IS NULL
                         ORDER BY n.id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        BoardColumn,
        "board_column",
        "board_columns",
        3,
        BackfillKind::SeedBoardColumn,
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        Highlight,
        "highlight",
        "highlights",
        3,
        BackfillKind::Standard {
            select_sql: "SELECT h.id, h.sync_id
                         FROM highlights h
                         JOIN books b ON b.id = h.book_id
                         WHERE h.deleted_at IS NULL AND b.deleted_at IS NULL
                         ORDER BY h.id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        BoardCard,
        "board_card",
        "board_cards",
        4,
        BackfillKind::Standard {
            select_sql: "SELECT k.id, k.sync_id
                         FROM board_cards k
                         JOIN boards b ON b.id = k.board_id
                         JOIN board_columns c ON c.id = k.column_id
                         WHERE k.deleted_at IS NULL AND b.deleted_at IS NULL AND c.deleted_at IS NULL
                         ORDER BY k.id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        BoardCardEvent,
        "board_card_event",
        "board_card_events",
        5,
        BackfillKind::Standard {
            select_sql: "SELECT e.id, e.sync_id
                         FROM board_card_events e
                         JOIN board_cards k ON k.id = e.card_id
                         JOIN boards b ON b.id = k.board_id
                         WHERE e.deleted_at IS NULL AND k.deleted_at IS NULL AND b.deleted_at IS NULL
                         ORDER BY e.id ASC",
        },
        TombstoneMode::Ignore
    ),
    entity_descriptor!(
        CardDiabloLine,
        "card_diablo_line",
        "card_diablo_lines",
        5,
        BackfillKind::Standard {
            select_sql: "SELECT l.id, l.sync_id
                         FROM card_diablo_lines l
                         JOIN board_cards k ON k.id = l.card_id
                         JOIN boards b ON b.id = k.board_id
                         WHERE l.deleted_at IS NULL AND k.deleted_at IS NULL AND b.deleted_at IS NULL
                         ORDER BY l.id ASC",
        },
        TombstoneMode::DirectSoftDelete
    ),
    entity_descriptor!(
        FocusSitting,
        "focus_sitting",
        "focus_sittings",
        5,
        BackfillKind::SingletonFocusSitting,
        TombstoneMode::Ignore
    ),
    entity_descriptor!(
        LyceumResearchItem,
        "lyceum_research_item",
        "lyceum_research_items",
        5,
        BackfillKind::Standard {
            select_sql: "SELECT id, sync_id FROM lyceum_research_items WHERE deleted_at IS NULL ORDER BY id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        LyceumVoiceProfile,
        "lyceum_voice_profile",
        "lyceum_voice_profiles",
        5,
        BackfillKind::Standard {
            select_sql: "SELECT id, sync_id FROM lyceum_voice_profiles WHERE deleted_at IS NULL ORDER BY id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        LyceumSnippet,
        "lyceum_snippet",
        "lyceum_snippets",
        5,
        BackfillKind::Standard {
            select_sql: "SELECT id, sync_id FROM lyceum_snippets WHERE deleted_at IS NULL ORDER BY id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
    entity_descriptor!(
        LyceumMarginalia,
        "lyceum_marginalia",
        "lyceum_marginalia",
        5,
        BackfillKind::Standard {
            select_sql: "SELECT id, sync_id FROM lyceum_marginalia WHERE deleted_at IS NULL ORDER BY id ASC",
        },
        TombstoneMode::LwwSoftDelete
    ),
];

const _: () = {
    let mut i = 0;
    while i < ENTITY_DESCRIPTORS.len() {
        assert!(ENTITY_DESCRIPTORS[i].entity_type as usize == i);
        i += 1;
    }
};

const fn all_entity_types() -> [EntityType; ENTITY_DESCRIPTORS.len()] {
    let mut out = [EntityType::BoardGroup; ENTITY_DESCRIPTORS.len()];
    let mut i = 0;
    while i < ENTITY_DESCRIPTORS.len() {
        out[i] = ENTITY_DESCRIPTORS[i].entity_type;
        i += 1;
    }
    out
}

impl EntityType {
    /// All 17 synced entities in topological parent-first order.
    pub const ALL: [EntityType; ENTITY_DESCRIPTORS.len()] = all_entity_types();

    pub const fn descriptor(self) -> &'static EntitySyncDescriptor {
        &ENTITY_DESCRIPTORS[self as usize]
    }

    pub const fn as_str(self) -> &'static str {
        self.descriptor().as_str
    }

    pub const fn table_name(self) -> &'static str {
        self.descriptor().table
    }

    pub fn from_str(raw: &str) -> Result<Self, String> {
        ENTITY_DESCRIPTORS
            .iter()
            .find(|desc| desc.as_str == raw)
            .map(|desc| desc.entity_type)
            .ok_or_else(|| "Unknown sync entity_type".to_string())
    }

    pub const fn topo_tier(self) -> i64 {
        self.descriptor().topo_tier as i64
    }
}

pub const MAX_CARD_ASSIGNEES: usize = 5;
pub const MAX_BOARD_ASSIGNEES: i64 = 100;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoardAssigneePayload {
    pub slug: String,
    pub display_name: String,
    #[serde(default = "default_assignee_kind")]
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

fn default_assignee_kind() -> String {
    "person".to_string()
}

pub fn normalize_assignee_kind(raw: Option<&str>) -> Result<String, String> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        None | Some("person") => Ok("person".to_string()),
        Some("role") => Ok("role".to_string()),
        Some(_) => Err("Assignee kind must be 'person' or 'role'.".to_string()),
    }
}

pub fn normalize_assignee_key(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(char::is_control) {
        return Err("Assignee key cannot be empty or contain control characters.".to_string());
    }
    let mut out = String::with_capacity(trimmed.len().min(64));
    let mut prev_dash = false;
    for ch in trimmed.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if ch == '_' {
            if !out.is_empty() {
                out.push('_');
                prev_dash = false;
            }
        } else if (ch.is_whitespace() || ch == '-' || ch.is_ascii_punctuation())
            && !out.is_empty()
            && !prev_dash
        {
            out.push('-');
            prev_dash = true;
        }
    }
    let cleaned = out.trim_matches(|c| c == '-' || c == '_');
    if cleaned.is_empty() {
        return Err("Assignee key must contain at least one letter or digit.".to_string());
    }
    if cleaned.len() > 64 {
        return Err("Assignee key must be 64 characters or fewer.".to_string());
    }
    Ok(cleaned.to_string())
}

pub fn derive_assignee_slug(display_name: &str) -> Result<String, String> {
    let trimmed = display_name.trim();
    let count = trimmed.chars().count();
    if count == 0 || count > 64 || trimmed.chars().any(char::is_control) {
        return Err("Assignee display name must be 1 to 64 printable characters.".to_string());
    }
    if let Ok(slug) = normalize_assignee_key(trimmed) {
        return Ok(slug);
    }
    let mut hasher = Sha256::new();
    hasher.update(trimmed.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(10);
    hex.push_str("u-");
    for b in &digest[..4] {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{b:02x}");
    }
    Ok(hex)
}

pub fn normalize_assignees(raw: &[String]) -> Result<Vec<String>, String> {
    let mut seen = std::collections::HashSet::with_capacity(raw.len());
    let mut out = Vec::with_capacity(raw.len().min(MAX_CARD_ASSIGNEES));
    for item in raw {
        let key = normalize_assignee_key(item)?;
        if seen.insert(key.clone()) {
            if out.len() >= MAX_CARD_ASSIGNEES {
                return Err("A card can have at most 5 assignees.".to_string());
            }
            out.push(key);
        }
    }
    Ok(out)
}

pub fn normalize_agent_pulse(raw: Option<&str>) -> Result<Option<String>, String> {
    let Some(trimmed) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let lower = trimmed.to_ascii_lowercase();
    match lower.as_str() {
        "idle" | "running" | "blocked" | "needs_review" | "done" => Ok(Some(lower)),
        _ => Err("Agent pulse must be idle, running, blocked, needs_review, or done.".to_string()),
    }
}

pub struct NormalizedMirrorFields {
    pub external_source: Option<String>,
    pub external_key: Option<String>,
    pub agent_pulse: Option<String>,
    pub pulse_note: Option<String>,
    pub pulse_updated_at: Option<String>,
}

pub fn normalize_mirror_fields(
    external_source: Option<&str>,
    external_key: Option<&str>,
    agent_pulse: Option<&str>,
    pulse_note: Option<&str>,
    pulse_updated_at: Option<&str>,
) -> Result<NormalizedMirrorFields, String> {
    let clean_source = external_source
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| -> Result<String, String> {
            if s.len() > 40 || !s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
                return Err("external_source must be 1..=40 ASCII [a-zA-Z0-9_-] characters.".to_string());
            }
            Ok(s.to_string())
        })
        .transpose()?;
    let clean_key = external_key
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| -> Result<String, String> {
            if s.chars().count() > 128 || s.chars().any(char::is_control) {
                return Err("external_key must be 1..=128 printable characters.".to_string());
            }
            Ok(s.to_string())
        })
        .transpose()?;
    if clean_source.is_some() != clean_key.is_some() {
        return Err("external_source and external_key must both be set or both omitted.".to_string());
    }
    let clean_pulse = normalize_agent_pulse(agent_pulse)?;
    let clean_note = pulse_note
        .map(|s| {
            let collapsed: String = s
                .chars()
                .map(|c| if c == '\r' || c == '\n' { ' ' } else { c })
                .collect();
            collapsed.trim().to_string()
        })
        .filter(|s| !s.is_empty())
        .map(|s| -> Result<String, String> {
            if s.chars().any(char::is_control) {
                return Err("pulse_note cannot contain control characters.".to_string());
            }
            if s.chars().count() > 240 {
                return Err("pulse_note must be 240 characters or fewer.".to_string());
            }
            Ok(s)
        })
        .transpose()?;
    let clean_updated = pulse_updated_at
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| -> Result<String, String> {
            if s.chars().count() > 64 || s.chars().any(char::is_control) {
                return Err("pulse_updated_at must be 1..=64 printable characters.".to_string());
            }
            Ok(s.to_string())
        })
        .transpose()?;
    Ok(NormalizedMirrorFields {
        external_source: clean_source,
        external_key: clean_key,
        agent_pulse: clean_pulse,
        pulse_note: clean_note,
        pulse_updated_at: clean_updated,
    })
}

pub fn decode_assignees_column(
    assignees_json: Option<&str>,
    legacy_assignee: Option<&str>,
) -> Vec<String> {
    if let Some(raw) = assignees_json.map(str::trim).filter(|s| !s.is_empty()) {
        if let Ok(parsed) = serde_json::from_str::<Vec<String>>(raw) {
            if let Ok(clean) = normalize_assignees(&parsed) {
                return clean;
            }
        }
    }
    if let Some(raw) = legacy_assignee.map(str::trim).filter(|s| !s.is_empty()) {
        if let Ok(key) = normalize_assignee_key(raw) {
            return vec![key];
        }
    }
    Vec::new()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoardTemplatePayload {
    pub name: String,
    pub columns: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

/// Validates and trims a board template name (`1..=80` chars) and column titles
/// (`0..=20` items, each `1..=60` chars, case-insensitively unique).
pub fn normalize_template_input(
    name: &str,
    columns: &[String],
) -> Result<(String, Vec<String>), String> {
    let clean_name = name.trim();
    let name_len = clean_name.chars().count();
    if name_len == 0 {
        return Err("A template needs a name.".to_string());
    }
    if name_len > 80 {
        return Err("Template name must be 80 characters or fewer.".to_string());
    }
    let clean_columns = normalize_template_columns(columns)?;
    Ok((clean_name.to_string(), clean_columns))
}

/// Validates and trims an ordered list of column titles (`0..=20` items, each
/// `1..=60` chars, case-insensitively unique).
pub fn normalize_template_columns(columns: &[String]) -> Result<Vec<String>, String> {
    if columns.len() > 20 {
        return Err("A board template can hold at most 20 columns.".to_string());
    }
    let mut seen = std::collections::HashSet::with_capacity(columns.len());
    let mut normalized = Vec::with_capacity(columns.len());
    for raw in columns {
        let trimmed = raw.trim();
        let len = trimmed.chars().count();
        if len == 0 {
            return Err("Column names cannot be blank.".to_string());
        }
        if len > 60 {
            return Err("Column names must be 60 characters or fewer.".to_string());
        }
        let lower = trimmed.to_lowercase();
        if !seen.insert(lower) {
            return Err("Column names in a template must be unique.".to_string());
        }
        normalized.push(trimmed.to_string());
    }
    Ok(normalized)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoardGroupPayload {
    pub name: String,
    #[serde(default)]
    pub position: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoardPayload {
    pub name: String,
    #[serde(default)]
    pub group_sync_id: Option<String>,
    #[serde(default)]
    pub position: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

/// Tri-state column accent field distinguishing omitted wire fields from explicit JSON `null`.
/// - `Missing`: older peer omitted `accent` — preserve existing local accent on LWW UPDATE.
/// - `Clear`: explicit JSON `null` (or `""` / `"neutral"`) — clear local accent to `NULL`.
/// - `Set(String)`: validated canonical token from `BOARD_COLUMN_ACCENTS` (validated post-serde).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub enum OptionalAccentField {
    #[default]
    Missing,
    Clear,
    Set(String),
}

impl OptionalAccentField {
    pub fn is_missing(&self) -> bool {
        matches!(self, Self::Missing)
    }
}

impl Serialize for OptionalAccentField {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        match self {
            Self::Missing | Self::Clear => serializer.serialize_none(),
            Self::Set(val) => serializer.serialize_str(val),
        }
    }
}

impl<'de> Deserialize<'de> for OptionalAccentField {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let opt = Option::<String>::deserialize(deserializer)?;
        Ok(match opt {
            None => Self::Clear,
            Some(s) => Self::Set(s),
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoardColumnPayload {
    pub board_sync_id: String,
    pub name: String,
    #[serde(default)]
    pub position: i64,
    #[serde(default, skip_serializing_if = "OptionalAccentField::is_missing")]
    pub accent: OptionalAccentField,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

fn deserialize_card_priority<'de, D>(deserializer: D) -> Result<Option<i64>, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Option::<Value>::deserialize(deserializer)?;
    let Some(v) = val else {
        return Ok(None);
    };
    match v {
        Value::Null => Ok(None),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                if (1..=99).contains(&i) {
                    Ok(Some(i))
                } else {
                    Ok(None)
                }
            } else {
                Ok(None)
            }
        }
        Value::String(s) => match s.trim().to_ascii_lowercase().as_str() {
            "high" => Ok(Some(1)),
            "medium" => Ok(Some(2)),
            "low" => Ok(Some(3)),
            "normal" | "" => Ok(None),
            other => match other.parse::<i64>() {
                Ok(i) if (1..=99).contains(&i) => Ok(Some(i)),
                _ => Ok(None),
            },
        },
        _ => Ok(None),
    }
}

pub fn normalize_cadence(raw: Option<&str>) -> Option<String> {
    match raw.map(str::trim) {
        Some("day") => Some("day".to_string()),
        Some("week") => Some("week".to_string()),
        Some("month") => Some("month".to_string()),
        _ => None,
    }
}

pub fn normalize_card_type(raw: &str) -> &'static str {
    match raw.trim() {
        "advanced" => "advanced",
        _ => "simple",
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoardCardPayload {
    pub board_sync_id: String,
    pub column_sync_id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub position: i64,
    #[serde(default)]
    pub lane: String,
    #[serde(default)]
    pub card_date: Option<String>,
    #[serde(default)]
    pub at_time: Option<String>,
    #[serde(default = "default_card_type")]
    pub card_type: String,
    #[serde(default)]
    pub completed_at: Option<String>,
    #[serde(default)]
    pub archived_at: Option<String>,
    #[serde(default)]
    pub diablo_marked_at: Option<String>,
    #[serde(default)]
    pub cadence: Option<String>,
    #[serde(default)]
    pub assignee: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub assignees: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external_source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub external_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_pulse: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pulse_note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pulse_updated_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub forgejo_ref: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linked_doc_kind: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linked_doc_ref: Option<String>,
    #[serde(default, deserialize_with = "deserialize_card_priority")]
    pub priority: Option<i64>,
    #[serde(default)]
    pub remind_minutes: Option<i64>,
    #[serde(default)]
    pub reminded_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

fn default_card_type() -> String {
    "simple".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoardCardEventPayload {
    pub card_sync_id: String,
    #[serde(default)]
    pub at: String,
    #[serde(default)]
    pub field: String,
    #[serde(default)]
    pub old_value: Option<String>,
    #[serde(default)]
    pub new_value: Option<String>,
    #[serde(default = "default_actor")]
    pub actor: String,
}

fn default_actor() -> String {
    "user".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CardDiabloLinePayload {
    pub card_sync_id: String,
    #[serde(default = "default_actor")]
    pub role: String,
    #[serde(default)]
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CalendarEventPayload {
    #[serde(default)]
    pub day: String,
    #[serde(default = "default_calendar_kind")]
    pub kind: String,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub at_time: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_minutes: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

fn default_calendar_kind() -> String {
    "event".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FocusSittingPayload {
    #[serde(default)]
    pub pinned_card_sync_id: Option<String>,
    #[serde(default)]
    pub body: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FocusLinePayload {
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub done: bool,
    #[serde(default)]
    pub position: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DraftPayload {
    #[serde(default = "default_draft_title")]
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub folder: Option<String>,
    #[serde(default)]
    pub tags_json: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

fn default_draft_title() -> String {
    "Untitled".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BookPayload {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub author: String,
    #[serde(default = "default_book_status")]
    pub status: String,
    #[serde(default = "default_source_kind")]
    pub source_kind: String,
    #[serde(default)]
    pub source_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

fn default_book_status() -> String {
    "reading".to_string()
}

fn default_source_kind() -> String {
    "none".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NotePayload {
    pub book_sync_id: String,
    #[serde(default)]
    pub content: String,
    #[serde(default)]
    pub location: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HighlightPayload {
    pub book_sync_id: String,
    #[serde(default)]
    pub note_sync_id: Option<String>,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub location: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MasteryItemPayload {
    pub title: String,
    pub prompt: String,
    #[serde(default)]
    pub reference_answer: String,
    #[serde(default)]
    pub source_ref: String,
    pub rung: i64,
    pub stability: f64,
    pub difficulty: f64,
    pub reps: i64,
    pub lapses: i64,
    pub due_at: String,
    #[serde(default)]
    pub last_reviewed_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

pub fn validate_mastery_payload(p: &MasteryItemPayload) -> Result<MasteryItemPayload, String> {
    let (title, prompt, reference_answer, source_ref) = super::mastery::validate_mastery_fields(
        &p.title,
        &p.prompt,
        &p.reference_answer,
        &p.source_ref,
        p.rung,
        p.stability,
        p.difficulty,
        p.reps,
        p.lapses,
    )?;
    let due_at = super::mastery::validate_rfc3339_ts(&p.due_at)?;
    let created_at = super::mastery::validate_rfc3339_ts(&p.created_at)?;
    let updated_at = super::mastery::validate_rfc3339_ts(&p.updated_at)?;
    let last_reviewed_at = match p.last_reviewed_at.as_deref() {
        Some(raw) => Some(super::mastery::validate_rfc3339_ts(raw)?),
        None => None,
    };
    Ok(MasteryItemPayload {
        title,
        prompt,
        reference_answer,
        source_ref,
        rung: p.rung,
        stability: p.stability,
        difficulty: p.difficulty,
        reps: p.reps,
        lapses: p.lapses,
        due_at,
        last_reviewed_at,
        created_at,
        updated_at,
    })
}

pub const MAX_DOC_REF_CHARS: usize = 641;
pub const MAX_VAULT_ID_CHARS: usize = 128;
pub const MAX_VAULT_REL_PATH_CHARS: usize = 512;
pub const MAX_LYCEUM_RESEARCH_ITEMS_PER_DOC: usize = 200;

fn is_valid_vault_id(raw: &str) -> bool {
    !raw.is_empty()
        && raw.len() <= MAX_VAULT_ID_CHARS
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub fn is_valid_vault_doc_rel_path(rel: &str) -> bool {
    if rel.is_empty() || rel.chars().count() > MAX_VAULT_REL_PATH_CHARS {
        return false;
    }
    if rel.starts_with('/') || rel.contains('\\') || rel.contains("//") {
        return false;
    }
    if rel.chars().any(|c| c.is_control()) {
        return false;
    }
    let lower = rel.to_ascii_lowercase();
    if lower.contains("%2e%2e") || lower.contains("%2f") || lower.contains("%5c") {
        return false;
    }
    if !lower.ends_with(".md") {
        return false;
    }
    for seg in rel.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." || seg.starts_with('.') {
            return false;
        }
    }
    true
}

pub fn validate_linked_doc_pair(
    kind: Option<&str>,
    doc_ref: Option<&str>,
) -> Result<Option<(String, String)>, &'static str> {
    match (kind, doc_ref) {
        (None, None) => Ok(None),
        (Some(_), None) | (None, Some(_)) => Err("linked_doc_ref"),
        (Some(k), Some(r)) => {
            let k_trim = k.trim();
            let r_trim = r.trim();
            if r_trim.is_empty()
                || r_trim.chars().count() > MAX_DOC_REF_CHARS
                || r_trim.chars().any(|c| c.is_control())
            {
                return Err("linked_doc_ref");
            }
            match k_trim {
                "draft" => {
                    if r_trim.chars().any(char::is_whitespace) {
                        return Err("linked_doc_ref");
                    }
                    Ok(Some(("draft".to_string(), r_trim.to_string())))
                }
                "vault" => {
                    let Some((vault_id, rel_path)) = r_trim.split_once(':') else {
                        return Err("linked_doc_ref");
                    };
                    if !is_valid_vault_id(vault_id) || !is_valid_vault_doc_rel_path(rel_path) {
                        return Err("linked_doc_ref");
                    }
                    Ok(Some(("vault".to_string(), format!("{vault_id}:{rel_path}"))))
                }
                _ => Err("linked_doc_kind"),
            }
        }
    }
}

pub fn validate_research_item_url(raw: Option<&str>) -> Result<Option<String>, &'static str> {
    let Some(val) = raw else {
        return Ok(None);
    };
    let trimmed = val.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > 2048 || trimmed.chars().any(|c| c.is_control()) {
        return Err("url");
    }
    let parsed = Url::parse(trimmed).map_err(|_| "url")?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("url");
    }
    if !parsed.username().is_empty() || parsed.password().is_some() || parsed.host().is_none() {
        return Err("url");
    }
    Ok(Some(trimmed.to_string()))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LyceumResearchItemPayload {
    pub doc_kind: String,
    pub doc_ref: String,
    pub item_kind: String,
    pub title: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub excerpt: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub source_meta: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

pub fn validate_lyceum_research_payload(
    p: &LyceumResearchItemPayload,
) -> Result<LyceumResearchItemPayload, &'static str> {
    let Some((doc_kind, doc_ref)) = validate_linked_doc_pair(Some(&p.doc_kind), Some(&p.doc_ref))
        .map_err(|f| if f == "linked_doc_kind" { "doc_kind" } else { "doc_ref" })?
    else {
        return Err("doc_ref");
    };
    let item_kind = match p.item_kind.trim() {
        "clipping" => "clipping".to_string(),
        "takeaway" => "takeaway".to_string(),
        "citation" => "citation".to_string(),
        _ => return Err("item_kind"),
    };
    let title = p.title.trim().to_string();
    if title.is_empty() || title.chars().count() > 300 || title.chars().any(|c| c.is_control()) {
        return Err("title");
    }
    let url = validate_research_item_url(p.url.as_deref())?;
    if p.excerpt.chars().count() > 8192 {
        return Err("excerpt");
    }
    if p.note.chars().count() > 4096 {
        return Err("note");
    }
    if p.author.chars().count() > 300 || p.author.chars().any(|c| c.is_control()) {
        return Err("author");
    }
    let meta_trim = p.source_meta.trim();
    if meta_trim.chars().count() > 2048 {
        return Err("source_meta");
    }
    let source_meta = if meta_trim.is_empty() {
        String::new()
    } else {
        let parsed: Value = serde_json::from_str(meta_trim).map_err(|_| "source_meta")?;
        if !parsed.is_object() {
            return Err("source_meta");
        }
        meta_trim.to_string()
    };
    Ok(LyceumResearchItemPayload {
        doc_kind,
        doc_ref,
        item_kind,
        title,
        url,
        excerpt: p.excerpt.clone(),
        note: p.note.clone(),
        author: p.author.trim().to_string(),
        source_meta,
        created_at: p.created_at.clone(),
        updated_at: p.updated_at.clone(),
    })
}

pub const MAX_LYCEUM_VOICE_PROFILES: usize = 50;
pub const MAX_LYCEUM_SNIPPETS: usize = 100;
pub const MAX_LYCEUM_MARGINALIA_PER_DOC: usize = 200;
pub const MAX_LYCEUM_CRAFT_READ_LIMIT: i64 = 500;

pub const RESERVED_SNIPPET_TRIGGERS: &[&str] = &[
    "h2", "h3", "callout", "checklist", "code", "table", "quote", "cite",
];

pub fn is_reserved_snippet_trigger(trigger: &str) -> bool {
    RESERVED_SNIPPET_TRIGGERS.contains(&trigger.trim().to_ascii_lowercase().as_str())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LyceumVoiceProfilePayload {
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

pub fn validate_lyceum_voice_profile_payload(
    p: &LyceumVoiceProfilePayload,
) -> Result<LyceumVoiceProfilePayload, &'static str> {
    let name = p.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 120 || name.chars().any(|c| c.is_control()) {
        return Err("name");
    }
    if p.audience.chars().count() > 400 {
        return Err("audience");
    }
    if p.pov.chars().count() > 400 {
        return Err("pov");
    }
    if p.cadence.chars().count() > 400 {
        return Err("cadence");
    }
    if p.banned_phrases.chars().count() > 2048 {
        return Err("banned_phrases");
    }
    if p.sample_excerpt.chars().count() > 4096 {
        return Err("sample_excerpt");
    }
    Ok(LyceumVoiceProfilePayload {
        name,
        audience: p.audience.clone(),
        pov: p.pov.clone(),
        cadence: p.cadence.clone(),
        banned_phrases: p.banned_phrases.clone(),
        sample_excerpt: p.sample_excerpt.clone(),
        created_at: p.created_at.clone(),
        updated_at: p.updated_at.clone(),
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LyceumSnippetPayload {
    pub trigger: String,
    pub label: String,
    pub body: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

pub fn validate_lyceum_snippet_payload(
    p: &LyceumSnippetPayload,
) -> Result<LyceumSnippetPayload, &'static str> {
    let trigger = p.trigger.trim().to_string();
    if trigger.is_empty()
        || trigger.len() > 32
        || !trigger
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    {
        return Err("trigger");
    }
    let label = p.label.trim().to_string();
    if label.is_empty() || label.chars().count() > 120 || label.chars().any(|c| c.is_control()) {
        return Err("label");
    }
    if p.body.trim().is_empty() || p.body.chars().count() > 8192 {
        return Err("body");
    }
    Ok(LyceumSnippetPayload {
        trigger,
        label,
        body: p.body.clone(),
        created_at: p.created_at.clone(),
        updated_at: p.updated_at.clone(),
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LyceumMarginaliaPayload {
    pub doc_kind: String,
    pub doc_ref: String,
    pub quote_text: String,
    #[serde(default)]
    pub prefix_context: String,
    #[serde(default)]
    pub suffix_context: String,
    pub body: String,
    #[serde(default)]
    pub resolved: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

pub fn validate_lyceum_marginalia_payload(
    p: &LyceumMarginaliaPayload,
) -> Result<LyceumMarginaliaPayload, &'static str> {
    let Some((doc_kind, doc_ref)) = validate_linked_doc_pair(Some(&p.doc_kind), Some(&p.doc_ref))
        .map_err(|f| if f == "linked_doc_kind" { "doc_kind" } else { "doc_ref" })?
    else {
        return Err("doc_ref");
    };
    if p.quote_text.trim().is_empty() || p.quote_text.chars().count() > 1024 {
        return Err("quote_text");
    }
    if p.prefix_context.chars().count() > 128 {
        return Err("prefix_context");
    }
    if p.suffix_context.chars().count() > 128 {
        return Err("suffix_context");
    }
    let body = p.body.trim().to_string();
    if body.is_empty() || body.chars().count() > 4096 {
        return Err("body");
    }
    if !matches!(p.resolved, 0 | 1) {
        return Err("resolved");
    }
    Ok(LyceumMarginaliaPayload {
        doc_kind,
        doc_ref,
        quote_text: p.quote_text.clone(),
        prefix_context: p.prefix_context.clone(),
        suffix_context: p.suffix_context.clone(),
        body,
        resolved: p.resolved,
        created_at: p.created_at.clone(),
        updated_at: p.updated_at.clone(),
    })
}

/// Typed payload paired with outer `EntityType` on the wire (never self-tagged).
#[derive(Debug, Clone, PartialEq)]
pub enum SyncPayload {
    BoardGroup(BoardGroupPayload),
    BoardTemplate(BoardTemplatePayload),
    BoardAssignee(BoardAssigneePayload),
    Board(BoardPayload),
    BoardColumn(BoardColumnPayload),
    BoardCard(BoardCardPayload),
    BoardCardEvent(BoardCardEventPayload),
    CardDiabloLine(CardDiabloLinePayload),
    CalendarEvent(CalendarEventPayload),
    FocusSitting(FocusSittingPayload),
    FocusLine(FocusLinePayload),
    Draft(DraftPayload),
    Book(BookPayload),
    Note(NotePayload),
    Highlight(HighlightPayload),
    MasteryItem(MasteryItemPayload),
    LyceumResearchItem(LyceumResearchItemPayload),
    LyceumVoiceProfile(LyceumVoiceProfilePayload),
    LyceumSnippet(LyceumSnippetPayload),
    LyceumMarginalia(LyceumMarginaliaPayload),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DecodePayloadError {
    /// Serde JSON deserialization failed (e.g., legacy null on a non-null field or wrong JSON type).
    /// `field_path` is strictly sanitized (static entity/field names or serde category, never user text).
    Serde { field_path: String },
    /// Post-deserialization semantic validation failed (fail-closed).
    Validation(String),
}

#[derive(Clone, Copy)]
enum FieldKind {
    RequiredString,
    DefaultString,
    OptionalString,
    RequiredI64,
    DefaultI64,
    OptionalI64,
    RequiredF64,
    DefaultBool,
    RequiredStringArray,
    OptionalStringArray,
}

fn entity_field_schema(entity_type: EntityType) -> &'static [(&'static str, FieldKind)] {
    use FieldKind::*;
    match entity_type {
        EntityType::BoardGroup => &[
            ("name", RequiredString),
            ("position", DefaultI64),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::BoardTemplate => &[
            ("name", RequiredString),
            ("columns", RequiredStringArray),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::BoardAssignee => &[
            ("slug", RequiredString),
            ("display_name", RequiredString),
            ("kind", DefaultString),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::Board => &[
            ("name", RequiredString),
            ("group_sync_id", OptionalString),
            ("position", DefaultI64),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::BoardColumn => &[
            ("board_sync_id", RequiredString),
            ("name", RequiredString),
            ("position", DefaultI64),
            ("accent", OptionalString),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::BoardCard => &[
            ("board_sync_id", RequiredString),
            ("column_sync_id", RequiredString),
            ("title", DefaultString),
            ("description", OptionalString),
            ("position", DefaultI64),
            ("lane", DefaultString),
            ("card_date", OptionalString),
            ("at_time", OptionalString),
            ("card_type", DefaultString),
            ("completed_at", OptionalString),
            ("archived_at", OptionalString),
            ("diablo_marked_at", OptionalString),
            ("cadence", OptionalString),
            ("assignee", OptionalString),
            ("assignees", OptionalStringArray),
            ("external_source", OptionalString),
            ("external_key", OptionalString),
            ("agent_pulse", OptionalString),
            ("pulse_note", OptionalString),
            ("pulse_updated_at", OptionalString),
            ("forgejo_ref", OptionalString),
            ("linked_doc_kind", OptionalString),
            ("linked_doc_ref", OptionalString),
            ("remind_minutes", OptionalI64),
            ("reminded_at", OptionalString),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::BoardCardEvent => &[
            ("card_sync_id", RequiredString),
            ("at", DefaultString),
            ("field", DefaultString),
            ("old_value", OptionalString),
            ("new_value", OptionalString),
            ("actor", DefaultString),
        ],
        EntityType::CardDiabloLine => &[
            ("card_sync_id", RequiredString),
            ("role", DefaultString),
            ("content", DefaultString),
        ],
        EntityType::CalendarEvent => &[
            ("day", DefaultString),
            ("kind", DefaultString),
            ("text", DefaultString),
            ("at_time", OptionalString),
            ("duration_minutes", OptionalI64),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::FocusSitting => &[
            ("pinned_card_sync_id", OptionalString),
            ("body", DefaultString),
            ("updated_at", OptionalString),
        ],
        EntityType::FocusLine => &[
            ("text", DefaultString),
            ("done", DefaultBool),
            ("position", DefaultI64),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::Draft => &[
            ("title", DefaultString),
            ("body", DefaultString),
            ("folder", OptionalString),
            ("tags_json", OptionalString),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::Book => &[
            ("title", DefaultString),
            ("author", DefaultString),
            ("status", DefaultString),
            ("source_kind", DefaultString),
            ("source_url", DefaultString),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::Note => &[
            ("book_sync_id", RequiredString),
            ("content", DefaultString),
            ("location", DefaultString),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::Highlight => &[
            ("book_sync_id", RequiredString),
            ("note_sync_id", OptionalString),
            ("text", DefaultString),
            ("location", DefaultString),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::MasteryItem => &[
            ("title", RequiredString),
            ("prompt", RequiredString),
            ("reference_answer", DefaultString),
            ("source_ref", DefaultString),
            ("rung", RequiredI64),
            ("stability", RequiredF64),
            ("difficulty", RequiredF64),
            ("reps", RequiredI64),
            ("lapses", RequiredI64),
            ("due_at", RequiredString),
            ("last_reviewed_at", OptionalString),
            ("created_at", RequiredString),
            ("updated_at", RequiredString),
        ],
        EntityType::LyceumResearchItem => &[
            ("doc_kind", RequiredString),
            ("doc_ref", RequiredString),
            ("item_kind", RequiredString),
            ("title", RequiredString),
            ("url", OptionalString),
            ("excerpt", DefaultString),
            ("note", DefaultString),
            ("author", DefaultString),
            ("source_meta", DefaultString),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::LyceumVoiceProfile => &[
            ("name", RequiredString),
            ("audience", DefaultString),
            ("pov", DefaultString),
            ("cadence", DefaultString),
            ("banned_phrases", DefaultString),
            ("sample_excerpt", DefaultString),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::LyceumSnippet => &[
            ("trigger", RequiredString),
            ("label", RequiredString),
            ("body", RequiredString),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
        EntityType::LyceumMarginalia => &[
            ("doc_kind", RequiredString),
            ("doc_ref", RequiredString),
            ("quote_text", RequiredString),
            ("prefix_context", DefaultString),
            ("suffix_context", DefaultString),
            ("body", RequiredString),
            ("resolved", DefaultI64),
            ("created_at", OptionalString),
            ("updated_at", OptionalString),
        ],
    }
}

/// Identifies the offending sanitized field path for a serde payload decode error without
/// ever exposing decrypted user text or field values.
pub fn diagnose_decode_field_path(
    entity_type: EntityType,
    value: &Value,
    err: &serde_json::Error,
) -> String {
    let prefix = entity_type.as_str();
    let Some(obj) = value.as_object() else {
        return format!("{prefix}.$root");
    };
    for &(field, kind) in entity_field_schema(entity_type) {
        let valid = match (obj.get(field), kind) {
            (None, FieldKind::RequiredString | FieldKind::RequiredI64 | FieldKind::RequiredF64 | FieldKind::RequiredStringArray) => false,
            (None, _) => true,
            (Some(v), FieldKind::RequiredString | FieldKind::DefaultString) => v.is_string(),
            (Some(v), FieldKind::OptionalString) => v.is_null() || v.is_string(),
            (Some(v), FieldKind::RequiredI64 | FieldKind::DefaultI64) => v.as_i64().is_some(),
            (Some(v), FieldKind::OptionalI64) => v.is_null() || v.as_i64().is_some(),
            (Some(v), FieldKind::RequiredF64) => v.as_f64().is_some(),
            (Some(v), FieldKind::DefaultBool) => v.is_boolean(),
            (Some(v), FieldKind::RequiredStringArray) => {
                v.as_array().is_some_and(|arr| arr.iter().all(Value::is_string))
            }
            (Some(v), FieldKind::OptionalStringArray) => {
                v.is_null() || v.as_array().is_some_and(|arr| arr.iter().all(Value::is_string))
            }
        };
        if !valid {
            return format!("{prefix}.{field}");
        }
    }
    let category = match err.classify() {
        serde_json::error::Category::Io => "io",
        serde_json::error::Category::Syntax => "syntax",
        serde_json::error::Category::Data => "data",
        serde_json::error::Category::Eof => "eof",
    };
    format!("{prefix}.<decode:{category}>")
}

pub struct SyncCodec;

impl SyncCodec {
    pub fn to_json_string(payload: &SyncPayload) -> Result<String, String> {
        let res = match payload {
            SyncPayload::BoardGroup(p) => serde_json::to_string(p),
            SyncPayload::BoardTemplate(p) => serde_json::to_string(p),
            SyncPayload::BoardAssignee(p) => serde_json::to_string(p),
            SyncPayload::Board(p) => serde_json::to_string(p),
            SyncPayload::BoardColumn(p) => serde_json::to_string(p),
            SyncPayload::BoardCard(p) => {
                if p.board_sync_id.trim().is_empty() || p.column_sync_id.trim().is_empty() {
                    return Err(
                        "Cannot serialize board_card without board_sync_id and column_sync_id"
                            .to_string(),
                    );
                }
                serde_json::to_string(p)
            }
            SyncPayload::BoardCardEvent(p) => serde_json::to_string(p),
            SyncPayload::CardDiabloLine(p) => serde_json::to_string(p),
            SyncPayload::CalendarEvent(p) => serde_json::to_string(p),
            SyncPayload::FocusSitting(p) => serde_json::to_string(p),
            SyncPayload::FocusLine(p) => serde_json::to_string(p),
            SyncPayload::Draft(p) => serde_json::to_string(p),
            SyncPayload::Book(p) => serde_json::to_string(p),
            SyncPayload::Note(p) => serde_json::to_string(p),
            SyncPayload::Highlight(p) => serde_json::to_string(p),
            SyncPayload::MasteryItem(p) => serde_json::to_string(p),
            SyncPayload::LyceumResearchItem(p) => serde_json::to_string(p),
            SyncPayload::LyceumVoiceProfile(p) => serde_json::to_string(p),
            SyncPayload::LyceumSnippet(p) => serde_json::to_string(p),
            SyncPayload::LyceumMarginalia(p) => serde_json::to_string(p),
        };
        res.map_err(|_| "Failed to serialize sync payload".to_string())
    }

    pub fn decode_payload_detailed(
        entity_type: EntityType,
        value: &Value,
    ) -> Result<SyncPayload, DecodePayloadError> {
        let map_serde = |err: serde_json::Error| DecodePayloadError::Serde {
            field_path: diagnose_decode_field_path(entity_type, value, &err),
        };
        match entity_type {
            EntityType::BoardGroup => serde_json::from_value(value.clone())
                .map(SyncPayload::BoardGroup)
                .map_err(map_serde),
            EntityType::BoardTemplate => serde_json::from_value(value.clone())
                .map(SyncPayload::BoardTemplate)
                .map_err(map_serde),
            EntityType::BoardAssignee => serde_json::from_value(value.clone())
                .map(SyncPayload::BoardAssignee)
                .map_err(map_serde),
            EntityType::Board => serde_json::from_value(value.clone())
                .map(SyncPayload::Board)
                .map_err(map_serde),
            EntityType::BoardColumn => {
                let mut raw: BoardColumnPayload =
                    serde_json::from_value(value.clone()).map_err(map_serde)?;
                if let OptionalAccentField::Set(ref candidate) = raw.accent {
                    match super::boards::normalize_column_accent(Some(candidate)) {
                        Ok(None) => raw.accent = OptionalAccentField::Clear,
                        Ok(Some(canonical)) => raw.accent = OptionalAccentField::Set(canonical),
                        Err(_) => {
                            return Err(DecodePayloadError::Serde {
                                field_path: "board_column.accent".to_string(),
                            });
                        }
                    }
                }
                Ok(SyncPayload::BoardColumn(raw))
            }
            EntityType::BoardCard => {
                let mut raw: BoardCardPayload =
                    serde_json::from_value(value.clone()).map_err(map_serde)?;
                match validate_linked_doc_pair(
                    raw.linked_doc_kind.as_deref(),
                    raw.linked_doc_ref.as_deref(),
                ) {
                    Ok(Some((k, r))) => {
                        raw.linked_doc_kind = Some(k);
                        raw.linked_doc_ref = Some(r);
                    }
                    Ok(None) => {
                        raw.linked_doc_kind = None;
                        raw.linked_doc_ref = None;
                    }
                    Err(field) => {
                        return Err(DecodePayloadError::Serde {
                            field_path: format!("board_card.{field}"),
                        });
                    }
                }
                Ok(SyncPayload::BoardCard(raw))
            }
            EntityType::BoardCardEvent => serde_json::from_value(value.clone())
                .map(SyncPayload::BoardCardEvent)
                .map_err(map_serde),
            EntityType::CardDiabloLine => serde_json::from_value(value.clone())
                .map(SyncPayload::CardDiabloLine)
                .map_err(map_serde),
            EntityType::CalendarEvent => {
                let raw: CalendarEventPayload =
                    serde_json::from_value(value.clone()).map_err(map_serde)?;
                super::calendar::validate_calendar_duration(raw.duration_minutes)
                    .map_err(|_| DecodePayloadError::Validation("Invalid calendar_event duration_minutes".to_string()))?;
                Ok(SyncPayload::CalendarEvent(raw))
            }
            EntityType::FocusSitting => serde_json::from_value(value.clone())
                .map(SyncPayload::FocusSitting)
                .map_err(map_serde),
            EntityType::FocusLine => serde_json::from_value(value.clone())
                .map(SyncPayload::FocusLine)
                .map_err(map_serde),
            EntityType::Draft => serde_json::from_value(value.clone())
                .map(SyncPayload::Draft)
                .map_err(map_serde),
            EntityType::Book => serde_json::from_value(value.clone())
                .map(SyncPayload::Book)
                .map_err(map_serde),
            EntityType::Note => serde_json::from_value(value.clone())
                .map(SyncPayload::Note)
                .map_err(map_serde),
            EntityType::Highlight => serde_json::from_value(value.clone())
                .map(SyncPayload::Highlight)
                .map_err(map_serde),
            EntityType::MasteryItem => {
                let raw: MasteryItemPayload =
                    serde_json::from_value(value.clone()).map_err(map_serde)?;
                validate_mastery_payload(&raw)
                    .map(SyncPayload::MasteryItem)
                    .map_err(DecodePayloadError::Validation)
            }
            EntityType::LyceumResearchItem => {
                let raw: LyceumResearchItemPayload =
                    serde_json::from_value(value.clone()).map_err(map_serde)?;
                validate_lyceum_research_payload(&raw)
                    .map(SyncPayload::LyceumResearchItem)
                    .map_err(|field| DecodePayloadError::Serde {
                        field_path: format!("lyceum_research_item.{field}"),
                    })
            }
            EntityType::LyceumVoiceProfile => {
                let raw: LyceumVoiceProfilePayload =
                    serde_json::from_value(value.clone()).map_err(map_serde)?;
                validate_lyceum_voice_profile_payload(&raw)
                    .map(SyncPayload::LyceumVoiceProfile)
                    .map_err(|field| DecodePayloadError::Serde {
                        field_path: format!("lyceum_voice_profile.{field}"),
                    })
            }
            EntityType::LyceumSnippet => {
                let raw: LyceumSnippetPayload =
                    serde_json::from_value(value.clone()).map_err(map_serde)?;
                validate_lyceum_snippet_payload(&raw)
                    .map(SyncPayload::LyceumSnippet)
                    .map_err(|field| DecodePayloadError::Serde {
                        field_path: format!("lyceum_snippet.{field}"),
                    })
            }
            EntityType::LyceumMarginalia => {
                let raw: LyceumMarginaliaPayload =
                    serde_json::from_value(value.clone()).map_err(map_serde)?;
                validate_lyceum_marginalia_payload(&raw)
                    .map(SyncPayload::LyceumMarginalia)
                    .map_err(|field| DecodePayloadError::Serde {
                        field_path: format!("lyceum_marginalia.{field}"),
                    })
            }
        }
    }

    pub fn decode_payload(entity_type: EntityType, value: &Value) -> Result<SyncPayload, String> {
        Self::decode_payload_detailed(entity_type, value).map_err(|err| match err {
            DecodePayloadError::Serde { field_path } => {
                format!("Invalid {} sync payload ({field_path})", entity_type.as_str())
            }
            DecodePayloadError::Validation(msg) => msg,
        })
    }

    /// Reads one local SQLite row and encodes it into a typed `SyncPayload`.
    /// Returns `Ok(None)` if the row or a required parent is missing/soft-deleted or lacks a `sync_id`.
    pub fn encode_row(
        conn: &Connection,
        entity_type: EntityType,
        row_id: i64,
    ) -> Result<Option<SyncPayload>, String> {
        match entity_type {
            EntityType::BoardGroup => conn
                .query_row(
                    "SELECT name, position, created_at, updated_at
                     FROM board_groups
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![row_id],
                    |r| {
                        Ok(SyncPayload::BoardGroup(BoardGroupPayload {
                            name: r.get(0)?,
                            position: r.get(1)?,
                            created_at: r.get(2)?,
                            updated_at: r.get(3)?,
                        }))
                    },
                )
                .optional()
                .map_err(|_| "Failed to encode board_group row".to_string()),

            EntityType::BoardTemplate => {
                let row: Option<(String, String, String, String)> = conn
                    .query_row(
                        "SELECT name, columns_json, created_at, updated_at
                         FROM board_templates
                         WHERE id = ?1 AND deleted_at IS NULL",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
                    )
                    .optional()
                    .map_err(|_| "Failed to encode board_template row".to_string())?;
                let Some((name, columns_json, created_at, updated_at)) = row else {
                    return Ok(None);
                };
                let columns: Vec<String> = serde_json::from_str(&columns_json)
                    .map_err(|_| "Invalid board_template columns_json".to_string())?;
                Ok(Some(SyncPayload::BoardTemplate(BoardTemplatePayload {
                    name,
                    columns,
                    created_at: Some(created_at),
                    updated_at: Some(updated_at),
                })))
            }

            EntityType::BoardAssignee => conn
                .query_row(
                    "SELECT slug, display_name, kind, created_at, updated_at
                     FROM board_assignees
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![row_id],
                    |r| {
                        Ok(SyncPayload::BoardAssignee(BoardAssigneePayload {
                            slug: r.get(0)?,
                            display_name: r.get(1)?,
                            kind: r.get(2)?,
                            created_at: r.get(3)?,
                            updated_at: r.get(4)?,
                        }))
                    },
                )
                .optional()
                .map_err(|_| "Failed to encode board_assignee row".to_string()),

            EntityType::Board => {
                let row: Option<(String, i64, String, String, Option<String>, Option<String>)> = conn
                    .query_row(
                        "SELECT b.name, b.position, b.created_at, b.updated_at, bg.sync_id, bg.deleted_at
                         FROM boards b
                         LEFT JOIN board_groups bg ON bg.id = b.group_id
                         WHERE b.id = ?1 AND b.deleted_at IS NULL",
                        params![row_id],
                        |r| {
                            Ok((
                                r.get(0)?,
                                r.get(1)?,
                                r.get(2)?,
                                r.get(3)?,
                                r.get(4)?,
                                r.get(5)?,
                            ))
                        },
                    )
                    .optional()
                    .map_err(|_| "Failed to encode board row".to_string())?;
                let Some((name, position, created_at, updated_at, group_sid, group_deleted)) = row else {
                    return Ok(None);
                };
                if group_deleted.is_some() {
                    return Ok(None);
                }
                Ok(Some(SyncPayload::Board(BoardPayload {
                    name,
                    group_sync_id: Some(
                        group_sid.unwrap_or_else(|| "seed:board-group:general".to_string()),
                    ),
                    position,
                    created_at: Some(created_at),
                    updated_at: Some(updated_at),
                })))
            }

            EntityType::BoardColumn => {
                let row: Option<(String, i64, Option<String>, String, String, Option<String>)> = conn
                    .query_row(
                        "SELECT c.name, c.position, c.accent, c.created_at, c.updated_at, b.sync_id
                         FROM board_columns c
                         JOIN boards b ON b.id = c.board_id
                         WHERE c.id = ?1 AND c.deleted_at IS NULL AND b.deleted_at IS NULL",
                        params![row_id],
                        |r| {
                            Ok((
                                r.get(0)?,
                                r.get(1)?,
                                r.get(2)?,
                                r.get(3)?,
                                r.get(4)?,
                                r.get(5)?,
                            ))
                        },
                    )
                    .optional()
                    .map_err(|_| "Failed to encode board_column row".to_string())?;
                let Some((name, position, accent, created_at, updated_at, Some(board_sync_id))) =
                    row
                else {
                    return Ok(None);
                };
                let accent_field = match accent {
                    None => OptionalAccentField::Clear,
                    Some(raw) => match super::boards::normalize_column_accent(Some(&raw))? {
                        None => OptionalAccentField::Clear,
                        Some(canonical) => OptionalAccentField::Set(canonical),
                    },
                };
                Ok(Some(SyncPayload::BoardColumn(BoardColumnPayload {
                    board_sync_id,
                    name,
                    position,
                    accent: accent_field,
                    created_at: Some(created_at),
                    updated_at: Some(updated_at),
                })))
            }

            EntityType::BoardCard => {
                let row: Option<(Option<String>, Option<String>, BoardCardPayload)> = conn
                    .query_row(
                        "SELECT b.sync_id, c.sync_id, k.title, k.description, k.position, k.lane,
                                k.card_date, k.at_time, k.card_type, k.completed_at, k.archived_at,
                                k.diablo_marked_at, k.cadence, k.assignee, k.priority,
                                k.remind_minutes, k.reminded_at, k.created_at, k.updated_at,
                                k.assignees_json, k.external_source, k.external_key,
                                k.agent_pulse, k.pulse_note, k.pulse_updated_at, k.forgejo_ref,
                                k.linked_doc_kind, k.linked_doc_ref
                         FROM board_cards k
                         JOIN boards b ON b.id = k.board_id
                         JOIN board_columns c ON c.id = k.column_id
                         WHERE k.id = ?1
                           AND k.deleted_at IS NULL
                           AND b.deleted_at IS NULL
                           AND c.deleted_at IS NULL
                           AND b.sync_id IS NOT NULL
                           AND c.sync_id IS NOT NULL",
                        params![row_id],
                        |r| {
                            let board_sid: Option<String> = r.get(0)?;
                            let col_sid: Option<String> = r.get(1)?;
                            let raw_card_type: String = r.get(8)?;
                            let raw_cadence: Option<String> = r.get(12)?;
                            let raw_assignee: Option<String> = r.get(13)?;
                            let raw_priority: Option<i64> = r.get(14)?;
                            let raw_assignees_json: Option<String> = r.get(19)?;
                            let decoded_assignees = decode_assignees_column(
                                raw_assignees_json.as_deref(),
                                raw_assignee.as_deref(),
                            );
                            let primary_assignee = decoded_assignees.first().cloned();
                            let assignees_opt = if decoded_assignees.is_empty() {
                                None
                            } else {
                                Some(decoded_assignees)
                            };
                            Ok((
                                board_sid,
                                col_sid,
                                BoardCardPayload {
                                    board_sync_id: String::new(),
                                    column_sync_id: String::new(),
                                    title: r.get(2)?,
                                    description: r.get(3)?,
                                    position: r.get(4)?,
                                    lane: r.get(5)?,
                                    card_date: r.get(6)?,
                                    at_time: r.get(7)?,
                                    card_type: normalize_card_type(&raw_card_type).to_string(),
                                    completed_at: r.get(9)?,
                                    archived_at: r.get(10)?,
                                    diablo_marked_at: r.get(11)?,
                                    cadence: normalize_cadence(raw_cadence.as_deref()),
                                    assignee: primary_assignee,
                                    assignees: assignees_opt,
                                    external_source: r.get(20)?,
                                    external_key: r.get(21)?,
                                    agent_pulse: r.get(22)?,
                                    pulse_note: r.get(23)?,
                                    pulse_updated_at: r.get(24)?,
                                    forgejo_ref: r.get(25)?,
                                    linked_doc_kind: r.get(26)?,
                                    linked_doc_ref: r.get(27)?,
                                    priority: raw_priority.filter(|p| (1..=99).contains(p)),
                                    remind_minutes: r.get(15)?,
                                    reminded_at: r.get(16)?,
                                    created_at: r.get(17)?,
                                    updated_at: r.get(18)?,
                                },
                            ))
                        },
                    )
                    .optional()
                    .map_err(|_| "Failed to encode board_card row".to_string())?;
                let Some((Some(board_sync_id), Some(column_sync_id), mut payload)) = row else {
                    return Ok(None);
                };
                let board_sync_id = board_sync_id.trim();
                let column_sync_id = column_sync_id.trim();
                if board_sync_id.is_empty() || column_sync_id.is_empty() {
                    return Ok(None);
                }
                payload.board_sync_id = board_sync_id.to_string();
                payload.column_sync_id = column_sync_id.to_string();
                Ok(Some(SyncPayload::BoardCard(payload)))
            }

            EntityType::BoardCardEvent => {
                let row: Option<(
                    Option<String>,
                    String,
                    String,
                    Option<String>,
                    Option<String>,
                    String,
                )> = conn
                    .query_row(
                        "SELECT k.sync_id, e.at, e.field, e.old_value, e.new_value, e.actor
                         FROM board_card_events e
                         JOIN board_cards k ON k.id = e.card_id
                         JOIN boards b ON b.id = k.board_id
                         WHERE e.id = ?1
                           AND e.deleted_at IS NULL
                           AND k.deleted_at IS NULL
                           AND b.deleted_at IS NULL",
                        params![row_id],
                        |r| {
                            Ok((
                                r.get(0)?,
                                r.get(1)?,
                                r.get(2)?,
                                r.get(3)?,
                                r.get(4)?,
                                r.get(5)?,
                            ))
                        },
                    )
                    .optional()
                    .map_err(|_| "Failed to encode board_card_event row".to_string())?;
                let Some((Some(card_sync_id), at, field, old_raw, new_raw, actor)) = row else {
                    return Ok(None);
                };
                let translate_col_to_sync = |raw: Option<String>| -> Option<String> {
                    let v = raw?;
                    if field == "column" {
                        if let Ok(local_col_id) = v.trim().parse::<i64>() {
                            if let Ok(Some(col_sid)) = conn
                                .query_row(
                                    "SELECT sync_id FROM board_columns WHERE id = ?1",
                                    params![local_col_id],
                                    |r| r.get::<_, Option<String>>(0),
                                )
                                .optional()
                                .map(Option::flatten)
                            {
                                return Some(col_sid);
                            }
                        }
                    }
                    Some(v)
                };
                Ok(Some(SyncPayload::BoardCardEvent(BoardCardEventPayload {
                    card_sync_id,
                    at,
                    old_value: translate_col_to_sync(old_raw),
                    new_value: translate_col_to_sync(new_raw),
                    field,
                    actor,
                })))
            }

            EntityType::CardDiabloLine => {
                let row: Option<(Option<String>, String, String)> = conn
                    .query_row(
                        "SELECT k.sync_id, l.role, l.content
                         FROM card_diablo_lines l
                         JOIN board_cards k ON k.id = l.card_id
                         JOIN boards b ON b.id = k.board_id
                         WHERE l.id = ?1
                           AND l.deleted_at IS NULL
                           AND k.deleted_at IS NULL
                           AND b.deleted_at IS NULL",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                    )
                    .optional()
                    .map_err(|_| "Failed to encode card_diablo_line row".to_string())?;
                let Some((Some(card_sync_id), role, content)) = row else {
                    return Ok(None);
                };
                Ok(Some(SyncPayload::CardDiabloLine(CardDiabloLinePayload {
                    card_sync_id,
                    role,
                    content,
                })))
            }

            EntityType::CalendarEvent => conn
                .query_row(
                    "SELECT day, kind, text, at_time, duration_minutes, created_at, updated_at
                     FROM calendar_events
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![row_id],
                    |r| {
                        Ok(SyncPayload::CalendarEvent(CalendarEventPayload {
                            day: r.get(0)?,
                            kind: r.get(1)?,
                            text: r.get(2)?,
                            at_time: r.get(3)?,
                            duration_minutes: r.get(4)?,
                            created_at: r.get(5)?,
                            updated_at: r.get(6)?,
                        }))
                    },
                )
                .optional()
                .map_err(|_| "Failed to encode calendar_event row".to_string()),

            EntityType::FocusSitting => {
                let row: Option<(String, Option<i64>, String)> = conn
                    .query_row(
                        "SELECT body, pinned_card_id, updated_at
                         FROM focus_sittings
                         WHERE id = ?1 AND deleted_at IS NULL",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                    )
                    .optional()
                    .map_err(|_| "Failed to encode focus_sitting row".to_string())?;
                let Some((body, pinned_card_id, updated_at)) = row else {
                    return Ok(None);
                };
                let pinned_card_sync_id: Option<String> = match pinned_card_id {
                    Some(cid) => conn
                        .query_row(
                            "SELECT sync_id FROM board_cards WHERE id = ?1 AND deleted_at IS NULL",
                            params![cid],
                            |r| r.get::<_, Option<String>>(0),
                        )
                        .optional()
                        .map_err(|_| "Failed to resolve pinned card sync_id".to_string())?
                        .flatten(),
                    None => None,
                };
                Ok(Some(SyncPayload::FocusSitting(FocusSittingPayload {
                    pinned_card_sync_id,
                    body,
                    updated_at: Some(updated_at),
                })))
            }

            EntityType::FocusLine => conn
                .query_row(
                    "SELECT text, done, position, created_at, updated_at
                     FROM focus_lines
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![row_id],
                    |r| {
                        Ok(SyncPayload::FocusLine(FocusLinePayload {
                            text: r.get(0)?,
                            done: r.get::<_, i64>(1)? != 0,
                            position: r.get(2)?,
                            created_at: r.get(3)?,
                            updated_at: r.get(4)?,
                        }))
                    },
                )
                .optional()
                .map_err(|_| "Failed to encode focus_line row".to_string()),

            EntityType::Draft => conn
                .query_row(
                    "SELECT title, body, folder, tags_json, created_at, updated_at
                     FROM drafts
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![row_id],
                    |r| {
                        Ok(SyncPayload::Draft(DraftPayload {
                            title: r.get(0)?,
                            body: r.get(1)?,
                            folder: r.get(2)?,
                            tags_json: r.get(3)?,
                            created_at: r.get(4)?,
                            updated_at: r.get(5)?,
                        }))
                    },
                )
                .optional()
                .map_err(|_| "Failed to encode draft row".to_string()),

            EntityType::Book => conn
                .query_row(
                    // Intentionally excludes `source_path` (local device path is never synced).
                    "SELECT title, author, status, source_kind, source_url, created_at, updated_at
                     FROM books
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![row_id],
                    |r| {
                        Ok(SyncPayload::Book(BookPayload {
                            title: r.get(0)?,
                            author: r.get(1)?,
                            status: r.get(2)?,
                            source_kind: r.get(3)?,
                            source_url: r.get(4)?,
                            created_at: r.get(5)?,
                            updated_at: r.get(6)?,
                        }))
                    },
                )
                .optional()
                .map_err(|_| "Failed to encode book row".to_string()),

            EntityType::Note => {
                let row: Option<(Option<String>, String, String, String, String)> = conn
                    .query_row(
                        "SELECT b.sync_id, n.content, n.location, n.created_at, n.updated_at
                         FROM notes n
                         JOIN books b ON b.id = n.book_id
                         WHERE n.id = ?1 AND n.deleted_at IS NULL AND b.deleted_at IS NULL",
                        params![row_id],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
                    )
                    .optional()
                    .map_err(|_| "Failed to encode note row".to_string())?;
                let Some((Some(book_sync_id), content, location, created_at, updated_at)) = row else {
                    return Ok(None);
                };
                Ok(Some(SyncPayload::Note(NotePayload {
                    book_sync_id,
                    content,
                    location,
                    created_at: Some(created_at),
                    updated_at: Some(updated_at),
                })))
            }

            EntityType::Highlight => {
                let row: Option<(
                    Option<String>,
                    Option<String>,
                    String,
                    String,
                    String,
                    String,
                )> = conn
                    .query_row(
                        "SELECT b.sync_id,
                                CASE WHEN n.deleted_at IS NULL THEN n.sync_id ELSE NULL END,
                                h.text, h.location, h.created_at, h.updated_at
                         FROM highlights h
                         JOIN books b ON b.id = h.book_id
                         LEFT JOIN notes n ON n.id = h.note_id
                         WHERE h.id = ?1 AND h.deleted_at IS NULL AND b.deleted_at IS NULL",
                        params![row_id],
                        |r| {
                            Ok((
                                r.get(0)?,
                                r.get(1)?,
                                r.get(2)?,
                                r.get(3)?,
                                r.get(4)?,
                                r.get(5)?,
                            ))
                        },
                    )
                    .optional()
                    .map_err(|_| "Failed to encode highlight row".to_string())?;
                let Some((
                    Some(book_sync_id),
                    note_sync_id,
                    text,
                    location,
                    created_at,
                    updated_at,
                )) = row
                else {
                    return Ok(None);
                };
                Ok(Some(SyncPayload::Highlight(HighlightPayload {
                    book_sync_id,
                    note_sync_id,
                    text,
                    location,
                    created_at: Some(created_at),
                    updated_at: Some(updated_at),
                })))
            }

            EntityType::MasteryItem => conn
                .query_row(
                    "SELECT title, prompt, reference_answer, source_ref, rung,
                            stability, difficulty, reps, lapses, due_at, last_reviewed_at,
                            created_at, updated_at
                     FROM mastery_items
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![row_id],
                    |r| {
                        Ok(SyncPayload::MasteryItem(MasteryItemPayload {
                            title: r.get(0)?,
                            prompt: r.get(1)?,
                            reference_answer: r.get(2)?,
                            source_ref: r.get(3)?,
                            rung: r.get(4)?,
                            stability: r.get(5)?,
                            difficulty: r.get(6)?,
                            reps: r.get(7)?,
                            lapses: r.get(8)?,
                            due_at: r.get(9)?,
                            last_reviewed_at: r.get(10)?,
                            created_at: r.get(11)?,
                            updated_at: r.get(12)?,
                        }))
                    },
                )
                .optional()
                .map_err(|_| "Failed to encode mastery_item row".to_string()),

            EntityType::LyceumResearchItem => conn
                .query_row(
                    "SELECT doc_kind, doc_ref, item_kind, title, url, excerpt, note,
                            author, source_meta, created_at, updated_at
                     FROM lyceum_research_items
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![row_id],
                    |r| {
                        Ok(SyncPayload::LyceumResearchItem(LyceumResearchItemPayload {
                            doc_kind: r.get(0)?,
                            doc_ref: r.get(1)?,
                            item_kind: r.get(2)?,
                            title: r.get(3)?,
                            url: r.get(4)?,
                            excerpt: r.get(5)?,
                            note: r.get(6)?,
                            author: r.get(7)?,
                            source_meta: r.get(8)?,
                            created_at: r.get(9)?,
                            updated_at: r.get(10)?,
                        }))
                    },
                )
                .optional()
                .map_err(|_| "Failed to encode lyceum_research_item row".to_string()),

            EntityType::LyceumVoiceProfile => conn
                .query_row(
                    "SELECT name, audience, pov, cadence, banned_phrases, sample_excerpt,
                            created_at, updated_at
                     FROM lyceum_voice_profiles
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![row_id],
                    |r| {
                        Ok(SyncPayload::LyceumVoiceProfile(LyceumVoiceProfilePayload {
                            name: r.get(0)?,
                            audience: r.get(1)?,
                            pov: r.get(2)?,
                            cadence: r.get(3)?,
                            banned_phrases: r.get(4)?,
                            sample_excerpt: r.get(5)?,
                            created_at: r.get(6)?,
                            updated_at: r.get(7)?,
                        }))
                    },
                )
                .optional()
                .map_err(|_| "Failed to encode lyceum_voice_profile row".to_string()),

            EntityType::LyceumSnippet => conn
                .query_row(
                    "SELECT trigger, label, body, created_at, updated_at
                     FROM lyceum_snippets
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![row_id],
                    |r| {
                        Ok(SyncPayload::LyceumSnippet(LyceumSnippetPayload {
                            trigger: r.get(0)?,
                            label: r.get(1)?,
                            body: r.get(2)?,
                            created_at: r.get(3)?,
                            updated_at: r.get(4)?,
                        }))
                    },
                )
                .optional()
                .map_err(|_| "Failed to encode lyceum_snippet row".to_string()),

            EntityType::LyceumMarginalia => conn
                .query_row(
                    "SELECT doc_kind, doc_ref, quote_text, prefix_context, suffix_context,
                            body, resolved, created_at, updated_at
                     FROM lyceum_marginalia
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![row_id],
                    |r| {
                        Ok(SyncPayload::LyceumMarginalia(LyceumMarginaliaPayload {
                            doc_kind: r.get(0)?,
                            doc_ref: r.get(1)?,
                            quote_text: r.get(2)?,
                            prefix_context: r.get(3)?,
                            suffix_context: r.get(4)?,
                            body: r.get(5)?,
                            resolved: r.get(6)?,
                            created_at: r.get(7)?,
                            updated_at: r.get(8)?,
                        }))
                    },
                )
                .optional()
                .map_err(|_| "Failed to encode lyceum_marginalia row".to_string()),
        }
    }
}

pub fn normalize_focus_sitting_sync_id(raw: &str) -> &str {
    if raw == LEGACY_FOCUS_SITTING_SYNC_ID || raw.trim().is_empty() {
        CANONICAL_FOCUS_SITTING_SYNC_ID
    } else {
        raw
    }
}

/// Deterministic bounded `entity_sync_id` for conflict copies: `conflict:<sha256_32>:<delta_16>` (`<= 58` bytes).
pub fn derive_conflict_sync_id(entity_sync_id: &str, delta_id: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(entity_sync_id.as_bytes());
    let digest = hasher.finalize();
    let mut hash_hex = String::with_capacity(32);
    for b in &digest[..16] {
        use std::fmt::Write as _;
        let _ = write!(&mut hash_hex, "{b:02x}");
    }
    let delta_prefix: String = delta_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(16)
        .collect();
    format!("conflict:{hash_hex}:{delta_prefix}")
}

fn is_forbidden_ipv4(ip: Ipv4Addr) -> bool {
    ip.is_loopback()
        || ip.is_link_local()
        || ip.is_unspecified()
        || ip.is_multicast()
        || ip.is_broadcast()
}

fn is_forbidden_ipv6(ip: Ipv6Addr) -> bool {
    let seg0 = ip.segments()[0];
    let is_link_local = (seg0 & 0xffc0) == 0xfe80;
    let is_ula = (seg0 & 0xfe00) == 0xfc00;
    ip.is_loopback()
        || ip.is_unspecified()
        || ip.is_multicast()
        || is_link_local
        || is_ula
        || ip.to_ipv4_mapped().is_some()
}

/// Validates a synced `books.source_url` fail-closed. Empty string is permitted.
pub fn is_valid_source_url(raw: &str) -> bool {
    if raw.chars().any(|c| c.is_control()) {
        return false;
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return true;
    }
    let Ok(parsed) = Url::parse(trimmed) else {
        return false;
    };
    if !matches!(parsed.scheme(), "http" | "https") {
        return false;
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return false;
    }
    match parsed.host() {
        Some(Host::Domain(domain)) => {
            if domain.is_empty() || domain.ends_with('.') {
                return false;
            }
            let lower = domain.to_ascii_lowercase();
            if lower == "localhost" || lower.ends_with(".localhost") {
                return false;
            }
            true
        }
        Some(Host::Ipv4(ip)) => !is_forbidden_ipv4(ip),
        Some(Host::Ipv6(ip)) => !is_forbidden_ipv6(ip),
        None => false,
    }
}

/// Static compile-time SQL lookup for `(sync_id, sync_hlc)` by `EntityType` (zero `format!` SQL).
pub fn select_sync_meta(
    conn: &Connection,
    entity_type: EntityType,
    row_id: i64,
) -> Result<Option<(Option<String>, Option<String>)>, String> {
    conn.query_row(
        entity_type.descriptor().select_sync_meta_sql,
        params![row_id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )
    .optional()
    .map_err(|_| "Sync metadata lookup failed".to_string())
}

/// Static compile-time SQL update for `(sync_id, sync_hlc)` by `EntityType`.
pub fn stamp_sync_meta(
    conn: &Connection,
    entity_type: EntityType,
    row_id: i64,
    sync_id: &str,
    hlc: &str,
) -> Result<(), String> {
    conn.execute(
        entity_type.descriptor().stamp_sync_meta_sql,
        params![sync_id, hlc, row_id],
    )
    .map_err(|_| "Sync metadata stamp failed".to_string())?;
    Ok(())
}

/// Static compile-time SQL soft-delete by `EntityType`.
pub fn soft_delete_sync_meta(
    conn: &Connection,
    entity_type: EntityType,
    row_id: i64,
    sync_id: &str,
    hlc: &str,
) -> Result<(), String> {
    conn.execute(
        entity_type.descriptor().soft_delete_sync_meta_sql,
        params![sync_id, hlc, row_id],
    )
    .map_err(|_| "Failed to soft-delete synced row".to_string())?;
    Ok(())
}

#[cfg(test)]
mod descriptor_tests {
    use std::collections::HashSet;

    use super::*;

    #[test]
    fn entity_descriptors_are_complete_unique_and_topologically_ordered() {
        assert_eq!(ENTITY_DESCRIPTORS.len(), 20);
        assert_eq!(EntityType::ALL.len(), ENTITY_DESCRIPTORS.len());

        let mut seen_types = HashSet::new();
        let mut seen_names = HashSet::new();
        let mut seen_tables = HashSet::new();
        let mut prev_tier = 0u8;

        for (idx, desc) in ENTITY_DESCRIPTORS.iter().enumerate() {
            assert_eq!(desc.entity_type as usize, idx);
            assert_eq!(EntityType::ALL[idx], desc.entity_type);
            assert_eq!(desc.entity_type.descriptor(), desc);
            assert_eq!(desc.entity_type.as_str(), desc.as_str);
            assert_eq!(desc.entity_type.table_name(), desc.table);
            assert_eq!(desc.entity_type.topo_tier(), i64::from(desc.topo_tier));
            assert_eq!(EntityType::from_str(desc.as_str), Ok(desc.entity_type));

            assert!(
                seen_types.insert(desc.entity_type),
                "duplicate entity_type: {:?}",
                desc.entity_type
            );
            assert!(
                seen_names.insert(desc.as_str),
                "duplicate as_str: {}",
                desc.as_str
            );
            assert!(
                seen_tables.insert(desc.table),
                "duplicate table: {}",
                desc.table
            );

            assert!(
                desc.topo_tier >= prev_tier,
                "ENTITY_DESCRIPTORS must be ordered by non-decreasing topo_tier: {:?} ({}) < prev ({})",
                desc.entity_type,
                desc.topo_tier,
                prev_tier
            );
            prev_tier = desc.topo_tier;

            assert!(desc.select_sync_meta_sql.contains(desc.table));
            assert!(desc.stamp_sync_meta_sql.contains(desc.table));
            assert!(desc.soft_delete_sync_meta_sql.contains(desc.table));
            assert!(desc.select_by_sync_id_sql.contains(desc.table));
            assert!(desc.tombstone_by_id_sql.contains(desc.table));
            assert!(desc.tombstone_by_sync_id_sql.contains(desc.table));
            assert!(desc.backfill_stamp_sql.contains(desc.table));
        }

        // Foreign-key parent-before-child tier invariants
        let fk_edges = [
            (EntityType::BoardGroup, EntityType::Board),
            (EntityType::Board, EntityType::BoardColumn),
            (EntityType::Board, EntityType::BoardCard),
            (EntityType::BoardColumn, EntityType::BoardCard),
            (EntityType::BoardCard, EntityType::BoardCardEvent),
            (EntityType::BoardCard, EntityType::CardDiabloLine),
            (EntityType::BoardCard, EntityType::FocusSitting),
            (EntityType::Book, EntityType::Note),
            (EntityType::Book, EntityType::Highlight),
            (EntityType::Note, EntityType::Highlight),
        ];
        for (parent, child) in fk_edges {
            assert!(
                parent.topo_tier() < child.topo_tier(),
                "parent {:?} (tier {}) must precede child {:?} (tier {})",
                parent,
                parent.topo_tier(),
                child,
                child.topo_tier()
            );
        }

        assert!(EntityType::from_str("not_a_real_entity").is_err());
    }
}
