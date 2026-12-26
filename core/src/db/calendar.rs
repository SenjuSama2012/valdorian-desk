use rusqlite::params;

use super::cards::{calendar_day, calendar_time};
use super::*;

/// Validates an optional calendar event duration in minutes (`1..=1440`). Fail-closed.
pub fn validate_calendar_duration(duration: Option<i64>) -> Result<Option<i64>, String> {
    match duration {
        None => Ok(None),
        Some(minutes) if (1..=1440).contains(&minutes) => Ok(Some(minutes)),
        Some(_) => Err("Duration must be between 1 and 1440 minutes.".to_string()),
    }
}

const DEFAULT_CALENDAR_RANGE_LIMIT: i64 = 200;
const MAX_CALENDAR_RANGE_LIMIT: i64 = 500;

fn calendar_event_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<CalendarEvent> {
    Ok(CalendarEvent {
        id: row.get(0)?,
        day: row.get(1)?,
        kind: row.get(2)?,
        text: row.get(3)?,
        at_time: row.get(4)?,
        duration_minutes: row.get(5)?,
    })
}

impl Store {
    fn calendar_event(&self, id: i64) -> Result<CalendarEvent, String> {
        self.conn
            .query_row(
                "SELECT id, day, kind, text, at_time, duration_minutes
                 FROM calendar_events
                 WHERE id = ?1 AND deleted_at IS NULL",
                [id],
                calendar_event_from_row,
            )
            .map_err(|_| format!("No calendar entry with id {id}"))
    }

