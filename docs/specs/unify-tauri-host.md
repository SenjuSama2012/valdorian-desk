# Spec: Unify the Split Tauri Host into One Command Module

## Goal
Collapse the diverged Tauri host split across `src-tauri/src/main.rs` (52 commands) and `src-tauri/src/lib.rs` (77 commands) into one deep command module in `valdorian_desk_host` (`src-tauri/src/lib.rs`), deleting the 340-line shallow `DeskDb` mutex pass-through (47 `pub fn` methods), restoring Library/Lyceum/Chat desktop IPC, and standardizing all blocking Hermes/Diablo operations on `async fn` + `spawn_blocking` without holding SQLite or Hermes mutexes across HTTP I/O.

## Fence
- **In scope:**
  - Shrinking `src-tauri/src/main.rs` to a thin desktop entry point (NVIDIA Wayland `__NV_DISABLE_EXPLICIT_SYNC` guard + `valdorian_desk_host::run()` → `ExitCode`).
  - Consolidating all 80 Tauri commands (the 77 currently in `src-tauri/src/lib.rs` plus `look`, `click`, `home` from `src-tauri/src/main.rs`) into a single `invoke_handler` in `valdorian_desk_host`.
  - Replacing `DeskDb` (47 `pub fn` methods) and `open_desk` with a small `HostState` holding `Mutex<focus_core::Store>` and a single `with_store` helper, and removing dead split-host bridge exports (`impl Clone for HermesState`, `hermes_state`, `reset_diablo_session`, `reply_to_diablo`, unused `DEFAULT_UPDATE_MANIFEST`; privatizing `UpdateOffer`, `offer_update`, `download_update`).
  - Standardizing all 9 Hermes/Diablo IPC commands that perform blocking HTTP (`calendar_ask_diablo`, `hermes_new_session`, `confirm_diablo_card`, `reply_diablo_card`, `room_say`, `agent_chat`, `hermes_list_agents`, `hermes_send_message`, `hermes_dry_run`) on `async fn` + `tauri::async_runtime::spawn_blocking`, and running startup model backfill asynchronously off the main thread, releasing SQLite and Hermes mutexes before any HTTP I/O.
  - Removing the production `.expect(...)` in `src-tauri/src/lib.rs::run()` and dropping the unused mobile entry-point macro (this repo targets desktop AppImage only).
- **Out of scope:**
  - Adding, renaming, or removing any `focus_core::Store` verb in `core/src/db.rs` (so `docs/store-verbs.md` requires no new verbs).
  - Changing frontend glass files in `src/` (Candidate 02).
  - Refactoring `core/src/db.rs` internals (Candidate 03) or `src/App.tsx` (Candidate 04).
  - Introducing `HermesPort`, removing hardcoded machine paths in `src-tauri/src/hermes.rs`, or building an MCP server (Candidate 05).
  - Retiring or modifying the root `valdorian-desk` crate (`src/lib.rs`).
  - Adding new Cargo dependencies, bumping Rust edition, or changing updater/Diablo `/new session` semantics.

## Architecture & Module Seam

### 1. Thin Desktop Entry Point (`src-tauri/src/main.rs`)
- Retains `EXPLICIT_SYNC = "__NV_DISABLE_EXPLICIT_SYNC"`, `explicit_sync_value(current: Option<&std::ffi::OsStr>) -> Option<&'static str>`, and its 5 existing unit tests.
- At the very start of `main() -> ExitCode`, before any Tauri or window code runs, applies the `explicit_sync_value` guard with the existing `// SAFETY:` comment.
- Delegates directly to `valdorian_desk_host::run()`:
  - `Ok(())` → `ExitCode::SUCCESS`
  - `Err(error)` → `eprintln!("the window did not start: {error}"); ExitCode::FAILURE`
- Contains **zero** `#[tauri::command]` functions, **zero** `tauri::Builder` setup, and **zero** `Desk` / `View` / `GlassDoor` definitions.

