use std::collections::HashSet;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use focus_core::AgentSummary;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::sync::mpsc;

use super::auth::{
    HermesConfig, discover_local_profiles, probe_origin, resolve_api_base,
    resolve_probe_token, validate_agent_endpoint, validate_probe_url, validate_profile_slug,
};
use super::sse::{
    ApprovalDecisionResult, GatewayEvent, MAX_CONTENT_BYTES, MAX_ERROR_BODY_BYTES,
    MAX_SSE_BUFFER_BYTES, PolledRunStatus, drain_sse_to_gateway_events, format_redacted_http_error,
    parse_completion_json_to_gateway_events, parse_polled_run_status, redact_and_cap_error,
    validate_run_id,
};

const MAX_COMPLETION_BODY_BYTES: usize = 4 * 1024 * 1024; // 4 MiB max for completions
const MAX_CONTROL_JSON_BYTES: usize = 64 * 1024; // 64 KiB max for control/auth/probe JSON
const MAX_VERIFIED_PROFILES: usize = 64;

pub(crate) type GatewayFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

#[derive(Debug, Clone, Serialize)]
pub struct HermesAgentListing {
    pub desk_agents: Vec<AgentSummary>,
    pub remote_models: Vec<String>,
    pub default_api_base: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VerifiedHermesProfile {
    pub slug: String,
    pub model: String,
}

#[derive(Debug, Clone, Serialize)]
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

#[derive(Debug, Clone, Serialize)]
pub struct HermesProfileProbe {
    pub ok: bool,
    pub slug: String,
    pub endpoint: String,
    pub model: Option<String>,
    pub error_code: Option<String>,
    pub error: Option<String>,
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
struct RemoteProfilesList {
    #[serde(default)]
    data: Vec<RemoteProfileRow>,
}

#[derive(Debug, Deserialize)]
struct RemoteProfileRow {
    slug: String,
    #[serde(default)]
    model: Option<String>,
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
    #[serde(default)]
    object: Option<String>,
    #[serde(default)]
    model: Option<String>,
}

#[derive(Debug, Serialize)]
struct ChatCompletionsRequest<'a> {
    model: &'a str,
    messages: &'a [serde_json::Value],
    stream: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    reasoning_effort: Option<&'a str>,
}

fn resolved_model_for_agent(agent: &AgentSummary) -> &str {
    agent
        .model
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .unwrap_or("hermes-agent")
}

fn valid_reasoning_effort(raw: Option<&str>) -> Option<&'static str> {
    let trimmed = raw.map(str::trim).filter(|v| !v.is_empty())?;
    if trimmed.eq_ignore_ascii_case("low") {
        Some("low")
    } else if trimmed.eq_ignore_ascii_case("medium") {
        Some("medium")
    } else if trimmed.eq_ignore_ascii_case("high") {
        Some("high")
    } else if trimmed.eq_ignore_ascii_case("xhigh") {
        Some("xhigh")
    } else {
        None
    }
}

fn build_chat_completions_request<'a>(
    model: &'a str,
    messages: &'a [serde_json::Value],
    stream: bool,
    reasoning_effort: Option<&str>,
) -> ChatCompletionsRequest<'a> {
    ChatCompletionsRequest {
        model,
        messages,
        stream,
        reasoning_effort: valid_reasoning_effort(reasoning_effort),
    }
}

/// Async transport seam for all Hermes gateway HTTP/SSE operations.
/// Strictly one-way: zero dependency on `TurnEngine` or `ActiveRunRegistry`.
pub(crate) trait HermesGateway: Send + Sync + 'static {
    fn stream_turn<'a>(
        &'a self,
        agent: &'a AgentSummary,
        turns: &'a [(String, String)],
        session_id: Option<&'a str>,
    ) -> GatewayFuture<'a, Result<mpsc::Receiver<GatewayEvent>, String>>;

    fn poll_run_status<'a>(
        &'a self,
        endpoint: &'a str,
        profile: Option<&'a str>,
        env_path: Option<&'a str>,
        run_id: &'a str,
    ) -> GatewayFuture<'a, Option<PolledRunStatus>>;

    #[allow(clippy::too_many_arguments)]
    fn respond_approval<'a>(
        &'a self,
        endpoint: &'a str,
        profile: Option<&'a str>,
        env_path: Option<&'a str>,
        run_id: &'a str,
        choice: &'a str,
        request_id: Option<&'a str>,
        execution_generation: Option<i64>,
    ) -> GatewayFuture<'a, Result<ApprovalDecisionResult, String>>;

    fn stop_run<'a>(
        &'a self,
        endpoint: &'a str,
        profile: Option<&'a str>,
        env_path: Option<&'a str>,
        run_id: &'a str,
    ) -> GatewayFuture<'a, ()>;

    #[allow(dead_code)]
    fn probe_gateway<'a>(
        &'a self,
        endpoint: &'a str,
        env_path: Option<&'a str>,
    ) -> GatewayFuture<'a, Result<HermesGatewayProbe, String>>;

    #[allow(dead_code)]
    fn probe_profile<'a>(
        &'a self,
        endpoint: &'a str,
        slug: &'a str,
        env_path: Option<&'a str>,
    ) -> GatewayFuture<'a, Result<HermesProfileProbe, String>>;

    fn chat_with_agent<'a>(
        &'a self,
        agent: &'a AgentSummary,
        turns: &'a [(String, String)],
    ) -> GatewayFuture<'a, Result<String, String>>;

    fn ask_diablo<'a>(
        &'a self,
        agent: &'a AgentSummary,
        turns: &'a [(String, String)],
    ) -> GatewayFuture<'a, Result<String, String>>;

    fn send_message<'a>(
        &'a self,
        desk_agents: &'a [AgentSummary],
        profile: &'a str,
        message: &'a str,
    ) -> GatewayFuture<'a, Result<String, String>>;

    fn list_agents<'a>(
        &'a self,
        desk_agents: &'a [AgentSummary],
    ) -> GatewayFuture<'a, Result<HermesAgentListing, String>>;

    fn dry_run_capabilities(&self) -> GatewayFuture<'_, Result<String, String>>;

    fn discover_missing_models<'a>(
        &'a self,
        desk_agents: &'a [AgentSummary],
    ) -> GatewayFuture<'a, Vec<(i64, String)>>;
}

