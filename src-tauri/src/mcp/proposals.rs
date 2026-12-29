use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use rand::RngCore;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter};

use crate::HostState;
use crate::hermes::HermesGateway;

use super::tools::{apply_delete_direct, audit, prepare_confirm, recheck, stamp, to_text};

pub(crate) const PROPOSAL_TTL: Duration = Duration::from_secs(10 * 60);
pub(crate) const MAX_PENDING_PROPOSALS: usize = 64;
pub(crate) const MAX_RETAINED_PROPOSALS: usize = 256;
pub(crate) const STORE_CHANGED: &str = "desk://store-changed";
pub(crate) const APPROVAL_REQUESTED: &str = "desk://mcp-approval-requested";
const NO_HERMES: &str = "Hermes is not configured, so the calendar dispatch was not sent.";

pub(crate) fn proposal_expired(created: SystemTime, now: SystemTime) -> bool {
    now.duration_since(created)
        .map(|elapsed| elapsed >= PROPOSAL_TTL)
        .unwrap_or(false)
}

pub(crate) fn proposal_phase(
    created: SystemTime,
    now: SystemTime,
    decided: Option<ProposalPhase>,
) -> ProposalPhase {
    if let Some(phase) = decided {
        return phase;
    }
    if proposal_expired(created, now) {
        ProposalPhase::Expired
    } else {
        ProposalPhase::Pending
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ProposalPhase {
    Pending,
    Approving,
    Approved,
    Denied,
    Expired,
    Stale,
}

impl ProposalPhase {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Approving => "approving",
            Self::Approved => "approved",
            Self::Denied => "denied",
            Self::Expired => "expired",
            Self::Stale => "stale",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct VersionSnapshot {
    pub(crate) updated_at: String,
    pub(crate) child_count: i64,
    pub(crate) max_child_updated_at: Option<String>,
}

impl From<focus_core::McpGuard> for VersionSnapshot {
    fn from(guard: focus_core::McpGuard) -> Self {
        Self {
            updated_at: guard.updated_at,
            child_count: guard.child_count,
            max_child_updated_at: guard.max_child_updated_at,
        }
    }
}

pub(crate) fn snapshot_matches(seen: &VersionSnapshot, current: &VersionSnapshot) -> bool {
    seen.updated_at == current.updated_at
        && seen.child_count == current.child_count
        && seen.max_child_updated_at == current.max_child_updated_at
}

pub(crate) fn hex_encode(bytes: &[u8]) -> String {
    let mut text = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        use std::fmt::Write;
        let _ = write!(&mut text, "{byte:02x}");
    }
    text
}

fn fresh_id(existing: &HashMap<String, Proposal>) -> String {
    loop {
        let mut bytes = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut bytes);
        let id = hex_encode(&bytes);
        if !existing.contains_key(&id) {
            return id;
        }
    }
}

pub(crate) struct ProposalDraft {
    pub(crate) tool: String,
    pub(crate) summary: String,
    pub(crate) args_json: String,
    pub(crate) domain: String,
    pub(crate) kind: String,
    pub(crate) target_id: i64,
    pub(crate) snapshot: VersionSnapshot,
    pub(crate) actor: Option<String>,
}

#[derive(Clone)]
pub(crate) struct Proposal {
    pub(crate) id: String,
    pub(crate) tool: String,
    pub(crate) summary: String,
    pub(crate) args_json: String,
    pub(crate) domain: String,
    pub(crate) kind: String,
    pub(crate) target_id: i64,
    pub(crate) created: SystemTime,
    pub(crate) snapshot: VersionSnapshot,
    pub(crate) phase: ProposalPhase,
    pub(crate) actor: Option<String>,
}

pub(crate) fn system_time_to_rfc3339(time: SystemTime) -> String {
    let secs = time
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let ts = focus_core::UtcTimestamp {
        unix_secs: secs,
        millis: 0,
    };
    ts.to_rfc3339()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PendingProposalView {
    pub(crate) proposal_id: String,
    pub(crate) tool: String,
    pub(crate) summary: String,
    pub(crate) actor: Option<String>,
    pub(crate) created_at: String,
    pub(crate) expires_at: String,
}

pub(crate) struct ProposalQueue {
    order: VecDeque<String>,
    by_id: HashMap<String, Proposal>,
}

impl ProposalQueue {
    pub(crate) fn new() -> Self {
        Self {
            order: VecDeque::new(),
            by_id: HashMap::new(),
        }
    }

    pub(crate) fn push(&mut self, draft: ProposalDraft, created: SystemTime) -> Result<String, String> {
        self.expire(created);
        self.evict_settled_over_cap();

        let active_pending = self
            .by_id
            .values()
            .filter(|p| matches!(p.phase, ProposalPhase::Pending | ProposalPhase::Approving))
            .count();
        if active_pending >= MAX_PENDING_PROPOSALS {
            return Err("Too many pending approval proposals".to_string());
        }

        let id = fresh_id(&self.by_id);
        self.order.push_back(id.clone());
        self.by_id.insert(
            id.clone(),
            Proposal {
                id: id.clone(),
                tool: draft.tool,
                summary: draft.summary,
                args_json: draft.args_json,
                domain: draft.domain,
                kind: draft.kind,
                target_id: draft.target_id,
                created,
                snapshot: draft.snapshot,
                phase: ProposalPhase::Pending,
                actor: draft.actor,
            },
        );
        self.evict_settled_over_cap();
        Ok(id)
    }

    fn evict_settled_over_cap(&mut self) {
        if self.by_id.len() <= MAX_RETAINED_PROPOSALS {
            return;
        }
        let mut kept = VecDeque::with_capacity(self.order.len());
        while let Some(id) = self.order.pop_front() {
            let is_settled = self
                .by_id
                .get(&id)
                .is_some_and(|p| !matches!(p.phase, ProposalPhase::Pending | ProposalPhase::Approving));
            if self.by_id.len() > MAX_RETAINED_PROPOSALS && is_settled {
                self.by_id.remove(&id);
            } else {
                kept.push_back(id);
            }
        }
        self.order = kept;
    }

    fn expire(&mut self, now: SystemTime) {
        for proposal in self.by_id.values_mut() {
            if proposal.phase == ProposalPhase::Pending {
                proposal.phase = proposal_phase(proposal.created, now, None);
            }
        }
    }

    pub(crate) fn begin(&mut self, id: &str, now: SystemTime) -> Result<Proposal, String> {
        self.expire(now);
        let Some(proposal) = self.by_id.get_mut(id) else {
            return Err("No proposal with that id.".to_string());
        };
        match proposal.phase {
            ProposalPhase::Pending => {
                proposal.phase = ProposalPhase::Approving;
                Ok(proposal.clone())
            }
            ProposalPhase::Approving => Err("That proposal is already being decided.".to_string()),
            ProposalPhase::Approved => Err("That proposal was already approved.".to_string()),
            ProposalPhase::Denied => Err("That proposal was already denied.".to_string()),
            ProposalPhase::Expired => Err("That proposal expired.".to_string()),
            ProposalPhase::Stale => Err("That proposal is stale.".to_string()),
        }
    }

    pub(crate) fn finish(&mut self, id: &str, phase: ProposalPhase) -> Result<(), String> {
        let Some(proposal) = self.by_id.get_mut(id) else {
            return Err("No proposal with that id.".to_string());
        };
        proposal.phase = phase;
        Ok(())
    }

    pub(crate) fn status_json(&mut self, id: &str, now: SystemTime) -> Value {
        self.expire(now);
        match self.by_id.get(id) {
            None => json!({"status": "not_found", "proposal_id": id}),
            Some(proposal) => json!({
                "status": proposal.phase.as_str(),
                "proposal_id": proposal.id,
                "summary": proposal.summary,
            }),
        }
    }

    pub(crate) fn list_pending(&mut self, now: SystemTime) -> Vec<PendingProposalView> {
        self.expire(now);
        let mut items = Vec::new();
        for id in &self.order {
            if let Some(proposal) = self.by_id.get(id)
                && matches!(
                    proposal.phase,
                    ProposalPhase::Pending | ProposalPhase::Approving
                )
            {
                let expires = proposal.created + PROPOSAL_TTL;
                items.push(PendingProposalView {
                    proposal_id: proposal.id.clone(),
                    tool: proposal.tool.clone(),
                    summary: proposal.summary.clone(),
                    actor: proposal.actor.clone(),
                    created_at: system_time_to_rfc3339(proposal.created),
                    expires_at: system_time_to_rfc3339(expires),
                });
            }
        }
        items
    }

    #[cfg(test)]
    pub(crate) fn pending_ids(&mut self, now: SystemTime) -> Vec<String> {
        self.expire(now);
        let mut ids = Vec::new();
        for id in &self.order {
            if self
                .by_id
                .get(id)
                .is_some_and(|proposal| proposal.phase == ProposalPhase::Pending)
            {
                ids.push(id.clone());
            }
        }
        ids
    }
}

pub(crate) struct StoreChange {
    pub(crate) domain: String,
    pub(crate) action: String,
    pub(crate) ids: Vec<i64>,
    pub(crate) updated_at: String,
}

impl StoreChange {
    pub(crate) fn to_json(&self) -> Value {
        json!({
            "domain": self.domain,
            "action": self.action,
            "ids": self.ids,
            "updated_at": self.updated_at,
        })
    }
}

pub(crate) enum ConfirmFail {
    Stale,
    Message(String),
}

impl From<String> for ConfirmFail {
    fn from(msg: String) -> Self {
        Self::Message(msg)
    }
}

/// Decoupled host event sink shared by `ProposalEngine` and `McpState` (no `#[cfg(test)] DeskHandle` fork).
pub(crate) trait DeskEvents: Send + Sync {
    fn emit(&self, name: &str, payload: &Value);
}

pub(crate) struct TauriDeskEvents(pub(crate) AppHandle);

impl DeskEvents for TauriDeskEvents {
    fn emit(&self, name: &str, payload: &Value) {
        if let Err(err) = self.0.emit(name, payload.clone()) {
            eprintln!("MCP event {name} was not delivered: {err}");
        }
    }
}

/// Authoritative MCP HITL proposal engine managed on Tauri app state (`app.manage(proposal_engine)`).
/// Eliminates the dummy `McpState` construction in `approve_from_app`/`deny_from_app`.
#[derive(Clone)]
pub(crate) struct ProposalEngine {
    host: HostState,
    queue: Arc<Mutex<ProposalQueue>>,
    events: Arc<dyn DeskEvents>,
    now: Arc<dyn Fn() -> SystemTime + Send + Sync>,
}

impl ProposalEngine {
    pub(crate) fn new(
        host: HostState,
        events: Arc<dyn DeskEvents>,
        now: Arc<dyn Fn() -> SystemTime + Send + Sync>,
    ) -> Self {
        Self {
            host,
            queue: Arc::new(Mutex::new(ProposalQueue::new())),
            events,
            now,
        }
    }

    pub(crate) fn host(&self) -> &HostState {
        &self.host
    }

    pub(crate) fn events(&self) -> &Arc<dyn DeskEvents> {
        &self.events
    }

    pub(crate) fn now(&self) -> SystemTime {
        (self.now)()
    }

    fn with_queue<T>(
        &self,
        f: impl FnOnce(&mut ProposalQueue) -> Result<T, String>,
    ) -> Result<T, String> {
        let mut guard = self.queue.lock().map_err(|err| err.to_string())?;
        f(&mut guard)
    }

    pub(crate) fn status_json(&self, id: &str) -> Result<Value, String> {
        let now = self.now();
        self.with_queue(|q| Ok(q.status_json(id, now)))
    }

    pub(crate) fn list_pending(&self) -> Result<Vec<PendingProposalView>, String> {
        let now = self.now();
        self.with_queue(|q| Ok(q.list_pending(now)))
    }

    pub(crate) fn propose(
        &self,
        name: &str,
        args: &Value,
        actor: Option<&str>,
    ) -> Result<String, String> {
        let mut draft = self
            .host
            .with_store_read(|store| prepare_confirm(store, name, args))?;
        draft.actor = actor.map(str::to_string);
        let summary = draft.summary.clone();
        let args_json = draft.args_json.clone();
        let now = self.now();
        let created_at = system_time_to_rfc3339(now);
        let expires_at = system_time_to_rfc3339(now + PROPOSAL_TTL);
        let id = self.with_queue(|queue| queue.push(draft, now))?;
        let _ = self.host.with_store_local_write(|store| {
            audit(store, name, &args_json, "pending", actor);
            Ok(())
        });
        let mut payload = json!({
            "proposalId": id,
            "summary": summary,
            "tool": name,
            "createdAt": created_at,
            "expiresAt": expires_at,
        });
        if let Some(actor_label) = actor {
            payload["actor"] = Value::String(actor_label.to_string());
        }
        self.events.emit(APPROVAL_REQUESTED, &payload);
        to_text(&proposal_body("pending_approval", &id, &summary))
    }

    fn begin(&self, id: &str) -> Result<Proposal, String> {
        let now = self.now();
        self.with_queue(|queue| queue.begin(id, now))
    }

    fn settle(
        &self,
        proposal: &Proposal,
        outcome: Result<StoreChange, ConfirmFail>,
    ) -> Result<Value, String> {
        match outcome {
            Ok(change) => {
                self.with_queue(|queue| queue.finish(&proposal.id, ProposalPhase::Approved))?;
                self.events.emit(STORE_CHANGED, &change.to_json());
                Ok(proposal_body("approved", &proposal.id, &proposal.summary))
            }
            Err(ConfirmFail::Stale) => {
                self.with_queue(|queue| queue.finish(&proposal.id, ProposalPhase::Stale))?;
                let _ = self.host.with_store_local_write(|store| {
                    audit(
                        store,
                        &proposal.tool,
                        &proposal.args_json,
                        "stale",
                        proposal.actor.as_deref(),
                    );
                    Ok(())
                });
                Err("The record changed before it could be approved.".to_string())
            }
            Err(ConfirmFail::Message(message)) => {
                self.with_queue(|queue| queue.finish(&proposal.id, ProposalPhase::Pending))?;
                Err(message)
            }
        }
    }

    pub(crate) async fn approve(
        &self,
        id: &str,
        gateway: Option<Arc<dyn HermesGateway>>,
    ) -> Result<Value, String> {
        let proposal = self.begin(id)?;
        if proposal.tool == "dispatch_diablo_calendar" {
            return self.approve_diablo(proposal, gateway).await;
        }
        let make_change = |p: &Proposal| StoreChange {
            domain: p.domain.clone(),
            action: p.tool.clone(),
            ids: vec![p.target_id],
            updated_at: p.snapshot.updated_at.clone(),
        };
        let outcome: Result<StoreChange, ConfirmFail> = match proposal.tool.as_str() {
            "delete_book" => self.host.delete_book_guarded(
                proposal.target_id,
                |store| recheck(store, &proposal),
                |store| {
                    audit(
                        store,
                        &proposal.tool,
                        &proposal.args_json,
                        "approved",
                        proposal.actor.as_deref(),
                    );
                    Ok(make_change(&proposal))
                },
            ),
            "delete_book_note" => self.host.delete_book_note_guarded(
                proposal.target_id,
                |store| recheck(store, &proposal),
                |store| {
                    audit(
                        store,
                        &proposal.tool,
                        &proposal.args_json,
                        "approved",
                        proposal.actor.as_deref(),
                    );
                    Ok(make_change(&proposal))
                },
            ),
            "delete_book_highlight" => self.host.delete_book_highlight_guarded(
                proposal.target_id,
                |store| recheck(store, &proposal),
                |store| {
                    audit(
                        store,
                        &proposal.tool,
                        &proposal.args_json,
                        "approved",
                        proposal.actor.as_deref(),
                    );
                    Ok(make_change(&proposal))
                },
            ),
            "delete_agent" => self.host.delete_agent_guarded(
                proposal.target_id,
                gateway,
                |store| recheck(store, &proposal),
                |store| {
                    audit(
                        store,
                        &proposal.tool,
                        &proposal.args_json,
                        "approved",
                        proposal.actor.as_deref(),
                    );
                    Ok(make_change(&proposal))
                },
            ),
            "delete_room" => self.host.delete_room_guarded(
                proposal.target_id,
                gateway,
                |store| recheck(store, &proposal),
                |store| {
                    audit(
                        store,
                        &proposal.tool,
                        &proposal.args_json,
                        "approved",
                        proposal.actor.as_deref(),
                    );
                    Ok(make_change(&proposal))
                },
            ),
            "delete_board_template"
            | "delete_board_assignee"
            | "delete_focus_line"
            | "delete_mastery_item" => match self
                .host
                .with_store(|store| {
                    Ok(apply_delete_direct(
                        store,
                        &proposal,
                        self.host.app_data_dir(),
                    ))
                })
            {
                Ok(res) => res,
                Err(err) => Err(ConfirmFail::Message(err)),
            },
            _ => match self
                .host
                .with_store(|store| {
                    Ok(apply_delete_direct(
                        store,
                        &proposal,
                        self.host.app_data_dir(),
                    ))
                })
            {
                Ok(res) => res,
                Err(err) => Err(ConfirmFail::Message(err)),
            },
        };
        self.settle(&proposal, outcome)
    }

    async fn approve_diablo(
        &self,
        proposal: Proposal,
        gateway: Option<Arc<dyn HermesGateway>>,
    ) -> Result<Value, String> {
        let recheck_res = self
            .host
            .with_store_read(|store| Ok(recheck(store, &proposal)))?;
        if let Err(fail) = recheck_res {
            return self.settle(&proposal, Err(fail));
        }
        match dispatch_diablo_calendar_on_approve(&self.host, gateway, proposal.target_id).await {
            Ok(()) => {
                let updated_at = self
                    .host
                    .with_store_local_write(|store| {
                        audit(
                            store,
                            &proposal.tool,
                            &proposal.args_json,
                            "approved",
                            proposal.actor.as_deref(),
                        );
                        Ok(stamp(store, &proposal.kind, proposal.target_id))
                    })
                    .unwrap_or_default();
                self.settle(
                    &proposal,
                    Ok(StoreChange {
                        domain: proposal.domain.clone(),
                        action: proposal.tool.clone(),
                        ids: vec![proposal.target_id],
                        updated_at,
                    }),
                )
            }
            Err(err) => self.settle(&proposal, Err(ConfirmFail::Message(err))),
        }
    }

    pub(crate) fn deny(&self, id: &str) -> Result<Value, String> {
        let proposal = self.begin(id)?;
        let _ = self.host.with_store_local_write(|store| {
            audit(
                store,
                &proposal.tool,
                &proposal.args_json,
                "denied",
                proposal.actor.as_deref(),
            );
            Ok(())
        });
        self.with_queue(|queue| queue.finish(&proposal.id, ProposalPhase::Denied))?;
        Ok(proposal_body("denied", &proposal.id, &proposal.summary))
    }
}

pub(crate) fn proposal_body(status: &str, id: &str, summary: &str) -> Value {
    json!({
        "status": status,
        "proposal_id": id,
        "summary": summary,
    })
}

/// Runs a queued calendar dispatch. Without a Hermes gateway, nothing is sent.
pub(crate) async fn dispatch_diablo_calendar_on_approve(
    host: &HostState,
    gateway: Option<Arc<dyn HermesGateway>>,
    card_id: i64,
) -> Result<(), String> {
    let Some(gw) = gateway else {
        return Err(NO_HERMES.to_string());
    };
    crate::coordinator::confirm_diablo_card(host, Some(gw), card_id).await?;
    Ok(())
}
