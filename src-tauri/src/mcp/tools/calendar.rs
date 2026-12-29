use focus_core::Store;
use serde_json::{Value, json};

use super::*;

const TOOLS: &[&str] = &["list_calendar_events", "add_calendar_event", "update_calendar_event"];

pub(super) fn handle(
    store: &Store,
    name: &str,
    args: &Value,
) -> Option<Result<(WriteDone, Option<String>), String>> {
    if !TOOLS.contains(&name) {
        return None;
    }
    Some(handle_inner(store, name, args))
}

fn handle_inner(
    store: &Store,
    name: &str,
    args: &Value,
) -> Result<(WriteDone, Option<String>), String> {
    match name {
        "list_calendar_events" => {
            let limit = parse_limit(opt_i64(args, "limit")?, 200, 500)? as i64;
            let events = store.list_calendar_events_range(
                opt_str(args, "from_day")?,
                opt_str(args, "to_day")?,
                limit,
            )?;
            finish_read(&events)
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
                patch_field_str_opt_clear(args, "at", "clear_at")?,
                patch_field_i64_opt_clear(args, "duration_minutes", "clear_duration_minutes")?,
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
        other => Err(format!("Unknown tool {other}.")),
    }
}
