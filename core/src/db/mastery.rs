use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use super::Store;

pub const MAX_MASTERY_TITLE_CHARS: usize = 240;
pub const MAX_MASTERY_PROMPT_CHARS: usize = 4000;
pub const MAX_MASTERY_REFERENCE_CHARS: usize = 8000;
pub const MAX_MASTERY_LIST_LIMIT: i64 = 2000;
pub const DEFAULT_MASTERY_LIST_LIMIT: i64 = 500;
pub const DEFAULT_MASTERY_DUE_LIMIT: i64 = 100;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MasteryItem {
    pub id: i64,
    pub title: String,
    pub prompt: String,
    pub reference_answer: String,
    pub source_ref: String,
    pub rung: i64,
    pub stability: f64,
    pub difficulty: f64,
    pub reps: i64,
    pub lapses: i64,
    pub due_at: String,
    pub last_reviewed_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MasteryItemInput {
    #[serde(default)]
    pub id: Option<i64>,
    pub title: String,
    pub prompt: String,
    #[serde(default)]
    pub reference_answer: Option<String>,
    #[serde(default)]
    pub source_ref: Option<String>,
    #[serde(default)]
    pub rung: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[repr(i64)]
pub enum MasteryRating {
    Again = 1,
    Hard = 2,
    Good = 3,
    Easy = 4,
}

impl MasteryRating {
    pub fn from_i64(value: i64) -> Result<Self, String> {
        match value {
            1 => Ok(Self::Again),
            2 => Ok(Self::Hard),
            3 => Ok(Self::Good),
            4 => Ok(Self::Easy),
            _ => Err("Mastery rating must be 1 (Again), 2 (Hard), 3 (Good), or 4 (Easy).".to_string()),
        }
    }

    pub fn as_i64(self) -> i64 {
        self as i64
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentTelemetryRow {
    pub agent_id: i64,
    pub turn_count: i64,
    pub total_prompt_tokens: i64,
    pub total_completion_tokens: i64,
    pub avg_elapsed_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UtcTimestamp {
    pub unix_secs: i64,
    pub millis: u32,
}

fn is_leap_year(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}

fn days_in_month(year: i64, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap_year(year) {
                29
            } else {
                28
            }
        }
        _ => 0,
    }
}

/// Howard Hinnant's civil-to-days algorithm (days since 1970-01-01).
fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400) as u64;
    let m = month as u64;
    let d = day as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe as i64 - 719_468
}

/// Howard Hinnant's days-to-civil algorithm (inverse of `days_from_civil`).
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = if m <= 2 { y + 1 } else { y };
    (year, m, d)
}

fn parse_ascii_digits(bytes: &[u8]) -> Option<u32> {
    if bytes.is_empty() || !bytes.iter().all(u8::is_ascii_digit) {
        return None;
    }
    let s = std::str::from_utf8(bytes).ok()?;
    s.parse::<u32>().ok()
}

