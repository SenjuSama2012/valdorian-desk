use tauri::Manager;
use crate::{epub_export, library_files, lyceum_assets, research_browser, vault_watcher, vaults, HostState};

#[tauri::command]
pub(crate) async fn latest_draft(
    state: tauri::State<'_, HostState>,
) -> Result<Option<focus_core::Draft>, String> {
    state.with_store_read_async(|store| store.latest_draft()).await
}

#[tauri::command]
pub(crate) async fn save_draft(
    state: tauri::State<'_, HostState>,
    id: Option<i64>,
    title: String,
    body: String,
) -> Result<focus_core::Draft, String> {
    state
        .with_store_async(move |store| store.save_draft(id, &title, &body))
        .await
}


#[tauri::command]
pub(crate) async fn list_drafts(
    state: tauri::State<'_, HostState>,
    query: Option<String>,
) -> Result<Vec<focus_core::Draft>, String> {
    state
        .with_store_read_async(move |store| store.list_drafts(query.as_deref()))
        .await
}

#[tauri::command]
pub(crate) async fn list_draft_summaries(
    state: tauri::State<'_, HostState>,
    query: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<focus_core::DraftSummary>, String> {
    let effective = limit.unwrap_or(200);
    state
        .with_store_read_async(move |store| store.list_draft_summaries(query.as_deref(), effective))
        .await
}

#[tauri::command]
pub(crate) async fn get_draft(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<focus_core::Draft, String> {
    state.with_store_read_async(move |store| store.get_draft(id)).await
}

#[tauri::command]
pub(crate) async fn save_draft_meta(
    state: tauri::State<'_, HostState>,
    id: Option<i64>,
    title: String,
    body: String,
    folder: String,
    tags: Vec<String>,
) -> Result<focus_core::Draft, String> {
    state
        .with_store_async(move |store| store.save_draft_meta(id, &title, &body, &folder, &tags))
        .await
}

#[tauri::command]
pub(crate) async fn delete_draft(
    app: tauri::AppHandle,
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<(), String> {
    let app_data_dir = app.path().app_data_dir().ok();
    state
        .with_store_async(move |store| {
            lyceum_assets::delete_draft_with_assets(store, app_data_dir.as_deref(), id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn push_draft_to_board_column(
    state: tauri::State<'_, HostState>,
    draft_id: i64,
    board_id: i64,
    column_id: i64,
    include_body: bool,
) -> Result<focus_core::BoardCard, String> {
    state
        .with_store_async(move |store| {
            store.push_draft_to_board_column(draft_id, board_id, column_id, include_body)
        })
        .await
}

#[tauri::command]
pub(crate) async fn get_draft_by_sync_id(
    state: tauri::State<'_, HostState>,
    sync_id: String,
) -> Result<Option<focus_core::Draft>, String> {
    state
        .with_store_read_async(move |store| store.get_draft_by_sync_id(&sync_id))
        .await
}

#[tauri::command]
pub(crate) async fn list_lyceum_research_items(
    state: tauri::State<'_, HostState>,
    doc_kind: String,
    doc_ref: String,
) -> Result<Vec<focus_core::LyceumResearchItem>, String> {
    state
        .with_store_read_async(move |store| store.list_lyceum_research_items(&doc_kind, &doc_ref))
        .await
}

#[tauri::command]
pub(crate) async fn add_lyceum_research_item(
    state: tauri::State<'_, HostState>,
    input: focus_core::LyceumResearchItemInput,
) -> Result<focus_core::LyceumResearchItem, String> {
    state
        .with_store_async(move |store| store.add_lyceum_research_item(&input))
        .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) async fn update_lyceum_research_item(
    state: tauri::State<'_, HostState>,
    id: i64,
    title: String,
    excerpt: String,
    note: String,
    author: String,
    url: Option<String>,
    source_meta: String,
) -> Result<focus_core::LyceumResearchItem, String> {
    state
        .with_store_async(move |store| {
            store.update_lyceum_research_item(
                id,
                &title,
                &excerpt,
                &note,
                &author,
                url.as_deref(),
                &source_meta,
            )
        })
        .await
}

#[tauri::command]
pub(crate) async fn delete_lyceum_research_item(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<(), String> {
    state
        .with_store_async(move |store| store.delete_lyceum_research_item(id))
        .await
}

#[tauri::command]
pub(crate) async fn list_lyceum_voice_profiles(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::LyceumVoiceProfile>, String> {
    state
        .with_store_read_async(|store| store.list_lyceum_voice_profiles())
        .await
}

#[tauri::command]
pub(crate) async fn upsert_lyceum_voice_profile(
    state: tauri::State<'_, HostState>,
    input: focus_core::LyceumVoiceProfileInput,
) -> Result<focus_core::LyceumVoiceProfile, String> {
    state
        .with_store_async(move |store| store.upsert_lyceum_voice_profile(&input))
        .await
}

#[tauri::command]
pub(crate) async fn delete_lyceum_voice_profile(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<(), String> {
    state
        .with_store_async(move |store| store.delete_lyceum_voice_profile(id))
        .await
}

#[tauri::command]
pub(crate) async fn list_lyceum_snippets(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::LyceumSnippet>, String> {
    state
        .with_store_read_async(|store| store.list_lyceum_snippets())
        .await
}

#[tauri::command]
pub(crate) async fn upsert_lyceum_snippet(
    state: tauri::State<'_, HostState>,
    input: focus_core::LyceumSnippetInput,
) -> Result<focus_core::LyceumSnippet, String> {
    state
        .with_store_async(move |store| store.upsert_lyceum_snippet(&input))
        .await
}

#[tauri::command]
pub(crate) async fn delete_lyceum_snippet(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<(), String> {
    state
        .with_store_async(move |store| store.delete_lyceum_snippet(id))
        .await
}

#[tauri::command]
pub(crate) async fn list_lyceum_marginalia(
    state: tauri::State<'_, HostState>,
    doc_kind: String,
    doc_ref: String,
) -> Result<Vec<focus_core::LyceumMarginalia>, String> {
    state
        .with_store_read_async(move |store| store.list_lyceum_marginalia(&doc_kind, &doc_ref))
        .await
}

#[tauri::command]
pub(crate) async fn add_lyceum_marginalia(
    state: tauri::State<'_, HostState>,
    input: focus_core::LyceumMarginaliaInput,
) -> Result<focus_core::LyceumMarginalia, String> {
    state
        .with_store_async(move |store| store.add_lyceum_marginalia(&input))
        .await
}

#[tauri::command]
pub(crate) async fn update_lyceum_marginalia(
    state: tauri::State<'_, HostState>,
    input: focus_core::LyceumMarginaliaUpdate,
) -> Result<focus_core::LyceumMarginalia, String> {
    state
        .with_store_async(move |store| store.update_lyceum_marginalia(&input))
        .await
}

#[tauri::command]
pub(crate) async fn delete_lyceum_marginalia(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<(), String> {
    state
        .with_store_async(move |store| store.delete_lyceum_marginalia(id))
        .await
}

#[tauri::command]
pub(crate) async fn lyceum_save_image_asset(
    app: tauri::AppHandle,
    state: tauri::State<'_, HostState>,
    request: tauri::ipc::Request<'_>,
) -> Result<lyceum_assets::SavedAssetRef, String> {
    state.app_lock().require_unlocked()?;
    let target_kind = request
        .headers()
        .get("x-desk-target-kind")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing asset target kind header.".to_string())?
        .to_string();
    let target_id = request
        .headers()
        .get("x-desk-target-id")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing asset target id header.".to_string())?
        .to_string();
    let bytes = lyceum_assets::extract_raw_image_body(
        request.body(),
        lyceum_assets::MAX_IMAGE_ASSET_BYTES,
    )?;
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "App data directory unavailable.".to_string())?;
    let vaults = state.vaults();
    let is_windows = cfg!(target_os = "windows");
    let saved = state
        .with_store_async(move |store| {
            lyceum_assets::save_image_asset_bytes(
                store,
                vaults.as_deref(),
                &app_data_dir,
                &target_kind,
                &target_id,
                &bytes,
                is_windows,
            )
        })
        .await?;
    state.app_lock().require_unlocked()?;
    Ok(saved)
}

#[tauri::command]
pub(crate) fn export_draft_markdown(app: tauri::AppHandle, path: String, content: String, app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let app_data_dir = app.path().app_data_dir().ok();
    library_files::write_markdown_file(&path, &content, app_data_dir.as_deref())
}

#[tauri::command]
pub(crate) async fn export_draft_html(
    app: tauri::AppHandle,
    path: String,
    content: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let app_data_dir = app.path().app_data_dir().ok();
    let lock = std::sync::Arc::clone(app_lock.inner());
    tauri::async_runtime::spawn_blocking(move || {
        lock.require_unlocked()?;
        library_files::write_user_export_file(
            &path,
            content.as_bytes(),
            &["html"],
            library_files::MAX_HTML_EXPORT_BYTES,
            app_data_dir.as_deref(),
        )
    })
    .await
    .map_err(|_| "Export task failed.".to_string())??;
    app_lock.require_unlocked()?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn export_draft_png(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let path = request
        .headers()
        .get("x-desk-export-path")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "Missing export path header.".to_string())?
        .to_string();
    let bytes = lyceum_assets::extract_raw_image_body(
        request.body(),
        library_files::MAX_PNG_EXPORT_BYTES,
    )?;
    if lyceum_assets::sniff_raster_image(&bytes).map(|s| s.mime) != Some("image/png") {
        return Err("Export payload is not a valid PNG image.".to_string());
    }
    let app_data_dir = app.path().app_data_dir().ok();
    let lock = std::sync::Arc::clone(app_lock.inner());
    tauri::async_runtime::spawn_blocking(move || {
        lock.require_unlocked()?;
        library_files::write_user_export_file(
            &path,
            &bytes,
            &["png"],
            library_files::MAX_PNG_EXPORT_BYTES,
            app_data_dir.as_deref(),
        )
    })
    .await
    .map_err(|_| "Export task failed.".to_string())??;
    app_lock.require_unlocked()?;
    Ok(())
}

#[tauri::command]
pub(crate) async fn export_draft_epub(
    app: tauri::AppHandle,
    payload: epub_export::EpubExportRequest,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let app_data_dir = app.path().app_data_dir().ok();
    let lock = std::sync::Arc::clone(app_lock.inner());
    tauri::async_runtime::spawn_blocking(move || {
        lock.require_unlocked()?;
        let zip_bytes = epub_export::build_epub_bytes(&payload)?;
        library_files::write_user_export_file(
            &payload.path,
            &zip_bytes,
            &["epub"],
            epub_export::MAX_EPUB_BYTES,
            app_data_dir.as_deref(),
        )
    })
    .await
    .map_err(|_| "EPUB export task failed.".to_string())??;
    app_lock.require_unlocked()?;
    Ok(())
}


#[tauri::command]
pub(crate) fn vault_list_mounted(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<vaults::MountedVault>, String> {
    app_lock.require_unlocked()?;
    registry.list()
}

#[tauri::command]
pub(crate) fn vault_mount(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    name: String,
    root_path: String,
    read_only: bool,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<vaults::MountedVault, String> {
    app_lock.require_unlocked()?;
    registry.mount(&name, &root_path, read_only)
}

#[tauri::command]
pub(crate) fn vault_set_read_only(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    read_only: bool,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<vaults::MountedVault, String> {
    app_lock.require_unlocked()?;
    registry.set_read_only(&vault_id, read_only)
}

#[tauri::command]
pub(crate) fn vault_unmount(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    watcher: tauri::State<'_, vault_watcher::VaultWatcherState>,
    vault_id: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<vaults::MountedVault>, String> {
    app_lock.require_unlocked()?;
    watcher.stop_if_vault(&vault_id);
    registry.unmount(&vault_id)
}

#[tauri::command]
pub(crate) fn vault_watch_start(
    app: tauri::AppHandle,
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    watcher: tauri::State<'_, vault_watcher::VaultWatcherState>,
    vault_id: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    watcher.start(app, &vault, std::sync::Arc::clone(app_lock.inner()))
}

#[tauri::command]
pub(crate) fn vault_watch_stop(
    watcher: tauri::State<'_, vault_watcher::VaultWatcherState>,
) -> Result<(), String> {
    watcher.stop();
    Ok(())
}

#[tauri::command]
pub(crate) async fn vault_list_files(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<vaults::VaultFileEntry>, String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    tauri::async_runtime::spawn_blocking(move || vaults::list_files_for_vault(&vault))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn vault_read_note(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    rel_path: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<vaults::VaultNoteContent, String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    tauri::async_runtime::spawn_blocking(move || vaults::read_note_for_vault(&vault, &rel_path))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn vault_write_note(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    rel_path: String,
    body: String,
    expected_mtime_ms: Option<u64>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<vaults::VaultNoteContent, String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        vaults::write_note_for_vault(&vault, &rel_path, &body, expected_mtime_ms)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn vault_create_note(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    rel_path: String,
    body: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<vaults::VaultNoteContent, String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        vaults::create_note_for_vault(&vault, &rel_path, &body)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn vault_search_files(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    query: String,
    limit: Option<usize>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<vaults::VaultSearchHit>, String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    let cap = limit.unwrap_or(50).min(200);
    tauri::async_runtime::spawn_blocking(move || vaults::search_files_for_vault(&vault, &query, cap))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn vault_list_folders(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<String>, String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    tauri::async_runtime::spawn_blocking(move || vaults::list_folders_for_vault(&vault))
        .await
        .map_err(|_| "Could not list vault folders.".to_string())?
}

#[tauri::command]
pub(crate) async fn vault_create_folder(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    rel_folder: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<String, String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    tauri::async_runtime::spawn_blocking(move || vaults::create_folder_for_vault(&vault, &rel_folder))
        .await
        .map_err(|_| "Could not create vault folder.".to_string())?
}

#[tauri::command]
pub(crate) async fn vault_rename_note(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    old_rel_path: String,
    new_rel_path: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<vaults::VaultFileEntry, String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        vaults::rename_note_for_vault(&vault, &old_rel_path, &new_rel_path)
    })
    .await
    .map_err(|_| "Could not rename vault note.".to_string())?
}

#[tauri::command]
pub(crate) async fn vault_rename_folder(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    old_rel_folder: String,
    new_rel_folder: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<String, String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        vaults::rename_folder_for_vault(&vault, &old_rel_folder, &new_rel_folder)
    })
    .await
    .map_err(|_| "Could not rename vault folder.".to_string())?
}

#[tauri::command]
pub(crate) async fn vault_delete_note(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    rel_path: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    tauri::async_runtime::spawn_blocking(move || vaults::delete_note_for_vault(&vault, &rel_path))
        .await
        .map_err(|_| "Could not delete vault note.".to_string())?
}

#[tauri::command]
pub(crate) async fn vault_delete_folder(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    rel_folder: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    tauri::async_runtime::spawn_blocking(move || vaults::delete_folder_for_vault(&vault, &rel_folder))
        .await
        .map_err(|_| "Could not delete vault folder.".to_string())?
}

#[tauri::command]
pub(crate) async fn vault_reveal_in_os(
    app: tauri::AppHandle,
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    rel_path: Option<String>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    let target = tauri::async_runtime::spawn_blocking(move || {
        vaults::resolve_reveal_target(&vault, rel_path.as_deref())
    })
    .await
    .map_err(|_| "Could not locate vault item.".to_string())??;
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .reveal_item_in_dir(&target)
        .map_err(|_| "Could not reveal item in your file manager.".to_string())
}

#[tauri::command]
pub(crate) async fn vault_scan_okf_index(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<vaults::OkfEntrySummary>, String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    let lock_inner = std::sync::Arc::clone(app_lock.inner());
    let res = tauri::async_runtime::spawn_blocking(move || {
        lock_inner.require_unlocked()?;
        vaults::scan_okf_index_for_vault(&vault)
    })
    .await
    .map_err(|_| "Background OKF vault scan failed.".to_string())??;
    app_lock.require_unlocked()?;
    Ok(res)
}

#[tauri::command]
pub(crate) async fn vault_read_okf_holding_packet(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    vault_id: String,
    rel_path: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<vaults::OkfHoldingPacket, String> {
    app_lock.require_unlocked()?;
    let vault = registry.get(&vault_id)?;
    let lock_inner = std::sync::Arc::clone(app_lock.inner());
    let res = tauri::async_runtime::spawn_blocking(move || {
        lock_inner.require_unlocked()?;
        vaults::read_okf_holding_packet_for_vault(&vault, &rel_path)
    })
    .await
    .map_err(|_| "Background OKF holding read failed.".to_string())??;
    app_lock.require_unlocked()?;
    Ok(res)
}

#[tauri::command]
pub(crate) async fn research_fetch_url_metadata(
    url: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<research_browser::UrlMetadataPreview, String> {
    app_lock.require_unlocked()?;
    let res = research_browser::fetch_url_metadata(&url).await?;
    app_lock.require_unlocked()?;
    Ok(res)
}

#[tauri::command]
pub(crate) fn research_browser_open(
    app: tauri::AppHandle,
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
    research_browser::open_research_browser(
        &app,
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
pub(crate) fn research_browser_nav(
    app: tauri::AppHandle,
    action: String,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    research_browser::navigate_research_browser(&app, &action)
}

#[tauri::command]
pub(crate) fn research_browser_bounds(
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
    research_browser::set_research_browser_bounds(
        &app,
        x,
        y,
        width,
        height,
        viewport_width.zip(viewport_height),
    )
}

#[tauri::command]
pub(crate) async fn vault_scan_review_dates(
    registry: tauri::State<'_, std::sync::Arc<vaults::VaultRegistry>>,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<Vec<vaults::VaultReviewDateEntry>, String> {
    app_lock.require_unlocked()?;
    let mounted = registry.list()?;
    let lock_clone = std::sync::Arc::clone(app_lock.inner());
    let results = tauri::async_runtime::spawn_blocking(move || {
        lock_clone.require_unlocked()?;
        Ok::<Vec<vaults::VaultReviewDateEntry>, String>(vaults::scan_review_dates_for_vaults(&mounted))
    })
    .await
    .map_err(|_| "Background vault scan task failed.".to_string())??;
    app_lock.require_unlocked()?;
    Ok(results)
}

#[tauri::command]
pub(crate) fn research_browser_set_visible(app: tauri::AppHandle, visible: bool, app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>) -> Result<(), String> {
    app_lock.require_unlocked()?;
    research_browser::set_research_browser_visible(&app, visible)
}

#[tauri::command]
pub(crate) fn research_browser_park(
    app: tauri::AppHandle,
    clear_page: bool,
    app_lock: tauri::State<'_, std::sync::Arc<crate::auth::AppLockState>>,
) -> Result<(), String> {
    if !clear_page
        && app_lock.is_locked()
        && app.get_webview(research_browser::CHILD_LABEL).is_none()
    {
        return Ok(());
    }
    app_lock.require_unlocked()?;
    research_browser::park_research_browser(&app, clear_page)
}

#[tauri::command]
pub(crate) fn research_browser_close(app: tauri::AppHandle) -> Result<(), String> {
    research_browser::close_research_browser(&app)
}

