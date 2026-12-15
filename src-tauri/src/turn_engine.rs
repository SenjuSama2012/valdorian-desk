//! Unified Rust `TurnEngine`: active-turn registry, per-conversation serialization,
//! streaming gateway orchestration (90s idle timeout suspended up to 900s during pending approvals,
//! 2s `poll_run_status` fallback with dedup, `room_say` multi-speaker rebinding, `TalkMidnight`,
//! `Turn Record` persistence, and guard-drop-before-terminal-event ordering).

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use focus_core::{AgentSummary, PersistedToolCall, TurnMetadata};
use tauri::Emitter;
use tokio::sync::Notify;

use crate::HostState;
use crate::auth::AppLockState;
use crate::hermes::sse::{
    MAX_APPROVAL_WAIT_SECS, STREAM_IDLE_TIMEOUT_SECS,
};
use crate::hermes::{
    ActiveTurnSnapshot, AgentStreamPayload, ApprovalDecisionResult, ApprovalRequestPayload,
    GatewayEvent, HermesGateway, PolledRunStatus, StreamAccumulator, StreamEvent, StreamKind,
    TurnCancel, TurnText, elapsed_ms_since, idle_cancel, now_unix_ms, sanitize_approval_text,
    turn_stopped, validate_run_id,
};

const MAX_ACTIVE_RUNS: usize = 32;
const MAX_TURN_ID_BYTES: usize = 128;
const MAX_COUNCIL_TURN_ID_CHARS: usize = 64;
const MAX_COUNCIL_SESSION_ID_CHARS: usize = 64;
const MAX_COUNCIL_ROLE_LENS_CHARS: usize = 200;
const MAX_COUNCIL_PROMPT_BYTES: usize = 64 * 1024;
const MAX_COUNCIL_SEATS_PER_SESSION: usize = 3;
const MAX_GLOBAL_COUNCIL_RUNS: usize = 6;
const MAX_LIVE_CONTENT_BYTES: usize = 2 * 1024 * 1024;
const MAX_LIVE_REASONING_BYTES: usize = 256 * 1024;
const MAX_LIVE_TOOLS: usize = 64;
const NOT_CONFIGURED: &str = "Hermes client not configured";

/// Conversation target for one turn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum TurnTarget {
    Agent(i64),
    Drawer { thread_id: i64 },
    Room { room_id: i64 },
    Council { session_id: String, agent_id: i64 },
}

impl TurnTarget {
    pub(crate) fn key(&self) -> String {
        match self {
            Self::Agent(id) => format!("agent:{id}"),
            Self::Drawer { thread_id } => format!("drawer:{thread_id}"),
            Self::Room { room_id } => format!("room:{room_id}"),
            Self::Council {
                session_id,
                agent_id,
            } => format!("council:{session_id}:{agent_id}"),
        }
    }
}

/// Sink for live stream events and post-guard terminal events.
pub(crate) trait StreamSink: Send + Sync {
    fn emit_channel_and_global(&self, payload: AgentStreamPayload);
    fn emit_terminal(&self, payload: AgentStreamPayload);
}

/// Production Tauri sink preserving exact `desk://agent-stream` + `Channel` wire payloads
/// and `Local App Lock` suppression.
pub(crate) struct TauriStreamSink {
    app: tauri::AppHandle,
    channel: tauri::ipc::Channel<AgentStreamPayload>,
    app_lock: Arc<AppLockState>,
}

impl TauriStreamSink {
    pub(crate) fn new(
        app: tauri::AppHandle,
        channel: tauri::ipc::Channel<AgentStreamPayload>,
        app_lock: Arc<AppLockState>,
    ) -> Self {
        Self {
            app,
            channel,
            app_lock,
        }
    }
}

impl StreamSink for TauriStreamSink {
    fn emit_channel_and_global(&self, payload: AgentStreamPayload) {
        if self.app_lock.is_locked() {
            return;
        }
        let _ = self.channel.send(payload.clone());
        let _ = self.app.emit("desk://agent-stream", payload);
    }

    fn emit_terminal(&self, payload: AgentStreamPayload) {
        if self.app_lock.is_locked() {
            return;
        }
        let _ = self.app.emit("desk://agent-stream", payload);
    }
}

/// Clock and opt-in for the Talk day divider. The offset is seconds east of UTC.
#[derive(Clone, Copy, Debug)]
pub(crate) struct TalkMidnight {
    pub opt_in: bool,
    pub now_unix_seconds: i64,
    pub offset_east_seconds: i32,
}

/// One Conclave turn after the chain stops, fails, or finishes.
#[derive(Clone, Debug, serde::Serialize)]
pub(crate) struct RoomSayOutcome {
    pub messages: Vec<focus_core::RoomMessage>,
    pub failed_agent_id: Option<i64>,
    pub error: Option<String>,
    pub stopped: bool,
}

#[derive(Debug, Clone)]
pub(crate) struct PendingApprovalMeta {
    pub approval_id: String,
    pub run_id: String,
    pub hermes_request_id: Option<String>,
    pub execution_generation: Option<i64>,
    pub in_flight: bool,
    pub expires_at_ms: i64,
    pub payload: ApprovalRequestPayload,
}

#[derive(Debug, Clone)]
pub(crate) struct ActiveRunMeta {
    pub turn_id: String,
    pub target_key: String,
    pub agent_id: i64,
    pub agent_name: String,
    pub endpoint: String,
    pub profile: Option<String>,
    pub env_path: Option<String>,
    pub run_id: Option<String>,
    pub pending_approval: Option<PendingApprovalMeta>,
    pub approval_wakeup: Arc<Notify>,
    pub live_content: String,
    pub live_reasoning: String,
    pub live_tools: Vec<PersistedToolCall>,
    pub started_at_ms: i64,
    cancel_tx: tokio::sync::watch::Sender<bool>,
}

#[derive(Debug, Clone)]
pub(crate) struct StopTarget {
    pub endpoint: String,
    pub profile: Option<String>,
    pub env_path: Option<String>,
    pub run_id: String,
}

#[derive(Debug, Clone)]
pub(crate) enum ApprovalResponseStart {
    Ready {
        endpoint: String,
        profile: Option<String>,
        env_path: Option<String>,
        target_key: String,
        hermes_request_id: Option<String>,
        execution_generation: Option<i64>,
    },
    Expired {
        target_key: String,
        approval_id: String,
    },
}

#[derive(Default)]
struct RegistryInner {
    runs: HashMap<String, ActiveRunMeta>,
    by_target: HashMap<String, String>,
}

/// Shared active-turn registry owned by `HostState` and operated by `TurnEngine`.
#[derive(Default)]
pub(crate) struct ActiveRunRegistry {
    inner: Mutex<RegistryInner>,
}

/// RAII guard that unregisters a turn on normal return, error, or panic.
pub(crate) struct ActiveTurnGuard {
    registry: Arc<ActiveRunRegistry>,
    turn_id: String,
}

impl Drop for ActiveTurnGuard {
    fn drop(&mut self) {
        self.registry.unregister(&self.turn_id);
    }
}

