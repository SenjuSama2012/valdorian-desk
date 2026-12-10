//! Hermes HTTP API client (port 8642 only). No A2A / 9900.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use focus_core::AgentSummary;
use reqwest::blocking::Client;
use serde::Deserialize;
use serde_json::json;

/// Resolve the Hermes home directory from explicit `HERMES_HOME` or `$HOME/.hermes`.
pub(crate) fn resolve_hermes_home(
    hermes_home_env: Option<&str>,
    home_env: Option<&str>,
) -> Result<PathBuf, String> {
    if let Some(value) = hermes_home_env.map(str::trim).filter(|v| !v.is_empty()) {
        return Ok(PathBuf::from(value));
    }
    if let Some(home) = home_env.map(str::trim).filter(|v| !v.is_empty()) {
        return Ok(PathBuf::from(home).join(".hermes"));
    }
    Err("Neither HERMES_HOME nor HOME is set".to_string())
}

pub(crate) fn hermes_home() -> Result<PathBuf, String> {
    resolve_hermes_home(
        std::env::var("HERMES_HOME").ok().as_deref(),
        std::env::var("HOME").ok().as_deref(),
    )
}

pub(crate) trait HermesPort: Send + Sync + 'static {
    fn ask_diablo(
        &self,
        agent: &AgentSummary,
        turns: &[(String, String)],
    ) -> Result<String, String>;
    fn chat_with_agent(
        &self,
        agent: &AgentSummary,
        turns: &[(String, String)],
    ) -> Result<String, String>;
    fn list_agents(&self, desk_agents: &[AgentSummary]) -> Result<HermesAgentListing, String>;
    fn send_message(
        &self,
        desk_agents: &[AgentSummary],
        profile: &str,
        message: &str,
    ) -> Result<String, String>;
    fn dry_run_capabilities(&self) -> Result<String, String>;
    fn discover_missing_models(&self, missing: &[AgentSummary]) -> Vec<(i64, String)>;
    fn stream_turn(
        &self,
        agent: &AgentSummary,
        turns: &[(String, String)],
        session_id: Option<&str>,
        on_event: Arc<dyn Fn(StreamEvent) + Send + Sync>,
        cancel: TurnCancel,
        turn_ctx: Option<StreamTurnContext>,
    ) -> Result<TurnText, String>;
    fn respond_approval(
        &self,
        _endpoint: &str,
        _profile: Option<&str>,
        _env_path: Option<&str>,
        _run_id: &str,
        _choice: &str,
        _request_id: Option<&str>,
        _execution_generation: Option<i64>,
    ) -> Result<ApprovalDecisionResult, String> {
        Err("Approval response is not supported by this Hermes port.".to_string())
    }
    fn stop_run(
        &self,
        _endpoint: &str,
        _profile: Option<&str>,
        _env_path: Option<&str>,
        _run_id: &str,
    ) {
    }
}

/// Optional Turn Engine context linking an active SSE stream to `ActiveRunRegistry`.
#[derive(Clone)]
pub(crate) struct StreamTurnContext {
    pub turn_id: String,
    pub registry: Arc<crate::turn_registry::ActiveRunRegistry>,
    pub approval_wakeup: Arc<tokio::sync::Notify>,
}

/// Typed approval request pushed from a Hermes `event: approval.request` SSE frame.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub(crate) struct ApprovalRequestPayload {
    pub approval_id: String,
    pub run_id: String,
    pub agent_name: String,
    pub host_label: String,
    pub tool: String,
    pub risk: String,
    pub command: String,
    pub description: String,
    pub choices: Vec<String>,
    pub expires_at_ms: i64,
}

/// Result returned to the glass after posting an approval decision to Hermes.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub(crate) struct ApprovalDecisionResult {
    pub status: String,
    pub choice: String,
    pub message: Option<String>,
}

/// Snapshot returned by `list_active_turns` to re-hydrate the frontend Turn Engine after reload/unlock.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub(crate) struct ActiveTurnSnapshot {
    pub turn_id: String,
    pub target_key: String,
    pub agent_id: i64,
    pub agent_name: String,
    pub started_at_ms: i64,
    pub content: String,
    pub reasoning: String,
    pub tool_calls: Vec<focus_core::PersistedToolCall>,
    pub pending_approval: Option<ApprovalRequestPayload>,
}

/// One piece of an OpenAI-style / Hermes chat stream.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct StreamEvent {
    pub kind: StreamKind,
    pub text: String,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub agent_name: Option<String>,
    pub tool_call: Option<focus_core::PersistedToolCall>,
    pub approval: Option<ApprovalRequestPayload>,
    pub approval_id: Option<String>,
    pub approval_choice: Option<String>,
    pub stopped: Option<bool>,
}

impl StreamEvent {
    pub(crate) fn simple(kind: StreamKind, text: String) -> Self {
        Self {
            kind,
            text,
            prompt_tokens: 0,
            completion_tokens: 0,
            agent_name: None,
            tool_call: None,
            approval: None,
            approval_id: None,
            approval_choice: None,
            stopped: None,
        }
    }

    pub(crate) fn usage(prompt_tokens: i64, completion_tokens: i64) -> Self {
        Self {
            kind: StreamKind::Usage,
            text: String::new(),
            prompt_tokens,
            completion_tokens,
            agent_name: None,
            tool_call: None,
            approval: None,
            approval_id: None,
            approval_choice: None,
            stopped: None,
        }
    }

    pub(crate) fn tool_event(kind: StreamKind, call: focus_core::PersistedToolCall) -> Self {
        Self {
            kind,
            text: call.name.clone(),
            prompt_tokens: 0,
            completion_tokens: 0,
            agent_name: None,
            tool_call: Some(call),
            approval: None,
            approval_id: None,
            approval_choice: None,
            stopped: None,
        }
    }

    pub(crate) fn approval_request(payload: ApprovalRequestPayload) -> Self {
        Self {
            kind: StreamKind::ApprovalRequest,
            text: String::new(),
            prompt_tokens: 0,
            completion_tokens: 0,
            agent_name: Some(payload.agent_name.clone()),
            tool_call: None,
            approval: Some(payload),
            approval_id: None,
            approval_choice: None,
            stopped: None,
        }
    }

    pub(crate) fn approval_resolved(approval_id: String, choice: String) -> Self {
        Self {
            kind: StreamKind::ApprovalResolved,
            text: String::new(),
            prompt_tokens: 0,
            completion_tokens: 0,
            agent_name: None,
            tool_call: None,
            approval: None,
            approval_id: Some(approval_id),
            approval_choice: Some(choice),
            stopped: None,
        }
    }

    pub(crate) fn speaker_start(agent_name: String) -> Self {
        Self {
            kind: StreamKind::SpeakerStart,
            text: String::new(),
            prompt_tokens: 0,
            completion_tokens: 0,
            agent_name: Some(agent_name),
            tool_call: None,
            approval: None,
            approval_id: None,
            approval_choice: None,
            stopped: None,
        }
    }

    pub(crate) fn step_done(agent_name: String) -> Self {
        Self {
            kind: StreamKind::StepDone,
            text: String::new(),
            prompt_tokens: 0,
            completion_tokens: 0,
            agent_name: Some(agent_name),
            tool_call: None,
            approval: None,
            approval_id: None,
            approval_choice: None,
            stopped: None,
        }
    }

    pub(crate) fn done(stopped: bool) -> Self {
        Self {
            kind: StreamKind::Done,
            text: String::new(),
            prompt_tokens: 0,
            completion_tokens: 0,
            agent_name: None,
            tool_call: None,
            approval: None,
            approval_id: None,
            approval_choice: None,
            stopped: Some(stopped),
        }
    }

    pub(crate) fn error(message: String) -> Self {
        Self {
            kind: StreamKind::Error,
            text: message,
            prompt_tokens: 0,
            completion_tokens: 0,
            agent_name: None,
            tool_call: None,
            approval: None,
            approval_id: None,
            approval_choice: None,
            stopped: None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StreamKind {
    Delta,
    Reasoning,
    Tool,
    ToolProgress,
    Status,
    Usage,
    ApprovalRequest,
    ApprovalResolved,
    SpeakerStart,
    StepDone,
    Done,
    Error,
}

/// Stop signal for one streamed turn. Sending `true` aborts the in-flight read.
pub(crate) type TurnCancel = tokio::sync::watch::Receiver<bool>;

pub(crate) fn idle_cancel() -> (tokio::sync::watch::Sender<bool>, TurnCancel) {
    tokio::sync::watch::channel(false)
}

pub(crate) fn turn_stopped(cancel: &TurnCancel) -> bool {
    *cancel.borrow()
}

/// The assistant output & Turn Record metadata collected from one streamed turn.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct TurnText {
    pub content: String,
    pub reasoning: Option<String>,
    pub tool_calls: Vec<focus_core::PersistedToolCall>,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub elapsed_ms: i64,
    pub stopped: bool,
}

/// Payload pushed to the glass while a turn is streaming.
#[derive(Clone, Debug, serde::Serialize)]
pub(crate) struct AgentStreamPayload {
    pub turn_id: String,
    pub target_key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seq: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent_name: Option<String>,
    pub kind: String,
    pub text: String,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_call: Option<focus_core::PersistedToolCall>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub approval: Option<ApprovalRequestPayload>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub approval_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub approval_choice: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stopped: Option<bool>,
}

impl AgentStreamPayload {
    pub(crate) fn from_event(turn_id: &str, target_key: &str, event: &StreamEvent) -> Self {
        let kind = match event.kind {
            StreamKind::Delta => "delta",
            StreamKind::Reasoning => "reasoning",
            StreamKind::Tool => "tool",
            StreamKind::ToolProgress => "tool_progress",
            StreamKind::Status => "status",
            StreamKind::Usage => "usage",
            StreamKind::ApprovalRequest => "approval_request",
            StreamKind::ApprovalResolved => "approval_resolved",
            StreamKind::SpeakerStart => "speaker_start",
            StreamKind::StepDone => "step_done",
            StreamKind::Done => "done",
            StreamKind::Error => "error",
        };
        Self {
            turn_id: turn_id.to_string(),
            target_key: target_key.to_string(),
            seq: None,
            agent_name: event.agent_name.clone(),
            kind: kind.to_string(),
            text: event.text.clone(),
            prompt_tokens: event.prompt_tokens,
            completion_tokens: event.completion_tokens,
            tool_call: event.tool_call.clone(),
            approval: event.approval.clone(),
            approval_id: event.approval_id.clone(),
            approval_choice: event.approval_choice.clone(),
            stopped: event.stopped,
        }
    }
}

/// Host bases for NetBird Hermes gateways.
#[derive(Clone, Debug)]
pub struct HermesConfig {
    pub mainrig_base: String,
    #[allow(dead_code)]
    pub akane_base: String,
    #[allow(dead_code)]
    pub optiplex_base: String,
    pub bearer_token: String,
    pub env_path: PathBuf,
    pub optiplex_token: Option<String>,
    pub optiplex_env_path: PathBuf,
}

/// Desk agent plus models discovered on the default API host.
#[derive(Debug, Clone, serde::Serialize)]
pub struct HermesAgentListing {
    pub desk_agents: Vec<AgentSummary>,
    pub remote_models: Vec<String>,
    pub default_api_base: String,
}

#[derive(Debug, Deserialize)]
struct ModelsList {
    data: Vec<ModelRow>,
}

#[derive(Debug, Deserialize)]
struct ModelRow {
    id: String,
}

#[derive(Debug, Deserialize)]
struct ChatCompletion {
    choices: Vec<ChatChoice>,
}

#[derive(Debug, Deserialize)]
struct ChatChoice {
    message: ChatMessage,
}

#[derive(Debug, Deserialize)]
struct ChatMessage {
    content: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Capabilities {
    object: Option<String>,
    model: Option<String>,
}

impl HermesConfig {
    /// Load from environment, then optional defaults.
    pub fn from_env() -> Result<Self, String> {
        let env_path = match std::env::var("FOCUS_HERMES_ENV") {
            Ok(path) if !path.trim().is_empty() => PathBuf::from(path),
            _ => hermes_home()?.join(".env"),
        };

        let bearer_token = std::env::var("FOCUS_HERMES_TOKEN")
            .ok()
            .filter(|t| !t.is_empty())
            .or_else(|| read_env_value(&env_path, "API_SERVER_KEY"))
            .unwrap_or_default();

        let optiplex_env_path = match std::env::var("FOCUS_HERMES_OPTIPLEX_ENV") {
            Ok(path) if !path.trim().is_empty() => PathBuf::from(path),
            _ => hermes_home()?.join("peers").join("optiplex.env"),
        };
        Ok(Self {
            mainrig_base: std::env::var("FOCUS_HERMES_MAINRIG")
                .unwrap_or_else(|_| focus_core::DEFAULT_MAINRIG_BASE.to_string()),
            akane_base: std::env::var("FOCUS_HERMES_AKANE")
                .unwrap_or_else(|_| focus_core::DEFAULT_AKANE_BASE.to_string()),
            optiplex_base: std::env::var("FOCUS_HERMES_OPTIPLEX")
                .unwrap_or_else(|_| focus_core::DEFAULT_OPTIPLEX_BASE.to_string()),
            bearer_token,
            env_path,
            optiplex_token: read_env_value(&optiplex_env_path, "API_SERVER_KEY"),
            optiplex_env_path,
        })
    }

    pub fn default_api_base(&self) -> &str {
        self.mainrig_base.trim_end_matches('/')
    }

    fn chat_url(&self, api_base: &str) -> String {
        let base = api_base.trim_end_matches('/');
        format!("{base}/chat/completions")
    }
}

#[derive(Clone)]
pub struct HermesClient {
    config: HermesConfig,
    http: Client,
    stream_http: reqwest::Client,
}

impl HermesClient {
    pub fn new(config: HermesConfig) -> Result<Self, String> {
        let resolver = Arc::new(crate::net_guard::HermesDnsResolver);
        let http = Client::builder()
            .timeout(std::time::Duration::from_secs(120))
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .dns_resolver(Arc::clone(&resolver))
            .build()
            .map_err(|e| e.to_string())?;
        let stream_http = reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(10))
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .dns_resolver(resolver)
            .build()
            .map_err(|err| err.to_string())?;
        Ok(Self {
            config,
            http,
            stream_http,
        })
    }

    pub fn from_env() -> Result<Self, String> {
        Self::new(HermesConfig::from_env()?)
    }

    pub fn bearer_token(&self) -> &str {
        &self.config.bearer_token
    }

    /// First model id Hermes reports at an agent's `/v1` base. `token` is that route's bearer.
    /// `/models` is tried first. If it has no id, `/capabilities` is used.
    pub fn reported_model(&self, endpoint: &str, token: &str) -> Result<String, String> {
        let base = endpoint.trim_end_matches('/');
        let models_url = format!("{base}/models");
        if let Some(model) = self.model_from_list(&models_url, token)? {
            return Ok(model);
        }
        let capabilities_url = format!("{base}/capabilities");
        let response = self
            .http
            .get(&capabilities_url)
            .bearer_auth(token)
            .send()
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        if !response.status().is_success() {
            return Err(format!(
                "GET {models_url} had no model and GET {capabilities_url} failed: HTTP {}",
                response.status()
            ));
        }
        let body: Capabilities = response
            .json()
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        body.model
            .filter(|model| !model.trim().is_empty())
            .ok_or_else(|| {
                format!("Hermes reported no model at {models_url} or {capabilities_url}")
            })
    }

    fn model_from_list(&self, url: &str, token: &str) -> Result<Option<String>, String> {
        let response = self
            .http
            .get(url)
            .bearer_auth(token)
            .send()
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        if !response.status().is_success() {
            return Ok(None);
        }
        let body: ModelsList = response
            .json()
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        Ok(body
            .data
            .into_iter()
            .map(|model| model.id)
            .find(|id| !id.trim().is_empty()))
    }

    /// Bearer for a named profile, from that profile's env file beside the MainRig env file.
    pub fn profile_token(&self, profile: &str) -> Option<String> {
        if profile.is_empty()
            || !profile
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
        {
            return None;
        }
        let path = self
            .config
            .env_path
            .parent()?
            .join("profiles")
            .join(profile)
            .join(".env");
        read_env_value(&path, "API_SERVER_KEY")
    }

    /// Models on the default (mainrig) host, plus desk rows from SQLite.
    pub fn list_agents(&self, desk_agents: &[AgentSummary]) -> Result<HermesAgentListing, String> {
        let url = format!("{}/v1/models", self.config.default_api_base());
        let remote_models = self.fetch_model_ids(&url)?;

        Ok(HermesAgentListing {
            desk_agents: desk_agents.to_vec(),
            remote_models,
            default_api_base: format!("{}/v1", self.config.default_api_base()),
        })
    }

    fn fetch_model_ids(&self, url: &str) -> Result<Vec<String>, String> {
        let response = self
            .http
            .get(url)
            .bearer_auth(&self.config.bearer_token)
            .send()
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;

        if !response.status().is_success() {
            return Err(format!(
                "GET {} failed: HTTP {}",
                url,
                response.status()
            ));
        }

        let body: ModelsList = response
            .json()
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        Ok(body.data.into_iter().map(|m| m.id).collect())
    }

    /// Chat completion against the agent's stored MainRig endpoint.
    pub fn chat_with_agent(
        &self,
        agent: &AgentSummary,
        turns: &[(String, String)],
    ) -> Result<String, String> {
        let endpoint = agent
            .endpoint
            .as_deref()
            .ok_or_else(|| "Endpoint must include port 8642.".to_string())?;
        let endpoint = validate_agent_endpoint(endpoint)?;
        let token = self.bearer_for(agent)?;
        let model = agent
            .model
            .clone()
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| "hermes-agent".to_string());
        let url = format!("{}/chat/completions", endpoint.trim_end_matches('/'));
        let messages: Vec<_> = turns
            .iter()
            .map(|(role, content)| json!({ "role": role, "content": content }))
            .collect();
        let response = self
            .http
            .post(&url)
            .bearer_auth(&token)
            .json(&json!({
                "model": model,
                "messages": messages,
                "stream": false
            }))
            .send()
            .map_err(|err| redact_and_cap_error(&err.to_string()))?;
        if !response.status().is_success() {
            let status = response.status();
            let text = read_capped_body(response, MAX_ERROR_BODY_BYTES);
            return Err(format_redacted_http_error(
                &format!("POST {url} failed"),
                status,
                &text,
            ));
        }
        let completion: ChatCompletion = response
            .json()
            .map_err(|err| redact_and_cap_error(&err.to_string()))?;
        completion
            .choices
            .first()
            .and_then(|choice| choice.message.content.clone())
            .ok_or_else(|| "Hermes returned no assistant content".to_string())
    }

    /// Calendar Talk. Diablo is the OptiPlex profile on port 8642, not the A2A port.
    pub fn ask_diablo(
        &self,
        agent: &AgentSummary,
        turns: &[(String, String)],
    ) -> Result<String, String> {
        if agent.id <= 0 {
            return Err("Diablo must be a stored agent.".to_string());
        }
        if turns.is_empty() || turns.iter().all(|(_, content)| content.trim().is_empty()) {
            return Err("Say something to Diablo.".to_string());
        }
        self.chat_with_agent(agent, turns)
    }

    /// Resolve an agent's `env_path` safely inside the Hermes home directory.
    fn resolve_env_path(&self, raw: &str) -> Result<PathBuf, String> {
        let root = self
            .config
            .env_path
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
            .ok_or_else(|| "Hermes home directory is not configured.".to_string())?;
        safe_env_path(root, raw)
    }

    fn bearer_for(&self, agent: &AgentSummary) -> Result<String, String> {
        self.bearer_for_parts(
            agent.endpoint.as_deref().unwrap_or(""),
            agent.profile.as_deref(),
            agent.env_path.as_deref(),
        )
    }

    fn bearer_for_parts(
        &self,
        endpoint: &str,
        profile: Option<&str>,
        env_path: Option<&str>,
    ) -> Result<String, String> {
        let root = self
            .config
            .env_path
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new(""));
        if let Some(path) = env_path.filter(|path| !path.is_empty()) {
            let resolved = self.resolve_env_path(path)?;
            return read_env_value(&resolved, "API_SERVER_KEY").ok_or_else(|| {
                format!("No API_SERVER_KEY in {}", redact_env_path(root, &resolved))
            });
        }
        if is_local_machine_url(endpoint) || same_origin(endpoint, &self.config.mainrig_base) {
            if let Some(profile) = profile.filter(|p| !p.is_empty()) {
                if let Some(token) = self.profile_token(profile) {
                    return Ok(token);
                }
            }
            let local = self.bearer_token();
            if local.is_empty() {
                return Err(
                    "No local API_SERVER_KEY found in ~/.hermes/.env. Set an API key on the gateway card."
                        .to_string(),
                );
            }
            return Ok(local.to_string());
        }
        if !self.config.optiplex_base.is_empty()
            && !same_origin(&self.config.optiplex_base, &self.config.mainrig_base)
            && same_origin(endpoint, &self.config.optiplex_base)
        {
            return self.config.optiplex_token.clone().ok_or_else(|| {
                format!(
                    "No API_SERVER_KEY in {}",
                    redact_env_path(root, &self.config.optiplex_env_path)
                )
            });
        }
        Err("No API_SERVER_KEY configured for this remote gateway. Set an API key on the gateway card.".to_string())
    }

