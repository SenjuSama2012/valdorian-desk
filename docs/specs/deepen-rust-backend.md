# Spec: Deepen Rust Backend (`focus_core::Store` Internals + `HermesPort` & `DiabloCoordinator`)

## Goal
Deepen the two Rust backend layers of Valdorian Desk in one coordinated pass without changing any external IPC wire shape or public `focus_core::Store` verb:
1. **Candidate 03 (`focus-core`):** Split `core/src/db.rs` (4,548 lines) into cohesive internal submodules under `core/src/db/` behind the unchanged `focus_core::Store` interface, consolidating repetitive audited card-field mutations into a shared internal tail helper while preserving exact ADR 0008, 0009, 0012, and 0013 behavior.
2. **Candidate 05 (`valdorian-desk-host`):** Introduce a narrow `HermesPort` seam (implemented directly on `HermesClient` for production, with `InMemoryHermesAdapter` in unit tests), a private `coordinator` module (`src-tauri/src/coordinator.rs`) orchestrating all Diablo/Hermes workflows across `HostState` + `HermesPort` with offline unit tests via `tauri::async_runtime::block_on`, and portable `HERMES_HOME` / `$HOME/.hermes` path resolution.

## Fence
- **In scope:**
  - Converting `core/src/db.rs` into `core/src/db/` (`mod.rs`, `schema.rs`, `boards.rs`, `cards.rs`, `calendar.rs`, `reader.rs`, `writer.rs`, `agents.rs`) with zero changes to `core/src/lib.rs`, public re-exports, or any public `focus_core::Store` verb signature, behavior, or SQLite schema.
  - Consolidating repeated audited card-field mutation tails inside `core/src/db/cards.rs` without altering validation order, no-op early-returns, or unaudited behavior (`dismiss_board_card_reminder`).
  - Adding `HermesPort` trait implemented on `HermesClient` (`src-tauri/src/hermes.rs`) and `mod coordinator;` (`src-tauri/src/coordinator.rs`) with offline unit tests using `InMemoryHermesAdapter` + `tauri::async_runtime::block_on`.
  - Updating `src-tauri/src/lib.rs` so `HermesState` stores `Mutex<Option<Arc<dyn HermesPort>>>` (with `port()` and `maybe_port()`) and all 9 Hermes/Diablo Tauri commands + startup model backfill delegate to `coordinator::*` without holding any mutex across `.await` or blocking HTTP.
  - Replacing the 3 hardcoded local `~/.hermes` paths in `src-tauri/src/hermes.rs` and `src-tauri/src/lib.rs` (`write_peer_env`) with a shared lazy `hermes::hermes_home()` helper (`HERMES_HOME` if non-empty after trim, else `$HOME/.hermes`).
  - Removing the dead unused `HermesClient::auth_source` method in `src-tauri/src/hermes.rs` so `src-tauri` compiles with zero warnings.
- **Out of scope:**
  - Adding, renaming, or removing any public `focus_core::Store` verb (`docs/store-verbs.md` requires no changes).
  - Editing any frontend file under `src/` (Run 2: Candidates 02 + 04).
  - Modifying root `src/lib.rs` (`valdorian-desk` brain crate) or any Tauri IPC command name, parameter name, or JSON return shape.
  - Adding new Cargo dependencies, bumping Rust edition, adding an allocator, or building the MCP server.
  - Changing Diablo `/new session` accumulation rules (`AGENTS.md`).

---

## Part A: Deepen `focus_core::Store` Internals (`core/src/db/`)

### 1. External Interface Invariant
- `core/src/lib.rs` (explicit `pub use db::{ ... }` list) remains completely untouched.
- `core/src/db/mod.rs` keeps publicly exported: all 17 public structs (`BookNote`, `BookHighlight`, `BookSummary`, `AgentMessage`, `RoomSummary`, `BoardGroup`, `Board`, `BoardColumn`, `BoardCard`, `CardDiabloLine`, `CardEvent`, `ChatThread`, `ChatLine`, `CalendarEvent`, `Draft`, `RoomMessage`, `AgentSummary`), `pub struct Store` with all **77** `pub fn` methods (`Store::open` + 76 domain verbs), the free `pub fn diablo_calendar_message`, and the constants `DEFAULT_MAINRIG_BASE`, `DEFAULT_AKANE_BASE`, and `DEFAULT_OPTIPLEX_BASE`.
- All 20 existing `core/src/db` unit tests (plus the 1 `#[ignore]` live-DB upgrade test) remain intact and passing.

