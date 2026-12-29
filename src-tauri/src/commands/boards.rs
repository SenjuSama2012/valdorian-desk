use crate::{coordinator, HermesState, HostState};

#[tauri::command]
pub(crate) async fn list_boards(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::Board>, String> {
    state.with_store_read_async(|store| store.list_boards()).await
}

#[tauri::command]
pub(crate) async fn list_board_groups(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::BoardGroup>, String> {
    state
        .with_store_read_async(|store| store.list_board_groups())
        .await
}

#[tauri::command]
pub(crate) async fn create_board_group(
    state: tauri::State<'_, HostState>,
    name: String,
) -> Result<focus_core::BoardGroup, String> {
    state
        .with_store_async(move |store| store.create_board_group(&name))
        .await
}

#[tauri::command]
pub(crate) async fn delete_board_group(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardGroup>, String> {
    state
        .with_store_async(move |store| store.delete_board_group(id))
        .await
}

#[tauri::command]
pub(crate) async fn rename_board_group(
    state: tauri::State<'_, HostState>,
    id: i64,
    name: String,
) -> Result<focus_core::BoardGroup, String> {
    state
        .with_store_async(move |store| store.rename_board_group(id, &name))
        .await
}

#[tauri::command]
pub(crate) async fn move_board_group(
    state: tauri::State<'_, HostState>,
    id: i64,
    index: i64,
) -> Result<Vec<focus_core::BoardGroup>, String> {
    state
        .with_store_async(move |store| store.move_board_group(id, index))
        .await
}

#[tauri::command]
pub(crate) async fn list_board_templates(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::BoardTemplate>, String> {
    state
        .with_store_read_async(|store| store.list_board_templates())
        .await
}

#[tauri::command]
pub(crate) async fn create_board_template(
    state: tauri::State<'_, HostState>,
    name: String,
    columns: Vec<String>,
) -> Result<focus_core::BoardTemplate, String> {
    state
        .with_store_async(move |store| store.create_board_template(&name, &columns))
        .await
}

#[tauri::command]
pub(crate) async fn delete_board_template(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardTemplate>, String> {
    state
        .with_store_async(move |store| store.delete_board_template(id))
        .await
}

#[tauri::command]
pub(crate) async fn list_board_assignees(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::BoardAssignee>, String> {
    state
        .with_store_read_async(|store| store.list_board_assignees())
        .await
}

#[tauri::command]
pub(crate) async fn list_assignee_roster(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::AssigneeOption>, String> {
    state
        .with_store_read_async(|store| store.list_assignee_roster())
        .await
}

#[tauri::command]
pub(crate) async fn create_board_assignee(
    state: tauri::State<'_, HostState>,
    display_name: String,
    kind: Option<String>,
) -> Result<focus_core::BoardAssignee, String> {
    state
        .with_store_async(move |store| {
            store.create_board_assignee(&display_name, kind.as_deref())
        })
        .await
}

#[tauri::command]
pub(crate) async fn delete_board_assignee(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardAssignee>, String> {
    state
        .with_store_async(move |store| store.delete_board_assignee(id))
        .await
}

#[tauri::command]
pub(crate) async fn rename_board(
    state: tauri::State<'_, HostState>,
    id: i64,
    name: String,
) -> Result<focus_core::Board, String> {
    state
        .with_store_async(move |store| store.rename_board(id, &name))
        .await
}

#[tauri::command]
pub(crate) async fn copy_board(
    state: tauri::State<'_, HostState>,
    id: i64,
    group_id: i64,
) -> Result<focus_core::Board, String> {
    state
        .with_store_async(move |store| store.copy_board(id, group_id))
        .await
}

#[tauri::command]
pub(crate) async fn duplicate_board(
    state: tauri::State<'_, HostState>,
    source_board_id: i64,
    name: String,
    group_id: Option<i64>,
    options: focus_core::DuplicateBoardOptions,
) -> Result<focus_core::Board, String> {
    state
        .with_store_async(move |store| {
            store.duplicate_board(source_board_id, &name, group_id, options)
        })
        .await
}

#[tauri::command]
pub(crate) async fn bulk_update_board_cards(
    state: tauri::State<'_, HostState>,
    board_id: i64,
    card_ids: Vec<i64>,
    patch: focus_core::BulkCardPatch,
) -> Result<focus_core::BulkCardUpdateResult, String> {
    state
        .with_store_async(move |store| store.bulk_update_board_cards(board_id, &card_ids, patch))
        .await
}

#[tauri::command]
pub(crate) async fn create_board(
    state: tauri::State<'_, HostState>,
    name: String,
    group_id: Option<i64>,
) -> Result<focus_core::Board, String> {
    state
        .with_store_async(move |store| store.create_board_in(&name, group_id))
        .await
}

#[tauri::command]
pub(crate) async fn create_board_with_columns(
    state: tauri::State<'_, HostState>,
    name: String,
    group_id: Option<i64>,
    columns: Vec<String>,
) -> Result<focus_core::Board, String> {
    state
        .with_store_async(move |store| store.create_board_with_columns(&name, group_id, &columns))
        .await
}

#[tauri::command]
pub(crate) async fn move_board(
    state: tauri::State<'_, HostState>,
    id: i64,
    group_id: i64,
    index: i64,
) -> Result<Vec<focus_core::Board>, String> {
    state
        .with_store_async(move |store| store.move_board(id, group_id, index))
        .await
}

#[tauri::command]
pub(crate) async fn delete_board(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::Board>, String> {
    state
        .with_store_async(move |store| store.delete_board(id))
        .await
}

#[tauri::command]
pub(crate) async fn list_columns(
    state: tauri::State<'_, HostState>,
    board_id: i64,
) -> Result<Vec<focus_core::BoardColumn>, String> {
    state
        .with_store_read_async(move |store| store.list_columns(board_id))
        .await
}

#[tauri::command]
pub(crate) async fn rename_column(
    state: tauri::State<'_, HostState>,
    id: i64,
    name: String,
) -> Result<Vec<focus_core::BoardColumn>, String> {
    state
        .with_store_async(move |store| store.rename_column(id, &name))
        .await
}

#[tauri::command]
pub(crate) async fn create_column(
    state: tauri::State<'_, HostState>,
    board_id: i64,
    name: String,
) -> Result<Vec<focus_core::BoardColumn>, String> {
    state
        .with_store_async(move |store| store.create_column(board_id, &name))
        .await
}

#[tauri::command]
pub(crate) async fn delete_column(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardColumn>, String> {
    state
        .with_store_async(move |store| store.delete_column(id))
        .await
}

#[tauri::command]
pub(crate) async fn list_board_cards(
    state: tauri::State<'_, HostState>,
    board_id: i64,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_read_async(move |store| store.list_board_cards(board_id))
        .await
}

#[tauri::command]
pub(crate) async fn get_board_snapshot(
    state: tauri::State<'_, HostState>,
    board_id: i64,
    include_archived: Option<bool>,
) -> Result<focus_core::BoardSnapshot, String> {
    let inc = include_archived.unwrap_or(false);
    state
        .with_store_read_async(move |store| store.get_board_snapshot(board_id, inc, None, None))
        .await
}

#[tauri::command]
pub(crate) async fn add_board_card(
    state: tauri::State<'_, HostState>,
    board_id: i64,
    column_id: i64,
    title: String,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            store.add_board_card(board_id, column_id, &title)?;
            store.list_board_cards(board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn add_board_card_with_details(
    state: tauri::State<'_, HostState>,
    board_id: i64,
    column_id: i64,
    title: String,
    description: Option<String>,
    priority: Option<i64>,
    assignees: Option<Vec<String>>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            store.add_board_card_with_details(
                board_id,
                column_id,
                &title,
                description.as_deref(),
                priority,
                assignees.as_deref(),
            )?;
            store.list_board_cards(board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn move_board_card(
    state: tauri::State<'_, HostState>,
    id: i64,
    column_id: i64,
    index: Option<i64>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.move_board_card(id, column_id, index)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn move_board_card_to_board(
    state: tauri::State<'_, HostState>,
    card_id: i64,
    target_board_id: i64,
    target_column_id: i64,
) -> Result<focus_core::BoardCard, String> {
    state
        .with_store_async(move |store| {
            store.move_board_card_to_board(card_id, target_board_id, target_column_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn place_board_card(
    state: tauri::State<'_, HostState>,
    id: i64,
    column_id: i64,
    index: Option<i64>,
    assignee: Option<String>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.place_board_card(id, column_id, index, assignee.as_deref())?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn set_board_card_assignees(
    state: tauri::State<'_, HostState>,
    id: i64,
    assignees: Vec<String>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.set_board_card_assignees(id, &assignees)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn add_board_card_assignee(
    state: tauri::State<'_, HostState>,
    id: i64,
    assignee: String,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.add_board_card_assignee(id, &assignee)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn remove_board_card_assignee(
    state: tauri::State<'_, HostState>,
    id: i64,
    assignee: String,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.remove_board_card_assignee(id, &assignee)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn place_board_card_with_assignees(
    state: tauri::State<'_, HostState>,
    id: i64,
    column_id: i64,
    index: Option<i64>,
    assignees: Vec<String>,
    priority: focus_core::PriorityPatch,
    shifted_priorities: Vec<focus_core::PriorityShift>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.place_board_card_with_assignees(
                id,
                column_id,
                index,
                &assignees,
                priority,
                &shifted_priorities,
            )?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn list_assigned_cards(
    state: tauri::State<'_, HostState>,
    assignee: String,
    board_id: Option<i64>,
    include_completed: Option<bool>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_read_async(move |store| {
            store.list_assigned_cards(&assignee, board_id, include_completed.unwrap_or(false))
        })
        .await
}

#[tauri::command]
pub(crate) async fn move_column(
    state: tauri::State<'_, HostState>,
    id: i64,
    index: i64,
) -> Result<Vec<focus_core::BoardColumn>, String> {
    state
        .with_store_async(move |store| store.move_column(id, index))
        .await
}

#[tauri::command]
pub(crate) async fn set_column_accent(
    state: tauri::State<'_, HostState>,
    column_id: i64,
    accent: Option<String>,
) -> Result<Vec<focus_core::BoardColumn>, String> {
    state
        .with_store_async(move |store| store.set_column_accent(column_id, accent.as_deref()))
        .await
}

#[tauri::command]
pub(crate) async fn update_board_card(
    state: tauri::State<'_, HostState>,
    id: i64,
    title: String,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.update_board_card(id, &title)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn list_dated_board_cards(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_read_async(|store| store.dated_board_cards())
        .await
}

#[tauri::command]
pub(crate) async fn set_board_card_date(
    state: tauri::State<'_, HostState>,
    id: i64,
    day: Option<String>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.set_board_card_date(id, day.as_deref())?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn set_board_card_time(
    state: tauri::State<'_, HostState>,
    id: i64,
    at: Option<String>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.set_board_card_time(id, at.as_deref())?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn set_board_card_description(
    state: tauri::State<'_, HostState>,
    id: i64,
    description: String,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.set_board_card_description(id, &description)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn set_board_card_type(
    state: tauri::State<'_, HostState>,
    id: i64,
    card_type: String,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.set_board_card_type(id, &card_type)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn set_board_card_completed(
    state: tauri::State<'_, HostState>,
    id: i64,
    completed: bool,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.set_board_card_completed(id, completed)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn set_board_card_cadence(
    state: tauri::State<'_, HostState>,
    id: i64,
    cadence: Option<String>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.set_board_card_cadence(id, cadence.as_deref())?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn set_board_card_assignee(
    state: tauri::State<'_, HostState>,
    id: i64,
    assignee: Option<String>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.set_board_card_assignee(id, assignee.as_deref())?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn set_board_card_priority(
    state: tauri::State<'_, HostState>,
    id: i64,
    priority: Option<i64>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.set_board_card_priority(id, priority)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn set_board_card_diablo_mark(
    state: tauri::State<'_, HostState>,
    id: i64,
    marked: bool,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.set_board_card_diablo_mark(id, marked)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn confirm_diablo_card(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    id: i64,
) -> Result<Vec<focus_core::CardDiabloLine>, String> {
    state.require_unlocked()?;
    let port = hermes.maybe_port()?;
    coordinator::confirm_diablo_card(&state, port, id).await
}

#[tauri::command]
pub(crate) async fn list_card_diablo_lines(
    state: tauri::State<'_, HostState>,
    card_id: i64,
) -> Result<Vec<focus_core::CardDiabloLine>, String> {
    state
        .with_store_read_async(move |store| store.list_card_diablo_lines(card_id))
        .await
}

#[tauri::command]
pub(crate) async fn reply_diablo_card(
    state: tauri::State<'_, HostState>,
    hermes: tauri::State<'_, HermesState>,
    id: i64,
    text: String,
) -> Result<Vec<focus_core::CardDiabloLine>, String> {
    state.require_unlocked()?;
    let port = hermes.maybe_port()?;
    coordinator::reply_diablo_card(&state, port, id, text).await
}

#[tauri::command]
pub(crate) async fn set_board_card_reminder(
    state: tauri::State<'_, HostState>,
    id: i64,
    minutes: Option<i64>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.set_board_card_reminder(id, minutes)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn dismiss_board_card_reminder(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.dismiss_board_card_reminder(id)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn due_board_cards(
    state: tauri::State<'_, HostState>,
    now: String,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_read_async(move |store| store.due_board_cards(&now))
        .await
}

#[tauri::command]
pub(crate) async fn list_card_events(
    state: tauri::State<'_, HostState>,
    card_id: i64,
) -> Result<Vec<focus_core::CardEvent>, String> {
    state
        .with_store_read_async(move |store| store.list_card_events(card_id))
        .await
}

#[tauri::command]
pub(crate) async fn list_archived_board_cards(
    state: tauri::State<'_, HostState>,
    board_id: i64,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_read_async(move |store| store.list_archived_board_cards(board_id))
        .await
}

#[tauri::command]
pub(crate) async fn archive_board_card(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.archive_board_card(id)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn restore_board_card(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| {
            let card = store.restore_board_card(id)?;
            store.list_board_cards(card.board_id)
        })
        .await
}

#[tauri::command]
pub(crate) async fn push_draft_to_board(
    state: tauri::State<'_, HostState>,
    id: i64,
    lane: String,
) -> Result<(), String> {
    state
        .with_store_async(move |store| store.push_draft_to_board(id, &lane))
        .await
}

#[tauri::command]
pub(crate) async fn delete_board_card(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_async(move |store| store.delete_board_card(id))
        .await
}

#[tauri::command]
pub(crate) async fn list_queued_diablo_cards(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state
        .with_store_read_async(|store| store.queued_diablo_cards())
        .await
}

#[tauri::command]
pub(crate) async fn set_board_card_linked_doc(
    state: tauri::State<'_, HostState>,
    card_id: i64,
    doc_kind: Option<String>,
    doc_ref: Option<String>,
) -> Result<focus_core::BoardCard, String> {
    state
        .with_store_async(move |store| {
            store.set_board_card_linked_doc(card_id, doc_kind.as_deref(), doc_ref.as_deref())
        })
        .await
}

#[tauri::command]
pub(crate) async fn list_cards_for_linked_doc(
    state: tauri::State<'_, HostState>,
    doc_kind: String,
    doc_ref: String,
) -> Result<Vec<focus_core::LinkedBoardCardSummary>, String> {
    state
        .with_store_read_async(move |store| store.list_cards_for_linked_doc(&doc_kind, &doc_ref))
        .await
}

#[tauri::command]
pub(crate) async fn spawn_card_for_doc(
    state: tauri::State<'_, HostState>,
    doc_kind: String,
    doc_ref: String,
    board_id: i64,
    column_id: i64,
    title: String,
    excerpt: String,
) -> Result<focus_core::BoardCard, String> {
    state
        .with_store_async(move |store| {
            store.spawn_card_for_doc(&doc_kind, &doc_ref, board_id, column_id, &title, &excerpt)
        })
        .await
}