    /// Answer an in-flight Hermes `approval.request` (`choice` must be `"once"` or `"deny"`).
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn respond_approval(
        &self,
        endpoint: &str,
        profile: Option<&str>,
        env_path: Option<&str>,
        run_id: &str,
        choice: &str,
        request_id: Option<&str>,
        execution_generation: Option<i64>,
    ) -> Result<ApprovalDecisionResult, String> {
        if choice != "once" && choice != "deny" {
            return Err("Invalid approval decision".to_string());
        }
        let clean_run_id = validate_run_id(run_id)?;
        let v1_base = validate_agent_endpoint(endpoint)?;
        let token = self.bearer_for_parts(&v1_base, profile, env_path)?;
        let url = format!("{}/runs/{clean_run_id}/approval", v1_base.trim_end_matches('/'));
        let payload = match (
            request_id.map(str::trim).filter(|id| !id.is_empty()),
            execution_generation,
        ) {
            (Some(req_id), Some(generation)) => json!({
                "choice": choice,
                "request_id": req_id,
                "execution_generation": generation,
            }),
            (Some(req_id), None) => json!({ "choice": choice, "request_id": req_id }),
            (None, _) => json!({ "choice": choice }),
        };
        let response = self
            .http
            .post(&url)
            .timeout(std::time::Duration::from_secs(15))
            .bearer_auth(&token)
            .json(&payload)
            .send()
            .map_err(|err| redact_and_cap_error(&err.to_string()))?;
        let status = response.status();
        let body = read_capped_body(response, MAX_ERROR_BODY_BYTES);
        if status.is_success() {
            return Ok(ApprovalDecisionResult {
                status: "applied".to_string(),
                choice: choice.to_string(),
                message: None,
            });
        }
        if status.as_u16() == 404 || status.as_u16() == 409 {
            return Ok(ApprovalDecisionResult {
                status: "expired".to_string(),
                choice: "expired".to_string(),
                message: Some(
                    "Approval already expired or resolved on the Hermes gateway.".to_string(),
                ),
            });
        }
        Err(format_redacted_http_error(
            "Hermes approval request failed",
            status,
            &body,
        ))
    }

    /// Best-effort poll of `GET /v1/runs/{run_id}` to surface pending approvals (or detect
    /// external resolution on Hermes Desktop) even when SSE control frames are not emitted.
    async fn poll_run_status(
        &self,
        endpoint: &str,
        token: &str,
        run_id: &str,
    ) -> Option<serde_json::Value> {
        let clean_run_id = validate_run_id(run_id).ok()?;
        let url = format!("{}/runs/{clean_run_id}", endpoint.trim_end_matches('/'));
        let resp = self
            .stream_http
            .get(&url)
            .timeout(std::time::Duration::from_secs(3))
            .bearer_auth(token)
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let text = read_capped_body_async(resp, MAX_ERROR_BODY_BYTES).await.ok()?;
        serde_json::from_str::<serde_json::Value>(&text).ok()
    }

    /// Best-effort graceful server-side stop for an active Hermes run.
    pub(crate) fn stop_run(
        &self,
        endpoint: &str,
        profile: Option<&str>,
        env_path: Option<&str>,
        run_id: &str,
    ) {
        let Ok(clean_run_id) = validate_run_id(run_id) else {
            return;
        };
        let Ok(v1_base) = validate_agent_endpoint(endpoint) else {
            return;
        };
        let Ok(token) = self.bearer_for_parts(&v1_base, profile, env_path) else {
            return;
        };
        let url = format!("{}/runs/{clean_run_id}/stop", v1_base.trim_end_matches('/'));
        if let Ok(resp) = self
            .http
            .post(&url)
            .timeout(std::time::Duration::from_secs(3))
            .bearer_auth(&token)
            .send()
        {
            let _ = read_capped_body(resp, MAX_ERROR_BODY_BYTES);
        }
    }

    /// Stream one chat completion. A non-event-stream body is read as a single JSON completion.
    pub(crate) async fn stream_chat(
        &self,
        agent: &AgentSummary,
        turns: &[(String, String)],
        session_id: Option<&str>,
        on_event: &(dyn Fn(StreamEvent) + Send + Sync),
        cancel: &mut TurnCancel,
        turn_ctx: Option<StreamTurnContext>,
    ) -> Result<TurnText, String> {
        let started = std::time::Instant::now();
        if turn_stopped(cancel) {
            return Ok(TurnText {
                stopped: true,
                elapsed_ms: elapsed_ms_since(started),
                ..TurnText::default()
            });
        }
        let endpoint = agent
            .endpoint
            .as_deref()
            .ok_or_else(|| "Endpoint must include port 8642.".to_string())?;
        let endpoint = validate_agent_endpoint(endpoint)?;
        let token = self.bearer_for(agent)?;
        let model = agent
            .model
            .clone()
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| "hermes-agent".to_string());
        let url = format!("{}/chat/completions", endpoint.trim_end_matches('/'));
        let messages: Vec<_> = turns
            .iter()
            .map(|(role, content)| json!({ "role": role, "content": content }))
            .collect();
        let mut request = self
            .stream_http
            .post(&url)
            .bearer_auth(&token)
            .json(&json!({
                "model": model,
                "messages": messages,
                "stream": true
            }));
        if let Some(session_id) = session_id.map(str::trim).filter(|value| !value.is_empty()) {
            request = request.header("X-Hermes-Session-Id", session_id);
        }
        let response = tokio::select! {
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
            sent = request.send() => sent.map_err(|err| redact_and_cap_error(&err.to_string()))?,
        };
        if !response.status().is_success() {
            let status = response.status();
            let text = read_capped_body_async(response, MAX_ERROR_BODY_BYTES)
                .await
                .unwrap_or_default();
            return Err(format_redacted_http_error(
                &format!("POST {url} failed"),
                status,
                &text,
            ));
        }
        let is_sse = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .is_some_and(|value| value.to_ascii_lowercase().contains("text/event-stream"));
        if !is_sse {
            let text = tokio::select! {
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
                body = read_capped_body_async(response, MAX_CONTENT_BYTES) => body?,
            };
            let mut turn = finish_json(&text, on_event)?;
            turn.elapsed_ms = elapsed_ms_since(started);
            return Ok(turn);
        }

        let mut response = response;
        let mut raw_buf: Vec<u8> = Vec::new();
        let mut acc = StreamAccumulator::new(agent.name.clone(), endpoint.clone(), turn_ctx.clone());
        let fallback_wakeup = Arc::new(tokio::sync::Notify::new());
        let approval_wakeup = turn_ctx
            .as_ref()
            .map(|ctx| Arc::clone(&ctx.approval_wakeup))
            .unwrap_or(fallback_wakeup);
        let mut idle_deadline =
            tokio::time::Instant::now() + std::time::Duration::from_secs(STREAM_IDLE_TIMEOUT_SECS);
        let mut run_poll_interval = tokio::time::interval(std::time::Duration::from_secs(2));
        run_poll_interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        run_poll_interval.tick().await;

        loop {
            if turn_stopped(cancel) {
                return Ok(acc.finish(true, elapsed_ms_since(started)));
            }
            let pending_deadline_ms = turn_ctx
                .as_ref()
                .and_then(|ctx| ctx.registry.pending_approval_deadline(&ctx.turn_id));
            let wait_until = if let Some((_, expires_at_ms, in_flight)) = pending_deadline_ms {
                if in_flight {
                    idle_deadline
                } else {
                    let remaining_ms = expires_at_ms
                        .saturating_sub(crate::turn_registry::now_unix_ms())
                        .clamp(10, MAX_APPROVAL_WAIT_SECS * 1000);
                    tokio::time::Instant::now()
                        + std::time::Duration::from_millis(remaining_ms as u64)
                }
            } else {
                idle_deadline
            };
            let poll_run_id = acc.current_run_id();

            let chunk = tokio::select! {
                biased;
                changed = cancel.changed() => {
                    let _ = changed;
                    return Ok(acc.finish(true, elapsed_ms_since(started)));
                }
                () = approval_wakeup.notified() => {
                    idle_deadline = tokio::time::Instant::now()
                        + std::time::Duration::from_secs(STREAM_IDLE_TIMEOUT_SECS);
                    continue;
                }
                _ = run_poll_interval.tick(), if poll_run_id.is_some() => {
                    if let Some(ref rid) = poll_run_id {
                        if let Some(status_json) = self.poll_run_status(&endpoint, &token, rid).await {
                            reconcile_polled_run_status(
                                &status_json,
                                rid,
                                &mut acc,
                                on_event,
                                &mut idle_deadline,
                            )?;
                        }
                    }
                    continue;
                }
                () = tokio::time::sleep_until(wait_until) => {
                    if let Some((_, _, in_flight)) = pending_deadline_ms {
                        if in_flight {
                            idle_deadline = tokio::time::Instant::now()
                                + std::time::Duration::from_secs(STREAM_IDLE_TIMEOUT_SECS);
                            continue;
                        }
                        if let Some(ref ctx) = turn_ctx {
                            if let Some((_, expired_id)) = ctx.registry.expire_pending_approval_if_due(
                                &ctx.turn_id,
                                crate::turn_registry::now_unix_ms(),
                            ) {
                                on_event(StreamEvent::approval_resolved(
                                    expired_id,
                                    "expired".to_string(),
                                ));
                                idle_deadline = tokio::time::Instant::now()
                                    + std::time::Duration::from_secs(STREAM_IDLE_TIMEOUT_SECS);
                                continue;
                            }
                        }
                        // Wall-clock lag or concurrent resolution — re-evaluate cleanly without killing the stream.
                        continue;
                    }
                    return Err("Hermes stream timed out waiting for output.".to_string());
                }
                chunk = response.chunk() => chunk.map_err(|err| redact_and_cap_error(&err.to_string()))?,
            };
            idle_deadline =
                tokio::time::Instant::now() + std::time::Duration::from_secs(STREAM_IDLE_TIMEOUT_SECS);

            let Some(chunk) = chunk else {
                if !raw_buf.is_empty() {
                    raw_buf.extend_from_slice(b"\n\n");
                    let _ = drain_sse_bytes(&mut raw_buf, &mut acc, on_event)?;
                }
                return Ok(acc.finish(false, elapsed_ms_since(started)));
            };
            if raw_buf.len().saturating_add(chunk.len()) > MAX_SSE_BUFFER_BYTES {
                let msg = "Hermes SSE frame exceeded 256 KiB limit.".to_string();
                on_event(StreamEvent::error(msg.clone()));
                return Err(msg);
            }
            raw_buf.extend_from_slice(&chunk);
            if !drain_sse_bytes(&mut raw_buf, &mut acc, on_event)? {
                break;
            }
        }
        Ok(acc.finish(turn_stopped(cancel), elapsed_ms_since(started)))
    }

    /// Non-streaming chat completion; `profile` is a Hermes profile slug or desk agent name.
    pub fn send_message(
        &self,
        desk_agents: &[AgentSummary],
        profile: &str,
        message: &str,
    ) -> Result<String, String> {
        let api_base = resolve_api_base(desk_agents, profile, &self.config)?;
        let model = resolve_model_id(profile, desk_agents);
        let url = self.config.chat_url(&api_base);

        let body = json!({
            "model": model,
            "messages": [{"role": "user", "content": message}],
            "stream": false
        });

        let response = self
            .http
            .post(&url)
            .bearer_auth(&self.config.bearer_token)
            .json(&body)
            .send()
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;

        if !response.status().is_success() {
            let status = response.status();
            let text = read_capped_body(response, MAX_ERROR_BODY_BYTES);
            return Err(format_redacted_http_error(
                &format!("POST {url} failed"),
                status,
                &text,
            ));
        }

        let completion: ChatCompletion = response
            .json()
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        completion
            .choices
            .first()
            .and_then(|c| c.message.content.clone())
            .ok_or_else(|| "Hermes returned no assistant content".to_string())
    }

    /// Dry-run: GET /v1/capabilities on the default host.
    pub fn dry_run_capabilities(&self) -> Result<String, String> {
        let url = format!("{}/v1/capabilities", self.config.default_api_base());
        let response = self
            .http
            .get(&url)
            .bearer_auth(&self.config.bearer_token)
            .send()
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;

        let status = response.status();
        if !status.is_success() {
            return Err(format!("dry-run GET {url} failed: HTTP {status}"));
        }

        let caps: Capabilities = response
            .json()
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        Ok(format!(
            "HTTP {} — object={:?} model={:?}",
            status, caps.object, caps.model
        ))
    }
}

