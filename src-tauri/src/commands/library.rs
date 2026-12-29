use tauri::Manager;
use crate::{audiobook, calibre_browser, library_adler, library_files, vaults, HostState};

#[tauri::command]
pub(crate) async fn list_books(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::BookSummary>, String> {
    state.with_store_read_async(|store| store.list_books()).await
}

#[tauri::command]
pub(crate) async fn add_book(
    state: tauri::State<'_, HostState>,
    title: String,
    author: String,
) -> Result<Vec<focus_core::BookSummary>, String> {
    state
        .with_store_async(move |store| {
            store.add_book(&title, &author)?;
            store.list_books()
        })
        .await
}

#[tauri::command]
pub(crate) async fn list_book_notes(
    state: tauri::State<'_, HostState>,
    book_id: i64,
) -> Result<Vec<focus_core::BookNote>, String> {
    state
        .with_store_read_async(move |store| store.list_book_notes(book_id))
        .await
}

#[tauri::command]
pub(crate) async fn add_book_note(
    state: tauri::State<'_, HostState>,
    book_id: i64,
    content: String,
    location: String,
) -> Result<Vec<focus_core::BookNote>, String> {
    state
        .with_store_async(move |store| {
            store.add_book_note(book_id, &content, &location)?;
            store.list_book_notes(book_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn list_book_highlights(
    state: tauri::State<'_, HostState>,
    book_id: i64,
) -> Result<Vec<focus_core::BookHighlight>, String> {
    state
        .with_store_read_async(move |store| store.list_book_highlights(book_id))
        .await
}

#[tauri::command]
pub(crate) async fn add_book_highlight(
    state: tauri::State<'_, HostState>,
    book_id: i64,
    text: String,
    location: String,
) -> Result<Vec<focus_core::BookHighlight>, String> {
    state
        .with_store_async(move |store| {
            store.add_book_highlight(book_id, &text, &location)?;
            store.list_book_highlights(book_id)
        })
        .await
}


#[tauri::command]
pub(crate) async fn add_book_with_source(
    state: tauri::State<'_, HostState>,
    title: String,
    author: String,
    source_kind: String,
    source_path: String,
    source_url: String,
) -> Result<focus_core::BookSummary, String> {
    let validated_url = library_adler::validate_reference_url(&source_url)?;
    let (final_kind, final_path) = if source_kind == "pdf" || source_kind == "epub" || source_kind == "md" {
        let (canonical, kind) = library_files::validate_library_file(&source_path)?;
        (kind.to_string(), canonical.to_string_lossy().to_string())
    } else {
        (source_kind, source_path)
    };
    state
        .with_store_async(move |store| {
            store.add_book_with_source(&title, &author, &final_kind, &final_path, &validated_url)
        })
        .await
}

#[tauri::command]
pub(crate) async fn update_book(
    state: tauri::State<'_, HostState>,
    id: i64,
    title: String,
    author: String,
    status: String,
    source_path: Option<String>,
    source_url: Option<String>,
) -> Result<focus_core::BookSummary, String> {
    let validated_url = match source_url {
        Some(url) if !url.trim().is_empty() => Some(library_adler::validate_reference_url(&url)?),
        other => other,
    };
    let validated_path = match source_path {
        Some(path) if !path.trim().is_empty() => {
            let (canonical, _) = library_files::validate_library_file(&path)?;
            Some(canonical.to_string_lossy().to_string())
        }
        other => other,
    };
    state
        .with_store_async(move |store| {
            store.update_book(
                id,
                &title,
                &author,
                &status,
                validated_path.as_deref(),
                validated_url.as_deref(),
            )
        })
        .await
}

#[tauri::command]
pub(crate) async fn delete_book(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<(), String> {
    state.require_unlocked()?;
    let cloned = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || cloned.delete_book(id))
        .await
        .map_err(|_| "Background workspace task failed.".to_string())?
}

#[tauri::command]
pub(crate) async fn search_library(
    state: tauri::State<'_, HostState>,
    query: String,
) -> Result<focus_core::LibrarySearchResult, String> {
    state
        .with_store_read_async(move |store| store.search_library(&query))
        .await
}

#[tauri::command]
pub(crate) async fn update_book_note(
    state: tauri::State<'_, HostState>,
    id: i64,
    content: String,
    location: String,
) -> Result<focus_core::BookNote, String> {
    state
        .with_store_async(move |store| store.update_book_note(id, &content, &location))
        .await
}

#[tauri::command]
pub(crate) async fn delete_book_note(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<(), String> {
    state.require_unlocked()?;
    let cloned = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || cloned.delete_book_note(id))
        .await
        .map_err(|_| "Background workspace task failed.".to_string())?
}

#[tauri::command]
pub(crate) async fn update_book_highlight(
    state: tauri::State<'_, HostState>,
    id: i64,
    text: String,
    location: String,
) -> Result<focus_core::BookHighlight, String> {
    state
        .with_store_async(move |store| store.update_book_highlight(id, &text, &location))
        .await
}

#[tauri::command]
pub(crate) async fn delete_book_highlight(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<(), String> {
    state.require_unlocked()?;
    let cloned = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || cloned.delete_book_highlight(id))
        .await
        .map_err(|_| "Background workspace task failed.".to_string())?
}

#[tauri::command]
pub(crate) fn library_adler_load(
    adler: tauri::State<'_, std::sync::Arc<library_adler::LibraryAdlerStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<library_adler::LibraryAdlerSnapshot, String> {
    app_lock.require_unlocked()?;
    adler.snapshot()
}

#[tauri::command]
pub(crate) async fn library_adler_save_book(
    state: tauri::State<'_, HostState>,
    adler: tauri::State<'_, std::sync::Arc<library_adler::LibraryAdlerStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    book_id: i64,
    book_state: library_adler::BookAdlerState,
) -> Result<library_adler::BookAdlerState, String> {
    app_lock.require_unlocked()?;
    if book_id <= 0 {
        return Err("Invalid book ID.".to_string());
    }
    state
        .with_store_read_async(move |store| store.get_book(book_id))
        .await?;
    let adler_clone = std::sync::Arc::clone(adler.inner());
    let lock_clone = std::sync::Arc::clone(app_lock.inner());
    tauri::async_runtime::spawn_blocking(move || {
        lock_clone.require_unlocked()?;
        adler_clone.save_book(book_id, book_state)
    })
    .await
    .map_err(|_| "Background library save task failed.".to_string())?
}

#[tauri::command]
pub(crate) async fn library_attach_audiobook(
    app: tauri::AppHandle,
    state: tauri::State<'_, HostState>,
    adler: tauri::State<'_, std::sync::Arc<library_adler::LibraryAdlerStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    book_id: i64,
    path: String,
) -> Result<library_adler::BookAdlerState, String> {
    app_lock.require_unlocked()?;
    if book_id <= 0 {
        return Err("Invalid book ID.".to_string());
    }
    state
        .with_store_read_async(move |store| store.get_book(book_id))
        .await?;
    let app_data_dir = app.path().app_data_dir().ok();
    let adler_clone = std::sync::Arc::clone(adler.inner());
    let lock_clone = std::sync::Arc::clone(app_lock.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let scanned = audiobook::scan_audiobook_source(&path, app_data_dir.as_deref())?;
        lock_clone.require_unlocked()?;
        adler_clone.attach_audiobook(book_id, scanned)
    })
    .await
    .map_err(|_| "Background audiobook attach task failed.".to_string())?
}

#[tauri::command]
pub(crate) async fn library_detach_audiobook(
    adler: tauri::State<'_, std::sync::Arc<library_adler::LibraryAdlerStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    book_id: i64,
) -> Result<library_adler::DetachAudiobookResult, String> {
    app_lock.require_unlocked()?;
    let adler_clone = std::sync::Arc::clone(adler.inner());
    let lock_clone = std::sync::Arc::clone(app_lock.inner());
    tauri::async_runtime::spawn_blocking(move || {
        lock_clone.require_unlocked()?;
        adler_clone.detach_audiobook(book_id)
    })
    .await
    .map_err(|_| "Background audiobook detach task failed.".to_string())?
}

#[tauri::command]
pub(crate) async fn library_undo_detach_audiobook(
    state: tauri::State<'_, HostState>,
    adler: tauri::State<'_, std::sync::Arc<library_adler::LibraryAdlerStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    token: String,
) -> Result<library_adler::BookAdlerState, String> {
    app_lock.require_unlocked()?;
    let adler_clone = std::sync::Arc::clone(adler.inner());
    let state_clone = state.inner().clone();
    let lock_clone = std::sync::Arc::clone(app_lock.inner());
    tauri::async_runtime::spawn_blocking(move || {
        lock_clone.require_unlocked()?;
        adler_clone.undo_detach_audiobook(&token, |book_id| {
            state_clone
                .with_store_read(|store| store.get_book(book_id))
                .map(|_| ())
        })
    })
    .await
    .map_err(|_| "Background audiobook restore task failed.".to_string())?
}

#[tauri::command]
pub(crate) async fn library_audiobook_add_bookmark(
    adler: tauri::State<'_, std::sync::Arc<library_adler::LibraryAdlerStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    book_id: i64,
    track_index: usize,
    position_seconds: f64,
    label: String,
) -> Result<library_adler::BookAdlerState, String> {
    app_lock.require_unlocked()?;
    let adler_clone = std::sync::Arc::clone(adler.inner());
    let lock_clone = std::sync::Arc::clone(app_lock.inner());
    tauri::async_runtime::spawn_blocking(move || {
        lock_clone.require_unlocked()?;
        adler_clone.add_audiobook_bookmark(book_id, track_index, position_seconds, label)
    })
    .await
    .map_err(|_| "Background bookmark save task failed.".to_string())?
}

#[tauri::command]
pub(crate) async fn library_audiobook_delete_bookmark(
    adler: tauri::State<'_, std::sync::Arc<library_adler::LibraryAdlerStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    book_id: i64,
    bookmark_id: String,
) -> Result<library_adler::BookAdlerState, String> {
    app_lock.require_unlocked()?;
    let adler_clone = std::sync::Arc::clone(adler.inner());
    let lock_clone = std::sync::Arc::clone(app_lock.inner());
    tauri::async_runtime::spawn_blocking(move || {
        lock_clone.require_unlocked()?;
        adler_clone.delete_audiobook_bookmark(book_id, &bookmark_id)
    })
    .await
    .map_err(|_| "Background bookmark delete task failed.".to_string())?
}

#[tauri::command]
pub(crate) async fn library_audiobook_save_progress(
    adler: tauri::State<'_, std::sync::Arc<library_adler::LibraryAdlerStore>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    book_id: i64,
    track_index: usize,
    position_seconds: f64,
    playback_rate: f64,
    flush: Option<bool>,
) -> Result<library_adler::BookAudiobookState, String> {
    app_lock.require_unlocked()?;
    let updated = adler.save_audiobook_progress_staged(
        book_id,
        track_index,
        position_seconds,
        playback_rate,
    )?;
    if flush.unwrap_or(false) {
        adler.inner().persist_async().await?;
    } else {
        adler.inner().schedule_debounced_persist();
    }
    Ok(updated)
}

#[tauri::command]
pub(crate) async fn library_adler_delete_book(
    adler: tauri::State<'_, std::sync::Arc<library_adler::LibraryAdlerStore>>,
    book_id: i64,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let adler_clone = std::sync::Arc::clone(adler.inner());
    let lock_clone = std::sync::Arc::clone(app_lock.inner());
    tauri::async_runtime::spawn_blocking(move || {
        lock_clone.require_unlocked()?;
        adler_clone.delete_book(book_id)
    })
    .await
    .map_err(|_| "Background library delete task failed.".to_string())?
}

#[tauri::command]
pub(crate) async fn library_calibre_save_config(
    adler: tauri::State<'_, std::sync::Arc<library_adler::LibraryAdlerStore>>,
    primary_url: String,
    lan_url: String,
    active_endpoint: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<library_adler::CalibreConfig, String> {
    app_lock.require_unlocked()?;
    let adler_clone = std::sync::Arc::clone(adler.inner());
    let lock_clone = std::sync::Arc::clone(app_lock.inner());
    tauri::async_runtime::spawn_blocking(move || {
        lock_clone.require_unlocked()?;
        adler_clone.save_calibre_config(primary_url, lan_url, active_endpoint)
    })
    .await
    .map_err(|_| "Background Calibre config save task failed.".to_string())?
}

#[tauri::command]
pub(crate) fn library_export_dossier_file(
    adler: tauri::State<'_, std::sync::Arc<library_adler::LibraryAdlerStore>>,
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    dir_path: String,
    file_stem: String,
    markdown: String,
    json_payload: Option<String>,
    overwrite: bool,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<library_adler::LibraryExportResult, String> {
    app_lock.require_unlocked()?;
    library_adler::export_dossier_file(
        &dir_path,
        &file_stem,
        &markdown,
        json_payload.as_deref(),
        overwrite,
        adler.app_data_dir(),
        Some(&registry),
    )
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn calibre_browser_open(
    app: tauri::AppHandle,
    adler: tauri::State<'_, std::sync::Arc<library_adler::LibraryAdlerStore>>,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    force_window: Option<bool>,
    viewport_width: Option<f64>,
    viewport_height: Option<f64>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<String, String> {
    app_lock.require_unlocked()?;
    calibre_browser::open_calibre_browser(
        &app,
        &adler,
        &url,
        x,
        y,
        width,
        height,
        force_window.unwrap_or(false),
        viewport_width.zip(viewport_height),
    )
}

#[tauri::command]
pub(crate) fn calibre_browser_nav(
    app: tauri::AppHandle,
    action: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    calibre_browser::navigate_calibre_browser(&app, &action)
}

#[tauri::command]
pub(crate) fn calibre_browser_bounds(
    app: tauri::AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    viewport_width: Option<f64>,
    viewport_height: Option<f64>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    calibre_browser::set_calibre_browser_bounds(
        &app,
        x,
        y,
        width,
        height,
        viewport_width.zip(viewport_height),
    )
}

#[tauri::command]
pub(crate) fn calibre_browser_set_visible(app: tauri::AppHandle, visible: bool, app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>) -> Result<(), String> {
    app_lock.require_unlocked()?;
    calibre_browser::set_calibre_browser_visible(&app, visible)
}

#[tauri::command]
pub(crate) fn calibre_browser_park(
    app: tauri::AppHandle,
    clear_page: bool,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    if !clear_page
        && app_lock.is_locked()
        && app.get_webview(calibre_browser::CHILD_LABEL).is_none()
    {
        return Ok(());
    }
    app_lock.require_unlocked()?;
    calibre_browser::park_calibre_browser(&app, clear_page)
}

#[tauri::command]
pub(crate) fn calibre_browser_close(app: tauri::AppHandle) -> Result<(), String> {
    calibre_browser::close_calibre_browser(&app)
}

#[tauri::command]
pub(crate) async fn read_book_file(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
    book_id: i64,
) -> Result<tauri::ipc::Response, String> {
    app_lock.require_unlocked()?;
    let book = state
        .with_store_read_async(move |store| store.get_book(book_id))
        .await?;
    if book.source_path.trim().is_empty() {
        return Err("This book does not have a local file attached.".to_string());
    }
    let source_path = book.source_path;
    let lock_clone = std::sync::Arc::clone(app_lock.inner());
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        lock_clone.require_unlocked()?;
        library_files::read_validated_book_bytes(&source_path)
    })
    .await
    .map_err(|_| "Background book read task failed.".to_string())??;
    app_lock.require_unlocked()?;
    Ok(tauri::ipc::Response::new(bytes))
}

