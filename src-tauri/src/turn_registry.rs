//! Unified active-turn registry, per-conversation serialization, and approval state machine.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use focus_core::PersistedToolCall;
use tokio::sync::Notify;

use crate::hermes::{self, ActiveTurnSnapshot, ApprovalRequestPayload, StreamEvent, StreamKind};

const MAX_ACTIVE_RUNS: usize = 32;
const MAX_TURN_ID_BYTES: usize = 128;
const MAX_LIVE_CONTENT_BYTES: usize = 2 * 1024 * 1024;
const MAX_LIVE_REASONING_BYTES: usize = 256 * 1024;
const MAX_LIVE_TOOLS: usize = 64;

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

/// Shared active-turn registry owned by `HostState` and passed into streaming turns.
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

pub(crate) fn now_unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_millis()).ok())
        .unwrap_or(0)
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
    ) -> Result<(ActiveTurnGuard, hermes::TurnCancel, Arc<Notify>), String> {
        let clean_turn = turn_id.trim();
        if clean_turn.is_empty() || clean_turn.len() > MAX_TURN_ID_BYTES {
            return Err("Invalid turn_id.".to_string());
        }
        let mut guard = self.inner.lock().map_err(|_| "Active run lock poisoned.".to_string())?;
        if guard.runs.len() >= MAX_ACTIVE_RUNS {
            return Err("Too many active turns running.".to_string());
        }
        if guard.runs.contains_key(clean_turn) {
            return Err("Turn ID already active".to_string());
        }
        if guard.by_target.contains_key(target_key) {
            return Err("A turn is already running for this conversation.".to_string());
        }
        let (cancel_tx, cancel_rx) = hermes::idle_cancel();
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

    /// Rebind active metadata when `room_say` advances to the next seated agent.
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
        let mut guard = self.inner.lock().map_err(|_| "Active run lock poisoned.".to_string())?;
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

    pub(crate) fn agent_context(&self, turn_id: &str) -> Option<(String, String)> {
        let guard = self.inner.lock().ok()?;
        let meta = guard.runs.get(turn_id)?;
        Some((meta.agent_name.clone(), meta.endpoint.clone()))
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
        let mut guard = self.inner.lock().map_err(|_| "Active run lock poisoned.".to_string())?;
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
        Some((pending.approval_id.clone(), pending.expires_at_ms, pending.in_flight))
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
        let mut guard = self.inner.lock().map_err(|_| "Active run lock poisoned.".to_string())?;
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
        let hermes_request_id = pending.hermes_request_id.clone();
        let execution_generation = pending.execution_generation;
        Ok(ApprovalResponseStart::Ready {
            endpoint: meta.endpoint.clone(),
            profile: meta.profile.clone(),
            env_path: meta.env_path.clone(),
            target_key: meta.target_key.clone(),
            hermes_request_id,
            execution_generation,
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
}