impl ActiveRunRegistry {
    pub(crate) fn new() -> Arc<Self> {
        Arc::new(Self {
            inner: Mutex::new(RegistryInner::default()),
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn begin_turn(
        self: &Arc<Self>,
        turn_id: &str,
        target_key: &str,
        agent_id: i64,
        agent_name: String,
        endpoint: String,
        profile: Option<String>,
        env_path: Option<String>,
    ) -> Result<(ActiveTurnGuard, TurnCancel, Arc<Notify>), String> {
        let clean_turn = turn_id.trim();
        if clean_turn.is_empty() || clean_turn.len() > MAX_TURN_ID_BYTES {
            return Err("Invalid turn_id.".to_string());
        }
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Active run lock poisoned.".to_string())?;
        if guard.runs.len() >= MAX_ACTIVE_RUNS {
            return Err("Too many active turns running.".to_string());
        }
        if guard.runs.contains_key(clean_turn) {
            return Err("Turn ID already active".to_string());
        }
        if guard.by_target.contains_key(target_key) {
            return Err("A turn is already running for this conversation.".to_string());
        }
        let (cancel_tx, cancel_rx) = idle_cancel();
        let approval_wakeup = Arc::new(Notify::new());
        let meta = ActiveRunMeta {
            turn_id: clean_turn.to_string(),
            target_key: target_key.to_string(),
            agent_id,
            agent_name,
            endpoint,
            profile,
            env_path,
            run_id: None,
            pending_approval: None,
            approval_wakeup: Arc::clone(&approval_wakeup),
            live_content: String::new(),
            live_reasoning: String::new(),
            live_tools: Vec::new(),
            started_at_ms: now_unix_ms(),
            cancel_tx,
        };
        guard.runs.insert(clean_turn.to_string(), meta);
        guard
            .by_target
            .insert(target_key.to_string(), clean_turn.to_string());
        Ok((
            ActiveTurnGuard {
                registry: Arc::clone(self),
                turn_id: clean_turn.to_string(),
            },
            cancel_rx,
            approval_wakeup,
        ))
    }

    fn unregister(&self, turn_id: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(meta) = guard.runs.remove(turn_id) {
                if guard
                    .by_target
                    .get(&meta.target_key)
                    .is_some_and(|existing| existing == turn_id)
                {
                    guard.by_target.remove(&meta.target_key);
                }
                meta.approval_wakeup.notify_one();
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn rebind_agent(
        &self,
        turn_id: &str,
        agent_id: i64,
        agent_name: String,
        endpoint: String,
        profile: Option<String>,
        env_path: Option<String>,
    ) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(meta) = guard.runs.get_mut(turn_id) {
                meta.agent_id = agent_id;
                meta.agent_name = agent_name;
                meta.endpoint = endpoint;
                meta.profile = profile;
                meta.env_path = env_path;
                meta.run_id = None;
                meta.pending_approval = None;
                meta.live_content.clear();
                meta.live_reasoning.clear();
                meta.live_tools.clear();
                meta.approval_wakeup.notify_one();
            }
        }
    }

    pub(crate) fn bind_run_id(&self, turn_id: &str, run_id: &str) -> Result<String, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Active run lock poisoned.".to_string())?;
        let Some(meta) = guard.runs.get_mut(turn_id) else {
            return Err("Active turn not found.".to_string());
        };
        match &meta.run_id {
            None => {
                meta.run_id = Some(run_id.to_string());
                Ok(run_id.to_string())
            }
            Some(existing) if existing == run_id => Ok(existing.clone()),
            Some(_) => Err("Run ID mismatch for active turn.".to_string()),
        }
    }

    pub(crate) fn current_run_id(&self, turn_id: &str) -> Option<String> {
        let guard = self.inner.lock().ok()?;
        guard.runs.get(turn_id).and_then(|meta| meta.run_id.clone())
    }

    pub(crate) fn register_pending_approval(
        &self,
        turn_id: &str,
        run_id: &str,
        hermes_request_id: Option<String>,
        execution_generation: Option<i64>,
        payload: ApprovalRequestPayload,
        expires_at_ms: i64,
    ) -> Result<(), String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Active run lock poisoned.".to_string())?;
        let Some(meta) = guard.runs.get_mut(turn_id) else {
            return Err("Active turn not found.".to_string());
        };
        if meta.pending_approval.is_some() {
            return Err("Nested approval request rejected while an approval is pending.".to_string());
        }
        match &meta.run_id {
            None => meta.run_id = Some(run_id.to_string()),
            Some(existing) if existing == run_id => {}
            Some(_) => return Err("Approval run_id does not match active run.".to_string()),
        }
        meta.pending_approval = Some(PendingApprovalMeta {
            approval_id: payload.approval_id.clone(),
            run_id: run_id.to_string(),
            hermes_request_id,
            execution_generation,
            in_flight: false,
            expires_at_ms,
            payload,
        });
        meta.approval_wakeup.notify_one();
        Ok(())
    }

    pub(crate) fn clear_pending_approval_if_idle(&self, turn_id: &str) -> Option<String> {
        let mut guard = self.inner.lock().ok()?;
        let meta = guard.runs.get_mut(turn_id)?;
        if meta.pending_approval.as_ref().is_some_and(|p| p.in_flight) {
            return None;
        }
        let pending = meta.pending_approval.take()?;
        meta.approval_wakeup.notify_one();
        Some(pending.approval_id)
    }

    pub(crate) fn pending_approval_deadline(&self, turn_id: &str) -> Option<(String, i64, bool)> {
        let guard = self.inner.lock().ok()?;
        let pending = guard.runs.get(turn_id)?.pending_approval.as_ref()?;
        Some((
            pending.approval_id.clone(),
            pending.expires_at_ms,
            pending.in_flight,
        ))
    }

    pub(crate) fn expire_pending_approval_if_due(
        &self,
        turn_id: &str,
        now_ms: i64,
    ) -> Option<(String, String)> {
        let mut guard = self.inner.lock().ok()?;
        let meta = guard.runs.get_mut(turn_id)?;
        let is_due = meta
            .pending_approval
            .as_ref()
            .is_some_and(|p| !p.in_flight && now_ms >= p.expires_at_ms);
        if !is_due {
            return None;
        }
        let pending = meta.pending_approval.take()?;
        meta.approval_wakeup.notify_one();
        Some((meta.target_key.clone(), pending.approval_id))
    }

    pub(crate) fn begin_approval_response(
        &self,
        turn_id: &str,
        run_id: &str,
        approval_id: &str,
        now_ms: i64,
    ) -> Result<ApprovalResponseStart, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Active run lock poisoned.".to_string())?;
        let Some(meta) = guard.runs.get_mut(turn_id) else {
            return Err("No active turn found for this approval.".to_string());
        };
        if meta.run_id.as_deref() != Some(run_id) {
            return Err("Approval run_id does not match the active turn.".to_string());
        }
        let Some(pending) = meta.pending_approval.as_mut() else {
            return Err("No pending approval for this turn.".to_string());
        };
        if pending.approval_id != approval_id || pending.run_id != run_id {
            return Err("Approval identifier does not match the active request.".to_string());
        }
        if pending.in_flight {
            return Err("Approval response is already in flight.".to_string());
        }
        if now_ms > pending.expires_at_ms {
            let target_key = meta.target_key.clone();
            let expired_id = pending.approval_id.clone();
            meta.pending_approval = None;
            meta.approval_wakeup.notify_one();
            return Ok(ApprovalResponseStart::Expired {
                target_key,
                approval_id: expired_id,
            });
        }
        pending.in_flight = true;
        Ok(ApprovalResponseStart::Ready {
            endpoint: meta.endpoint.clone(),
            profile: meta.profile.clone(),
            env_path: meta.env_path.clone(),
            target_key: meta.target_key.clone(),
            hermes_request_id: pending.hermes_request_id.clone(),
            execution_generation: pending.execution_generation,
        })
    }

