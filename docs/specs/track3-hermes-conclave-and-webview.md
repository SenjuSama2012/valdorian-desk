# Spec: Hermes Discovery, Placeholder Agent Cleanup, Conclave Seams & Docked Webview Unification (Track 3)

## 1. Problem & Goals

Four concrete usability and architectural issues remain in Conclave/Hermes and the Tauri webview layer:

1. **Non-deletable seeded/placeholder agents (`core/src/db/agents.rs`, `core/src/db/schema.rs`, `src-tauri/src/mcp.rs`, `src/desk/previewAdapter.ts`, `src/conclave/homelabModel.ts`):** Fresh databases seed default placeholder agents across `migrate_v2`, `migrate_v5`, `migrate_v28`, and `seed_if_empty` (which also resurrects 5 agents if all agents are deleted and the app restarts). Furthermore, `Store::delete_agent`, `src-tauri/src/mcp.rs`, `src/desk/previewAdapter.ts`, and `HermesHomelabPanel.tsx` hard-block deleting `diablo`, `frey`, and `gabiru`, leaving placeholder agents stuck in `Chat` and `Agent Drawer`.
2. **Opaque Homelab gateway discovery & Optiplex auth (`src/conclave/HermesHomelabPanel.tsx`, `src/conclave/homelabModel.ts`, `src-tauri/src/commands/conclave.rs`, `src-tauri/src/hermes.rs`):** Probing a gateway does not clearly distinguish discovered profiles/models that are **Not in Desk** vs **Already in Desk**, and when a remote gateway (like Optiplex) returns `HTTP 401`/`403` or lacks a peer `.env` key, there is no inline way on the host card to save a gateway API key and re-probe. Additionally, `resolve_probe_token` and `bearer_for` leak full OS home paths in error messages, and `write_peer_env` / `safe_env_path` need atomic symlink-safe hardening.
3. **Duplicated Conclave turn-stream & Board-drop state machines (Architecture Candidate #3):** `src/ChatRoom.tsx` (1,685 lines) and `src/AgentDrawer.tsx` (855 lines) independently implement identical streaming turn buffers (`live`, `tools`, `usage`, `busy`, `turnSerial`, `cancelAgentTurn`) and identical "Send to Board Card" pickers.
4. **Duplicated Tauri v2 docked/companion webview management (Architecture Candidate #5):** `src-tauri/src/research_browser.rs` (261 lines) and `src-tauri/src/calibre_browser.rs` (287 lines) duplicate identical child-webview & Linux companion-window lifecycle code across 548 lines.

### Goals
- Allow deleting **any** Desk agent across SQLite, MCP, Preview adapter, and UI (with `ConfirmDialog`), and stop auto-seeding or resurrecting placeholder agents on fresh databases.
- Upgrade Homelab Gateway cards with clear connection/auth diagnostics, an inline **"Save Gateway API Key"** flow (atomic `0600` `peers/<slug>.env`, returning relative path, symlink-safe), redacted probe error paths, and a **"Discovered — Not in Desk"** (one-click "+ Add" pre-filling & focusing the confirm form) vs **"Already in Desk"** correlation view.
- Extract shared Conclave modules (`src/conclave/useTurnStream.ts` + `src/conclave/BoardDropPicker.tsx`) consumed by both `ChatRoom` and `AgentDrawer`.
- Extract `src-tauri/src/docked_webview.rs` and slim `research_browser.rs` and `calibre_browser.rs` down to thin URL-policy adapters while preserving Track 1's Linux companion-window mode, `force_window`, and all security guards.

### Fence
- **IS:** Removing all core-agent delete locks (`core/src/db/agents.rs`, `src-tauri/src/mcp.rs`, `src/desk/previewAdapter.ts`, `HermesHomelabPanel.tsx`) + fresh-DB zero-agent seeding & removing `seed_if_empty` agent resurrection; hardened unified `save_gateway_api_key` / `write_peer_env` + `safe_env_path` canonicalization + `hermes.rs` error-path redaction + Homelab Gateway discovery ("Not in Desk" vs "Already in Desk", one-click pre-fill + confirm, inline API key save on auth failure); shared `useTurnStream.ts` + `BoardDropPicker.tsx` modules in `src/conclave/` wired into `ChatRoom` and `AgentDrawer`; unified `src-tauri/src/docked_webview.rs` with thin `research_browser.rs` and `calibre_browser.rs` adapters.
- **IS NOT:** Login/2FA or multi-device sync (Track 4); changing Boards assignee constraints (`default`, `frey`, `gabiru` in `core/src/db/cards.rs`); adding new SQLite tables or columns; changing existing `DeskClient` method names (only adding `saveGatewayApiKey`); changing `coordinator::stored_diablo` fallback semantics (it already returns `Err("Diablo is not seeded.")` gracefully when no agent named `"Diablo"` exists).

---

## 2. Technical Design

### 2.1 Unlock Agent Deletion & Clean Fresh-DB Seeding (`core/src/db/agents.rs`, `core/src/db/schema.rs`, `src-tauri/src/mcp.rs`, `src/desk/previewAdapter.ts`, `src/conclave/homelabModel.ts`, `src/conclave/HermesHomelabPanel.tsx`, `docs/store-verbs.md`)
- **`core/src/db/agents.rs`:**
  - Remove the `core_agent(...)` guard in `Store::delete_agent(agent_id)` and delete the dead `core_agent` helper so any agent row in `agents` can be deleted cleanly by ID. Foreign-key cascades on `agent_messages`, `room_agents`, and `scoped_threads` remain intact.
- **`core/src/db/schema.rs`:**
  - Capture `initial_version` at the start of `Store::migrate()`.
  - Gate agent-seeding blocks in `migrate_v2`, `migrate_v5`, and `migrate_v28` on `initial_version > 0` so existing databases upgrading from older schema versions retain historical migration semantics, while brand-new databases (`initial_version == 0`) start with **0** placeholder agent rows.
  - Remove agent seeding from `seed_if_empty()` unconditionally so deleting the last agent and restarting the app **never** resurrects placeholder agents. (Non-agent seed data in `seed_if_empty()` such as boards/columns remains unchanged.)
  - Update Rust tests in `core/src/db/mod.rs` and `src-tauri/src/coordinator.rs` that previously relied on pre-seeded agents to create their own test fixture agents via `Store::insert_agent`, and update the `delete_agent` test to assert that deleting `Diablo`/`Frey`/`Gabiru` succeeds.
- **`src-tauri/src/mcp.rs`:**
  - Remove the duplicate `core_name(...)` delete lock in the MCP agent-delete handler (`:2305-2310`, `:2484-2488`) and update the MCP tool description (`:1648`) so MCP and SQLite agree that any Desk agent can be deleted.
- **`src/desk/previewAdapter.ts`:**
  - Remove the hardcoded `diablo`/`frey`/`gabiru` delete guard (`:1370-1382`) so preview mode matches Rust store behavior. (Preview mode may keep its sample fixtures for browser preview UX, but all of them are deletable.)
- **`docs/store-verbs.md`:**
  - Update the existing `delete_agent` line (`:35`) to note that any agent can be deleted (no core-agent lock).
- **`src/conclave/homelabModel.ts` & `src/conclave/HermesHomelabPanel.tsx`:**
  - Remove `isCoreAgent` (and its test in `src/conclave/homelabModel.test.ts` if no other caller exists — verified via grep) and render the Delete button on **every** Desk agent row in `HermesHomelabPanel.tsx` (always gated by `ConfirmDialog`).

### 2.2 Homelab Gateway Agent Discovery, Inline API Key & Path Redaction (`src-tauri/src/commands/conclave.rs`, `src-tauri/src/hermes.rs`, `src/desk/*`, `src/conclave/homelabModel.ts`, `src/conclave/HermesHomelabPanel.tsx`)
- **Hardened Peer Key Writer (`src-tauri/src/commands/conclave.rs`):**
  - Unify `write_peer_env` and new `#[tauri::command] pub(crate) fn save_gateway_api_key(label: String, api_key: String) -> Result<String, String>` (registered in `src-tauri/src/lib.rs` `generate_handler!`) through one shared helper `save_peer_env_file(slug: &str, api_key: &str) -> Result<String, String>`:
    - Trim `api_key`; reject if empty, > 4096 bytes, or containing any ASCII control character (`c.is_control()`, including `\n`, `\r`, `\0`) or whitespace.
    - Derive `slug` from `label` as lowercase ASCII `[a-z0-9-]`, collapsed/trimmed of leading/trailing `-`, non-empty, and capped at 64 chars.
    - Resolve `home = hermes::hermes_home()?` and `peers_dir = home.join("peers")`. Verify via `fs::symlink_metadata` that neither `home` nor `peers_dir` (if existing) nor the final target file (if existing) is a symlink. Create `peers_dir` with `0o700` on Unix if missing.
    - Write `API_SERVER_KEY={trimmed_key}\n` atomically via a unique sibling temp file in `peers_dir` opened with `create_new(true)` and Unix `OpenOptionsExt::mode(0o600)`, call `sync_all()`, explicitly enforce `0o600` propagating any `set_permissions` error, and `fs::rename` into `peers_dir.join(format!("{slug}.env"))` (cleaning up the temp file on failure).
    - Return the **relative** path `format!("peers/{slug}.env")` (never `path.display().to_string()`), so `localStorage` `desk-homelab-hosts` and error messages stay clean and portable.
- **Symlink-Safe Path Resolution, Cross-Origin Token Guard & Redacted Probe Errors (`src-tauri/src/hermes.rs`):**
  - Keep signature `pub(crate) fn safe_env_path(home: &Path, raw: &str) -> Result<PathBuf, String>`. Harden it to reject symlinks on `home` and any existing prefix/leaf component of `candidate` via `fs::symlink_metadata`; when `home` exists on disk, canonicalize `home` and the deepest existing ancestor of `candidate` and verify `starts_with(canonical_home)` (falling back to lexical component confinement when `home` does not exist on disk, so missing `.env` files still produce `"No API_SERVER_KEY found in ..."` auth errors and `safe_env_path_blocks_traversal_and_outside_absolute_paths` passes).
  - Add a shared `redact_env_path(home: &Path, path: &Path) -> String` helper (`path.strip_prefix(home)` formatted as relative path, falling back to file name only) and use it in `resolve_probe_token` and **both** `bearer_for` error branches (`agent.env_path` and `self.config.optiplex_env_path`), eliminating `/home/<user>/...` leaks even for legacy absolute `env_path` rows.
  - Restrict `resolve_probe_token`'s fallback to `FOCUS_HERMES_TOKEN` / default `~/.hermes/.env` so it only applies to loopback hosts (`127.0.0.1`, `localhost`, `[::1]`) or exact parsed `(scheme, host, port)` origin matches against `mainrig_base`; for remote hosts with no `env_path`, return `Ok(None)` so probing fails cleanly with `HTTP 401` and triggers the inline "Save Gateway API Key" flow without leaking local MainRig credentials.
  - Replace `endpoint.starts_with(&self.config.optiplex_base)` in `bearer_for` with exact parsed `(scheme, host, port)` origin comparison.
- **Desk Seam (`src/desk/client.ts`, `src/desk/tauriAdapter.ts`, `src/desk/previewAdapter.ts`):**
  - Add `saveGatewayApiKey: (label: string, apiKey: string) => Promise<string>` to `DeskClient`, wired to `invoke<string>("save_gateway_api_key", { label, apiKey })` in `tauriAdapter.ts` and returning `peers/${slug}.env` (with matching validation) in `previewAdapter.ts`.
- **Pure Discovery & Correlation Helper (`src/conclave/homelabModel.ts`):**
  - Export `GatewayDiscoveryItem = { kind: "profile" | "model"; key: string; label: string; endpoint: string; model: string; profile: string; envPath: string }`.
  - Export `sameGatewayOrigin(a: string | null | undefined, b: string | null | undefined): boolean` comparing parsed `new URL(...)` exact `(protocol, hostname, port)` origins (normalizing default ports `80`/`443` via `URL`, returning `false` on null/empty/unparseable URLs — never using `startsWith` prefix matching).
  - Export `partitionGatewayDiscoveries(host: HomelabHost, probe: HermesGatewayProbe, agents: readonly AgentSummary[]): { notInDesk: GatewayDiscoveryItem[]; alreadyInDesk: AgentSummary[] }`:
    - `alreadyInDesk`: all `agents` where `sameGatewayOrigin(agent.endpoint, host.hostUrl)` is `true`.
    - When `!probe.ok`: `notInDesk` is `[]` (no misleading actionable add buttons for an unreachable gateway).
    - When `probe.ok`:
      - Each `profile` in `probe.profiles` produces a profile candidate with `endpoint = buildAgentEndpoint(host.hostUrl, profile)`, `profile`, `model = probe.models[0] ?? ""`, `envPath = host.envPath.trim() || \`profiles/${profile}/.env\``.
      - Each `model` in `probe.models` produces a root `/v1` model candidate with `endpoint = buildAgentEndpoint(host.hostUrl, "")`, `profile = ""`, `model`, `envPath = host.envPath.trim()` whenever `probe.profiles.length === 0` **or** no existing agent matches the root `/v1` endpoint + model (so gateways serving both named profiles and a default `/v1` model remain discoverable without duplicates).
      - Filter a profile candidate out of `notInDesk` if an agent in `alreadyInDesk` matches `(normalizedEndpoint, normalizedProfile)`. Filter a model candidate out of `notInDesk` if an agent in `alreadyInDesk` matches `normalizedEndpoint` with empty profile and either matching `(agent.model ?? "").trim() === model` or (when `probe.models.length === 1` and `(agent.model ?? "").trim() === ""`) empty model.
  - Export `classifyProbeError(probe: HermesGatewayProbe): { kind: "auth" | "timeout" | "unreachable"; summary: string; hint: string }`:
    - Matches `HTTP 401`, `HTTP 403`, `API_SERVER_KEY`, `.env`, or `Env file` (case-insensitive) → `kind: "auth"` with hint suggesting saving the gateway API key below.
    - Matches `Timed out` (case-insensitive) → `kind: "timeout"` with hint to check host power/firewall/NetBird.
    - Otherwise → `kind: "unreachable"` with exact probe error text.
- **UI Surface Contract (`src/conclave/HermesHomelabPanel.tsx`):**
  - Replace the legacy `Profiles:` button strip on each probed gateway card with the unified discovery layout:
    1. Status badge (`Online · {ms}ms` or `Offline · {summary}` + actionable hint).
    2. When `probe` fails with `kind === "auth"` (or when the user toggles `"Set API key"` on any host card), an inline `type="password"` input + `"Save Key & Re-probe"` button that calls `desk.saveGatewayApiKey(host.label, key)`, updates `host.envPath` to the returned `peers/<slug>.env`, clears the input, and immediately re-probes the host.
    3. **"Discovered — Not in Desk"** row (when `probe.ok && notInDesk.length > 0`): one-click `"+ Add"` pill per `notInDesk` item that pre-fills the Add/Confirm Agent form (`name`, `role = "agent"`, `profile`, `endpoint`, `model`, `envPath`), focuses/scrolls to the Name input, and shows a `"Confirm settings and click Add Agent"` banner.
    4. **"Already in Desk"** row (when `alreadyInDesk.length > 0`): badges listing every matching `alreadyInDesk` agent; clicking a badge opens that agent in Edit mode so settings correlate directly with the Desk agents list below.

### 2.3 Shared Conclave Turn-Stream & Board-Drop Modules (`src/conclave/useTurnStream.ts`, `src/conclave/BoardDropPicker.tsx`, `src/ChatRoom.tsx`, `src/AgentDrawer.tsx`)
- **`src/conclave/useTurnStream.ts`:**
  - Reuses `applyStreamEvent` and `StreamSink` from `src/conclave/streamEvent.ts` (matching backend `StreamKind`: `"delta" | "tool" | "usage"` — no phantom `"tool done"` event).
  - Exact exported types:
    - `StreamToolPill = { id: number; name: string }`
    - `StreamUsage = { prompt: number; completion: number }`
    - `TurnStreamState = { live: string; tools: readonly StreamToolPill[]; usage: StreamUsage | null; busy: boolean; activeTurnId: string | null; error: string | null }`
  - Export pure helpers `INITIAL_TURN_STREAM_STATE` and `reduceTurnStreamEvent(state: TurnStreamState, payload: AgentStreamPayload): TurnStreamState` (ignores payloads whose `payload.turn_id !== state.activeTurnId` or when `!state.busy`; delegates `"delta" | "tool" | "usage"` accumulation to `applyStreamEvent`).
  - Export React hook `useTurnStream(prefix: string)` owning `state` plus:
    - `startTurn<T>(run: (turnId: string, onEvent: (payload: AgentStreamPayload) => void) => Promise<T>): Promise<T | null>` — guards against overlapping turns while `busy`, generates unique `${prefix}-${Date.now()}-${seq}`, ignores stale events from superseded turns, guards state updates after unmount or `reset()` via a generation ref, and clears `live`/`tools`/`busy`/`activeTurnId` in `finally` (preserving `usage` for the completed turn until the next turn or `reset()`).
    - `cancelTurn(): Promise<void>` — calls `desk.cancelAgentTurn(activeTurnId)` when active **without** eagerly setting `busy = false` (so `startTurn`'s `finally` clears `busy` only after the backend RPC settles, avoiding `HostState::begin_room_chain` collisions).
    - `reset(): void` — bumps generation ref and resets state to `INITIAL_TURN_STREAM_STATE` (used on agent/room/scope switches).
    - `setError(message: string | null): void` and `clearError(): void` (used for `RoomSayOutcome.error` and validation messages).
  - Wire both `src/ChatRoom.tsx` and `src/AgentDrawer.tsx` to `useTurnStream(...)`, removing their duplicated streaming buffer and cancel state machines.
- **`src/conclave/BoardDropPicker.tsx`:**
  - Props: `{ content: string; variant: "popover" | "inline"; onCancel: () => void; onSaved: (boardId: number, cardId: number | null) => void; onError?: (message: string) => void }`.
  - Encapsulates loading `boards` + `columns` via `desk.listBoards()` / `desk.listColumns(boardId)`, selecting board & column, creating a card via `desk.addBoardCard`, reliably locating the newly created card ID via **before/after `listBoardCards` ID-diff** (fixing `AgentDrawer.tsx`'s fragile `updated[updated.length - 1]` lookup), attaching `content` via `desk.setBoardCardDescription`, and invoking `onSaved` / `onError`.
  - `variant === "popover"` renders the `role="dialog"` popover registered with `useDismissLayer` (for `ChatRoom.tsx`); `variant === "inline"` renders the compact inline picker card (for `AgentDrawer.tsx`).
  - Wire both `src/ChatRoom.tsx` and `src/AgentDrawer.tsx` to `<BoardDropPicker ... />`.

### 2.4 Unified Docked Child-Webview Seam (`src-tauri/src/docked_webview.rs`, `src-tauri/src/research_browser.rs`, `src-tauri/src/calibre_browser.rs`)
- Create `src-tauri/src/docked_webview.rs` (registered via `mod docked_webview;` in `src-tauri/src/lib.rs`) providing one deep `DockedWebviewSpec` + `open`, `set_bounds`, `set_visible`, `close`, `strip_userinfo`, and `valid_bounds` implementation:
  - `pub(crate) fn open(app: &AppHandle, spec: &DockedWebviewSpec, url: Url, bounds: Bounds, force_window: bool) -> Result<String, String>` — takes a pre-validated `Url` so each adapter retains its own initial URL validator and exact error messages, and supports `force_window: bool` (matching `open_calibre_browser`, closing any existing child webview and opening/navigating the companion window directly).
  - Preserves Track 1's Linux `#[cfg(target_os = "linux")]` companion-window behavior (never calls `add_child` on Linux) and non-Linux docked child-webview + companion-window fallback.
  - Accepts per-adapter policy closures/config on `DockedWebviewSpec`: `child_label`, `window_label`, `window_title`, `window_size`, `url_event`, `validate_navigation: Arc<dyn Fn(&AppHandle, &Url) -> bool + Send + Sync>`, and `on_new_window_redirect: Option<Arc<dyn Fn(&AppHandle, &Url) -> Option<Url> + Send + Sync>>` (always returning `NewWindowResponse::Deny`, optionally navigating the active webview/window in-place when `on_new_window_redirect` returns `Some(allowed_url)`).
  - Always applies `strip_userinfo` before emitting `url_event` and grants zero Tauri IPC capabilities.
- Refactor `src-tauri/src/research_browser.rs` and `src-tauri/src/calibre_browser.rs` into thin URL-policy adapters delegating all window/webview lifecycle to `docked_webview`, keeping their exact public function signatures (`open_research_browser`, `open_calibre_browser`, `set_*_bounds`, `set_*_visible`, `close_*`) and all existing unit tests passing.

---

## 3. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

- **Peer API Key Storage (`save_gateway_api_key` / `write_peer_env`):** Rejects empty/whitespace/control/multiline keys and > 4096-byte keys, sanitizes label to strict `[a-z0-9-]` slug (≤ 64 chars), rejects symlinks on `hermes_home`, `peers/`, and target file via `symlink_metadata`, writes atomically via `create_new(true)` + Unix `0o600` sibling temp file + `sync_all()` + `rename` (propagating permission errors), and returns only the relative path `peers/<slug>.env`. Password input is cleared immediately after save and never logged.
- **Env Path Resolution & Error Redaction (`safe_env_path`, `resolve_probe_token`, `bearer_for`):** `safe_env_path` rejects symlinks and enforces canonical `starts_with(canonical_hermes_home)`; error messages only cite relative `env_path`, never absolute OS home paths.
- **Gateway Origin Matching:** `sameGatewayOrigin` uses parsed `URL` `(protocol, hostname, port)` equality rather than prefix `startsWith`.
- **External Webviews (`docked_webview.rs`):** Enforces `on_navigation` live validation, `NewWindowResponse::Deny` on every new-window request (with Calibre-Web's allowlisted same-origin in-place navigation), `strip_userinfo` before every IPC URL emission, and zero Tauri IPC capabilities.
- **Authoritative Agent Deletion:** `delete_agent` validates agent ID in SQLite and cascades cleanly; UI always requires `ConfirmDialog` before deleting.
- **Zero Production `unwrap`/`expect`:** All new Rust code in `docked_webview.rs`, `conclave.rs`, `hermes.rs`, and `agents.rs` handles errors via `Result` / `Option`.

---

## 4. Verification Plan & Acceptance Criteria

- **Rust unit tests (`cargo test` in `core/` and `src-tauri/`):**
  - `core/`: `delete_agent` succeeds on previously locked agent names (`Diablo`, `Frey`, `Gabiru`); fresh `Store::open` starts with 0 placeholder agents; deleting the last agent and reopening `Store` does not resurrect placeholder agents; all `core` tests pass.
  - `src-tauri/`: `save_peer_env_file` rejects empty/whitespace/multiline/control/oversized keys and symlinks, enforces `0o600`, and returns relative `peers/<slug>.env`; `safe_env_path` blocks symlink escape; `resolve_probe_token` error messages omit OS home paths; `docked_webview::strip_userinfo` and `valid_bounds` tests pass; all existing `research_browser`, `calibre_browser`, `mcp`, and `coordinator` tests pass.
- **TypeScript unit tests (`bun test`):**
  - `src/conclave/homelabModel.test.ts`: test `sameGatewayOrigin` (rejects `:86420` / `:8642.evil.com`), `partitionGatewayDiscoveries` (`notInDesk` vs `alreadyInDesk` for local profiles, remote models, combined profiles+models, and offline probes), and `classifyProbeError` (`auth`, `timeout`, `unreachable`).
  - `src/conclave/useTurnStream.test.ts`: test `reduceTurnStreamEvent` (`delta`, `tool`, `usage`, stale-turn ignoring, non-busy ignoring).
- **Build & Security Gate:**
  - `bun run build` passes with zero TypeScript errors.
  - `node scripts/pre-push-leak-check.mjs` passes with `0 findings`.