### 2. Internal Module Layout (`core/src/db/`)
Replace `core/src/db.rs` with `core/src/db/`:
- `core/src/db/mod.rs`: Public domain structs, `DEFAULT_MAINRIG_BASE`, `DEFAULT_AKANE_BASE`, `DEFAULT_OPTIPLEX_BASE`, `pub struct Store { conn: Connection }`, `Store::open`, submodule declarations, `pub use cards::diablo_calendar_message;`, and `#[cfg(test)] mod tests`.
- `core/src/db/schema.rs`: `impl Store` schema initialization and all migrations (`migrate()`, table creation, seed data, Fil rename, General group backfill).
- `core/src/db/boards.rs`: `impl Store` for board groups, boards, and columns (`list_board_groups`, `create_board_group`, `rename_board_group`, `delete_board_group`, `list_boards`, `create_board`, `create_board_in`, `rename_board`, `copy_board`, `move_board`, `delete_board`, `list_columns`, `rename_column`, `move_column`, `create_column`, `delete_column`).
- `core/src/db/cards.rs`: `impl Store` for board cards, slots, recurrence, archive/restore, reminders, `board_card_events`, and card Diablo threads (`list_board_cards`, `add_board_card`, `move_board_card`, `place_board_card`, `update_board_card`, `delete_board_card`, all 10 `set_board_card_*` verbs, `dismiss_board_card_reminder`, `due_board_cards`, `list_card_events`, `list_archived_board_cards`, `archive_board_card`, `restore_board_card`, `diablo_calendar_request`, `list_card_diablo_lines`, `card_diablo_turns`, `append_card_diablo_line`, `dated_board_cards`), `pub fn diablo_calendar_message`, plus internal row-mapping and audited card-field update helpers.
- `core/src/db/calendar.rs`: `impl Store` for calendar events (`list_calendar_events`, `add_calendar_event`, `update_calendar_event`, `delete_calendar_event`).
- `core/src/db/reader.rs`: `impl Store` for Library (`list_books`, `add_book`, `list_book_notes`, `add_book_note`, `list_book_highlights`, `add_book_highlight`).
- `core/src/db/writer.rs`: `impl Store` for Lyceum (`latest_draft`, `save_draft`, `push_draft_to_board`).
- `core/src/db/agents.rs`: `impl Store` for Chat, rooms, and agents (`list_chat_threads`, `create_chat_thread`, `chat_lines`, `send_chat`, `list_agents`, `agent_api_base`, `agents_missing_model`, `agent_thread`, `append_agent_message`, `update_agent`, `insert_agent`, `set_agent_model`, `create_room`, `list_rooms`, `room`, `add_room_agent`, `remove_room_agent`, `room_agent_ids`, `room_thread`, `append_room_message`).

### 3. Shared Audited Card-Field Update Tail Helper (`core/src/db/cards.rs`)
- Introduce an internal tail helper on `Store` (e.g., `fn commit_audited_card_update(&self, id: i64, field: &str, old: Option<&str>, update: impl FnOnce(&Connection) -> rusqlite::Result<usize>, new_value: impl FnOnce(&BoardCard) -> Option<String>) -> Result<BoardCard, String>`) that runs the repeated post-validation tail:
  1. Executes `update(&self.conn)` (mapping errors to `String`, preserving not-found checks where applicable).
  2. Reloads `let next = self.board_card(id)?;` (so SQLite-generated `strftime('now')` timestamps like `archived_at` and `diablo_marked_at` are available).
  3. Computes `let new_val = new_value(&next);` and records an append-only row in **`board_card_events`** via `self.record(id, field, old, new_val.as_deref())?` when `old != new_val.as_deref()` (ADR-0012).
  4. Returns `Ok(next)`.
