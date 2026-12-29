use serde::Deserialize;
use tauri::Manager;
use crate::{audiobook, media, HostState};

#[tauri::command]
pub(crate) async fn list_focus_lines(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::FocusLine>, String> {
    state
        .with_store_read_async(|store| store.list_focus_lines())
        .await
}

#[tauri::command]
pub(crate) async fn add_focus_line(
    state: tauri::State<'_, HostState>,
    text: String,
) -> Result<focus_core::FocusLine, String> {
    state
        .with_store_async(move |store| store.add_focus_line(&text))
        .await
}

#[tauri::command]
pub(crate) async fn set_focus_line_done(
    state: tauri::State<'_, HostState>,
    id: i64,
    done: bool,
) -> Result<focus_core::FocusLine, String> {
    state
        .with_store_async(move |store| store.set_focus_line_done(id, done))
        .await
}

#[tauri::command]
pub(crate) async fn update_focus_line(
    state: tauri::State<'_, HostState>,
    id: i64,
    text: String,
) -> Result<focus_core::FocusLine, String> {
    state
        .with_store_async(move |store| store.update_focus_line(id, &text))
        .await
}

#[tauri::command]
pub(crate) async fn delete_focus_line(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<(), String> {
    state
        .with_store_async(move |store| store.delete_focus_line(id))
        .await
}

#[tauri::command]
pub(crate) async fn reorder_focus_lines(
    state: tauri::State<'_, HostState>,
    ordered_ids: Vec<i64>,
) -> Result<Vec<focus_core::FocusLine>, String> {
    state
        .with_store_async(move |store| store.reorder_focus_lines(&ordered_ids))
        .await
}

#[tauri::command]
pub(crate) async fn focus_sitting(
    state: tauri::State<'_, HostState>,
) -> Result<focus_core::FocusSitting, String> {
    state
        .with_store_read_async(|store| store.focus_sitting())
        .await
}

#[tauri::command]
pub(crate) async fn save_focus_sitting(
    state: tauri::State<'_, HostState>,
    body: String,
) -> Result<focus_core::FocusSitting, String> {
    state
        .with_store_async(move |store| store.save_focus_sitting(&body))
        .await
}

#[tauri::command]
pub(crate) async fn append_focus_sitting_line(
    state: tauri::State<'_, HostState>,
    line: String,
) -> Result<focus_core::FocusSitting, String> {
    state
        .with_store_async(move |store| store.append_focus_sitting_line(&line))
        .await
}

#[tauri::command]
pub(crate) async fn set_focus_pinned_card(
    state: tauri::State<'_, HostState>,
    card_id: Option<i64>,
) -> Result<focus_core::FocusSitting, String> {
    state
        .with_store_async(move |store| store.set_focus_pinned_card(card_id))
        .await
}

#[tauri::command]
pub(crate) async fn graduate_focus_line(
    state: tauri::State<'_, HostState>,
    line_id: i64,
    board_id: i64,
    column_id: i64,
) -> Result<focus_core::BoardCard, String> {
    state
        .with_store_async(move |store| store.graduate_focus_line(line_id, board_id, column_id))
        .await
}

#[derive(Deserialize)]
pub(crate) struct LegacyFocusLine {
    text: String,
    done: bool,
}

#[tauri::command]
pub(crate) async fn import_focus_legacy(
    state: tauri::State<'_, HostState>,
    lines: Vec<LegacyFocusLine>,
    sitting_body: String,
) -> Result<Vec<focus_core::FocusLine>, String> {
    let pairs: Vec<(String, bool)> = lines.into_iter().map(|line| (line.text, line.done)).collect();
    state
        .with_store_async(move |store| store.import_focus_legacy(&pairs, &sitting_body))
        .await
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

fn wpctl_semaphore() -> &'static tokio::sync::Semaphore {
    static SEM: std::sync::OnceLock<tokio::sync::Semaphore> = std::sync::OnceLock::new();
    SEM.get_or_init(|| tokio::sync::Semaphore::new(2))
}

#[tauri::command]
pub(crate) async fn list_audio_devices(
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<media::AudioDevicesSnapshot, String> {
    app_lock.require_unlocked()?;
    let _permit = wpctl_semaphore()
        .acquire()
        .await
        .map_err(|_| "Audio control queue closed.".to_string())?;
    tauri::async_runtime::spawn_blocking(media::list_audio_devices)
        .await
        .map_err(|_| "Could not list audio devices.".to_string())
}

#[tauri::command]
pub(crate) async fn media_volume_get(
    target_sink: Option<String>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<media::SystemVolumeSnapshot, String> {
    app_lock.require_unlocked()?;
    let _permit = wpctl_semaphore()
        .acquire()
        .await
        .map_err(|_| "Audio control queue closed.".to_string())?;
    tauri::async_runtime::spawn_blocking(move || media::system_volume_get(target_sink.as_deref()))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn media_volume_set(
    volume: f64,
    target_sink: Option<String>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<media::SystemVolumeSnapshot, String> {
    app_lock.require_unlocked()?;
    let _permit = wpctl_semaphore()
        .acquire()
        .await
        .map_err(|_| "Audio control queue closed.".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        media::system_volume_set(volume, target_sink.as_deref())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn media_volume_toggle_mute(
    target_sink: Option<String>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<media::SystemVolumeSnapshot, String> {
    app_lock.require_unlocked()?;
    let _permit = wpctl_semaphore()
        .acquire()
        .await
        .map_err(|_| "Audio control queue closed.".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        media::system_volume_toggle_mute(target_sink.as_deref())
    })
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