/// Strict RFC 3339 timestamp parser (UTC `Z` or `±HH:MM` offset, optional fractional seconds).
pub fn parse_rfc3339_utc(raw: &str) -> Result<UtcTimestamp, String> {
    let b = raw.as_bytes();
    if b.len() < 20 {
        return Err("Timestamp must be valid RFC 3339.".to_string());
    }
    if b[4] != b'-' || b[7] != b'-' || !matches!(b[10], b'T' | b't') || b[13] != b':' || b[16] != b':' {
        return Err("Timestamp must be valid RFC 3339.".to_string());
    }
    let year = parse_ascii_digits(&b[0..4]).ok_or_else(|| "Invalid RFC 3339 year.".to_string())? as i64;
    let month = parse_ascii_digits(&b[5..7]).ok_or_else(|| "Invalid RFC 3339 month.".to_string())?;
    let day = parse_ascii_digits(&b[8..10]).ok_or_else(|| "Invalid RFC 3339 day.".to_string())?;
    let hour = parse_ascii_digits(&b[11..13]).ok_or_else(|| "Invalid RFC 3339 hour.".to_string())?;
    let minute = parse_ascii_digits(&b[14..16]).ok_or_else(|| "Invalid RFC 3339 minute.".to_string())?;
    let second = parse_ascii_digits(&b[17..19]).ok_or_else(|| "Invalid RFC 3339 second.".to_string())?;

    if !(1..=12).contains(&month) {
        return Err("Invalid RFC 3339 month.".to_string());
    }
    let max_day = days_in_month(year, month);
    if day < 1 || day > max_day {
        return Err("Invalid RFC 3339 day.".to_string());
    }
    if hour > 23 || minute > 59 || second > 59 {
        return Err("Invalid RFC 3339 time.".to_string());
    }

    let mut idx = 19;
    let mut millis = 0u32;
    if idx < b.len() && b[idx] == b'.' {
        idx += 1;
        let frac_start = idx;
        while idx < b.len() && b[idx].is_ascii_digit() {
            idx += 1;
        }
        let frac_len = idx - frac_start;
        if frac_len == 0 || frac_len > 9 {
            return Err("Invalid RFC 3339 fractional seconds.".to_string());
        }
        let mut scale = 100u32;
        for &digit in &b[frac_start..frac_start + frac_len.min(3)] {
            millis += (digit - b'0') as u32 * scale;
            scale /= 10;
        }
    }

    if idx >= b.len() {
        return Err("Missing RFC 3339 timezone offset.".to_string());
    }

    let offset_secs: i64 = if matches!(b[idx], b'Z' | b'z') {
        if idx + 1 != b.len() {
            return Err("Unexpected trailing characters in RFC 3339 timestamp.".to_string());
        }
        0
    } else if matches!(b[idx], b'+' | b'-') {
        if idx + 6 != b.len() || b[idx + 3] != b':' {
            return Err("Invalid RFC 3339 timezone offset.".to_string());
        }
        let sign: i64 = if b[idx] == b'+' { 1 } else { -1 };
        let off_h = parse_ascii_digits(&b[idx + 1..idx + 3])
            .ok_or_else(|| "Invalid RFC 3339 offset hour.".to_string())?;
        let off_m = parse_ascii_digits(&b[idx + 4..idx + 6])
            .ok_or_else(|| "Invalid RFC 3339 offset minute.".to_string())?;
        if off_h > 23 || off_m > 59 {
            return Err("Invalid RFC 3339 timezone offset.".to_string());
        }
        sign * ((off_h as i64) * 3600 + (off_m as i64) * 60)
    } else {
        return Err("Invalid RFC 3339 timezone designator.".to_string());
    };

    let days = days_from_civil(year, month, day);
    let local_secs = days
        .checked_mul(86_400)
        .and_then(|d| d.checked_add((hour as i64) * 3600 + (minute as i64) * 60 + (second as i64)))
        .ok_or_else(|| "RFC 3339 timestamp overflow.".to_string())?;
    let unix_secs = local_secs
        .checked_sub(offset_secs)
        .ok_or_else(|| "RFC 3339 timestamp overflow.".to_string())?;

    Ok(UtcTimestamp { unix_secs, millis })
}

impl UtcTimestamp {
    pub fn add_days(self, days: i64) -> Result<Self, String> {
        let delta = days
            .checked_mul(86_400)
            .ok_or_else(|| "Timestamp day addition overflow.".to_string())?;
        let unix_secs = self
            .unix_secs
            .checked_add(delta)
            .ok_or_else(|| "Timestamp day addition overflow.".to_string())?;
        Ok(Self {
            unix_secs,
            millis: self.millis,
        })
    }

    pub fn to_rfc3339(self) -> String {
        let days = self.unix_secs.div_euclid(86_400);
        let secs_of_day = self.unix_secs.rem_euclid(86_400) as u32;
        let (year, month, day) = civil_from_days(days);
        let hour = secs_of_day / 3600;
        let minute = (secs_of_day % 3600) / 60;
        let second = secs_of_day % 60;
        if self.millis > 0 {
            format!(
                "{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{:03}Z",
                self.millis
            )
        } else {
            format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z")
        }
    }
}