- **Exact behavioral invariants preserved across all card setters:**
  - **Validation order preserved:** Setters that validate inputs *before* `self.board_card(id)?` (`update_board_card`, `set_board_card_type`, `set_board_card_cadence`, `set_board_card_assignee`, `set_board_card_priority`) keep their validation before loading; setters that load *first* (`set_board_card_date`, `set_board_card_time`, `set_board_card_reminder`) keep loading first.
  - **No-op early-returns preserved:** Setters that early-return `Ok(current)` when unchanged (`set_board_card_cadence`, `set_board_card_assignee`, `set_board_card_priority`, `set_board_card_diablo_mark`, `set_board_card_reminder`, `archive_board_card`, `restore_board_card`) keep that early-return *before* calling `commit_audited_card_update` so timestamps are not overwritten and `reminded_at` is not cleared on no-op reminder calls.
  - **ADR-0013 `reminded_at` clearing preserved:** `set_board_card_date`, `set_board_card_time`, and `set_board_card_reminder` continue clearing `reminded_at = NULL` in their `UPDATE` statements.
  - **`dismiss_board_card_reminder` stays unaudited:** It updates `reminded_at` and returns `self.board_card(id)` without writing to `board_card_events` (matching existing behavior and ADR-0012).
  - Multi-step mutations (`set_board_card_completed` with recurrence, `move_board_card`, `place_board_card`) keep their exact existing logic and reuse `self.record(...)` / `self.board_card(id)`.

---

## Part B: `HermesPort`, `DiabloCoordinator`, and Portable Paths (`src-tauri/src/`)

### 1. Portable Hermes Home Resolution (`src-tauri/src/hermes.rs`)
- Add pure resolver `pub(crate) fn resolve_hermes_home(hermes_home_env: Option<&str>, home_env: Option<&str>) -> Result<PathBuf, String>`:
  1. If `hermes_home_env` is `Some(v)` and `!v.trim().is_empty()`, return `Ok(PathBuf::from(v.trim()))`.
  2. Else if `home_env` is `Some(h)` and `!h.trim().is_empty()`, return `Ok(PathBuf::from(h.trim()).join(".hermes"))`.
  3. Else return `Err("Neither HERMES_HOME nor HOME is set".to_string())`.
- Add `pub(crate) fn hermes_home() -> Result<PathBuf, String>` calling `resolve_hermes_home(std::env::var("HERMES_HOME").ok().as_deref(), std::env::var("HOME").ok().as_deref())`.
- Use `hermes_home()` **lazily** in `HermesConfig::from_env()` only when `FOCUS_HERMES_ENV` (for MainRig `<hermes_home>/.env`) or `FOCUS_HERMES_OPTIPLEX_ENV` (for OptiPlex `<hermes_home>/peers/optiplex.env`) is not set — replacing `MAINRIG_ENV_FILE` and `OPTIPLEX_ENV_FILE`.
- Use `hermes_home()?.join("peers")` in `write_peer_env` (`src-tauri/src/lib.rs`), replacing the hardcoded local `~/.hermes/peers` path.
- Remove unused `HermesClient::auth_source` (`src-tauri/src/hermes.rs:229`) to eliminate the dead-code compiler warning.

### 2. Narrow `HermesPort` Seam (`src-tauri/src/hermes.rs`)
- Define `pub(crate) trait HermesPort: Send + Sync + 'static`:
  - `fn ask_diablo(&self, turns: &[(String, String)]) -> Result<String, String>;`
  - `fn chat_with_agent(&self, agent: &AgentSummary, turns: &[(String, String)]) -> Result<String, String>;`
  - `fn list_agents(&self, desk_agents: &[AgentSummary]) -> Result<HermesAgentListing, String>;`
  - `fn send_message(&self, desk_agents: &[AgentSummary], profile: &str, message: &str) -> Result<String, String>;`
  - `fn dry_run_capabilities(&self) -> Result<String, String>;`
  - `fn discover_missing_models(&self, missing: &[AgentSummary]) -> Vec<(i64, String)>;`
