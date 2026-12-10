use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use crate::hermes::{HermesAgentListing, HermesPort, StreamEvent, StreamTurnContext, TurnText};
use crate::HostState;

/// One Conclave turn after the chain stops, fails, or finishes.
#[derive(Clone, Debug, serde::Serialize)]
pub(crate) struct RoomSayOutcome {
    pub messages: Vec<focus_core::RoomMessage>,
    pub failed_agent_id: Option<i64>,
    pub error: Option<String>,
    pub stopped: bool,
}

const NOT_CONFIGURED: &str = "Hermes client not configured";

pub(crate) async fn ask_diablo(
    state: &HostState,
    port: Arc<dyn HermesPort>,
    turns: Vec<(String, String)>,
) -> Result<String, String> {
    let agent = state.with_store(stored_diablo)?;
    tauri::async_runtime::spawn_blocking(move || port.ask_diablo(&agent, &turns))
        .await
        .map_err(|err| err.to_string())?
}

pub(crate) async fn reset_diablo_session(
    state: &HostState,
    port: Arc<dyn HermesPort>,
) -> Result<String, String> {
    ask_diablo(
        state,
        port,
        vec![("user".to_string(), "/new session".to_string())],
    )
    .await
}

fn stored_diablo(store: &focus_core::Store) -> Result<focus_core::AgentSummary, String> {
    store
        .list_agents()?
        .into_iter()
        .find(|agent| agent.name.eq_ignore_ascii_case("diablo"))
        .ok_or_else(|| "Diablo is not seeded.".to_string())
}

fn card_scope_lines(
    store: &focus_core::Store,
    card_id: i64,
) -> Result<Vec<focus_core::CardDiabloLine>, String> {
    let agent = stored_diablo(store)?;
    let thread = store.open_scoped_thread("card", &card_id.to_string(), agent.id)?;
    let messages = store.scoped_messages(thread.id)?;
    Ok(messages
        .into_iter()
        .filter(|message| message.role == "user" || message.role == "assistant")
        .map(|message| focus_core::CardDiabloLine {
            id: message.id,
            card_id,
            role: message.role,
            content: message.content,
        })
        .collect())
}

fn append_card_scope(
    store: &focus_core::Store,
    card_id: i64,
    role: &str,
    content: &str,
) -> Result<(), String> {
    let agent = stored_diablo(store)?;
    let thread = store.open_scoped_thread("card", &card_id.to_string(), agent.id)?;
    store.append_scoped_message(thread.id, role, content)?;
    Ok(())
}

pub(crate) async fn dry_run(port: Arc<dyn HermesPort>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || port.dry_run_capabilities())
        .await
        .map_err(|err| err.to_string())?
}

pub(crate) async fn list_agents(
    state: &HostState,
    port: Arc<dyn HermesPort>,
) -> Result<HermesAgentListing, String> {
    let desk = state.with_store(|store| store.list_agents())?;
    tauri::async_runtime::spawn_blocking(move || port.list_agents(&desk))
        .await
        .map_err(|err| err.to_string())?
}

pub(crate) async fn send_message(
    state: &HostState,
    port: Arc<dyn HermesPort>,
    profile: String,
    message: String,
) -> Result<String, String> {
    let desk = state.with_store(|store| store.list_agents())?;
    tauri::async_runtime::spawn_blocking(move || port.send_message(&desk, &profile, &message))
        .await
        .map_err(|err| err.to_string())?
}

pub(crate) async fn confirm_diablo_card(
    state: &HostState,
    port: Option<Arc<dyn HermesPort>>,
    id: i64,
) -> Result<Vec<focus_core::CardDiabloLine>, String> {
    let plan = state.with_store(|store| diablo_plan(store, id))?;
    let message = match plan {
        DiabloPlan::Ready(lines) => return Ok(lines),
        DiabloPlan::Send(message) => message,
    };
    let port = port.ok_or_else(|| NOT_CONFIGURED.to_string())?;
    let turns = state.with_store(|store| {
        let existing = card_scope_lines(store, id)?;
        if existing.is_empty() {
            let fresh = store.diablo_calendar_request(id)?;
            append_card_scope(store, id, "user", &fresh)?;
        } else {
            append_card_scope(store, id, "user", &message)?;
        }
        let agent = stored_diablo(store)?;
        let thread = store.open_scoped_thread("card", &id.to_string(), agent.id)?;
        let history = store
            .scoped_messages(thread.id)?
            .into_iter()
            .filter(|line| line.role == "user" || line.role == "assistant")
            .map(|line| (line.role, line.content))
            .collect::<Vec<_>>();
        Ok((agent, history))
    })?;
    let (agent, history) = turns;
    let reply = tauri::async_runtime::spawn_blocking(move || port.ask_diablo(&agent, &history))
        .await
        .map_err(|err| err.to_string())??;
    state.with_store(|store| {
        append_card_scope(store, id, "assistant", &reply)?;
        store.record_diablo_sync(id)?;
        card_scope_lines(store, id)
    })
}

pub(crate) async fn reply_diablo_card(
    state: &HostState,
    port: Option<Arc<dyn HermesPort>>,
    id: i64,
    text: String,
) -> Result<Vec<focus_core::CardDiabloLine>, String> {
    let has_lines = state.with_store(|store| Ok(!card_scope_lines(store, id)?.is_empty()))?;
    if !has_lines {
        return Err("Send to Diablo first.".to_string());
    }
    let port = port.ok_or_else(|| NOT_CONFIGURED.to_string())?;
    let turns = state.with_store(|store| {
        append_card_scope(store, id, "user", &text)?;
        let agent = stored_diablo(store)?;
        let thread = store.open_scoped_thread("card", &id.to_string(), agent.id)?;
        let history = store
            .scoped_messages(thread.id)?
            .into_iter()
            .filter(|line| line.role == "user" || line.role == "assistant")
            .map(|line| (line.role, line.content))
            .collect::<Vec<_>>();
        Ok((agent, history))
    })?;
    let (agent, history) = turns;
    let reply = tauri::async_runtime::spawn_blocking(move || port.ask_diablo(&agent, &history))
        .await
        .map_err(|err| err.to_string())??;
    state.with_store(|store| {
        append_card_scope(store, id, "assistant", &reply)?;
        card_scope_lines(store, id)
    })
}

fn build_outgoing_turns(
    raw: Vec<(String, String)>,
    skip_user_append: bool,
) -> Result<Vec<(String, String)>, String> {
    let mut filtered: Vec<(String, String)> = raw
        .into_iter()
        .filter(|(role, content)| !(role == "assistant" && content.trim().is_empty()))
        .collect();
    if skip_user_append {
        let last_user_idx = filtered
            .iter()
            .rposition(|(role, _)| role == "user")
            .ok_or_else(|| "Nothing to retry.".to_string())?;
        filtered.truncate(last_user_idx + 1);
    }
    Ok(filtered)
}

fn turn_has_persistable_output(turn: &TurnText) -> bool {
    !turn.content.trim().is_empty()
        || turn
            .reasoning
            .as_deref()
            .is_some_and(|r| !r.trim().is_empty())
        || !turn.tool_calls.is_empty()
}

