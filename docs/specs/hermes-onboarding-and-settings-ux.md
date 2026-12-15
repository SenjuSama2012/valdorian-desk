# Spec: Hermes Onboarding, Model/Effort Selection & Settings UX Sweep

**Desk Cards Covered:** `#282`, `#286`, `#294`, `#283`, `#285` (Hermes Hookups), `#284`, `#287`, `#216` (Settings), `#291` (Chat & Agents Drawer)  
**Domain Authority:** `GLOSSARY.md` (`Gateway Accordion`, `Profile Key Gap`, `System Tray Mode`, `DeskHost`, `Room UI State`, `Local App Lock`, `Docked Browser`, `Turn Engine`)

---

## 1. Fence (Scope & Non-Goals)

### In Scope
1. **Gateway API Key Handoff & Multi-Agent Key Propagation (`#282`):** Unified `<GatewayKeyHelper />` (OS-aware safe clipboard command + safe agent prompt) in both `OnboardingWizard` and `HermesHomelabPanel`, show/hide eye toggle, paste auto-normalization (`export` / `API_SERVER_KEY=` / quotes) inside `save_peer_env_file_in`, and updating `env_path` across **all** agents sharing a gateway origin.
2. **Profile Key Gap Diagnosis (`#286`):** Detect authenticated root-`200` + profile-`401`/`403` in `probe_profile` as `error_code: "profile_key_unset"` (**Profile Key Gap**) and surface an inline 1-click **"Copy Stamp Handoff"** + **"Retry"** action without weakening per-profile key isolation.
3. **Tolerant Multi-Slug Import & Guided Flow (`#294`):** Strip markdown fences, backticks, bullets/numbers, quotes, JSON brackets, `slugs:` prefixes, and full `/p/<slug>/v1` URLs; render an inline chip queue (`Ready` / `Already in Desk`); execute **Verify & Add All** (for 1 to 24 slugs uniformly) inside a single inline progress list (zero popups); display a clear `1. Connect Gateway → 2. Add Agents → 3. Wire Desk MCP` guide.
4. **Strict Duplicate Agent Refusal (`#283`):** Backend-authoritative duplicate guard in Rust (`Store::find_duplicate_agent` inside `add_agent` and `update_agent`) and UI refusal with a 1-click **"Edit existing agent"** jump.
5. **Gateway Accordions, Inline Editing & Reordering (`#285`):** Replace the long flat Settings layout with collapsible **Gateway Accordions**, inline gateway/agent edit panels (never jumping to the top), `↑`/`↓` reordering for gateways (`desk-homelab-hosts`) and agents (SQLite `agents.position`), and collapsible verbose sections in `McpSection`.
6. **Hermes Model & Reasoning Effort Selection (`#291`):** Upgrade `ModelSwitcher` in Chat & Agent Drawer into a unified Model + Reasoning Effort popover with live discovery, shared per-device **Pinned/Recent Models** (`Room UI State`), custom model ID input, Reasoning Effort (`Auto`, `Low`, `Medium`, `High`, `XHigh`), SQLite persistence (`agents.reasoning_effort`), and OpenAI-compatible `"reasoning_effort"` payload across all turn paths.
7. **Portaled, Theme-Aligned `ConfirmDialog` (`#284`):** Portal `ConfirmDialog` to `document.body` (`fixed inset-0 z-50 flex items-center justify-center`, `max-h-[85vh]`, `{ occludesWebview: true }`, full keyboard/focus a11y, semantic theme tokens + `<Button variant="destructive">`).
8. **Root `rem` Text Size Scaling (`#287`):** Wire `html[data-text="small" | "large"]` to root `html { font-size }` (`14.5px` / `16px` / `17.5px`), remove conflicting fixed-px `:root` font and double-scaling `--type-ui` rules, and convert fixed-px `--type-*` tokens to `rem`.
9. **Close to System Tray (`#216`):** Enable Tauri v2 `tray-icon` + `image-png`, add **System Tray Mode** (`close_to_tray`, default ON when tray is available) persisted in `<app_data_dir>/tray_settings.json` (`0600`), hide `"main"` + close docked browsers on window close, provide tray menu (`Show Valdorian Desk`, `Lock Desk`, `Quit`) + app-wide `Ctrl+Q`/`Cmd+Q`, one-time first-minimize notice, and pre-show Rust idle-lock enforcement on restore.

### Out of Scope
- Automatically writing `~/.hermes/profiles/<slug>/.env` on remote or local boxes from Desk (per-profile key stamping remains explicit via user/box handoff).
- Syncing `agents`, `HomelabHost[]`, or `tray_settings.json` over `valdorian-sync` (these remain strictly machine-local).
- Pointer drag-and-drop reordering for gateways/agents (keyboard-accessible `↑`/`↓` buttons only).
- New Warhammer or anime/One Piece theme packs or global restyling of existing themes.

---

## 2. Data Schema & Persistence Contracts

### 2.1 SQLite Migration `user_version = 39` (`core/src/db/schema.rs`)
The `agents` table is **local-only** (not synced via `SyncCodec`, so no `sync_id`/`sync_hlc` columns or sync envelope changes).
- Inside an explicit transaction for `user_version < 39`, matching `migrate_v38` idempotency (`table_exists(conn, "agents") && !column_exists(conn, "agents", ...)`):
  - Add `reasoning_effort TEXT` (nullable; valid values `NULL | "low" | "medium" | "high" | "xhigh"`).
  - Add `position INTEGER NOT NULL DEFAULT 0`.
  - Backfill `UPDATE agents SET position = id WHERE position = 0;`.