- Implement `HermesPort` directly on `HermesClient` (no separate wrapper struct; `discover_missing_models` moves from `lib.rs` into `HermesClient`'s `HermesPort` impl, preserving exact `endpoint` + `profile_token`/`bearer_token` + `reported_model` logic).
- `HermesState(Mutex<Option<Arc<dyn HermesPort>>>)` in `src-tauri/src/lib.rs` provides:
  - `fn port(&self) -> Result<Arc<dyn HermesPort>, String>`: acquires lock (mapping poison to `err.to_string()`), clones `Arc`, returns `Err("Hermes client not configured".to_string())` when `None`.
  - `fn maybe_port(&self) -> Result<Option<Arc<dyn HermesPort>>, String>`: acquires lock (mapping poison to `err.to_string()`), clones `Option<Arc<dyn HermesPort>>` without swallowing lock-poison errors.

### 3. Private `coordinator` Module (`src-tauri/src/coordinator.rs`)
- Declared as private `mod coordinator;` in `src-tauri/src/lib.rs` (matching `mod hermes;`, avoiding `private_interfaces` warnings).
- Uses `tauri::async_runtime::spawn_blocking` internally (no new Cargo deps); functions accept `&HostState` and `Arc<dyn HermesPort>` (or `Option<Arc<dyn HermesPort>>`) with no `tauri::State` dependency:
  - `pub(crate) async fn ask_diablo(port: Arc<dyn HermesPort>, turns: Vec<(String, String)>) -> Result<String, String>`
  - `pub(crate) async fn reset_diablo_session(port: Arc<dyn HermesPort>) -> Result<String, String>` (sends `[("user".to_string(), "/new session".to_string())]` per `AGENTS.md`)
  - `pub(crate) async fn dry_run(port: Arc<dyn HermesPort>) -> Result<String, String>`
  - `pub(crate) async fn list_agents(state: &HostState, port: Arc<dyn HermesPort>) -> Result<HermesAgentListing, String>`
  - `pub(crate) async fn send_message(state: &HostState, port: Arc<dyn HermesPort>, profile: String, message: String) -> Result<String, String>`
  - `pub(crate) async fn confirm_diablo_card(state: &HostState, port: Option<Arc<dyn HermesPort>>, id: i64) -> Result<Vec<focus_core::CardDiabloLine>, String>`:
    - 1) Read-only `list_card_diablo_lines(id)` early-return if non-empty. 2) Require `port` (`"Hermes client not configured"` if `None`). 3) Atomic `with_store` re-check + `diablo_calendar_request(id)` + append `"user"` + `card_diablo_turns(id)`. 4) `spawn_blocking` `port.ask_diablo(&turns)`. 5) Atomic `with_store` append `"assistant"` + `list_card_diablo_lines(id)`.
  - `pub(crate) async fn reply_diablo_card(state: &HostState, port: Option<Arc<dyn HermesPort>>, id: i64, text: String) -> Result<Vec<focus_core::CardDiabloLine>, String>`:
    - 1) Read-only `"Send to Diablo first."` guard. 2) Require `port` (`"Hermes client not configured"` if `None`). 3) Atomic `with_store` append `"user"` (`&text`) + `card_diablo_turns(id)`. 4) `spawn_blocking` `port.ask_diablo(&turns)`. 5) Atomic `with_store` append `"assistant"` + `list_card_diablo_lines(id)`.
  - `pub(crate) async fn room_say(state: &HostState, port: Arc<dyn HermesPort>, room_id: i64, content: String) -> Result<Vec<focus_core::RoomMessage>, String>`:
    - Atomic pre-HTTP append `"user"` + ordered member resolution → single sequential `spawn_blocking` loop calling `port.chat_with_agent(&agent, &[("user".to_string(), content.clone())])` (`"Could not reach this agent: {err}"` on per-agent error) → atomic post-HTTP batch append + `room_thread(room_id)`.
  - `pub(crate) async fn agent_chat(state: &HostState, port: Option<Arc<dyn HermesPort>>, agent_id: i64, content: String) -> Result<Vec<focus_core::AgentMessage>, String>`:
    - 1) Resolve `AgentSummary` (`"No agent with id {agent_id}"` if missing). 2) Require `port` (`"Hermes client not configured"` if `None`). 3) Atomic `with_store` append `"user"` + `agent_thread(agent_id)` turns. 4) `spawn_blocking` `port.chat_with_agent(&agent, &turns)`. 5) Atomic `with_store` append `"assistant"` + `agent_thread(agent_id)`.
  - `pub(crate) async fn backfill_missing_models(state: &HostState, port: Arc<dyn HermesPort>)`:
    - Reads `missing = state.with_store(|s| s.agents_missing_model()).unwrap_or_default()`; if `missing.is_empty()`, returns immediately without spawning. Otherwise runs `port.discover_missing_models(&missing)` inside `spawn_blocking`; if `!models.is_empty()`, persists them in one short `with_store` (ignoring non-fatal errors).