### 2. Unified Host State (`HostState` & `HermesState` in `src-tauri/src/lib.rs`)
- Delete `pub struct DeskDb`, its 47 `pub fn` pass-through methods (and private `fn cards`), and `pub fn open_desk`.
- Delete dead cross-crate split-host exports: `impl Clone for HermesState`, `pub fn hermes_state()`, `pub fn reset_diablo_session()`, `pub fn reply_to_diablo()`, and unused `pub const DEFAULT_UPDATE_MANIFEST`. Make `UpdateOffer`, `offer_update`, and `download_update` private to `lib.rs`.
- Introduce `pub struct HostState`:
  - Holds `store: Mutex<focus_core::Store>`.
  - `pub fn open(dir: &std::path::Path) -> Result<Self, String>`: opens `focus_core::Store::open(&dir.join("focus.db"))` and wraps it in `HostState`.
  - `pub fn with_store<T>(&self, f: impl FnOnce(&focus_core::Store) -> Result<T, String>) -> Result<T, String>`: acquires `self.store.lock().map_err(|err| err.to_string())?` and executes `f(&store)`.
- Every store-backed `#[tauri::command]` takes `state: tauri::State<'_, HostState>` and executes its store work inside a single `state.with_store(|store| { ... })` closure:
  - Single-verb commands call the corresponding `focus_core::Store` method directly (including `list_dated_board_cards` → `store.dated_board_cards()` and `create_board` → `store.create_board_in(&name, group_id)`).
  - Compound mutate-then-list commands (23 total: `add_board_card`, `move_board_card`, `place_board_card`, `update_board_card`, the 10 `set_board_card_*` commands, `dismiss_board_card_reminder`, `archive_board_card`, `restore_board_card`, `add_calendar_event`, `update_calendar_event`, `delete_calendar_event`, `add_book`, `add_book_note`, `add_book_highlight`) run both the mutation and the follow-up `list_*` read inside the **same** `with_store` closure to preserve atomicity and exact frontend JSON return shapes.
- `HermesState(Mutex<Option<hermes::HermesClient>>)` remains in `lib.rs` with a helper `fn client(&self) -> Result<hermes::HermesClient, String>` that acquires `self.0.lock().map_err(|err| err.to_string())?`, clones the configured `HermesClient`, drops the lock immediately, and returns `Err("Hermes client not configured".to_string())` when `None`.