- **No `UNIQUE` constraint** is added in SQL (preserves compatibility with any pre-existing duplicate rows); duplicate prevention is enforced in Rust on all new inserts and updates.
- Update `core/src/db/mod.rs` test `phase13_migrate_v38_calendar_duration_crud_sync_and_fail_closed` to assert `version >= 38` instead of `version == 38`.
- `Store::list_agents` (`core/src/db/agents.rs`) orders by `ORDER BY position ASC, id ASC`.
- `Store::insert_agent` assigns `position = COALESCE(MAX(position), 0) + 1` so newly added agents append at the end instead of jumping to `0`.
- `Store::update_agent` leaves `reasoning_effort` and `position` untouched (editing name/role/endpoint/env_path/model in Settings never wipes `reasoning_effort` or `position`).
- `Store::set_agent_model` remains intact for `coordinator::backfill_missing_models`.
- `AgentSummary` (`core/src/db/mod.rs` & `src/desk/types.ts`) gains:
  - `reasoning_effort: Option<String>` (`null | "low" | "medium" | "high" | "xhigh"`)
  - `position: i64`
  *(Update existing `AgentSummary` struct/test literals in `core/src/db/agents.rs`, `src-tauri/src/hermes/mod.rs`, `src-tauri/src/turn_engine.rs`, `src/ChatRoom.test.ts`, `src/mcpSettings.test.ts`, `src/conclave/homelabModel.test.ts`, and `src/desk/previewAdapter.ts`.)*
- **Canonical identity helper (`core/src/db/agents.rs` — single source of truth shared with `src-tauri`):**
  - `pub fn normalize_agent_identity(endpoint: Option<&str>, profile: Option<&str>) -> Option<(String, String)>`: parses `endpoint` with `url::Url` (returns `None` if blank/invalid), formats bare lowercase `scheme://host:port` origin, extracts `/p/<slug>/v1` slug from the URL path (taking **precedence** over `profile` so a URL-routed `/p/frey/v1` can never masquerade as root `""`), else falls back to trimmed lowercase `profile`, mapping literal `"default"` → `""`.
- **New `Store` verbs (`core/src/db/agents.rs`) — MUST be documented in `docs/store-verbs.md` in the same change:**
  1. `find_duplicate_agent(origin: &str, profile: &str, exclude_id: Option<i64>) -> Result<Option<AgentSummary>>` — calls `normalize_agent_identity` on each existing row and returns the first match where `Some(row.id) != exclude_id`.
  2. `set_agent_model_and_effort(id: i64, model: Option<&str>, reasoning_effort: Option<&str>) -> Result<AgentSummary>` — full-replacement update: trims `model` (empty/`None` → `NULL`), validates `reasoning_effort` (`None`/empty → `NULL`, else must be one of `"low" | "medium" | "high" | "xhigh"`), updates the row, and returns the updated `AgentSummary`.
  3. `reorder_agents(ordered_ids: &[i64]) -> Result<Vec<AgentSummary>>` — single transaction requiring `ordered_ids` to contain the exact set of all existing `agents.id` values with zero duplicates or missing/extra IDs (matching `reorder_room_agents` semantics); updates `position = (idx + 1) as i64` and returns `list_agents()`.
  4. `set_agents_env_path_by_origin(origin: &str, env_path: &str) -> Result<usize>` — updates `env_path` (`NULL` if `env_path.is_empty()`, else `Some(env_path)`) for every agent whose normalized endpoint origin equals `origin`; returns count of updated rows.

### 2.2 Machine-Local System Tray Config (`<app_data_dir>/tray_settings.json`)
- Managed by `src-tauri/src/tray.rs`:
  - Persisted struct: `TraySettingsFile { close_to_tray: bool }` (default `true`).
  - IPC struct: `TraySettings { close_to_tray: bool, tray_available: bool }`.
- Reuse the symlink-safe `O_NOFOLLOW` + size-capped (`<= 4096` bytes) + atomic `create_new` temp + `sync_all` + `rename` (`0o600` on Unix) file helper pattern from `src-tauri/src/commands/system.rs` (`read_update_channel` / `write_update_channel`).
- Load rules:
  - `ErrorKind::NotFound` → returns `close_to_tray: true`.
  - Symlink, oversized (`> 4096` bytes), or corrupt JSON → logs a redacted warning (zero concrete OS home paths), leaves the corrupt file untouched on disk without wiping, and falls back to `close_to_tray: true`.
- Held in managed Tauri state `Arc<TrayState>` containing:
  - `close_to_tray: AtomicBool`
  - `tray_available: AtomicBool` (set `true` only if `TrayIconBuilder::build` succeeds in `setup()`)
  - `allow_exit: AtomicBool` (default `false`)
  - `hidden_at_ms: AtomicI64` (`0` when visible; Unix epoch ms set when hidden to tray)

### 2.3 Frontend `Room UI State` (`src/desk/roomUiState.ts`) & `localStorage`
- Extend `RoomUiState` with:
  - `collapsedGateways: Record<string, boolean>` — sanitized with existing `isForbiddenRecordKey` (`__proto__`, `constructor`, `prototype`) and `MAX_RECORD_ENTRIES` (`256`), toggled via existing `toggleCollapsedKey`.
  - `pinnedModels: string[]` — capped at `50` entries, each trimmed, `1..=128` chars, control chars stripped, deduplicated preserving order.
  - `trayHintDismissed: boolean` (default `false`).
