use std::time::{SystemTime, UNIX_EPOCH};

use focus_core::PersistedToolCall;

pub(crate) const STREAM_IDLE_TIMEOUT_SECS: u64 = 90;
pub(crate) const MAX_APPROVAL_WAIT_SECS: i64 = 900;
pub(crate) const DEFAULT_APPROVAL_TIMEOUT_SECS: i64 = 300;
pub(crate) const MAX_SSE_BUFFER_BYTES: usize = 256 * 1024;
pub(crate) const MAX_CONTENT_BYTES: usize = 2 * 1024 * 1024;
pub(crate) const MAX_REASONING_BYTES: usize = 256 * 1024;
pub(crate) const MAX_APPROVAL_COMMAND_BYTES: usize = 64 * 1024;
pub(crate) const MAX_TOOL_CALLS: usize = 64;
pub(crate) const MAX_TOOL_SUMMARY_BYTES: usize = 4 * 1024;
pub(crate) const MAX_ERROR_BODY_BYTES: usize = 16 * 1024;
pub(crate) const MAX_ERROR_STRING_CHARS: usize = 512;

/// Typed approval request pushed from a Hermes `event: approval.request` SSE frame or poll.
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
    pub tool_calls: Vec<PersistedToolCall>,
    pub pending_approval: Option<ApprovalRequestPayload>,
}

/// One typed event emitted from `HermesGateway::stream_turn` to `TurnEngine`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum GatewayEvent {
    RunStarted(String),
    Delta(String),
    Reasoning(String),
    Tool(PersistedToolCall),
    ToolProgress(PersistedToolCall),
    Status(String),
    ApprovalRequested {
        payload: ApprovalRequestPayload,
        hermes_request_id: Option<String>,
        execution_generation: Option<i64>,
    },
    #[allow(dead_code)]
    ApprovalCleared,
    Usage {
        prompt_tokens: i64,
        completion_tokens: i64,
    },
    Error(String),
    Done,
}

/// One typed pending approval returned from `GET /v1/runs/{run_id}`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct PolledApprovalItem {
    pub payload: ApprovalRequestPayload,
    pub hermes_request_id: Option<String>,
    pub execution_generation: Option<i64>,
}

/// Typed run status returned by `HermesGateway::poll_run_status`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct PolledRunStatus {
    pub status: Option<String>,
    pub pending_approval: Option<PolledApprovalItem>,
}

/// One piece of an OpenAI-style / Hermes chat stream emitted to the glass.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct StreamEvent {
    pub kind: StreamKind,
    pub text: String,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub agent_name: Option<String>,
    pub tool_call: Option<PersistedToolCall>,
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

    pub(crate) fn tool_event(kind: StreamKind, call: PersistedToolCall) -> Self {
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
    pub tool_calls: Vec<PersistedToolCall>,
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
    pub tool_call: Option<PersistedToolCall>,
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

pub(crate) fn now_unix_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_millis()).ok())
        .unwrap_or(0)
}

pub(crate) fn elapsed_ms_since(started: std::time::Instant) -> i64 {
    i64::try_from(started.elapsed().as_millis()).unwrap_or(i64::MAX)
}

pub(crate) fn truncate_utf8_bytes(input: &str, max_bytes: usize) -> &str {
    if input.len() <= max_bytes {
        return input;
    }
    let mut end = max_bytes;
    while end > 0 && !input.is_char_boundary(end) {
        end -= 1;
    }
    &input[..end]
}

pub(crate) fn redact_and_cap_error(raw: &str) -> String {
    let scrubbed = crate::diagnostics::redact_secrets(raw);
    scrubbed
        .trim()
        .replace('\r', "")
        .chars()
        .take(MAX_ERROR_STRING_CHARS)
        .collect()
}

