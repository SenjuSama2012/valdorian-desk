# Phase 6.1 — Rust Core, Host Seam & SyncCodec Deepening (Wave 1)

## Goal

Eliminate live multi-device `Sync Delta` schema drift and `initial_backfill` loss, break cyclic coupling between the Rust `Turn Engine` and Hermes HTTP transport, unify Desk mutation invariants across glass commands and Desk MCP, harden MCP/Hermes/Auth trust boundaries, and deepen `Sync Account` auth/session management across `core/`, `src-tauri/`, and `sync-server/` without changing any user-facing UI or breaking existing SQLite databases.

## Fence & Out of Scope

- **IS:** Structural deepening, live bug fixes, and AppSec hardening in `core/src/db/`, `src-tauri/src/`, `sync-server/src/`, and `docs/store-verbs.md`:
  1. Typed `SyncCodec` module in `focus-core` + `SyncServerPort` / `RecoveryKeyVault` seams in `src-tauri/src/sync_engine.rs` + `initial_backfill` / `sync_deferred` fixes.
  2. Unified Rust `TurnEngine` module + one-way async `HermesGateway` port with split internal modules (`hermes/{mod,auth,sse,client}.rs`).
  3. Single `HostState` Desk mutation seam (`Arc<HostStateInner>`) + decoupled internal Desk MCP modules (`mcp/{mod,proposals,tools,server}.rs`) + `pub fn Store::board_card(id)`.
  4. `SyncAccountClient` module on the host, `HostState` lock-guard reuse + webview close on `local_lock_lock_now`, and async `AuthStore` module in `sync-server/src/auth/`.
- **IS NOT:** Frontend React/TypeScript changes (Waves 2 & 3), new SQLite tables or breaking schema migrations, new MCP tools, new `Sync Server` wire routes, or new product features.

---

## 1. Typed `SyncCodec` & End-to-End Sync Seam (`core/src/db/sync.rs`, `src-tauri/src/sync_engine.rs`)

### Problem & Live Bugs Fixed
`core/src/db/sync.rs` maintains three untyped `serde_json::Value` SQL↔JSON pathways (`backfill_sync_ids`, `enqueue_sync_upsert_inner`/`maybe_soft_delete_sync_row`/`maybe_enqueue_focus_sitting`, and `apply_*`), causing live cross-device failures:
1. `maybe_soft_delete_sync_row` enqueues `op = "delete"`, rejected by `sync-server` (`HTTP 400`, expects `"upsert" | "tombstone"`) and ignored by `apply_*`.
2. `board_card` omits `board_sync_id` on live capture (deferring every card edit forever); `priority` is `INTEGER CHECK (1..=99)` in SQLite but read as `String` in backfill/apply; `assignee` falls back to `""` violating `CHECK (assignee IN ('default', 'frey', 'gabiru'))`; `description` reads nullable column as `String`.
3. `apply_board_card_event` and `apply_card_diablo_line` `INSERT` into non-existent columns (`kind, created_at` and `sender, body, created_at`); `board_card_event` for `field == "column"` sends raw local `column_id` instead of translating to `column_sync_id`.
4. `board_groups`, `boards`, `board_columns`, and `focus_lines` have `NOT NULL` `created_at`/`updated_at` columns omitted on `apply_*` `INSERT`; `drafts.folder` (`TEXT NOT NULL DEFAULT ''`) is dropped in backfill/apply; `focus_sittings` stamps `"seed:focus-sitting:main"` on live capture vs `"singleton:focus-sitting:1"` on backfill/apply.
5. `backfill_sync_ids` skips `board_card_events`, `card_diablo_lines`, and `highlights`; `set_sync_cursor` prematurely hardcodes `initial_backfill = 1` before backfill runs; `drain_deferred_deltas` uses `LIMIT 100` in a single pass (starving rows 101..500 and multi-level hierarchies); `books.source_url` uses a weak prefix check; `sync.rs` uses `format!` SQL strings; and `SyncEngineState::run_sync_cycle` hardcodes `reqwest` + `keyring::Entry` inline.