#[cfg(test)]
fn diablo_endpoint(optiplex_base: &str) -> Result<String, String> {
    let host = optiplex_base.trim_end_matches('/');
    if !host.contains(":8642") {
        return Err("Diablo must be reached on port 8642.".to_string());
    }
    Ok(format!("{host}/p/diablo/v1"))
}

fn resolve_api_base(
    desk_agents: &[AgentSummary],
    profile: &str,
    config: &HermesConfig,
) -> Result<String, String> {
    if let Some(agent) = desk_agents
        .iter()
        .find(|a| a.name == profile || a.profile.as_deref() == Some(profile))
    {
        if let Some(endpoint) = &agent.endpoint {
            return Ok(endpoint.trim_end_matches('/').to_string());
        }
    }

    let slug = if profile.is_empty() || profile == "default" || profile == "Constantine Valdor" {
        None
    } else {
        Some(profile)
    };

    let host = config.mainrig_base.trim_end_matches('/');
    Ok(match slug {
        Some(s) => {
            let clean = validate_profile_slug(s)?;
            format!("{host}/p/{clean}/v1")
        }
        None => format!("{host}/v1"),
    })
}

fn resolve_model_id(profile: &str, desk_agents: &[AgentSummary]) -> String {
    if let Some(agent) = desk_agents.iter().find(|a| a.name == profile) {
        if let Some(slug) = &agent.profile {
            return slug.clone();
        }
    }
    if profile.is_empty() || profile == "default" || profile == "Constantine Valdor" {
        "hermes-agent".to_string()
    } else {
        profile.to_string()
    }
}

fn read_env_value(path: &Path, key: &str) -> Option<String> {
    let text = fs::read_to_string(path).ok()?;
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (k, v) = line.split_once('=')?;
        if k.trim() == key {
            return Some(strip_quotes(v.trim()).to_string());
        }
    }
    None
}

const STREAM_IDLE_TIMEOUT_SECS: u64 = 90;
const MAX_APPROVAL_WAIT_SECS: i64 = 900;
const DEFAULT_APPROVAL_TIMEOUT_SECS: i64 = 300;
const MAX_SSE_BUFFER_BYTES: usize = 256 * 1024;
const MAX_CONTENT_BYTES: usize = 2 * 1024 * 1024;
const MAX_REASONING_BYTES: usize = 256 * 1024;
const MAX_APPROVAL_COMMAND_BYTES: usize = 64 * 1024;
const MAX_TOOL_CALLS: usize = 64;
const MAX_TOOL_SUMMARY_BYTES: usize = 4 * 1024;
const MAX_ERROR_BODY_BYTES: usize = 16 * 1024;
const MAX_ERROR_STRING_CHARS: usize = 512;

fn elapsed_ms_since(started: std::time::Instant) -> i64 {
    i64::try_from(started.elapsed().as_millis()).unwrap_or(i64::MAX)
}

fn truncate_utf8_bytes(input: &str, max_bytes: usize) -> &str {
    if input.len() <= max_bytes {
        return input;
    }
    let mut end = max_bytes;
    while end > 0 && !input.is_char_boundary(end) {
        end -= 1;
    }
    &input[..end]
}

fn redact_and_cap_error(raw: &str) -> String {
    let scrubbed = crate::diagnostics::redact_secrets(raw);
    scrubbed
        .trim()
        .replace('\r', "")
        .chars()
        .take(MAX_ERROR_STRING_CHARS)
        .collect()
}

fn format_redacted_http_error(
    prefix: &str,
    status: reqwest::StatusCode,
    body: &str,
) -> String {
    let combined = if body.trim().is_empty() {
        format!("{prefix}: HTTP {status}")
    } else {
        format!("{prefix}: HTTP {status} {}", body.trim())
    };
    redact_and_cap_error(&combined)
}

async fn read_capped_body_async(
    mut response: reqwest::Response,
    max_bytes: usize,
) -> Result<String, String> {
    let mut buf = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|err| redact_and_cap_error(&err.to_string()))?
    {
        let remaining = max_bytes.saturating_sub(buf.len());
        if remaining == 0 {
            break;
        }
        let take = chunk.len().min(remaining);
        buf.extend_from_slice(&chunk[..take]);
        if buf.len() >= max_bytes {
            break;
        }
    }
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

/// Strictly validate a Hermes `run_id` (`1..=128`, starts with `[A-Za-z0-9_-]`,
/// contains only `[A-Za-z0-9._-]`, and forbids `..` path traversal).
pub(crate) fn validate_run_id(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 128 {
        return Err("Invalid Hermes run_id length.".to_string());
    }
    if trimmed.contains("..") {
        return Err("Invalid Hermes run_id.".to_string());
    }
    let mut chars = trimmed.chars();
    let first_ok = chars
        .next()
        .is_some_and(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-');
    let rest_ok = chars
        .all(|ch| ch.is_ascii_alphanumeric() || ch == '.' || ch == '_' || ch == '-');
    if !first_ok || !rest_ok {
        return Err("Invalid Hermes run_id characters.".to_string());
    }
    Ok(trimmed.to_string())
}

/// Generate a 128-bit CSPRNG approval identifier (32 lowercase hex chars).
pub(crate) fn generate_approval_id() -> Result<String, String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| "CSPRNG failure generating approval_id".to_string())?;
    let mut hex = String::with_capacity(32);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    Ok(hex)
}

/// Strip ANSI CSI/OSC escape sequences, control characters (except `\n` and `\t`),
/// bidi override/isolate controls, invisible zero-width separators, and Unicode Tags.
pub(crate) fn sanitize_approval_text(raw: &str) -> String {
    let chars: Vec<char> = raw.chars().collect();
    let mut out = String::with_capacity(raw.len());
    let mut i = 0;
    while i < chars.len() {
        let ch = chars[i];
        // Strip ANSI escape sequences: CSI (`ESC [ ... @-~`) and OSC (`ESC ] ... BEL|ST`)
        if ch == '\x1b' {
            if i + 1 < chars.len() && chars[i + 1] == '[' {
                i += 2;
                while i < chars.len() {
                    let c = chars[i];
                    i += 1;
                    if ('@'..='~').contains(&c) {
                        break;
                    }
                }
                continue;
            }
            if i + 1 < chars.len() && chars[i + 1] == ']' {
                i += 2;
                while i < chars.len() {
                    if chars[i] == '\x07' {
                        i += 1;
                        break;
                    }
                    if chars[i] == '\x1b' && i + 1 < chars.len() && chars[i + 1] == '\\' {
                        i += 2;
                        break;
                    }
                    i += 1;
                }
                continue;
            }
            i += 1;
            continue;
        }
        let code = ch as u32;
        let blocked_invisible = matches!(
            code,
            0x00AD
                | 0x061C
                | 0x200B..=0x200F
                | 0x2028..=0x202E
                | 0x2060
                | 0x2066..=0x2069
                | 0xFEFF
                | 0xE0000..=0xE007F
        );
        if blocked_invisible {
            i += 1;
            continue;
        }
        if ch.is_control() && ch != '\n' && ch != '\t' {
            i += 1;
            continue;
        }
        out.push(ch);
        i += 1;
    }
    out
}

fn derive_host_label(endpoint: &str) -> String {
    let Ok(parsed) = url::Url::parse(endpoint) else {
        return "local".to_string();
    };
    let host = parsed.host_str().unwrap_or("local");
    match parsed.port() {
        Some(port) => format!("{host}:{port}"),
        None => host.to_string(),
    }
}

struct StreamAccumulator {
    agent_name: String,
    endpoint: String,
    turn_ctx: Option<StreamTurnContext>,
    bound_run_id: Option<String>,
    content: String,
    content_capped: bool,
    needs_section_break: bool,
    seen_approval_requests: Vec<String>,
    reasoning: String,
    reasoning_capped: bool,
    tool_calls: Vec<focus_core::PersistedToolCall>,
    prompt_tokens: i64,
    completion_tokens: i64,
}

impl StreamAccumulator {
    fn new(agent_name: String, endpoint: String, turn_ctx: Option<StreamTurnContext>) -> Self {
        Self {
            agent_name,
            endpoint,
            turn_ctx,
            bound_run_id: None,
            content: String::new(),
            content_capped: false,
            needs_section_break: false,
            seen_approval_requests: Vec::new(),
            reasoning: String::new(),
            reasoning_capped: false,
            tool_calls: Vec::new(),
            prompt_tokens: 0,
            completion_tokens: 0,
        }
    }

    fn bind_run_id(&mut self, raw_id: &str) -> Result<String, String> {
        let valid = validate_run_id(raw_id)?;
        if let Some(ref ctx) = self.turn_ctx {
            ctx.registry.bind_run_id(&ctx.turn_id, &valid)?;
        }
        match &self.bound_run_id {
            None => {
                self.bound_run_id = Some(valid.clone());
                Ok(valid)
            }
            Some(existing) if existing == &valid => Ok(existing.clone()),
            Some(_) => Err("Run ID mismatch for active turn.".to_string()),
        }
    }

    fn current_run_id(&self) -> Option<String> {
        self.bound_run_id.clone().or_else(|| {
            self.turn_ctx
                .as_ref()
                .and_then(|ctx| ctx.registry.current_run_id(&ctx.turn_id))
        })
    }

    fn upsert_tool_call(&mut self, call: focus_core::PersistedToolCall) -> bool {
        if let Some(existing) = self.tool_calls.iter_mut().find(|c| c.id == call.id) {
            *existing = call;
            return true;
        }
        if self.tool_calls.len() >= MAX_TOOL_CALLS {
            return false;
        }
        self.tool_calls.push(call);
        true
    }

    fn finish(mut self, stopped: bool, elapsed_ms: i64) -> TurnText {
        let final_status = if stopped { "error" } else { "ok" };
        for call in &mut self.tool_calls {
            if call.status == "running" {
                call.status = final_status.to_string();
            }
            if let Some(ref summary) = call.summary {
                let scrubbed = crate::diagnostics::redact_secrets(summary);
                call.summary = Some(truncate_utf8_bytes(&scrubbed, MAX_TOOL_SUMMARY_BYTES).to_string());
            }
        }
        let reasoning = if self.reasoning.trim().is_empty() {
            None
        } else {
            let scrubbed = crate::diagnostics::redact_secrets(&self.reasoning);
            Some(truncate_utf8_bytes(&scrubbed, MAX_REASONING_BYTES).to_string())
        };
        TurnText {
            content: self.content,
            reasoning,
            tool_calls: self.tool_calls,
            prompt_tokens: self.prompt_tokens,
            completion_tokens: self.completion_tokens,
            elapsed_ms,
            stopped,
        }
    }
}

fn finish_json(
    text: &str,
    on_event: &(dyn Fn(StreamEvent) + Send + Sync),
) -> Result<TurnText, String> {
    let value: serde_json::Value = serde_json::from_str(text)
        .map_err(|err| format!("Hermes returned JSON that could not be read: {err}"))?;
    let mut acc = StreamAccumulator::new(String::new(), String::new(), None);
    apply_completion(&value, &mut acc, on_event);
    if acc.content.is_empty() && acc.reasoning.is_empty() && acc.tool_calls.is_empty() {
        return Err("Hermes returned no assistant content".to_string());
    }
    Ok(acc.finish(false, 0))
}

fn find_sse_frame_delimiter(bytes: &[u8]) -> Option<(usize, usize)> {
    let mut i = 0;
    while i + 1 < bytes.len() {
        if bytes[i] == b'\n' && bytes[i + 1] == b'\n' {
            return Some((i, 2));
        }
        if i + 3 < bytes.len()
            && bytes[i] == b'\r'
            && bytes[i + 1] == b'\n'
            && bytes[i + 2] == b'\r'
            && bytes[i + 3] == b'\n'
        {
            return Some((i, 4));
        }
        i += 1;
    }
    None
}

/// Returns `Ok(false)` when the stream sends `[DONE]`.
fn drain_sse_bytes(
    raw_buf: &mut Vec<u8>,
    acc: &mut StreamAccumulator,
    on_event: &(dyn Fn(StreamEvent) + Send + Sync),
) -> Result<bool, String> {
    while let Some((index, delim_len)) = find_sse_frame_delimiter(raw_buf) {
        let frame_bytes: Vec<u8> = raw_buf.drain(..index + delim_len).take(index).collect();
        let frame_str = match std::str::from_utf8(&frame_bytes) {
            Ok(s) => s.replace("\r\n", "\n"),
            Err(_) => String::from_utf8_lossy(&frame_bytes).replace("\r\n", "\n"),
        };
        let mut event_name: Option<String> = None;
        let mut data = String::new();
        for line in frame_str.lines() {
            let line = line.trim_end_matches('\r');
            if let Some(rest) = line.strip_prefix("event:") {
                let name = rest.trim();
                if !name.is_empty() {
                    event_name = Some(name.to_string());
                }
            } else if let Some(rest) = line.strip_prefix("data:") {
                if !data.is_empty() {
                    data.push('\n');
                }
                data.push_str(rest.trim_start());
            }
        }
        if data.trim() == "[DONE]" {
            return Ok(false);
        }
        if data.is_empty() {
            continue;
        }
        let Ok(value) = serde_json::from_str::<serde_json::Value>(&data) else {
            continue;
        };
        let effective_event = event_name
            .as_deref()
            .or_else(|| value.get("event").and_then(|v| v.as_str()));
        match effective_event {
            Some("approval.request") => {
                apply_approval_request(&value, acc, on_event)?;
            }
            Some("hermes.tool.progress") => {
                apply_tool_progress(&value, acc, on_event);
            }
            Some("hermes.status") => {
                apply_status(&value, on_event);
            }
            _ => {
                apply_completion(&value, acc, on_event);
            }
        }
    }
    Ok(true)
}

fn apply_completion(
    value: &serde_json::Value,
    acc: &mut StreamAccumulator,
    on_event: &(dyn Fn(StreamEvent) + Send + Sync),
) {
    if let Some(raw_id) = value.get("id").and_then(|v| v.as_str()) {
        if acc.bound_run_id.is_none() {
            let _ = acc.bind_run_id(raw_id);
        }
    }
    if let Some(usage) = value.get("usage") {
        if let Some(prompt) = json_i64(usage.get("prompt_tokens")) {
            acc.prompt_tokens = prompt;
        }
        if let Some(completion) = json_i64(usage.get("completion_tokens")) {
            acc.completion_tokens = completion;
        }
        on_event(StreamEvent::usage(acc.prompt_tokens, acc.completion_tokens));
    }
    let Some(choice) = value.get("choices").and_then(|choices| choices.get(0)) else {
        return;
    };
    let Some(delta) = choice.get("delta").or_else(|| choice.get("message")) else {
        return;
    };
    if let Some(reasoning) = delta
        .get("reasoning_content")
        .or_else(|| delta.get("reasoning"))
        .or_else(|| delta.get("thinking"))
        .and_then(|item| item.as_str())
        .filter(|text| !text.is_empty())
    {
        if !acc.reasoning_capped {
            let remaining = MAX_REASONING_BYTES.saturating_sub(acc.reasoning.len());
            if remaining == 0 {
                acc.reasoning_capped = true;
            } else {
                let slice = truncate_utf8_bytes(reasoning, remaining);
                if slice.len() < reasoning.len() {
                    acc.reasoning_capped = true;
                }
                if !slice.is_empty() {
                    acc.reasoning.push_str(slice);
                    on_event(StreamEvent::simple(
                        StreamKind::Reasoning,
                        slice.to_string(),
                    ));
                }
            }
        }
    }
    if let Some(text) = delta.get("content").and_then(|item| item.as_str()) {
        if !text.is_empty() && !acc.content_capped {
            if acc.needs_section_break
                && !acc.content.trim_end().is_empty()
                && !text.trim().is_empty()
            {
                let divider = "\n\n---\n\n";
                if acc.content.len().saturating_add(divider.len()) <= MAX_CONTENT_BYTES {
                    acc.content.push_str(divider);
                    on_event(StreamEvent::simple(StreamKind::Delta, divider.to_string()));
                }
                acc.needs_section_break = false;
            }
            let remaining = MAX_CONTENT_BYTES.saturating_sub(acc.content.len());
            if remaining == 0 {
                acc.content_capped = true;
            } else {
                let slice = truncate_utf8_bytes(text, remaining);
                if slice.len() < text.len() {
                    acc.content_capped = true;
                }
                if !slice.is_empty() {
                    acc.content.push_str(slice);
                    on_event(StreamEvent::simple(StreamKind::Delta, slice.to_string()));
                }
                if acc.content_capped {
                    let notice = "\n\n[Output truncated at 2 MiB limit]";
                    acc.content.push_str(notice);
                    on_event(StreamEvent::simple(StreamKind::Delta, notice.to_string()));
                }
            }
        }
    }
    let Some(calls) = delta.get("tool_calls").and_then(|item| item.as_array()) else {
        return;
    };
    for (idx, call) in calls.iter().enumerate() {
        let Some(name) = call
            .get("function")
            .and_then(|function| function.get("name"))
            .and_then(|name| name.as_str())
            .filter(|name| !name.is_empty())
        else {
            continue;
        };
        let call_id = call
            .get("id")
            .and_then(|id| id.as_str())
            .filter(|id| !id.trim().is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| format!("tool:{name}:{idx}"));
        let persisted = focus_core::PersistedToolCall {
            id: call_id,
            name: sanitize_approval_text(name),
            status: "running".to_string(),
            summary: None,
            duration_ms: None,
        };
        if acc.upsert_tool_call(persisted.clone()) {
            on_event(StreamEvent::tool_event(StreamKind::Tool, persisted));
        }
    }
}