### 3. Unified Builder, Plugins, Startup Backfill, and Command Table (`src-tauri/src/lib.rs`)
- `pub fn run() -> Result<(), tauri::Error>` (no `#[tauri::mobile_entry_point]`, no production `.expect(...)`):
  - Registers both plugins:
    - `.plugin(tauri_plugin_opener::init())`
    - `.plugin(tauri_plugin_updater::Builder::new().build())`
  - Manages `Mutex<valdorian_desk::Desk>` initialized with `valdorian_desk::Desk::open()`.
  - In `.setup(|app| { ... })`:
    - Resolves `let dir = app.path().app_data_dir()?;`
    - Opens `let state = HostState::open(&dir).map_err(std::io::Error::other)?;`
    - Initializes `let hermes_client = hermes::HermesClient::from_env().ok();`
    - Reads `let missing = if hermes_client.is_some() { state.with_store(|store| store.agents_missing_model()).unwrap_or_default() } else { Vec::new() };` (short lock, released immediately).
    - **Manages `state` (`HostState`) and `HermesState(Mutex::new(hermes_client.clone()))` BEFORE spawning any background task** so `app_handle.state::<HostState>()` is always initialized.
    - If `let Some(client) = hermes_client` and `!missing.is_empty()`: spawns an async background task (`tauri::async_runtime::spawn`) with `let handle = app.handle().clone()` that runs a single `tauri::async_runtime::spawn_blocking` loop over `missing` (preserving existing `backfill_mainrig_models` rules: skip if `agent.endpoint` is `None`; resolve token via `agent.profile` → `client.profile_token(profile)` skipping `None`, or `client.bearer_token().to_string()` when `profile` is `None`; call `client.reported_model(&endpoint, &token)`), collecting `Vec<(i64, String)>` of `(agent.id, model)` with **zero** locks held, then re-acquires `handle.state::<HostState>().with_store(...)` once to persist all discovered models via `store.set_agent_model(id, &model)` (ignoring non-fatal errors so desktop startup never blocks).
  - Registers all **80 commands** in one `tauri::generate_handler![...]`:
    - Brain (3, moved directly into `src-tauri/src/lib.rs` alongside the other 77 commands): `look`, `click`, `home`.
    - Library (6): `list_books`, `add_book`, `list_book_notes`, `add_book_note`, `list_book_highlights`, `add_book_highlight`.
    - Chat, Rooms & Agents (18): `list_chat_threads`, `create_chat_thread`, `chat_lines`, `send_chat`, `list_agents`, `list_rooms`, `create_room`, `room_agent_ids`, `add_room_agent`, `remove_room_agent`, `room_thread`, `room_say`, `update_agent`, `add_agent`, `hermes_list_agents`, `agent_chat`, `agent_thread`, `hermes_send_message`.
    - Boards & Cards (40): `list_boards`, `list_board_groups`, `create_board_group`, `delete_board_group`, `rename_board_group`, `rename_board`, `copy_board`, `create_board`, `move_board`, `delete_board`, `list_columns`, `rename_column`, `create_column`, `delete_column`, `list_board_cards`, `add_board_card`, `move_board_card`, `place_board_card`, `move_column`, `update_board_card`, `delete_board_card`, `set_board_card_date`, `set_board_card_time`, `set_board_card_description`, `set_board_card_type`, `set_board_card_completed`, `set_board_card_cadence`, `set_board_card_assignee`, `set_board_card_priority`, `set_board_card_diablo_mark`, `confirm_diablo_card`, `list_card_diablo_lines`, `reply_diablo_card`, `set_board_card_reminder`, `dismiss_board_card_reminder`, `due_board_cards`, `list_card_events`, `list_archived_board_cards`, `archive_board_card`, `restore_board_card`.
    - Lyceum (3): `latest_draft`, `save_draft`, `push_draft_to_board`.
    - Calendar & Diablo (8): `list_calendar_events`, `add_calendar_event`, `update_calendar_event`, `delete_calendar_event`, `list_dated_board_cards`, `calendar_ask_diablo`, `hermes_new_session`, `hermes_dry_run`.
    - Updater (2): `check_for_update`, `install_update`.
    - *(Exact parameter names and JSON wire shapes of every command remain identical to what `src/` currently invokes so zero frontend changes are needed.)*
  - Returns `.run(tauri::generate_context!())` directly (no `.expect(...)`).

### 4. Uniform Async Execution for Hermes / Diablo Commands
All 9 IPC commands that invoke blocking `HermesClient` HTTP calls must be `async fn` using `tauri::async_runtime::spawn_blocking`:

| Command | Pre-HTTP work (locks released before HTTP) | Blocking HTTP in `spawn_blocking` | Post-HTTP work (short re-lock) |
| --- | --- | --- | --- |
| `calendar_ask_diablo` | `let client = hermes.client()?;` | `client.ask_diablo(&turns)` | None |
| `hermes_new_session` | `let client = hermes.client()?;` | `client.ask_diablo(&[("user".to_string(), "/new session".to_string())])` | None |
| `hermes_dry_run` | `let client = hermes.client()?;` | `client.dry_run_capabilities()` | None |
| `hermes_list_agents` | `let client = hermes.client()?;` then `let desk = state.with_store(\|s\| s.list_agents())?;` | `client.list_agents(&desk)` | None |
| `hermes_send_message` | `let client = hermes.client()?;` then `let desk = state.with_store(\|s\| s.list_agents())?;` | `client.send_message(&desk, &profile, &message)` | None |
| `confirm_diablo_card` | 1) Check `existing = state.with_store(\|s\| s.list_card_diablo_lines(id))?`; if `!existing.is_empty()`, return `Ok(existing)`. 2) `let client = hermes.client()?;` (before any write so unconfigured Hermes never orphans a user line). 3) In one `with_store`: re-check `list_card_diablo_lines(id)` (early-return if non-empty), build `diablo_calendar_request(id)`, `append_card_diablo_line(id, "user", &message)`, and return `card_diablo_turns(id)`. | `client.ask_diablo(&turns)` | In one `with_store`: `append_card_diablo_line(id, "assistant", &reply)` and return `list_card_diablo_lines(id)` |
| `reply_diablo_card` | 1) Validate thread non-empty via `with_store` (`"Send to Diablo first."` if empty). 2) `let client = hermes.client()?;`. 3) In one `with_store`: `append_card_diablo_line(id, "user", &text)` and return `card_diablo_turns(id)`. | `client.ask_diablo(&turns)` | In one `with_store`: `append_card_diablo_line(id, "assistant", &reply)` and return `list_card_diablo_lines(id)` |
| `room_say` | 1) `let client = hermes.client()?;`. 2) In one `with_store`: `append_room_message(room_id, "user", "You", &content)`, read `members = room_agent_ids(room_id)` and `agents = list_agents()`, resolve ordered `Vec<AgentSummary>` matching `members`. | Single `spawn_blocking` iterating sequentially in `members` order: call `client.chat_with_agent(&agent, &[("user".to_string(), content.clone())])` (mapping error to `"Could not reach this agent: {err}"`), collecting `Vec<(String, String)>` of `(agent.name, reply)`. | In one `with_store`: append every `(name, reply)` via `append_room_message(room_id, "assistant", &name, &reply)` and return `room_thread(room_id)` |
| `agent_chat` | 1) Resolve `agent: AgentSummary` via `with_store` (`"No agent with id {agent_id}"` if missing). 2) `let client = hermes.client()?;`. 3) In one `with_store`: `append_agent_message(agent_id, "user", &content)` and read `agent_thread(agent_id)` mapped to `turns: Vec<(String, String)>`. | `client.chat_with_agent(&agent, &turns)` | In one `with_store`: `append_agent_message(agent_id, "assistant", &reply)` and return `agent_thread(agent_id)` |