fn turn_to_metadata(turn: &TurnText) -> focus_core::TurnMetadata {
    focus_core::TurnMetadata {
        reasoning: turn.reasoning.clone(),
        tool_calls: turn.tool_calls.clone(),
        prompt_tokens: (turn.prompt_tokens > 0).then_some(turn.prompt_tokens),
        completion_tokens: (turn.completion_tokens > 0).then_some(turn.completion_tokens),
        elapsed_ms: (turn.elapsed_ms >= 0).then_some(turn.elapsed_ms),
        stopped: turn.stopped,
    }
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn room_say(
    state: &HostState,
    port: Arc<dyn HermesPort>,
    room_id: i64,
    content: String,
    agent_ids: Option<Vec<i64>>,
    from_agent_id: Option<i64>,
    skip_user_append: bool,
    on_event: Arc<dyn Fn(StreamEvent) + Send + Sync>,
    cancel: crate::hermes::TurnCancel,
    turn_ctx: Option<StreamTurnContext>,
) -> Result<RoomSayOutcome, String> {
    let _chain = state.begin_room_chain(room_id)?;
    let (seated, retry_exclude_range) = state.with_store(|store| {
        let mut exclude_range: Option<(i64, i64)> = None;
        if from_agent_id.is_none() && !skip_user_append {
            let text = content.trim();
            if text.is_empty() {
                return Err("Say something.".to_string());
            }
            store.append_room_message(room_id, "user", "You", text)?;
        } else {
            store.room(room_id)?;
            if skip_user_append && from_agent_id.is_none() {
                let history = store.room_thread(room_id)?;
                let last_user_id = history
                    .iter()
                    .rev()
                    .find(|m| m.role == "user")
                    .map(|m| m.id)
                    .ok_or_else(|| "Nothing to retry.".to_string())?;
                let cutoff_id = history.last().map(|m| m.id).unwrap_or(last_user_id);
                exclude_range = Some((last_user_id, cutoff_id));
            }
        }
        let mut ordered = seated_agents(store, room_id)?;
        if let Some(only) = &agent_ids {
            for id in only {
                if !ordered.iter().any(|(seat, _)| seat.agent_id == *id) {
                    return Err("Unknown mention.".to_string());
                }
            }
            ordered.retain(|(seat, _)| only.contains(&seat.agent_id));
        }
        if let Some(start) = from_agent_id {
            let index = ordered
                .iter()
                .position(|(seat, _)| seat.agent_id == start)
                .ok_or_else(|| "That agent is not in this turn.".to_string())?;
            ordered = ordered.split_off(index);
        }
        Ok((ordered, exclude_range))
    })?;
    let mut failed: Option<(i64, String)> = None;
    let mut stopped = false;
    for (seat, agent) in seated {
        if crate::hermes::turn_stopped(&cancel) || state.is_locked() {
            stopped = true;
            break;
        }
        let turns = state.with_store(|store| {
            let raw = store
                .room_thread(room_id)?
                .into_iter()
                .filter(|message| match retry_exclude_range {
                    Some((last_user_id, cutoff_id)) => {
                        !(message.id > last_user_id && message.id <= cutoff_id)
                    }
                    None => true,
                })
                .map(|message| (message.role, message.content))
                .collect::<Vec<_>>();
            build_outgoing_turns(raw, false)
        })?;
        let session = seat.hermes_session_id.clone();
        let agent_id = agent.id;
        let agent_name = agent.name.clone();
        if let Some(ref ctx) = turn_ctx {
            ctx.registry.rebind_agent(
                &ctx.turn_id,
                agent_id,
                agent_name.clone(),
                agent.endpoint.clone().unwrap_or_default(),
                agent.profile.clone(),
                agent.env_path.clone(),
            );
        }
        on_event(StreamEvent::speaker_start(agent_name.clone()));
        let port_for_call = Arc::clone(&port);
        let on_event_for_call = Arc::clone(&on_event);
        let cancel_for_call = cancel.clone();
        let ctx_for_call = turn_ctx.clone();
        let outcome = tauri::async_runtime::spawn_blocking(move || {
            port_for_call.stream_turn(
                &agent,
                &turns,
                session.as_deref(),
                on_event_for_call,
                cancel_for_call,
                ctx_for_call,
            )
        })
        .await
        .map_err(|err| err.to_string())?;
        match outcome {
            Ok(turn) => match persist_room_turn(state, room_id, agent_id, &agent_name, turn)? {
                SavedTurn::Continue => {
                    on_event(StreamEvent::step_done(agent_name.clone()));
                }
                SavedTurn::Stopped => {
                    on_event(StreamEvent::step_done(agent_name.clone()));
                    stopped = true;
                    break;
                }
                SavedTurn::Empty => {
                    failed = Some((
                        agent_id,
                        "Hermes returned no assistant content".to_string(),
                    ));
                    break;
                }
            },
            Err(err) => {
                failed = Some((agent_id, err));
                break;
            }
        }
    }
    state.require_unlocked()?;
    let messages = state.with_store(|store| store.room_thread(room_id))?;
    Ok(RoomSayOutcome {
        messages,
        failed_agent_id: failed.as_ref().map(|(id, _)| *id),
        error: failed.map(|(_, err)| err),
        stopped,
    })
}

enum SavedTurn {
    Continue,
    Stopped,
    Empty,
}

fn persist_room_turn(
    state: &HostState,
    room_id: i64,
    agent_id: i64,
    agent_name: &str,
    turn: TurnText,
) -> Result<SavedTurn, String> {
    let stopped = turn.stopped;
    if !turn_has_persistable_output(&turn) {
        return Ok(if stopped {
            SavedTurn::Stopped
        } else {
            SavedTurn::Empty
        });
    }
    let meta = turn_to_metadata(&turn);
    state.with_store_bypass_lock(|store| {
        store.append_room_message_with_meta(
            room_id,
            "assistant",
            agent_name,
            &turn.content,
            &meta,
        )?;
        if turn.prompt_tokens != 0 || turn.completion_tokens != 0 {
            store.add_room_agent_tokens(
                room_id,
                agent_id,
                turn.prompt_tokens,
                turn.completion_tokens,
            )?;
        }
        Ok(())
    })?;
    if stopped {
        Ok(SavedTurn::Stopped)
    } else {
        Ok(SavedTurn::Continue)
    }
}

fn seated_agents(
    store: &focus_core::Store,
    room_id: i64,
) -> Result<Vec<(focus_core::RoomSeat, focus_core::AgentSummary)>, String> {
    let seats = store.room_seats(room_id)?;
    let agents = store.list_agents()?;
    let mut ordered = Vec::new();
    for seat in seats {
        if let Some(agent) = agents.iter().find(|agent| agent.id == seat.agent_id) {
            ordered.push((seat, agent.clone()));
        }
    }
    Ok(ordered)
}

enum DiabloPlan {
    Ready(Vec<focus_core::CardDiabloLine>),
    Send(String),
}

fn diablo_plan(
    store: &focus_core::Store,
    id: i64,
) -> Result<DiabloPlan, String> {
    let lines = card_scope_lines(store, id)?;
    if lines.is_empty() {
        let message = store.diablo_calendar_request(id)?;
        return Ok(DiabloPlan::Send(message));
    }
    let card = find_card(store, id)?;
    let previous = lines
        .iter()
        .rev()
        .find(|line| line.role == "user")
        .and_then(|line| line_date(&line.content));
    let changed = previous != card.card_date.as_deref();
    let queued = store
        .queued_diablo_cards()?
        .iter()
        .any(|queued| queued.id == id);
    if changed || queued {
        let body = focus_core::diablo_calendar_body(&card)?;
        return Ok(DiabloPlan::Send(format!(
            "Update the calendar entry.\n{body}"
        )));
    }
    Ok(DiabloPlan::Ready(lines))
}

fn line_date(content: &str) -> Option<&str> {
    content.lines().find_map(|line| {
        line.trim()
            .strip_prefix("date:")
            .map(str::trim)
            .filter(|date| !date.is_empty())
    })
}

fn find_card(store: &focus_core::Store, id: i64) -> Result<focus_core::BoardCard, String> {
    for board in store.list_boards()? {
        if let Some(card) = store
            .list_board_cards(board.id)?
            .into_iter()
            .find(|card| card.id == id)
        {
            return Ok(card);
        }
        if let Some(card) = store
            .list_archived_board_cards(board.id)?
            .into_iter()
            .find(|card| card.id == id)
        {
            return Ok(card);
        }
    }
    Err(format!("No board card with id {id}"))
}

/// Clock and opt-in for the Talk day divider. The offset is seconds east of UTC.
#[derive(Clone, Copy, Debug)]
pub(crate) struct TalkMidnight {
    pub opt_in: bool,
    pub now_unix_seconds: i64,
    pub offset_east_seconds: i32,
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn stream_scoped_turn(
    state: &HostState,
    port: Option<Arc<dyn HermesPort>>,
    thread_id: i64,
    content: String,
    skip_user_append: bool,
    on_event: Arc<dyn Fn(StreamEvent) + Send + Sync>,
    cancel: crate::hermes::TurnCancel,
    midnight: TalkMidnight,
    turn_ctx: Option<StreamTurnContext>,
) -> Result<(Vec<focus_core::ScopedMessage>, bool), String> {
    let text = content.trim();
    if !skip_user_append && text.is_empty() {
        return Err("Say something.".to_string());
    }
    settle_talk_midnight(state, port.clone(), thread_id, midnight).await?;
    let port = port.ok_or_else(|| NOT_CONFIGURED.to_string())?;
    let prepared = state.with_store(|store| {
        let mut thread = store.scoped_thread(thread_id)?;
        if thread
            .hermes_session_id
            .as_deref()
            .map(str::trim)
            .unwrap_or("")
            .is_empty()
        {
            let stable_session = format!("desk-drawer-{thread_id}-{}", unix_now());
            thread = store.set_scoped_session(thread_id, &stable_session)?;
        }
        if !skip_user_append {
            store.append_scoped_message(thread_id, "user", text)?;
        }
        let agent = store
            .list_agents()?
            .into_iter()
            .find(|agent| agent.id == thread.agent_id)
            .ok_or_else(|| format!("No agent with id {}", thread.agent_id))?;
        let raw = store
            .scoped_messages(thread_id)?
            .into_iter()
            .filter(|message| message.role != "system")
            .map(|message| (message.role, message.content))
            .collect::<Vec<_>>();
        let turns = build_outgoing_turns(raw, skip_user_append)?;
        Ok((agent, thread.hermes_session_id, turns))
    })?;
    let (agent, session, turns) = prepared;
    let turn = run_stream(port, agent, turns, session, on_event, cancel, turn_ctx).await?;
    let stopped = turn.stopped;
    if !turn_has_persistable_output(&turn) {
        if !stopped {
            return Err("Hermes returned no assistant content".to_string());
        }
    } else {
        let meta = turn_to_metadata(&turn);
        state.with_store_bypass_lock(|store| {
            store.append_scoped_message_with_meta(thread_id, "assistant", &turn.content, &meta)?;
            if turn.prompt_tokens != 0 || turn.completion_tokens != 0 {
                store.add_scoped_tokens(thread_id, turn.prompt_tokens, turn.completion_tokens)?;
            }
            Ok(())
        })?;
    }
    state.require_unlocked()?;
    let messages = state.with_store(|store| store.scoped_messages(thread_id))?;
    Ok((messages, stopped))
}

/// On Calendar open, insert at most one local-day divider and rotate when Hermes is up.
pub(crate) async fn settle_talk_midnight(
    state: &HostState,
    port: Option<Arc<dyn HermesPort>>,
    thread_id: i64,
    midnight: TalkMidnight,
) -> Result<Vec<focus_core::ScopedMessage>, String> {
    let inserted = state.with_store(|store| {
        let thread = store.scoped_thread(thread_id)?;
        maybe_day_divider(store, &thread, midnight)
    })?;
    if inserted {
        if let Some(port) = port {
            rotate_scoped_session(state, port, thread_id, midnight.now_unix_seconds).await?;
        }
    }
    state.with_store(|store| store.scoped_messages(thread_id))
}

#[allow(clippy::too_many_arguments)]
pub(crate) async fn stream_agent_chat(
    state: &HostState,
    port: Arc<dyn HermesPort>,
    agent_id: i64,
    content: String,
    skip_user_append: bool,
    on_event: Arc<dyn Fn(StreamEvent) + Send + Sync>,
    cancel: crate::hermes::TurnCancel,
    turn_ctx: Option<StreamTurnContext>,
) -> Result<(Vec<focus_core::AgentMessage>, bool), String> {
    let text = content.trim();
    if !skip_user_append && text.is_empty() {
        return Err("Say something.".to_string());
    }
    let prepared = state.with_store(|store| {
        let mut agent = store
            .list_agents()?
            .into_iter()
            .find(|agent| agent.id == agent_id)
            .ok_or_else(|| format!("No agent with id {agent_id}"))?;
        if agent
            .hermes_session_id
            .as_deref()
            .map(str::trim)
            .unwrap_or("")
            .is_empty()
        {
            let stable_session = format!("desk-agent-{agent_id}-{}", unix_now());
            agent = store.set_agent_session(agent_id, &stable_session)?;
        }
        if !skip_user_append {
            store.append_agent_message(agent_id, "user", text)?;
        }
        let raw = store
            .agent_thread(agent_id)?
            .into_iter()
            .map(|message| (message.role, message.content))
            .collect::<Vec<_>>();
        let turns = build_outgoing_turns(raw, skip_user_append)?;
        Ok((agent, turns))
    })?;
    let (agent, turns) = prepared;
    let session = agent.hermes_session_id.clone();
    let turn = run_stream(port, agent, turns, session, on_event, cancel, turn_ctx).await?;
    let stopped = turn.stopped;
    if !turn_has_persistable_output(&turn) {
        if !stopped {
            return Err("Hermes returned no assistant content".to_string());
        }
    } else {
        let meta = turn_to_metadata(&turn);
        state.with_store_bypass_lock(|store| {
            store.append_agent_message_with_meta(agent_id, "assistant", &turn.content, &meta)?;
            if turn.prompt_tokens != 0 || turn.completion_tokens != 0 {
                store.add_agent_tokens(agent_id, turn.prompt_tokens, turn.completion_tokens)?;
            }
            Ok(())
        })?;
    }
    state.require_unlocked()?;
    let messages = state.with_store(|store| store.agent_thread(agent_id))?;
    Ok((messages, stopped))
}

async fn run_stream(
    port: Arc<dyn HermesPort>,
    agent: focus_core::AgentSummary,
    turns: Vec<(String, String)>,
    session: Option<String>,
    on_event: Arc<dyn Fn(StreamEvent) + Send + Sync>,
    cancel: crate::hermes::TurnCancel,
    turn_ctx: Option<StreamTurnContext>,
) -> Result<TurnText, String> {
    tauri::async_runtime::spawn_blocking(move || {
        port.stream_turn(
            &agent,
            &turns,
            session.as_deref(),
            on_event,
            cancel,
            turn_ctx,
        )
    })
    .await
    .map_err(|err| err.to_string())?
}

fn maybe_day_divider(
    store: &focus_core::Store,
    thread: &focus_core::ScopedThread,
    midnight: TalkMidnight,
) -> Result<bool, String> {
    if !midnight.opt_in || thread.scope_type != "calendar" {
        return Ok(false);
    }
    let messages = store.scoped_messages(thread.id)?;
    let Some(today) = local_date_label(midnight.now_unix_seconds, midnight.offset_east_seconds)
    else {
        return Ok(false);
    };
    if messages
        .iter()
        .any(|message| message.role == "system" && message.content == today)
    {
        return Ok(false);
    }
    let Some(last) = messages.last() else {
        return Ok(false);
    };
    let Some(anchor) = unix_seconds_from_stamp(&last.created_at) else {
        return Ok(false);
    };
    if !local_midnight_passed(
        anchor,
        midnight.now_unix_seconds,
        midnight.offset_east_seconds,
    ) {
        return Ok(false);
    }
    store.append_scoped_message(thread.id, "system", &today)?;
    Ok(true)
}

/// Local midnight has passed when the civil day at `offset_east_seconds` changes.
/// A shared UTC date is not the test: US evenings and Pacific islands disagree with it.
pub(crate) fn local_midnight_passed(
    anchor_unix_seconds: i64,
    now_unix_seconds: i64,
    offset_east_seconds: i32,
) -> bool {
    if now_unix_seconds <= anchor_unix_seconds {
        return false;
    }
    let Some(anchor_days) = local_unix_days(anchor_unix_seconds, offset_east_seconds) else {
        return false;
    };
    let Some(now_days) = local_unix_days(now_unix_seconds, offset_east_seconds) else {
        return false;
    };
    now_days > anchor_days
}

fn local_date_label(unix_seconds: i64, offset_east_seconds: i32) -> Option<String> {
    let days = local_unix_days(unix_seconds, offset_east_seconds)?;
    let (year, month, day) = civil_from_unix_days(days);
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    Some(format!("{year:04}-{month:02}-{day:02}"))
}

fn local_unix_days(unix_seconds: i64, offset_east_seconds: i32) -> Option<i64> {
    Some(
        unix_seconds
            .checked_add(i64::from(offset_east_seconds))?
            .div_euclid(86_400),
    )
}

fn unix_seconds_from_stamp(stamp: &str) -> Option<i64> {
    let stamp = stamp.trim().strip_suffix('Z')?;
    let (date, time) = stamp.split_once('T')?;
    let mut date_parts = date.split('-');
    let year = date_parts.next()?.parse::<i64>().ok()?;
    let month = date_parts.next()?.parse::<u32>().ok()?;
    let day = date_parts.next()?.parse::<u32>().ok()?;
    if date_parts.next().is_some() {
        return None;
    }
    let mut time_parts = time.split(':');
    let hour = time_parts.next()?.parse::<u32>().ok()?;
    let minute = time_parts.next()?.parse::<u32>().ok()?;
    let second_token = time_parts.next()?;
    if time_parts.next().is_some() || hour > 23 || minute > 59 {
        return None;
    }
    let second = second_token.split('.').next()?.parse::<u32>().ok()?;
    if second > 60 {
        return None;
    }
    let days = unix_days_from_civil(year, month, day)?;
    let midnight = days.checked_mul(86_400)?;
    let clock = i64::from(hour)
        .checked_mul(3_600)?
        .checked_add(i64::from(minute).checked_mul(60)?)?
        .checked_add(i64::from(second))?;
    midnight.checked_add(clock)
}

fn unix_days_from_civil(year: i64, month: u32, day: u32) -> Option<i64> {
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let year = if month <= 2 {
        year.checked_sub(1)?
    } else {
        year
    };
    let era = year.div_euclid(400);
    let yoe = u64::try_from(year.checked_sub(era.checked_mul(400_i64)?)?).ok()?;
    let month_index = if month > 2 { month - 3 } else { month + 9 };
    let doy = (153 * month_index + 2) / 5 + day - 1;
    let doe = yoe
        .checked_mul(365)?
        .checked_add(yoe / 4)?
        .checked_sub(yoe / 100)?
        .checked_add(u64::from(doy))?;
    era.checked_mul(146_097_i64)?
        .checked_add(i64::try_from(doe).ok()?)?
        .checked_sub(719_468)
}

pub(crate) fn unix_now() -> i64 {
    match std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH) {
        Ok(duration) => i64::try_from(duration.as_secs()).unwrap_or(i64::MAX),
        Err(_) => 0,
    }
}

fn fresh_session_id(now_unix_seconds: i64) -> String {
    static TICK: AtomicU64 = AtomicU64::new(1);
    let tick = TICK.fetch_add(1, Ordering::Relaxed);
    format!("desk-{now_unix_seconds:x}-{tick:x}")
}

async fn rotate_scoped_session(
    state: &HostState,
    port: Arc<dyn HermesPort>,
    thread_id: i64,
    now_unix_seconds: i64,
) -> Result<(), String> {
    let agent = state.with_store(|store| {
        let thread = store.scoped_thread(thread_id)?;
        store
            .list_agents()?
            .into_iter()
            .find(|agent| agent.id == thread.agent_id)
            .ok_or_else(|| format!("No agent with id {}", thread.agent_id))
    })?;
    let session_id = fresh_session_id(now_unix_seconds);
    let session_for_call = session_id.clone();
    let joined = tauri::async_runtime::spawn_blocking(move || {
        let (_keep_alive, cancel) = crate::hermes::idle_cancel();
        port.stream_turn(
            &agent,
            &[("user".to_string(), "/new session".to_string())],
            Some(session_for_call.as_str()),
            Arc::new(|_| {}),
            cancel,
            None,
        )
    })
    .await;
    let Ok(Ok(_)) = joined else {
        return Ok(());
    };
    state.with_store(|store| {
        let _saved = store.set_scoped_session(thread_id, &session_id)?;
        Ok(())
    })
}

fn civil_from_unix_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let year = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    let year = if month <= 2 { year + 1 } else { year };
    (year, month, day)
}