- All 9 Tauri commands in `src-tauri/src/lib.rs` (using `hermes.port()?` or `hermes.maybe_port()?`) and `.setup()`'s background task (`app.manage` first, then `tauri::async_runtime::spawn` calling `coordinator::backfill_missing_models(&handle.state::<HostState>(), port).await`) delegate to `coordinator::*`.

## Coding Standards & Invariants
- Follow `AGENTS.md` and `skills/rust-best-practices/SKILL.md`:
  - **Zero production `unwrap()` or `expect()`** in `core/src/` and `src-tauri/src/`.
  - **Zero new `unsafe`** (only existing `std::env::set_var` in `src-tauri/src/main.rs` with its `SAFETY:` comment).
  - Do not bump Cargo edition, add an allocator, or add new Cargo dependencies.

## Testing & Verification Plan
1. **`focus-core` (`cargo test --manifest-path core/Cargo.toml`):**
   - All 20 existing tests pass unchanged (1 live-DB test remains `#[ignore]`).
   - Add a unit test verifying audited card-field updates record `board_card_events`, clear `reminded_at` on date/time/lead edits, preserve no-op early-returns, and keep `dismiss_board_card_reminder` unaudited.
2. **`valdorian-desk-host` (`cargo test --manifest-path src-tauri/Cargo.toml`):**
   - Update `parses_main_hermes_env_key` in `hermes.rs` to use `hermes_home()` instead of removed `MAINRIG_ENV_FILE`, and update `hermes_state_returns_error_when_unconfigured` in `lib.rs` to call `state.port()`.
   - Add `InMemoryHermesAdapter` inside `coordinator.rs`'s `#[cfg(test)] mod tests`, driven by `tauri::async_runtime::block_on(...)` with unique per-test temp-dir `HostState`s covering:
     - `confirm_diablo_card`: early-return when already sent, `None` port leaves zero orphaned user lines, and full happy-path user+assistant persistence.
     - `reply_diablo_card`: `"Send to Diablo first."` guard, and follow-up turn persistence.
     - `room_say`: sequential multi-agent fan-out including per-agent error fallback (`"Could not reach this agent: ..."`).
     - `agent_chat`: missing agent error, `None` port leaves zero orphaned messages, and full thread persistence.
     - `reset_diablo_session`: verifies `/new session` turn sent to `HermesPort`.
     - `backfill_missing_models`: discovers and persists missing models offline, and short-circuits when none are missing.
   - Add unit tests for `resolve_hermes_home` (explicit `HERMES_HOME`, fallback `$HOME/.hermes`, whitespace/empty handling, missing both).
3. **Full-stack verification:**
   - `cargo check --manifest-path src-tauri/Cargo.toml` — 0 errors, **0 warnings**.
   - `cargo test --manifest-path Cargo.toml`, `core/Cargo.toml`, `src-tauri/Cargo.toml` — all pass.
   - `bun run build && bun test` — passes cleanly.
   - `git diff forgejo/master..HEAD -- core/src/lib.rs docs/store-verbs.md src/` — empty.