pub fn validate_rfc3339_ts(raw: &str) -> Result<String, String> {
    parse_rfc3339_utc(raw).map(|ts| ts.to_rfc3339())
}

pub fn validate_mastery_source_ref(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err("Mastery source_ref must not contain control characters.".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("%2e%2e") || lower.contains("%2f") || lower.contains("%5c") {
        return Err("Mastery source_ref contains forbidden percent-encoded path tokens.".to_string());
    }

    if let Some(rest) = trimmed.strip_prefix("card:#") {
        if rest.is_empty()
            || rest.starts_with('0')
            || !rest.bytes().all(|b| b.is_ascii_digit())
            || rest.parse::<i64>().is_err()
        {
            return Err("Invalid card source_ref; expected card:#<positive-id>.".to_string());
        }
        return Ok(trimmed.to_string());
    }

    if let Some(rest) = trimmed.strip_prefix("book:") {
        if rest.is_empty()
            || rest.len() > 64
            || !rest
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            return Err("Invalid book source_ref; expected book:<id>.".to_string());
        }
        return Ok(trimmed.to_string());
    }

    if let Some(rest) = trimmed.strip_prefix("note:") {
        if rest.is_empty() || rest.chars().count() > 480 {
            return Err("Invalid note source_ref length.".to_string());
        }
        if rest.starts_with('/') || rest.contains('\\') || rest.contains('\0') {
            return Err("Invalid note source_ref path.".to_string());
        }
        for seg in rest.split('/') {
            if seg == ".." {
                return Err("Note source_ref must not contain '..' segments.".to_string());
            }
        }
        return Ok(trimmed.to_string());
    }

    Err("Invalid mastery source_ref; expected '', card:#<id>, book:<id>, or note:<relPath>.".to_string())
}

pub fn validate_mastery_fields(
    title: &str,
    prompt: &str,
    reference_answer: &str,
    source_ref: &str,
    rung: i64,
    stability: f64,
    difficulty: f64,
    reps: i64,
    lapses: i64,
) -> Result<(String, String, String, String), String> {
    let title = title.trim();
    if title.is_empty() || title.chars().count() > MAX_MASTERY_TITLE_CHARS {
        return Err("Mastery title must be 1 to 240 characters.".to_string());
    }
    let prompt = prompt.trim();
    if prompt.is_empty() || prompt.chars().count() > MAX_MASTERY_PROMPT_CHARS {
        return Err("Mastery prompt must be 1 to 4000 characters.".to_string());
    }
    if reference_answer.chars().count() > MAX_MASTERY_REFERENCE_CHARS {
        return Err("Mastery reference answer must be 8000 characters or fewer.".to_string());
    }
    let source_ref = validate_mastery_source_ref(source_ref)?;
    if !(1..=4).contains(&rung) {
        return Err("Mastery rung must be between 1 and 4.".to_string());
    }
    if !stability.is_finite() || !(0.5..=36500.0).contains(&stability) {
        return Err("Mastery stability must be finite and between 0.5 and 36500.0.".to_string());
    }
    if !difficulty.is_finite() || !(1.0..=10.0).contains(&difficulty) {
        return Err("Mastery difficulty must be finite and between 1.0 and 10.0.".to_string());
    }
    if reps < 0 || lapses < 0 {
        return Err("Mastery reps and lapses must be non-negative.".to_string());
    }
    Ok((
        title.to_string(),
        prompt.to_string(),
        reference_answer.to_string(),
        source_ref,
    ))
}

#[derive(Debug, Clone, PartialEq)]
pub struct FsrsReviewUpdate {
    pub rung: i64,
    pub stability: f64,
    pub difficulty: f64,
    pub reps: i64,
    pub lapses: i64,
    pub due_at: String,
    pub last_reviewed_at: String,
}

