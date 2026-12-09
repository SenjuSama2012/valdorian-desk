# Hermes Homelab Onboarding & Chat (Conclave) Redesign Specification

> **Origin:** Grill with Senju session (`20261208T213009-bab7`, all 8 decisions accepted: `Q1=A`..`Q8=A`).
> **Scope:**
> 1. **Rust / Tauri Backend (`src-tauri/src/lib.rs`, `src-tauri/src/hermes.rs`):** Expose existing `Store::delete_agent` as Tauri command `delete_agent`; fix `update_agent` so it accepts `env_path: Option<String>` and `api_key: Option<String>` instead of wiping `env_path` to `None`; add `probe_hermes_gateway(endpoint: String, env_path: Option<String>) -> Result<HermesGatewayProbe, String>` (async off window thread, calling `GET <endpoint>/models` with the resolved bearer token and returning `{ ok, endpoint, latency_ms, models, error }`). Zero new SQLite migrations or `Store` verbs needed (`Store::delete_agent`, `insert_agent`, `update_agent` already exist in `core/src/db/agents.rs`).
> 2. **Frontend Desk Client (`src/desk/types.ts`, `src/desk/client.ts`, `src/desk/tauriAdapter.ts`, `src/desk/previewAdapter.ts`):** Add `HermesGatewayProbe`, `deleteAgent(id)`, `probeHermesGateway(endpoint, envPath?)`, and pass `envPath` on `addAgent` / `updateAgent`.
> 3. **Homelab Host Presets & Shared `HermesHomelabPanel` (`src/conclave/homelabModel.ts`, `src/conclave/homelabModel.test.ts`, `src/conclave/HermesHomelabPanel.tsx`):** Reusable agent/gateway management panel rendered both inside Chat's `420px` right slide-over drawer (`Q4=A`) and inside `SettingsRoom.tsx` (`Hermes Homelab` section). Includes saved Homelab Host presets (`MainRig`, `OptiPlex`, `+ Add Host` for Laptop persisted in `localStorage`), live **Probe `:8642`** health/latency/model discovery (`Q2=A`, `Q6=A`), optional **`Env file`** (`env_path`) & optional **`API Key`** (`Q7=A`), Add/Edit/Delete with `ConfirmDialog` (`Q1=A`), and host-badge inference from endpoints.
> 4. **Chat (Conclave) UI/UX Reconstruction (`src/ChatRoom.tsx`, `src/conclave/ChatMessageBody.tsx`):** Rebuilt off legacy `App.css` onto Tailwind v4 + `--desk-*` semantic tokens (`<section>` root, never `<main>`!) with a **3-Zone Unified Workspace** (`Q3=A`): left `240px` rail (**Agents** with host badges, **Conclave Rooms** + `New room`, **Archives**), center clean message thread (readable bubbles, Markdown code blocks with Copy button / inline code / bold / lists, subtle **`+ Card`** hover action on agent replies to send straight to a Board column (`Q8=A`), tool-call chips, interactive `@mention` autocomplete popup when typing `@` in a room (`Q5=A`), `Stop` / `New session` / `Retry from here`), and collapsible right **Inspector** (`w-72`) for room seating/reordering and `SessionBadge` stats.
> 5. **Live DB Placeholder Cleanup (`Q1=A`):** Retire legacy placeholders (`Constantine Valdor`, `Chat`, `Browser`, `OptiPlex`) and rename `Code` → `Gabiru` and `Markdown` → `Hakuro` in the local live database (`~/.local/share/valdorian.desk/focus.db`).

---

## 1. Rust & Tauri Contract

1. **`delete_agent` Tauri command (`src-tauri/src/lib.rs`):**
   - Calls `state.with_store(|store| store.delete_agent(id))` (which already protects core agents `Diablo`, `Frey`, `Gabiru`).
   - Emits `desk://store-changed` (`domain: "agents"` or `"chat"`) or returns cleanly so frontend reloads `listAgents()`.
   - Register in `tauri::generate_handler![...]`.
2. **`update_agent` Tauri command (`src-tauri/src/lib.rs`):**
   - Add `env_path: Option<String>` and `api_key: Option<String>`.
   - Resolve `stored_path`: if `api_key` is non-empty, call `write_peer_env(&name, key)?`; else use `env_path`.
   - Pass `stored_path.as_deref()` into `store.update_agent(...)` instead of hardcoded `None`.
3. **`probe_hermes_gateway` Tauri command (`src-tauri/src/lib.rs`, `src-tauri/src/hermes.rs`):**
   - Signature: `async fn probe_hermes_gateway(endpoint: String, env_path: Option<String>) -> Result<HermesGatewayProbe, String>`.
   - Validates `endpoint.trim()` starts with `http://` or `https://` and contains `:8642` (matches existing Hermes port-8642 policy).
   - Runs blocking `reqwest` call inside `tauri::async_runtime::spawn_blocking` with a tight 4-second timeout so an offline NetBird peer never stalls the UI thread.
   - Resolves bearer token using the same `hermes.rs` token resolver (`env_path` relative to `hermes_home()`, falling back to default `~/.hermes/.env`).
   - Calls `GET <trimmed_endpoint_no_trailing_slash>/models`, measures elapsed `latency_ms`, parses `{ data: [{ id }] }` into `models: Vec<String>`, and returns `Ok(HermesGatewayProbe { ok: true/false, endpoint, latency_ms, models, error })` (network/401/timeout failures return `Ok(HermesGatewayProbe { ok: false, ..., error: Some(...) })` so the UI displays a crisp Offline/Auth badge instead of an unhandled rejection).
   - Rust rules: zero production `unwrap`/`expect`, zero `unsafe`.