- Gateway list order persists in `localStorage` key `"desk-homelab-hosts"` (`readHomelabHosts` / `writeHomelabHosts`).

---

## 3. Rust Backend, Hermes Client & Tauri IPC Contracts

Every Tauri command below MUST call `AppLockState::require_unlocked()?`, **except** `quit_app` which is explicitly allowed while locked so `Ctrl+Q` / `Cmd+Q` and tray **Quit** always exit cleanly.

### 3.1 API Key Normalization & Multi-Agent Propagation (`src-tauri/src/commands/conclave.rs`)
- Add `normalize_api_key(raw: &str) -> String` called inside `save_peer_env_file_in` (so `save_gateway_api_key`, `add_agent`, and `update_agent` all share one path):
  1. Trim leading/trailing whitespace.
  2. If it starts with `export` followed by whitespace (case-insensitive), strip `export` and re-trim.
  3. If it starts with `API_SERVER_KEY=`, strip that prefix and re-trim.
  4. Strip matching outer single (`'...'`) or double (`"..."`) quotes once, then re-trim.
  5. Pass to `validate_api_key`: enforce `1..=4096` bytes and reject any Unicode `ch.is_control() || ch.is_whitespace()`. Never echo the raw/invalid key in any error message or log.
- `update_gateway_agents_env_path(origin: String, env_path: String) -> Result<usize>`:
  - Enforces `require_unlocked()?`.
  - Validates `origin` via `validate_probe_url` + `probe_origin` (rejects malformed/disallowed origins).
  - Validates `env_path`: must be either `""` (clear) OR pass `safe_env_path` **and** begin with `"peers/"` with a single `.env` filename segment (preventing any caller from pointing a remote gateway at local `.env`).
  - Calls `store.set_agents_env_path_by_origin(&normalized_origin, &trimmed_env_path)`.
- Update `configureRemoteHermesGateway` (`src/mcpSettings.ts` + `src/mcpSettings.test.ts`) to include `updateGatewayAgentsEnvPath` in its `DeskClient` pick and call `desk.updateGatewayAgentsEnvPath(origin, envPath)` **only when `envPath` is non-empty** (never wiping existing `env_path` when probing a keyless gateway), replacing the old `agents.find(...)` single-agent `updateAgent` write (keeping `addAgent` only when no agent exists on that origin in `"add-default"` mode). Mirror `normalizeApiKey` in `src/desk/previewAdapter.ts` (`saveGatewayApiKey`).

### 3.2 `probe_hermes_profile` Profile Key Gap Detection (`src-tauri/src/hermes/client.rs`)
- In `probe_profile(origin, slug, env_path)`:
  - Request `GET {origin}/p/{clean_slug}/v1/models` with resolved Bearer token (`4s` timeout, redirects disabled, `MAX_CONTROL_JSON_BYTES = 64 KiB`, `HermesDnsResolver`).
  - If status is `401` or `403` **and** `token.is_some()`:
    - Issue one bounded follow-up probe `GET {origin}/v1/models` with the **exact same** Bearer token (`4s` timeout, redirects disabled, `64 KiB` cap).
    - If root returns `2xx`, return `HermesProfileProbe { ok: false, error_code: Some("profile_key_unset"), error: Some("Gateway root accepted your key, but this named profile has no matching API_SERVER_KEY stamped in its own .env yet."), ... }`.
    - Otherwise return existing `error_code: Some("unauthorized")`.

### 3.3 Authoritative Duplicate Agent Guard (`src-tauri/src/commands/conclave.rs`)
- Reuse `focus_core::db::agents::normalize_agent_identity` (after validating non-empty `endpoint` with `validate_agent_endpoint_strict`, and rejecting conflicting explicit `profile` vs `/p/<slug>/v1` URL slug).
- In `add_agent`:
  - Run duplicate check **before** calling `save_peer_env_file` (so a refused duplicate never writes/overwrites a `.env` file on disk), AND re-check atomically inside the same `with_store` closure that calls `store.insert_agent(...)`.
  - On collision, return `Err(format!("DUPLICATE_AGENT:{}:{}", existing.id, existing.name.replace(['\r', '\n'], " ")))`.
- In `update_agent`:
  - Run the same check inside `with_store` with `exclude_id = Some(id)` (before any `.env` write if `api_key` is provided, and atomically inside the update transaction). On collision, return `Err(format!("DUPLICATE_AGENT:{}:{}", existing.id, existing.name.replace(['\r', '\n'], " ")))`.
- Expose `#[tauri::command]` wrappers in `src-tauri/src/commands/conclave.rs`:
  - `set_agent_model_and_effort(id: i64, model: Option<String>, reasoning_effort: Option<String>) -> Result<AgentSummary, String>` (requires unlocked)
  - `reorder_agents(ordered_ids: Vec<i64>) -> Result<Vec<AgentSummary>, String>` (requires unlocked)