/// Authoritative deterministic FSRS-lite scheduler (Phase 11 spec Section 2.1).
pub fn compute_fsrs_review(
    current_rung: i64,
    current_stability: f64,
    current_difficulty: f64,
    current_reps: i64,
    current_lapses: i64,
    rating: MasteryRating,
    advance_rung: bool,
    now_iso: &str,
) -> Result<FsrsReviewUpdate, String> {
    let now = parse_rfc3339_utc(now_iso)?;
    if !(1..=4).contains(&current_rung) {
        return Err("Mastery rung must be between 1 and 4.".to_string());
    }
    let mut stability = if current_stability.is_finite() {
        current_stability.clamp(0.5, 36500.0)
    } else {
        1.0
    };
    let mut difficulty = if current_difficulty.is_finite() {
        current_difficulty.clamp(1.0, 10.0)
    } else {
        5.0
    };
    let mut reps = current_reps.max(0);
    let mut lapses = current_lapses.max(0);

    let interval_days: i64 = match rating {
        MasteryRating::Again => {
            lapses = lapses.saturating_add(1);
            reps = 0;
            stability = (stability * 0.5).max(0.5);
            difficulty = (difficulty + 1.0).min(10.0);
            1
        }
        MasteryRating::Hard => {
            reps = reps.saturating_add(1);
            stability = (stability * 1.2).clamp(1.0, 36500.0);
            difficulty = (difficulty + 0.3).min(10.0);
            stability.round().max(1.0) as i64
        }
        MasteryRating::Good => {
            reps = reps.saturating_add(1);
            stability = if reps == 1 {
                2.0
            } else {
                (stability * 2.1).clamp(1.0, 36500.0)
            };
            difficulty = (difficulty - 0.1).max(1.0);
            stability.round().max(1.0) as i64
        }
        MasteryRating::Easy => {
            reps = reps.saturating_add(1);
            stability = if reps == 1 {
                4.0
            } else {
                (stability * 2.8).clamp(1.0, 36500.0)
            };
            difficulty = (difficulty - 0.5).max(1.0);
            stability.round().max(2.0) as i64
        }
    };

    let mut rung = current_rung;
    if advance_rung && matches!(rating, MasteryRating::Good | MasteryRating::Easy) && rung < 4 {
        rung += 1;
    }

    let due_at = now.add_days(interval_days)?.to_rfc3339();
    let last_reviewed_at = now.to_rfc3339();

    Ok(FsrsReviewUpdate {
        rung,
        stability,
        difficulty,
        reps,
        lapses,
        due_at,
        last_reviewed_at,
    })
}

fn row_to_mastery_item(row: &rusqlite::Row<'_>) -> rusqlite::Result<MasteryItem> {
    Ok(MasteryItem {
        id: row.get(0)?,
        title: row.get(1)?,
        prompt: row.get(2)?,
        reference_answer: row.get(3)?,
        source_ref: row.get(4)?,
        rung: row.get(5)?,
        stability: row.get(6)?,
        difficulty: row.get(7)?,
        reps: row.get(8)?,
        lapses: row.get(9)?,
        due_at: row.get(10)?,
        last_reviewed_at: row.get(11)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
    })
}

impl Store {
    fn mastery_item_by_id(&self, id: i64) -> Result<Option<MasteryItem>, String> {
        self.conn
            .query_row(
                "SELECT id, title, prompt, reference_answer, source_ref, rung,
                        stability, difficulty, reps, lapses, due_at, last_reviewed_at,
                        created_at, updated_at
                 FROM mastery_items
                 WHERE id = ?1 AND deleted_at IS NULL",
                params![id],
                row_to_mastery_item,
            )
            .optional()
            .map_err(|err| err.to_string())
    }