pub(crate) fn format_redacted_http_error(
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

pub(crate) fn derive_host_label(endpoint: &str) -> String {
    let Ok(parsed) = url::Url::parse(endpoint) else {
        return "local".to_string();
    };
    let host = parsed.host_str().unwrap_or("local");
    match parsed.port() {
        Some(port) => format!("{host}:{port}"),
        None => host.to_string(),
    }
}

pub(crate) fn json_i64(value: Option<&serde_json::Value>) -> Option<i64> {
    let value = value?;
    if let Some(number) = value.as_i64() {
        return Some(number);
    }
    value.as_u64().and_then(|number| i64::try_from(number).ok())
}

/// Pure, registry-free SSE frame & completion accumulator used by `HermesClient::stream_turn`
/// and `TurnEngine`.
pub(crate) struct StreamAccumulator {
    #[allow(dead_code)]
    pub agent_name: String,
    #[allow(dead_code)]
    pub endpoint: String,
    pub bound_run_id: Option<String>,
    pub content: String,
    pub content_capped: bool,
    pub needs_section_break: bool,
    pub reasoning: String,
    pub reasoning_capped: bool,
    pub tool_calls: Vec<PersistedToolCall>,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
}

impl StreamAccumulator {
    pub(crate) fn new(agent_name: String, endpoint: String) -> Self {
        Self {
            agent_name,
            endpoint,
            bound_run_id: None,
            content: String::new(),
            content_capped: false,
            needs_section_break: false,
            reasoning: String::new(),
            reasoning_capped: false,
            tool_calls: Vec::new(),
            prompt_tokens: 0,
            completion_tokens: 0,
        }
    }

    pub(crate) fn upsert_tool_call(&mut self, call: PersistedToolCall) -> bool {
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

    pub(crate) fn push_delta(&mut self, text: &str) -> Vec<String> {
        let mut emitted = Vec::new();
        if text.is_empty() || self.content_capped {
            return emitted;
        }
        if self.needs_section_break
            && !self.content.trim_end().is_empty()
            && !text.trim().is_empty()
        {
            let divider = "\n\n---\n\n";
            if self.content.len().saturating_add(divider.len()) <= MAX_CONTENT_BYTES {
                self.content.push_str(divider);
                emitted.push(divider.to_string());
            }
            self.needs_section_break = false;
        }
        let remaining = MAX_CONTENT_BYTES.saturating_sub(self.content.len());
        if remaining == 0 {
            self.content_capped = true;
            return emitted;
        }
        let slice = truncate_utf8_bytes(text, remaining);
        if slice.len() < text.len() {
            self.content_capped = true;
        }
        if !slice.is_empty() {
            self.content.push_str(slice);
            emitted.push(slice.to_string());
        }
        if self.content_capped {
            let notice = "\n\n[Output truncated at 2 MiB limit]";
            self.content.push_str(notice);
            emitted.push(notice.to_string());
        }
        emitted
    }

    pub(crate) fn push_reasoning(&mut self, text: &str) -> Option<String> {
        if text.is_empty() || self.reasoning_capped {
            return None;
        }
        let remaining = MAX_REASONING_BYTES.saturating_sub(self.reasoning.len());
        if remaining == 0 {
            self.reasoning_capped = true;
            return None;
        }
        let slice = truncate_utf8_bytes(text, remaining);
        if slice.len() < text.len() {
            self.reasoning_capped = true;
        }
        if slice.is_empty() {
            return None;
        }
        self.reasoning.push_str(slice);
        Some(slice.to_string())
    }

    pub(crate) fn mark_section_break_if_appropriate(&mut self) {
        let trimmed = self.content.trim_end();
        if !trimmed.is_empty()
            && matches!(
                trimmed.chars().last(),
                Some('.' | '!' | '?' | ':' | '\n' | '`' | ')' | ']')
            )
        {
            self.needs_section_break = true;
        }
    }

    pub(crate) fn finish(mut self, stopped: bool, elapsed_ms: i64) -> TurnText {
        let final_status = if stopped { "error" } else { "ok" };
        for call in &mut self.tool_calls {
            if call.status == "running" {
                call.status = final_status.to_string();
            }
            if let Some(ref summary) = call.summary {
                let scrubbed = crate::diagnostics::redact_secrets(summary);
                call.summary =
                    Some(truncate_utf8_bytes(&scrubbed, MAX_TOOL_SUMMARY_BYTES).to_string());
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

pub(crate) fn find_sse_frame_delimiter(bytes: &[u8]) -> Option<(usize, usize)> {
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

pub(crate) fn parse_approval_value(
    value: &serde_json::Value,
    fallback_run_id: Option<&str>,
    agent_name: &str,
    endpoint: &str,
) -> Result<PolledApprovalItem, String> {
    let candidate_run_id = value
        .get("run_id")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or(fallback_run_id)
        .ok_or_else(|| {
            "Hermes approval request omitted run_id; refusing to render approval.".to_string()
        })?;
    let run_id = validate_run_id(candidate_run_id)?;

    let raw_command = value
        .get("command")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if raw_command.len() > MAX_APPROVAL_COMMAND_BYTES {
        return Err(
            "Approval command exceeds 64 KiB safety cap. Inspect and respond on Hermes Desktop instead."
                .to_string(),
        );
    }

    let hermes_request_id = value
        .get("request_id")
        .or_else(|| value.get("prompt_id"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let execution_generation = json_i64(value.get("execution_generation"));

    let approval_id = generate_approval_id()?;
    let timeout_secs = json_i64(value.get("timeout_secs").or_else(|| value.get("timeout_s")))
        .unwrap_or(DEFAULT_APPROVAL_TIMEOUT_SECS)
        .clamp(1, MAX_APPROVAL_WAIT_SECS);
    let expires_at_ms = now_unix_ms().saturating_add(timeout_secs.saturating_mul(1000));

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

    let payload = ApprovalRequestPayload {
        approval_id,
        run_id,
        agent_name: sanitize_approval_text(agent_name),
        host_label: sanitize_approval_text(&derive_host_label(endpoint)),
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

    Ok(PolledApprovalItem {
        payload,
        hermes_request_id,
        execution_generation,
    })
}

pub(crate) fn parse_polled_run_status(
    status_json: &serde_json::Value,
    run_id: &str,
    endpoint: &str,
) -> PolledRunStatus {
    let status = status_json
        .get("status")
        .and_then(|v| v.as_str())
        .map(str::to_string);

    let approval_val = status_json
        .get("pending_controls")
        .and_then(|v| v.as_array())
        .and_then(|controls| {
            controls
                .iter()
                .find(|item| item.get("kind").and_then(|v| v.as_str()) == Some("approval"))
        })
        .or_else(|| status_json.get("approval").filter(|v| v.is_object()));

    let pending_approval = approval_val.and_then(|val| {
        parse_approval_value(val, Some(run_id), "", endpoint).ok()
    });

    PolledRunStatus {
        status,
        pending_approval,
    }
}

/// Drains complete SSE frames from `raw_buf` into `GatewayEvent`s.
/// Returns `Ok(false)` when `[DONE]` is received.
pub(crate) fn drain_sse_to_gateway_events(
    raw_buf: &mut Vec<u8>,
    agent_name: &str,
    endpoint: &str,
    bound_run_id: &mut Option<String>,
    tool_count: &mut usize,
    out: &mut Vec<GatewayEvent>,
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
                let item =
                    parse_approval_value(&value, bound_run_id.as_deref(), agent_name, endpoint)?;
                if bound_run_id.is_none() {
                    *bound_run_id = Some(item.payload.run_id.clone());
                    out.push(GatewayEvent::RunStarted(item.payload.run_id.clone()));
                }
                out.push(GatewayEvent::ApprovalRequested {
                    payload: item.payload,
                    hermes_request_id: item.hermes_request_id,
                    execution_generation: item.execution_generation,
                });
            }
            Some("hermes.tool.progress") => {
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
                let call_id = value
                    .get("toolCallId")
                    .or_else(|| value.get("call_id"))
                    .or_else(|| value.get("id"))
                    .and_then(|v| v.as_str())
                    .filter(|s| !s.trim().is_empty())
                    .map(str::to_string)
                    .unwrap_or_else(|| format!("tool:{name}:{tool_count}"));
                *tool_count += 1;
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
                out.push(GatewayEvent::ToolProgress(PersistedToolCall {
                    id: call_id,
                    name,
                    status,
                    summary,
                    duration_ms,
                }));
            }
            Some("hermes.status") => {
                let text = value
                    .get("text")
                    .or_else(|| value.get("message"))
                    .or_else(|| value.get("status"))
                    .or_else(|| value.get("phase"))
                    .and_then(|v| v.as_str())
                    .map(|s| redact_and_cap_error(&sanitize_approval_text(s)))
                    .unwrap_or_default();
                if !text.is_empty() {
                    out.push(GatewayEvent::Status(text));
                }
            }
            _ => {
                parse_completion_json_to_gateway_events(&value, bound_run_id, out);
            }
        }
    }
    Ok(true)
}

pub(crate) fn parse_completion_json_to_gateway_events(
    value: &serde_json::Value,
    bound_run_id: &mut Option<String>,
    out: &mut Vec<GatewayEvent>,
) {
    if let Some(raw_id) = value.get("id").and_then(|v| v.as_str()) {
        if bound_run_id.is_none() {
            if let Ok(valid) = validate_run_id(raw_id) {
                *bound_run_id = Some(valid.clone());
                out.push(GatewayEvent::RunStarted(valid));
            }
        }
    }
    if let Some(usage) = value.get("usage") {
        let prompt_tokens = json_i64(usage.get("prompt_tokens")).unwrap_or(0);
        let completion_tokens = json_i64(usage.get("completion_tokens")).unwrap_or(0);
        out.push(GatewayEvent::Usage {
            prompt_tokens,
            completion_tokens,
        });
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
        out.push(GatewayEvent::Reasoning(reasoning.to_string()));
    }
    if let Some(text) = delta.get("content").and_then(|item| item.as_str()) {
        if !text.is_empty() {
            out.push(GatewayEvent::Delta(text.to_string()));
        }
    }
    if let Some(calls) = delta.get("tool_calls").and_then(|item| item.as_array()) {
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
            out.push(GatewayEvent::Tool(PersistedToolCall {
                id: call_id,
                name: sanitize_approval_text(name),
                status: "running".to_string(),
                summary: None,
                duration_ms: None,
            }));
        }
    }
}