### 3.4 Hermes Model & `reasoning_effort` Wire Payload (`src-tauri/src/hermes/client.rs`)
- Validate `reasoning_effort` in `set_agent_model_and_effort` against exact allowlist `None | Some("low" | "medium" | "high" | "xhigh")` (case-insensitive input normalized to lowercase; blank → `None`; any other value rejected). Validate `model` (`<= 128` chars, no control chars; blank → `None`).
- In `stream_turn_async` and `chat_with_agent_async`:
  - Serialize `"model": trimmed non-empty agent.model else "hermes-agent"`.
  - Serialize `"reasoning_effort": effort` using `#[serde(skip_serializing_if = "Option::is_none")]` **only** when `agent.reasoning_effort` is `Some(valid_level)`.
- In `send_message_async(desk_agents: &[AgentSummary], profile: &str, message: &str)`:
  - Look up matching `AgentSummary` in `desk_agents` (matching `a.profile` or `a.name` case-insensitively). If found, use its `model` (fallback `"hermes-agent"`) and `reasoning_effort`; if not found (fallback path), use `"hermes-agent"` and omit `reasoning_effort`. Remove or update now-unused `resolve_model_id` in `src-tauri/src/hermes/auth.rs`.

### 3.5 System Tray Lifecycle, AppLock & `DeskHost` Bridges (`src-tauri/src/tray.rs`, `src-tauri/src/lib.rs`, `src/desk/*`)
- **`src-tauri/Cargo.toml`:** `tauri = { version = "2", features = ["unstable", "tray-icon", "image-png"] }`.
- **CI alignment:** Update `.github/workflows/security.yml` from `libappindicator3-dev` to `libayatana-appindicator3-dev` (matching `release.yml` and `nightly.yml` per `skills/desktop-os-nuances/SKILL.md`).
- **Extracted AppLock helper (`src-tauri/src/commands/auth.rs`):**
  - Extract `pub(crate) fn perform_lock_now(app: &AppHandle) -> Result<(), String>` from `local_lock_lock_now`.
  - If `host.is_locked()` is already `true`, return `Ok(())` cleanly (no-op).
  - Verify Local App Lock is configured via `host.with_store_bypass_lock(|s| s.get_local_app_lock())?.is_some()` (never lock if unconfigured!).
  - Otherwise run the full teardown (set `locked = true`, clear transient sync notices, cancel active Hermes turns, clear detach undo stash, stop `VaultWatcherState`, close `research_browser` and `calibre_browser`, never clear OS keychain recovery key) and emit `desk://auth-updated` scoped to `"main"` via `app.emit_to("main", "desk://auth-updated", serde_json::json!({ "locked": true }))`.
- **Shared quit & tray commands (`src-tauri/src/tray.rs`):**
  - `pub(crate) fn perform_quit(app: &AppHandle)`: sets `tray_state.allow_exit = true`, closes `research_browser` and `calibre_browser`, and calls `app.exit(0)`.
  - `#[tauri::command] get_tray_settings` (requires unlocked), `#[tauri::command] set_tray_settings(close_to_tray: bool)` (requires unlocked), `#[tauri::command] quit_app(app: AppHandle)` (allowed even when locked; calls `perform_quit(&app)`).
- **Tray setup (`src-tauri/src/tray.rs`):**
  - Build tray icon in `setup()` using `app.default_window_icon()`. On success set `tray_state.tray_available = true`; on error log a warning and leave `tray_available = false` (never panicking and never trapping close).
  - Always retrieve `"main"` via `app.get_window("main")` (NOT `get_webview_window`, because `"main"` is a `Window` hosting child webviews).
  - Menu items:
    - `tray_show` ("Show Valdorian Desk") & tray left-click:
      1. Read `hidden_at_ms` from `TrayState`. If `hidden_at_ms > 0`, read `LocalAppLockRow` (`idle_timeout_secs: u64`): if configured and `idle_timeout_secs > 0` and `now_ms.saturating_sub(hidden_at_ms) >= (idle_timeout_secs as i64).saturating_mul(1_000)`, call `perform_lock_now(app)` **before** calling `window.show()` (and `App.tsx` handles `{ locked: true }` synchronously to paint `<AppLockOverlay />` without waiting for `authGetStatus`).
      2. Reset `hidden_at_ms = 0`, call `window.show()`, `window.unminimize()`, `window.set_focus()`, and `app.emit_to("main", "desk://tray-restored", ())`.
    - `tray_lock` ("Lock Desk"):
      1. If `host.is_locked()` → no-op.
      2. Else if Local App Lock is configured (`with_store_bypass_lock(|s| s.get_local_app_lock())?.is_some()`) → call `perform_lock_now(app)`.
      3. Else → reset `hidden_at_ms = 0`, show/unminimize/focus `"main"` (`app.get_window("main")`), and `app.emit_to("main", "desk://navigate", serde_json::json!({ "path": "/settings?section=account" }))`.
    - `tray_quit` ("Quit"): calls `perform_quit(app)`.
- **`WindowEvent::CloseRequested` (`src-tauri/src/lib.rs`):**
  - When `window.label() == "main"`:
    - Always close docked child webviews (`research_browser::close_research_browser`, `calibre_browser::close_calibre_browser`).
    - If `tray_state.tray_available() && !tray_state.allow_exit() && tray_state.close_to_tray()`:
      - Record `hidden_at_ms = now_ms`, call `api.prevent_close()`, `window.hide()`, and `app.emit_to("main", "desk://minimized-to-tray", ())`.
    - Otherwise allow normal exit.