    /// Lists non-deleted mastery items ordered by `due_at ASC, id ASC`.
    pub fn list_mastery_items(&self, limit: Option<i64>) -> Result<Vec<MasteryItem>, String> {
        let cap = limit
            .unwrap_or(DEFAULT_MASTERY_LIST_LIMIT)
            .clamp(1, MAX_MASTERY_LIST_LIMIT);
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, title, prompt, reference_answer, source_ref, rung,
                        stability, difficulty, reps, lapses, due_at, last_reviewed_at,
                        created_at, updated_at
                 FROM mastery_items
                 WHERE deleted_at IS NULL
                 ORDER BY due_at ASC, id ASC
                 LIMIT ?1",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map(params![cap], row_to_mastery_item)
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Lists non-deleted mastery items due at or before `now_iso`.
    pub fn list_due_mastery_items(
        &self,
        now_iso: &str,
        limit: Option<i64>,
    ) -> Result<Vec<MasteryItem>, String> {
        let now_canonical = validate_rfc3339_ts(now_iso)?;
        let cap = limit
            .unwrap_or(DEFAULT_MASTERY_DUE_LIMIT)
            .clamp(1, MAX_MASTERY_LIST_LIMIT);
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, title, prompt, reference_answer, source_ref, rung,
                        stability, difficulty, reps, lapses, due_at, last_reviewed_at,
                        created_at, updated_at
                 FROM mastery_items
                 WHERE deleted_at IS NULL AND due_at <= ?1
                 ORDER BY due_at ASC, id ASC
                 LIMIT ?2",
            )
            .map_err(|err| err.to_string())?;
        let rows = stmt
            .query_map(params![now_canonical, cap], row_to_mastery_item)
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// Creates a new mastery item or updates an existing item's metadata while preserving FSRS state.
    pub fn upsert_mastery_item(&self, input: &MasteryItemInput) -> Result<MasteryItem, String> {
        let reference_answer = input.reference_answer.as_deref().unwrap_or("");
        let source_ref = input.source_ref.as_deref().unwrap_or("");
        let now: String = self
            .conn
            .query_row(
                "SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
                [],
                |r| r.get(0),
            )
            .map_err(|err| err.to_string())?;

        if let Some(existing_id) = input.id {
            let existing = self
                .mastery_item_by_id(existing_id)?
                .ok_or_else(|| format!("No mastery item with id {existing_id}"))?;
            let rung = input.rung.unwrap_or(existing.rung);
            let (title, prompt, reference_answer, source_ref) = validate_mastery_fields(
                &input.title,
                &input.prompt,
                reference_answer,
                source_ref,
                rung,
                existing.stability,
                existing.difficulty,
                existing.reps,
                existing.lapses,
            )?;
            self.conn
                .execute(
                    "UPDATE mastery_items
                     SET title = ?1, prompt = ?2, reference_answer = ?3, source_ref = ?4,
                         rung = ?5, updated_at = ?6
                     WHERE id = ?7 AND deleted_at IS NULL",
                    params![title, prompt, reference_answer, source_ref, rung, now, existing_id],
                )
                .map_err(|err| err.to_string())?;
            self.maybe_enqueue_sync_upsert("mastery_item", existing_id);
            return self
                .mastery_item_by_id(existing_id)?
                .ok_or_else(|| format!("No mastery item with id {existing_id}"));
        }

        let rung = input.rung.unwrap_or(1);
        let (title, prompt, reference_answer, source_ref) = validate_mastery_fields(
            &input.title,
            &input.prompt,
            reference_answer,
            source_ref,
            rung,
            1.0,
            5.0,
            0,
            0,
        )?;
        self.conn
            .execute(
                "INSERT INTO mastery_items (
                    title, prompt, reference_answer, source_ref, rung,
                    stability, difficulty, reps, lapses, due_at, last_reviewed_at,
                    created_at, updated_at
                 )
                 VALUES (?1, ?2, ?3, ?4, ?5, 1.0, 5.0, 0, 0, ?6, NULL, ?6, ?6)",
                params![title, prompt, reference_answer, source_ref, rung, now],
            )
            .map_err(|err| err.to_string())?;
        let new_id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("mastery_item", new_id);
        self.mastery_item_by_id(new_id)?
            .ok_or_else(|| "Failed to load newly created mastery item".to_string())
    }

