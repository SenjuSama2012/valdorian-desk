# Phase 5: Agent Drawer & Chat Harness 2.0 (Turn Engine, Hermes Approvals & Rich Turn Records)

- **Status:** Approved & Verified
- **Target Branch:** `feat/phase-5-chat-harness`
- **Dependencies:** Existing Conclave (`src/ChatRoom.tsx`, `src/AgentDrawer.tsx`, `src/conclave/*`), `src-tauri/src/hermes.rs`, `src-tauri/src/coordinator.rs`, `src-tauri/src/commands/conclave.rs`, `src-tauri/src/mcp.rs`, `src-tauri/src/net_guard.rs`, `src-tauri/src/diagnostics.rs`, `core/src/db/` (currently `v33`), `AppLockState` (Track 4.1).
- **Supply-Chain & Language Floor (Hard Constraints):**
  - **Zero new npm packages** (`docs/TYPESCRIPT.md` allowlist unchanged — no Shiki/Prism/Highlight.js).
  - **Zero new Cargo crates** (`core/Cargo.toml` and `src-tauri/Cargo.toml` unchanged — no `regex` crate; use deterministic byte/char validators).
  - **Zero `unsafe`**, **zero production `.unwrap()` / `.expect()`**, **zero TypeScript `any` / overriding `as` / `!` / `@ts-*`**, **zero `dangerouslySetInnerHTML`**.