fn build_async_http_client(timeout: Option<Duration>) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .dns_resolver(Arc::new(crate::net_guard::HermesDnsResolver));
    if let Some(t) = timeout {
        builder = builder.timeout(t);
    }
    builder
        .build()
        .map_err(|e| redact_and_cap_error(&e.to_string()))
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

#[derive(Clone)]
pub struct HermesClient {
    config: HermesConfig,
    http: reqwest::Client,
    stream_http: reqwest::Client,
}

impl HermesClient {
    pub fn new(config: HermesConfig) -> Result<Self, String> {
        let http = build_async_http_client(Some(Duration::from_secs(120)))?;
        let stream_http = build_async_http_client(None)?;
        Ok(Self {
            config,
            http,
            stream_http,
        })
    }

    pub fn from_env() -> Result<Self, String> {
        Self::new(HermesConfig::from_env()?)
    }

    #[allow(dead_code)]
    pub fn bearer_token(&self) -> &str {
        &self.config.bearer_token
    }

    #[allow(dead_code)]
    pub fn profile_token(&self, profile: &str) -> Option<String> {
        self.config.profile_token(profile)
    }

    pub async fn reported_model(&self, endpoint: &str, token: &str) -> Result<String, String> {
        let validated = validate_agent_endpoint(endpoint)?;
        let base = validated.trim_end_matches('/');
        let models_url = format!("{base}/models");
        if let Some(model) = self.model_from_list(&models_url, token).await? {
            return Ok(model);
        }
        let capabilities_url = format!("{base}/capabilities");
        let response = self
            .http
            .get(&capabilities_url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        if !response.status().is_success() {
            return Err(format!(
                "GET {models_url} had no model and GET {capabilities_url} failed: HTTP {}",
                response.status()
            ));
        }
        let body_text = read_capped_body_async(response, MAX_CONTROL_JSON_BYTES).await?;
        let body: Capabilities = serde_json::from_str(&body_text)
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        body.model
            .filter(|model| !model.trim().is_empty())
            .ok_or_else(|| {
                format!("Hermes reported no model at {models_url} or {capabilities_url}")
            })
    }

    async fn model_from_list(&self, url: &str, token: &str) -> Result<Option<String>, String> {
        let response = self
            .http
            .get(url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        if !response.status().is_success() {
            return Ok(None);
        }
        let body_text = read_capped_body_async(response, MAX_CONTROL_JSON_BYTES).await?;
        let body: ModelsList = serde_json::from_str(&body_text)
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        Ok(body
            .data
            .into_iter()
            .map(|model| model.id)
            .find(|id| !id.trim().is_empty()))
    }

    pub async fn list_agents_async(
        &self,
        desk_agents: &[AgentSummary],
    ) -> Result<HermesAgentListing, String> {
        let raw_v1 = format!("{}/v1", self.config.default_api_base());
        let v1_base = validate_agent_endpoint(&raw_v1)?;
        let token = self.config.bearer_for_parts(&v1_base, None, None)?;
        let url = format!("{v1_base}/models");
        let response = self
            .http
            .get(&url)
            .bearer_auth(&token)
            .send()
            .await
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        if !response.status().is_success() {
            return Err(format!("GET {url} failed: HTTP {}", response.status()));
        }
        let body_text = read_capped_body_async(response, MAX_CONTROL_JSON_BYTES).await?;
        let body: ModelsList = serde_json::from_str(&body_text)
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        Ok(HermesAgentListing {
            desk_agents: desk_agents.to_vec(),
            remote_models: body.data.into_iter().map(|m| m.id).collect(),
            default_api_base: v1_base,
        })
    }

    pub async fn chat_with_agent_async(
        &self,
        agent: &AgentSummary,
        turns: &[(String, String)],
    ) -> Result<String, String> {
        let endpoint = agent
            .endpoint
            .as_deref()
            .ok_or_else(|| "Endpoint must include port 8642.".to_string())?;
        let v1_base = validate_agent_endpoint(endpoint)?;
        let token = self.config.bearer_for(agent)?;
        let model = resolved_model_for_agent(agent);
        let url = self.config.chat_url(&v1_base);
        let messages: Vec<_> = turns
            .iter()
            .map(|(role, content)| json!({ "role": role, "content": content }))
            .collect();
        let payload = build_chat_completions_request(
            model,
            &messages,
            false,
            agent.reasoning_effort.as_deref(),
        );
        let response = self
            .http
            .post(&url)
            .bearer_auth(&token)
            .json(&payload)
            .send()
            .await
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        if !response.status().is_success() {
            let status = response.status();
            let text = read_capped_body_async(response, MAX_ERROR_BODY_BYTES)
                .await
                .unwrap_or_default();
            let original_err = format_redacted_http_error(
                &format!("POST {url} failed"),
                status,
                &text,
            );
            if status.as_u16() == 404 {
                return Err(self
                    .reverify_profile_on_404(&v1_base, &token, original_err)
                    .await);
            }
            return Err(original_err);
        }
        let text = read_capped_body_async(response, MAX_COMPLETION_BODY_BYTES).await?;
        let completion: ChatCompletion = serde_json::from_str(&text)
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        completion
            .choices
            .first()
            .and_then(|c| c.message.content.clone())
            .ok_or_else(|| "Hermes returned no assistant content".to_string())
    }

    /// Structurally extracts `<slug>` from a validated `{origin}/p/<slug>/v1` base URL.
    fn extract_profile_slug_from_v1_base(v1_base: &str) -> Option<String> {
        let parsed = reqwest::Url::parse(v1_base).ok()?;
        let segments: Vec<&str> = parsed.path_segments()?.filter(|s| !s.is_empty()).collect();
        if segments.len() == 3 && segments[0] == "p" && segments[2] == "v1" {
            let clean = validate_profile_slug(segments[1]).ok()?;
            return Some(clean);
        }
        None
    }

    /// Single non-looping 4s probe against `GET {v1_base}/models` on named-profile `404`.
    async fn reverify_profile_on_404(
        &self,
        v1_base: &str,
        token: &str,
        original_err: String,
    ) -> String {
        let Some(slug) = Self::extract_profile_slug_from_v1_base(v1_base) else {
            return original_err;
        };
        let probe_url = format!("{}/models", v1_base.trim_end_matches('/'));
        let probe_resp = self
            .http
            .get(&probe_url)
            .timeout(Duration::from_secs(4))
            .bearer_auth(token)
            .send()
            .await;
        match probe_resp {
            Ok(resp) => {
                let status = resp.status().as_u16();
                let _ = read_capped_body_async(resp, MAX_CONTROL_JSON_BYTES).await;
                if status == 404 {
                    format!(
                        "Agent profile '{slug}' is not currently served by this Hermes gateway (404). Re-verify or refresh this gateway's profile slugs in Settings → Hermes Homelab."
                    )
                } else if status == 401 || status == 403 {
                    format!(
                        "Hermes gateway rejected the bearer token while re-verifying profile '{slug}'. Check your API key in Settings → Hermes Homelab."
                    )
                } else {
                    original_err
                }
            }
            Err(_) => original_err,
        }
    }

    pub async fn ask_diablo_async(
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
        self.chat_with_agent_async(agent, turns).await
    }

    /// Non-streaming chat completion routed strictly through `validate_agent_endpoint` + `bearer_for_parts`.
    pub async fn send_message_async(
        &self,
        desk_agents: &[AgentSummary],
        profile: &str,
        message: &str,
    ) -> Result<String, String> {
        let (api_base, resolved_profile, resolved_env) =
            resolve_api_base(desk_agents, profile, &self.config)?;
        let token = self.config.bearer_for_parts(
            &api_base,
            resolved_profile.as_deref(),
            resolved_env.as_deref(),
        )?;
        let matched_agent = desk_agents.iter().find(|a| {
            a.profile
                .as_deref()
                .is_some_and(|p| p.eq_ignore_ascii_case(profile))
                || a.name.eq_ignore_ascii_case(profile)
        });
        let model = matched_agent
            .map(resolved_model_for_agent)
            .unwrap_or("hermes-agent");
        let reasoning_effort = matched_agent.and_then(|a| a.reasoning_effort.as_deref());
        let messages = [json!({"role": "user", "content": message})];
        let payload = build_chat_completions_request(model, &messages, false, reasoning_effort);
        let url = self.config.chat_url(&api_base);
        let response = self
            .http
            .post(&url)
            .bearer_auth(&token)
            .json(&payload)
            .send()
            .await
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        if !response.status().is_success() {
            let status = response.status();
            let text = read_capped_body_async(response, MAX_ERROR_BODY_BYTES)
                .await
                .unwrap_or_default();
            let original_err = format_redacted_http_error(
                &format!("POST {url} failed"),
                status,
                &text,
            );
            if status.as_u16() == 404 {
                return Err(self
                    .reverify_profile_on_404(&api_base, &token, original_err)
                    .await);
            }
            return Err(original_err);
        }
        let text = read_capped_body_async(response, MAX_COMPLETION_BODY_BYTES).await?;
        let completion: ChatCompletion = serde_json::from_str(&text)
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        completion
            .choices
            .first()
            .and_then(|c| c.message.content.clone())
            .ok_or_else(|| "Hermes returned no assistant content".to_string())
    }

    pub async fn dry_run_capabilities_async(&self) -> Result<String, String> {
        let raw_v1 = format!("{}/v1", self.config.default_api_base());
        let v1_base = validate_agent_endpoint(&raw_v1)?;
        let token = self.config.bearer_for_parts(&v1_base, None, None)?;
        let url = format!("{v1_base}/capabilities");
        let response = self
            .http
            .get(&url)
            .bearer_auth(&token)
            .send()
            .await
            .map_err(|e| redact_and_cap_error(&e.to_string()))?;
        let status = response.status();
        if !status.is_success() {
            return Err(format!("dry-run GET {url} failed: HTTP {status}"));
        }
        let text = read_capped_body_async(response, MAX_CONTROL_JSON_BYTES).await?;
        let caps: Capabilities =
            serde_json::from_str(&text).map_err(|e| redact_and_cap_error(&e.to_string()))?;
        Ok(format!(
            "HTTP {} — object={:?} model={:?}",
            status, caps.object, caps.model
        ))
    }

    pub(crate) async fn stream_turn_async(
        &self,
        agent: &AgentSummary,
        turns: &[(String, String)],
        session_id: Option<&str>,
    ) -> Result<mpsc::Receiver<GatewayEvent>, String> {
        let endpoint = agent
            .endpoint
            .as_deref()
            .ok_or_else(|| "Endpoint must include port 8642.".to_string())?;
        let v1_base = validate_agent_endpoint(endpoint)?;
        let token = self.config.bearer_for(agent)?;
        let model = resolved_model_for_agent(agent);
        let url = format!("{}/chat/completions", v1_base.trim_end_matches('/'));
        let messages: Vec<_> = turns
            .iter()
            .map(|(role, content)| json!({ "role": role, "content": content }))
            .collect();
        let payload = build_chat_completions_request(
            model,
            &messages,
            true,
            agent.reasoning_effort.as_deref(),
        );
        let mut request = self
            .stream_http
            .post(&url)
            .bearer_auth(&token)
            .json(&payload);
        if let Some(sid) = session_id.map(str::trim).filter(|v| !v.is_empty()) {
            request = request.header("X-Hermes-Session-Id", sid);
        }

        let response = request
            .send()
            .await
            .map_err(|err| redact_and_cap_error(&err.to_string()))?;
        if !response.status().is_success() {
            let status = response.status();
            let text = read_capped_body_async(response, MAX_ERROR_BODY_BYTES)
                .await
                .unwrap_or_default();
            let original_err = format_redacted_http_error(
                &format!("POST {url} failed"),
                status,
                &text,
            );
            if status.as_u16() == 404 {
                return Err(self
                    .reverify_profile_on_404(&v1_base, &token, original_err)
                    .await);
            }
            return Err(original_err);
        }

        let is_sse = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .is_some_and(|value| value.to_ascii_lowercase().contains("text/event-stream"));

        let (tx, rx) = mpsc::channel::<GatewayEvent>(128);
        let agent_name = agent.name.clone();
        tokio::spawn(async move {
            if !is_sse {
                match read_capped_body_async(response, MAX_CONTENT_BYTES).await {
                    Ok(text) => match serde_json::from_str::<serde_json::Value>(&text) {
                        Ok(val) => {
                            let mut bound_run_id = None;
                            let mut events = Vec::new();
                            parse_completion_json_to_gateway_events(
                                &val,
                                &mut bound_run_id,
                                &mut events,
                            );
                            if events.is_empty() {
                                let _ = tx
                                    .send(GatewayEvent::Error(
                                        "Hermes returned no assistant content".to_string(),
                                    ))
                                    .await;
                            } else {
                                for ev in events {
                                    if tx.send(ev).await.is_err() {
                                        return;
                                    }
                                }
                                let _ = tx.send(GatewayEvent::Done).await;
                            }
                        }
                        Err(err) => {
                            let _ = tx
                                .send(GatewayEvent::Error(format!(
                                    "Hermes returned JSON that could not be read: {err}"
                                )))
                                .await;
                        }
                    },
                    Err(err) => {
                        let _ = tx.send(GatewayEvent::Error(err)).await;
                    }
                }
                return;
            }

            let mut response = response;
            let mut raw_buf: Vec<u8> = Vec::new();
            let mut bound_run_id: Option<String> = None;
            let mut tool_count: usize = 0;

            loop {
                match response.chunk().await {
                    Ok(Some(chunk)) => {
                        if raw_buf.len().saturating_add(chunk.len()) > MAX_SSE_BUFFER_BYTES {
                            let _ = tx
                                .send(GatewayEvent::Error(
                                    "Hermes SSE frame exceeded 256 KiB limit.".to_string(),
                                ))
                                .await;
                            return;
                        }
                        raw_buf.extend_from_slice(&chunk);
                        let mut events = Vec::new();
                        match drain_sse_to_gateway_events(
                            &mut raw_buf,
                            &agent_name,
                            &v1_base,
                            &mut bound_run_id,
                            &mut tool_count,
                            &mut events,
                        ) {
                            Ok(keep_going) => {
                                for ev in events {
                                    if tx.send(ev).await.is_err() {
                                        return;
                                    }
                                }
                                if !keep_going {
                                    let _ = tx.send(GatewayEvent::Done).await;
                                    return;
                                }
                            }
                            Err(err) => {
                                let _ = tx.send(GatewayEvent::Error(err)).await;
                                return;
                            }
                        }
                    }
                    Ok(None) => {
                        if !raw_buf.is_empty() {
                            raw_buf.extend_from_slice(b"\n\n");
                            let mut events = Vec::new();
                            if let Ok(_) = drain_sse_to_gateway_events(
                                &mut raw_buf,
                                &agent_name,
                                &v1_base,
                                &mut bound_run_id,
                                &mut tool_count,
                                &mut events,
                            ) {
                                for ev in events {
                                    if tx.send(ev).await.is_err() {
                                        return;
                                    }
                                }
                            }
                        }
                        let _ = tx.send(GatewayEvent::Done).await;
                        return;
                    }
                    Err(err) => {
                        let _ = tx
                            .send(GatewayEvent::Error(redact_and_cap_error(&err.to_string())))
                            .await;
                        return;
                    }
                }
            }
        });

        Ok(rx)
    }

    pub(crate) async fn poll_run_status_async(
        &self,
        endpoint: &str,
        profile: Option<&str>,
        env_path: Option<&str>,
        run_id: &str,
    ) -> Option<PolledRunStatus> {
        let clean_run_id = validate_run_id(run_id).ok()?;
        let v1_base = validate_agent_endpoint(endpoint).ok()?;
        let token = self
            .config
            .bearer_for_parts(&v1_base, profile, env_path)
            .ok()?;
        let url = format!("{}/runs/{clean_run_id}", v1_base.trim_end_matches('/'));
        let resp = self
            .stream_http
            .get(&url)
            .timeout(Duration::from_secs(3))
            .bearer_auth(&token)
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let text = read_capped_body_async(resp, MAX_CONTROL_JSON_BYTES)
            .await
            .ok()?;
        let status_json = serde_json::from_str::<serde_json::Value>(&text).ok()?;
        Some(parse_polled_run_status(&status_json, &clean_run_id, &v1_base))
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) async fn respond_approval_async(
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
        let token = self.config.bearer_for_parts(&v1_base, profile, env_path)?;
        let url = format!(
            "{}/runs/{clean_run_id}/approval",
            v1_base.trim_end_matches('/')
        );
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
            .timeout(Duration::from_secs(15))
            .bearer_auth(&token)
            .json(&payload)
            .send()
            .await
            .map_err(|err| redact_and_cap_error(&err.to_string()))?;
        let status = response.status();
        let body = read_capped_body_async(response, MAX_ERROR_BODY_BYTES)
            .await
            .unwrap_or_default();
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

    pub(crate) async fn stop_run_async(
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
        let Ok(token) = self.config.bearer_for_parts(&v1_base, profile, env_path) else {
            return;
        };
        let url = format!("{}/runs/{clean_run_id}/stop", v1_base.trim_end_matches('/'));
        if let Ok(resp) = self
            .http
            .post(&url)
            .timeout(Duration::from_secs(3))
            .bearer_auth(&token)
            .send()
            .await
        {
            let _ = read_capped_body_async(resp, MAX_ERROR_BODY_BYTES).await;
        }
    }

    pub(crate) async fn discover_missing_models_async(
        &self,
        desk_agents: &[AgentSummary],
    ) -> Vec<(i64, String)> {
        let mut found = Vec::new();
        for agent in desk_agents {
            if agent
                .model
                .as_deref()
                .is_some_and(|m| !m.trim().is_empty())
            {
                continue;
            }
            let Some(endpoint) = agent.endpoint.as_deref() else {
                continue;
            };
            let Ok(token) = self.config.bearer_for(agent) else {
                continue;
            };
            if let Ok(model) = self.reported_model(endpoint, &token).await {
                found.push((agent.id, model));
            }
        }
        found
    }
}

impl HermesGateway for HermesClient {
    fn stream_turn<'a>(
        &'a self,
        agent: &'a AgentSummary,
        turns: &'a [(String, String)],
        session_id: Option<&'a str>,
    ) -> GatewayFuture<'a, Result<mpsc::Receiver<GatewayEvent>, String>> {
        Box::pin(self.stream_turn_async(agent, turns, session_id))
    }

    fn poll_run_status<'a>(
        &'a self,
        endpoint: &'a str,
        profile: Option<&'a str>,
        env_path: Option<&'a str>,
        run_id: &'a str,
    ) -> GatewayFuture<'a, Option<PolledRunStatus>> {
        Box::pin(self.poll_run_status_async(endpoint, profile, env_path, run_id))
    }

    fn respond_approval<'a>(
        &'a self,
        endpoint: &'a str,
        profile: Option<&'a str>,
        env_path: Option<&'a str>,
        run_id: &'a str,
        choice: &'a str,
        request_id: Option<&'a str>,
        execution_generation: Option<i64>,
    ) -> GatewayFuture<'a, Result<ApprovalDecisionResult, String>> {
        Box::pin(self.respond_approval_async(
            endpoint,
            profile,
            env_path,
            run_id,
            choice,
            request_id,
            execution_generation,
        ))
    }

    fn stop_run<'a>(
        &'a self,
        endpoint: &'a str,
        profile: Option<&'a str>,
        env_path: Option<&'a str>,
        run_id: &'a str,
    ) -> GatewayFuture<'a, ()> {
        Box::pin(self.stop_run_async(endpoint, profile, env_path, run_id))
    }

    fn probe_gateway<'a>(
        &'a self,
        endpoint: &'a str,
        env_path: Option<&'a str>,
    ) -> GatewayFuture<'a, Result<HermesGatewayProbe, String>> {
        Box::pin(probe_gateway(endpoint, env_path))
    }

    fn probe_profile<'a>(
        &'a self,
        endpoint: &'a str,
        slug: &'a str,
        env_path: Option<&'a str>,
    ) -> GatewayFuture<'a, Result<HermesProfileProbe, String>> {
        Box::pin(probe_profile(endpoint, slug, env_path))
    }

    fn chat_with_agent<'a>(
        &'a self,
        agent: &'a AgentSummary,
        turns: &'a [(String, String)],
    ) -> GatewayFuture<'a, Result<String, String>> {
        Box::pin(self.chat_with_agent_async(agent, turns))
    }

    fn ask_diablo<'a>(
        &'a self,
        agent: &'a AgentSummary,
        turns: &'a [(String, String)],
    ) -> GatewayFuture<'a, Result<String, String>> {
        Box::pin(self.ask_diablo_async(agent, turns))
    }

    fn send_message<'a>(
        &'a self,
        desk_agents: &'a [AgentSummary],
        profile: &'a str,
        message: &'a str,
    ) -> GatewayFuture<'a, Result<String, String>> {
        Box::pin(self.send_message_async(desk_agents, profile, message))
    }

    fn list_agents<'a>(
        &'a self,
        desk_agents: &'a [AgentSummary],
    ) -> GatewayFuture<'a, Result<HermesAgentListing, String>> {
        Box::pin(self.list_agents_async(desk_agents))
    }

    fn dry_run_capabilities(&self) -> GatewayFuture<'_, Result<String, String>> {
        Box::pin(self.dry_run_capabilities_async())
    }

    fn discover_missing_models<'a>(
        &'a self,
        desk_agents: &'a [AgentSummary],
    ) -> GatewayFuture<'a, Vec<(i64, String)>> {
        Box::pin(self.discover_missing_models_async(desk_agents))
    }
}

