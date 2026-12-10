//! Non-streaming Hermes coordinator helpers (Diablo card sync, legacy commands, and model backfill).
//! Streaming turn execution lives in `crate::turn_engine`.

use std::sync::Arc;

use crate::HostState;
use crate::hermes::{HermesAgentListing, HermesGateway};
pub(crate) use crate::turn_engine::{TalkMidnight, settle_talk_midnight, unix_now};

const NOT_CONFIGURED: &str = "Hermes client not configured";

pub(crate) async fn ask_diablo(
    state: &HostState,
    gateway: Arc<dyn HermesGateway>,
    turns: Vec<(String, String)>,
) -> Result<String, String> {
    let agent = state.with_store(stored_diablo)?;
    gateway.ask_diablo(&agent, &turns).await
}

pub(crate) async fn reset_diablo_session(
    state: &HostState,
    gateway: Arc<dyn HermesGateway>,
) -> Result<String, String> {
    ask_diablo(
        state,
        gateway,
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

pub(crate) async fn dry_run(gateway: Arc<dyn HermesGateway>) -> Result<String, String> {
    gateway.dry_run_capabilities().await
}

pub(crate) async fn list_agents(
    state: &HostState,
    gateway: Arc<dyn HermesGateway>,
) -> Result<HermesAgentListing, String> {
    let desk = state.with_store(|store| store.list_agents())?;
    gateway.list_agents(&desk).await
}

pub(crate) async fn send_message(
    state: &HostState,
    gateway: Arc<dyn HermesGateway>,
    profile: String,
    message: String,
) -> Result<String, String> {
    let desk = state.with_store(|store| store.list_agents())?;
    gateway.send_message(&desk, &profile, &message).await
}

pub(crate) async fn confirm_diablo_card(
    state: &HostState,
    gateway: Option<Arc<dyn HermesGateway>>,
    id: i64,
) -> Result<Vec<focus_core::CardDiabloLine>, String> {
    let plan = state.with_store(|store| diablo_plan(store, id))?;
    let message = match plan {
        DiabloPlan::Ready(lines) => return Ok(lines),
        DiabloPlan::Send(message) => message,
    };
    let gateway = gateway.ok_or_else(|| NOT_CONFIGURED.to_string())?;
    let (agent, history) = state.with_store(|store| {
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
    let reply = gateway.ask_diablo(&agent, &history).await?;
    state.with_store(|store| {
        append_card_scope(store, id, "assistant", &reply)?;
        store.record_diablo_sync(id)?;
        card_scope_lines(store, id)
    })
}

pub(crate) async fn reply_diablo_card(
    state: &HostState,
    gateway: Option<Arc<dyn HermesGateway>>,
    id: i64,
    text: String,
) -> Result<Vec<focus_core::CardDiabloLine>, String> {
    let has_lines = state.with_store(|store| Ok(!card_scope_lines(store, id)?.is_empty()))?;
    if !has_lines {
        return Err("Send to Diablo first.".to_string());
    }
    let gateway = gateway.ok_or_else(|| NOT_CONFIGURED.to_string())?;
    let (agent, history) = state.with_store(|store| {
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
    let reply = gateway.ask_diablo(&agent, &history).await?;
    state.with_store(|store| {
        append_card_scope(store, id, "assistant", &reply)?;
        card_scope_lines(store, id)
    })
}

enum DiabloPlan {
    Ready(Vec<focus_core::CardDiabloLine>),
    Send(String),
}

fn diablo_plan(store: &focus_core::Store, id: i64) -> Result<DiabloPlan, String> {
    let lines = card_scope_lines(store, id)?;
    if lines.is_empty() {
        let message = store.diablo_calendar_request(id)?;
        return Ok(DiabloPlan::Send(message));
    }
    let card = store.board_card(id)?;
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

pub(crate) async fn agent_chat(
    state: &HostState,
    gateway: Option<Arc<dyn HermesGateway>>,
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
    let gateway = gateway.ok_or_else(|| NOT_CONFIGURED.to_string())?;
    let turns = state.with_store(|store| {
        store.append_agent_message(agent_id, "user", &content)?;
        let history = store.agent_thread(agent_id)?;
        Ok(history
            .into_iter()
            .map(|message| (message.role, message.content))
            .collect::<Vec<_>>())
    })?;
    let reply = gateway.chat_with_agent(&agent, &turns).await?;
    state.with_store(|store| {
        store.append_agent_message(agent_id, "assistant", &reply)?;
        store.agent_thread(agent_id)
    })
}

pub(crate) async fn backfill_missing_models(state: &HostState, gateway: Arc<dyn HermesGateway>) {
    let missing = state
        .with_store(|store| store.agents_missing_model())
        .unwrap_or_default();
    if missing.is_empty() {
        return;
    }
    let models = gateway.discover_missing_models(&missing).await;
    if !models.is_empty() {
        let _ = state.with_store(|store| {
            for (agent_id, model) in &models {
                let _ = store.set_agent_model(*agent_id, model);
            }
            Ok(())
        });
    }
}