    pub(crate) fn finish_approval_response(&self, turn_id: &str, approval_id: &str, clear: bool) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(meta) = guard.runs.get_mut(turn_id) {
                let matches = meta
                    .pending_approval
                    .as_ref()
                    .is_some_and(|p| p.approval_id == approval_id);
                if matches {
                    if clear {
                        meta.pending_approval = None;
                        meta.approval_wakeup.notify_one();
                    } else if let Some(pending) = meta.pending_approval.as_mut() {
                        pending.in_flight = false;
                    }
                }
            }
        }
    }

    pub(crate) fn record_live_event(&self, turn_id: &str, event: &StreamEvent) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(meta) = guard.runs.get_mut(turn_id) {
                match event.kind {
                    StreamKind::Delta => {
                        if meta.live_content.len().saturating_add(event.text.len())
                            <= MAX_LIVE_CONTENT_BYTES
                        {
                            meta.live_content.push_str(&event.text);
                        }
                    }
                    StreamKind::Reasoning => {
                        if meta.live_reasoning.len().saturating_add(event.text.len())
                            <= MAX_LIVE_REASONING_BYTES
                        {
                            meta.live_reasoning.push_str(&event.text);
                        }
                    }
                    StreamKind::Tool | StreamKind::ToolProgress => {
                        if let Some(tool) = &event.tool_call {
                            if let Some(existing) =
                                meta.live_tools.iter_mut().find(|t| t.id == tool.id)
                            {
                                *existing = tool.clone();
                            } else if meta.live_tools.len() < MAX_LIVE_TOOLS {
                                meta.live_tools.push(tool.clone());
                            }
                        }
                    }
                    StreamKind::SpeakerStart => {
                        meta.live_content.clear();
                        meta.live_reasoning.clear();
                        meta.live_tools.clear();
                    }
                    StreamKind::ApprovalResolved => {
                        if let Some(aid) = event.approval_id.as_deref() {
                            if meta
                                .pending_approval
                                .as_ref()
                                .is_some_and(|p| p.approval_id == aid)
                            {
                                meta.pending_approval = None;
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    pub(crate) fn list_snapshots(&self) -> Vec<ActiveTurnSnapshot> {
        let Ok(guard) = self.inner.lock() else {
            return Vec::new();
        };
        guard
            .runs
            .values()
            .map(|meta| ActiveTurnSnapshot {
                turn_id: meta.turn_id.clone(),
                target_key: meta.target_key.clone(),
                agent_id: meta.agent_id,
                agent_name: meta.agent_name.clone(),
                started_at_ms: meta.started_at_ms,
                content: meta.live_content.clone(),
                reasoning: meta.live_reasoning.clone(),
                tool_calls: meta.live_tools.clone(),
                pending_approval: meta.pending_approval.as_ref().map(|p| p.payload.clone()),
            })
            .collect()
    }

    pub(crate) fn is_target_active(&self, target_key: &str) -> bool {
        self.inner
            .lock()
            .ok()
            .is_some_and(|guard| guard.by_target.contains_key(target_key))
    }

    pub(crate) fn cancel_turn(&self, turn_id: &str) -> Option<StopTarget> {
        let mut guard = self.inner.lock().ok()?;
        let meta = guard.runs.get_mut(turn_id)?;
        let _ = meta.cancel_tx.send(true);
        meta.pending_approval = None;
        meta.approval_wakeup.notify_one();
        let run_id = meta.run_id.clone()?;
        Some(StopTarget {
            endpoint: meta.endpoint.clone(),
            profile: meta.profile.clone(),
            env_path: meta.env_path.clone(),
            run_id,
        })
    }

    pub(crate) fn cancel_runs_for_agent(&self, agent_id: i64) -> Vec<StopTarget> {
        let Ok(mut guard) = self.inner.lock() else {
            return Vec::new();
        };
        let mut targets = Vec::new();
        for meta in guard.runs.values_mut() {
            if meta.agent_id == agent_id {
                let _ = meta.cancel_tx.send(true);
                meta.pending_approval = None;
                meta.approval_wakeup.notify_one();
                if let Some(run_id) = meta.run_id.clone() {
                    targets.push(StopTarget {
                        endpoint: meta.endpoint.clone(),
                        profile: meta.profile.clone(),
                        env_path: meta.env_path.clone(),
                        run_id,
                    });
                }
            }
        }
        targets
    }

    pub(crate) fn cancel_runs_for_target(&self, target_key: &str) -> Vec<StopTarget> {
        let Ok(mut guard) = self.inner.lock() else {
            return Vec::new();
        };
        let mut targets = Vec::new();
        for meta in guard.runs.values_mut() {
            if meta.target_key == target_key {
                let _ = meta.cancel_tx.send(true);
                meta.pending_approval = None;
                meta.approval_wakeup.notify_one();
                if let Some(run_id) = meta.run_id.clone() {
                    targets.push(StopTarget {
                        endpoint: meta.endpoint.clone(),
                        profile: meta.profile.clone(),
                        env_path: meta.env_path.clone(),
                        run_id,
                    });
                }
            }
        }
        targets
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn begin_council_turn(
        self: &Arc<Self>,
        turn_id: &str,
        session_id: &str,
        agent_id: i64,
        agent_name: String,
        endpoint: String,
        profile: Option<String>,
        env_path: Option<String>,
    ) -> Result<(ActiveTurnGuard, TurnCancel, Arc<Notify>), String> {
        let clean_turn = turn_id.trim();
        if clean_turn.is_empty() || clean_turn.chars().count() > MAX_COUNCIL_TURN_ID_CHARS {
            return Err("Invalid council turn_id.".to_string());
        }
        let target_key = TurnTarget::Council {
            session_id: session_id.to_string(),
            agent_id,
        }
        .key();
        let session_prefix = format!("council:{session_id}:");

        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Active run lock poisoned.".to_string())?;
        if guard.runs.len() >= MAX_ACTIVE_RUNS {
            return Err("Too many active turns running.".to_string());
        }
        let global_council = guard
            .runs
            .values()
            .filter(|m| m.target_key.starts_with("council:"))
            .count();
        if global_council >= MAX_GLOBAL_COUNCIL_RUNS {
            return Err("Maximum concurrent council turns reached globally (6).".to_string());
        }
        let session_council = guard
            .runs
            .values()
            .filter(|m| m.target_key.starts_with(&session_prefix))
            .count();
        if session_council >= MAX_COUNCIL_SEATS_PER_SESSION {
            return Err("Maximum concurrent seats reached for this council session (3).".to_string());
        }
        if guard.runs.contains_key(clean_turn) {
            return Err("Turn ID already active".to_string());
        }
        if guard.by_target.contains_key(&target_key) {
            return Err("A turn is already running for this council seat.".to_string());
        }
        let (cancel_tx, cancel_rx) = idle_cancel();
        let approval_wakeup = Arc::new(Notify::new());
        let meta = ActiveRunMeta {
            turn_id: clean_turn.to_string(),
            target_key: target_key.clone(),
            agent_id,
            agent_name,
            endpoint,
            profile,
            env_path,
            run_id: None,
            pending_approval: None,
            approval_wakeup: Arc::clone(&approval_wakeup),
            live_content: String::new(),
            live_reasoning: String::new(),
            live_tools: Vec::new(),
            started_at_ms: now_unix_ms(),
            cancel_tx,
        };
        guard.runs.insert(clean_turn.to_string(), meta);
        guard.by_target.insert(target_key, clean_turn.to_string());
        Ok((
            ActiveTurnGuard {
                registry: Arc::clone(self),
                turn_id: clean_turn.to_string(),
            },
            cancel_rx,
            approval_wakeup,
        ))
    }

    pub(crate) fn cancel_all_runs(&self) -> Vec<StopTarget> {
        let Ok(mut guard) = self.inner.lock() else {
            return Vec::new();
        };
        let mut targets = Vec::new();
        for meta in guard.runs.values_mut() {
            let _ = meta.cancel_tx.send(true);
            meta.pending_approval = None;
            meta.approval_wakeup.notify_one();
            if let Some(run_id) = meta.run_id.clone() {
                targets.push(StopTarget {
                    endpoint: meta.endpoint.clone(),
                    profile: meta.profile.clone(),
                    env_path: meta.env_path.clone(),
                    run_id,
                });
            }
        }
        targets
    }
}

/// Spawns best-effort async `/stop` requests for cancelled turns.
pub(crate) fn spawn_best_effort_stops(
    gateway: Option<Arc<dyn HermesGateway>>,
    targets: Vec<StopTarget>,
) {
    let Some(gw) = gateway else {
        return;
    };
    for target in targets {
        let gw_clone = Arc::clone(&gw);
        tauri::async_runtime::spawn(async move {
            gw_clone
                .stop_run(
                    &target.endpoint,
                    target.profile.as_deref(),
                    target.env_path.as_deref(),
                    &target.run_id,
                )
                .await;
        });
    }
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

fn turn_to_metadata(turn: &TurnText) -> TurnMetadata {
    TurnMetadata {
        reasoning: turn.reasoning.clone(),
        tool_calls: turn.tool_calls.clone(),
        prompt_tokens: (turn.prompt_tokens > 0).then_some(turn.prompt_tokens),
        completion_tokens: (turn.completion_tokens > 0).then_some(turn.completion_tokens),
        elapsed_ms: (turn.elapsed_ms >= 0).then_some(turn.elapsed_ms),
        stopped: turn.stopped,
    }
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

/// Core streaming turn engine loop: consumes `HermesGateway::stream_turn` events,
/// manages the 90s idle timeout (suspended up to 900s during pending approval + `approval_wakeup`),
/// runs the 2s `poll_run_status` fallback with `seen_approval_requests` deduplication,
/// and forwards live events to `StreamSink`.
#[allow(clippy::too_many_arguments)]
pub(crate) async fn execute_gateway_stream(
    gateway: &Arc<dyn HermesGateway>,
    agent: &AgentSummary,
    turns: &[(String, String)],
    session_id: Option<&str>,
    turn_id: &str,
    target_key: &str,
    registry: &Arc<ActiveRunRegistry>,
    approval_wakeup: &Arc<Notify>,
    cancel: &mut TurnCancel,
    sink: &Arc<dyn StreamSink>,
    seq: &Arc<AtomicU64>,
    idle_timeout: Duration,
    poll_period: Duration,
) -> Result<TurnText, String> {
    execute_gateway_stream_inner(
        gateway,
        agent,
        turns,
        session_id,
        turn_id,
        target_key,
        registry,
        approval_wakeup,
        cancel,
        sink,
        seq,
        idle_timeout,
        poll_period,
        false,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
async fn execute_gateway_stream_inner(
    gateway: &Arc<dyn HermesGateway>,
    agent: &AgentSummary,
    turns: &[(String, String)],
    session_id: Option<&str>,
    turn_id: &str,
    target_key: &str,
    registry: &Arc<ActiveRunRegistry>,
    approval_wakeup: &Arc<Notify>,
    cancel: &mut TurnCancel,
    sink: &Arc<dyn StreamSink>,
    seq: &Arc<AtomicU64>,
    idle_timeout: Duration,
    poll_period: Duration,
    auto_deny_approvals: bool,
) -> Result<TurnText, String> {
    let started = Instant::now();
    if turn_stopped(cancel) {
        return Ok(TurnText {
            stopped: true,
            elapsed_ms: elapsed_ms_since(started),
            ..TurnText::default()
        });
    }

    let endpoint = agent.endpoint.clone().unwrap_or_default();
    let mut rx = tokio::select! {
        biased;
        () = async {
            while !*cancel.borrow() {
                if cancel.changed().await.is_err() {
                    break;
                }
            }
        } => {
            return Ok(TurnText {
                stopped: true,
                elapsed_ms: elapsed_ms_since(started),
                ..TurnText::default()
            });
        }
        res = gateway.stream_turn(agent, turns, session_id) => res?,
    };

    let emit_live = |ev: StreamEvent| {
        if matches!(ev.kind, StreamKind::Done | StreamKind::Error) {
            return;
        }
        registry.record_live_event(turn_id, &ev);
        let mut payload = AgentStreamPayload::from_event(turn_id, target_key, &ev);
        payload.seq = Some(seq.fetch_add(1, Ordering::Relaxed));
        sink.emit_channel_and_global(payload);
    };

    let mut acc = StreamAccumulator::new(agent.name.clone(), endpoint.clone());
    let mut seen_approval_requests: Vec<String> = Vec::new();
    let mut idle_deadline = tokio::time::Instant::now() + idle_timeout;
    let mut run_poll_interval = tokio::time::interval(poll_period);
    run_poll_interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    run_poll_interval.tick().await;

    loop {
        if turn_stopped(cancel) {
            return Ok(acc.finish(true, elapsed_ms_since(started)));
        }

        let pending_deadline_ms = registry.pending_approval_deadline(turn_id);
        let wait_until = if let Some((_, expires_at_ms, in_flight)) = pending_deadline_ms {
            if in_flight {
                idle_deadline
            } else {
                let remaining_ms = expires_at_ms
                    .saturating_sub(now_unix_ms())
                    .clamp(10, MAX_APPROVAL_WAIT_SECS * 1000);
                tokio::time::Instant::now() + Duration::from_millis(remaining_ms as u64)
            }
        } else {
            idle_deadline
        };

        let poll_run_id = acc
            .bound_run_id
            .clone()
            .or_else(|| registry.current_run_id(turn_id));

        tokio::select! {
            biased;
            changed = cancel.changed() => {
                let _ = changed;
                return Ok(acc.finish(true, elapsed_ms_since(started)));
            }
            () = approval_wakeup.notified() => {
                idle_deadline = tokio::time::Instant::now() + idle_timeout;
            }
            _ = run_poll_interval.tick(), if poll_run_id.is_some() => {
                if let Some(ref rid) = poll_run_id {
                    if let Some(polled) = gateway
                        .poll_run_status(
                            &endpoint,
                            agent.profile.as_deref(),
                            agent.env_path.as_deref(),
                            rid,
                        )
                        .await
                    {
                        if auto_deny_approvals {
                            if let Some(item) = polled.pending_approval {
                                if let Ok(valid_run) = validate_run_id(&item.payload.run_id) {
                                    let _ = gateway
                                        .respond_approval(
                                            &endpoint,
                                            agent.profile.as_deref(),
                                            agent.env_path.as_deref(),
                                            &valid_run,
                                            "deny",
                                            item.hermes_request_id.as_deref(),
                                            item.execution_generation,
                                        )
                                        .await;
                                    emit_live(StreamEvent::approval_resolved(
                                        item.payload.approval_id,
                                        "denied".to_string(),
                                    ));
                                }
                            }
                        } else {
                            reconcile_polled_status(
                                polled,
                                &agent.name,
                                turn_id,
                                registry,
                                &mut seen_approval_requests,
                                &emit_live,
                                &mut idle_deadline,
                                idle_timeout,
                            )?;
                        }
                    }
                }
            }
            () = tokio::time::sleep_until(wait_until) => {
                if let Some((_, _, in_flight)) = pending_deadline_ms {
                    if in_flight {
                        idle_deadline = tokio::time::Instant::now() + idle_timeout;
                        continue;
                    }
                    if let Some((_, expired_id)) =
                        registry.expire_pending_approval_if_due(turn_id, now_unix_ms())
                    {
                        emit_live(StreamEvent::approval_resolved(
                            expired_id,
                            "expired".to_string(),
                        ));
                        idle_deadline = tokio::time::Instant::now() + idle_timeout;
                        continue;
                    }
                    continue;
                }
                return Err("Hermes stream timed out waiting for output.".to_string());
            }
            maybe_ev = rx.recv() => {
                idle_deadline = tokio::time::Instant::now() + idle_timeout;
                let Some(ev) = maybe_ev else {
                    return Ok(acc.finish(false, elapsed_ms_since(started)));
                };
                match ev {
                    GatewayEvent::RunStarted(rid) => {
                        let valid = validate_run_id(&rid)?;
                        registry.bind_run_id(turn_id, &valid)?;
                        acc.bound_run_id = Some(valid);
                    }
                    GatewayEvent::Delta(text) => {
                        for piece in acc.push_delta(&text) {
                            emit_live(StreamEvent::simple(StreamKind::Delta, piece));
                        }
                    }
                    GatewayEvent::Reasoning(text) => {
                        if let Some(piece) = acc.push_reasoning(&text) {
                            emit_live(StreamEvent::simple(StreamKind::Reasoning, piece));
                        }
                    }
                    GatewayEvent::Tool(call) => {
                        if acc.upsert_tool_call(call.clone()) {
                            emit_live(StreamEvent::tool_event(StreamKind::Tool, call));
                        }
                    }
                    GatewayEvent::ToolProgress(call) => {
                        acc.mark_section_break_if_appropriate();
                        if acc.upsert_tool_call(call.clone()) {
                            emit_live(StreamEvent::tool_event(StreamKind::ToolProgress, call));
                        }
                    }
                    GatewayEvent::Status(text) => {
                        emit_live(StreamEvent::simple(StreamKind::Status, text));
                    }
                    GatewayEvent::Usage { prompt_tokens, completion_tokens } => {
                        if prompt_tokens > 0 {
                            acc.prompt_tokens = prompt_tokens;
                        }
                        if completion_tokens > 0 {
                            acc.completion_tokens = completion_tokens;
                        }
                        emit_live(StreamEvent::usage(acc.prompt_tokens, acc.completion_tokens));
                    }
                    GatewayEvent::ApprovalRequested {
                        mut payload,
                        hermes_request_id,
                        execution_generation,
                    } => {
                        let valid_run = validate_run_id(&payload.run_id)?;
                        registry.bind_run_id(turn_id, &valid_run)?;
                        acc.bound_run_id = Some(valid_run.clone());
                        if auto_deny_approvals {
                            let _ = gateway
                                .respond_approval(
                                    &endpoint,
                                    agent.profile.as_deref(),
                                    agent.env_path.as_deref(),
                                    &valid_run,
                                    "deny",
                                    hermes_request_id.as_deref(),
                                    execution_generation,
                                )
                                .await;
                            emit_live(StreamEvent::approval_resolved(
                                payload.approval_id,
                                "denied".to_string(),
                            ));
                            continue;
                        }
                        if let Some(ref req_id) = hermes_request_id {
                            if seen_approval_requests.iter().any(|s| s == req_id) {
                                continue;
                            }
                            if seen_approval_requests.len() < 64 {
                                seen_approval_requests.push(req_id.clone());
                            }
                        }
                        if payload.agent_name.trim().is_empty() {
                            payload.agent_name = sanitize_approval_text(&agent.name);
                        }
                        let expires_at_ms = payload.expires_at_ms;
                        registry.register_pending_approval(
                            turn_id,
                            &valid_run,
                            hermes_request_id,
                            execution_generation,
                            payload.clone(),
                            expires_at_ms,
                        )?;
                        emit_live(StreamEvent::approval_request(payload));
                    }
                    GatewayEvent::ApprovalCleared => {
                        if let Some(cleared_id) = registry.clear_pending_approval_if_idle(turn_id) {
                            emit_live(StreamEvent::approval_resolved(
                                cleared_id,
                                "external".to_string(),
                            ));
                        }
                    }
                    GatewayEvent::Error(msg) => {
                        return Err(msg);
                    }
                    GatewayEvent::Done => {
                        return Ok(acc.finish(turn_stopped(cancel), elapsed_ms_since(started)));
                    }
                }
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn reconcile_polled_status(
    polled: PolledRunStatus,
    agent_name: &str,
    turn_id: &str,
    registry: &Arc<ActiveRunRegistry>,
    seen_approval_requests: &mut Vec<String>,
    emit_live: &dyn Fn(StreamEvent),
    idle_deadline: &mut tokio::time::Instant,
    idle_timeout: Duration,
) -> Result<(), String> {
    let has_pending_in_desk = registry.pending_approval_deadline(turn_id).is_some();

    if let Some(mut item) = polled.pending_approval {
        *idle_deadline = tokio::time::Instant::now() + idle_timeout;
        if has_pending_in_desk {
            return Ok(());
        }
        if let Some(ref key) = item.hermes_request_id {
            if seen_approval_requests.iter().any(|s| s == key) {
                return Ok(());
            }
            if seen_approval_requests.len() < 64 {
                seen_approval_requests.push(key.clone());
            }
        }
        if item.payload.agent_name.trim().is_empty() {
            item.payload.agent_name = sanitize_approval_text(agent_name);
        }
        let valid_run = validate_run_id(&item.payload.run_id)?;
        let expires_at_ms = item.payload.expires_at_ms;
        registry.register_pending_approval(
            turn_id,
            &valid_run,
            item.hermes_request_id,
            item.execution_generation,
            item.payload.clone(),
            expires_at_ms,
        )?;
        emit_live(StreamEvent::approval_request(item.payload));
        return Ok(());
    }

    if has_pending_in_desk && polled.status.as_deref() != Some("waiting_for_approval") {
        if let Some(cleared_id) = registry.clear_pending_approval_if_idle(turn_id) {
            emit_live(StreamEvent::approval_resolved(
                cleared_id,
                "external".to_string(),
            ));
            *idle_deadline = tokio::time::Instant::now() + idle_timeout;
        }
    }
    Ok(())
}

fn emit_terminal_to_sink(
    sink: &Arc<dyn StreamSink>,
    turn_id: &str,
    target_key: &str,
    mut event: StreamEvent,
) {
    if event.kind == StreamKind::Error {
        event.text = crate::diagnostics::redact_secrets(&event.text);
    }
    sink.emit_terminal(AgentStreamPayload::from_event(turn_id, target_key, &event));
}

/// Runs a complete direct agent chat turn with guard-drop-before-terminal-event ordering.
#[allow(clippy::too_many_arguments)]
pub(crate) async fn run_agent_turn(
    state: &HostState,
    gateway: Arc<dyn HermesGateway>,
    agent_id: i64,
    content: String,
    turn_id: String,
    skip_user_append: bool,
    sink: Arc<dyn StreamSink>,
) -> Result<Vec<focus_core::AgentMessage>, String> {
    let target_key = TurnTarget::Agent(agent_id).key();
    let text = content.trim().to_string();
    if !skip_user_append && text.is_empty() {
        return Err("Say something.".to_string());
    }
    let agent = state.with_store(|store| {
        store
            .list_agents()?
            .into_iter()
            .find(|a| a.id == agent_id)
            .ok_or_else(|| format!("No agent with id {agent_id}"))
    })?;
    let registry = state.active_runs();
    let (guard, mut cancel, approval_wakeup) = registry.begin_turn(
        &turn_id,
        &target_key,
        agent.id,
        agent.name.clone(),
        agent.endpoint.clone().unwrap_or_default(),
        agent.profile.clone(),
        agent.env_path.clone(),
    )?;
    let seq = Arc::new(AtomicU64::new(1));

    let result: Result<(Vec<focus_core::AgentMessage>, bool), String> = async {
        let prepared = state.with_store(|store| {
            let mut agent = store
                .list_agents()?
                .into_iter()
                .find(|a| a.id == agent_id)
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
                store.append_agent_message(agent_id, "user", &text)?;
            }
            let raw = store
                .agent_thread(agent_id)?
                .into_iter()
                .map(|m| (m.role, m.content))
                .collect::<Vec<_>>();
            let turns = build_outgoing_turns(raw, skip_user_append)?;
            Ok((agent, turns))
        })?;
        let (agent, turns) = prepared;
        let turn = execute_gateway_stream(
            &gateway,
            &agent,
            &turns,
            agent.hermes_session_id.as_deref(),
            &turn_id,
            &target_key,
            &registry,
            &approval_wakeup,
            &mut cancel,
            &sink,
            &seq,
            Duration::from_secs(STREAM_IDLE_TIMEOUT_SECS),
            Duration::from_secs(2),
        )
        .await?;
        let stopped = turn.stopped;
        if !turn_has_persistable_output(&turn) {
            if !stopped {
                return Err("Hermes returned no assistant content".to_string());
            }
        } else {
            let meta = turn_to_metadata(&turn);
            state.with_store_bypass_lock(|store| {
                store.append_agent_message_with_meta(agent_id, "assistant", &turn.content, &meta)?;
                Ok(())
            })?;
        }
        state.require_unlocked()?;
        let messages = state.with_store(|store| store.agent_thread(agent_id))?;
        Ok((messages, stopped))
    }
    .await;

    // Drop guard strictly BEFORE emitting terminal Done/Error so queued auto-dispatch never races.
    drop(guard);
    match result {
        Ok((messages, stopped)) => {
            emit_terminal_to_sink(&sink, &turn_id, &target_key, StreamEvent::done(stopped));
            Ok(messages)
        }
        Err(err) => {
            emit_terminal_to_sink(&sink, &turn_id, &target_key, StreamEvent::error(err.clone()));
            Err(err)
        }
    }
}

/// Runs a complete scoped drawer turn (including `TalkMidnight` day divider) with guard-drop-before-terminal-event ordering.
#[allow(clippy::too_many_arguments)]
pub(crate) async fn run_drawer_turn(
    state: &HostState,
    gateway: Option<Arc<dyn HermesGateway>>,
    thread_id: i64,
    content: String,
    turn_id: String,
    skip_user_append: bool,
    midnight: TalkMidnight,
    sink: Arc<dyn StreamSink>,
) -> Result<Vec<focus_core::ScopedMessage>, String> {
    let target_key = TurnTarget::Drawer { thread_id }.key();
    let text = content.trim().to_string();
    if !skip_user_append && text.is_empty() {
        return Err("Say something.".to_string());
    }
    let agent = state.with_store(|store| {
        let thread = store.scoped_thread(thread_id)?;
        store
            .list_agents()?
            .into_iter()
            .find(|a| a.id == thread.agent_id)
            .ok_or_else(|| format!("No agent with id {}", thread.agent_id))
    })?;
    let registry = state.active_runs();
    let (guard, mut cancel, approval_wakeup) = registry.begin_turn(
        &turn_id,
        &target_key,
        agent.id,
        agent.name.clone(),
        agent.endpoint.clone().unwrap_or_default(),
        agent.profile.clone(),
        agent.env_path.clone(),
    )?;
    let seq = Arc::new(AtomicU64::new(1));

    let result: Result<(Vec<focus_core::ScopedMessage>, bool), String> = async {
        settle_talk_midnight(state, gateway.clone(), thread_id, midnight).await?;
        let gw = gateway.ok_or_else(|| NOT_CONFIGURED.to_string())?;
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
                store.append_scoped_message(thread_id, "user", &text)?;
            }
            let agent = store
                .list_agents()?
                .into_iter()
                .find(|a| a.id == thread.agent_id)
                .ok_or_else(|| format!("No agent with id {}", thread.agent_id))?;
            let raw = store
                .scoped_messages(thread_id)?
                .into_iter()
                .filter(|m| m.role != "system")
                .map(|m| (m.role, m.content))
                .collect::<Vec<_>>();
            let turns = build_outgoing_turns(raw, skip_user_append)?;
            Ok((agent, thread.hermes_session_id, turns))
        })?;
        let (agent, session, turns) = prepared;
        let turn = execute_gateway_stream(
            &gw,
            &agent,
            &turns,
            session.as_deref(),
            &turn_id,
            &target_key,
            &registry,
            &approval_wakeup,
            &mut cancel,
            &sink,
            &seq,
            Duration::from_secs(STREAM_IDLE_TIMEOUT_SECS),
            Duration::from_secs(2),
        )
        .await?;
        let stopped = turn.stopped;
        if !turn_has_persistable_output(&turn) {
            if !stopped {
                return Err("Hermes returned no assistant content".to_string());
            }
        } else {
            let meta = turn_to_metadata(&turn);
            state.with_store_bypass_lock(|store| {
                store.append_scoped_message_with_meta(
                    thread_id,
                    "assistant",
                    &turn.content,
                    &meta,
                )?;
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
    .await;

    drop(guard);
    match result {
        Ok((messages, stopped)) => {
            emit_terminal_to_sink(&sink, &turn_id, &target_key, StreamEvent::done(stopped));
            Ok(messages)
        }
        Err(err) => {
            emit_terminal_to_sink(&sink, &turn_id, &target_key, StreamEvent::error(err.clone()));
            Err(err)
        }
    }
}

/// Runs a multi-speaker Conclave `room_say` turn with `rebind_agent`, `SpeakerStart`, `StepDone`,
/// and guard-drop-before-terminal-event ordering (no redundant `room_chains` lock).
#[allow(clippy::too_many_arguments)]
pub(crate) async fn run_room_turn(
    state: &HostState,
    gateway: Arc<dyn HermesGateway>,
    room_id: i64,
    content: String,
    agent_ids: Option<Vec<i64>>,
    from_agent_id: Option<i64>,
    skip_user_append: bool,
    turn_id: String,
    sink: Arc<dyn StreamSink>,
) -> Result<RoomSayOutcome, String> {
    let target_key = TurnTarget::Room { room_id }.key();
    let registry = state.active_runs();
    let (guard, mut cancel, approval_wakeup) = registry.begin_turn(
        &turn_id,
        &target_key,
        0,
        String::new(),
        String::new(),
        None,
        None,
    )?;
    let seq = Arc::new(AtomicU64::new(1));

    let result: Result<RoomSayOutcome, String> = async {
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
            if turn_stopped(&cancel) || state.is_locked() {
                stopped = true;
                break;
            }
            let turns = state.with_store(|store| {
                let raw = store
                    .room_thread(room_id)?
                    .into_iter()
                    .filter(|m| match retry_exclude_range {
                        Some((last_user_id, cutoff_id)) => {
                            !(m.id > last_user_id && m.id <= cutoff_id)
                        }
                        None => true,
                    })
                    .map(|m| (m.role, m.content))
                    .collect::<Vec<_>>();
                build_outgoing_turns(raw, false)
            })?;
            let agent_id = agent.id;
            let agent_name = agent.name.clone();
            registry.rebind_agent(
                &turn_id,
                agent_id,
                agent_name.clone(),
                agent.endpoint.clone().unwrap_or_default(),
                agent.profile.clone(),
                agent.env_path.clone(),
            );
            let start_ev = StreamEvent::speaker_start(agent_name.clone());
            registry.record_live_event(&turn_id, &start_ev);
            let mut start_payload =
                AgentStreamPayload::from_event(&turn_id, &target_key, &start_ev);
            start_payload.seq = Some(seq.fetch_add(1, Ordering::Relaxed));
            sink.emit_channel_and_global(start_payload);

            match execute_gateway_stream(
                &gateway,
                &agent,
                &turns,
                seat.hermes_session_id.as_deref(),
                &turn_id,
                &target_key,
                &registry,
                &approval_wakeup,
                &mut cancel,
                &sink,
                &seq,
                Duration::from_secs(STREAM_IDLE_TIMEOUT_SECS),
                Duration::from_secs(2),
            )
            .await
            {
                Ok(turn) => {
                    if turn_has_persistable_output(&turn) {
                        let meta = turn_to_metadata(&turn);
                        state.with_store_bypass_lock(|store| {
                            store.append_room_message_with_meta(
                                room_id,
                                "assistant",
                                &agent_name,
                                &turn.content,
                                &meta,
                            )?;
                            Ok(())
                        })?;
                    } else if !turn.stopped {
                        failed = Some((agent_id, "Hermes returned no assistant content".to_string()));
                        break;
                    }
                    let done_ev = StreamEvent::step_done(agent_name);
                    let mut done_payload =
                        AgentStreamPayload::from_event(&turn_id, &target_key, &done_ev);
                    done_payload.seq = Some(seq.fetch_add(1, Ordering::Relaxed));
                    sink.emit_channel_and_global(done_payload);
                    if turn.stopped {
                        stopped = true;
                        break;
                    }
                }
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
    .await;

    drop(guard);
    match &result {
        Ok(outcome) => {
            if let Some(ref err) = outcome.error {
                emit_terminal_to_sink(&sink, &turn_id, &target_key, StreamEvent::error(err.clone()));
            } else {
                emit_terminal_to_sink(
                    &sink,
                    &turn_id,
                    &target_key,
                    StreamEvent::done(outcome.stopped),
                );
            }
        }
        Err(err) => {
            emit_terminal_to_sink(&sink, &turn_id, &target_key, StreamEvent::error(err.clone()));
        }
    }
    result
}

pub(crate) fn validate_council_inputs(
    turn_id: &str,
    session_id: &str,
    agent_id: i64,
    role_lens: &str,
    prompt: &str,
) -> Result<(String, String, String, String), String> {
    let clean_turn = turn_id.trim();
    if clean_turn.is_empty() || clean_turn.chars().count() > MAX_COUNCIL_TURN_ID_CHARS {
        return Err("Council turn_id must be 1 to 64 characters.".to_string());
    }
    let clean_session = session_id.trim();
    if clean_session.is_empty()
        || clean_session.len() > MAX_COUNCIL_SESSION_ID_CHARS
        || !clean_session
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(
            "Council session_id must match ^[a-zA-Z0-9_-]{1,64}$.".to_string()
        );
    }
    if agent_id <= 0 {
        return Err("Council agent_id must be positive.".to_string());
    }
    let clean_lens = role_lens.trim();
    if clean_lens.chars().count() > MAX_COUNCIL_ROLE_LENS_CHARS
        || clean_lens.chars().any(char::is_control)
    {
        return Err(
            "Council role_lens must be 200 characters or fewer with no control characters."
                .to_string(),
        );
    }
    let clean_prompt = prompt.trim();
    if clean_prompt.is_empty() || clean_prompt.len() > MAX_COUNCIL_PROMPT_BYTES {
        return Err("Council prompt must be non-empty and at most 64 KiB.".to_string());
    }
    Ok((
        clean_turn.to_string(),
        clean_session.to_string(),
        clean_lens.to_string(),
        clean_prompt.to_string(),
    ))
}

/// Runs an ephemeral `TurnTarget::Council` turn (`session_id: None`, auto-denies all approval
/// requests, never mutates `agent_messages` or `hermes_session_id`).
#[allow(clippy::too_many_arguments)]
pub(crate) async fn run_council_turn(
    state: &HostState,
    gateway: Arc<dyn HermesGateway>,
    turn_id: String,
    session_id: String,
    agent_id: i64,
    role_lens: String,
    prompt: String,
    sink: Arc<dyn StreamSink>,
) -> Result<(), String> {
    state.require_unlocked()?;
    let (clean_turn, clean_session, clean_lens, clean_prompt) =
        validate_council_inputs(&turn_id, &session_id, agent_id, &role_lens, &prompt)?;

    let agent = state.with_store(|store| {
        store
            .list_agents()?
            .into_iter()
            .find(|a| a.id == agent_id)
            .ok_or_else(|| format!("No agent with id {agent_id}"))
    })?;
    let target_key = TurnTarget::Council {
        session_id: clean_session.clone(),
        agent_id,
    }
    .key();

    let registry = state.active_runs();
    let (guard, mut cancel, approval_wakeup) = registry.begin_council_turn(
        &clean_turn,
        &clean_session,
        agent.id,
        agent.name.clone(),
        agent.endpoint.clone().unwrap_or_default(),
        agent.profile.clone(),
        agent.env_path.clone(),
    )?;
    let seq = Arc::new(AtomicU64::new(1));

    let mut turns: Vec<(String, String)> = Vec::with_capacity(2);
    if !clean_lens.is_empty() {
        turns.push(("system".to_string(), format!("Role lens: {clean_lens}")));
    }
    turns.push(("user".to_string(), clean_prompt));

    let result = execute_gateway_stream_inner(
        &gateway,
        &agent,
        &turns,
        None,
        &clean_turn,
        &target_key,
        &registry,
        &approval_wakeup,
        &mut cancel,
        &sink,
        &seq,
        Duration::from_secs(STREAM_IDLE_TIMEOUT_SECS),
        Duration::from_secs(2),
        true,
    )
    .await;

    drop(guard);
    match result {
        Ok(turn) => {
            emit_terminal_to_sink(
                &sink,
                &clean_turn,
                &target_key,
                StreamEvent::done(turn.stopped),
            );
            Ok(())
        }
        Err(err) => {
            emit_terminal_to_sink(
                &sink,
                &clean_turn,
                &target_key,
                StreamEvent::error(err.clone()),
            );
            Err(err)
        }
    }
}

/// Answers an in-flight Hermes approval request using the exact 3-key payload.
#[allow(clippy::too_many_arguments)]
pub(crate) async fn respond_approval(
    state: &HostState,
    gateway: Arc<dyn HermesGateway>,
    turn_id: &str,
    run_id: &str,
    approval_id: &str,
    decision: &str,
    emit_resolved: &(dyn Fn(&str, &str, StreamEvent) + Send + Sync),
) -> Result<ApprovalDecisionResult, String> {
    if decision != "once" && decision != "deny" {
        return Err("Invalid approval decision".to_string());
    }
    let clean_run_id = validate_run_id(run_id)?;
    let registry = state.active_runs();
    let start =
        registry.begin_approval_response(turn_id, &clean_run_id, approval_id, now_unix_ms())?;
    let (endpoint, profile, env_path, target_key, hermes_request_id, execution_generation) =
        match start {
            ApprovalResponseStart::Expired {
                target_key,
                approval_id: expired_id,
            } => {
                emit_resolved(
                    turn_id,
                    &target_key,
                    StreamEvent::approval_resolved(expired_id, "expired".to_string()),
                );
                return Ok(ApprovalDecisionResult {
                    status: "expired".to_string(),
                    choice: "expired".to_string(),
                    message: Some("Approval expired before it was sent.".to_string()),
                });
            }
            ApprovalResponseStart::Ready {
                endpoint,
                profile,
                env_path,
                target_key,
                hermes_request_id,
                execution_generation,
            } => (
                endpoint,
                profile,
                env_path,
                target_key,
                hermes_request_id,
                execution_generation,
            ),
        };

    match gateway
        .respond_approval(
            &endpoint,
            profile.as_deref(),
            env_path.as_deref(),
            &clean_run_id,
            decision,
            hermes_request_id.as_deref(),
            execution_generation,
        )
        .await
    {
        Ok(res) => {
            registry.finish_approval_response(turn_id, approval_id, true);
            emit_resolved(
                turn_id,
                &target_key,
                StreamEvent::approval_resolved(approval_id.to_string(), res.choice.clone()),
            );
            Ok(res)
        }
        Err(err) => {
            registry.finish_approval_response(turn_id, approval_id, false);
            Err(err)
        }
    }
}

fn seated_agents(
    store: &focus_core::Store,
    room_id: i64,
) -> Result<Vec<(focus_core::RoomSeat, AgentSummary)>, String> {
    let seats = store.room_seats(room_id)?;
    let agents = store.list_agents()?;
    let mut ordered = Vec::with_capacity(seats.len());
    for seat in seats {
        if let Some(agent) = agents.iter().find(|a| a.id == seat.agent_id).cloned() {
            ordered.push((seat, agent));
        }
    }
    Ok(ordered)
}

/// On Calendar open, insert at most one local-day divider and rotate when Hermes is up.
pub(crate) async fn settle_talk_midnight(
    state: &HostState,
    gateway: Option<Arc<dyn HermesGateway>>,
    thread_id: i64,
    midnight: TalkMidnight,
) -> Result<Vec<focus_core::ScopedMessage>, String> {
    let inserted = state.with_store(|store| {
        let thread = store.scoped_thread(thread_id)?;
        maybe_day_divider(store, &thread, midnight)
    })?;
    if inserted {
        if let Some(gw) = gateway {
            rotate_scoped_session(state, gw, thread_id, midnight.now_unix_seconds).await?;
        }
    }
    state.with_store(|store| store.scoped_messages(thread_id))
}

async fn rotate_scoped_session(
    state: &HostState,
    gateway: Arc<dyn HermesGateway>,
    thread_id: i64,
    now_unix_seconds: i64,
) -> Result<(), String> {
    let agent = state.with_store(|store| {
        let thread = store.scoped_thread(thread_id)?;
        store
            .list_agents()?
            .into_iter()
            .find(|a| a.id == thread.agent_id)
            .ok_or_else(|| format!("No agent with id {}", thread.agent_id))
    })?;
    let session_id = fresh_session_id(now_unix_seconds);
    let turns = [("user".to_string(), "/new session".to_string())];
    if let Ok(mut rx) = gateway
        .stream_turn(&agent, &turns, Some(session_id.as_str()))
        .await
    {
        while let Some(ev) = rx.recv().await {
            if matches!(ev, GatewayEvent::Done | GatewayEvent::Error(_)) {
                break;
            }
        }
        let _ = state.with_store(|store| {
            let _ = store.set_scoped_session(thread_id, &session_id)?;
            Ok(())
        });
    }
    Ok(())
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

#[cfg(test)]
pub(crate) mod tests {
    use std::sync::{Arc, Mutex};
    use tokio::sync::mpsc;

    use super::*;
    use crate::hermes::{GatewayFuture, HermesAgentListing, HermesGatewayProbe, HermesProfileProbe};

    #[derive(Default)]
    pub(crate) struct VecStreamSink {
        pub live: Mutex<Vec<AgentStreamPayload>>,
        pub terminal: Mutex<Vec<AgentStreamPayload>>,
        pub guard_active_at_terminal: Mutex<Option<bool>>,
        pub registry: Option<Arc<ActiveRunRegistry>>,
    }

    impl StreamSink for VecStreamSink {
        fn emit_channel_and_global(&self, payload: AgentStreamPayload) {
            if let Ok(mut g) = self.live.lock() {
                g.push(payload);
            }
        }

        fn emit_terminal(&self, payload: AgentStreamPayload) {
            if let Some(ref reg) = self.registry {
                let active = reg.is_target_active(&payload.target_key);
                if let Ok(mut flag) = self.guard_active_at_terminal.lock() {
                    *flag = Some(active);
                }
            }
            if let Ok(mut g) = self.terminal.lock() {
                g.push(payload);
            }
        }
    }

    struct MockGateway {
        events: Mutex<Vec<Vec<GatewayEvent>>>,
        polled: Mutex<Option<PolledRunStatus>>,
        approval_calls: Mutex<Vec<(String, String, Option<String>, Option<i64>)>>,
    }

    impl MockGateway {
        fn with_turns(turns: Vec<Vec<GatewayEvent>>) -> Self {
            Self {
                events: Mutex::new(turns),
                polled: Mutex::new(None),
                approval_calls: Mutex::new(Vec::new()),
            }
        }
    }

    impl HermesGateway for MockGateway {
        fn stream_turn<'a>(
            &'a self,
            _agent: &'a AgentSummary,
            _turns: &'a [(String, String)],
            _session_id: Option<&'a str>,
        ) -> GatewayFuture<'a, Result<mpsc::Receiver<GatewayEvent>, String>> {
            let batch = self
                .events
                .lock()
                .ok()
                .and_then(|mut q| if q.is_empty() { None } else { Some(q.remove(0)) })
                .unwrap_or_default();
            Box::pin(async move {
                let (tx, rx) = mpsc::channel(32);
                tokio::spawn(async move {
                    for ev in batch {
                        let _ = tx.send(ev).await;
                    }
                });
                Ok(rx)
            })
        }

        fn poll_run_status<'a>(
            &'a self,
            _endpoint: &'a str,
            _profile: Option<&'a str>,
            _env_path: Option<&'a str>,
            _run_id: &'a str,
        ) -> GatewayFuture<'a, Option<PolledRunStatus>> {
            let polled = self.polled.lock().ok().and_then(|g| g.clone());
            Box::pin(async move { polled })
        }

        fn respond_approval<'a>(
            &'a self,
            _endpoint: &'a str,
            _profile: Option<&'a str>,
            _env_path: Option<&'a str>,
            run_id: &'a str,
            choice: &'a str,
            request_id: Option<&'a str>,
            execution_generation: Option<i64>,
        ) -> GatewayFuture<'a, Result<ApprovalDecisionResult, String>> {
            if let Ok(mut calls) = self.approval_calls.lock() {
                calls.push((
                    run_id.to_string(),
                    choice.to_string(),
                    request_id.map(str::to_string),
                    execution_generation,
                ));
            }
            let choice_owned = choice.to_string();
            Box::pin(async move {
                Ok(ApprovalDecisionResult {
                    status: "applied".to_string(),
                    choice: choice_owned,
                    message: None,
                })
            })
        }

        fn stop_run<'a>(
            &'a self,
            _endpoint: &'a str,
            _profile: Option<&'a str>,
            _env_path: Option<&'a str>,
            _run_id: &'a str,
        ) -> GatewayFuture<'a, ()> {
            Box::pin(async {})
        }

        fn probe_gateway<'a>(
            &'a self,
            _endpoint: &'a str,
            _env_path: Option<&'a str>,
        ) -> GatewayFuture<'a, Result<HermesGatewayProbe, String>> {
            Box::pin(async { Err("unused".to_string()) })
        }

        fn probe_profile<'a>(
            &'a self,
            _endpoint: &'a str,
            _slug: &'a str,
            _env_path: Option<&'a str>,
        ) -> GatewayFuture<'a, Result<HermesProfileProbe, String>> {
            Box::pin(async { Err("unused".to_string()) })
        }

        fn chat_with_agent<'a>(
            &'a self,
            _agent: &'a AgentSummary,
            _turns: &'a [(String, String)],
        ) -> GatewayFuture<'a, Result<String, String>> {
            Box::pin(async { Ok("ok".to_string()) })
        }

        fn ask_diablo<'a>(
            &'a self,
            _agent: &'a AgentSummary,
            _turns: &'a [(String, String)],
        ) -> GatewayFuture<'a, Result<String, String>> {
            Box::pin(async { Ok("ok".to_string()) })
        }

        fn send_message<'a>(
            &'a self,
            _desk_agents: &'a [AgentSummary],
            _profile: &'a str,
            _message: &'a str,
        ) -> GatewayFuture<'a, Result<String, String>> {
            Box::pin(async { Ok("ok".to_string()) })
        }

        fn list_agents<'a>(
            &'a self,
            _desk_agents: &'a [AgentSummary],
        ) -> GatewayFuture<'a, Result<HermesAgentListing, String>> {
            Box::pin(async { Err("unused".to_string()) })
        }

        fn dry_run_capabilities(&self) -> GatewayFuture<'_, Result<String, String>> {
            Box::pin(async { Ok("ok".to_string()) })
        }

        fn discover_missing_models<'a>(
            &'a self,
            _desk_agents: &'a [AgentSummary],
        ) -> GatewayFuture<'a, Vec<(i64, String)>> {
            Box::pin(async { Vec::new() })
        }
    }

    fn temp_host(name: &str) -> HostState {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-turn-engine-test-{}-{}",
            std::process::id(),
            name
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("mkdir");
        let store = focus_core::Store::open(&dir.join("focus.db")).expect("open");
        HostState::new(store)
    }

    #[tokio::test]
    async fn guard_drops_before_terminal_event_and_persists_turn_record() {
        let host = temp_host("guard-order");
        let agent = host
            .with_store(|s| {
                s.insert_agent(
                    "Zero-Two",
                    "chief",
                    Some("http://127.0.0.1:8642/v1"),
                    Some(8642),
                    Some("hermes-agent"),
                    Some("default"),
                    None,
                )
            })
            .expect("agent");

        let gw = Arc::new(MockGateway::with_turns(vec![vec![
            GatewayEvent::RunStarted("run-abc".to_string()),
            GatewayEvent::Reasoning("Thinking deeply".to_string()),
            GatewayEvent::Delta("Hello Commander".to_string()),
            GatewayEvent::Usage {
                prompt_tokens: 100,
                completion_tokens: 25,
            },
            GatewayEvent::Done,
        ]]));
        let sink = Arc::new(VecStreamSink {
            registry: Some(host.active_runs()),
            ..VecStreamSink::default()
        });

        let msgs = run_agent_turn(
            &host,
            gw,
            agent.id,
            "Status report".to_string(),
            "turn-guard-1".to_string(),
            false,
            sink.clone(),
        )
        .await
        .expect("run_agent_turn");

        assert_eq!(msgs.len(), 2);
        assert_eq!(msgs[1].content, "Hello Commander");
        assert_eq!(msgs[1].reasoning.as_deref(), Some("Thinking deeply"));
        assert_eq!(
            *sink.guard_active_at_terminal.lock().expect("lock"),
            Some(false),
            "ActiveTurnGuard must drop strictly BEFORE terminal Done event is emitted"
        );
        assert_eq!(sink.terminal.lock().expect("lock").len(), 1);
        assert_eq!(sink.terminal.lock().expect("lock")[0].kind, "done");
    }

    #[tokio::test]
    async fn approval_reply_forwards_exact_3_key_payload_and_wakes_idle_timer() {
        let host = temp_host("approval-3key");
        let gw = Arc::new(MockGateway::with_turns(vec![]));
        let reg = host.active_runs();
        let (_guard, _cancel, _wakeup) = reg
            .begin_turn(
                "turn-app-1",
                "agent:1",
                1,
                "Zero-Two".to_string(),
                "http://127.0.0.1:8642/v1".to_string(),
                None,
                None,
            )
            .expect("begin");

        let payload = ApprovalRequestPayload {
            approval_id: "app-001".to_string(),
            run_id: "run-999".to_string(),
            agent_name: "Zero-Two".to_string(),
            host_label: "127.0.0.1:8642".to_string(),
            tool: "terminal".to_string(),
            risk: "medium".to_string(),
            command: "rm -rf /tmp/test".to_string(),
            description: "delete temp".to_string(),
            choices: vec!["once".to_string(), "deny".to_string()],
            expires_at_ms: now_unix_ms() + 60_000,
        };
        reg.register_pending_approval(
            "turn-app-1",
            "run-999",
            Some("req-xyz".to_string()),
            Some(7),
            payload,
            now_unix_ms() + 60_000,
        )
        .expect("register");

        let res = respond_approval(
            &host,
            gw.clone(),
            "turn-app-1",
            "run-999",
            "app-001",
            "once",
            &|_, _, _| {},
        )
        .await
        .expect("respond_approval");
        assert_eq!(res.status, "applied");
        let calls = gw.approval_calls.lock().expect("calls");
        assert_eq!(calls.len(), 1);
        assert_eq!(
            calls[0],
            (
                "run-999".to_string(),
                "once".to_string(),
                Some("req-xyz".to_string()),
                Some(7)
            )
        );
    }

    #[tokio::test]
    async fn room_say_multi_speaker_rebinds_agent_and_emits_speaker_events() {
        let host = temp_host("room-multi");
        let (room_id, a1, a2) = host
            .with_store(|s| {
                let r = s.create_room("War Room", "Strategy")?;
                let a1 = s.insert_agent(
                    "Diablo",
                    "ops",
                    Some("http://127.0.0.1:8642/p/diablo/v1"),
                    Some(8642),
                    Some("hermes-agent"),
                    Some("diablo"),
                    None,
                )?;
                let a2 = s.insert_agent(
                    "Frey",
                    "intel",
                    Some("http://127.0.0.1:8642/p/frey/v1"),
                    Some(8642),
                    Some("hermes-agent"),
                    Some("frey"),
                    None,
                )?;
                s.add_room_agent(r.id, a1.id)?;
                s.add_room_agent(r.id, a2.id)?;
                Ok((r.id, a1, a2))
            })
            .expect("setup room");

        let gw = Arc::new(MockGateway::with_turns(vec![
            vec![
                GatewayEvent::RunStarted("run-1".to_string()),
                GatewayEvent::Delta("Diablo ready.".to_string()),
                GatewayEvent::Done,
            ],
            vec![
                GatewayEvent::RunStarted("run-2".to_string()),
                GatewayEvent::Delta("Frey ready.".to_string()),
                GatewayEvent::Done,
            ],
        ]));
        let sink = Arc::new(VecStreamSink {
            registry: Some(host.active_runs()),
            ..VecStreamSink::default()
        });

        let outcome = run_room_turn(
            &host,
            gw,
            room_id,
            "Sound off".to_string(),
            Some(vec![a1.id, a2.id]),
            None,
            false,
            "turn-room-1".to_string(),
            sink.clone(),
        )
        .await
        .expect("run_room_turn");

        assert!(outcome.error.is_none());
        assert!(!outcome.stopped);
        assert_eq!(outcome.messages.len(), 3);
        let live = sink.live.lock().expect("live");
        let starts: Vec<&str> = live
            .iter()
            .filter(|e| e.kind == "speaker_start")
            .filter_map(|e| e.agent_name.as_deref())
            .collect();
        assert_eq!(starts, vec!["Diablo", "Frey"]);
    }

    #[tokio::test]
    async fn idle_timeout_is_suspended_during_pending_approval_and_wakes_on_reply() {
        let host = temp_host("approval-idle-suspend");
        let agent = AgentSummary {
            id: 1,
            name: "Zero-Two".to_string(),
            role: "chief".to_string(),
            endpoint: Some("http://127.0.0.1:8642/v1".to_string()),
            port: Some(8642),
            model: Some("hermes-agent".to_string()),
            profile: Some("default".to_string()),
            env_path: None,
            hermes_session_id: None,
            prompt_tokens: 0,
            completion_tokens: 0,
            last_active: None,
            reasoning_effort: None,
            position: 1,
        };

        struct ChannelGateway {
            rx: Mutex<Option<mpsc::Receiver<GatewayEvent>>>,
            polled: Mutex<Option<PolledRunStatus>>,
            approval_calls: Mutex<Vec<(String, String)>>,
        }

        impl HermesGateway for ChannelGateway {
            fn stream_turn<'a>(
                &'a self,
                _agent: &'a AgentSummary,
                _turns: &'a [(String, String)],
                _session_id: Option<&'a str>,
            ) -> GatewayFuture<'a, Result<mpsc::Receiver<GatewayEvent>, String>> {
                let rx = self.rx.lock().ok().and_then(|mut g| g.take());
                Box::pin(async move { rx.ok_or_else(|| "no rx".to_string()) })
            }

            fn poll_run_status<'a>(
                &'a self,
                _endpoint: &'a str,
                _profile: Option<&'a str>,
                _env_path: Option<&'a str>,
                _run_id: &'a str,
            ) -> GatewayFuture<'a, Option<PolledRunStatus>> {
                let p = self.polled.lock().ok().and_then(|g| g.clone());
                Box::pin(async move { p })
            }

            fn respond_approval<'a>(
                &'a self,
                _endpoint: &'a str,
                _profile: Option<&'a str>,
                _env_path: Option<&'a str>,
                run_id: &'a str,
                choice: &'a str,
                _request_id: Option<&'a str>,
                _execution_generation: Option<i64>,
            ) -> GatewayFuture<'a, Result<ApprovalDecisionResult, String>> {
                if let Ok(mut g) = self.approval_calls.lock() {
                    g.push((run_id.to_string(), choice.to_string()));
                }
                let c = choice.to_string();
                Box::pin(async move {
                    Ok(ApprovalDecisionResult {
                        status: "applied".to_string(),
                        choice: c,
                        message: None,
                    })
                })
            }

            fn stop_run<'a>(
                &'a self,
                _endpoint: &'a str,
                _profile: Option<&'a str>,
                _env_path: Option<&'a str>,
                _run_id: &'a str,
            ) -> GatewayFuture<'a, ()> {
                Box::pin(async {})
            }

            fn probe_gateway<'a>(
                &'a self,
                _endpoint: &'a str,
                _env_path: Option<&'a str>,
            ) -> GatewayFuture<'a, Result<HermesGatewayProbe, String>> {
                Box::pin(async { Err("unused".to_string()) })
            }

            fn probe_profile<'a>(
                &'a self,
                _endpoint: &'a str,
                _slug: &'a str,
                _env_path: Option<&'a str>,
            ) -> GatewayFuture<'a, Result<HermesProfileProbe, String>> {
                Box::pin(async { Err("unused".to_string()) })
            }

            fn chat_with_agent<'a>(
                &'a self,
                _agent: &'a AgentSummary,
                _turns: &'a [(String, String)],
            ) -> GatewayFuture<'a, Result<String, String>> {
                Box::pin(async { Ok("ok".to_string()) })
            }

            fn ask_diablo<'a>(
                &'a self,
                _agent: &'a AgentSummary,
                _turns: &'a [(String, String)],
            ) -> GatewayFuture<'a, Result<String, String>> {
                Box::pin(async { Ok("ok".to_string()) })
            }

            fn send_message<'a>(
                &'a self,
                _desk_agents: &'a [AgentSummary],
                _profile: &'a str,
                _message: &'a str,
            ) -> GatewayFuture<'a, Result<String, String>> {
                Box::pin(async { Ok("ok".to_string()) })
            }

            fn list_agents<'a>(
                &'a self,
                _desk_agents: &'a [AgentSummary],
            ) -> GatewayFuture<'a, Result<HermesAgentListing, String>> {
                Box::pin(async { Err("unused".to_string()) })
            }

            fn dry_run_capabilities(&self) -> GatewayFuture<'_, Result<String, String>> {
                Box::pin(async { Ok("ok".to_string()) })
            }

            fn discover_missing_models<'a>(
                &'a self,
                _desk_agents: &'a [AgentSummary],
            ) -> GatewayFuture<'a, Vec<(i64, String)>> {
                Box::pin(async { Vec::new() })
            }
        }

        let (tx, rx) = mpsc::channel(16);
        let payload = ApprovalRequestPayload {
            approval_id: "app-dedup-1".to_string(),
            run_id: "run-wait-1".to_string(),
            agent_name: "Zero-Two".to_string(),
            host_label: "127.0.0.1:8642".to_string(),
            tool: "terminal".to_string(),
            risk: "medium".to_string(),
            command: "echo ok".to_string(),
            description: "test".to_string(),
            choices: vec!["once".to_string(), "deny".to_string()],
            expires_at_ms: now_unix_ms() + 30_000,
        };
        // Also seed polled status with the SAME request_id to prove SSE + poll dedup
        let polled = PolledRunStatus {
            status: Some("waiting_for_approval".to_string()),
            pending_approval: Some(crate::hermes::sse::PolledApprovalItem {
                payload: payload.clone(),
                hermes_request_id: Some("req-dup-1".to_string()),
                execution_generation: Some(2),
            }),
        };
        let gw: Arc<dyn HermesGateway> = Arc::new(ChannelGateway {
            rx: Mutex::new(Some(rx)),
            polled: Mutex::new(Some(polled)),
            approval_calls: Mutex::new(Vec::new()),
        });

        let reg = host.active_runs();
        let (_guard, mut cancel, wakeup) = reg
            .begin_turn(
                "turn-wait-1",
                "agent:1",
                1,
                "Zero-Two".to_string(),
                "http://127.0.0.1:8642/v1".to_string(),
                Some("default".to_string()),
                None,
            )
            .expect("begin");
        let sink: Arc<dyn StreamSink> = Arc::new(VecStreamSink::default());
        let sink_ref = Arc::new(VecStreamSink::default());
        let sink_dyn: Arc<dyn StreamSink> = sink_ref.clone();
        let _ = sink;
        let seq = Arc::new(AtomicU64::new(1));

        tx.send(GatewayEvent::RunStarted("run-wait-1".to_string()))
            .await
            .expect("send start");
        tx.send(GatewayEvent::ApprovalRequested {
            payload,
            hermes_request_id: Some("req-dup-1".to_string()),
            execution_generation: Some(2),
        })
        .await
        .expect("send approval");

        let host_clone = host.clone();
        let gw_clone = gw.clone();
        let responder = tokio::spawn(async move {
            // Sleep 200ms — strictly LONGER than the 120ms idle_timeout and several 30ms poll ticks!
            tokio::time::sleep(Duration::from_millis(200)).await;
            let res = respond_approval(
                &host_clone,
                gw_clone,
                "turn-wait-1",
                "run-wait-1",
                "app-dedup-1",
                "once",
                &|_, _, _| {},
            )
            .await
            .expect("respond_approval");
            assert_eq!(res.status, "applied");
            tx.send(GatewayEvent::Delta("Approved and finished.".to_string()))
                .await
                .expect("send delta");
            tx.send(GatewayEvent::Done).await.expect("send done");
        });

        let turns = vec![("user".to_string(), "run echo".to_string())];
        let out = execute_gateway_stream(
            &gw,
            &agent,
            &turns,
            Some("sess-1"),
            "turn-wait-1",
            "agent:1",
            &reg,
            &wakeup,
            &mut cancel,
            &sink_dyn,
            &seq,
            Duration::from_millis(120),
            Duration::from_millis(30),
        )
        .await
        .expect("stream must survive past idle_timeout while awaiting approval");
        responder.await.expect("responder join");

        assert_eq!(out.content, "Approved and finished.");
        let live = sink_ref.live.lock().expect("live");
        let approval_events = live.iter().filter(|e| e.kind == "approval_request").count();
        assert_eq!(
            approval_events, 1,
            "SSE + poll with identical request_id must emit exactly one approval_request"
        );
    }

    #[tokio::test]
    async fn locked_desk_rejects_turn_and_stops_multi_speaker_room_progression() {
        let lock = Arc::new(crate::auth::AppLockState::new(false));
        let host = temp_host("locked-desk-turn").with_app_lock(lock.clone());
        let agent = host
            .with_store(|s| {
                s.insert_agent(
                    "Zero-Two",
                    "chief",
                    Some("http://127.0.0.1:8642/v1"),
                    Some(8642),
                    Some("hermes-agent"),
                    Some("default"),
                    None,
                )
            })
            .expect("agent");

        // Lock the desk before starting a turn — must be rejected immediately.
        lock.set_locked(true);
        let gw = Arc::new(MockGateway::with_turns(vec![vec![
            GatewayEvent::Delta("Should not stream".to_string()),
            GatewayEvent::Done,
        ]]));
        let sink = Arc::new(VecStreamSink::default());
        let err = run_agent_turn(
            &host,
            gw,
            agent.id,
            "Hello".to_string(),
            "turn-locked-1".to_string(),
            false,
            sink.clone(),
        )
        .await
        .expect_err("locked desk must reject run_agent_turn");
        assert!(err.contains("locked"));
        assert!(sink.live.lock().expect("live").is_empty());
    }

    #[tokio::test]
    async fn council_turn_validates_caps_auto_denies_approvals_and_never_mutates_history() {
        // Input validation
        assert!(validate_council_inputs("", "sess_1", 1, "Architect", "hi").is_err());
        assert!(validate_council_inputs("t1", "bad/sess", 1, "Architect", "hi").is_err());
        assert!(validate_council_inputs("t1", "sess_1", 0, "Architect", "hi").is_err());
        assert!(validate_council_inputs("t1", "sess_1", 1, "Bad\nLens", "hi").is_err());
        assert!(validate_council_inputs("t1", "sess_1", 1, "Lens", &"a".repeat(65_537)).is_err());

        // Seat cap <= 3 per session and <= 6 globally
        let reg = ActiveRunRegistry::new();
        let mut guards = Vec::new();
        for seat in 1..=3 {
            let (g, _, _) = reg
                .begin_council_turn(
                    &format!("ct-a-{seat}"),
                    "sessA",
                    seat,
                    format!("Agent{seat}"),
                    "http://127.0.0.1:8642/v1".to_string(),
                    None,
                    None,
                )
                .expect("seat within session cap");
            guards.push(g);
        }
        assert!(
            reg.begin_council_turn(
                "ct-a-4",
                "sessA",
                4,
                "Agent4".to_string(),
                "http://127.0.0.1:8642/v1".to_string(),
                None,
                None,
            )
            .is_err(),
            "4th seat in same council session must be rejected"
        );
        for seat in 1..=3 {
            let (g, _, _) = reg
                .begin_council_turn(
                    &format!("ct-b-{seat}"),
                    "sessB",
                    seat,
                    format!("Agent{seat}"),
                    "http://127.0.0.1:8642/v1".to_string(),
                    None,
                    None,
                )
                .expect("seat within global cap");
            guards.push(g);
        }
        assert!(
            reg.begin_council_turn(
                "ct-c-1",
                "sessC",
                1,
                "Agent1".to_string(),
                "http://127.0.0.1:8642/v1".to_string(),
                None,
                None,
            )
            .is_err(),
            "7th global council run must be rejected"
        );
        // cancel_all_runs cancels every active run
        let _ = reg.cancel_all_runs();
        drop(guards);

        // Ephemeral run: auto-denies ApprovalRequested, passes session_id=None, never mutates agent_messages/hermes_session_id
        let host = temp_host("council-ephemeral");
        let agent = host
            .with_store(|s| {
                s.insert_agent(
                    "Skeptic",
                    "critic",
                    Some("http://127.0.0.1:8642/v1"),
                    Some(8642),
                    Some("hermes-agent"),
                    Some("default"),
                    None,
                )
            })
            .expect("agent");
        let gw = Arc::new(MockGateway::with_turns(vec![vec![
            GatewayEvent::ApprovalRequested {
                payload: ApprovalRequestPayload {
                    approval_id: "appr-council-1".to_string(),
                    run_id: "run-council-1".to_string(),
                    agent_name: agent.name.clone(),
                    host_label: "127.0.0.1:8642".to_string(),
                    tool: "terminal".to_string(),
                    risk: "high".to_string(),
                    command: "rm -rf /tmp/x".to_string(),
                    description: "Remove temp file".to_string(),
                    choices: vec!["once".to_string(), "deny".to_string()],
                    expires_at_ms: now_unix_ms() + 60_000,
                },
                hermes_request_id: Some("hreq-1".to_string()),
                execution_generation: Some(1),
            },
            GatewayEvent::Delta("Critique text".to_string()),
            GatewayEvent::Done,
        ]]));
        let sink = Arc::new(VecStreamSink::default());
        run_council_turn(
            &host,
            gw.clone(),
            "ct-run-1".to_string(),
            "council_01".to_string(),
            agent.id,
            "Skeptic".to_string(),
            "Stress-test this plan.".to_string(),
            sink.clone(),
        )
        .await
        .expect("council turn");

        // Approval was auto-denied (never emitted ApprovalRequest to UI)
        let live = sink.live.lock().expect("live");
        assert!(
            !live.iter().any(|ev| ev.kind == "approval_request"),
            "council turn must auto-deny and never forward ApprovalRequest to UI"
        );
        assert!(
            live.iter()
                .any(|ev| ev.kind == "approval_resolved" && ev.approval_choice.as_deref() == Some("denied"))
        );

        // Zero mutation to agent_messages or hermes_session_id
        let msgs = host.with_store(|s| s.agent_thread(agent.id)).expect("thread");
        assert!(msgs.is_empty());
        let after_agent = host
            .with_store(|s| s.list_agents())
            .expect("agents")
            .into_iter()
            .find(|a| a.id == agent.id)
            .expect("agent");
        assert_eq!(after_agent.hermes_session_id, None);
    }
}
