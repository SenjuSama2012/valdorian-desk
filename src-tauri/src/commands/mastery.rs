use std::sync::Arc;

use crate::HostState;
use crate::auth::AppLockState;

#[tauri::command]
pub(crate) async fn mastery_list_items(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, Arc<AppLockState>>,
    limit: Option<i64>,
) -> Result<Vec<focus_core::MasteryItem>, String> {
    app_lock.require_unlocked()?;
    state
        .with_store_read_async(move |store| store.list_mastery_items(limit))
        .await
}

#[tauri::command]
pub(crate) async fn mastery_list_due_items(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, Arc<AppLockState>>,
    now_iso: String,
    limit: Option<i64>,
) -> Result<Vec<focus_core::MasteryItem>, String> {
    app_lock.require_unlocked()?;
    state
        .with_store_read_async(move |store| store.list_due_mastery_items(&now_iso, limit))
        .await
}

#[tauri::command]
pub(crate) async fn mastery_upsert_item(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, Arc<AppLockState>>,
    input: focus_core::MasteryItemInput,
) -> Result<focus_core::MasteryItem, String> {
    app_lock.require_unlocked()?;
    state
        .with_store_async(move |store| store.upsert_mastery_item(&input))
        .await
}

#[tauri::command]
pub(crate) async fn mastery_record_review(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, Arc<AppLockState>>,
    id: i64,
    rating: i64,
    advance_rung: bool,
    now_iso: String,
) -> Result<focus_core::MasteryItem, String> {
    app_lock.require_unlocked()?;
    let parsed_rating = focus_core::MasteryRating::from_i64(rating)?;
    state
        .with_store_async(move |store| {
            store.record_mastery_review(id, parsed_rating, advance_rung, &now_iso)
        })
        .await
}

#[tauri::command]
pub(crate) async fn mastery_delete_item(
    state: tauri::State<'_, HostState>,
    app_lock: tauri::State<'_, Arc<AppLockState>>,
    id: i64,
) -> Result<(), String> {
    app_lock.require_unlocked()?;
    state
        .with_store_async(move |store| store.delete_mastery_item(id))
        .await
}