fn apply_tool_progress(
    value: &serde_json::Value,
    acc: &mut StreamAccumulator,
    on_event: &(dyn Fn(StreamEvent) + Send + Sync),
) {
    let name = value
        .get("tool")
        .or_else(|| value.get("name"))
        .and_then(|v| v.as_str())
        .map(sanitize_approval_text)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "tool".to_string());
    let raw_phase = value
        .get("status")
        .or_else(|| value.get("phase"))
        .and_then(|v| v.as_str())
        .unwrap_or("running")
        .to_ascii_lowercase();
    let status = match raw_phase.as_str() {
        "error" | "failed" | "fail" => "error",
        "done" | "complete" | "completed" | "ok" | "success" | "finished" => "ok",
        _ => "running",
    }
    .to_string();
    let trimmed_content = acc.content.trim_end();
    if !trimmed_content.is_empty()
        && matches!(
            trimmed_content.chars().last(),
            Some('.' | '!' | '?' | ':' | '\n' | '`' | ')' | ']')
        )
    {
        acc.needs_section_break = true;
    }
    let call_id = value
        .get("toolCallId")
        .or_else(|| value.get("call_id"))
        .or_else(|| value.get("id"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("tool:{name}:{}", acc.tool_calls.len()));
    let summary_raw = value
        .get("label")
        .or_else(|| value.get("summary"))
        .or_else(|| value.get("output"))
        .or_else(|| value.get("args"))
        .and_then(|v| {
            v.as_str()
                .map(str::to_string)
                .or_else(|| serde_json::to_string(v).ok())
        });
    let summary = summary_raw.map(|raw| {
        let clean = crate::diagnostics::redact_secrets(&sanitize_approval_text(&raw));
        truncate_utf8_bytes(&clean, MAX_TOOL_SUMMARY_BYTES).to_string()
    });
    let duration_ms = json_i64(value.get("duration_ms")).filter(|d| *d >= 0);
    let call = focus_core::PersistedToolCall {
        id: call_id,
        name,
        status,
        summary,
        duration_ms,
    };
    if acc.upsert_tool_call(call.clone()) {
        on_event(StreamEvent::tool_event(StreamKind::ToolProgress, call));
    }
}

fn apply_status(
    value: &serde_json::Value,
    on_event: &(dyn Fn(StreamEvent) + Send + Sync),
) {
    let text = value
        .get("text")
        .or_else(|| value.get("message"))
        .or_else(|| value.get("status"))
        .or_else(|| value.get("phase"))
        .and_then(|v| v.as_str())
        .map(|s| redact_and_cap_error(&sanitize_approval_text(s)))
        .unwrap_or_default();
    if !text.is_empty() {
        on_event(StreamEvent::simple(StreamKind::Status, text));
    }
}

fn extract_polled_approval(
    status_json: &serde_json::Value,
    run_id: &str,
) -> Option<serde_json::Value> {
    if let Some(controls) = status_json.get("pending_controls").and_then(|v| v.as_array()) {
        for item in controls {
            if item.get("kind").and_then(|v| v.as_str()) == Some("approval") {
                let mut obj = item.as_object().cloned().unwrap_or_default();
                obj.entry("run_id".to_string())
                    .or_insert_with(|| serde_json::Value::String(run_id.to_string()));
                return Some(serde_json::Value::Object(obj));
            }
        }
    }
    if let Some(approval) = status_json.get("approval").filter(|v| v.is_object()) {
        let mut obj = approval.as_object().cloned().unwrap_or_default();
        obj.entry("run_id".to_string())
            .or_insert_with(|| serde_json::Value::String(run_id.to_string()));
        return Some(serde_json::Value::Object(obj));
    }
    None
}

