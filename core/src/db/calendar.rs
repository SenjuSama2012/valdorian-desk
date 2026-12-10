use rusqlite::params;

use super::cards::{calendar_day, calendar_time};
use super::*;

impl Store {
    pub fn list_calendar_events(&self) -> Result<Vec<CalendarEvent>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, day, kind, text, at_time FROM calendar_events WHERE deleted_at IS NULL ORDER BY day, id",
            )
            .map_err(|err| err.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok(CalendarEvent {
                    id: row.get(0)?,
                    day: row.get(1)?,
                    kind: row.get(2)?,
                    text: row.get(3)?,
                    at_time: row.get(4)?,
                })
            })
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
        self.conn
            .execute(
                "INSERT INTO calendar_events (day, kind, text, at_time, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
                params![day, kind, text, at],
            )
            .map_err(|err| err.to_string())?;
        let id = self.conn.last_insert_rowid();
        self.maybe_enqueue_sync_upsert("calendar_event", id);
        self.list_calendar_events()?
            .into_iter()
            .find(|event| event.id == id)
            .ok_or_else(|| format!("No calendar entry with id {id}"))
    }

    pub fn update_calendar_event(
        &self,
        id: i64,
        text: &str,
        at: Option<&str>,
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
        let changed = self
            .conn
            .execute(
                "UPDATE calendar_events
                 SET text = ?1, at_time = ?2, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?3 AND deleted_at IS NULL",
                params![text, at, id],
            )
            .map_err(|err| err.to_string())?;
        if changed == 0 {
            return Err(format!("No calendar entry with id {id}"));
        }
        self.maybe_enqueue_sync_upsert("calendar_event", id);
        self.list_calendar_events()?
            .into_iter()
            .find(|event| event.id == id)
            .ok_or_else(|| format!("No calendar entry with id {id}"))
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