- **Non-Goals (Explicitly Out of Scope for 2.0):**
  - No tree-branched conversation UI (`< 2/3 >` sibling switcher).
  - No in-place editing of historical mid-thread messages (would desync Hermes's server-side `X-Hermes-Session-Id` state).
  - No inline shell-argument editing on Approval Cards (`Approve Once` / `Deny` only).
  - No `"session"` or `"always"` approval choices in 2.0.
  - Chat/agent message tables remain local-only (NOT added to `SYNCED_TABLES`).

---

## 1. Problem & User Outcomes

Live usage of **Agent Drawer** and **Chat** (Custodes coat: *Conclave*) exposed four harness-level gaps:
1. **Live thinking & tool pills vanish on completion:** `hermes.rs` streams `reasoning_content` and `tool_calls`, then drops both when persisting the final reply to SQLite.
2. **Hermes interactive `yes/no` approvals stall the session:** When Hermes pauses for shell/file execution approval, Desk ignores `event: approval.request` SSE frames, drops streams after a 60s `read_timeout`, and provides no UI to answer `POST {v1_base}/runs/{run_id}/approval`.
3. **Room navigation kills in-flight drawer conversations:** `AgentDrawer` unmounts when closed and calls `resetStream()` on every `pathname` change, dropping active streams and hiding responses.
4. **Missing daily-driver harness ergonomics:** Forced scroll-to-bottom fights reading mid-stream; `<textarea>` locks during streaming so follow-ups cannot be queued; `Stop` discards partial output or appends `" [stopped]"`; there is no Up-arrow prompt recall, Slash (`/`) command autocomplete, detachable room-context chip, In-Thread Search, or Markdown callout rendering.

---

## 2. Trust & Privacy Boundary (Security Contract)

### 2.1 High-Value Action & Defenses
Answering a Hermes `approval.request` (`choice: "once"`) authorizes real shell/file/infrastructure execution on a local or remote Hermes host (`port 8642`).

1. **Prompt / Markdown Spoofing Immunity (CWE-74 / CWE-79):**
   - Approval Cards are rendered **strictly** from typed Rust-originated `approval_request` events emitted by `drain_sse` when the HTTP SSE stream carries `event: approval.request`. Assistant Markdown, tool outputs, and `<approval>` tags can NEVER synthesize or trigger an Approval Card.
2. **TOCTOU, Replay, Serialization & Cross-Agent Binding (CWE-284 / CWE-367 / CWE-863):**
   - Rust maintains a unified `ActiveRunRegistry` (`Arc<Mutex<ActiveRunRegistryInner>>`) on `HostState`, holding active runs keyed by `turn_id` (max `32` concurrent active runs; `turn_id.len()` validated `1..=128`), a `target_key -> turn_id` serialization index (enforcing at most one active run per `drawer:<thread_id>`, `agent:<agent_id>`, or `room:<room_id>`), and each turn's `TurnCancel` watch sender + `approval_wakeup: Arc<Notify>`.
   - Registration returns an RAII `ActiveTurnGuard` (rejecting duplicate `turn_id` with `Err("Turn ID already active")` or busy `target_key` with `Err("A turn is already running for this conversation.")`). Dropping `ActiveTurnGuard` atomically removes the `turn_id`, `target_key`, cancel sender, and any `pending_approval` — even on early errors or panics — strictly **before** terminal `done`/`error` events are emitted.
   - `run_id` is bound **immutably** on the first OpenAI SSE chunk `id` or `approval.request` for the current agent leg (matching Hermes upstream `gateway/platforms/api_server_openai_routes.py:799-812, 942`, where `completion_id` `chatcmpl-...` is the exact `run_id` registered for `/runs/{run_id}/approval` and `/stop`). Any subsequent `approval.request` carrying a different `run_id` fails closed (emit `error` and abort `stream_chat` with `Err`).
   - On every valid `approval.request`, Rust mints a fresh 128-bit CSPRNG `approval_id` (32 lowercase hex chars via `getrandom::fill`) and fails closed (aborting `stream_chat` with `Err`) on any nested `approval.request` while `pending_approval.is_some()`.
   - `hermes_respond_approval(turn_id, run_id, approval_id, decision)` MUST:
     1. Enforce `app_lock.require_unlocked()?`.
     2. Validate `decision` against exact allowlist `["once", "deny"]` (reject `"session"`, `"always"`, or anything else with `Err("Invalid approval decision")`).
     3. Validate `run_id` strictly: length `1..=128`, first char ASCII alphanumeric/`_`/`-`, remaining chars ASCII alphanumeric/`.``_``-`, and `!run_id.contains("..")` (blocks `.` / `..` path traversal).
     4. Under the `active_runs` mutex: verify `turn_id` exists, `meta.run_id.as_deref() == Some(run_id.as_str())`, and `meta.pending_approval` matches `approval_id` and `run_id`.
        - If `pending.in_flight` is `true`, return `Err("Approval response already in flight")`.
        - If `now_ms > pending.expires_at_ms`, clear `meta.pending_approval`, call `meta.approval_wakeup.notify_one()`, emit `approval_resolved { approval_id, approval_choice: "expired" }`, and return `Ok(ApprovalDecisionResult { status: "expired", choice: "expired", message: Some("Approval expired before it was sent.") })`.
        - Otherwise set `pending.in_flight = true`, clone `(endpoint, profile, env_path, approval_wakeup)` from `ActiveRunMeta` (never caller-supplied URLs or keys!), and release the mutex before issuing the HTTP POST.
     5. After HTTP POST completes:
        - On `2xx` or `404`/`409`: re-acquire mutex, clear `meta.pending_approval` (if matching `approval_id`), call `approval_wakeup.notify_one()` (re-arming `stream_chat`'s 90s idle timeout immediately), emit `approval_resolved`, and return `ApprovalDecisionResult`.
        - On transport error / timeout / `5xx`: re-acquire mutex, reset `pending.in_flight = false` (if matching `approval_id`) so the user can retry safely without stranding the Approval Card, and return `Err(redacted_error)`.
3. **SSRF, Literal-IP, Path, DNS-Rebinding & Proxy Defense (CWE-918):**
   - Delegate `validate_allowed_host_ip` in `src-tauri/src/hermes.rs` directly to `crate::net_guard::is_always_blocked_ip` (blocking literal `0.0.0.0/8`, `::`, `169.254.0.0/16`, `fe80::/10`, multicast, broadcast, and IPv4-mapped IPv6 equivalents — closing the `reqwest` literal-IP DNS-resolver bypass).
   - Tighten `validate_agent_endpoint` / `validate_agent_endpoint_strict` (enforcing identical rules in `#[cfg(test)]`'s `127.0.0.1` ephemeral-port branch) to reject query strings (`?`), fragments (`#`), userinfo, trailing-dot hostnames (`localhost.`), and validate `parsed.path()` strictly matches `/v1` or `/p/{valid_slug}/v1` (using `validate_profile_slug`, rejecting `..` and percent-encoded separators), returning the normalized `origin + path`.
   - Call `validate_agent_endpoint_strict` in `commands::conclave::add_agent` and `update_agent` before persisting endpoints to SQLite (replacing reliance on `core`'s substring `:8642` check).
   - Apply `.no_proxy()`, `redirect::Policy::none()`, and a shared `HermesDnsResolver` (`reqwest::dns::Resolve` checking `crate::net_guard::is_always_blocked_ip`) to **all** Hermes HTTP clients: `HermesClient` (`http`, `stream_http`), `probe_gateway`, and `execute_profile_probe`.
   - Enforce `validate_agent_endpoint` + `run_id` validation on `POST {v1_base}/runs/{run_id}/approval` and `POST {v1_base}/runs/{run_id}/stop`.
4. **Visual Command Integrity & Safe Focus (CWE-116):**
   - Sanitize **all** Approval Card text fields (`command`, `description`, `tool`, `risk`, `agent_name`, `host_label`) before emitting: strip ANSI CSI/OSC escape sequences, Unicode control chars (`ch.is_control()` except `\n` and `\t`), bidi controls (`U+061C`, `U+200E`, `U+200F`, `U+202A..=U+202E`, `U+2066..=U+2069`), zero-width/invisible separators (`U+200B..=U+200D`, `U+2028..=U+2029`, `U+2060`, `U+FEFF`, `U+00AD`), and Unicode Tags (`U+E0000..=U+E007F`).
   - Derive `host_label` in Rust from the parsed `ActiveRunMeta.endpoint` `host:port` (frontend may display a matching saved friendly host name if present).
   - Enforce a **64 KiB** cap on `command`: if exceeded, **fail closed** (do NOT truncate, do NOT render an Approve button; abort `stream_chat` with an error notice advising the user to inspect on Hermes Desktop).
   - Display the full un-truncated `command` inside a scrollable monospace `<pre className="whitespace-pre-wrap break-all">` with a line/byte indicator, alongside **Agent Name + Host Label + Tool Name + Risk Badge**.
   - Default focus goes to **`Deny`**; pressing `Esc` does NOT approve; there is **NO** `Ctrl/Cmd+Enter` approval shortcut (explicit click on **`Approve Once`** only).
5. **Resource Exhaustion / DoS Caps (CWE-400):**
   - SSE raw frame byte buffer: **≤ 256 KiB** — check `buffer.len().saturating_add(chunk.len()) > 256 * 1024` **before** extending the buffer; abort stream cleanly with error if exceeded.
   - Accumulated `content`: **≤ 2 MiB** (stop appending AND stop emitting `delta` events once reached; truncate at UTF-8 char boundary and record truncation notice).
   - Accumulated `reasoning`: **≤ 256 KiB** (stop appending AND stop emitting `reasoning` events once reached; truncate at UTF-8 char boundary).
   - `tool_calls`: **≤ 64 entries** per turn (stop appending/emitting `tool_progress` for new tools once reached), **≤ 4 KiB** per sanitized summary (UTF-8 boundary truncated), and **≤ 64 KiB** serialized `tool_calls_json` (progressively trim summaries to fit ≤ 64 KiB rather than dropping the array or failing insert).
   - Bounded HTTP body reads via async `read_capped_body_async`: **16 KiB** for error/control bodies (`stream_chat` non-2xx, `chat_with_agent`, `send_message`, `/approval`, `/stop`) and **2 MiB** for non-SSE `application/json` fallback in `stream_chat`.
   - Frontend `queued_prompts`: **≤ 10** per target key.
6. **Unified Secret Scrubbing (CWE-200 / CWE-532):**
   - Add a shared `pub(crate) fn redact_secrets(input: &str) -> String` in `src-tauri/src/diagnostics.rs` matching `src/diagnosticsFormat.ts` without `regex`: scrubs `Bearer <tok>`, `Authorization`/`Cookie`/`X-API-Key` values, `API_SERVER_KEY=`, `FORGEJO_TOKEN=`, `GH_TOKEN=`, `GITHUB_TOKEN=`, `VALDORIAN_*=`, JSON auth/TOTP/recovery keys (`access_token`, `refresh_token`, `challenge_token`, `secret_base32`, `totp_secret`, `otpauth_uri`, `passphrase`, `recovery_key`, `backup_codes`), `ghp_`, `github_pat_`, `sk-`, `VALD-...` recovery keys, URL `userinfo@` & `?token=/api_key=`, and OS home paths.
   - Apply `redact_secrets` in `DiagnosticsLog::record`, on full `hermes.rs` error strings (capped at 512 chars), on live `tool_progress`/`status`/`error` stream payloads, on persisted `reasoning`, and on persisted `tool_calls_json` summaries. Never log or toast raw Approval Card `command` or `description`.
7. **Local App Lock & Mid-Stream Hygiene (OWASP A01 / A07):**
   - Every IPC command in §5.3 enforces `app_lock.require_unlocked()?`.
   - In `stream_publisher` (`src-tauri/src/commands/conclave.rs`), gate **both** `app.emit("desk://agent-stream", ...)` AND `on_event.send(...)` behind `!app_lock.is_locked()`.
   - When `app_lock.is_locked()` becomes `true` mid-turn:
     - `coordinator::room_say` checks `app_lock.is_locked()` before starting each subsequent seated-agent leg; if locked, it breaks the loop cleanly with `stopped = true` (never starting an unauthorized next agent while locked).
     - An already-authorized in-flight leg that finishes while locked persists its message + `TurnMetadata` via `host.with_store_bypass_lock(...)`, and then **re-checks `app_lock.require_unlocked()?` before querying or returning any transcript rows** (returning `Err("App is locked")` instead of returning unredacted messages to a locked WebView).
     - Because `src/App.tsx` unmounts `<Shell>` when locked (clearing frontend `queuesByTarget` for security), `TurnRegistryProvider` calls `desk.listActiveTurns()` on mount/unlock to re-hydrate any still-running turns and pending Approval Cards without stranding them!
   - Cancellation hooks enforced in Rust:
     - `delete_agent(id)` (in **both** `commands/conclave.rs` and `src-tauri/src/mcp.rs`) cancels and clears pending approvals for all active runs matching `meta.agent_id == id` (covering `agent:`, `drawer:`, and `room:` legs).
     - `delete_room(id)` (in **both** `commands/conclave.rs` and `src-tauri/src/mcp.rs`) cancels `room:<id>`.
     - `set_scoped_session`, `set_agent_session`, `set_room_agent_session`, and `remove_room_agent` cancel matching active runs inside Rust.

---

## 3. Verified Hermes `:8642` Wire Protocol & SSE Parsing

Verified against Hermes Agent `gateway/platforms/api_server_openai_routes.py:799-812, 942, 1170-1240` & `api_server.py`:

### 3.1 Streaming Transport & UTF-8-Safe SSE Framing (`src-tauri/src/hermes.rs`)
- **`stream_http` timeout fix:** Remove the fixed `.read_timeout(60s)` from `stream_http` (keep `.connect_timeout(10s)`, `.no_proxy()`, `redirect::Policy::none()`, and `HermesDnsResolver`). Inside `stream_chat`'s `tokio::select!` chunk loop:
  - Enforce a **90-second idle timeout** when `pending_approval.is_none()`.
  - While `pending_approval.is_some()`, wait up to `pending.expires_at_ms` (capped at 15 minutes total) AND listen on `meta.approval_wakeup.notified()` so resolving an approval immediately re-arms the 90-second idle timeout!
  - If `pending.expires_at_ms` elapses locally before a response arrives, clear `pending_approval`, emit `approval_resolved { approval_id, approval_choice: "expired" }`, and resume the 90s idle timer.
- **UTF-8 & `\r\n` split-chunk safety:** Buffer raw `Vec<u8>` bytes from `response.chunk()`, checking `buffer.len().saturating_add(chunk.len()) <= 256 * 1024` before extending. Extract complete SSE frames using the **earliest** delimiter of `\n\n` or `\r\n\r\n`, normalize `\r\n` -> `\n` inside each extracted frame, and decode UTF-8 strictly per complete frame.

### 3.2 SSE Frame Mapping
Each frame parses `event:` (optional) and joins `data:` lines:

| SSE `event:` | JSON payload | Rust handling |
| --- | --- | --- |
| *(omitted / `message`)* | OpenAI chunk `{ id?, choices: [{ delta: { content?, reasoning_content?, reasoning?, thinking?, tool_calls? }, finish_reason? }], usage? }` | Capture first non-empty valid `id` (`chatcmpl-...`) as immutable `run_id` in `ActiveRunRegistry`. Append `delta.content` (cap 2 MiB; stop emitting after cap) -> `delta`. Append `delta.reasoning_content \| reasoning \| thinking` (cap 256 KiB; stop emitting after cap) -> `reasoning` + accumulate in `TurnText.reasoning`. Fallback `delta.tool_calls` -> upsert `PersistedToolCall` (cap 64) -> `tool`. `usage` -> `usage`. |
| `hermes.tool.progress` | `{ call_id?, tool?, name?, phase?, status?, summary?, args?, output?, duration_ms? }` | Map `phase`/`status` (`"start"\|"running"\|"in_progress"` -> `"running"`, `"error"\|"failed"` -> `"error"`, `"done"\|"complete"\|"completed"\|"ok"\|"success"` -> `"ok"`, default `"running"`). Upsert by `call_id` (fallback key `tool:<name>:<idx>`) into `TurnText.tool_calls` (cap 64, summary redacted & capped 4 KiB) -> emit `tool_progress`. |
| `hermes.status` | `{ status?, message?, phase? }` | Emit `status` with redacted & sanitized phase text. |
| `approval.request` | `{ run_id?, command?, description?, tool?, risk?, choices?: string[], timeout_secs? }` | Validate `run_id` (falling back to captured chunk `id`; if missing/invalid, mismatched against bound `run_id`, `command.len() > 64 KiB`, or `pending_approval.is_some()`, emit `error` and abort `stream_chat` with `Err`). Mint CSPRNG `approval_id`, clamp `timeout_secs` to `1..=900` (default `300`, `expires_at_ms = now_ms.saturating_add(secs * 1000)`), default omitted `choices` to `["once", "deny"]`, intersect with `["once", "deny"]` while always ensuring `"deny"` is available, store `PendingApprovalMeta` in `ActiveRunRegistry`, and emit `approval_request`. |

### 3.3 Run Control Endpoints & `HermesPort` Trait (`src-tauri/src/hermes.rs`)
- Extend `HermesPort` (`src-tauri/src/hermes.rs`) with:
  - `respond_approval(&self, endpoint: &str, profile: Option<&str>, env_path: Option<&str>, run_id: &str, choice: &str) -> Result<ApprovalDecisionResult, String>`
  - `stop_run(&self, endpoint: &str, profile: Option<&str>, env_path: Option<&str>, run_id: &str)` (best-effort)
  - Pass `turn_ctx: Option<StreamTurnContext>` (`turn_id`, `active_runs: Arc<ActiveRunRegistry>`, `approval_wakeup: Arc<Notify>`) into `stream_turn` / `stream_chat`.
- Extend `TurnText` (`src-tauri/src/hermes.rs`) with `reasoning: Option<String>`, `tool_calls: Vec<PersistedToolCall>`, and `elapsed_ms: i64`.
- Given normalized `v1_base` (validated via `validate_agent_endpoint`, ending in `/v1` or `/p/{slug}/v1`):
  - **Respond to Approval:** `POST {v1_base}/runs/{run_id}/approval` (`Authorization: Bearer <key>`, JSON `{"choice": "once" | "deny"}`, **15s timeout**, 16 KiB capped body read).
    - `2xx` -> emit `approval_resolved { approval_id, approval_choice: choice }` and return `ApprovalDecisionResult { status: "applied", choice, message: None }`.
    - `404` / `409` -> emit `approval_resolved { approval_id, approval_choice: "expired" }` and return `ApprovalDecisionResult { status: "expired", choice: "expired", message: Some("Approval already expired or resolved on the Hermes gateway.") }`.
  - **Graceful Server-Side Stop:** Inside `cancel_agent_turn(turn_id)` (receiving `HermesState`), if `ActiveRunRegistry` holds a validated `run_id`, spawn a best-effort `POST {v1_base}/runs/{run_id}/stop` (3s timeout, 16 KiB capped body, `validate_agent_endpoint` + no-proxy) and immediately fire the local `TurnCancel` watch channel + `approval_wakeup`.

---

## 4. SQLite Schema Migration `v34` & `core/` Store Verbs

### 4.1 Schema Migration (`core/src/db/schema.rs`)
Bump `user_version` from `33` to `34`. Use an allowlisted table check (`["agent_messages", "room_messages", "scoped_messages"]`) with bound `table_exists` / `column_exists` helpers so `v33 -> v34` is 100% idempotent, adding 6 columns to each table:
- `reasoning TEXT`
- `tool_calls_json TEXT`
- `prompt_tokens INTEGER`
- `completion_tokens INTEGER`
- `elapsed_ms INTEGER`
- `stopped INTEGER NOT NULL DEFAULT 0`

When reading `tool_calls_json`, fail open (`serde_json::from_str(...).unwrap_or_default()`) so corrupted JSON never breaks transcript loading.

### 4.2 Shared Structs & Store Verbs (`core/src/db/mod.rs`, `core/src/lib.rs`, `core/src/db/agents.rs`, `core/src/db/platform.rs`, `docs/store-verbs.md`)
```rust
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PersistedToolCall {
    pub id: String,
    pub name: String,
    pub status: String, // "running" | "ok" | "error"
    pub summary: Option<String>,
    pub duration_ms: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TurnMetadata {
    pub reasoning: Option<String>,
    pub tool_calls: Vec<PersistedToolCall>,
    pub prompt_tokens: Option<i64>,
    pub completion_tokens: Option<i64>,
    pub elapsed_ms: Option<i64>,
    pub stopped: bool,
}
```
Extend `AgentMessage`, `RoomMessage`, and `ScopedMessage` (defined in `core/src/db/mod.rs`, re-exported from `core/src/lib.rs`, and mirrored in `src/desk/types.ts`) with `reasoning`, `tool_calls`, `prompt_tokens`, `completion_tokens`, `elapsed_ms`, `stopped`.

New Store verbs (all added to **`docs/store-verbs.md`** in the same change per `AGENTS.md`):
- `append_agent_message_with_meta(&self, agent_id, role, content, meta: &TurnMetadata) -> Result<(), String>`
- `append_room_message_with_meta(&self, room_id, role, speaker, content, meta: &TurnMetadata) -> Result<Vec<RoomMessage>, String>`
- `append_scoped_message_with_meta(&self, thread_id, role, content, meta: &TurnMetadata) -> Result<ScopedMessage, String>`
- `clear_scoped_thread_messages(&self, thread_id) -> Result<(), String>`
- `clear_agent_messages(&self, agent_id) -> Result<(), String>`
- `clear_room_messages(&self, room_id) -> Result<(), String>`
- **Defense-in-depth validation inside `core/`:**
  - Validate `role` against `["user", "assistant", "system"]`; permit empty `content` only when `role == "assistant"` and (`meta.reasoning.is_some()` || `!meta.tool_calls.is_empty()`).
  - Enforce `reasoning <= 256 KiB`, `tool_calls.len() <= 64`, and serialized `tool_calls_json <= 64 KiB` (progressively trimming tool summaries at UTF-8 char boundaries if needed).
  - `clear_*_messages` verifies parent row (`scoped_threads` / `agents` / `rooms`) exists before deleting messages, and preserves `hermes_session_id` (since `/clear` clears local history while `/new` resets the Hermes session).
  - Existing `append_*_message` methods delegate with `&TurnMetadata::default()`.

### 4.3 Partial Output Preservation, Retry History Hygiene & Removal of `" [stopped]"` Suffix (`src-tauri/src/coordinator.rs`)
- Remove the legacy `" [stopped]"` string suffix (`coordinator.rs:295, 451, 515`, plus update `src/desk/previewAdapter.test.ts:148`) — UI renders the structured `stopped: true` muted `Interrupted` badge instead.
- **Tool completion finalization:** On `turn.stopped == true`, mark any `"running"` tool calls as `"error"`; on `turn.stopped == false`, mark any remaining `"running"` tool calls as `"ok"`. Persist if `content`, `reasoning`, or `tool_calls` is non-empty; if completely empty on stop, append nothing.
- **Outgoing LLM `turns` hygiene & `skip_user_append: true` (Retry):**
  - Across `stream_scoped_turn`, `stream_agent_chat`, and `room_say`: always filter out `"assistant"` rows where `content.trim().is_empty()` when building the outgoing `turns` vector for Hermes (so stopped thinking/tool-only rows never send `{"role": "assistant", "content": ""}` to OpenAI/Anthropic-backed gateways).
  - When `skip_user_append == true`:
    - Skip `"Say something."` empty-`content` validation and do NOT insert a new `"user"` row.
    - Require at least one prior `"user"` row in the thread (else return `Err("Nothing to retry.")`).
    - When building outgoing `turns`, slice off trailing `"assistant"` row(s) after the latest `"user"` row so the outgoing request always ends cleanly on `"user"`, while keeping historical SQLite rows append-only!
    - In `room_say`: if `from_agent_id.is_some()`, keep existing speaker-resume behavior; if `skip_user_append == true` without `from_agent_id`, retry from the latest `"user"` message (excluding trailing assistant messages from outgoing context).

---

## 5. Rust Backend IPC, Wire Schemas & Multi-Agent `room_say`

### 5.1 `ActiveRunRegistry`, RAII `ActiveTurnGuard` & Multi-Agent `room_say` Isolation (`src-tauri/src/lib.rs`, `coordinator.rs`)
```rust
#[derive(Debug, Clone)]
pub(crate) struct PendingApprovalMeta {
    pub approval_id: String,
    pub run_id: String,
    pub in_flight: bool,
    pub expires_at_ms: i64,
    pub payload: ApprovalRequestPayload,
}

#[derive(Debug, Clone)]
pub(crate) struct ActiveRunMeta {
    pub turn_id: String,
    pub target_key: String, // "drawer:<thread_id>" | "agent:<agent_id>" | "room:<room_id>"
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
}
```
- **Multi-agent `room_say` leg rebinding:** Inside `coordinator::room_say`'s sequential loop over seated agents:
  1. Check `app_lock.is_locked()` before starting each leg (if locked, break with `stopped = true`).
  2. Rebind `ActiveRunMeta` for each seated agent (updating `agent_id`, `agent_name`, `endpoint`, `profile`, `env_path`, clearing `run_id`, `pending_approval`, `live_content`, `live_reasoning`, `live_tools`) BEFORE calling `stream_chat`.
  3. Emit `speaker_start` when each seated agent begins and `step_done` right after its message persists to SQLite so `TurnRegistryProvider` resets the live bubble and reloads `room_messages` between speakers without mixing Agent 1 and Agent 2's deltas or endpoints!
- **Guard drop & terminal event ordering (`src-tauri/src/commands/conclave.rs`):**
  - Drop `ActiveTurnGuard` (and `RoomChainGuard` for rooms) strictly **before** emitting terminal `done { stopped }` or `error` on `desk://agent-stream` — so auto-dispatching a queued follow-up on `done` never hits `"A turn is already running..."`.
  - For `room_say`, if `Ok(outcome)` has `outcome.error.is_some()`, emit `kind: "error"` (NOT `done`) so queued auto-dispatch pauses cleanly!

### 5.2 Exact `AgentStreamPayload`, `ActiveTurnSnapshot` & `ApprovalDecisionResult` Schemas
Extend `AgentStreamPayload` (Rust + TS `src/desk/types.ts`) with backward-compatible optional fields:
```ts
export type PersistedToolCall = {
  id: string;
  name: string;
  status: "running" | "ok" | "error";
  summary: string | null;
  duration_ms: number | null;
};

export type ApprovalRequestPayload = {
  approval_id: string;
  run_id: string;
  agent_name: string;
  host_label: string;
  tool: string;
  risk: string;
  command: string;
  description: string;
  choices: ("once" | "deny")[];
  expires_at_ms: number;
};

export type AgentStreamPayload = {
  turn_id: string;
  target_key: string;
  agent_name?: string | null;
  kind:
    | "delta"
    | "reasoning"
    | "tool"
    | "tool_progress"
    | "status"
    | "usage"
    | "approval_request"
    | "approval_resolved"
    | "speaker_start"
    | "step_done"
    | "done"
    | "error";
  text: string;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  tool_call?: PersistedToolCall | null;
  approval?: ApprovalRequestPayload | null;
  approval_id?: string | null;
  approval_choice?: "once" | "deny" | "expired" | null;
  stopped?: boolean | null;
};

export type ApprovalDecisionResult = {
  status: "applied" | "expired";
  choice: "once" | "deny" | "expired";
  message: string | null;
};

export type ActiveTurnSnapshot = {
  turn_id: string;
  target_key: string;
  agent_id: number;
  agent_name: string;
  started_at_ms: number;
  content: string;
  reasoning: string;
  tool_calls: PersistedToolCall[];
  pending_approval: ApprovalRequestPayload | null;
};
```

### 5.3 Exact Tauri IPC Command Inventory (`src-tauri/src/commands/conclave.rs`, registered in `src-tauri/src/lib.rs`)
Every command enforces `app_lock.require_unlocked()?` (directly or via `HostState::with_store`):
1. **`hermes_respond_approval(turn_id: String, run_id: String, approval_id: String, decision: String)`** → `Result<ApprovalDecisionResult, String>`
2. **`list_active_turns()`** → `Result<Vec<ActiveTurnSnapshot>, String>` (re-hydrates active runs & pending Approval Cards on `TurnRegistryProvider` mount / post-unlock)
3. **`cancel_agent_turn(turn_id: String)`** → `Result<(), String>` (best-effort `/runs/{run_id}/stop` + local cancel)
4. **`clear_scoped_messages(thread_id: i64)`** → `Result<(), String>` (rejects with `Err("Stop the active turn before clearing.")` if `drawer:<thread_id>` is active in `ActiveRunRegistry`)
5. **`clear_agent_messages(agent_id: i64)`** → `Result<(), String>` (rejects if `agent:<agent_id>` is active)
6. **`clear_room_messages(room_id: i64)`** → `Result<(), String>` (rejects if `room:<room_id>` is active)
7. **Updated `stream_scoped_turn`, `stream_agent_chat`, `room_say`:** accept optional `skip_user_append: Option<bool>` (default `false`), enforce `ActiveTurnGuard` per `target_key`, suppress both `Channel` and `desk://agent-stream` while locked, and pass `target_key` + `TurnMetadata`.
8. **Browser `previewAdapter.ts` parity:** Implement all new methods (`hermesRespondApproval`, `listActiveTurns`, `clearScopedMessages`, `clearAgentMessages`, `clearRoomMessages`, and `skipUserAppend` option) plus an in-memory `CustomEvent("desk:preview-agent-stream")` event bus so `TurnRegistryProvider` works identically in browser preview and Tauri.

---

## 6. Shared Frontend Turn Engine & UI Surface Contract (`src/`)

### 6.1 Toast Upgrade & Shell-Level `TurnRegistryProvider`
1. **Extend `src/components/ui/toast.tsx`:** Add optional options `{ persistent?: boolean; actionLabel?: string; onAction?: () => void }` to `pushToast`, returning a toast `id: string`, plus `dismissToast(id: string)`. **Exempt `persistent` toasts from `current.slice(-3)` eviction** so normal status toasts never evict an active Approval Toast!
2. **Mount `TurnRegistryProvider` (`src/conclave/turnRegistry.tsx`) wrapping the full `ShellFrame` body (`src/Shell.tsx`):**
   - Placed inside `ShellFrame` (inside `DeskScopeProvider`, wrapping `<header className="shell-head">`, `<Outlet />`, and `<AgentDrawer />`) so the top-bar **Agents** badge, `AgentDrawer`, and `ChatRoom` all share one live registry.
   - **Sole consumer of `desk://agent-stream` (and `desk:preview-agent-stream`)**, guarded by a `cancelled` cleanup flag for `React.StrictMode` double-mount safety, with all IPC and toast side effects strictly outside React state updaters. Calls `desk.listActiveTurns()` on mount to re-hydrate any running turns or pending Approval Cards after reload or App Lock unlock.
   - Owns `dispatchTurn(...)` (so turns and background queue auto-dispatch keep working even when `AgentDrawer` is closed or `ChatRoom` unmounts), `turnsByTarget: Record<string, ActiveTurnState>`, `queuesByTarget: Record<string, QueuedPrompt[]>` (max 10), `revisionByTarget: Record<string, number>` (bumped on `step_done`/`done`/`error` so views reload SQLite messages cleanly), `pendingChatTarget` / `focusTarget(targetKey)` (so cross-room toasts navigating to `/chat` select the exact waiting `agent:<id>` or `room:<id>`), and sticky drawer state `drawerTarget` + `followRoom: boolean` (default `false`).
   - **Handling `openAgentDrawer(initialPrompt, options)` while another drawer turn is streaming:** Switches `drawerTarget` to the caller's current room scope (and preferred agent if provided) and loads `initialPrompt` into its composer, while the previously streaming drawer thread continues running untouched in `turnsByTarget` (reachable in 1 click via the drawer's **Active Threads** pill!).
   - **Queue auto-dispatch & toast cleanup:** When `done` arrives with `stopped !== true`, automatically shifts and dispatches the next `QueuedPrompt` for that `targetKey`. When `stopped === true` or `error` arrives, pauses auto-dispatch (keeping queued chips editable/removable). Auto-dismiss any target's persistent Approval Toast on `approval_resolved`, `step_done`, `done`, `error`, or cancel.
   - **Cross-Room Alerts:**
     - Top-bar **Agents** button in `Shell.tsx` shows an amber pulsing badge (`Approval needed`) when `pendingApprovalCount > 0`, or a subtle active indicator (`{n} running`) when background turns are running while the drawer is closed.
     - Unseen `approval_request` pushes a persistent clickable toast (`"{agentName} needs approval · Review →"`) that calls `focusTarget(targetKey)` (opening the drawer or navigating to `/chat` on the exact waiting target) and auto-dismisses once resolved.
     - Unseen `done` pushes a brief completion toast (`"{agentName} replied · Open →"`).

### 6.2 Shared Reusable Chat Primitives (`src/conclave/`)
Shared identically by **both** `src/AgentDrawer.tsx` and `src/ChatRoom.tsx` (preserving all existing Lyceum `Insert`/`Replace`/`Open Tab` and `ChatRoom` `Preview` buttons!):
1. **`TurnRecordDisclosure.tsx`:** Collapsed by default on completed assistant messages whenever `reasoning`, `tool_calls.length > 0`, or `stopped` is present (`Thought for 14s · 3 tools ▸` + muted `Interrupted` badge + token footer). Expanding reveals reasoning text and a collapsible **Tool-Call Accordion** (status glyph, tool name, duration, click-to-expand sanitized summary capped at `max-h-48`).
2. **`ApprovalCard.tsx`:** Inline amber card rendered inside the active turn when `pendingApproval != null`. Shows `Agent Name · Host Label · Tool`, risk badge, sanitized `description`, full un-truncated `command` in a scrollable monospace `<pre className="whitespace-pre-wrap break-all">` with line/byte indicator, **`Deny`** (receives initial focus!) and **`Approve Once`** (explicit click only).
3. **`useSmartAutoScroll.ts`:** Auto-scrolls only within `48px` of bottom; upward scroll detaches and shows a floating **`New output ↓`** pill.
4. **`ChatMessageBody.tsx`:** Adds allowlisted GitHub-style Callout blocks (`NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`) in `parseMessageBlocks`, precomputes `raw.toLowerCase()` once in `splitThinkBlocks` (eliminating $O(N^2)$ scanning) and wires `onLinkClick` on paragraph blocks, plus literal case-insensitive search term highlighting rendered strictly as React `<mark>` nodes (capped at 200 `<mark>` nodes per message, Unicode-safe slicing, zero regex ReDoS, zero `dangerouslySetInnerHTML`).
5. **Hover Message Action Bar:** Assistant turns get **Copy Markdown**, **Retry** (on latest assistant turn, disabled while streaming, passing `skipUserAppend: true`), and **+ Send to Board Card** (preserving existing Lyceum/Preview actions); User turns get **Copy** and **Edit in Composer** (loads into composer for clean re-send).
6. **Shared Composer Controls:**
   - Stays unlocked while streaming (`Enter` while `busy` stages a removable/editable **Queued** chip, max 10; `Shift+Enter` newline; **Stop** button + `Esc` registered on `DismissStackProvider` at priority `250` — above `agentDrawer: 200`, below `boardOverlay: 300` — so `Esc` stops streaming before dismissing the drawer!).
   - **Up-Arrow / Down-Arrow** prompt recall in empty composer.
   - **Slash (`/`) command autocomplete** (`/new`, `/retry`, `/clear`; all three disabled while the active target is streaming to prevent turn-teardown races).
   - **Detachable Room Context Chip** in `AgentDrawer` (shows the active scope context — tracking live room when `followRoom === true`, or pinned thread's room when `followRoom === false` — toggleable off/on with one click).
   - **In-Thread Search** toggleable filter bar in the Drawer & Chat headers (`Ctrl/Cmd+F` when focused inside chat, or click search button) using literal case-insensitive matching.

---

## 7. Verification & Acceptance Criteria

- **`core` (`cargo test --manifest-path core/Cargo.toml`):** `v33 -> v34` idempotent migration test, `append_*_message_with_meta` (including empty `content` with `reasoning`/`tool_calls` and `stopped: true`, role allowlist, byte caps), `clear_*_messages` (parent check + session preservation), fail-open malformed `tool_calls_json`, and `docs/store-verbs.md` updated with all 6 new verbs.
- **`src-tauri` (`cargo test --manifest-path src-tauri/Cargo.toml --lib`):**
  - Split-chunk UTF-8 + `\r\n` SSE framing tests for `approval.request`, `hermes.tool.progress`, `hermes.status`, `reasoning_content` accumulation, 256 KiB pre-append buffer cap, and 64 KiB `command` fail-closed refusal.
  - Security tests for `hermes_respond_approval` & `ActiveRunRegistry`: rejects when locked, rejects unknown `(turn_id, run_id, approval_id)`, rejects `..` traversal in `run_id`, rejects `"always"`/`"session"`, enforces `in_flight` concurrency lock + local expiry + safe retry on 5xx, handles `2xx` and `409` cleanly against a mock HTTP server, rejects literal `0.0.0.0/8` & bad `v1_base` paths, verifies `list_active_turns`, verifies `redact_secrets` + bidi/invisible/ANSI stripping.
  - `coordinator` tests: `room_say` multi-agent leg rebinding (`ActiveRunMeta` updated per seated agent) + `speaker_start`/`step_done` + mid-lock leg break, `skip_user_append: true` trimming trailing assistant rows from outgoing `turns`, and empty-content stopped assistant rows filtered from outgoing `turns`.
- **Frontend (`bun test` + `bun run build`):**
  - Pure unit tests for `TurnRegistry` reducer (sticky drawer across rooms, `openAgentDrawer` during active stream, `listActiveTurns` re-hydration, multi-speaker room steps, approval queue + cross-room badges + persistent toast non-eviction, follow-up queue auto-dispatch & pause on `stopped: true`/`error`), `useSmartAutoScroll`, `parseMessageBlocks` callouts + capped literal `<mark>` search highlighting, slash autocomplete, Up-arrow prompt recall, and updated `previewAdapter.test.ts`.
  - `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` exits `0`.