## 2. Frontend Client & Models

1. **`src/desk/types.ts`:**
   - Add `HermesGatewayProbe = { ok: boolean; endpoint: string; latency_ms: number; models: string[]; error: string | null }`.
   - Ensure `AgentSummary` exposes `env_path: string | null` (verify existing field).
2. **`src/desk/client.ts`, `tauriAdapter.ts`, `previewAdapter.ts`:**
   - Add `deleteAgent(id: number): Promise<void>`.
   - Add `probeHermesGateway(endpoint: string, envPath?: string | null): Promise<HermesGatewayProbe>`.
   - Extend `addAgent` and `updateAgent` signatures with optional `envPath?: string | null` and `apiKey?: string | null`.
   - Update `previewAdapter.ts` to implement `deleteAgent` (respecting core agent protection) and `probeHermesGateway` (returning a clean preview response).
3. **`src/conclave/homelabModel.ts` + `src/conclave/homelabModel.test.ts`:**
   - `HomelabHost = { id: string; label: string; hostUrl: string; envPath: string }`.
   - Default presets seeded in `localStorage` (`desk-homelab-hosts`): `MainRig` (`http://<local-or-vpn-host>:8642`, env `""`) and `OptiPlex` (`http://<peer-host>:8642`, env `"peers/optiplex.env"`).
   - Pure helpers: `buildAgentEndpoint(hostUrl, profile)` (`<base>/v1` when profile blank, `<base>/p/<profile>/v1` when set), `inferHostLabel(endpoint, hosts)`, `findMentionQuery(draft, cursorPos)` (for `@` autocomplete in Conclave rooms), and `parseMessageBlocks(content)` (safe, zero-dependency Markdown block parser for fenced code blocks, bullet lists, bold, and inline code).

## 3. Shared `HermesHomelabPanel` (`Q1=A`, `Q2=A`, `Q4=A`, `Q6=A`, `Q7=A`)

- Rendered in two places:
  1. Inside `ChatRoom.tsx` as a right-anchored `420px` slide-over drawer (`useDismissLayer("manage-agents", DISMISS_PRIORITY.cardDetailPane, ...)`).
  2. Inside `SettingsRoom.tsx` as a `Hermes Homelab` section.
- **Section A — Saved Homelab Hosts:** Cards for `MainRig`, `OptiPlex`, and any user-added host (e.g. `Laptop`), each with `Probe :8642` button (shows live `Online · 14ms · N models` or `Offline · reason`), `Use host` button (prefills Add Agent form with host URL + env file), and delete button for custom hosts. Inline `+ Add Host` form (`Label`, `Host URL` e.g. `http://100.x.x.x:8642`, optional `Env file`).
- **Section B — Desk Agents Roster:** Lists all agents with host badge, `Core` badge for Diablo/Frey/Gabiru, `Edit` button, and `Delete` button (disabled/hidden for Core agents, backed by `ConfirmDialog` for non-core agents).
- **Section C — Add / Edit Agent Form:** `Name`, `Role`, `Profile` (auto-updates `/p/<profile>/v1` when built from host), `Endpoint URL` (must contain `:8642`), `Model`, optional `Env file` (`env_path`), and optional `API Key` (write-only, never echoed back).

## 4. Reconstructed `ChatRoom.tsx` (`Q3=A`, `Q5=A`, `Q8=A`)

- Root: `<section aria-label="Chat" className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background text-xs text-foreground">` (never `<main>`).
- **3-Zone Workspace:**
  1. **Left Rail (`w-60 shrink-0 border-r border-border bg-card/70`):**
     - Header with `Manage Agents` button (opens `420px` `HermesHomelabPanel` slide-over).
     - **Agents** list (shows agent name, role, host badge from `inferHostLabel`).
     - **Conclave Rooms** list + inline `+ New room` creator + delete room (`ConfirmDialog`).
     - **Archives** list (read-only legacy threads).
  2. **Center Thread (`min-w-0 flex-1 flex flex-col overflow-hidden`):**
     - Thread header showing selected agent/room name, host/seat summary, and Inspector toggle button (`PanelRight`).
     - Auto-scrolling message feed with clean user/assistant bubbles, `ChatMessageBody` (fenced code blocks with Copy button, bold, inline code, bullet lists), and a subtle **`+ Card`** button on hover of assistant messages opening a lightweight inline Board + Column picker (`desk.createBoardCard` + `desk.setBoardCardDescription`) with toast confirmation (`useDeskToast`).
     - Live streaming bubble + tool-call activity chips + error/mention alert banners.
     - Composer with interactive **`@mention` popup** in rooms (`findMentionQuery`, `ArrowUp`/`ArrowDown`/`Enter`/`Tab` to insert `@Name`, `Esc` via `useDismissLayer` to close popup), `Send`, `Stop`, `New session`, and `Retry from here`.
  3. **Collapsible Right Inspector (`w-72 shrink-0 border-l border-border bg-card`):**
     - `SessionBadge` (model, turns, prompt/completion tokens).
     - For **Agents**: endpoint, profile, host badge, env file path, quick `Edit in Homelab` button.
     - For **Conclave Rooms**: seat picker (`+ Seat agent`), ordered seat chips with `Up` / `Down` / `Remove` buttons and host tags, plus `@mention` usage hint.

### Explicitly Out of Scope
- Changing `AgentDrawer.tsx` core architecture (it automatically benefits from `listAgents()` reflecting the cleaned-up roster).
- New npm packages (`docs/TYPESCRIPT.md` strictness preserved).