- **`DeskHost` & Event Bridges (`src/desk/types.ts`, `src/desk/eventBus.ts`, `src/desk/client.ts`, `src/desk/tauriAdapter.ts`, `src/desk/previewAdapter.ts`):**
  - Bridge **`desk://auth-updated`** in `tauriAdapter.ts` by removing `"auth-updated"` from **all three** short-circuits (`attachTauriBridge` L192, `subscribeReady` L294, AND `subscribe` L342) and removing the now-redundant local `bus.emit("auth-updated", ...)` in `localLockLockNow` (L1062). In `App.tsx`, handle `{ locked: true }` payload synchronously to set `boot = { kind: "locked", ... }` immediately (before refreshing `authGetStatus()`) and call `purgeCalibreUrlsFromSessionStorage()` inside `loadBootState` whenever `auth.is_locked` is true.
  - Add typed `DeskHostEvents` entries & Tauri bridges + `previewAdapter` stubs for:
    - `"minimized-to-tray"` (`desk://minimized-to-tray`, payload `void`)
    - `"tray-restored"` (`desk://tray-restored`, payload `void`)
    - `"navigate"` (`desk://navigate`, payload `{ path: string }` — validated via existing `isSafeVoxRoute` from `src/desk/voxBell.tsx`, rejecting `//`, `..`, `%2e%2e`, control chars, and unknown routes)
  - Add `DeskClient` methods (with full `tauriAdapter.ts` + `previewAdapter.ts` parity):
    - `getTraySettings(): Promise<TraySettings>`
    - `setTraySettings(closeToTray: boolean): Promise<TraySettings>`
    - `setAgentModelAndEffort(id: number, model: string | null, reasoningEffort: ReasoningEffort | null): Promise<AgentSummary>`
    - `reorderAgents(orderedIds: number[]): Promise<AgentSummary[]>`
    - `updateGatewayAgentsEnvPath(origin: string, envPath: string): Promise<number>`
    - `quitApp(): Promise<void>`

---

## 4. UI Surface Contract (`skills/ui-ux-standards/SKILL.md`)

All touched surfaces MUST use semantic theme tokens (`bg-card`, `text-card-foreground`, `border-border`, `bg-muted`, `text-muted-foreground`, `var(--desk-radius)`, `<Button variant="destructive">`) with zero hardcoded hex colors, full keyboard navigation, and explicit loading/empty/error states.

### 4.1 Settings → Hermes Gateways & Agents (`src/conclave/HermesHomelabPanel.tsx`)
- **3-Step Guided Banner:** Compact horizontal stepper at top: **1. Connect Gateway** → **2. Add Agents** → **3. Wire Desk MCP** (clicking Step 3 navigates to `/settings?section=mcp`, working from both Settings and the Chat 420px drawer).
- **Gateway Accordions:**
  - Top action bar includes **+ Add Gateway** (toggles a compact inline Add Gateway form directly beneath the top bar) and **+ Manual Add Agent** (fallback custom agent form for edge cases).
  - Single-column vertical stack of collapsible gateway cards (persisted in `RoomUiState.collapsedGateways`; auto-expands the target gateway accordion whenever `initialEditAgentId` or `"Edit existing"` is triggered).
  - Header row: Expand/collapse toggle (`aria-expanded`), Gateway Name, Host:Port, live Status badge (`Online` / `Auth Required` / `Offline` / `Checking...`), Agent count badge (`N agents`), `↑` / `↓` reorder buttons (disabled at top/bottom bounds).
  - Action row inside expanded card: **Edit Gateway**, **Set / Update Key**, **Re-probe**, **+ Add Default Agent** (1-click auto-add when root `/v1/models` is verified and not yet in Desk), discovered **+ Add `<profile>`** chips (1-click auto-add), and **Remove Gateway** (only for non-`builtin` custom gateways — `Local Gateway` remains non-removable; removing a custom gateway via portaled `ConfirmDialog` removes the host entry and leaves any of its existing agents intact under **"Other / Unmatched Gateways"**).
  - **Inline Edit Gateway / Agent Forms:** Open directly inside that gateway card or under that agent row (never jumping to the top). Register `useDismissLayer` at `DISMISS_PRIORITY.boardOverlay` so `Esc` cancels the inline edit without closing the ChatRoom 420px drawer.
  - **Shared `<GatewayKeyHelper />` (`#282`):** Replaces the existing inline helper in `OnboardingWizard.tsx` Step 3 and renders identically inside each Gateway Accordion's API Key section:
    - Password input with Show/Hide eye toggle; auto-normalizes pasted `export API_SERVER_KEY="..."` lines.
    - Collapsible **"Get Key"** helper with:
      1. One-click copyable safe terminal command (OS-aware clipboard command: `wl-copy`/`xclip` on Linux, `pbcopy` on macOS, `clip` on Windows, plus a fallback note for headless SSH) that copies `API_SERVER_KEY` without printing it to stdout.
      2. One-click copyable safe agent prompt (`buildHermesApiKeyPrompt`) to ask the device's head agent.
  - **Inline Tolerant Multi-Slug Importer (`#294`, `#286`, `#283`):**
    - `parseProfileSlugsDetailed(raw, maxCount = 24)` in `src/conclave/homelabModel.ts` returns `{ slugs: string[], ignoredCount: number }` (existing `parseProfileSlugs` becomes a thin wrapper returning `.slugs`). If fenced code blocks (` ```[a-zA-Z0-9_-]* ... ``` `) are present, extracts content inside fenced blocks first (ignoring surrounding prose and fence info-strings like `text`); also strips backticks, bullets/numbers, quotes, JSON brackets, `slugs:` labels, and full `http(s)://.../p/<slug>/v1` URLs, reporting ignored non-slug tokens in a calm muted note instead of failing the batch.
    - Live removable **chip queue** underneath showing each slug's status: `Ready` or `Already in Desk` (matched against normalized `(origin, profile)`).
    - Single **Verify & Add All** button (unified for 1 to 24 slugs; re-entry disabled while running, cancelled cleanly via run-token/unmount cleanup) runs inside **one inline batch result list** (zero popups):
      - `200 OK` → auto-adds via `desk.addAgent(...)` (capitalized slug as default display name, discovered model) and marks row `Added`.
      - `profile_key_unset` (root `200`, profile `401`) → marks row **"Profile has no API key yet"** + 1-click **"Copy Stamp Handoff"** (copies a safe prompt/instruction template interpolating ONLY the `validate_profile_slug`-verified slug, never free-form labels/URLs, to stamp `API_SERVER_KEY` into `~/.hermes/profiles/<slug>/.env` mode `0600`) + **"Retry"** (on passing retry, auto-adds the agent and marks row `Added`).
      - `DUPLICATE_AGENT:<id>:<name>` (parsed via `/^DUPLICATE_AGENT:(\d+):([\s\S]*)$/`) → marks row **"Already in Desk"** + 1-click **"Edit existing"** button that expands the parent accordion and opens/focuses that agent's inline editor.
      - `profile_unknown` / `unreachable` → shows clean error copy + **"Retry"**.
  - **Gateway's Agents List:** Rendered directly inside the expanded gateway accordion (plus an **"Other / Unmatched Gateways"** accordion for legacy/unmatched agents). Each row shows Display Name, `/p/<slug>` (or `default`), active Model + Effort pill, `↑`/`↓` reorder buttons (disabled at that accordion's own first/last bounds; swaps the two adjacent agents *within that accordion* by exchanging their two indices in the global `agents` array and calling `desk.reorderAgents(fullOrderedIds)`), inline **Edit** (expands inline form right under that row), and **Remove** (portaled `ConfirmDialog`).