pub(crate) async fn agent_chat(
    state: &HostState,
    port: Option<Arc<dyn HermesPort>>,
    agent_id: i64,
    content: String,
) -> Result<Vec<focus_core::AgentMessage>, String> {
    let agent = state.with_store(|store| {
        store
            .list_agents()?
            .into_iter()
            .find(|agent| agent.id == agent_id)
            .ok_or_else(|| format!("No agent with id {agent_id}"))
    })?;
    let port = port.ok_or_else(|| NOT_CONFIGURED.to_string())?;
    let turns = state.with_store(|store| {
        store.append_agent_message(agent_id, "user", &content)?;
        let history = store.agent_thread(agent_id)?;
        Ok(history
            .into_iter()
            .map(|message| (message.role, message.content))
            .collect::<Vec<_>>())
    })?;
    let reply = tauri::async_runtime::spawn_blocking(move || port.chat_with_agent(&agent, &turns))
        .await
        .map_err(|err| err.to_string())??;
    state.with_store(|store| {
        store.append_agent_message(agent_id, "assistant", &reply)?;
        store.agent_thread(agent_id)
    })
}

pub(crate) async fn backfill_missing_models(state: &HostState, port: Arc<dyn HermesPort>) {
    let missing = state
        .with_store(|store| store.agents_missing_model())
        .unwrap_or_default();
    if missing.is_empty() {
        return;
    }
    let discovered =
        tauri::async_runtime::spawn_blocking(move || port.discover_missing_models(&missing)).await;
    if let Ok(models) = discovered
        && !models.is_empty()
    {
        let _ = state.with_store(|store| {
            for (agent_id, model) in &models {
                let _ = store.set_agent_model(*agent_id, model);
            }
            Ok(())
        });
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::path::PathBuf;
    use std::sync::{Arc, Condvar, Mutex};

    use focus_core::AgentSummary;

    use super::*;
    use crate::hermes::{StreamEvent, StreamKind, TurnText};

    struct StreamCall {
        session_id: Option<String>,
        turns: Vec<(String, String)>,
    }

    struct InMemoryHermesAdapter {
        diablo_reply: Mutex<Result<String, String>>,
        diablo_calls: Mutex<Vec<Vec<(String, String)>>>,
        agent_replies: Mutex<HashMap<String, Result<String, String>>>,
        discovered_models: Mutex<Vec<(i64, String)>>,
        discover_calls: Mutex<usize>,
        chat_gate: Mutex<Option<ChatGate>>,
        stream_calls: Mutex<Vec<StreamCall>>,
    }

    impl Default for InMemoryHermesAdapter {
        fn default() -> Self {
            Self {
                diablo_reply: Mutex::new(Ok(String::new())),
                diablo_calls: Mutex::new(Vec::new()),
                agent_replies: Mutex::new(HashMap::new()),
                discovered_models: Mutex::new(Vec::new()),
                discover_calls: Mutex::new(0),
                chat_gate: Mutex::new(None),
                stream_calls: Mutex::new(Vec::new()),
            }
        }
    }

    #[derive(Clone)]
    struct ChatGate {
        entered: Arc<(Mutex<bool>, Condvar)>,
        release: Arc<(Mutex<bool>, Condvar)>,
    }

    impl ChatGate {
        fn new() -> Self {
            Self {
                entered: Arc::new((Mutex::new(false), Condvar::new())),
                release: Arc::new((Mutex::new(false), Condvar::new())),
            }
        }

        fn wait_entered(&self) {
            let (lock, cv) = &*self.entered;
            let mut entered = lock.lock().expect("entered");
            while !*entered {
                entered = cv.wait(entered).expect("entered wait");
            }
        }

        fn release(&self) {
            let (lock, cv) = &*self.release;
            let mut released = lock.lock().expect("release");
            *released = true;
            cv.notify_all();
        }
    }

    impl InMemoryHermesAdapter {
        fn with_diablo_reply(reply: &str) -> Arc<Self> {
            Arc::new(Self {
                diablo_reply: Mutex::new(Ok(reply.to_string())),
                ..Self::default()
            })
        }
    }

    impl HermesPort for InMemoryHermesAdapter {
        fn ask_diablo(
            &self,
            _agent: &AgentSummary,
            turns: &[(String, String)],
        ) -> Result<String, String> {
            self.diablo_calls
                .lock()
                .expect("lock")
                .push(turns.to_vec());
            self.diablo_reply.lock().expect("lock").clone()
        }

        fn chat_with_agent(
            &self,
            agent: &AgentSummary,
            _turns: &[(String, String)],
        ) -> Result<String, String> {
            self.agent_replies
                .lock()
                .expect("lock")
                .get(&agent.name)
                .cloned()
                .unwrap_or_else(|| Ok(format!("Reply from {}", agent.name)))
        }

        fn list_agents(&self, desk_agents: &[AgentSummary]) -> Result<HermesAgentListing, String> {
            Ok(HermesAgentListing {
                desk_agents: desk_agents.to_vec(),
                remote_models: vec!["test-model".to_string()],
                default_api_base: "http://127.0.0.1:8642".to_string(),
            })
        }

        fn send_message(
            &self,
            _desk_agents: &[AgentSummary],
            profile: &str,
            message: &str,
        ) -> Result<String, String> {
            Ok(format!("{profile}: {message}"))
        }

        fn dry_run_capabilities(&self) -> Result<String, String> {
            Ok("HTTP 200".to_string())
        }

        fn discover_missing_models(&self, _missing: &[AgentSummary]) -> Vec<(i64, String)> {
            *self.discover_calls.lock().expect("lock") += 1;
            self.discovered_models.lock().expect("lock").clone()
        }

        fn stream_turn(
            &self,
            agent: &AgentSummary,
            turns: &[(String, String)],
            session_id: Option<&str>,
            on_event: Arc<dyn Fn(StreamEvent) + Send + Sync>,
            cancel: crate::hermes::TurnCancel,
            _turn_ctx: Option<StreamTurnContext>,
        ) -> Result<TurnText, String> {
            self.wait_if_gated();
            if crate::hermes::turn_stopped(&cancel) {
                return Ok(TurnText {
                    stopped: true,
                    ..TurnText::default()
                });
            }
            self.stream_calls.lock().expect("stream").push(StreamCall {
                session_id: session_id.map(ToOwned::to_owned),
                turns: turns.to_vec(),
            });
            let text = self.chat_with_agent(agent, turns)?;
            on_event(StreamEvent::simple(StreamKind::Delta, text.clone()));
            Ok(TurnText {
                content: text,
                ..TurnText::default()
            })
        }
    }

    impl InMemoryHermesAdapter {
        fn wait_if_gated(&self) {
            let gate = self.chat_gate.lock().expect("gate").clone();
            let Some(gate) = gate else {
                return;
            };
            {
                let (lock, cv) = &*gate.entered;
                let mut entered = lock.lock().expect("entered");
                *entered = true;
                cv.notify_all();
            }
            let (lock, cv) = &*gate.release;
            let mut released = lock.lock().expect("release");
            while !*released {
                released = cv.wait(released).expect("release wait");
            }
        }

        fn arm_gate(&self) -> ChatGate {
            let gate = ChatGate::new();
            *self.chat_gate.lock().expect("gate") = Some(gate.clone());
            gate
        }
    }

    fn temp_state(name: &str) -> (PathBuf, HostState) {
        let dir = std::env::temp_dir().join(format!("focus-coord-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("temp dir");
        let state = HostState::open(&dir).expect("host state");
        state
            .with_store(|store| {
                store.insert_agent(
                    "Diablo",
                    "calendar",
                    Some("http://127.0.0.1:8642/v1"),
                    Some(8642),
                    None,
                    Some("diablo"),
                    Some("peers/optiplex.env"),
                )?;
                store.insert_agent(
                    "Frey",
                    "agent",
                    Some("http://127.0.0.1:8642/p/frey/v1"),
                    Some(8642),
                    None,
                    Some("frey"),
                    Some("profiles/frey/.env"),
                )?;
                Ok(())
            })
            .expect("seed fixture agents");
        (dir, state)
    }

    fn seed_diablo_card(state: &HostState) -> i64 {
        state
            .with_store(|store| {
                let board = store.list_boards()?.remove(0);
                let col = store.list_columns(board.id)?.remove(0);
                let card = store.add_board_card(board.id, col.id, "Pay taxes")?;
                store.set_board_card_type(card.id, "advanced")?;
                store.set_board_card_date(card.id, Some("2026-12-10"))?;
                store.set_board_card_diablo_mark(card.id, true)?;
                Ok(card.id)
            })
            .expect("seed card")
    }

    #[test]
    fn confirm_diablo_card_handles_unconfigured_and_happy_path() {
        let (dir, state) = temp_state("confirm-diablo");
        let card_id = seed_diablo_card(&state);

        // Unconfigured Hermes errors without leaving an orphaned user line
        let err = tauri::async_runtime::block_on(confirm_diablo_card(&state, None, card_id))
            .expect_err("unconfigured should fail");
        assert_eq!(err, NOT_CONFIGURED);
        assert!(state
            .with_store(|store| card_scope_lines(store, card_id))
            .expect("lines")
            .is_empty());

        // Happy path persists user + assistant lines
        let adapter = InMemoryHermesAdapter::with_diablo_reply("Added to calendar.");
        let lines = tauri::async_runtime::block_on(confirm_diablo_card(
            &state,
            Some(adapter.clone()),
            card_id,
        ))
        .expect("confirm");
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].role, "user");
        assert_eq!(lines[1].role, "assistant");
        assert_eq!(lines[1].content, "Added to calendar.");
        assert!(state
            .with_store(|store| store.list_card_diablo_lines(card_id))
            .expect("legacy")
            .is_empty());
        let scoped = state
            .with_store(|store| card_scope_lines(store, card_id))
            .expect("scoped");
        assert_eq!(scoped.len(), 2);
        let synced = state
            .with_store(|store| {
                let board = store.list_boards()?.remove(0);
                store
                    .list_board_cards(board.id)?
                    .into_iter()
                    .find(|card| card.id == card_id)
                    .ok_or_else(|| "missing card".to_string())
            })
            .expect("synced card");
        assert!(synced.diablo_marked_at.is_none());
        assert!(state
            .with_store(|store| store.queued_diablo_cards())
            .expect("queue")
            .iter()
            .all(|card| card.id != card_id));

        // Second call early-returns without invoking Hermes again
        let again = tauri::async_runtime::block_on(confirm_diablo_card(
            &state,
            Some(adapter.clone()),
            card_id,
        ))
        .expect("idempotent");
        assert_eq!(again.len(), 2);
        assert_eq!(adapter.diablo_calls.lock().expect("lock").len(), 1);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn confirm_diablo_card_sends_an_update_after_the_date_changes() {
        let (dir, state) = temp_state("confirm-diablo-update");
        let card_id = seed_diablo_card(&state);
        let adapter = InMemoryHermesAdapter::with_diablo_reply("Added to calendar.");
        tauri::async_runtime::block_on(confirm_diablo_card(&state, Some(adapter.clone()), card_id))
            .expect("first");
        state
            .with_store(|store| store.set_board_card_date(card_id, Some("2026-12-20")))
            .expect("date");
        let lines = tauri::async_runtime::block_on(confirm_diablo_card(
            &state,
            Some(adapter.clone()),
            card_id,
        ))
        .expect("update");
        assert_eq!(adapter.diablo_calls.lock().expect("lock").len(), 2);
        let last_user = lines.iter().rev().find(|line| line.role == "user");
        let last_user = last_user.expect("user line");
        assert!(last_user.content.contains("Update the calendar entry."));
        assert!(last_user.content.contains("date: 2026-12-20"));
        assert!(lines.iter().any(|line| line.role == "assistant"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn room_say_rejects_a_second_chain_while_one_is_running() {
        let (dir, state) = temp_state("room-say-lock");
        let state = Arc::new(state);
        let room_id = state
            .with_store(|store| {
                let room = store.create_room("War Room", "Planning")?;
                let agents = store.list_agents()?;
                store.add_room_agent(room.id, agents[0].id)?;
                Ok(room.id)
            })
            .expect("seed room");
        let adapter = Arc::new(InMemoryHermesAdapter::default());
        let gate = adapter.arm_gate();
        let (err, first_outcome) = tauri::async_runtime::block_on(async {
            let gate_wait = gate.clone();
            let waiter = tauri::async_runtime::spawn_blocking(move || gate_wait.wait_entered());
            let state_for_first = Arc::clone(&state);
            let running = share_port(&adapter);
            let first = tauri::async_runtime::spawn(async move {
                room_say(
                    &state_for_first,
                    running,
                    room_id,
                    "Status?".to_string(),
                    None,
                    None,
                    false,
                    Arc::new(|_| {}),
                    crate::hermes::idle_cancel().1,
                    None,
                )
                .await
            });
            waiter.await.expect("wait for the chain to start");
            let err = room_say(
                &state,
                share_port(&adapter),
                room_id,
                "Again".to_string(),
                None,
                None,
                false,
                Arc::new(|_| {}),
                crate::hermes::idle_cancel().1,
                None,
            )
            .await
            .expect_err("locked");
            gate.release();
            let first_outcome = first.await.expect("join").expect("first chain");
            (err, first_outcome)
        });
        assert_eq!(err, "A chain is already running in this room.");
        assert!(first_outcome.error.is_none());
        assert_eq!(first_outcome.messages.len(), 2);
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn share_port(adapter: &Arc<InMemoryHermesAdapter>) -> Arc<dyn HermesPort> {
        adapter.clone()
    }

    fn quiet_say(
        state: &HostState,
        port: Arc<dyn HermesPort>,
        room_id: i64,
        content: &str,
    ) -> Result<RoomSayOutcome, String> {
        tauri::async_runtime::block_on(room_say(
            state,
            port,
            room_id,
            content.to_string(),
            None,
            None,
            false,
            Arc::new(|_| {}),
            crate::hermes::idle_cancel().1,
            None,
        ))
    }

    #[test]
    fn reply_diablo_card_requires_initial_send_and_persists_turns() {
        let (dir, state) = temp_state("reply-diablo");
        let card_id = seed_diablo_card(&state);

        let err = tauri::async_runtime::block_on(reply_diablo_card(
            &state,
            None,
            card_id,
            "Make it 3pm".to_string(),
        ))
        .expect_err("must send first");
        assert_eq!(err, "Send to Diablo first.");

        let adapter = InMemoryHermesAdapter::with_diablo_reply("Confirmed.");
        tauri::async_runtime::block_on(confirm_diablo_card(&state, Some(adapter.clone()), card_id))
            .expect("confirm");
        let lines = tauri::async_runtime::block_on(reply_diablo_card(
            &state,
            Some(adapter.clone()),
            card_id,
            "Make it 3pm".to_string(),
        ))
        .expect("reply");
        assert_eq!(lines.len(), 4);
        assert_eq!(lines[2].content, "Make it 3pm");
        assert_eq!(lines[3].content, "Confirmed.");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn room_say_fans_out_sequentially_with_error_fallback() {
        let (dir, state) = temp_state("room-say");
        let (room_id, a1_name, a2_name) = state
            .with_store(|store| {
                let room = store.create_room("War Room", "Planning")?;
                let agents = store.list_agents()?;
                store.add_room_agent(room.id, agents[0].id)?;
                store.add_room_agent(room.id, agents[1].id)?;
                Ok((room.id, agents[0].name.clone(), agents[1].name.clone()))
            })
            .expect("seed room");

        let adapter = Arc::new(InMemoryHermesAdapter::default());
        adapter
            .agent_replies
            .lock()
            .expect("lock")
            .insert(a2_name.clone(), Err("connection refused".to_string()));

        let (a2_id, _) = state
            .with_store(|store| {
                let ids = store.room_agent_ids(room_id)?;
                let agents = store.list_agents()?;
                let id = ids
                    .into_iter()
                    .find(|id| agents.iter().any(|agent| agent.id == *id && agent.name == a2_name))
                    .ok_or_else(|| "missing agent".to_string())?;
                Ok((id, ()))
            })
            .expect("agent id");
        let outcome = quiet_say(&state, adapter, room_id, "Status?").expect("room say");
        assert_eq!(outcome.failed_agent_id, Some(a2_id));
        assert!(outcome
            .error
            .as_deref()
            .is_some_and(|err| err.contains("connection refused")));
        assert!(!outcome.stopped);
        assert_eq!(outcome.messages.len(), 2);
        assert_eq!(outcome.messages[0].role, "user");
        assert_eq!(outcome.messages[1].speaker, a1_name);
        assert_eq!(
            outcome.messages[1].content,
            format!("Reply from {a1_name}")
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn agent_chat_validates_agent_and_avoids_orphans_when_unconfigured() {
        let (dir, state) = temp_state("agent-chat");

        let missing = tauri::async_runtime::block_on(agent_chat(
            &state,
            None,
            -999,
            "Hello".to_string(),
        ))
        .expect_err("missing agent");
        assert_eq!(missing, "No agent with id -999");

        let agent_id = state
            .with_store(|s| Ok(s.list_agents()?[0].id))
            .expect("agent");
        let unconf = tauri::async_runtime::block_on(agent_chat(
            &state,
            None,
            agent_id,
            "Hello".to_string(),
        ))
        .expect_err("unconfigured");
        assert_eq!(unconf, NOT_CONFIGURED);
        assert!(state
            .with_store(|s| s.agent_thread(agent_id))
            .expect("thread")
            .is_empty());

        let adapter = Arc::new(InMemoryHermesAdapter::default());
        let thread = tauri::async_runtime::block_on(agent_chat(
            &state,
            Some(adapter),
            agent_id,
            "Hello".to_string(),
        ))
        .expect("chat");
        assert_eq!(thread.len(), 2);
        assert_eq!(thread[0].content, "Hello");
        assert_eq!(thread[1].role, "assistant");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reset_diablo_session_sends_new_session_command() {
        let (dir, state) = temp_state("reset-diablo");
        let adapter = InMemoryHermesAdapter::with_diablo_reply("Fresh session.");
        let reply =
            tauri::async_runtime::block_on(reset_diablo_session(&state, adapter.clone()))
                .expect("reset");
        assert_eq!(reply, "Fresh session.");
        let calls = adapter.diablo_calls.lock().expect("lock");
        assert_eq!(calls.len(), 1);
        assert_eq!(
            calls[0],
            vec![("user".to_string(), "/new session".to_string())]
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn backfill_missing_models_persists_and_short_circuits() {
        let (dir, state) = temp_state("backfill");
        let missing = state
            .with_store(|s| s.agents_missing_model())
            .expect("missing");
        assert!(!missing.is_empty());
        let expected: Vec<(i64, String)> = missing
            .iter()
            .map(|a| (a.id, format!("model-{}", a.id)))
            .collect();

        let adapter = Arc::new(InMemoryHermesAdapter::default());
        *adapter.discovered_models.lock().expect("lock") = expected;

        tauri::async_runtime::block_on(backfill_missing_models(&state, adapter.clone()));
        assert_eq!(*adapter.discover_calls.lock().expect("lock"), 1);
        assert!(state
            .with_store(|s| s.agents_missing_model())
            .expect("none left")
            .is_empty());

        // Second call short-circuits without calling discover_missing_models again
        tauri::async_runtime::block_on(backfill_missing_models(&state, adapter.clone()));
        assert_eq!(*adapter.discover_calls.lock().expect("lock"), 1);

        let _ = std::fs::remove_dir_all(&dir);
    }

    fn diablo_id(state: &HostState) -> i64 {
        state
            .with_store(|store| {
                store
                    .list_agents()?
                    .into_iter()
                    .find(|agent| agent.name == "Diablo")
                    .map(|agent| agent.id)
                    .ok_or_else(|| "Diablo is not seeded".to_string())
            })
            .expect("diablo")
    }

    fn earlier_line(state: &HostState, scope: &str, scope_id: &str) -> (i64, i64) {
        let agent_id = diablo_id(state);
        state
            .with_store(|store| {
                let thread = store.open_scoped_thread(scope, scope_id, agent_id)?;
                store.append_scoped_message(thread.id, "user", "Earlier")?;
                let stamp = store
                    .scoped_messages(thread.id)?
                    .last()
                    .map(|message| message.created_at.clone())
                    .ok_or_else(|| "missing line".to_string())?;
                let anchor = unix_seconds_from_stamp(&stamp).ok_or_else(|| stamp)?;
                Ok((thread.id, anchor))
            })
            .expect("earlier line")
    }

    fn next_local_day(anchor: i64, opt_in: bool) -> TalkMidnight {
        TalkMidnight {
            opt_in,
            now_unix_seconds: anchor.saturating_add(90_000),
            offset_east_seconds: 0,
        }
    }

    fn scoped_lines(state: &HostState, thread_id: i64) -> Vec<focus_core::ScopedMessage> {
        state
            .with_store(|store| store.scoped_messages(thread_id))
            .expect("lines")
    }

    fn scoped_session(state: &HostState, thread_id: i64) -> Option<String> {
        state
            .with_store(|store| Ok(store.scoped_thread(thread_id)?.hermes_session_id))
            .expect("session")
    }

    #[test]
    fn known_civil_days_match_the_unix_epoch_and_december_2026() {
        assert_eq!(unix_days_from_civil(1970, 1, 1), Some(0));
        assert_eq!(unix_days_from_civil(2026, 12, 8), Some(20_795));
        assert_eq!(civil_from_unix_days(0), (1970, 1, 1));
        assert_eq!(civil_from_unix_days(20_795), (2026, 12, 8));
        assert_eq!(
            unix_seconds_from_stamp("2026-12-08T03:30:00.000Z"),
            Some(1_796_700_600)
        );
        assert_eq!(unix_seconds_from_stamp("not-a-time"), None);
    }

    #[test]
    fn local_midnight_passes_when_the_utc_date_stays_the_same() {
        let anchor: i64 = 1_796_700_600;
        let now: i64 = 1_796_709_600;
        let central = -21_600;
        assert_eq!(anchor.div_euclid(86_400), now.div_euclid(86_400));
        assert!(local_midnight_passed(anchor, now, central));
        assert_eq!(
            local_date_label(anchor, central).as_deref(),
            Some("2026-12-07")
        );
        assert_eq!(local_date_label(now, central).as_deref(), Some("2026-12-08"));
    }

    #[test]
    fn local_midnight_does_not_pass_when_only_the_utc_date_changes() {
        let anchor: i64 = 1_796_673_600;
        let now: i64 = 1_796_695_200;
        let line_islands = 50_400;
        assert_ne!(anchor.div_euclid(86_400), now.div_euclid(86_400));
        assert!(!local_midnight_passed(anchor, now, line_islands));
        assert_eq!(
            local_date_label(anchor, line_islands).as_deref(),
            Some("2026-12-08")
        );
        assert_eq!(
            local_date_label(now, line_islands).as_deref(),
            Some("2026-12-08")
        );
    }

    #[test]
    fn local_midnight_waits_until_the_local_day_and_ignores_a_backward_clock() {
        let anchor = 1_796_700_600;
        let central = -21_600;
        assert!(!local_midnight_passed(anchor, 1_796_709_599, central));
        assert!(local_midnight_passed(anchor, 1_796_709_600, central));
        assert!(!local_midnight_passed(1_796_709_600, anchor, central));
        assert!(local_midnight_passed(1_796_655_600, 1_796_742_000, 0));
    }

    #[test]
    fn day_divider_stays_out_when_midnight_reset_is_off() {
        let (dir, state) = temp_state("midnight-off");
        let (thread_id, anchor) = earlier_line(&state, "calendar", "global");
        let messages = tauri::async_runtime::block_on(settle_talk_midnight(
            &state,
            None,
            thread_id,
            next_local_day(anchor, false),
        ))
        .expect("settle");
        assert_eq!(messages.len(), 1);
        assert!(messages.iter().all(|message| message.role != "system"));
        assert_eq!(scoped_session(&state, thread_id), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn day_divider_is_kept_and_the_session_stays_when_hermes_is_offline() {
        let (dir, state) = temp_state("midnight-offline");
        let (thread_id, anchor) = earlier_line(&state, "calendar", "global");
        let messages = tauri::async_runtime::block_on(settle_talk_midnight(
            &state,
            None,
            thread_id,
            next_local_day(anchor, true),
        ))
        .expect("settle");
        let again = tauri::async_runtime::block_on(settle_talk_midnight(
            &state,
            None,
            thread_id,
            next_local_day(anchor, true),
        ))
        .expect("again");
        assert_eq!(messages.len(), 2);
        assert_eq!(again.len(), 2);
        assert_eq!(messages[1].role, "system");
        let anchor_day: String = messages[0].created_at.chars().take(10).collect();
        assert_eq!(anchor_day.len(), 10);
        assert_ne!(messages[1].content, anchor_day);
        assert_eq!(messages[1].content.len(), 10);
        assert!(messages.iter().all(|message| message.content != "/new session"));
        assert_eq!(scoped_session(&state, thread_id), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn day_divider_rotates_the_hermes_session_when_a_port_is_available() {
        let (dir, state) = temp_state("midnight-online");
        let (thread_id, anchor) = earlier_line(&state, "calendar", "global");
        let adapter = Arc::new(InMemoryHermesAdapter::default());
        let messages = tauri::async_runtime::block_on(settle_talk_midnight(
            &state,
            Some(adapter.clone()),
            thread_id,
            next_local_day(anchor, true),
        ))
        .expect("settle");
        assert_eq!(messages.len(), 2);
        assert_eq!(messages[1].role, "system");
        assert!(messages.iter().all(|message| message.content != "/new session"));
        let session = scoped_session(&state, thread_id).expect("rotated");
        assert!(session.starts_with("desk-"));
        let calls = adapter.stream_calls.lock().expect("calls");
        assert_eq!(calls.len(), 1);
        assert_eq!(
            calls[0].turns,
            vec![("user".to_string(), "/new session".to_string())]
        );
        assert_eq!(calls[0].session_id.as_deref(), Some(session.as_str()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn day_divider_keeps_the_old_session_when_rotation_fails() {
        let (dir, state) = temp_state("midnight-rotate-fail");
        let (thread_id, anchor) = earlier_line(&state, "calendar", "global");
        let adapter = Arc::new(InMemoryHermesAdapter::default());
        adapter.agent_replies.lock().expect("replies").insert(
            "Diablo".to_string(),
            Err("Hermes is down".to_string()),
        );
        let messages = tauri::async_runtime::block_on(settle_talk_midnight(
            &state,
            Some(adapter.clone()),
            thread_id,
            next_local_day(anchor, true),
        ))
        .expect("settle");
        assert_eq!(messages.len(), 2);
        assert_eq!(messages[1].role, "system");
        assert_eq!(scoped_session(&state, thread_id), None);
        assert_eq!(adapter.stream_calls.lock().expect("calls").len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn day_divider_ignores_other_scopes_and_an_empty_calendar_thread() {
        let (dir, state) = temp_state("midnight-scope");
        let (home_id, anchor) = earlier_line(&state, "home", "global");
        let home = tauri::async_runtime::block_on(settle_talk_midnight(
            &state,
            None,
            home_id,
            next_local_day(anchor, true),
        ))
        .expect("home");
        assert_eq!(home.len(), 1);
        let agent_id = diablo_id(&state);
        let empty_id = state
            .with_store(|store| Ok(store.open_scoped_thread("calendar", "global", agent_id)?.id))
            .expect("empty");
        let empty = tauri::async_runtime::block_on(settle_talk_midnight(
            &state,
            None,
            empty_id,
            next_local_day(anchor, true),
        ))
        .expect("empty settle");
        assert!(empty.is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn scoped_send_after_local_midnight_uses_the_rotated_session() {
        let (dir, state) = temp_state("midnight-send");
        let (thread_id, anchor) = earlier_line(&state, "calendar", "global");
        let adapter = Arc::new(InMemoryHermesAdapter::default());
        let (_sender, cancel) = crate::hermes::idle_cancel();
        let (messages, _stopped) = tauri::async_runtime::block_on(stream_scoped_turn(
            &state,
            Some(adapter.clone()),
            thread_id,
            "Hello today".to_string(),
            false,
            Arc::new(|_| {}),
            cancel,
            next_local_day(anchor, true),
            None,
        ))
        .expect("send");
        let roles: Vec<_> = messages.iter().map(|message| message.role.as_str()).collect();
        assert_eq!(roles, ["user", "system", "user", "assistant"]);
        assert_eq!(messages[2].content, "Hello today");
        assert!(messages.iter().all(|message| message.content != "/new session"));
        let session = scoped_session(&state, thread_id).expect("rotated");
        let calls = adapter.stream_calls.lock().expect("calls");
        assert_eq!(calls.len(), 2);
        assert_eq!(calls[0].turns[0].1, "/new session");
        assert_eq!(calls[0].session_id.as_deref(), Some(session.as_str()));
        assert_eq!(calls[1].session_id.as_deref(), Some(session.as_str()));
        assert!(calls[1].turns.iter().any(|(_, text)| text == "Hello today"));
        assert!(calls[1].turns.iter().all(|(_, text)| text != "/new session"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn scoped_send_when_offline_keeps_the_divider_and_drops_the_unsent_line() {
        let (dir, state) = temp_state("midnight-send-offline");
        let (thread_id, anchor) = earlier_line(&state, "calendar", "global");
        let (_sender, cancel) = crate::hermes::idle_cancel();
        let err = tauri::async_runtime::block_on(stream_scoped_turn(
            &state,
            None,
            thread_id,
            "Still here".to_string(),
            false,
            Arc::new(|_| {}),
            cancel,
            next_local_day(anchor, true),
            None,
        ))
        .expect_err("offline");
        assert_eq!(err, NOT_CONFIGURED);
        let messages = scoped_lines(&state, thread_id);
        assert_eq!(messages.len(), 2);
        assert_eq!(messages[1].role, "system");
        assert!(messages.iter().all(|message| message.content != "Still here"));
        assert_eq!(scoped_session(&state, thread_id), None);

        let (thread_off, anchor_off) = earlier_line(&state, "calendar", "opt-out");
        let (_sender, cancel_off) = crate::hermes::idle_cancel();
        let off = tauri::async_runtime::block_on(stream_scoped_turn(
            &state,
            None,
            thread_off,
            "No divider".to_string(),
            false,
            Arc::new(|_| {}),
            cancel_off,
            next_local_day(anchor_off, false),
            None,
        ))
        .expect_err("opt out");
        assert_eq!(off, NOT_CONFIGURED);
        assert_eq!(scoped_lines(&state, thread_off).len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn phase5_retry_strips_trailing_assistant_and_filters_empty_stopped_rows() {
        let turns = build_outgoing_turns(
            vec![
                ("user".to_string(), "First question".to_string()),
                ("assistant".to_string(), "".to_string()), // stopped thinking-only row
                ("assistant".to_string(), "First answer".to_string()),
                ("user".to_string(), "Second question".to_string()),
                ("assistant".to_string(), "Bad answer".to_string()),
            ],
            true,
        )
        .expect("retry turns");
        assert_eq!(
            turns,
            vec![
                ("user".to_string(), "First question".to_string()),
                ("assistant".to_string(), "First answer".to_string()),
                ("user".to_string(), "Second question".to_string()),
            ]
        );
        assert!(build_outgoing_turns(vec![], true).is_err());
    }

    #[test]
    fn phase5_room_say_rebinds_active_run_and_emits_speaker_events() {
        let (dir, state) = temp_state("phase5-room-rebind");
        let (room_id, a1_id, a2_id) = state
            .with_store(|store| {
                let a1 = store.insert_agent(
                    "Zero-Two",
                    "lead",
                    Some("http://127.0.0.1:8642/v1"),
                    Some(8642),
                    None,
                    None,
                    None,
                )?;
                let a2 = store.insert_agent(
                    "Rimuru",
                    "ops",
                    Some("http://127.0.0.1:8642/p/rimuru/v1"),
                    Some(8642),
                    None,
                    Some("rimuru"),
                    None,
                )?;
                let room = store.create_room("War Room", "Two seats")?;
                store.add_room_agent(room.id, a1.id)?;
                store.add_room_agent(room.id, a2.id)?;
                Ok((room.id, a1.id, a2.id))
            })
            .expect("seed room");
        assert_ne!(a1_id, a2_id);

        let adapter = Arc::new(InMemoryHermesAdapter::default());
        let registry = state.active_runs();
        let (_guard, cancel, wakeup) = registry
            .begin_turn(
                "turn-room-1",
                &format!("room:{room_id}"),
                0,
                String::new(),
                String::new(),
                None,
                None,
            )
            .expect("begin turn");
        let seen_events = Arc::new(std::sync::Mutex::new(Vec::new()));
        let sink = Arc::clone(&seen_events);
        let outcome = tauri::async_runtime::block_on(room_say(
            &state,
            share_port(&adapter),
            room_id,
            "Deploy check".to_string(),
            None,
            None,
            false,
            Arc::new(move |ev| {
                sink.lock().expect("sink").push((ev.kind, ev.agent_name));
            }),
            cancel,
            Some(StreamTurnContext {
                turn_id: "turn-room-1".to_string(),
                registry: Arc::clone(&registry),
                approval_wakeup: wakeup,
            }),
        ))
        .expect("room_say");
        assert!(outcome.error.is_none());
        assert_eq!(outcome.messages.len(), 3);
        let evs = seen_events.lock().expect("evs");
        assert!(evs
            .iter()
            .any(|(k, n)| *k == StreamKind::SpeakerStart && n.as_deref() == Some("Zero-Two")));
        assert!(evs
            .iter()
            .any(|(k, n)| *k == StreamKind::StepDone && n.as_deref() == Some("Zero-Two")));
        assert!(evs
            .iter()
            .any(|(k, n)| *k == StreamKind::SpeakerStart && n.as_deref() == Some("Rimuru")));
        assert!(evs
            .iter()
            .any(|(k, n)| *k == StreamKind::StepDone && n.as_deref() == Some("Rimuru")));
        // Final bound agent context should reflect the second speaker.
        let (final_agent, final_ep) = registry
            .agent_context("turn-room-1")
            .expect("active meta");
        assert_eq!(final_agent, "Rimuru");
        assert_eq!(final_ep, "http://127.0.0.1:8642/p/rimuru/v1");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