    /// Applies one FSRS-lite review to a mastery item and enqueues a sync update.
    pub fn record_mastery_review(
        &self,
        id: i64,
        rating: MasteryRating,
        advance_rung: bool,
        now_iso: &str,
    ) -> Result<MasteryItem, String> {
        let existing = self
            .mastery_item_by_id(id)?
            .ok_or_else(|| format!("No mastery item with id {id}"))?;
        let next = compute_fsrs_review(
            existing.rung,
            existing.stability,
            existing.difficulty,
            existing.reps,
            existing.lapses,
            rating,
            advance_rung,
            now_iso,
        )?;
        self.conn
            .execute(
                "UPDATE mastery_items
                 SET rung = ?1, stability = ?2, difficulty = ?3, reps = ?4, lapses = ?5,
                     due_at = ?6, last_reviewed_at = ?7, updated_at = ?7
                 WHERE id = ?8 AND deleted_at IS NULL",
                params![
                    next.rung,
                    next.stability,
                    next.difficulty,
                    next.reps,
                    next.lapses,
                    next.due_at,
                    next.last_reviewed_at,
                    id
                ],
            )
            .map_err(|err| err.to_string())?;
        self.maybe_enqueue_sync_upsert("mastery_item", id);
        self.mastery_item_by_id(id)?
            .ok_or_else(|| format!("No mastery item with id {id}"))
    }

