use crate::{coordinator, HermesState, HostState};

#[tauri::command]
pub(crate) fn list_boards(state: tauri::State<'_, HostState>) -> Result<Vec<focus_core::Board>, String> {
    state.with_store(|store| store.list_boards())
}

#[tauri::command]
pub(crate) fn list_board_groups(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::BoardGroup>, String> {
    state.with_store(|store| store.list_board_groups())
}

#[tauri::command]
pub(crate) fn create_board_group(
    state: tauri::State<'_, HostState>,
    name: String,
) -> Result<focus_core::BoardGroup, String> {
    state.with_store(|store| store.create_board_group(&name))
}

#[tauri::command]
pub(crate) fn delete_board_group(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardGroup>, String> {
    state.with_store(|store| store.delete_board_group(id))
}

#[tauri::command]
pub(crate) fn rename_board_group(
    state: tauri::State<'_, HostState>,
    id: i64,
    name: String,
) -> Result<focus_core::BoardGroup, String> {
    state.with_store(|store| store.rename_board_group(id, &name))
}

#[tauri::command]
pub(crate) fn move_board_group(
    state: tauri::State<'_, HostState>,
    id: i64,
    index: i64,
) -> Result<Vec<focus_core::BoardGroup>, String> {
    state.with_store(|store| store.move_board_group(id, index))
}

#[tauri::command]
pub(crate) fn list_board_templates(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::BoardTemplate>, String> {
    state.with_store(|store| store.list_board_templates())
}

#[tauri::command]
pub(crate) fn create_board_template(
    state: tauri::State<'_, HostState>,
    name: String,
    columns: Vec<String>,
) -> Result<focus_core::BoardTemplate, String> {
    state.with_store(|store| store.create_board_template(&name, &columns))
}

#[tauri::command]
pub(crate) fn delete_board_template(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardTemplate>, String> {
    state.with_store(|store| store.delete_board_template(id))
}

#[tauri::command]
pub(crate) fn rename_board(
    state: tauri::State<'_, HostState>,
    id: i64,
    name: String,
) -> Result<focus_core::Board, String> {
    state.with_store(|store| store.rename_board(id, &name))
}

#[tauri::command]
pub(crate) fn copy_board(
    state: tauri::State<'_, HostState>,
    id: i64,
    group_id: i64,
) -> Result<focus_core::Board, String> {
    state.with_store(|store| store.copy_board(id, group_id))
}

#[tauri::command]
pub(crate) fn create_board(
    state: tauri::State<'_, HostState>,
    name: String,
    group_id: Option<i64>,
) -> Result<focus_core::Board, String> {
    state.with_store(|store| store.create_board_in(&name, group_id))
}

#[tauri::command]
pub(crate) fn create_board_with_columns(
    state: tauri::State<'_, HostState>,
    name: String,
    group_id: Option<i64>,
    columns: Vec<String>,
) -> Result<focus_core::Board, String> {
    state.with_store(|store| store.create_board_with_columns(&name, group_id, &columns))
}

#[tauri::command]
pub(crate) fn move_board(
    state: tauri::State<'_, HostState>,
    id: i64,
    group_id: i64,
    index: i64,
) -> Result<Vec<focus_core::Board>, String> {
    state.with_store(|store| store.move_board(id, group_id, index))
}

#[tauri::command]
pub(crate) fn delete_board(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::Board>, String> {
    state.with_store(|store| store.delete_board(id))
}

#[tauri::command]
pub(crate) fn list_columns(
    state: tauri::State<'_, HostState>,
    board_id: i64,
) -> Result<Vec<focus_core::BoardColumn>, String> {
    state.with_store(|store| store.list_columns(board_id))
}

#[tauri::command]
pub(crate) fn rename_column(
    state: tauri::State<'_, HostState>,
    id: i64,
    name: String,
) -> Result<Vec<focus_core::BoardColumn>, String> {
    state.with_store(|store| store.rename_column(id, &name))
}

#[tauri::command]
pub(crate) fn create_column(
    state: tauri::State<'_, HostState>,
    board_id: i64,
    name: String,
) -> Result<Vec<focus_core::BoardColumn>, String> {
    state.with_store(|store| store.create_column(board_id, &name))
}

#[tauri::command]
pub(crate) fn delete_column(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardColumn>, String> {
    state.with_store(|store| store.delete_column(id))
}

#[tauri::command]
pub(crate) fn list_board_cards(
    state: tauri::State<'_, HostState>,
    board_id: i64,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| store.list_board_cards(board_id))
}

#[tauri::command]
pub(crate) fn add_board_card(
    state: tauri::State<'_, HostState>,
    board_id: i64,
    column_id: i64,
    title: String,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        store.add_board_card(board_id, column_id, &title)?;
        store.list_board_cards(board_id)
    })
}

#[tauri::command]
pub(crate) fn add_board_card_with_details(
    state: tauri::State<'_, HostState>,
    board_id: i64,
    column_id: i64,
    title: String,
    description: Option<String>,
    priority: Option<i64>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        store.add_board_card_with_details(
            board_id,
            column_id,
            &title,
            description.as_deref(),
            priority,
        )?;
        store.list_board_cards(board_id)
    })
}

#[tauri::command]
pub(crate) fn move_board_card(
    state: tauri::State<'_, HostState>,
    id: i64,
    column_id: i64,
    index: Option<i64>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.move_board_card(id, column_id, index)?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn place_board_card(
    state: tauri::State<'_, HostState>,
    id: i64,
    column_id: i64,
    index: Option<i64>,
    assignee: Option<String>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.place_board_card(id, column_id, index, assignee.as_deref())?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn move_column(
    state: tauri::State<'_, HostState>,
    id: i64,
    index: i64,
) -> Result<Vec<focus_core::BoardColumn>, String> {
    state.with_store(|store| store.move_column(id, index))
}

#[tauri::command]
pub(crate) fn update_board_card(
    state: tauri::State<'_, HostState>,
    id: i64,
    title: String,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.update_board_card(id, &title)?;
        store.list_board_cards(card.board_id)
    })
}


#[tauri::command]
pub(crate) fn list_dated_board_cards(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| store.dated_board_cards())
}