- **McpSection (`src/settings/McpSection.tsx`):** Keep the existing `showAdvancedSetup` collapsed accordion for manual YAML/CLI blocks, and wrap the currently expanded `MCP Trust Policy & Per-Agent Tokens` and `Homelab Token & Session Telemetry` sections in collapsible accordions (collapsed by default).

### 4.2 Unified Model & Reasoning Effort Popover (`src/conclave/ModelSwitcher.tsx`)
- Rendered in `ChatRoom` (agent chat header) and `AgentDrawer` (`compact` mode).
- Fix existing React bugs: outside-click `useEffect` depends on `[isOpen]`, and local probe/filter state resets whenever `agent.id` or `agent.endpoint` changes.
- Trigger pill displays current model (truncated with title tooltip) plus an effort tag when `reasoning_effort` is non-Auto (e.g. `claude-sonnet-4 · High`).
- Popover (`role="dialog"`, `Esc` closes and restores focus to trigger):
  1. **Filter / Custom Model Input:** Typing filters discovered + pinned models; pressing `Enter` (deferring focus-unmount via `requestAnimationFrame` for WebKitGTK AT-SPI safety) or clicking **Use & Pin** applies the custom model ID (`1..=128` chars), adds it to `RoomUiState.pinnedModels`, and saves via `desk.setAgentModelAndEffort(agent.id, model, currentEffort)`.
  2. **Model Groups:** `Gateway / Profile` (seeded from `HomelabHealthProvider` cache + manual Refresh button; clicking a discovered model selects & saves it without cluttering `Pinned / Recent`) and `Pinned / Recent` (with unpin `×` button). Explicit loading, empty, and error states.
  3. **Reasoning Effort Segmented Control (`role="radiogroup"`):** `Auto` | `Low` | `Medium` | `High` | `XHigh`. Clicking an option persists immediately via `desk.setAgentModelAndEffort(agent.id, currentModel, effort)` and keeps the popover open so users can adjust both model and effort in one visit. Includes a 1-line muted note that `Auto` defers to the gateway default.

### 4.3 Portaled, Theme-Aligned `ConfirmDialog` (`src/ConfirmDialog.tsx`)
- Add optional prop `destructive?: boolean` (default `true` so all existing delete/revoke callers remain destructive without churn; non-destructive callers like `Calendar`, `BoardsRoom`, `McpApprovalHost` can pass `destructive={false}`).
- Rendered via `createPortal(..., document.body)`.
- Backdrop: `fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs`.
- Panel: `role="alertdialog"`, `aria-modal="true"`, `max-h-[85vh] w-full max-w-md overflow-y-auto bg-card text-card-foreground border border-border p-5 shadow-lg` with `borderRadius: var(--desk-radius)`.
- Registers `useDismissLayer(\`confirm-dialog-${dialogId}\`, DISMISS_PRIORITY.blockingModal, true, onCancel, { occludesWebview: true })`.
- Focuses Cancel on open, traps `Tab`/`Shift+Tab`, closes on `Esc` or backdrop click without mutating state, and restores focus to the triggering element on unmount.
- Uses `<Button variant="outline">` for Cancel and `<Button variant={destructive ? "destructive" : "default"}>` for Confirm — removing legacy `.palette-backdrop` / `.confirm-dialog` / `#e2664b` dependencies from `ConfirmDialog`.