### Design & Contracts
- **Canonical `SyncOp` & Paired `(EntityType, SyncPayload)` Wire Format (`core/src/db/sync.rs`):**
  - Define `pub enum SyncOp { Upsert, Tombstone }` serializing strictly to `"upsert"` and `"tombstone"`.
  - Keep the existing paired envelope format (`entity_type` on the outer `OutboxDelta` / `DecryptedRemoteDelta` envelope; `payload` JSON contains only entity fields — **do not** use `#[serde(tag = "entity_type")]`).
  - **Exact legacy `"delete"` normalization & AEAD contract:**
    1. `list_outbox_batch` normalizes legacy `op == "delete"` → `SyncOp::Tombstone` *before* constructing `envelope`, `delta_aad`, and outbound wire JSON so every push sends canonical `"tombstone"`.
    2. On pull in `sync_engine.rs`, compute `delta_aad` using the exact wire `item.op` string, verify `SyncOp::from_legacy_str(&item.op) == Ok(decrypted.op)` (and exact string match whenever `item.op` is canonical `"upsert"`/`"tombstone"`), and normalize legacy `sync_deferred` rows on drain.
  - Define `pub enum EntityType` covering all 13 `ALLOWED_ENTITY_TYPES` (`board_group`, `board`, `board_column`, `board_card`, `board_card_event`, `card_diablo_line`, `calendar_event`, `focus_sitting`, `focus_line`, `draft`, `book`, `note`, `highlight`) and a matching typed `SyncPayload` enum matching `core/src/db/schema.rs` **verbatim**:
    - **`board_group`**: `{ name: String, position: i64, created_at?: String, updated_at?: String }` (`apply` supplies RFC 3339 UTC `now` fallback when `created_at`/`updated_at` absent on legacy deltas).
    - **`board`**: `{ name: String, group_sync_id: Option<String>, position: i64, created_at?: String, updated_at?: String }` (`created_at`/`updated_at` fallback on insert).
    - **`board_column`**: `{ board_sync_id: String, name: String, position: i64, created_at?: String, updated_at?: String }` (`created_at`/`updated_at` fallback on insert).
    - **`board_card`**: `{ board_sync_id: String, column_sync_id: String, title: String, description: Option<String>, position: i64, lane: String, card_date: Option<String>, at_time: Option<String>, card_type: String, completed_at: Option<String>, archived_at: Option<String>, diablo_marked_at: Option<String>, cadence: Option<String>, assignee: Option<String>, priority: Option<i64>, remind_minutes: Option<i64>, reminded_at: Option<String>, created_at?: String, updated_at?: String }`.
      - Custom `priority` deserializer: accepts integer `1..=99` (rejecting out-of-range integers `< 1 || > 99` to `None`) OR legacy strings with fixed deterministic mapping `"high" => Some(1)`, `"medium" => Some(2)`, `"low" => Some(3)`, `"normal" | "" => None`.
      - Normalize `assignee` to `Some("default" | "frey" | "gabiru")` or `None`; normalize `cadence` to `Some("day" | "week" | "month")` or `None`; normalize `card_type` to `"simple" | "advanced"` (default `"simple"`).
      - In `apply_board_card`, verify `SELECT id, board_id FROM board_columns WHERE sync_id = ?1` satisfies `col.board_id == board_id` (deferring or rejecting cross-board mismatches).
    - **`board_card_event`**: `{ card_sync_id: String, at: String, field: String, old_value: Option<String>, new_value: Option<String>, actor: String }` (append-only, ADR 0012). When `field == "column"`, `SyncCodec::encode_row` translates local integer `column_id` strings in `old_value`/`new_value` to `column_sync_id` (and `apply_board_card_event` translates `column_sync_id` back to local `column_id`, deferring via `DeferredMissingParent` if that column is not yet local).
    - **`card_diablo_line`**: `{ card_sync_id: String, role: String, content: String }` (append-only, inserting strictly into `(card_id, role, content, sync_id, sync_hlc)`).
    - **`calendar_event`**: `{ day: String, kind: String, text: String, at_time: Option<String>, created_at?: String, updated_at?: String }`.
    - **`focus_sitting`**: `{ pinned_card_sync_id: Option<String>, body: String, updated_at?: String }`. Canonical `entity_sync_id` is `"singleton:focus-sitting:1"`. `SyncCodec::encode_row` replaces `maybe_enqueue_focus_sitting`, normalizes `"seed:focus-sitting:main"` → `"singleton:focus-sitting:1"`, and emits `pinned_card_sync_id: None` when the referenced `board_card` has `deleted_at IS NOT NULL`. If `pinned_card_sync_id` is non-empty and not yet present locally, defer (`DeferredMissingParent`, with bounded fallback if permanently absent after fixed-point drain).
    - **`focus_line`**: `{ text: String, done: bool, position: i64, created_at?: String, updated_at?: String }` (`updated_at` always populated on `INSERT` via payload or `now` fallback).
    - **`draft`**: `{ title: String, body: String, folder: Option<String>, tags_json: Option<String>, created_at?: String, updated_at?: String }`. Bind `folder.unwrap_or_default()` (`TEXT NOT NULL DEFAULT ''`) and `tags_json.unwrap_or_else(|| "[]".to_string())`, preserving both on `Conflict Copy` creation. Derive `Conflict Copy` `entity_sync_id` with a fixed bounded length `conflict:<sha256_hex_prefix_32>:<delta_id_prefix_16>` (`<= 58` bytes, never exceeding `sync-server`'s 128-byte limit even across nested conflicts).
    - **`book`**: `{ title: String, author: String, status: String, source_kind: String, source_url: String, created_at?: String, updated_at?: String }`. Strictly **excludes** `source_path`. Add `url = "2"` (already verified in workspace `Cargo.lock`) to `core/Cargo.toml` and validate non-empty `source_url` fail-closed (`Err(...)` on `apply_book`) via `url::Url::parse`: allow only `http`/`https`, reject userinfo, control chars, `localhost`/`*.localhost`/trailing-dot, loopback, link-local/metadata (`169.254.0.0/16`, `fe80::/10`), unspecified (`0.0.0.0`, `::`), multicast, broadcast (`255.255.255.255`), IPv4-mapped IPv6, and IPv6 ULA (`fc00::/7`). Empty `""` is permitted.
    - **`note`**: `{ book_sync_id: String, content: String, location: String, created_at?: String, updated_at?: String }`.
    - **`highlight`**: `{ book_sync_id: String, note_sync_id: Option<String>, text: String, location: String, created_at?: String, updated_at?: String }` (emit `note_sync_id: None` when referenced `note` has `deleted_at IS NOT NULL`).
  - **Wire structs & backfill:**
    - Keep `OutboxDelta` and `DecryptedRemoteDelta` wire fields (`op: String`, `entity_type: String`) at the crate boundary during AEAD verification so canonical exact-match vs legacy `"delete"` normalization can be verified before converting to `(EntityType, SyncOp, Option<SyncPayload>)`.
    - Replace all `format!("... {table} ...")` SQL strings in `core/src/db/sync.rs` with static `match entity_type` SQL literals (zero string interpolation).
    - Both `backfill_sync_ids` (covering all 13 tables, skipping rows whose parent `board_group`/`board`/`board_column`/`board_card`/`book` has `deleted_at IS NOT NULL`) and `maybe_enqueue_sync_upsert` call `SyncCodec::encode_row(conn, entity_type, row_id) -> Result<Option<SyncPayload>, String>`.
    - `set_sync_cursor` inserts `initial_backfill = 0` on first row creation (and preserves existing `initial_backfill` on update); only `backfill_sync_ids` flips `initial_backfill = 1` upon completing all 13 tables inside one SQLite transaction.
    - `drain_deferred_deltas` drains all `<= 500` rows in topological parent-first order across up to 5 fixed-point passes (normalizing legacy `"delete"` in-memory before `apply_single_delta`).
    - On unexpected outbox enqueue SQL errors (when a `Sync Account` is active), log a fixed sanitized warning (`eprintln!("sync outbox enqueue failed for {entity_type:?}")`, never raw SQL, payloads, or paths) while keeping mutations non-fatal.
    - Update `core/tests/phase4_store.rs` to assert canonical `d.op == "tombstone"`.
- **`SyncEngineState` & `SyncServerPort` Seam (`src-tauri/src/sync_engine.rs`):**
  - Use `Pin<Box<dyn Future<Output = Result<T, E>> + Send + '_>>` (no new `async-trait` crate) for `dyn`-compatible async ports:
    - `SyncServerPort`: `get_key_check(server_url, allow_local_http, token)`, `put_key_check(server_url, allow_local_http, token, body)`, `pull_deltas(server_url, allow_local_http, token, after_seq, limit, exclude_self)`, `push_deltas(server_url, allow_local_http, token, batch)`, `status(server_url, allow_local_http, token)`.
    - `RecoveryKeyVault`: `load_key(&account_id)`, `store_key(&account_id, key)`, `clear_key(&account_id)`.
  - Production adapters: `HttpSyncServerAdapter` and `KeyringRecoveryKeyVault`. Test adapters: `InMemorySyncServer` (sharing issued bearer-token `(account_id, device_id)` map with `SyncAuthPort` so `exclude_self=true` works accurately across Store A and Store B, enforcing `ALLOWED_ENTITY_TYPES` and `is_valid_op` identically to `sync-server`) and `InMemoryKeyVault`.
  - Add an `AtomicU64` `session_epoch` on `SyncEngineState`: `clear_local_session` increments `session_epoch` while holding `ram` (without locking `sync_lock`, preventing deadlock on `SessionRevoked`), and `run_sync_cycle` checks `session_epoch == start_epoch` **inside** every `with_store` closure and **inside** every `self.ram.lock()` critical section (including final error/syncing teardown).
  - When skipping an oversized delta (`> 200 KiB`), record a redacted warning in `SyncStatusDto.last_error` / diagnostics and **continue** the push loop rather than breaking early if subsequent outbox rows remain.
  - Re-check `lock.is_locked()` before emitting `desk://sync-updated` / `desk://store-changed` from the background sync loop (`src-tauri/src/lib.rs`) and post-await `sync_*` commands (`src-tauri/src/commands/auth.rs`).

---

## 2. Unified Rust `TurnEngine` & Decoupled Async `HermesGateway` Seam

### Problem
Turn execution spans `commands/conclave.rs` (3× duplicated lifecycles), `coordinator.rs`, `turn_registry.rs`, and `hermes.rs` (4,097 lines) with a dependency cycle (`hermes.rs` mutates `ActiveRunRegistry`), redundant `HostState::room_chains`, `spawn_blocking` wrapping async streaming, env-var drift (`FOCUS_HERMES_MAINRIG` vs `FOCUS_HERMES_MAINRIG_BASE`), and SSRF/credential leaks in legacy methods (`send_message` sends MainRig's bearer token to arbitrary `agent.endpoint` without `validate_agent_endpoint`).

### Design & Contracts
- **One-way async `HermesGateway` seam (`src-tauri/src/hermes/{mod.rs, auth.rs, sse.rs, client.rs}`):**
  - `auth.rs`: single canonical validator & credential resolver used by **every** `HermesGateway` call (streaming, polling, approvals, stop, probes, and all legacy methods):
    - `validate_agent_endpoint` / `validate_agent_endpoint_strict` / `validate_probe_url`: reject raw `..`, `\`, `%2e`, `%2f`, `%5c` **before** `Url::parse`; block userinfo, trailing-dot `localhost.`, IPv6 ULA (`fc00::/7`, including inside `HermesDnsResolver` in `src-tauri/src/net_guard.rs`), unspecified, link-local/metadata, multicast, broadcast, and IPv4-mapped IPv6 while permitting local loopback (`127.0.0.1:8642` / `localhost:8642`) for local Hermes; redirect-disabled HTTP clients. Route `list_agents` and `dry_run_capabilities` through this validator.
    - Single bearer resolver (`bearer_for_parts`) honoring `FOCUS_HERMES_MAINRIG` > `FOCUS_HERMES_MAINRIG_BASE` and `FOCUS_HERMES_OPTIPLEX` > `FOCUS_HERMES_OPTIPLEX_BASE` consistently — **never** sending MainRig's local token to a foreign remote endpoint. Route `profile_token` through `safe_env_path`.
    - Bounded, symlink-safe `read_env_value` (walk parent dirs + open with `O_NOFOLLOW` on Unix + `fstat` regular-file check + `<= 64 KiB` capped `take()` read); apply parent-dir non-symlink checks to `FOCUS_HERMES_*_ENV`; use `entry.file_type()` in `discover_local_profiles`.
  - `sse.rs`: pure UTF-8 SSE parser + `StreamAccumulator` preserving all caps (256 KiB SSE buffer, 2 MiB content, 256 KiB reasoning, 64 tool calls, 64 KiB `MAX_APPROVAL_COMMAND_BYTES`, `sanitize_approval_text` ANSI/bidi/invisible scrubbing, narration divider on `hermes.tool.progress`).
  - `client.rs`: replaces `HermesPort` completely with async `HermesGateway` (using `Pin<Box<dyn Future<...> + Send + '_>>` and async `reqwest::Client` with bounded body reads — 4 MiB max for completions, 64 KiB max for control/auth JSON — eliminating `reqwest::blocking::Client` so Tokio workers never panic):
    - Methods: `stream_turn`, `poll_run_status` (returning typed `Option<PolledRunStatus>` with `status` + `pending_controls`), `respond_approval`, `stop_run`, `probe_gateway`, `probe_profile` (callable even when `HermesState` is unconfigured at boot), `chat_with_agent`, `ask_diablo`, `send_message`, `list_agents`, `dry_run_capabilities`, `discover_missing_models`.
    - **Zero dependency on `ActiveRunRegistry` or `turn_engine.rs`.**
    - `stream_turn` returns an async `mpsc::Receiver<GatewayEvent>` of typed `GatewayEvent`s (`RunStarted`, `Delta`, `Reasoning`, `Tool`, `ToolProgress`, `Status`, `ApprovalRequested { payload, hermes_request_id, execution_generation }`, `ApprovalCleared`, `Usage`, `Error`, `Done`; non-SSE JSON completions emit `Delta` + `Usage` + `Done`) and removes its internal 2s poll loop & idle-timeout logic (delegating timeout/poll control to `TurnEngine`).
- **Deep Rust `TurnEngine` module (`src-tauri/src/turn_engine.rs`, absorbing `turn_registry.rs` + streaming orchestration from `coordinator.rs` & `commands/conclave.rs`):**
  - Defines `TurnTarget` (`Agent(i64) | Drawer { thread_id: i64 } | Room { room_id: i64 }`), `StreamSink` (`emit_channel_and_global` + `emit_terminal`, with `TauriStreamSink` preserving exact `desk://agent-stream` + `Channel` wire compatibility and `Local App Lock` suppression, and `VecStreamSink` in tests).
  - Owns the complete turn loop (`tokio::select!` over `GatewayEvent` stream, `cancel` watch channel, 90s idle timeout **suspended up to 900s while an approval is pending** and resumed via `approval_wakeup: Arc<Notify>`, and 2s `poll_run_status` fallback with unified `seen_approval_requests` deduplication across SSE + poll).
  - Owns multi-speaker `room_say` orchestration (`rebind_agent`, `SpeakerStart`, `StepDone`, `RoomSayOutcome`), `TalkMidnight` day-divider handling for `Drawer` turns, `Turn Record` persistence (in-flight turns that complete after mid-turn lock persist via `with_store_bypass_lock` while suppressing UI stream emissions until unlock), guard-drop-before-terminal-event ordering, `respond_approval` (exact 3-key `{ choice, request_id, execution_generation }`), and `cancel_turn` / `cancel_runs_for_agent` / `cancel_runs_for_target` (returning `Vec<StopTarget>` or spawning best-effort `/stop`).
  - Removes redundant `HostState::room_chains` and removes `spawn_blocking` around `stream_turn`. Non-streaming `coordinator.rs` helpers (`confirm_diablo_card`, `reply_diablo_card`, `ask_diablo`, `reset_diablo_session`, `backfill_missing_models`) stay cleanly scoped in `coordinator.rs` calling `HermesGateway` + `HostState`.

---

## 3. Single `HostState` Desk Mutation Seam & Decoupled Desk MCP

### Problem
`src-tauri/src/mcp.rs` (4,034 lines) bypasses `sync_write_notify` (`lock_store` instead of `with_store`), constructs a fake `McpState` for `approve_from_app`/`deny_from_app`, forks `DeskHandle` under `#[cfg(test)]`, duplicates Adler/Turn delete cleanup from `commands/*`, reallocates `catalog()` on every `tool_class()` call, lacks `Host` header validation (DNS rebinding), leaks `423 Locked` before pairing-code auth on `/mcp/pair`, and leaves `ProposalQueue` uncapped.

### Design & Contracts
- **Public `Store::board_card(id)` (`core/src/db/cards.rs` + `docs/store-verbs.md`):**
  - Convert `CARD_SQL` in `core/src/db/cards.rs` to a `macro_rules! card_sql` static literal helper across **all 6** query sites (`cards.rs:11, 469, 594, 646, 703, 783` — zero `format!` SQL in `cards.rs`).
  - Expose the existing private `Store::board_card(&self, id: i64) -> Result<BoardCard, String>` as `pub fn board_card(&self, id: i64) -> Result<BoardCard, String>` (preserving all 28 internal callers!), joining `boards b ON b.id = c.board_id WHERE c.id = ?1 AND c.deleted_at IS NULL AND b.deleted_at IS NULL` and returning fixed generic error messages (never raw SQLite traces).
  - Document `board_card` in `docs/store-verbs.md` in the same change and delete both O(N) `find_card` loops in `mcp.rs` and `coordinator.rs`.
- **Cloneable `HostState` (`Arc<HostStateInner>`) & Single Desk Mutation Seam (`src-tauri/src/lib.rs`, `src-tauri/src/host_ops.rs`):**
  - Refactor `HostState` into a lightweight `#[derive(Clone)] pub struct HostState(Arc<HostStateInner>)` so `app.manage(state)` and all existing `tauri::State<'_, HostState>` command signatures keep working untouched while `ProposalEngine` and background tasks hold `HostState` directly.
  - Wire `Option<Arc<library_adler::LibraryAdlerStore>>` onto `HostState` at boot and expose authoritative mutation helpers accepting an optional generic-error `before_delete` / `after_delete` hook (preserving `ConfirmFail::Stale` vs `ConfirmFail::Message` for MCP while simple callers pass no hook) executed inside the **same** `Mutex<Store>` acquisition:
    - `delete_book(id, hook)`, `delete_book_note(id, hook)`, `delete_book_highlight(id, hook)`: enforces `Local App Lock`, runs `before_delete` + SQLite delete + `after_delete` under one store lock, notifies `sync_write_notify`, then runs best-effort `LibraryAdlerStore` sidecar prune (logging redacted diagnostics on sidecar IO error without rolling back SQLite).
    - `delete_agent(id, gateway, hook)`, `delete_room(id, gateway, hook)`: enforces `Local App Lock`, runs `before_delete` + guarded SQLite delete + `after_delete` under one store lock **first**, and **only on `Ok`** notifies `sync_write_notify`, cancels active `TurnEngine` runs, and dispatches best-effort `/stop` via `Option<Arc<dyn HermesGateway>>`.
  - Evolve the existing `DeskEvents` trait (`mcp.rs:592`) into `pub(crate) trait DeskEvents: Send + Sync` preserving exact existing wire payloads (`StoreChange::to_json()` and `{"proposalId", "summary", "tool"}`), with `TauriDeskEvents(AppHandle)` and `RecordingDeskEvents` in tests — eliminating the `#[cfg(test)] DeskHandle` fork.
- **Decoupled Desk MCP (`src-tauri/src/mcp/{mod.rs, proposals.rs, tools.rs, server.rs}`):**
  - `proposals.rs`: `ProposalEngine` owns `Mutex<ProposalQueue>` (capped at 64 active pending / 256 retained entries, evicting expired/decided entries on push and **failing closed** with `"Too many pending approval proposals"` if all 64 pending slots are active; removing the duplicate queue on `HostState`) + `HostState` + `Arc<dyn DeskEvents>` + `Option<Arc<dyn HermesGateway>>`. Managed via `app.manage(proposal_engine)` so `commands/system.rs::mcp_approve` / `mcp_deny` call `ProposalEngine` directly with **zero dummy `McpState`**.
  - `tools.rs`: `OnceLock`-cached tool catalog pairing schema, `ToolClass`, and handler once; every MCP write passes through `HostState::with_store` (fixing the missing 2s `sync_write_notify` trigger).
  - `server.rs`:
    - Strict `Host` header allowlist on **both** `/mcp` and `/mcp/pair`: require **exactly one** valid `Host` header matching `127.0.0.1:<port>` or configured CGNAT IP `:<port>` (rejecting missing, duplicate, or DNS-rebinding `Host` headers with `403`; update `mcp.rs` `oneshot` test helpers to send `Host: 127.0.0.1:<port>`).
    - Strict `Origin` validation: absent allowed only when `Host` matches; empty or duplicate `Origin` headers return `403`; present `Origin` must pin exact `(scheme, host, port)` (`tauri://localhost`, `http://tauri.localhost`, or exact allowed loopback dev/MCP port).
    - On `/mcp`: validate `Host`/`Origin` → constant-time bearer auth (`401`) → `Local App Lock` check (`423 Locked`).
    - On `/mcp/pair`: validate `Host`/`Origin` → validate JSON & 6-digit pairing code in constant time (`401` on invalid/expired/missing code) → check `Local App Lock` **after** constant-time code match and **before** consuming the pairing slot (`423 Locked` without leaking the token or providing a pre-auth oracle).
    - Harden `load_mcp_token`: verify parent dir non-symlink + open with `O_NOFOLLOW` (Unix) + `is_file()` + `<= 256` byte capped read.

---

## 4. `SyncAccountClient`, Unified `Local App Lock` Guard & Async `AuthStore`

### Problem
`commands/auth.rs` (1,006 lines) puts 10 HTTP auth flows in Tauri command handlers, copy-pastes session teardown 4×, lacks UUID validation on `device_id` (path injection), drops keychain refresh tokens during `auth_logout` (leaving server sessions alive 30 days), fails to clear prior account state on account switch, and `local_lock_lock_now` leaves open Research/Calibre webviews accessible. `sync-server/src/auth.rs` (1,820 lines) fuses Axum handlers with SQLite transactions and duplicates `INSERT INTO device_sessions` 3×.

### Design & Contracts
- **Host `SyncAccountClient` (`src-tauri/src/auth.rs`):**
  - Owns all 10 `Sync Account` & `Device Session` workflows + `refresh_session` behind `SyncAuthPort` (async via `Pin<Box<dyn Future + Send + '_>>`, with 64 KiB bounded JSON response reads; implemented by `HttpSyncServerAdapter` and `InMemorySyncServer`, injected into `AuthClientState` so `SyncEngineState::run_sync_cycle` shares it cleanly).
  - Validates `device_id` strictly via `uuid::Uuid::parse_str` in `revoke_device` before building the URL.
  - `logout` loads refresh token from `keychain_load_refresh` when RAM is empty so `POST /v1/auth/logout` revokes the server session even after an app restart.
  - Single canonical `clear_local_session(host: &HostState, auth: &AuthClientState, sync: &SyncEngineState)` clears RAM tokens, keychain refresh token, `RecoveryKeyVault`, `sync_account_state`, `sync_state`, and bumps `sync.session_epoch`; called by logout, self-revoke, `SessionRevoked`, AND automatically whenever `register`/`login`/`verify_totp` signs into a different `account_id` or `server_url`.
- **Unified `Local App Lock` Guard & Webview Close on Lock (`src-tauri/src/lib.rs`, `src-tauri/src/commands/`):**
  - Expose `HostState::is_locked()`, `HostState::set_locked(bool)`, and `HostState::try_unlock(...)` delegating to `app_lock`. Commands that already take `State<'_, HostState>` drop their redundant `State<'_, Arc<AppLockState>>` parameter and call `state.require_unlocked()?` directly (explicit allowlist when locked: `auth_get_status`, `local_lock_unlock`, `research_browser_close`, `calibre_browser_close`). Commands without `HostState` retain `AppLockState`.
  - `local_lock_lock_now` (accepting `app: tauri::AppHandle`) sets `locked = true` **first** (after confirming `local_app_lock` exists so no concurrent `*_browser_open` can race in), then closes both Research and Calibre webviews (ignoring close errors so locking never fails open). Remove `require_unlocked()?` from `research_browser_close` (`commands/lyceum.rs`) and `calibre_browser_close` (`commands/library.rs`) so unmount teardown never fails under lock.
- **Async `Sync Server` `AuthStore` (`sync-server/src/auth/{mod.rs, store.rs, handlers.rs}`):**
  - `AuthStore` is an async facade holding `DbHandle` + `argon2_sem` (never running Argon2id inside `db.exec(...)` so the SQLite worker thread is never starved), preserving dummy-hash verification on missing/locked accounts, single `issue_device_session`, and server-side `Uuid::parse_str` validation on `revoke_device`. Keep `pub db: DbHandle` on `AppState` for `sync.rs` and `main.rs`.
  - Single typed `AuthError` enum covering all existing auth status codes (`400`, `401`, `403`, `409`, `503`, `500`), mapping `NotFound`, `InvalidPassword`, and `Locked` to identical `401 {"error":"Invalid credentials"}` (preserving account/lockout enumeration immunity).
  - `sync-server/src/auth/mod.rs` re-exports `AppState`, `authenticate_bearer`, `json_error`, `security_headers_and_origin_guard`, and all handlers.

---

## Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

1. **SQL Injection Defense-in-Depth (12 Controls):** Every query in `SyncCodec`, `Store::board_card`, `HostState`, and `AuthStore` uses strictly parameterized `rusqlite::params![]` statements with static compile-time SQL literals (zero `format!` SQL interpolation — verified by a unit/source check in `core/src/db/sync.rs` and `cards.rs`). Closed Rust enums validate all entity/op identifiers; `books.source_url` uses `url::Url::parse`; `device_id` uses `Uuid::parse_str`; query outputs stay bounded; raw SQL/driver strings are never surfaced to users.
2. **Access Control, Auth & Listeners:** `Local App Lock` closes external webviews on lock, re-checks lock before emitting background sync events, and guards every non-allowlisted command. MCP enforces strict `Host` + `Origin` allowlists, constant-time auth/pairing checks before `423 Locked`, symlink-safe token reading, and capped `ProposalQueue`. `Sync Server` preserves `argon2_sem` and uniform `401` responses.
3. **SSRF, Redirects & Filesystem:** Every `HermesGateway` request routes through `validate_agent_endpoint` (blocking IPv6 ULA, trailing dots, userinfo, path traversal, redirects) + `bearer_for_parts`. `read_env_value` rejects symlinks and caps reads at 64 KiB; `discover_local_profiles` uses `entry.file_type()`. `books.source_path` is strictly excluded from `SyncCodec`.
4. **AI-Agent & MCP Safety:** Destructive MCP tools stay gated behind `ProposalEngine` HITL confirmation with single-lock `recheck` + delete + audit (no TOCTOU staleness bypass). `sanitize_approval_text` and `MAX_APPROVAL_COMMAND_BYTES` remain intact in `hermes/sse.rs`.
5. **Public Repo Hygiene:** Zero hardcoded private LAN IPs, usernames, or concrete OS home paths; `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` passes with 0 findings.

---

## Verification & Acceptance Criteria

- [ ] **Core `SyncCodec` round-trip tests (`core/tests/phase4_store.rs`):** Store A → `list_outbox_batch` → Store B `apply_remote_delta` verifies all 13 synced entities (create, update, soft-delete `op == "tombstone"`, `board_card` parent resolution + `priority`/`assignee`/`cadence` normalization, `board_card_event` `column_id↔column_sync_id` + real schema columns, `card_diablo_line` real columns, `drafts.folder` + `tags_json` + `Conflict Copy`, `focus_sittings` legacy alias, `books.source_path` exclusion & `source_url` URL validation, legacy `op == "delete"` normalization, `initial_backfill` flag ordering, and `sync_deferred` fixed-point drain past 100 rows).
- [ ] **Host two-`Store` sync & auth tests (`src-tauri`):** `SyncEngineState` + `InMemorySyncServer` + `InMemoryKeyVault` verifies encrypted AEAD push/pull, `exclude_self`, token refresh, `SessionRevoked` → `clear_local_session` (without deadlocking `sync_lock`), `session_epoch` abort on mid-sync logout, `device_id` UUID rejection, and keychain-backed `logout`.
- [ ] **In-process `TurnEngine` & `HermesGateway` tests (`src-tauri`):** verifies 90s idle timeout suspended during pending approval + wakeup on reply, guard-drop-before-terminal-event ordering, `Approval Card` 3-key `{ choice, request_id, execution_generation }` reply, SSE + 2s poll dedup, `room_say` multi-speaker rebinding, `Local App Lock` suppression, `send_message` SSRF/foreign-token rejection, and zero dependency from `hermes/` on `turn_engine.rs`.
- [ ] **In-process `HostState` + `ProposalEngine` + MCP server tests (`src-tauri`):** verifies MCP writes trigger `sync_write_notify`, single-lock TOCTOU `recheck` + delete + Adler prune / TurnEngine stop, `approve_from_app`/`deny_from_app` with zero dummy `McpState`, `Host` header DNS-rebinding `403`, `/mcp/pair` `401`-before-`423`, and `ProposalQueue` cap.
- [ ] **`Store::board_card(id)`** tested (rejecting cards on soft-deleted boards) and documented in `docs/store-verbs.md`.
- [ ] **All suites pass:** `cargo test --manifest-path core/Cargo.toml`, `cargo test --manifest-path sync-server/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml --lib -- --skip dry_run_local_capabilities`, `bun test`, `bun run build`, and `node scripts/pre-push-leak-check.mjs --full-tree --check-identity`.