fn reconcile_polled_run_status(
    status_json: &serde_json::Value,
    run_id: &str,
    acc: &mut StreamAccumulator,
    on_event: &(dyn Fn(StreamEvent) + Send + Sync),
    idle_deadline: &mut tokio::time::Instant,
) -> Result<(), String> {
    let has_pending_in_desk = acc
        .turn_ctx
        .as_ref()
        .and_then(|ctx| ctx.registry.pending_approval_deadline(&ctx.turn_id))
        .is_some();

    if let Some(approval_val) = extract_polled_approval(status_json, run_id) {
        *idle_deadline =
            tokio::time::Instant::now() + std::time::Duration::from_secs(STREAM_IDLE_TIMEOUT_SECS);
        if has_pending_in_desk {
            return Ok(());
        }
        let req_key = approval_val
            .get("request_id")
            .or_else(|| approval_val.get("prompt_id"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if let Some(key) = req_key {
            if acc.seen_approval_requests.iter().any(|seen| seen == key) {
                return Ok(());
            }
        }
        apply_approval_request(&approval_val, acc, on_event)?;
        return Ok(());
    }

    // If Desk is holding an approval card but Hermes's canonical run projection no longer has
    // any pending approval (e.g. answered on Hermes Desktop), dismiss the stale card cleanly.
    if has_pending_in_desk
        && status_json.get("status").and_then(|v| v.as_str()) != Some("waiting_for_approval")
    {
        if let Some(ref ctx) = acc.turn_ctx {
            if let Some(cleared_id) = ctx.registry.clear_pending_approval_if_idle(&ctx.turn_id) {
                on_event(StreamEvent::approval_resolved(
                    cleared_id,
                    "external".to_string(),
                ));
                *idle_deadline = tokio::time::Instant::now()
                    + std::time::Duration::from_secs(STREAM_IDLE_TIMEOUT_SECS);
            }
        }
    }
    Ok(())
}

fn apply_approval_request(
    value: &serde_json::Value,
    acc: &mut StreamAccumulator,
    on_event: &(dyn Fn(StreamEvent) + Send + Sync),
) -> Result<(), String> {
    let candidate_run_id = value
        .get("run_id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| acc.current_run_id());
    let Some(raw_run_id) = candidate_run_id else {
        let msg = "Hermes approval request omitted run_id; refusing to render approval.".to_string();
        on_event(StreamEvent::error(msg.clone()));
        return Err(msg);
    };
    let run_id = match acc.bind_run_id(&raw_run_id) {
        Ok(id) => id,
        Err(err) => {
            on_event(StreamEvent::error(err.clone()));
            return Err(err);
        }
    };

    let raw_command = value
        .get("command")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if raw_command.len() > MAX_APPROVAL_COMMAND_BYTES {
        let msg = "Approval command exceeds 64 KiB safety cap. Inspect and respond on Hermes Desktop instead.".to_string();
        on_event(StreamEvent::error(msg.clone()));
        return Err(msg);
    }

    let hermes_request_id = value
        .get("request_id")
        .or_else(|| value.get("prompt_id"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    if let Some(ref req_id) = hermes_request_id {
        if acc.seen_approval_requests.iter().any(|seen| seen == req_id) {
            return Ok(());
        }
        if acc.seen_approval_requests.len() < 64 {
            acc.seen_approval_requests.push(req_id.clone());
        }
    }

    let execution_generation = json_i64(value.get("execution_generation"));

    let approval_id = generate_approval_id()?;
    let timeout_secs = json_i64(value.get("timeout_secs").or_else(|| value.get("timeout_s")))
        .unwrap_or(DEFAULT_APPROVAL_TIMEOUT_SECS)
        .clamp(1, MAX_APPROVAL_WAIT_SECS);
    let expires_at_ms =
        crate::turn_registry::now_unix_ms().saturating_add(timeout_secs.saturating_mul(1000));

    let choices: Vec<String> = match value.get("choices").and_then(|v| v.as_array()) {
        None => vec!["once".to_string(), "deny".to_string()],
        Some(arr) => {
            let mut filtered: Vec<String> = arr
                .iter()
                .filter_map(|v| v.as_str())
                .filter(|c| *c == "once" || *c == "deny")
                .map(str::to_string)
                .collect();
            if !filtered.iter().any(|c| c == "deny") {
                filtered.push("deny".to_string());
            }
            filtered
        }
    };

    let (agent_name, endpoint) = acc
        .turn_ctx
        .as_ref()
        .and_then(|ctx| ctx.registry.agent_context(&ctx.turn_id))
        .unwrap_or_else(|| (acc.agent_name.clone(), acc.endpoint.clone()));

    let payload = ApprovalRequestPayload {
        approval_id,
        run_id: run_id.clone(),
        agent_name: sanitize_approval_text(&agent_name),
        host_label: sanitize_approval_text(&derive_host_label(&endpoint)),
        tool: sanitize_approval_text(
            value
                .get("tool")
                .and_then(|v| v.as_str())
                .unwrap_or("terminal"),
        ),
        risk: sanitize_approval_text(
            value
                .get("risk")
                .and_then(|v| v.as_str())
                .unwrap_or("medium"),
        ),
        command: sanitize_approval_text(raw_command),
        description: sanitize_approval_text(
            value
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or(""),
        ),
        choices,
        expires_at_ms,
    };

    if let Some(ref ctx) = acc.turn_ctx {
        if let Err(err) = ctx.registry.register_pending_approval(
            &ctx.turn_id,
            &run_id,
            hermes_request_id,
            execution_generation,
            payload.clone(),
            expires_at_ms,
        ) {
            on_event(StreamEvent::error(err.clone()));
            return Err(err);
        }
    }
    on_event(StreamEvent::approval_request(payload));
    Ok(())
}

fn json_i64(value: Option<&serde_json::Value>) -> Option<i64> {
    let value = value?;
    if let Some(number) = value.as_i64() {
        return Some(number);
    }
    value.as_u64().and_then(|number| i64::try_from(number).ok())
}

fn strip_quotes(value: &str) -> &str {
    value
        .strip_prefix('"')
        .and_then(|v| v.strip_suffix('"'))
        .or_else(|| {
            value
                .strip_prefix('\'')
                .and_then(|v| v.strip_suffix('\''))
        })
        .unwrap_or(value)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};

    fn live_diablo_agent(endpoint: &str, model: &str) -> AgentSummary {
        AgentSummary {
            id: 1,
            name: "Diablo".to_string(),
            role: "calendar".to_string(),
            endpoint: Some(endpoint.to_string()),
            port: Some(8642),
            model: Some(model.to_string()),
            profile: Some("diablo".to_string()),
            env_path: None,
            last_active: None,
            hermes_session_id: None,
            prompt_tokens: 0,
            completion_tokens: 0,
        }
    }

    #[test]
    fn diablo_stays_on_port_8642() {
        assert_eq!(
            diablo_endpoint("http://192.0.2.20:8642").expect("endpoint"),
            "http://192.0.2.20:8642/p/diablo/v1"
        );
        assert!(diablo_endpoint("http://192.0.2.20:9900").is_err());
    }

    #[test]
    #[ignore = "calls OptiPlex Diablo on port 8642"]
    fn live_diablo_reply() {
        let client = HermesClient::from_env().expect("hermes env");
        let endpoint = diablo_endpoint(&client.config.optiplex_base).expect("endpoint");
        let token = client
            .config
            .optiplex_token
            .clone()
            .expect("optiplex key");
        let model = client.reported_model(&endpoint, &token).expect("model");
        eprintln!("POST {endpoint}/chat/completions model={model}");
        let reply = client
            .ask_diablo(
                &live_diablo_agent(&endpoint, &model),
                &[(
                    "user".to_string(),
                    "Reply with the single word ready.".to_string(),
                )],
            )
            .expect("diablo reply");
        eprintln!("diablo reply: {reply}");
        assert!(!reply.trim().is_empty());
    }

    #[test]
    #[ignore = "calls OptiPlex Diablo on port 8642"]
    fn live_new_session() {
        let client = HermesClient::from_env().expect("hermes env");
        let endpoint = diablo_endpoint(&client.config.optiplex_base).expect("endpoint");
        let reply = client
            .ask_diablo(
                &live_diablo_agent(&endpoint, "hermes-agent"),
                &[("user".to_string(), "/new session".to_string())],
            )
            .expect("new session");
        eprintln!("new session reply: {reply}");
        assert!(!reply.trim().is_empty());
    }

    #[test]
    fn dry_run_local_capabilities() {
        let client = match HermesClient::from_env() {
            Ok(c) if !c.config.bearer_token.trim().is_empty() => c,
            Ok(_) => {
                eprintln!("skip dry_run_local_capabilities: no local bearer token configured");
                return;
            }
            Err(err) => {
                eprintln!("skip dry_run_local_capabilities: {err}");
                return;
            }
        };

        let summary = client.dry_run_capabilities().expect("capabilities");
        assert!(summary.contains("HTTP"));
        eprintln!("dry_run (token redacted): {summary}");
    }

    #[test]
    fn parses_main_hermes_env_key() {
        let Ok(home) = hermes_home() else {
            return;
        };
        let path = home.join(".env");
        if !path.exists() {
            return;
        }
        let key = read_env_value(&path, "API_SERVER_KEY");
        assert!(key.is_some_and(|k| !k.is_empty()));
    }

    #[test]
    fn resolves_hermes_home_portably() {
        assert_eq!(
            resolve_hermes_home(Some(" /custom/hermes "), Some("/home/user")).expect("explicit"),
            PathBuf::from("/custom/hermes")
        );
        assert_eq!(
            resolve_hermes_home(Some("   "), Some("/home/user")).expect("fallback"),
            PathBuf::from("/home/user/.hermes")
        );
        assert_eq!(
            resolve_hermes_home(None, Some("/home/user")).expect("home"),
            PathBuf::from("/home/user/.hermes")
        );
        assert!(resolve_hermes_home(None, None).is_err());
        assert!(resolve_hermes_home(Some(""), Some("   ")).is_err());
    }

    #[test]
    fn discover_missing_models_reads_env_path_key() {
        let dir = std::env::temp_dir().join(format!("focus-hermes-env-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("dir");
        let key_file = dir.join("agent.env");
        std::fs::write(&key_file, "API_SERVER_KEY=from-env-file\n").expect("key");
        let main_env = dir.join("main.env");
        std::fs::write(&main_env, "API_SERVER_KEY=main-key\n").expect("main");
        let server = ModelServer::spawn(Some("from-env-file".to_string()));
        let client = client_with(&main_env, "main-key");
        let found = HermesPort::discover_missing_models(
            &client,
            &[agent(
                41,
                &server.endpoint,
                Some("gabiru"),
                Some(&key_file.display().to_string()),
            )],
        );
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(found, vec![(41, "desk-model".to_string())]);
    }

    #[test]
    fn discover_missing_models_skips_env_path_without_a_key() {
        let dir = std::env::temp_dir().join(format!("focus-hermes-empty-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("dir");
        let empty = dir.join("empty.env");
        std::fs::write(&empty, "OTHER=1\n").expect("empty");
        let main_env = dir.join("main.env");
        std::fs::write(&main_env, "API_SERVER_KEY=main-key\n").expect("main");
        let server = ModelServer::spawn(None);
        let client = client_with(&main_env, "main-key");
        let found = HermesPort::discover_missing_models(
            &client,
            &[agent(
                42,
                &server.endpoint,
                None,
                Some(&empty.display().to_string()),
            )],
        );
        let _ = std::fs::remove_dir_all(&dir);
        assert!(found.is_empty());
    }

    #[test]
    fn discover_missing_models_uses_bearer_without_an_env_path() {
        let dir = std::env::temp_dir().join(format!("focus-hermes-bearer-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("dir");
        let main_env = dir.join("main.env");
        std::fs::write(&main_env, "API_SERVER_KEY=main-key\n").expect("main");
        let server = ModelServer::spawn(Some("main-key".to_string()));
        let client = client_with(&main_env, "main-key");
        let found = HermesPort::discover_missing_models(
            &client,
            &[
                agent(43, &server.endpoint, None, None),
                agent(44, &server.endpoint, None, Some("")),
            ],
        );
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(
            found,
            vec![
                (43, "desk-model".to_string()),
                (44, "desk-model".to_string())
            ]
        );
    }

    fn client_with(env_path: &Path, bearer: &str) -> HermesClient {
        HermesClient::new(HermesConfig {
            mainrig_base: "http://127.0.0.1:9".to_string(),
            akane_base: "http://127.0.0.1:9".to_string(),
            optiplex_base: "http://127.0.0.1:9".to_string(),
            bearer_token: bearer.to_string(),
            env_path: env_path.to_path_buf(),
            optiplex_token: None,
            optiplex_env_path: env_path.to_path_buf(),
        })
        .expect("client")
    }

    fn agent(
        id: i64,
        endpoint: &str,
        profile: Option<&str>,
        env_path: Option<&str>,
    ) -> AgentSummary {
        AgentSummary {
            id,
            name: "Desk".to_string(),
            role: "agent".to_string(),
            endpoint: Some(endpoint.to_string()),
            port: Some(8642),
            model: None,
            profile: profile.map(str::to_string),
            env_path: env_path.map(str::to_string),
            last_active: None,
            hermes_session_id: None,
            prompt_tokens: 0,
            completion_tokens: 0,
        }
    }

    struct ModelServer {
        endpoint: String,
        shutdown: std::sync::Arc<std::sync::atomic::AtomicBool>,
        thread: Option<std::thread::JoinHandle<()>>,
    }

    impl ModelServer {
        fn spawn(token: Option<String>) -> Self {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
            listener.set_nonblocking(true).expect("nonblocking");
            let addr = listener.local_addr().expect("addr");
            let shutdown = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
            let flag = std::sync::Arc::clone(&shutdown);
            let thread = std::thread::spawn(move || {
                use std::io::{Read, Write};
                use std::sync::atomic::Ordering;
                while !flag.load(Ordering::SeqCst) {
                    match listener.accept() {
                        Ok((mut stream, _)) => {
                            let _ =
                                stream.set_read_timeout(Some(std::time::Duration::from_secs(2)));
                            let mut request = Vec::new();
                            let mut buf = [0_u8; 2048];
                            loop {
                                match stream.read(&mut buf) {
                                    Ok(0) => break,
                                    Ok(n) => {
                                        request.extend_from_slice(&buf[..n]);
                                        if request.windows(4).any(|window| window == b"\r\n\r\n") {
                                            break;
                                        }
                                    }
                                    Err(_) => break,
                                }
                            }
                            let text = String::from_utf8_lossy(&request);
                            let allowed = match &token {
                                Some(expected) => bearer_is(&text, expected),
                                None => true,
                            };
                            let (status, body) = if allowed {
                                ("200 OK", r#"{"data":[{"id":"desk-model"}]}"#)
                            } else {
                                ("401 Unauthorized", r#"{"error":"no"}"#)
                            };
                            let response = format!(
                                "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                                body.len()
                            );
                            let _ = stream.write_all(response.as_bytes());
                        }
                        Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                            std::thread::sleep(std::time::Duration::from_millis(5));
                        }
                        Err(_) => break,
                    }
                }
            });
            Self {
                endpoint: format!("http://{addr}/v1"),
                shutdown,
                thread: Some(thread),
            }
        }
    }

    impl Drop for ModelServer {
        fn drop(&mut self) {
            self.shutdown
                .store(true, std::sync::atomic::Ordering::SeqCst);
            if let Some(thread) = self.thread.take() {
                let _ = thread.join();
            }
        }
    }

    #[test]
    fn hermes_port_streams_sse_deltas_tool_names_and_usage() {
        let server = ChatServer::spawn(ChatMode::Sse);
        let client = streaming_client(&server.endpoint);
        let events = Arc::new(std::sync::Mutex::new(Vec::new()));
        let sink = Arc::clone(&events);
        let outcome = HermesPort::stream_turn(
            &client,
            &stream_agent(&server.endpoint),
            &[("user".to_string(), "Hi".to_string())],
            Some("sess-40"),
            Arc::new(move |event| {
                sink.lock().expect("events").push(event);
            }),
            idle_cancel().1,
            None,
        )
        .expect("stream");
        assert_eq!(outcome.content, "Hello");
        assert!(!outcome.stopped);
        assert_eq!(outcome.prompt_tokens, 11);
        assert_eq!(outcome.completion_tokens, 6);
        let saved = events.lock().expect("events");
        assert!(saved.iter().any(|event| event.kind == StreamKind::Delta && event.text == "Hel"));
        assert!(saved.iter().any(|event| event.kind == StreamKind::Delta && event.text == "lo"));
        assert!(saved
            .iter()
            .any(|event| event.kind == StreamKind::Tool && event.text == "add_board_card"));
        assert!(saved.iter().any(|event| {
            event.kind == StreamKind::Usage
                && event.prompt_tokens == 11
                && event.completion_tokens == 6
        }));
        assert_eq!(
            server.seen_session.lock().expect("session").as_deref(),
            Some("sess-40")
        );
    }

    #[test]
    fn hermes_port_reads_json_when_the_body_is_not_event_stream() {
        let server = ChatServer::spawn(ChatMode::Json);
        let client = streaming_client(&server.endpoint);
        let outcome = HermesPort::stream_turn(
            &client,
            &stream_agent(&server.endpoint),
            &[("user".to_string(), "Hi".to_string())],
            None,
            Arc::new(|_| {}),
            idle_cancel().1,
            None,
        )
        .expect("json");
        assert_eq!(outcome.content, "Plain answer");
        assert_eq!(outcome.prompt_tokens, 2);
        assert_eq!(outcome.completion_tokens, 3);
        assert!(!outcome.stopped);
        assert!(server.seen_session.lock().expect("session").is_none());
    }

    #[test]
    fn hermes_port_cancel_stops_reading_the_stream() {
        let server = ChatServer::spawn(ChatMode::Slow);
        let client = streaming_client(&server.endpoint);
        let (stop, cancel) = idle_cancel();
        let outcome = HermesPort::stream_turn(
            &client,
            &stream_agent(&server.endpoint),
            &[("user".to_string(), "Hi".to_string())],
            Some("sess-stop"),
            Arc::new(move |event| {
                if event.kind == StreamKind::Delta {
                    let _ = stop.send(true);
                }
            }),
            cancel,
            None,
        )
        .expect("cancel");
        assert!(outcome.stopped);
        assert_eq!(outcome.content, "Hello");
        assert!(!outcome.content.contains("MORE"));
    }

    fn streaming_client(endpoint: &str) -> HermesClient {
        HermesClient::new(HermesConfig {
            mainrig_base: endpoint.to_string(),
            akane_base: endpoint.to_string(),
            optiplex_base: endpoint.to_string(),
            bearer_token: "main-key".to_string(),
            env_path: PathBuf::from("missing.env"),
            optiplex_token: None,
            optiplex_env_path: PathBuf::from("missing.env"),
        })
        .expect("client")
    }

    fn stream_agent(endpoint: &str) -> AgentSummary {
        agent(7, endpoint, None, None)
    }

    #[derive(Clone, Copy)]
    enum ChatMode {
        Sse,
        Json,
        Slow,
    }

    struct ChatServer {
        endpoint: String,
        seen_session: Arc<std::sync::Mutex<Option<String>>>,
        shutdown: Arc<AtomicBool>,
        thread: Option<std::thread::JoinHandle<()>>,
    }

    impl ChatServer {
        fn spawn(mode: ChatMode) -> Self {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
            listener.set_nonblocking(true).expect("nonblocking");
            let addr = listener.local_addr().expect("addr");
            let shutdown = Arc::new(AtomicBool::new(false));
            let flag = Arc::clone(&shutdown);
            let seen_session = Arc::new(std::sync::Mutex::new(None));
            let seen = Arc::clone(&seen_session);
            let thread = std::thread::spawn(move || {
                use std::io::{Read, Write};
                while !flag.load(Ordering::SeqCst) {
                    match listener.accept() {
                        Ok((mut stream, _)) => {
                            let _ = stream.set_nodelay(true);
                            let request = read_http(&mut stream);
                            if let Ok(mut slot) = seen.lock() {
                                *slot = header_value(&request, "x-hermes-session-id");
                            }
                            match mode {
                                ChatMode::Sse => {
                                    let body = concat!(
                                        "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"Checking boards...\"}}]}\n\n",
                                        "data: {\"choices\":[{\"delta\":{\"content\":\"Hel\"}}]}\n\n",
                                        "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"function\":{\"name\":\"add_board_card\",\"arguments\":\"\"}}]}}]}\n\n",
                                        "data: {\"choices\":[{\"delta\":{\"content\":\"lo\"}}],\"usage\":{\"prompt_tokens\":11,\"completion_tokens\":6}}\n\n",
                                        "data: [DONE]\n\n",
                                    );
                                    let response = format!(
                                        "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                                        body.len()
                                    );
                                    let _ = stream.write_all(response.as_bytes());
                                }
                                ChatMode::Json => {
                                    let body = r#"{"choices":[{"message":{"content":"Plain answer"}}],"usage":{"prompt_tokens":2,"completion_tokens":3}}"#;
                                    let response = format!(
                                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                                        body.len()
                                    );
                                    let _ = stream.write_all(response.as_bytes());
                                }
                                ChatMode::Slow => {
                                    let headers = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n";
                                    let _ = stream.write_all(headers.as_bytes());
                                    write_chunk(
                                        &mut stream,
                                        "data: {\"choices\":[{\"delta\":{\"content\":\"Hello\"}}]}\n\n",
                                    );
                                    let _ = stream.flush();
                                    let _ = stream.set_read_timeout(Some(std::time::Duration::from_millis(800)));
                                    let mut probe = [0_u8; 1];
                                    let still_open = match stream.read(&mut probe) {
                                        Ok(0) => false,
                                        Err(err)
                                            if err.kind() == std::io::ErrorKind::WouldBlock
                                                || err.kind() == std::io::ErrorKind::TimedOut =>
                                        {
                                            true
                                        }
                                        Err(_) => false,
                                        Ok(_) => true,
                                    };
                                    if still_open {
                                        write_chunk(
                                            &mut stream,
                                            "data: {\"choices\":[{\"delta\":{\"content\":\" MORE\"}}]}\n\n",
                                        );
                                    }
                                    write_chunk(&mut stream, "");
                                }
                            }
                        }
                        Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                            std::thread::sleep(std::time::Duration::from_millis(5));
                        }
                        Err(_) => break,
                    }
                }
            });
            Self {
                endpoint: format!("http://{addr}/v1"),
                seen_session,
                shutdown,
                thread: Some(thread),
            }
        }
    }

    impl Drop for ChatServer {
        fn drop(&mut self) {
            self.shutdown.store(true, Ordering::SeqCst);
            if let Some(thread) = self.thread.take() {
                let _ = thread.join();
            }
        }
    }

    fn write_chunk(stream: &mut std::net::TcpStream, data: &str) {
        use std::io::Write;
        let header = format!("{:x}\r\n", data.len());
        let _ = stream.write_all(header.as_bytes());
        let _ = stream.write_all(data.as_bytes());
        let _ = stream.write_all(b"\r\n");
        let _ = stream.flush();
    }

    fn read_http(stream: &mut std::net::TcpStream) -> String {
        use std::io::Read;
        let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(2)));
        let mut request = Vec::new();
        let mut buf = [0_u8; 2048];
        loop {
            match stream.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    request.extend_from_slice(&buf[..n]);
                    if let Some(header_end) = request.windows(4).position(|window| window == b"\r\n\r\n") {
                        let headers = String::from_utf8_lossy(&request[..header_end]);
                        let length = content_length(&headers);
                        if request.len() >= header_end + 4 + length {
                            break;
                        }
                    }
                }
                Err(_) => break,
            }
        }
        String::from_utf8_lossy(&request).into_owned()
    }

    fn content_length(headers: &str) -> usize {
        header_value(headers, "content-length")
            .and_then(|value| value.parse().ok())
            .unwrap_or(0)
    }

    fn header_value(request: &str, name: &str) -> Option<String> {
        request.lines().find_map(|line| {
            let (key, value) = line.split_once(':')?;
            if key.eq_ignore_ascii_case(name) {
                Some(value.trim().to_string())
            } else {
                None
            }
        })
    }

    #[test]
    fn relative_env_path_resolves_against_hermes_home() {
        let dir = std::env::temp_dir().join(format!(
            "valdorian-hermes-rel-env-{}",
            std::process::id()
        ));
        let peers_dir = dir.join("peers");
        std::fs::create_dir_all(&peers_dir).expect("peers dir");
        std::fs::write(peers_dir.join("optiplex.env"), "API_SERVER_KEY=diablo-rel-key\n")
            .expect("write optiplex env");
        let config = HermesConfig {
            mainrig_base: "http://127.0.0.1:8642".to_string(),
            akane_base: "http://127.0.0.1:8642".to_string(),
            optiplex_base: "http://127.0.0.1:8642".to_string(),
            bearer_token: "main-key".to_string(),
            env_path: dir.join(".env"),
            optiplex_token: None,
            optiplex_env_path: peers_dir.join("optiplex.env"),
        };
        let client = HermesClient::new(config).expect("client");
        let agent = AgentSummary {
            id: 1,
            name: "Diablo".to_string(),
            role: "calendar".to_string(),
            endpoint: Some("http://127.0.0.1:8642/v1".to_string()),
            port: Some(8642),
            profile: Some("diablo".to_string()),
            model: Some("hermes-agent".to_string()),
            env_path: Some("peers/optiplex.env".to_string()),
            hermes_session_id: None,
            prompt_tokens: 0,
            completion_tokens: 0,
            last_active: None,
        };
        assert_eq!(
            client.bearer_for(&agent).expect("bearer"),
            "diablo-rel-key"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn bearer_is(request: &str, token: &str) -> bool {
        let expected = format!("Bearer {token}");
        request.lines().any(|line| {
            let Some((name, value)) = line.split_once(':') else {
                return false;
            };
            name.eq_ignore_ascii_case("authorization") && value.trim() == expected
        })
    }
}

impl HermesPort for HermesClient {
    fn ask_diablo(
        &self,
        agent: &AgentSummary,
        turns: &[(String, String)],
    ) -> Result<String, String> {
        HermesClient::ask_diablo(self, agent, turns)
    }

    fn chat_with_agent(
        &self,
        agent: &AgentSummary,
        turns: &[(String, String)],
    ) -> Result<String, String> {
        HermesClient::chat_with_agent(self, agent, turns)
    }

    fn list_agents(&self, desk_agents: &[AgentSummary]) -> Result<HermesAgentListing, String> {
        HermesClient::list_agents(self, desk_agents)
    }

    fn send_message(
        &self,
        desk_agents: &[AgentSummary],
        profile: &str,
        message: &str,
    ) -> Result<String, String> {
        HermesClient::send_message(self, desk_agents, profile, message)
    }

    fn dry_run_capabilities(&self) -> Result<String, String> {
        HermesClient::dry_run_capabilities(self)
    }

    fn stream_turn(
        &self,
        agent: &AgentSummary,
        turns: &[(String, String)],
        session_id: Option<&str>,
        on_event: Arc<dyn Fn(StreamEvent) + Send + Sync>,
        mut cancel: TurnCancel,
        turn_ctx: Option<StreamTurnContext>,
    ) -> Result<TurnText, String> {
        let agent = agent.clone();
        let turns = turns.to_vec();
        let session_owned = session_id.map(str::to_string);
        let client = self.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        tauri::async_runtime::spawn(async move {
            let result = client
                .stream_chat(
                    &agent,
                    &turns,
                    session_owned.as_deref(),
                    on_event.as_ref(),
                    &mut cancel,
                    turn_ctx,
                )
                .await;
            let _ = tx.send(result);
        });
        match rx.recv() {
            Ok(result) => result,
            Err(_) => Err("Hermes stream ended before a result.".to_string()),
        }
    }

    fn respond_approval(
        &self,
        endpoint: &str,
        profile: Option<&str>,
        env_path: Option<&str>,
        run_id: &str,
        choice: &str,
        request_id: Option<&str>,
        execution_generation: Option<i64>,
    ) -> Result<ApprovalDecisionResult, String> {
        HermesClient::respond_approval(
            self,
            endpoint,
            profile,
            env_path,
            run_id,
            choice,
            request_id,
            execution_generation,
        )
    }

    fn stop_run(
        &self,
        endpoint: &str,
        profile: Option<&str>,
        env_path: Option<&str>,
        run_id: &str,
    ) {
        HermesClient::stop_run(self, endpoint, profile, env_path, run_id);
    }

    fn discover_missing_models(&self, missing: &[AgentSummary]) -> Vec<(i64, String)> {
        let mut discovered = Vec::new();
        for agent in missing {
            let Some(endpoint) = agent.endpoint.as_deref() else {
                continue;
            };
            if validate_agent_endpoint(endpoint).is_err() {
                continue;
            }
            let Ok(token) = self.bearer_for(agent) else {
                continue;
            };
            if token.is_empty() {
                continue;
            }
            if let Ok(model) = self.reported_model(endpoint, &token) {
                discovered.push((agent.id, model));
            }
        }
        discovered
    }
}

/// One profile entry returned by a future `GET /v1/profiles` roster endpoint.
#[derive(Debug, Clone, serde::Serialize)]
pub struct VerifiedHermesProfile {
    pub slug: String,
    pub model: String,
}

#[derive(Debug, Deserialize)]
struct RemoteProfilesList {
    data: Vec<RemoteProfileRow>,
}

#[derive(Debug, Deserialize)]
struct RemoteProfileRow {
    slug: String,
    #[serde(default)]
    model: Option<String>,
    #[serde(default)]
    #[allow(dead_code)]
    prefix: Option<String>,
}

/// Result of probing a NetBird/local/remote Hermes HTTP gateway on port 8642.
#[derive(Debug, Clone, serde::Serialize)]
pub struct HermesGatewayProbe {
    pub ok: bool,
    pub health_ok: bool,
    pub endpoint: String,
    pub latency_ms: u64,
    pub models: Vec<String>,
    pub profiles: Vec<String>,
    pub verified_profiles: Vec<VerifiedHermesProfile>,
    pub error: Option<String>,
}

/// Result of verifying one named profile via `GET {origin}/p/{slug}/v1/models`.
#[derive(Debug, Clone, serde::Serialize)]
pub struct HermesProfileProbe {
    pub ok: bool,
    pub slug: String,
    pub endpoint: String,
    pub model: Option<String>,
    pub error_code: Option<String>,
    pub error: Option<String>,
}

const MAX_PROBE_BODY_BYTES: usize = 65_536;
const MAX_VERIFIED_PROFILES: usize = 64;

fn read_capped_body(resp: reqwest::blocking::Response, max_bytes: usize) -> String {
    use std::io::Read;
    let mut buf = Vec::new();
    let _ = resp.take(max_bytes as u64).read_to_end(&mut buf);
    String::from_utf8_lossy(&buf).into_owned()
}

/// Validate a Hermes profile slug (`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`).
pub(crate) fn validate_profile_slug(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return Err("Profile slug must be 1 to 64 characters.".to_string());
    }
    let mut chars = trimmed.chars();
    let first_ok = chars
        .next()
        .is_some_and(|ch| ch.is_ascii_alphanumeric());
    let rest_ok = chars.all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_');
    if !first_ok || !rest_ok {
        return Err(
            "Profile slug must start with a letter or number and contain only letters, numbers, '-' or '_'."
                .to_string(),
        );
    }
    Ok(trimmed.to_string())
}

/// Reject trailing-dot domains and all always-blocked IP ranges via `net_guard::is_always_blocked_ip`.
fn validate_allowed_host_ip(host: &url::Host<&str>) -> Result<(), String> {
    match host {
        url::Host::Domain(domain) => {
            if domain.ends_with('.') {
                return Err("Trailing-dot hostnames are not allowed.".to_string());
            }
            if domain.trim().is_empty() {
                return Err("URL must include a valid host.".to_string());
            }
            Ok(())
        }
        url::Host::Ipv4(ip) => {
            if crate::net_guard::is_always_blocked_ip(std::net::IpAddr::V4(*ip)) {
                return Err(
                    "Unspecified, link-local, multicast, and broadcast IPv4 addresses are not allowed."
                        .to_string(),
                );
            }
            Ok(())
        }
        url::Host::Ipv6(ip) => {
            if crate::net_guard::is_always_blocked_ip(std::net::IpAddr::V6(*ip))
                || ip.to_ipv4_mapped().is_some()
            {
                return Err(
                    "Unspecified, link-local, multicast, and IPv4-mapped IPv6 addresses are not allowed."
                        .to_string(),
                );
            }
            Ok(())
        }
    }
}

fn validate_agent_endpoint_path(raw_path: &str) -> Result<String, String> {
    let lower = raw_path.to_ascii_lowercase();
    if raw_path.contains("..")
        || lower.contains("%2e")
        || lower.contains("%2f")
        || lower.contains("%5c")
    {
        return Err("Endpoint path contains forbidden traversal segments.".to_string());
    }
    let clean = raw_path.trim_end_matches('/');
    if clean == "/v1" {
        return Ok("/v1".to_string());
    }
    if let Some(rest) = clean.strip_prefix("/p/") {
        if let Some(slug) = rest.strip_suffix("/v1") {
            let valid_slug = validate_profile_slug(slug)?;
            return Ok(format!("/p/{valid_slug}/v1"));
        }
    }
    Err("Endpoint path must be /v1 or /p/<slug>/v1.".to_string())
}

fn probe_origin(parsed: &url::Url) -> Result<String, String> {
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL must include a valid host.".to_string())?;
    let port = parsed
        .port()
        .ok_or_else(|| "Hermes gateway URL must explicitly use port 8642.".to_string())?;
    Ok(format!("{}://{host}:{port}", parsed.scheme()))
}

fn discover_local_profiles(models_url: &str) -> Vec<String> {
    if !is_local_machine_url(models_url) {
        return Vec::new();
    }
    let Ok(home) = hermes_home() else {
        return Vec::new();
    };
    let profiles_dir = home.join("profiles");
    let Ok(entries) = fs::read_dir(profiles_dir) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if path.is_dir() {
                entry.file_name().to_str().map(str::to_string)
            } else {
                None
            }
        })
        .filter(|name| !name.starts_with('.'))
        .collect();
    names.sort();
    names
}

/// Strictly validate an agent's Hermes endpoint URL (http/https, no userinfo/query/fragment,
/// explicit port 8642, normalized `/v1` or `/p/<slug>/v1` path).
pub(crate) fn validate_agent_endpoint_strict(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.contains("..") {
        return Err("Endpoint path contains forbidden traversal segments.".to_string());
    }
    let parsed = url::Url::parse(trimmed)
        .map_err(|_| "Endpoint must be a valid http:// or https:// URL on port 8642.".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Endpoint must use http:// or https://.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Endpoint must not include credentials.".to_string());
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("Endpoint must not include query parameters or fragments.".to_string());
    }
    if parsed.port() != Some(8642) {
        return Err("Endpoint must include port 8642.".to_string());
    }
    let host = parsed
        .host()
        .ok_or_else(|| "Endpoint must include a valid host.".to_string())?;
    validate_allowed_host_ip(&host)?;
    let norm_path = validate_agent_endpoint_path(parsed.path())?;
    let host_str = parsed
        .host_str()
        .ok_or_else(|| "Endpoint must include a valid host.".to_string())?;
    Ok(format!("{}://{host_str}:8642{norm_path}", parsed.scheme()))
}

fn validate_agent_endpoint(raw: &str) -> Result<String, String> {
    #[cfg(test)]
    {
        let trimmed = raw.trim();
        if !trimmed.contains("..") {
            if let Ok(parsed) = url::Url::parse(trimmed) {
                if (parsed.scheme() == "http" || parsed.scheme() == "https")
                    && parsed.username().is_empty()
                    && parsed.password().is_none()
                    && parsed.query().is_none()
                    && parsed.fragment().is_none()
                    && parsed.host_str() == Some("127.0.0.1")
                {
                    if let Some(port) = parsed.port() {
                        let path = parsed.path().trim_end_matches('/');
                        if path.is_empty() {
                            return Ok(format!("{}://127.0.0.1:{port}", parsed.scheme()));
                        }
                        if let Ok(norm_path) = validate_agent_endpoint_path(parsed.path()) {
                            return Ok(format!("{}://127.0.0.1:{port}{norm_path}", parsed.scheme()));
                        }
                    }
                }
            }
        }
    }
    validate_agent_endpoint_strict(raw)
}

/// Strictly validate a Hermes gateway URL (http/https, no userinfo, explicit port 8642)
/// and normalize it to its `/models` endpoint.
pub(crate) fn validate_probe_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let mut parsed = url::Url::parse(trimmed)
        .map_err(|_| "Enter a valid http:// or https:// Hermes gateway URL.".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Hermes gateway URL must use http:// or https://.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Hermes gateway URL must not include credentials.".to_string());
    }
    if parsed.port() != Some(8642) {
        return Err("Hermes gateway URL must explicitly use port 8642.".to_string());
    }
    let host = parsed
        .host()
        .ok_or_else(|| "Hermes gateway URL must include a valid host.".to_string())?;
    validate_allowed_host_ip(&host)?;
    let clean_path = parsed.path().trim_end_matches('/');
    let target_path = if clean_path.is_empty() {
        "/v1/models".to_string()
    } else if clean_path.ends_with("/models") {
        clean_path.to_string()
    } else {
        format!("{clean_path}/models")
    };
    parsed.set_path(&target_path);
    parsed.set_query(None);
    parsed.set_fragment(None);
    Ok(parsed.to_string())
}

/// Compare two HTTP(S) URLs by exact parsed `(scheme, host, port)` origin.
pub(crate) fn same_origin(a: &str, b: &str) -> bool {
    let (Ok(ua), Ok(ub)) = (url::Url::parse(a.trim()), url::Url::parse(b.trim())) else {
        return false;
    };
    ua.scheme().eq_ignore_ascii_case(ub.scheme())
        && ua.host_str().is_some()
        && ua.host_str() == ub.host_str()
        && ua.port_or_known_default() == ub.port_or_known_default()
}

/// Returns `true` when `raw` points at loopback or an IP address assigned to a local network
/// interface on this machine (e.g. LAN, NetBird, Tailscale, or WireGuard). Fails closed to
/// loopback-only if `ip_nonlocal_bind` is enabled on the host OS.
pub(crate) fn is_local_machine_url(raw: &str) -> bool {
    let Ok(parsed) = url::Url::parse(raw.trim()) else {
        return false;
    };
    let Some(host) = parsed.host() else {
        return false;
    };
    if validate_allowed_host_ip(&host).is_err() {
        return false;
    }
    match host {
        url::Host::Domain(domain) => domain
            .trim_end_matches('.')
            .eq_ignore_ascii_case("localhost"),
        url::Host::Ipv4(ip) => {
            if ip.is_loopback() {
                return true;
            }
            // Canary bind against RFC 5737 TEST-NET-1: if this succeeds, ip_nonlocal_bind is on.
            if std::net::UdpSocket::bind((std::net::Ipv4Addr::new(192, 0, 2, 1), 0)).is_ok() {
                return false;
            }
            std::net::UdpSocket::bind((ip, 0)).is_ok()
        }
        url::Host::Ipv6(ip) => {
            if ip.is_loopback() {
                return true;
            }
            let canary = std::net::Ipv6Addr::new(0x2001, 0x0db8, 0, 0, 0, 0, 0, 1);
            if std::net::UdpSocket::bind((canary, 0)).is_ok() {
                return false;
            }
            std::net::UdpSocket::bind((ip, 0)).is_ok()
        }
    }
}

/// Format an env file path relative to `home` so OS home paths never leak in errors.
pub(crate) fn redact_env_path(home: &Path, path: &Path) -> String {
    if !home.as_os_str().is_empty() {
        if let Ok(rel) = path.strip_prefix(home) {
            let text = rel.to_string_lossy().replace('\\', "/");
            if !text.is_empty() {
                return text;
            }
        }
    }
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| ".env".to_string())
}

/// Confine an optional `env_path` inside the Hermes home directory, rejecting `..` traversal,
/// symlinks, and paths outside `home`.
pub(crate) fn safe_env_path(home: &Path, raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Env file path is empty.".to_string());
    }
    let candidate = Path::new(trimmed);
    for component in candidate.components() {
        if matches!(component, std::path::Component::ParentDir) {
            return Err("Env file path cannot contain '..'.".to_string());
        }
    }
    let joined = if candidate.is_absolute() {
        if !candidate.starts_with(home) {
            return Err("Env file path must stay inside the Hermes home directory.".to_string());
        }
        candidate.to_path_buf()
    } else {
        home.join(candidate)
    };

    if let Ok(meta) = std::fs::symlink_metadata(home) {
        if meta.file_type().is_symlink() {
            return Err("Hermes home directory cannot be a symlink.".to_string());
        }
    }

    if let Ok(rel) = joined.strip_prefix(home) {
        let mut cursor = home.to_path_buf();
        for comp in rel.components() {
            cursor.push(comp);
            match std::fs::symlink_metadata(&cursor) {
                Ok(meta) if meta.file_type().is_symlink() => {
                    return Err("Env file path cannot traverse symlinks.".to_string());
                }
                Ok(_) => {}
                Err(err) if err.kind() == std::io::ErrorKind::NotFound => break,
                Err(err) => return Err(err.to_string()),
            }
        }
    }

    if home.exists() {
        let canonical_home = std::fs::canonicalize(home).map_err(|err| err.to_string())?;
        let mut ancestor = joined.as_path();
        while !ancestor.exists() {
            let Some(parent) = ancestor.parent() else {
                break;
            };
            ancestor = parent;
        }
        if ancestor.exists() {
            let canonical_ancestor =
                std::fs::canonicalize(ancestor).map_err(|err| err.to_string())?;
            if !canonical_ancestor.starts_with(&canonical_home) {
                return Err(
                    "Env file path must stay inside the Hermes home directory.".to_string()
                );
            }
        }
    }

    Ok(joined)
}

fn resolve_probe_token(models_url: &str, env_path: Option<&str>) -> Result<Option<String>, String> {
    if let Some(raw_env) = env_path.map(str::trim).filter(|value| !value.is_empty()) {
        let home = hermes_home()?;
        let resolved = safe_env_path(&home, raw_env)?;
        let token = read_env_value(&resolved, "API_SERVER_KEY").ok_or_else(|| {
            format!(
                "No API_SERVER_KEY found in {}",
                redact_env_path(&home, &resolved)
            )
        })?;
        return Ok(Some(token));
    }
    if let Ok(optiplex_base) = std::env::var("FOCUS_HERMES_OPTIPLEX_BASE") {
        if same_origin(models_url, optiplex_base.trim()) {
            if let Ok(home) = hermes_home() {
                let optiplex_path = std::env::var("FOCUS_HERMES_OPTIPLEX_ENV")
                    .map(PathBuf::from)
                    .unwrap_or_else(|_| home.join("peers").join("optiplex.env"));
                if let Some(token) = read_env_value(&optiplex_path, "API_SERVER_KEY") {
                    return Ok(Some(token));
                }
            }
        }
    }
    let mainrig_base = std::env::var("FOCUS_HERMES_MAINRIG_BASE")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "http://127.0.0.1:8642".to_string());
    if is_local_machine_url(models_url) || same_origin(models_url, &mainrig_base) {
        if let Ok(token) = std::env::var("FOCUS_HERMES_TOKEN") {
            let clean = token.trim().to_string();
            if !clean.is_empty() {
                return Ok(Some(clean));
            }
        }
        if let Ok(home) = hermes_home() {
            let default_env = std::env::var("FOCUS_HERMES_ENV")
                .map(PathBuf::from)
                .unwrap_or_else(|_| home.join(".env"));
            if let Some(token) = read_env_value(&default_env, "API_SERVER_KEY") {
                return Ok(Some(token));
            }
        }
    }
    Ok(None)
}

fn parse_verified_profiles_json(body: &str) -> Vec<VerifiedHermesProfile> {
    let Ok(parsed) = serde_json::from_str::<RemoteProfilesList>(body) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for row in parsed.data {
        if out.len() >= MAX_VERIFIED_PROFILES {
            break;
        }
        let Ok(clean_slug) = validate_profile_slug(&row.slug) else {
            continue;
        };
        let key = clean_slug.to_ascii_lowercase();
        if !seen.insert(key) {
            continue;
        }
        let model = row
            .model
            .unwrap_or_default()
            .trim()
            .chars()
            .take(128)
            .collect::<String>();
        out.push(VerifiedHermesProfile {
            slug: clean_slug,
            model,
        });
    }
    out
}

/// Standalone two-step gateway probe (`GET /health` + `GET /v1/models` + opportunistic `GET /v1/profiles`)
/// that does not require `HermesState` initialization.
pub fn probe_gateway(endpoint: &str, env_path: Option<&str>) -> Result<HermesGatewayProbe, String> {
    let validated = validate_probe_url(endpoint)?;
    let parsed_url =
        url::Url::parse(&validated).map_err(|_| "Invalid Hermes gateway URL.".to_string())?;
    let origin = probe_origin(&parsed_url)?;
    let health_url = format!("{origin}/health");
    let root_models_url = format!("{origin}/v1/models");
    let profiles_url = format!("{origin}/v1/profiles");
    let started = std::time::Instant::now();
    let local_profiles = discover_local_profiles(&root_models_url);

    let client = Client::builder()
        .timeout(std::time::Duration::from_secs(4))
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .dns_resolver(Arc::new(crate::net_guard::HermesDnsResolver))
        .build()
        .map_err(|err| err.to_string())?;

    let health_ok = match client.get(&health_url).send() {
        Ok(resp) => {
            let ok = resp.status().is_success();
            let _ = read_capped_body(resp, 4096);
            ok
        }
        Err(_) => false,
    };

    let token = match resolve_probe_token(&root_models_url, env_path) {
        Ok(token) => token,
        Err(err) => {
            return Ok(HermesGatewayProbe {
                ok: false,
                health_ok,
                endpoint: root_models_url,
                latency_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
                models: Vec::new(),
                profiles: local_profiles,
                verified_profiles: Vec::new(),
                error: Some(err),
            });
        }
    };

    let mut request = client.get(&root_models_url);
    if let Some(ref bearer) = token {
        request = request.bearer_auth(bearer);
    }

    match request.send() {
        Ok(response) => {
            let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
            let status = response.status();
            let body = read_capped_body(response, MAX_PROBE_BODY_BYTES);
            if !status.is_success() {
                return Ok(HermesGatewayProbe {
                    ok: false,
                    health_ok,
                    endpoint: root_models_url,
                    latency_ms,
                    models: Vec::new(),
                    profiles: local_profiles,
                    verified_profiles: Vec::new(),
                    error: Some(format!("HTTP {}", status.as_u16())),
                });
            }
            let models = serde_json::from_str::<ModelsList>(&body)
                .map(|parsed| parsed.data.into_iter().map(|row| row.id).collect())
                .unwrap_or_default();

            let mut profiles_req = client.get(&profiles_url);
            if let Some(ref bearer) = token {
                profiles_req = profiles_req.bearer_auth(bearer);
            }
            let verified_profiles = match profiles_req.send() {
                Ok(resp) if resp.status().is_success() => {
                    let pbody = read_capped_body(resp, MAX_PROBE_BODY_BYTES);
                    parse_verified_profiles_json(&pbody)
                }
                _ => Vec::new(),
            };

            Ok(HermesGatewayProbe {
                ok: true,
                health_ok,
                endpoint: root_models_url,
                latency_ms,
                models,
                profiles: local_profiles,
                verified_profiles,
                error: None,
            })
        }
        Err(err) => Ok(HermesGatewayProbe {
            ok: false,
            health_ok,
            endpoint: root_models_url,
            latency_ms: u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX),
            models: Vec::new(),
            profiles: local_profiles,
            verified_profiles: Vec::new(),
            error: Some(if err.is_timeout() {
                "Timed out after 4s".to_string()
            } else {
                "Could not connect to gateway on port 8642.".to_string()
            }),
        }),
    }
}