### 4.4 Root `rem` Text Size Scaling (`src/styles/globals.css`, `src/shell.css`, `src/App.css`, `src/Shell.tsx`)
- Keep `Small` / `Default` / `Large` `role="radiogroup"` in `PreferencesSection.tsx` and boot hydration in `index.html`.
- Remove fixed `16px` from unlayered `:root { font: 16px/1.45 ... }` in `src/App.css:17` (keep `font-family` and `line-height: 1.45`).
- Remove legacy `html[data-text="small"] { --type-ui: 0.75rem; }` and `html[data-text="large"] { --type-ui: 1rem; }` from `src/shell.css:33-39` so `--type-ui` never double-scales.
- Add unlayered root scaling rules in `src/styles/globals.css`:
  - `html { font-size: 16px; }`
  - `html[data-text="small"] { font-size: 14.5px; }`
  - `html[data-text="large"] { font-size: 17.5px; }`
- Convert fixed-px typography tokens in `src/shell.css` (`--type-title: 2rem`, `--type-widget: 1.375rem`, `--type-body: 1.125rem`, `--type-ui: 0.875rem`).
- In `src/Shell.tsx` browser-preview zoom effect (`appZoom`), compute inline `fontSize` relative to the active text-size base (`14.5`/`16`/`17.5px * appZoom`) when `appZoom !== 1`, and clear inline `fontSize` when `appZoom === 1` so CSS `html[data-text]` stays authoritative. Dispatch a lightweight custom event (`valdorian:text-size-changed`) from `applyTextSize` (`src/settings/settingsModel.ts`) so `Shell.tsx` re-computes preview zoom immediately when Text Size changes.

### 4.5 System Tray Settings, Toast & App-Wide `Ctrl+Q` (`src/settings/PreferencesSection.tsx`, `src/Shell.tsx`, `src/App.tsx`)
- Add toggle in `PreferencesSection`: **"Keep running in system tray when window is closed"** (bound to `desk.getTraySettings` / `desk.setTraySettings`). When `!tray_available`, disable the toggle and display a muted note explaining no system tray daemon was detected on this desktop.
- In `src/Shell.tsx` (inside `DeskToastProvider`):
  - Subscribe to `desk.subscribe("minimized-to-tray", ...)`: if `!readRoomUiState().trayHintDismissed`, show a one-time calm toast (*"Valdorian Desk is running in the system tray so Desk MCP stays available. Use Tray → Quit or Ctrl+Q to exit."*) and persist `trayHintDismissed: true`.
  - Subscribe to `desk.subscribe("navigate", ({ path }) => ...)`: validate via `isSafeVoxRoute(path)` (from `src/desk/voxBell.tsx`) and dispatch navigation via React Router.
- In `src/App.tsx`:
  - Subscribe to `desk.subscribe("tray-restored", ...)`: run `checkIdle()` immediately as a defense-in-depth sync alongside Rust's pre-show idle-lock check.
  - Register a top-level `window.addEventListener("keydown", ...)` for `Ctrl+Q` (on Linux/Windows: `event.ctrlKey && !event.metaKey`) or `Cmd+Q` (on macOS: `event.metaKey && !event.ctrlKey`), strictly guarding `!event.altKey && !event.shiftKey` (so European `AltGr+Q` for `@` never triggers quit), active across `locked`, `onboarding`, and `ready` states (bypassing `hasBlockingModal` and input guards), calling `desk.quitApp()`.

---

## 5. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

1. **Auth & Secrets:**
   - Gateway `API_SERVER_KEY` is never logged, toasted, echoed in error strings, or stored in `localStorage` or SQLite (stored strictly in `~/.hermes/peers/<slug>-<hash>.env` with Unix `0o600` in `0o700` dir, symlink-checked).
   - `update_gateway_agents_env_path` confines `env_path` strictly to `""` or validated `peers/<slug>.env` so remote gateways can never be pointed at local `.env`.
   - Per-profile key isolation is preserved: Desk never makes Hermes fall back to a root key and never silently writes `.env` files into profile directories.
2. **AppLock & Teardown:**
   - Every new IPC command (`get_tray_settings`, `set_tray_settings`, `set_agent_model_and_effort`, `reorder_agents`, `update_gateway_agents_env_path`) enforces `AppLockState::require_unlocked()?`.
   - Tray **Lock Desk** executes `perform_lock_now(&app)` (no-op if already locked; otherwise full teardown + bridged `desk://auth-updated` + `purgeCalibreUrlsFromSessionStorage()` in frontend) without clearing the OS keychain recovery key.
   - Tray restore evaluates idle-lock expiry in Rust **before** calling `window.show()` so unlocked content never flashes; minimizing to tray always closes docked child webviews.
3. **Network & SSRF / Redirects:**
   - Root follow-up probe in `probe_profile` is gated on `token.is_some()`, uses the validated `{origin}` from `validate_probe_url`, disables HTTP redirects, enforces a `4s` timeout, and caps response bodies at `MAX_CONTROL_JSON_BYTES` (`64 KiB`).