fn parse_verified_profiles_json(body: &str) -> Vec<VerifiedHermesProfile> {
    let Ok(parsed) = serde_json::from_str::<RemoteProfilesList>(body) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let mut seen = HashSet::new();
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

/// Standalone async two-step gateway probe (`GET /health` + `GET /v1/models` + opportunistic `GET /v1/profiles`)
/// callable even when `HermesState` is unconfigured at boot.
pub async fn probe_gateway(
    endpoint: &str,
    env_path: Option<&str>,
) -> Result<HermesGatewayProbe, String> {
    let validated = validate_probe_url(endpoint)?;
    let parsed_url =
        url::Url::parse(&validated).map_err(|_| "Invalid Hermes gateway URL.".to_string())?;
    let origin = probe_origin(&parsed_url)?;
    let health_url = format!("{origin}/health");
    let root_models_url = format!("{origin}/v1/models");
    let profiles_url = format!("{origin}/v1/profiles");
    let started = std::time::Instant::now();
    let local_profiles = discover_local_profiles(&root_models_url);

    let client = build_async_http_client(Some(Duration::from_secs(4)))?;

    let health_ok = match client.get(&health_url).send().await {
        Ok(resp) => {
            let ok = resp.status().is_success();
            let _ = read_capped_body_async(resp, 4096).await;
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

    match request.send().await {
        Ok(response) => {
            let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
            let status = response.status();
            let body = read_capped_body_async(response, MAX_CONTROL_JSON_BYTES)
                .await
                .unwrap_or_default();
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
            let verified_profiles = match profiles_req.send().await {
                Ok(resp) if resp.status().is_success() => {
                    let pbody = read_capped_body_async(resp, MAX_CONTROL_JSON_BYTES)
                        .await
                        .unwrap_or_default();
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

/// Standalone async single-profile verification via `GET {origin}/p/{slug}/v1/models`.
pub async fn probe_profile(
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

    probe_profile_at_origin(&origin, clean_slug, token.as_deref()).await
}

async fn probe_profile_at_origin(
    origin: &str,
    clean_slug: String,
    token: Option<&str>,
) -> Result<HermesProfileProbe, String> {
    let profile_api_base = format!("{origin}/p/{clean_slug}/v1");
    let profile_models_url = format!("{profile_api_base}/models");

    let client = build_async_http_client(Some(Duration::from_secs(4)))?;
    let mut request = client.get(&profile_models_url);
    if let Some(bearer) = token {
        request = request.bearer_auth(bearer);
    }

    match request.send().await {
        Ok(response) => {
            let status = response.status();
            let body = read_capped_body_async(response, MAX_CONTROL_JSON_BYTES)
                .await
                .unwrap_or_default();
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
                if let Some(bearer) = token {
                    let root_models_url = format!("{origin}/v1/models");
                    if let Ok(root_resp) = client
                        .get(&root_models_url)
                        .bearer_auth(bearer)
                        .send()
                        .await
                    {
                        let root_ok = root_resp.status().is_success();
                        let _ = read_capped_body_async(root_resp, MAX_CONTROL_JSON_BYTES).await;
                        if root_ok {
                            return Ok(HermesProfileProbe {
                                ok: false,
                                slug: clean_slug,
                                endpoint: profile_api_base,
                                model: None,
                                error_code: Some("profile_key_unset".to_string()),
                                error: Some(
                                    "Gateway root accepted your key, but this named profile has no matching API_SERVER_KEY stamped in its own .env yet."
                                        .to_string(),
                                ),
                            });
                        }
                    }
                }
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
                error: Some(format!(
                    "Gateway returned HTTP {} for that profile.",
                    status.as_u16()
                )),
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
mod phase7_reverify_tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn spawn_mock_hermes(
        chat_status: &'static str,
        probe_status: &'static str,
    ) -> (String, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let paths = Arc::new(Mutex::new(Vec::new()));
        let paths_bg = Arc::clone(&paths);
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = listener.accept().await {
                let mut buf = [0u8; 2048];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let first_line = req.lines().next().unwrap_or("");
                let path = first_line.split_whitespace().nth(1).unwrap_or("").to_string();
                let status = if path.ends_with("/models") {
                    probe_status
                } else {
                    chat_status
                };
                if let Ok(mut guard) = paths_bg.lock() {
                    guard.push(path);
                }
                let resp = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{{}}"
                );
                let _ = sock.write_all(resp.as_bytes()).await;
            }
        });
        (format!("http://127.0.0.1:{port}"), paths)
    }

    #[tokio::test]
    async fn reverify_profile_on_404_handles_404_401_500_and_200_without_fallback() {
        let client = HermesClient::new(HermesConfig::from_env().expect("config")).expect("client");

        // Non-profile URL returns original error without probing.
        let untouched = client
            .reverify_profile_on_404("http://127.0.0.1:8642/v1", "tok", "orig-404".to_string())
            .await;
        assert_eq!(untouched, "orig-404");

        // Probe 404 -> actionable error, exactly 1 probe, zero fallback to /v1/chat/completions.
        let (origin_404, paths_404) = spawn_mock_hermes("404 Not Found", "404 Not Found").await;
        let msg_404 = client
            .reverify_profile_on_404(
                &format!("{origin_404}/p/suiren/v1"),
                "tok",
                "orig-404".to_string(),
            )
            .await;
        assert!(msg_404.contains("Agent profile 'suiren' is not currently served"));
        let recorded_404 = paths_404.lock().expect("lock").clone();
        assert_eq!(recorded_404, vec!["/p/suiren/v1/models"]);
        assert!(!recorded_404.iter().any(|p| p == "/v1/chat/completions"));

        // Probe 401 -> bearer rejection error, exactly 1 probe.
        let (origin_401, paths_401) = spawn_mock_hermes("404 Not Found", "401 Unauthorized").await;
        let msg_401 = client
            .reverify_profile_on_404(
                &format!("{origin_401}/p/suiren/v1"),
                "tok",
                "orig-404".to_string(),
            )
            .await;
        assert!(msg_401.contains("rejected the bearer token"));
        assert_eq!(paths_401.lock().expect("lock").len(), 1);

        // Probe 500 -> returns original sanitized error without looping.
        let (origin_500, paths_500) =
            spawn_mock_hermes("404 Not Found", "500 Internal Server Error").await;
        let msg_500 = client
            .reverify_profile_on_404(
                &format!("{origin_500}/p/suiren/v1"),
                "tok",
                "orig-404".to_string(),
            )
            .await;
        assert_eq!(msg_500, "orig-404");
        assert_eq!(paths_500.lock().expect("lock").len(), 1);

        // Probe 200 -> returns original sanitized error without looping.
        let (origin_200, paths_200) = spawn_mock_hermes("404 Not Found", "200 OK").await;
        let msg_200 = client
            .reverify_profile_on_404(
                &format!("{origin_200}/p/suiren/v1"),
                "tok",
                "orig-404".to_string(),
            )
            .await;
        assert_eq!(msg_200, "orig-404");
        assert_eq!(paths_200.lock().expect("lock").len(), 1);
    }

    async fn spawn_mock_profile_gap_gateway(
        profile_status: &'static str,
        root_status: &'static str,
    ) -> (String, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let port = listener.local_addr().expect("addr").port();
        let paths = Arc::new(Mutex::new(Vec::new()));
        let paths_bg = Arc::clone(&paths);
        tokio::spawn(async move {
            while let Ok((mut sock, _)) = listener.accept().await {
                let mut buf = [0u8; 2048];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let first_line = req.lines().next().unwrap_or("");
                let path = first_line.split_whitespace().nth(1).unwrap_or("").to_string();
                let status = if path == "/v1/models" {
                    root_status
                } else {
                    profile_status
                };
                if let Ok(mut guard) = paths_bg.lock() {
                    guard.push(path);
                }
                let body = r#"{"data":[{"id":"hermes-agent"}]}"#;
                let resp = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = sock.write_all(resp.as_bytes()).await;
            }
        });
        (format!("http://127.0.0.1:{port}"), paths)
    }

    #[tokio::test]
    async fn probe_profile_detects_profile_key_gap_only_when_authenticated() {
        // Authenticated profile 401 + root 200 -> profile_key_unset
        let (origin_gap, paths_gap) =
            spawn_mock_profile_gap_gateway("401 Unauthorized", "200 OK").await;
        let res_gap = probe_profile_at_origin(&origin_gap, "frey".to_string(), Some("sk-valid"))
            .await
            .expect("probe gap");
        assert!(!res_gap.ok);
        assert_eq!(res_gap.error_code.as_deref(), Some("profile_key_unset"));
        assert_eq!(
            res_gap.error.as_deref(),
            Some(
                "Gateway root accepted your key, but this named profile has no matching API_SERVER_KEY stamped in its own .env yet."
            )
        );
        assert_eq!(
            *paths_gap.lock().expect("lock"),
            vec!["/p/frey/v1/models", "/v1/models"]
        );

        // Unauthenticated (token.is_none()) profile 401 + root 200 -> unauthorized, NO root follow-up!
        let (origin_no_tok, paths_no_tok) =
            spawn_mock_profile_gap_gateway("401 Unauthorized", "200 OK").await;
        let res_no_tok = probe_profile_at_origin(&origin_no_tok, "frey".to_string(), None)
            .await
            .expect("probe no token");
        assert!(!res_no_tok.ok);
        assert_eq!(res_no_tok.error_code.as_deref(), Some("unauthorized"));
        assert_eq!(*paths_no_tok.lock().expect("lock"), vec!["/p/frey/v1/models"]);

        // Authenticated profile 403 + root 401 -> unauthorized
        let (origin_bad_key, paths_bad_key) =
            spawn_mock_profile_gap_gateway("403 Forbidden", "401 Unauthorized").await;
        let res_bad_key =
            probe_profile_at_origin(&origin_bad_key, "frey".to_string(), Some("sk-wrong"))
                .await
                .expect("probe bad key");
        assert!(!res_bad_key.ok);
        assert_eq!(res_bad_key.error_code.as_deref(), Some("unauthorized"));
        assert_eq!(
            *paths_bad_key.lock().expect("lock"),
            vec!["/p/frey/v1/models", "/v1/models"]
        );
    }

    #[test]
    fn chat_completions_request_serializes_reasoning_effort_only_when_valid() {
        let msgs = [json!({"role": "user", "content": "hi"})];
        let with_effort = serde_json::to_value(build_chat_completions_request(
            "claude-sonnet-4",
            &msgs,
            true,
            Some("HIGH"),
        ))
        .expect("serialize with effort");
        assert_eq!(with_effort["model"], "claude-sonnet-4");
        assert_eq!(with_effort["reasoning_effort"], "high");

        let without_effort = serde_json::to_value(build_chat_completions_request(
            "hermes-agent",
            &msgs,
            false,
            None,
        ))
        .expect("serialize without effort");
        assert!(without_effort.get("reasoning_effort").is_none());

        let invalid_effort = serde_json::to_value(build_chat_completions_request(
            "hermes-agent",
            &msgs,
            false,
            Some("bogus"),
        ))
        .expect("serialize invalid effort");
        assert!(invalid_effort.get("reasoning_effort").is_none());
    }
}