#[tauri::command]
pub(crate) fn set_board_card_date(
    state: tauri::State<'_, HostState>,
    id: i64,
    day: Option<String>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.set_board_card_date(id, day.as_deref())?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn set_board_card_time(
    state: tauri::State<'_, HostState>,
    id: i64,
    at: Option<String>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.set_board_card_time(id, at.as_deref())?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn set_board_card_description(
    state: tauri::State<'_, HostState>,
    id: i64,
    description: String,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.set_board_card_description(id, &description)?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn set_board_card_type(
    state: tauri::State<'_, HostState>,
    id: i64,
    card_type: String,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.set_board_card_type(id, &card_type)?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn set_board_card_completed(
    state: tauri::State<'_, HostState>,
    id: i64,
    completed: bool,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.set_board_card_completed(id, completed)?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn set_board_card_cadence(
    state: tauri::State<'_, HostState>,
    id: i64,
    cadence: Option<String>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.set_board_card_cadence(id, cadence.as_deref())?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn set_board_card_assignee(
    state: tauri::State<'_, HostState>,
    id: i64,
    assignee: Option<String>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.set_board_card_assignee(id, assignee.as_deref())?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn set_board_card_priority(
    state: tauri::State<'_, HostState>,
    id: i64,
    priority: Option<i64>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.set_board_card_priority(id, priority)?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn set_board_card_diablo_mark(
    state: tauri::State<'_, HostState>,
    id: i64,
    marked: bool,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.set_board_card_diablo_mark(id, marked)?;
        store.list_board_cards(card.board_id)
    })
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
pub(crate) fn list_card_diablo_lines(
    state: tauri::State<'_, HostState>,
    card_id: i64,
) -> Result<Vec<focus_core::CardDiabloLine>, String> {
    state.with_store(|store| store.list_card_diablo_lines(card_id))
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
pub(crate) fn set_board_card_reminder(
    state: tauri::State<'_, HostState>,
    id: i64,
    minutes: Option<i64>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.set_board_card_reminder(id, minutes)?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn dismiss_board_card_reminder(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.dismiss_board_card_reminder(id)?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn due_board_cards(
    state: tauri::State<'_, HostState>,
    now: String,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| store.due_board_cards(&now))
}

#[tauri::command]
pub(crate) fn list_card_events(
    state: tauri::State<'_, HostState>,
    card_id: i64,
) -> Result<Vec<focus_core::CardEvent>, String> {
    state.with_store(|store| store.list_card_events(card_id))
}

#[tauri::command]
pub(crate) fn list_archived_board_cards(
    state: tauri::State<'_, HostState>,
    board_id: i64,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| store.list_archived_board_cards(board_id))
}

#[tauri::command]
pub(crate) fn archive_board_card(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.archive_board_card(id)?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn restore_board_card(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| {
        let card = store.restore_board_card(id)?;
        store.list_board_cards(card.board_id)
    })
}

#[tauri::command]
pub(crate) fn push_draft_to_board(
    state: tauri::State<'_, HostState>,
    id: i64,
    lane: String,
) -> Result<(), String> {
    state.with_store(|store| store.push_draft_to_board(id, &lane))
}

#[tauri::command]
pub(crate) fn delete_board_card(
    state: tauri::State<'_, HostState>,
    id: i64,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| store.delete_board_card(id))
}


#[tauri::command]
pub(crate) fn list_queued_diablo_cards(
    state: tauri::State<'_, HostState>,
) -> Result<Vec<focus_core::BoardCard>, String> {
    state.with_store(|store| store.queued_diablo_cards())
}