4. **Input Validation, Filesystem & SQL Safety:**
   - All SQL queries in `core/src/db/agents.rs` use parameterized statements (`params![]`).
   - `reasoning_effort` is strictly allowlisted (`low` | `medium` | `high` | `xhigh` | `None`); `model` is capped at `128` chars with control chars rejected; `tray_settings.json` uses `O_NOFOLLOW`, `<= 4096` byte cap, and atomic `0o600` temp+sync+rename; `RoomUiState.collapsedGateways` enforces `isForbiddenRecordKey` and `256` entry cap; copyable stamp templates only interpolate `validate_profile_slug`-verified slugs.
5. **Tauri Capabilities & WebKitGTK:**
   - `src-tauri/capabilities/default.json` remains scoped strictly to `"webviews": ["main"]`.
   - Zero `innerHTML` / `dangerouslySetInnerHTML`; all agent names, models, and errors render as escaped React text.

---

## 6. Ordered Vertical Slices & Verification Surface

1. **Slice 1 — Backend Foundation (SQLite `v39`, Store Verbs, Duplicate Guard, Profile Key Gap, Key Normalization & Effort Payload):**
   - `core/src/db/schema.rs`, `core/src/db/mod.rs`, `core/src/db/agents.rs`, `docs/store-verbs.md`
   - `src-tauri/src/hermes/client.rs`, `src-tauri/src/hermes/auth.rs`, `src-tauri/src/commands/conclave.rs`, `src-tauri/src/lib.rs`
   - `src/desk/types.ts`, `src/desk/client.ts`, `src/desk/tauriAdapter.ts`, `src/desk/previewAdapter.ts`
   - **Tests:** Rust tests (`core/Cargo.toml`, `src-tauri/Cargo.toml --lib`) for idempotent `v39` migration, `insert_agent` append position, `find_duplicate_agent` (`"default"` alias + `/p/<slug>/v1` + `update_agent` exclude_id), `reorder_agents` full-set validation, `set_agent_model_and_effort`, `update_gateway_agents_env_path` `peers/` confinement, `normalize_api_key`, `probe_profile` authenticated root-200/profile-401 → `profile_key_unset` (and no false positive when `token.is_none()`), and `reasoning_effort` JSON serialization.
2. **Slice 2 — System Tray Mode (`#216`), AppLock Pre-Show Guard, `DeskHost` Event Bridges & CI Dep Alignment:**
   - `src-tauri/Cargo.toml`, `src-tauri/src/tray.rs`, `src-tauri/src/commands/auth.rs`, `src-tauri/src/lib.rs`, `.github/workflows/security.yml`
   - `src/desk/types.ts`, `src/desk/eventBus.ts`, `src/desk/client.ts`, `src/desk/tauriAdapter.ts`, `src/desk/previewAdapter.ts`, `src/desk/roomUiState.ts`
   - `src/settings/PreferencesSection.tsx`, `src/Shell.tsx`, `src/App.tsx`
   - **Tests:** Rust tests for `tray_settings.json` `O_NOFOLLOW`/atomic/corrupt-fallback, `TrayState` close-to-tray gating on `tray_available`, and pre-show idle-lock expiry logic; `bun:test` tests for `roomUiState` (`trayHintDismissed`, `collapsedGateways` prototype-pollution guard) and `previewAdapter` tray commands.
3. **Slice 3 — Global UI/UX Fixes: Portaled `ConfirmDialog` (`#284`) & Root `rem` Text Size (`#287`):**
   - `src/ConfirmDialog.tsx`, `src/styles/globals.css`, `src/shell.css`, `src/App.css`, `src/Shell.tsx`, `src/settings/PreferencesSection.tsx`
   - **Tests:** `bun:test` tests for `applyTextSize` / preview zoom base calculation and `ConfirmDialog` props/contract + `tsc --noEmit` & `bun run build`.
4. **Slice 4 — Hermes Gateway Accordions, Tolerant Multi-Slug Importer, Key Handoff & MCP Cleanup (`#282`, `#286`, `#294`, `#283`, `#285`):**
   - `src/conclave/homelabModel.ts`, `src/conclave/GatewayKeyHelper.tsx`, `src/conclave/HermesHomelabPanel.tsx`, `src/onboarding/OnboardingWizard.tsx`, `src/mcpSettings.ts`, `src/settings/McpSection.tsx`
   - **Tests:** `bun:test` tests for `parseProfileSlugsDetailed` (fences, backticks, bullets, quotes, JSON arrays, full URLs, prose noise), duplicate chip detection, `DUPLICATE_AGENT:<id>:<name>` colon-safe regex parsing, gateway/agent global reorder array computation, and multi-agent `env_path` propagation.
5. **Slice 5 — Unified Model & Reasoning Effort Popover (`#291`):**
   - `src/conclave/ModelSwitcher.tsx`, `src/ChatRoom.tsx`, `src/AgentDrawer.tsx`, `src/desk/roomUiState.ts`
   - **Tests:** `bun:test` tests for `pinnedModels` cap/sanitization in `roomUiState.ts`, model filtering/selection helpers, and `reasoning_effort` allowlist normalization.

### Verification Commands
- `cargo test --manifest-path core/Cargo.toml`
- `mkdir -p dist && cargo test --manifest-path src-tauri/Cargo.toml --lib`
- `./node_modules/typescript/bin/tsc --noEmit`
- `bun test`
- `bun run build`