/// Verify a single named Hermes profile via `GET {origin}/p/{slug}/v1/models` using the gateway's key.
pub fn probe_profile(
    endpoint: &str,
    slug: &str,
    env_path: Option<&str>,
) -> Result<HermesProfileProbe, String> {
    let clean_slug = validate_profile_slug(slug)?;
    let validated = validate_probe_url(endpoint)?;
    let parsed_url =
        url::Url::parse(&validated).map_err(|_| "Invalid Hermes gateway URL.".to_string())?;
    let origin = probe_origin(&parsed_url)?;
    let profile_api_base = format!("{origin}/p/{clean_slug}/v1");
    let profile_models_url = format!("{profile_api_base}/models");

    let token = match resolve_probe_token(&profile_models_url, env_path) {
        Ok(token) => token,
        Err(err) => {
            return Ok(HermesProfileProbe {
                ok: false,
                slug: clean_slug,
                endpoint: profile_api_base,
                model: None,
                error_code: Some("unauthorized".to_string()),
                error: Some(err),
            });
        }
    };

    execute_profile_probe(clean_slug, profile_api_base, &profile_models_url, token)
}

fn execute_profile_probe(
    clean_slug: String,
    profile_api_base: String,
    profile_models_url: &str,
    token: Option<String>,
) -> Result<HermesProfileProbe, String> {
    let client = Client::builder()
        .timeout(std::time::Duration::from_secs(4))
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .dns_resolver(Arc::new(crate::net_guard::HermesDnsResolver))
        .build()
        .map_err(|err| err.to_string())?;

    let mut request = client.get(profile_models_url);
    if let Some(bearer) = token {
        request = request.bearer_auth(bearer);
    }

    match request.send() {
        Ok(response) => {
            let status = response.status();
            let body = read_capped_body(response, MAX_PROBE_BODY_BYTES);
            if status.is_success() {
                let model = serde_json::from_str::<ModelsList>(&body)
                    .ok()
                    .and_then(|parsed| parsed.data.into_iter().next().map(|row| row.id))
                    .filter(|id| !id.trim().is_empty());
                return Ok(HermesProfileProbe {
                    ok: true,
                    slug: clean_slug,
                    endpoint: profile_api_base,
                    model,
                    error_code: None,
                    error: None,
                });
            }
            if status.as_u16() == 404 {
                return Ok(HermesProfileProbe {
                    ok: false,
                    slug: clean_slug,
                    endpoint: profile_api_base,
                    model: None,
                    error_code: Some("profile_unknown".to_string()),
                    error: Some(
                        "This gateway is not serving that name. It may be stopped, or it may live on another machine."
                            .to_string(),
                    ),
                });
            }
            if status.as_u16() == 401 || status.as_u16() == 403 {
                return Ok(HermesProfileProbe {
                    ok: false,
                    slug: clean_slug,
                    endpoint: profile_api_base,
                    model: None,
                    error_code: Some("unauthorized".to_string()),
                    error: Some("This profile did not accept the gateway's API key.".to_string()),
                });
            }
            Ok(HermesProfileProbe {
                ok: false,
                slug: clean_slug,
                endpoint: profile_api_base,
                model: None,
                error_code: Some("unreachable".to_string()),
                error: Some(format!("Gateway returned HTTP {} for that profile.", status.as_u16())),
            })
        }
        Err(err) => Ok(HermesProfileProbe {
            ok: false,
            slug: clean_slug,
            endpoint: profile_api_base,
            model: None,
            error_code: Some("unreachable".to_string()),
            error: Some(if err.is_timeout() {
                "Timed out verifying profile after 4s.".to_string()
            } else {
                "Could not reach profile on gateway.".to_string()
            }),
        }),
    }
}

