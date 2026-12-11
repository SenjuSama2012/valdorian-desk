use serde::Deserialize;
use tauri::Manager;
use crate::{audiobook, media, HostState};

#[tauri::command]
pub(crate) fn list_focus_lines(state: tauri::State<'_, HostState>) -> Result<Vec<focus_core::FocusLine>, String> {
    state.with_store(|store| store.list_focus_lines())
}

#[tauri::command]
pub(crate) fn add_focus_line(
    state: tauri::State<'_, HostState>,
    text: String,
) -> Result<focus_core::FocusLine, String> {
    state.with_store(|store| store.add_focus_line(&text))
}

#[tauri::command]
pub(crate) fn set_focus_line_done(
    state: tauri::State<'_, HostState>,
    id: i64,
    done: bool,
) -> Result<focus_core::FocusLine, String> {
    state.with_store(|store| store.set_focus_line_done(id, done))
}

#[tauri::command]
pub(crate) fn update_focus_line(
    state: tauri::State<'_, HostState>,
    id: i64,
    text: String,
) -> Result<focus_core::FocusLine, String> {
    state.with_store(|store| store.update_focus_line(id, &text))
}

#[tauri::command]
pub(crate) fn delete_focus_line(state: tauri::State<'_, HostState>, id: i64) -> Result<(), String> {
    state.with_store(|store| store.delete_focus_line(id))
}

#[tauri::command]
pub(crate) fn focus_sitting(state: tauri::State<'_, HostState>) -> Result<focus_core::FocusSitting, String> {
    state.with_store(|store| store.focus_sitting())
}

#[tauri::command]
pub(crate) fn save_focus_sitting(
    state: tauri::State<'_, HostState>,
    body: String,
) -> Result<focus_core::FocusSitting, String> {
    state.with_store(|store| store.save_focus_sitting(&body))
}

#[tauri::command]
pub(crate) fn set_focus_pinned_card(
    state: tauri::State<'_, HostState>,
    card_id: Option<i64>,
) -> Result<focus_core::FocusSitting, String> {
    state.with_store(|store| store.set_focus_pinned_card(card_id))
}

#[tauri::command]
pub(crate) fn graduate_focus_line(
    state: tauri::State<'_, HostState>,
    line_id: i64,
    board_id: i64,
    column_id: i64,
) -> Result<focus_core::BoardCard, String> {
    state.with_store(|store| store.graduate_focus_line(line_id, board_id, column_id))
}

#[derive(Deserialize)]
pub(crate) struct LegacyFocusLine {
    text: String,
    done: bool,
}

#[tauri::command]
pub(crate) fn import_focus_legacy(
    state: tauri::State<'_, HostState>,
    lines: Vec<LegacyFocusLine>,
    sitting_body: String,
) -> Result<Vec<focus_core::FocusLine>, String> {
    let pairs: Vec<(String, bool)> = lines.into_iter().map(|line| (line.text, line.done)).collect();
    state.with_store(|store| store.import_focus_legacy(&pairs, &sitting_body))
}


#[tauri::command]
pub(crate) async fn media_status(preferred_bus: Option<String>, app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>) -> Result<media::MediaStatusSnapshot, String> {
    app_lock.require_unlocked()?;
    tauri::async_runtime::spawn_blocking(move || media::media_status(preferred_bus.as_deref()))
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub(crate) async fn media_control(
    bus_name: String,
    action: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<media::MediaStatusSnapshot, String> {
    app_lock.require_unlocked()?;
    tauri::async_runtime::spawn_blocking(move || media::media_control(&bus_name, &action))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn media_volume_get(
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<media::SystemVolumeSnapshot, String> {
    app_lock.require_unlocked()?;
    tauri::async_runtime::spawn_blocking(media::system_volume_get)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
pub(crate) async fn media_volume_set(
    volume: f64,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<media::SystemVolumeSnapshot, String> {
    app_lock.require_unlocked()?;
    tauri::async_runtime::spawn_blocking(move || media::system_volume_set(volume))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn media_volume_toggle_mute(
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<media::SystemVolumeSnapshot, String> {
    app_lock.require_unlocked()?;
    tauri::async_runtime::spawn_blocking(media::system_volume_toggle_mute)
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn list_ambient_loops(
    app: tauri::AppHandle,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<audiobook::AmbientLoopEntry>, String> {
    app_lock.require_unlocked()?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve app data directory.".to_string())?;
    tauri::async_runtime::spawn_blocking(move || audiobook::list_ambient_loops(&app_data_dir))
        .await
        .map_err(|_| "Could not list ambient loops.".to_string())?
}

#[tauri::command]
pub(crate) fn open_ambient_loops_folder(
    app: tauri::AppHandle,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve app data directory.".to_string())?;
    audiobook::open_ambient_loops_folder(&app, &app_data_dir)
}

