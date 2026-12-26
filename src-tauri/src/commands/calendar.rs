use serde::Deserialize;
use crate::{coordinator, HermesState, HostState};

#[tauri::command]
pub(crate) fn list_calendar_events(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::CalendarEvent>, String> {
    state.with_store_read(|store| store.list_calendar_events())
}

#[tauri::command]
pub(crate) fn add_calendar_event(
    state: tauri::State<'_, HostState>,
    day: String,
    kind: String,
    text: String,
    at: Option<String>,
    duration_minutes: Option<i64>,
) -> Result<Vec<focus_core::CalendarEvent>, String> {
    state.with_store(|store| {
        store.add_calendar_event_with_duration(&day, &kind, &text, at.as_deref(), duration_minutes)?;
        store.list_calendar_events()
    })
}

#[tauri::command]
pub(crate) fn update_calendar_event(
    state: tauri::State<'_, HostState>,
    id: i64,
    text: String,
    at: Option<String>,
    duration_minutes: Option<i64>,
) -> Result<Vec<focus_core::CalendarEvent>, String> {
    state.with_store(|store| {
        store.update_calendar_event_with_duration(id, &text, at.as_deref(), duration_minutes)?;
        store.list_calendar_events()
    })
}

#[tauri::command]
pub(crate) fn delete_calendar_event(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::CalendarEvent>, String> {
    state.with_store(|store| {
        store.delete_calendar_event(id)?;
        store.list_calendar_events()
    })
}


#[derive(Deserialize)]
pub(crate) struct CalendarTurn {
    role: String,
    content: String,
}

#[tauri::command]
pub(crate) async fn calendar_ask_diablo(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    turns: Vec<CalendarTurn>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<String, String> {
    app_lock.require_unlocked()?;
    let port = hermes.port()?;
    let turns: Vec<(String, String)> = turns
        .into_iter()
        .map(|turn| (turn.role, turn.content))
        .collect();
    coordinator::ask_diablo(&state, port, turns).await
}

#[tauri::command]
pub(crate) async fn hermes_new_session(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<String, String> {
    app_lock.require_unlocked()?;
    let port = hermes.port()?;
    coordinator::reset_diablo_session(&state, port).await
}


#[tauri::command]
pub(crate) async fn settle_talk_midnight(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    thread_id: i64,
    midnight_opt_in: bool,
    tz_offset_seconds: i32,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<focus_core::ScopedMessage>, String> {
    app_lock.require_unlocked()?;
    let port = hermes.maybe_port()?;
    coordinator::settle_talk_midnight(
        &state,
        port,
        thread_id,
        coordinator::TalkMidnight {
            opt_in: midnight_opt_in,
            now_unix_seconds: coordinator::unix_now(),
            offset_east_seconds: tz_offset_seconds,
        },
    )
    .await
}