#[cfg(test)]
mod probe_security_tests {
    use super::{safe_env_path, validate_probe_url};
    use std::path::Path;

    #[test]
    fn validate_probe_url_normalizes_valid_8642_endpoints_and_blocks_ssrf() {
        assert_eq!(
            validate_probe_url("http://192.0.2.10:8642").as_deref(),
            Ok("http://192.0.2.10:8642/v1/models")
        );
        assert_eq!(
            validate_probe_url("http://192.0.2.10:8642/p/frey/v1").as_deref(),
            Ok("http://192.0.2.10:8642/p/frey/v1/models")
        );
        assert!(validate_probe_url("http://192.0.2.10:8642@127.0.0.1:14210/v1").is_err());
        assert!(validate_probe_url("http://127.0.0.1:14210/?x=:8642").is_err());
        assert!(validate_probe_url("http://192.0.2.10:86420/v1").is_err());
        assert!(super::validate_agent_endpoint_strict("http://127.0.0.1:14210/mcp?x=:8642").is_err());
        assert!(super::validate_agent_endpoint_strict("http://user:8642@169.254.169.254/").is_err());
        assert!(super::validate_agent_endpoint_strict("http://192.0.2.10:8642/v1").is_ok());
    }

    #[test]
    fn safe_env_path_blocks_traversal_and_outside_absolute_paths() {
        let home = Path::new("/home/user/.hermes");
        assert_eq!(
            safe_env_path(home, "peers/optiplex.env").ok(),
            Some(home.join("peers/optiplex.env"))
        );
        assert!(safe_env_path(home, "../../etc/passwd").is_err());
        assert!(safe_env_path(home, "/etc/passwd").is_err());
    }