    /// Tombstones a mastery item by setting `deleted_at` and enqueuing a sync tombstone delta.
    pub fn delete_mastery_item(&self, id: i64) -> Result<(), String> {
        if self.mastery_item_by_id(id)?.is_none() {
            return Err(format!("No mastery item with id {id}"));
        }
        if !self.maybe_soft_delete_sync_row("mastery_items", "mastery_item", id)? {
            self.conn
                .execute(
                    "UPDATE mastery_items
                     SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?1 AND deleted_at IS NULL",
                    params![id],
                )
                .map_err(|err| err.to_string())?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{
        ApplyOutcome, DecryptedRemoteDelta, EntityType, SyncCodec, SyncPayload, TurnMetadata,
    };

    fn test_store() -> Store {
        let dir = std::env::temp_dir().join(format!("focus-mastery-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("create temp dir");
        Store::open(&dir.join("desk.db")).expect("open store")
    }

    #[test]
    fn fsrs_lite_deterministic_vectors_and_rung_advance() {
        let now = "2026-12-11T10:00:00Z";

        // Good on first rep -> stability 2.0, reps 1, diff 4.9, due +2d, rung advances 1 -> 2
        let g1 = compute_fsrs_review(1, 1.0, 5.0, 0, 0, MasteryRating::Good, true, now)
            .expect("good 1");
        assert_eq!(g1.reps, 1);
        assert_eq!(g1.lapses, 0);
        assert!((g1.stability - 2.0).abs() < 1e-9);
        assert!((g1.difficulty - 4.9).abs() < 1e-9);
        assert_eq!(g1.rung, 2);
        assert_eq!(g1.due_at, "2026-12-13T10:00:00Z");
        assert_eq!(g1.last_reviewed_at, "2026-12-11T10:00:00Z");

        // Easy on first rep -> stability 4.0, reps 1, diff 4.5, due +4d
        let e1 = compute_fsrs_review(1, 1.0, 5.0, 0, 0, MasteryRating::Easy, false, now)
            .expect("easy 1");
        assert_eq!(e1.reps, 1);
        assert!((e1.stability - 4.0).abs() < 1e-9);
        assert!((e1.difficulty - 4.5).abs() < 1e-9);
        assert_eq!(e1.rung, 1);
        assert_eq!(e1.due_at, "2026-12-15T10:00:00Z");

        // Hard -> stability * 1.2, diff + 0.3, rung does NOT advance even if advance_rung=true
        let h = compute_fsrs_review(2, 2.0, 5.0, 1, 0, MasteryRating::Hard, true, now)
            .expect("hard");
        assert_eq!(h.reps, 2);
        assert!((h.stability - 2.4).abs() < 1e-9);
        assert!((h.difficulty - 5.3).abs() < 1e-9);
        assert_eq!(h.rung, 2);
        assert_eq!(h.due_at, "2026-12-13T10:00:00Z");

        // Again -> lapses++, reps=0, stability=(s*0.5).max(0.5), diff=(d+1).min(10), +1d
        let a = compute_fsrs_review(4, 0.8, 9.5, 5, i64::MAX, MasteryRating::Again, true, now)
            .expect("again");
        assert_eq!(a.reps, 0);
        assert_eq!(a.lapses, i64::MAX);
        assert!((a.stability - 0.5).abs() < 1e-9);
        assert!((a.difficulty - 10.0).abs() < 1e-9);
        assert_eq!(a.rung, 4);
        assert_eq!(a.due_at, "2026-12-12T10:00:00Z");

        // Invalid now_iso rejected
        assert!(compute_fsrs_review(1, 1.0, 5.0, 0, 0, MasteryRating::Good, false, "not-a-date").is_err());
    }

    #[test]
    fn source_ref_validation_fail_closed() {
        assert_eq!(validate_mastery_source_ref("").expect("empty"), "");
        assert_eq!(validate_mastery_source_ref("card:#42").expect("card"), "card:#42");
        assert_eq!(validate_mastery_source_ref("book:book_1-a").expect("book"), "book:book_1-a");
        assert_eq!(validate_mastery_source_ref("note:folder/sub/note.md").expect("note"), "note:folder/sub/note.md");

        for bad in [
            "card:#0",
            "card:#-1",
            "book:../escape",
            "note:/abs/path.md",
            "note:a/../b.md",
            "note:a\\b.md",
            "note:a%2e%2eb.md",
            "note:a%2Fb.md",
            "note:a%5cb.md",
            "note:bad\nline.md",
            "http://example.com",
        ] {
            assert!(validate_mastery_source_ref(bad).is_err(), "expected error for {bad}");
        }
    }

    #[test]
    fn mastery_crud_preserves_fsrs_on_update_and_tombstones_on_delete() {
        let store = test_store();
        let created = store
            .upsert_mastery_item(&MasteryItemInput {
                id: None,
                title: "First Principles".to_string(),
                prompt: "What is an irreducible axiom?".to_string(),
                reference_answer: Some("A premise not derived from convention.".to_string()),
                source_ref: Some("note:axioms/ch1.md".to_string()),
                rung: Some(1),
            })
            .expect("create");
        assert_eq!(created.rung, 1);
        assert_eq!(created.reps, 0);

        let reviewed = store
            .record_mastery_review(created.id, MasteryRating::Good, true, "2026-12-11T10:00:00Z")
            .expect("review");
        assert_eq!(reviewed.rung, 2);
        assert_eq!(reviewed.reps, 1);
        assert!((reviewed.stability - 2.0).abs() < 1e-9);
        assert_eq!(reviewed.due_at, "2026-12-13T10:00:00Z");

        // Updating metadata preserves FSRS state
        let updated = store
            .upsert_mastery_item(&MasteryItemInput {
                id: Some(created.id),
                title: "First Principles (Revised)".to_string(),
                prompt: "Define an irreducible axiom.".to_string(),
                reference_answer: Some("Updated ref.".to_string()),
                source_ref: Some("card:#7".to_string()),
                rung: None,
            })
            .expect("update");
        assert_eq!(updated.title, "First Principles (Revised)");
        assert_eq!(updated.rung, 2);
        assert_eq!(updated.reps, 1);
        assert!((updated.stability - 2.0).abs() < 1e-9);
        assert_eq!(updated.due_at, "2026-12-13T10:00:00Z");

        // Due filtering
        let not_due = store
            .list_due_mastery_items("2026-12-12T00:00:00Z", None)
            .expect("due before");
        assert!(not_due.is_empty());
        let due = store
            .list_due_mastery_items("2026-12-13T10:00:00Z", None)
            .expect("due at");
        assert_eq!(due.len(), 1);

        // Delete tombstones row
        store.delete_mastery_item(created.id).expect("delete");
        assert!(store.list_mastery_items(None).expect("list after delete").is_empty());
    }

    #[test]
    fn mastery_sync_codec_round_trip_and_fail_closed() {
        let store = test_store();
        let valid_payload = serde_json::json!({
            "title": "Dialectical Tension",
            "prompt": "Contrast thesis and antithesis.",
            "reference_answer": "Synthesis resolves contradiction.",
            "source_ref": "book:12",
            "rung": 2,
            "stability": 3.5,
            "difficulty": 4.2,
            "reps": 2,
            "lapses": 0,
            "due_at": "2026-12-15T12:00:00Z",
            "last_reviewed_at": "2026-12-11T12:00:00Z",
            "created_at": "2026-12-10T12:00:00Z",
            "updated_at": "2026-12-11T12:00:00Z"
        });
        let decoded = SyncCodec::decode_payload(EntityType::MasteryItem, &valid_payload)
            .expect("valid payload");
        assert!(matches!(decoded, SyncPayload::MasteryItem(_)));

        let delta = DecryptedRemoteDelta {
            delta_id: "d-mastery-1".to_string(),
            entity_type: "mastery_item".to_string(),
            entity_sync_id: "sync-mastery-1".to_string(),
            op: "upsert".to_string(),
            hlc: "0000000000100:000000:dev1".to_string(),
            base_hlc: None,
            device_name: "Laptop".to_string(),
            payload: Some(valid_payload.clone()),
        };
        assert_eq!(
            store.apply_remote_delta(&delta).expect("apply"),
            ApplyOutcome::Applied
        );
        let items = store.list_mastery_items(None).expect("list");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].title, "Dialectical Tension");

        // Fail-closed: invalid rung, invalid source_ref, invalid last_reviewed_at
        let mut bad_rung = valid_payload.clone();
        bad_rung["rung"] = serde_json::json!(5);
        assert!(SyncCodec::decode_payload(EntityType::MasteryItem, &bad_rung).is_err());

        let mut bad_ref = valid_payload.clone();
        bad_ref["source_ref"] = serde_json::json!("note:../secret.md");
        assert!(SyncCodec::decode_payload(EntityType::MasteryItem, &bad_ref).is_err());

        let mut bad_lra = valid_payload.clone();
        bad_lra["last_reviewed_at"] = serde_json::json!("yesterday");
        assert!(SyncCodec::decode_payload(EntityType::MasteryItem, &bad_lra).is_err());
    }

    #[test]
    fn agent_telemetry_summary_aggregates_assistant_rows() {
        let store = test_store();
        let agent = store
            .insert_agent("Socrates", "philosopher", None, Some(8642), None, None, None)
            .expect("insert agent");
        store
            .append_agent_message(agent.id, "user", "What is justice?")
            .expect("user msg");
        store
            .append_agent_message_with_meta(
                agent.id,
                "assistant",
                "Let us examine.",
                &TurnMetadata {
                    prompt_tokens: Some(120),
                    completion_tokens: Some(80),
                    elapsed_ms: Some(1000),
                    ..Default::default()
                },
            )
            .expect("assistant 1");
        store
            .append_agent_message_with_meta(
                agent.id,
                "assistant",
                "Second reply.",
                &TurnMetadata {
                    prompt_tokens: Some(200),
                    completion_tokens: Some(100),
                    elapsed_ms: Some(2000),
                    ..Default::default()
                },
            )
            .expect("assistant 2");

        let rows = store.agent_telemetry_summary().expect("telemetry");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].agent_id, agent.id);
        assert_eq!(rows[0].turn_count, 2);
        assert_eq!(rows[0].total_prompt_tokens, 320);
        assert_eq!(rows[0].total_completion_tokens, 180);
        assert_eq!(rows[0].avg_elapsed_ms, 1500);
    }
}