    pub fn list_calendar_events(&self) -> Result<Vec<CalendarEvent>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, day, kind, text, at_time, duration_minutes FROM calendar_events WHERE deleted_at IS NULL ORDER BY day, id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([], calendar_event_from_row)
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    /// List calendar events within optional inclusive `YYYY-MM-DD` bounds, clamped to `1..=500` (default `200`).
    pub fn list_calendar_events_range(
        &self,
        from_day: Option<&str>,
        to_day: Option<&str>,
        limit: i64,
    ) -> Result<Vec<CalendarEvent>, String> {
        let from_bound = match from_day.map(str::trim).filter(|s| !s.is_empty()) {
            Some(day) => {
                calendar_day(day)?;
                Some(day.to_string())
            }
            None => None,
        };
        let to_bound = match to_day.map(str::trim).filter(|s| !s.is_empty()) {
            Some(day) => {
                calendar_day(day)?;
                Some(day.to_string())
            }
            None => None,
        };
        let effective_limit = if limit <= 0 {
            DEFAULT_CALENDAR_RANGE_LIMIT
        } else {
            limit.clamp(1, MAX_CALENDAR_RANGE_LIMIT)
        };
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, day, kind, text, at_time, duration_minutes
                 FROM calendar_events
                 WHERE deleted_at IS NULL
                   AND (?1 IS NULL OR day >= ?1)
                   AND (?2 IS NULL OR day <= ?2)
                 ORDER BY day, id
                 LIMIT ?3",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map(
                params![from_bound, to_bound, effective_limit],
                calendar_event_from_row,
            )
            .map_err(|err| err.to_string())?;
        rows.collect::<Result<Vec<_>, _>>()
            .map_err(|err| err.to_string())
    }

    pub fn add_calendar_event(
        &self,
        day: &str,
        kind: &str,
        text: &str,
        at: Option<&str>,
    ) -> Result<CalendarEvent, String> {
        self.add_calendar_event_with_duration(day, kind, text, at, None)
    }

    pub fn add_calendar_event_with_duration(
        &self,
        day: &str,
        kind: &str,
        text: &str,
        at: Option<&str>,
        duration_minutes: Option<i64>,
    ) -> Result<CalendarEvent, String> {
        calendar_day(day)?;
        if kind != "note" && kind != "task" {
            return Err("An entry is a note or a task.".to_string());
        }
        let text = text.trim();
        if text.is_empty() {
            return Err("An entry needs text.".to_string());
        }
        let at = match at.map(str::trim).filter(|text| !text.is_empty()) {
            Some(at) => {
                calendar_time(at)?;
                Some(at.to_string())
            }
            None => None,
        };
        let duration_minutes = validate_calendar_duration(duration_minutes)?;
        self.conn
            .execute(
                "INSERT INTO calendar_events (day, kind, text, at_time, duration_minutes, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![day, kind, text, at, duration_minutes],
            )
            .map_err(|err| err.to_string())?;
        let id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("calendar_event", id);
        self.calendar_event(id)
    }

    /// Patch one calendar event inside `BEGIN IMMEDIATE`, allowing optional `day` reschedule
    /// while preserving omitted fields and clearing nullable fields on `FieldPatch::Clear`.
    pub fn patch_calendar_event(
        &self,
        id: i64,
        day: Option<&str>,
        text: Option<&str>,
        at: FieldPatch<String>,
        duration_minutes: FieldPatch<i64>,
    ) -> Result<CalendarEvent, String> {
        run_immediate_tx(&self.conn, || {
            let existing = self.calendar_event(id)?;
            let next_day = match day {
                Some(raw) => {
                    let trimmed = raw.trim();
                    calendar_day(trimmed)?;
                    trimmed.to_string()
                }
                None => existing.day.clone(),
            };
            let next_text = match text {
                Some(raw) => {
                    let trimmed = raw.trim();
                    if trimmed.is_empty() {
                        return Err("An entry needs text.".to_string());
                    }
                    trimmed.to_string()
                }
                None => existing.text.clone(),
            };
            let next_at = match at {
                FieldPatch::Unchanged => existing.at_time.clone(),
                FieldPatch::Clear => None,
                FieldPatch::Set(raw) => {
                    let trimmed = raw.trim();
                    if trimmed.is_empty() {
                        None
                    } else {
                        calendar_time(trimmed)?;
                        Some(trimmed.to_string())
                    }
                }
            };
            let next_duration = match duration_minutes {
                FieldPatch::Unchanged => existing.duration_minutes,
                FieldPatch::Clear => None,
                FieldPatch::Set(mins) => validate_calendar_duration(Some(mins))?,
            };
            self.conn
                .execute(
                    "UPDATE calendar_events
                     SET day = ?1, text = ?2, at_time = ?3, duration_minutes = ?4,
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?5 AND deleted_at IS NULL",
                    params![next_day, next_text, next_at, next_duration, id],
                )
                .map_err(|err| err.to_string())?;
            if let Some(device_id) = self.sync_device_id_strict()? {
                self.enqueue_sync_upsert_inner(EntityType::CalendarEvent, id, &device_id)?;
            }
            self.calendar_event(id)
        })
    }

    pub fn update_calendar_event(
        &self,
        id: i64,
        text: &str,
        at: Option<&str>,
    ) -> Result<CalendarEvent, String> {
        self.update_calendar_event_with_duration(id, text, at, None)
    }

    pub fn update_calendar_event_with_duration(
        &self,
        id: i64,
        text: &str,
        at: Option<&str>,
        duration_minutes: Option<i64>,
    ) -> Result<CalendarEvent, String> {
        let text = text.trim();
        if text.is_empty() {
            return Err("An entry needs text.".to_string());
        }
        let at = match at.map(str::trim).filter(|value| !value.is_empty()) {
            Some(at) => {
                calendar_time(at)?;
                Some(at.to_string())
            }
            None => None,
        };
        let duration_minutes = validate_calendar_duration(duration_minutes)?;
        let changed = self
            .conn
            .execute(
                "UPDATE calendar_events
                 SET text = ?1, at_time = ?2, duration_minutes = ?3, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?4 AND deleted_at IS NULL",
                params![text, at, duration_minutes, id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No calendar entry with id {id}"));
        }
        self.maybe_enqueue_sync_upsert("calendar_event", id);
        self.calendar_event(id)
    }

    pub fn delete_calendar_event(&self, id: i64) -> Result<(), String> {
        let exists: bool = self
            .conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM calendar_events WHERE id = ?1 AND deleted_at IS NULL)",
                [id],
                |r| r.get(0),
            )
            .map_err(|err| err.to_string())?;
        if !exists {
            return Err(format!("No calendar entry with id {id}"));
        }
        if self.maybe_soft_delete_sync_row("calendar_events", "calendar_event", id)? {
            return Ok(());
        }
        self.conn
            .execute("DELETE FROM calendar_events WHERE id = ?1", [id])
            .map_err(|err| err.to_string())?;
        Ok(())
    }

}