    #[test]
    fn safe_env_path_blocks_symlink_escape_and_redacts_home_path() {
        let dir = std::env::temp_dir().join(format!(
            "focus-safe-env-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        let home = dir.join("hermes");
        let peers = home.join("peers");
        std::fs::create_dir_all(&peers).expect("peers");
        let outside = dir.join("outside.env");
        std::fs::write(&outside, "API_SERVER_KEY=leak\n").expect("outside");

        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&outside, peers.join("evil.env")).expect("symlink");
            assert!(safe_env_path(&home, "peers/evil.env").is_err());
        }

        assert_eq!(
            super::redact_env_path(&home, &peers.join("optiplex.env")),
            "peers/optiplex.env"
        );
        assert_eq!(
            super::redact_env_path(&home, &outside),
            "outside.env"
        );
        assert!(super::same_origin("http://192.0.2.10:8642/v1", "http://192.0.2.10:8642"));
        assert!(!super::same_origin("http://192.0.2.10:86420/v1", "http://192.0.2.10:8642"));
        assert!(!super::same_origin("http://192.0.2.10.evil:8642/v1", "http://192.0.2.10:8642"));
        // Remote host without env_path must never receive local fallback token.
        assert_eq!(
            super::resolve_probe_token("http://192.0.2.99:8642/v1/models", None).ok(),
            Some(None)
        );

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn validate_profile_slug_and_ip_blocklist_enforce_strict_bounds() {
        assert_eq!(super::validate_profile_slug("suiren").ok().as_deref(), Some("suiren"));
        assert_eq!(super::validate_profile_slug("agent_1-a").ok().as_deref(), Some("agent_1-a"));
        assert!(super::validate_profile_slug("").is_err());
        assert!(super::validate_profile_slug("-leading").is_err());
        assert!(super::validate_profile_slug("_leading").is_err());
        assert!(super::validate_profile_slug("../etc").is_err());
        assert!(super::validate_profile_slug("a/b").is_err());
        assert!(super::validate_profile_slug("a?x=1").is_err());
        assert!(super::validate_profile_slug("a#frag").is_err());
        assert!(super::validate_profile_slug("has space").is_err());
        assert!(super::validate_profile_slug(&"a".repeat(65)).is_err());

        let cfg = super::HermesConfig {
            mainrig_base: "http://127.0.0.1:8642".to_string(),
            optiplex_base: String::new(),
            akane_base: String::new(),
            bearer_token: String::new(),
            optiplex_token: None,
            env_path: std::path::PathBuf::new(),
            optiplex_env_path: std::path::PathBuf::new(),
        };
        assert!(super::resolve_api_base(&[], "../admin", &cfg).is_err());
        assert_eq!(
            super::resolve_api_base(&[], "suiren", &cfg).ok().as_deref(),
            Some("http://127.0.0.1:8642/p/suiren/v1")
        );

        for bad in [
            "http://0.0.0.0:8642/v1",
            "http://[::]:8642/v1",
            "http://169.254.169.254:8642/v1",
            "http://[fe80::1]:8642/v1",
            "http://[::ffff:169.254.169.254]:8642/v1",
            "http://[::ffff:0.0.0.0]:8642/v1",
            "http://224.0.0.1:8642/v1",
            "http://[ff02::1]:8642/v1",
            "http://255.255.255.255:8642/v1",
        ] {
            assert!(validate_probe_url(bad).is_err(), "probe should block {bad}");
            assert!(
                super::validate_agent_endpoint_strict(bad).is_err(),
                "agent endpoint should block {bad}"
            );
            assert!(
                !super::is_local_machine_url(bad),
                "is_local_machine_url should reject {bad}"
            );
        }

        let parsed = super::parse_verified_profiles_json(
            r#"{"object":"list","data":[{"slug":"default","model":"hermes-agent","prefix":null},{"slug":"suiren","model":"suiren","prefix":"/p/suiren"},{"slug":"../evil","model":"bad"}]}"#,
        );
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].slug, "default");
        assert_eq!(parsed[1].slug, "suiren");
        assert_eq!(parsed[1].model, "suiren");
    }

    #[test]
    fn bearer_for_falls_back_on_local_profiles_and_fails_closed_on_remote() {
        let dir = std::env::temp_dir().join(format!(
            "focus-bearer-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("dir");
        let cfg = super::HermesConfig {
            mainrig_base: "http://127.0.0.1:8642".to_string(),
            optiplex_base: String::new(),
            akane_base: String::new(),
            bearer_token: "local-main-token".to_string(),
            optiplex_token: None,
            env_path: dir.join(".env"),
            optiplex_env_path: dir.join("peers").join("optiplex.env"),
        };
        let client = super::HermesClient::new(cfg).expect("client");

        let local_named = focus_core::AgentSummary {
            id: 1,
            name: "Frey".to_string(),
            role: "agent".to_string(),
            endpoint: Some("http://127.0.0.1:8642/p/frey/v1".to_string()),
            port: Some(8642),
            model: Some("frey".to_string()),
            profile: Some("frey".to_string()),
            env_path: None,
            last_active: None,
            hermes_session_id: None,
            prompt_tokens: 0,
            completion_tokens: 0,
        };
        assert_eq!(client.bearer_for(&local_named).ok().as_deref(), Some("local-main-token"));

        let remote_unconfigured = focus_core::AgentSummary {
            id: 2,
            name: "Remote".to_string(),
            role: "agent".to_string(),
            endpoint: Some("http://192.0.2.55:8642/v1".to_string()),
            port: Some(8642),
            model: Some("hermes-agent".to_string()),
            profile: None,
            env_path: None,
            last_active: None,
            hermes_session_id: None,
            prompt_tokens: 0,
            completion_tokens: 0,
        };
        assert!(client.bearer_for(&remote_unconfigured).is_err());

        // Remote-only machine (no local ~/.hermes/.env) still authenticates remote peer agents.
        let peers = dir.join("peers");
        std::fs::create_dir_all(&peers).expect("peers");
        std::fs::write(peers.join("remote.env"), "API_SERVER_KEY=remote-secret\n").expect("write");
        let remote_only_client = super::HermesClient::new(super::HermesConfig {
            mainrig_base: "http://127.0.0.1:8642".to_string(),
            optiplex_base: String::new(),
            akane_base: String::new(),
            bearer_token: String::new(),
            optiplex_token: None,
            env_path: dir.join(".env"),
            optiplex_env_path: peers.join("optiplex.env"),
        })
        .expect("remote-only client");
        let remote_with_key = focus_core::AgentSummary {
            env_path: Some("peers/remote.env".to_string()),
            ..remote_unconfigured.clone()
        };
        assert_eq!(
            remote_only_client.bearer_for(&remote_with_key).ok().as_deref(),
            Some("remote-secret")
        );
        assert!(remote_only_client.bearer_for(&local_named).is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn probe_profile_rejects_bad_inputs_and_maps_200_404_401() {
        assert!(super::probe_profile("http://127.0.0.1:8642", "../bad", None).is_err());
        assert!(super::probe_profile("http://127.0.0.1:9999", "suiren", None).is_err());

        use std::io::{Read, Write};
        use std::net::TcpListener;

        let spawn_once = |status_line: &'static str, body: &'static str| -> String {
            let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
            let addr = listener.local_addr().expect("addr");
            std::thread::spawn(move || {
                if let Ok((mut stream, _)) = listener.accept() {
                    let mut buf = [0u8; 1024];
                    let _ = stream.read(&mut buf);
                    let resp = format!(
                        "HTTP/1.1 {status_line}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = stream.write_all(resp.as_bytes());
                }
            });
            format!("http://127.0.0.1:{}", addr.port())
        };

        let ok_base = spawn_once("200 OK", r#"{"data":[{"id":"suiren"}]}"#);
        let ok_res = super::execute_profile_probe(
            "suiren".to_string(),
            format!("{ok_base}/p/suiren/v1"),
            &format!("{ok_base}/p/suiren/v1/models"),
            Some("tok".to_string()),
        )
        .expect("200");
        assert!(ok_res.ok);
        assert_eq!(ok_res.model.as_deref(), Some("suiren"));

        let nf_base = spawn_once(
            "404 Not Found",
            r#"{"error":"Unknown or unconfigured profile","code":"profile_unknown"}"#,
        );
        let nf_res = super::execute_profile_probe(
            "ghost".to_string(),
            format!("{nf_base}/p/ghost/v1"),
            &format!("{nf_base}/p/ghost/v1/models"),
            Some("tok".to_string()),
        )
        .expect("404");
        assert!(!nf_res.ok);
        assert_eq!(nf_res.error_code.as_deref(), Some("profile_unknown"));

        let unauth_base = spawn_once("401 Unauthorized", r#"{"error":"Unauthorized"}"#);
        let unauth_res = super::execute_profile_probe(
            "suiren".to_string(),
            format!("{unauth_base}/p/suiren/v1"),
            &format!("{unauth_base}/p/suiren/v1/models"),
            None,
        )
        .expect("401");
        assert!(!unauth_res.ok);
        assert_eq!(unauth_res.error_code.as_deref(), Some("unauthorized"));
    }

    #[test]
    fn phase5_sse_split_utf8_crlf_tool_progress_and_approval_fail_closed() {
        use super::{StreamEvent, StreamKind};
        use std::sync::Arc;

        let registry = crate::turn_registry::ActiveRunRegistry::new();
        let (_guard, _cancel, wakeup) = registry
            .begin_turn(
                "turn-sse-1",
                "drawer:1",
                1,
                "Rimuru".to_string(),
                "http://127.0.0.1:8642/v1".to_string(),
                None,
                None,
            )
            .expect("begin turn");
        let ctx = super::StreamTurnContext {
            turn_id: "turn-sse-1".to_string(),
            registry: Arc::clone(&registry),
            approval_wakeup: wakeup,
        };
        let mut acc = super::StreamAccumulator::new(
            "Rimuru".to_string(),
            "http://127.0.0.1:8642/v1".to_string(),
            Some(ctx),
        );
        let events = Arc::new(std::sync::Mutex::new(Vec::new()));
        let sink = Arc::clone(&events);
        let on_event = move |ev: StreamEvent| {
            sink.lock().expect("sink").push(ev);
        };

        // Feed UTF-8 multi-byte "⚡" and CRLF frame split across chunks.
        let frame1 = "data: {\"id\":\"chatcmpl-abc123\",\"choices\":[{\"delta\":{\"reasoning_content\":\"Plan ⚡\",\"content\":\"Hi\"}}]}\r\n\r\n\
            event: hermes.tool.progress\r\n\
            data: {\"call_id\":\"c1\",\"tool\":\"terminal\",\"phase\":\"done\",\"summary\":\"Authorization: Bearer tok_secret\",\"duration_ms\":42}\r\n\r\n\
            event: approval.request\r\n\
            data: {\"run_id\":\"chatcmpl-abc123\",\"tool\":\"terminal\",\"risk\":\"high\",\"command\":\"rm \\u001b[31m-rf\\u001b[0m \u{202e}foo\",\"description\":\"Test\",\"choices\":[\"always\",\"once\"]}\r\n\r\n";
        let bytes = frame1.as_bytes();
        let mut buf = Vec::new();
        // Split deliberately mid-UTF-8 and mid-CRLF.
        for chunk in bytes.chunks(5) {
            buf.extend_from_slice(chunk);
            assert!(super::drain_sse_bytes(&mut buf, &mut acc, &on_event).expect("drain"));
        }

        let collected = events.lock().expect("events").clone();
        assert!(collected
            .iter()
            .any(|e| e.kind == StreamKind::Reasoning && e.text == "Plan ⚡"));
        let tp = collected
            .iter()
            .find(|e| e.kind == StreamKind::ToolProgress)
            .expect("tool_progress");
        let tool = tp.tool_call.as_ref().expect("tool_call");
        assert_eq!(tool.status, "ok");
        assert!(!tool.summary.as_deref().unwrap_or("").contains("tok_secret"));

        let appr = collected
            .iter()
            .find(|e| e.kind == StreamKind::ApprovalRequest)
            .and_then(|e| e.approval.clone())
            .expect("approval_request");
        assert_eq!(appr.run_id, "chatcmpl-abc123");
        assert_eq!(appr.approval_id.len(), 32);
        assert_eq!(appr.choices, vec!["once".to_string(), "deny".to_string()]);
        assert_eq!(appr.command, "rm -rf foo"); // ANSI & bidi stripped

        // Nested approval while pending must fail closed.
        let nested = b"event: approval.request\ndata: {\"run_id\":\"chatcmpl-abc123\",\"command\":\"ls\"}\n\n";
        buf.extend_from_slice(nested);
        assert!(super::drain_sse_bytes(&mut buf, &mut acc, &on_event).is_err());

        // Oversized > 64 KiB command must fail closed.
        let mut acc2 = super::StreamAccumulator::new(
            "Rimuru".to_string(),
            "http://127.0.0.1:8642/v1".to_string(),
            None,
        );
        let huge_cmd = "a".repeat(65 * 1024);
        let huge_frame = format!(
            "event: approval.request\ndata: {{\"run_id\":\"chatcmpl-big\",\"command\":\"{huge_cmd}\"}}\n\n"
        );
        let mut buf2 = huge_frame.into_bytes();
        assert!(super::drain_sse_bytes(&mut buf2, &mut acc2, &on_event).is_err());
    }

    #[test]
    fn phase5_endpoint_ssrf_run_id_and_approval_registry_security() {
        // SSRF literal 0.0.0.0/8, trailing dot, query, fragment, and invalid v1_base paths rejected.
        assert!(super::validate_agent_endpoint_strict("http://0.1.2.3:8642/v1").is_err());
        assert!(super::validate_agent_endpoint_strict("http://localhost.:8642/v1").is_err());
        assert!(super::validate_agent_endpoint_strict("http://127.0.0.1:8642/v1?x=1").is_err());
        assert!(super::validate_agent_endpoint_strict("http://127.0.0.1:8642/v1#frag").is_err());
        assert!(super::validate_agent_endpoint_strict("http://127.0.0.1:8642/foo/../v1").is_err());
        assert!(super::validate_agent_endpoint_strict("http://127.0.0.1:8642/other").is_err());
        assert_eq!(
            super::validate_agent_endpoint_strict("http://127.0.0.1:8642/p/rimuru/v1/").expect("ok"),
            "http://127.0.0.1:8642/p/rimuru/v1"
        );

        // run_id traversal & bad chars rejected.
        assert!(super::validate_run_id("../etc").is_err());
        assert!(super::validate_run_id(".hidden").is_err());
        assert!(super::validate_run_id("run/123").is_err());
        assert!(super::validate_run_id("chatcmpl-abc_123.0").is_ok());

        // Approval registry: in_flight prevents double submit, retry on 5xx resets in_flight,
        // and finish(clear=true) prevents replay.
        let registry = crate::turn_registry::ActiveRunRegistry::new();
        let (_guard, _cancel, _wakeup) = registry
            .begin_turn(
                "turn-sec-1",
                "agent:7",
                7,
                "Diablo".to_string(),
                "http://127.0.0.1:8642/v1".to_string(),
                None,
                None,
            )
            .expect("begin");
        // Duplicate turn_id or same target_key rejected.
        assert!(registry
            .begin_turn("turn-sec-1", "agent:8", 8, "X".into(), "".into(), None, None)
            .is_err());
        assert!(registry
            .begin_turn("turn-sec-2", "agent:7", 7, "X".into(), "".into(), None, None)
            .is_err());

        let now = crate::turn_registry::now_unix_ms();
        let payload = super::ApprovalRequestPayload {
            approval_id: "0123456789abcdef0123456789abcdef".to_string(),
            run_id: "chatcmpl-sec".to_string(),
            agent_name: "Diablo".to_string(),
            host_label: "127.0.0.1:8642".to_string(),
            tool: "terminal".to_string(),
            risk: "high".to_string(),
            command: "echo hi".to_string(),
            description: "Run echo".to_string(),
            choices: vec!["once".to_string(), "deny".to_string()],
            expires_at_ms: now + 60_000,
        };
        registry
            .register_pending_approval(
                "turn-sec-1",
                "chatcmpl-sec",
                None,
                None,
                payload,
                now + 60_000,
            )
            .expect("register");

        // Snapshot includes pending approval for post-unlock re-hydration.
        let snaps = registry.list_snapshots();
        assert_eq!(snaps.len(), 1);
        assert!(snaps[0].pending_approval.is_some());

        // First begin succeeds; concurrent second begin rejected while in_flight.
        assert!(matches!(
            registry
                .begin_approval_response("turn-sec-1", "chatcmpl-sec", "0123456789abcdef0123456789abcdef", now)
                .expect("first"),
            crate::turn_registry::ApprovalResponseStart::Ready { .. }
        ));
        assert!(registry
            .begin_approval_response("turn-sec-1", "chatcmpl-sec", "0123456789abcdef0123456789abcdef", now)
            .is_err());

        // Simulated 5xx resets in_flight so retry works.
        registry.finish_approval_response("turn-sec-1", "0123456789abcdef0123456789abcdef", false);
        assert!(matches!(
            registry
                .begin_approval_response("turn-sec-1", "chatcmpl-sec", "0123456789abcdef0123456789abcdef", now)
                .expect("retry"),
            crate::turn_registry::ApprovalResponseStart::Ready { .. }
        ));

        // Finalize clears pending_approval so replay fails.
        registry.finish_approval_response("turn-sec-1", "0123456789abcdef0123456789abcdef", true);
        assert!(registry
            .begin_approval_response("turn-sec-1", "chatcmpl-sec", "0123456789abcdef0123456789abcdef", now)
            .is_err());
    }

    #[test]
    fn phase5_respond_approval_handles_200_and_409_against_mock_server() {
        use super::{HermesClient, HermesConfig};
        use std::path::PathBuf;

        let spawn_approval = |status_line: &'static str, body: &'static str| -> String {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
            let addr = listener.local_addr().expect("addr");
            std::thread::spawn(move || {
                if let Ok((mut stream, _)) = listener.accept() {
                    let mut req_buf = [0u8; 4096];
                    let _ = std::io::Read::read(&mut stream, &mut req_buf);
                    let resp = format!(
                        "HTTP/1.1 {status_line}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    );
                    let _ = std::io::Write::write_all(&mut stream, resp.as_bytes());
                }
            });
            format!("http://127.0.0.1:{}/v1", addr.port())
        };

        let ok_ep = spawn_approval("200 OK", r#"{"ok":true}"#);
        let client = HermesClient::new(HermesConfig {
            mainrig_base: ok_ep.trim_end_matches("/v1").to_string(),
            akane_base: String::new(),
            optiplex_base: String::new(),
            bearer_token: "test-token".to_string(),
            env_path: PathBuf::from("/tmp/nonexistent/.env"),
            optiplex_token: None,
            optiplex_env_path: PathBuf::from("/tmp/nonexistent/optiplex.env"),
        })
        .expect("client");

        assert!(client
            .respond_approval(&ok_ep, None, None, "chatcmpl-1", "always", None, None)
            .is_err());
        let ok = client
            .respond_approval(&ok_ep, None, None, "chatcmpl-1", "once", Some("req-123"), Some(1))
            .expect("200");
        assert_eq!(ok.status, "applied");
        assert_eq!(ok.choice, "once");

        let conflict_ep = spawn_approval("409 Conflict", r#"{"error":"already resolved"}"#);
        let expired = client
            .respond_approval(&conflict_ep, None, None, "chatcmpl-1", "deny", None, None)
            .expect("409");
        assert_eq!(expired.status, "expired");
        assert_eq!(expired.choice, "expired");
    }

    #[test]
    fn polled_run_status_surfaces_pending_controls_and_clears_on_external_resolve() {
        use std::sync::Arc;
        use serde_json::json;

        let registry = Arc::new(crate::turn_registry::ActiveRunRegistry::default());
        let (_guard, _cancel, wakeup) = registry
            .begin_turn(
                "turn-poll-1",
                "drawer:7",
                1,
                "Zero-Two".to_string(),
                "http://127.0.0.1:8642/v1".to_string(),
                None,
                None,
            )
            .expect("begin");
        let turn_ctx = super::StreamTurnContext {
            turn_id: "turn-poll-1".to_string(),
            registry: Arc::clone(&registry),
            approval_wakeup: wakeup,
        };
        let mut acc = super::StreamAccumulator::new(
            "Zero-Two".to_string(),
            "http://127.0.0.1:8642/v1".to_string(),
            Some(turn_ctx),
        );
        acc.bind_run_id("chatcmpl-poll1").expect("bind");

        let events = Arc::new(std::sync::Mutex::new(Vec::<super::StreamEvent>::new()));
        let events_sink = Arc::clone(&events);
        let on_event = move |ev: super::StreamEvent| {
            events_sink.lock().expect("lock").push(ev);
        };

        let waiting = json!({
            "run_id": "chatcmpl-poll1",
            "status": "waiting_for_approval",
            "pending_controls": [{
                "kind": "approval",
                "prompt_id": "req-abc-1",
                "command": "rm -rf /tmp/demo",
                "description": "Delete demo folder",
                "choices": ["once", "session", "always", "deny"],
                "timeout_s": 180
            }]
        });
        let mut deadline = tokio::time::Instant::now();
        super::reconcile_polled_run_status(
            &waiting,
            "chatcmpl-poll1",
            &mut acc,
            &on_event,
            &mut deadline,
        )
        .expect("reconcile waiting");
        // Second identical poll is a clean no-op (no duplicate approval event).
        super::reconcile_polled_run_status(
            &waiting,
            "chatcmpl-poll1",
            &mut acc,
            &on_event,
            &mut deadline,
        )
        .expect("reconcile repeat");

        let recorded = events.lock().expect("lock");
        assert_eq!(recorded.len(), 1);
        assert_eq!(recorded[0].kind, super::StreamKind::ApprovalRequest);
        let approval = recorded[0].approval.as_ref().expect("approval");
        assert_eq!(approval.command, "rm -rf /tmp/demo");
        assert_eq!(approval.choices, vec!["once".to_string(), "deny".to_string()]);
        drop(recorded);

        // External resolution (e.g. answered in Hermes Desktop) dismisses the card cleanly.
        let running = json!({
            "run_id": "chatcmpl-poll1",
            "status": "running",
            "pending_controls": []
        });
        super::reconcile_polled_run_status(
            &running,
            "chatcmpl-poll1",
            &mut acc,
            &on_event,
            &mut deadline,
        )
        .expect("reconcile running");
        let recorded = events.lock().expect("lock");
        assert_eq!(recorded.len(), 2);
        assert_eq!(recorded[1].kind, super::StreamKind::ApprovalResolved);
        assert_eq!(recorded[1].approval_choice.as_deref(), Some("external"));
    }

    #[test]
    fn tool_call_id_updates_in_place_and_inserts_narration_divider() {
        use std::sync::Arc;

        let mut acc = super::StreamAccumulator::new(
            "Zero-Two".to_string(),
            "http://127.0.0.1:8642/v1".to_string(),
            None,
        );
        let events = Arc::new(std::sync::Mutex::new(Vec::<super::StreamEvent>::new()));
        let sink = Arc::clone(&events);
        let on_event = move |ev: super::StreamEvent| {
            sink.lock().expect("lock").push(ev);
        };

        let mut buf = b"data: {\"id\":\"chatcmpl-div\",\"choices\":[{\"delta\":{\"content\":\"Checking boards...\"}}]}\n\n\
event: hermes.tool.progress\n\
data: {\"tool\":\"list_boards\",\"toolCallId\":\"tc-1\",\"label\":\"List boards\",\"status\":\"running\"}\n\n\
event: hermes.tool.progress\n\
data: {\"tool\":\"list_boards\",\"toolCallId\":\"tc-1\",\"status\":\"completed\"}\n\n\
data: {\"id\":\"chatcmpl-div\",\"choices\":[{\"delta\":{\"content\":\"You have 4 boards.\"}}]}\n\n"
            .to_vec();
        assert!(super::drain_sse_bytes(&mut buf, &mut acc, &on_event).expect("drain"));
        assert_eq!(acc.tool_calls.len(), 1);
        assert_eq!(acc.tool_calls[0].id, "tc-1");
        assert_eq!(acc.tool_calls[0].status, "ok");
        assert_eq!(acc.content, "Checking boards...\n\n---\n\nYou have 4 boards.");
    }
}