- Every `spawn_blocking(...).await` maps `JoinError` to `String` via `.map_err(|err| err.to_string())?`.
- Neither `HostState`'s SQLite `Mutex` nor `HermesState`'s `Mutex` is held across any `.await` or blocking HTTP call (including startup model backfill).
- Existing `confirm_diablo_card` and `reply_diablo_card` prompt construction, calendar-write gating (ADR-0011), and `/new session` behavior (`AGENTS.md`) remain behaviorally identical.

## Coding Standards & Invariants
- Follow `AGENTS.md` and `skills/rust-best-practices/SKILL.md`:
  - **No production `unwrap()` or `expect()`** anywhere in `src-tauri/src/` (tests may use `expect`).
  - **No `unsafe`** except the existing `std::env::set_var` in `src-tauri/src/main.rs` with its `// SAFETY:` comment.
  - Do not bump Cargo edition or add an allocator.
  - Keep `src-tauri/src/hermes.rs` unchanged.

## Testing & Verification Plan
1. **Host unit tests (`cargo test --manifest-path src-tauri/Cargo.toml`):**
   - Each unit test that opens SQLite uses a **unique** temp directory (e.g., including test name + process ID) and removes it on exit so parallel test threads never collide on `focus.db`.
   - Existing 5 `explicit_sync_value` tests in `src-tauri/src/main.rs` pass unchanged.
   - Updated `HostState` persistence test in `src-tauri/src/lib.rs` (using `HostState::open` + `with_store` and direct `focus_core::Store` calls) passes.
   - New unit tests in `src-tauri/src/lib.rs`:
     - `HostState::with_store` returns `Ok` and surfaces store errors cleanly.
     - `HermesState::client()` returns `"Hermes client not configured"` when `None`.
     - Brain `View::of` / `GlassDoor` conversion helpers work identically after moving from `main.rs`.
2. **Full-stack checks:**
   - `cargo check --manifest-path src-tauri/Cargo.toml` — 0 errors.
   - `cargo test --manifest-path src-tauri/Cargo.toml` — all tests pass.
   - `cargo test --manifest-path Cargo.toml` — 11/11 + 1 doc-test pass.
   - `cargo test --manifest-path core/Cargo.toml` — 20/20 pass.
   - `bun run build && bun test` — passes cleanly.
3. **Structural checks:**
   - `grep -c "#\[tauri::command\]" src-tauri/src/main.rs` equals `0`.
   - `grep -rn "DeskDb" src-tauri/src/` returns no matches.
   - Zero production `.unwrap(` or `.expect(` added in `src-tauri/src/`.
