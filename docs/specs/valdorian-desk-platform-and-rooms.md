# Valdorian Desk — Platform, Room-by-Room Readiness & Hermes/MCP Specification

> **Origin:** Synthesized from completed Wayfinder Map: Valdorian Desk Room-by-Room Readiness & Hermes/MCP Platform (`#18`, tickets `#19`–`#29`).

---

## 1. Fence & Scope

### In Scope
1. **Unified UI/UX Design System & Impeccable Workflow (`#19`)** — Full-app 3-axis `Mode × Paint × Skin` token architecture, CSS consolidation into one Tailwind v4 + shadcn contract, `DESIGN.md`, and `impeccable critique` / `polish` review gate.
2. **Hermes Agent-Everywhere & Embedded Desk MCP Server (`#20`)** — Collapsible right-hand Agent Drawer in every room, scoped `(Room/Item × Agent)` sessions, async streaming + tool-activity pills, Hermes-owned OS execution + session-ID mirroring, and an embedded Streamable HTTP MCP server hosted in `src-tauri/src/`.
3. **Shared Shell Chrome, Universal Context Menu & Global Navigation (`#21`)** — Glossary-aligned sidebar, 3-slot room header bar, modular reorderable bottom Desk Status Bar, shared `DeskContextMenu`, shell-level Toast + Confirm/MCP-Approval modals, and global keyboard shortcuts.
4. **Room Specs (`#22`–`#28`)** — Chat (Conclave), Focus (Vigil), Boards (Strategium), Calendar (Chronarium) & Talk to Diablo, Lyceum (Scriptorium), Library (Athenaeum), and Home (Aegis).
5. **Themes & Warhammer 40K Faction Paints (`#29`)** — Sequenced last (Phase 5) for dedicated visual polish: flagship Adeptus Custodes + all 9 factions in `src/coats.ts` (including Custodes), WCAG AA verified Light/Dark palettes, and monochrome SVG bar/header iconography.

### Explicitly Out of Scope (Deferred / Parked)
- Global `Cmd+K` Command Palette & cross-room search (Boards' room-local `BoardPalette` remains intact until global `Cmd+K` is designed).
- Background desktop notifications, reminder daemon, and system tray.
- Multi-device SQLite sync / backup strategy.
- Automated `docs/store-verbs.md` generation (kept manual per `AGENTS.md`).
- Third-party cloud SaaS integrations (Google Calendar, Notion, Trello, etc.).
- Rebuilding the Rust `core/src/db/` foundation or `DeskClient` adapter seam (existing seams are extended, not replaced; legacy unused `src/lib.rs` commands are not expanded).

### Standing Repo Constraints & Approved Dependency Additions
- **Terminology:** `GLOSSARY.md` and `docs/adr/` win. Phase 1 adds new user-facing nouns (`Command Studio`, `Atelier`, `Monolith`, `Agent Drawer`, `Desk Status Bar`) to `GLOSSARY.md` before rendering them (`PRODUCT.md:57`). The room name remains **`Themes`** (`id: "themes"`, per `GLOSSARY.md:61` and ADR 0007).
- **Store verbs:** Every new `Store` method added to `core/src/db/` MUST be documented in `docs/store-verbs.md` in the same change.
- **Rust:** Idiomatic Rust (`rust-best-practices`), no production `unwrap`/`expect`, no `unsafe` without `SAFETY`.
- **TypeScript / React (`docs/TYPESCRIPT.md`):** Strict mode, no `any`, no overriding `as`, no `!`, no `@ts-ignore`/`@ts-expect-error`. All new `DeskClient` methods (`src/desk/client.ts`) must ship both a `tauriAdapter.ts` implementation and an in-memory `previewAdapter.ts` fallback for browser dev (`bun run dev`).
- **Explicitly Named Package / Crate Additions (permitted per `docs/TYPESCRIPT.md`):**
  - *Rust (`src-tauri/Cargo.toml`):* `axum`, `tokio` (full/net/sync/time), `subtle` (constant-time token compare), `rand` (token generation), `tauri-plugin-dialog`; upgrade `reqwest` to async streaming (`stream` feature) alongside existing config. *(Do **not** add `tauri-plugin-fs` — registered Library file bytes are served exclusively through a Rust Tauri command keyed by `book_id` so canonicalization, allowlist, and size caps cannot be bypassed from JS.)*
  - *Frontend (`package.json`, Phase 3 Library only):* `@tauri-apps/plugin-dialog`, `pdfjs-dist` (bundled local worker), and `epubjs`. Shell Toast and `DeskContextMenu` use existing `radix-ui` primitives (do **not** add `sonner`).
- **Calendar invariant (`PRODUCT.md`, ADR 0011):** Diablo owns the external CalDAV server (user-configured endpoint). Valdorian Desk never writes that server directly; every dispatch to Diablo waits for explicit user confirmation.
- **Faction research waiver (`AGENTS.md`):** Local-only use of faction names, colors, and symbols from research packs (`01`, `02`, `08`–`15`) is permitted; do not edit research packs.

---

## 2. Platform Pillar 1 — UI/UX Design System (`#19`)

### 2.1 Full-App 3-Axis Appearance Architecture (`Mode × Paint × Skin`)
All semantic CSS tokens bind on `<html>` via `html.dark`, `data-paint="<id>"`, and `data-skin="<id>"`, driving **every surface of the entire application** — left navigation sidebar, top room header bar, room canvas, cards/controls, popovers/dialogs, and bottom Desk Status Bar:

1. **Mode (Luminance):** `Light` | `Dark` | `System` via `next-themes` (`html.dark`, `color-scheme`, persisted under `app-theme`).
2. **Paint (Color & Gradient Layer — persisted under `desk-paint` in `localStorage`):**
   - **Quiet / Standard Palettes (plain room names, zero faction coats or emblems):** `neutral` (default), `study` (Study Warm), `midnight` (Midnight Indigo), `emerald` (Emerald Dusk), `amber` (Obsidian Amber). Each provides Light + Dark semantic tokens and subtle gradient washes.
   - **Warhammer 40K Faction Paints (Phase 5):** Flagship `custodes` and the other 8 factions in `src/coats.ts` (9 factions total; enables faction coats + monochrome SVG iconography).
3. **Skin (Structural Look & Feel — persisted under `desk-skin` in `localStorage`):**
   - **`command-studio` (out-of-the-box default):** Clean modern minimal workspace, `12px–14px` translucent elevated surfaces, ambient radial gradient glow, tight geometric sans density.
   - **`atelier`:** Warm editorial sheet, IBM Plex Serif display headings, crisp `1px` hairline borders, `3px` corners, flat sheet hierarchy.
   - **`monolith`:** Zero-radius architectural workbench, full-bleed hairline grid dividers, monospace micro-labels, high-contrast hover inversion.
- **Mix-and-Match:** `Paint` and `Skin` are **freely mix-and-matchable** (any Paint works on any Skin; optional suggested pairing shown in `Themes`).
- **Core Semantic Token Contract (defined in `src/styles/globals.css`):**
  `--desk-bg`, `--desk-surface`, `--desk-surface-2`, `--desk-ink`, `--desk-ink-soft`, `--desk-border`, `--desk-accent`, `--desk-accent-soft`, `--desk-accent-ink`, `--desk-gradient`, `--desk-radius`, `--desk-font-display`, `--desk-font-ui`, `--desk-font-mono`, mapped directly onto shadcn (`--background`, `--foreground`, `--card`, `--border`, `--primary`, `--sidebar`, `--sidebar-border`, `--sidebar-accent`) and legacy aliases (`--room`, `--paper`, `--ink`, `--ink-soft`, `--line`, `--mark`).
- **Primary-source prototype reference:** `forgejo/prototype/design-system-19` (`1e0ca1a`).

### 2.2 CSS Consolidation, `LookProvider` & Impeccable Gate
- Collapse `src/styles/globals.css`, `src/shell.css`, and `src/App.css` into **one Tailwind v4 + shadcn semantic token contract** (`src/styles/globals.css`) backed by shadcn primitives in `src/components/ui/`.
- Decouple `src/look.tsx` (`LookProvider`) into `{ paint, skin, setPaint, setSkin }` persisted in `localStorage` (`isQuietPaint(paint)` returns true for all 5 Quiet/Standard Palettes; legacy `"quiet"` or unknown values fall back to `"neutral"`) and reflected onto `<html>` before first paint (via `index.html` boot script). Update `src/seam.test.ts` in Phase 1 to assert against the unified `src/styles/globals.css` token contract rather than removed `src/shell.css` selectors.
- Write `DESIGN.md` in Phase 1; run `impeccable critique` and `impeccable polish` as the standard UI quality gate before shipping each phase.

---

## 3. Platform Pillar 2 — Hermes Agent-Everywhere & Desk MCP (`#20`)

### 3.1 Unified Right-Hand Agent Drawer & Async Streaming
- Available in **every room** via the top room header bar toggle or `Ctrl/Cmd+J`.
- Lets the user summon any configured Hermes agent (`Diablo`, `Frey`, `Gabiru`, or custom agents) and **automatically attaches the current room's live context** (active Board/Card, Focus sheet, Lyceum draft, Library book metadata/selection, or Calendar span) as read-only system context.
- **Agent Seeding:** Ensure `Diablo` (OptiPlex `peers/optiplex.env`) and `Frey` (MainRig default profile `frey`, `profiles/frey/.env`, editable in Manage Agents) are seeded as first-class rows in `agents` (`core/src/db/schema.rs` migration) alongside `Gabiru` (`Code`) and existing rows, replacing the hardcoded `AgentSummary { id: 0 }` fallback in `hermes.rs` and updating `discover_missing_models` to honor `agent.env_path`. Core seeded agents (`Diablo`, `Frey`, `Gabiru`) are protected from deletion.
- **Async Streaming, Tool-Activity Pills & Cancellation:**
  - Refactor `src-tauri/src/hermes.rs` from `reqwest::blocking::Client` to async `reqwest::Client` (15s connect timeout, 60s idle-chunk timeout).
  - Send `"stream": true` to `/v1/chat/completions`, parsing OpenAI-compatible SSE (`choices[0].delta.content`, `choices[0].delta.tool_calls`, final `usage`), streaming chunks to the frontend via Tauri `Channel` (or `desk://agent-stream`), and rendering live tool-activity pills (e.g., *"Calling `add_board_card`…"*). Fall back automatically to `"stream": false` if the gateway returns non-SSE JSON.
  - Each in-flight turn registers a `tokio::sync::watch` cancellation handle. Clicking **Stop / Cancel** aborts the HTTP stream immediately and persists any partial assistant text marked `[stopped]` so local history stays honest.

### 3.2 Scoped Threads, Session Isolation & Hermes Mirroring
- **SQLite Thread Separation (Reusing Existing Seams):**
  - **1-on-1 Direct Chat:** Reuse existing `agent_messages` (plus session/token metadata on `agents` / `direct_sessions`) and expose existing `src-tauri/src/lib.rs` commands (`list_agents`, `add_agent`, `update_agent`, `agent_thread`, `agent_chat`) through `DeskClient`.
  - **Multi-Agent Conclave Rooms:** Reuse existing `rooms`, `room_agents`, and `room_messages` (shared chronological log with `speaker`), adding `position`, `hermes_session_id`, and token counters per `(room_id, agent_id)` on `room_agents` and exposing existing `list_rooms`, `create_room`, `room_agent_ids`, `add_room_agent`, `remove_room_agent`, `room_thread`, `room_say` through `DeskClient`.
  - **In-Room Agent Drawer (`scoped_threads` + `scoped_messages`):** Persist one single-agent drawer thread per `(scope_type, scope_id, agent_id)` where `scope_type` ∈ `card | board | focus | draft | book | calendar | home` and `scope_id` is the item ID or `"global"`, storing `hermes_session_id`, `model`, `prompt_tokens`, `completion_tokens`, and `updated_at`. Migrate existing `card_diablo_lines` into `scope_type = "card"` and update `confirm_diablo_card` / `reply_diablo_card` to read/write the unified table; preserve legacy `chat_threads` read-only as archived history.
- **Session Isolation:** Pass `hermes_session_id` via `X-Hermes-Session-Id` header on `/v1/chat/completions` (gracefully falling back to Desk-side turn history until Hermes `:8642` supports per-request session routing), and send `/new session` + rotate `hermes_session_id` when the user clicks **New Session**.
- **Visible Session Badge:** Displays active agent, model, turn count, and cumulative token usage (hidden gracefully when Hermes omits `usage`).
- **Separation of Powers & Mirroring:** **Hermes** owns OS/computer execution; **Desk MCP** owns structured SQLite access. When Hermes port `8642` exposes session listing/history endpoints, Desk binds threads by `hermes_session_id` to mirror CLI/Desktop turns while keeping SQLite as the local cache.

### 3.3 Embedded Local Desk MCP Server (Hosted in `src-tauri/src/mcp.rs`)
- **Hosting & Concurrency:** Embedded **Streamable HTTP MCP server** (`/mcp` endpoint, MCP `2025-03-26` Streamable HTTP) hosted in `src-tauri/src/mcp.rs` on Tokio (`axum`), sharing `HostState` strictly via `tauri::async_runtime::spawn_blocking` around `Mutex<focus_core::Store>` (never holding `std::sync::Mutex` across `.await`).
- **Port, Bind Address & Security:**
  - Persist MCP `port` (default `14210`) and opt-in `netbird_bind_ip` in SQLite (`desk_settings` table) so Rust `setup()` reads them before WebView mounts (surface a non-blocking Toast if `EADDRINUSE`).
  - **Opt-in NetBird Bind:** Settings allows entering/selecting a NetBird RFC 6598 CGNAT IP (CGNAT range only — never `0.0.0.0` or arbitrary LAN IPs) to bind **alongside** `127.0.0.1:<port>` so local clients continue working while remote NetBird gateways connect (restarts listener cleanly on change).
  - **Mandatory Bearer Auth:** If `~/.config/valdorian-desk/mcp-token` does not exist on first boot, auto-generate 32 random bytes encoded as **64-char lowercase hex** with `0600` permissions. If the file exists but is empty, unreadable, or invalid hex (or creation fails), **fail closed** and refuse to start the MCP listener. Verify every request with constant-time `subtle::ConstantTimeEq`.
  - **DNS-Rebinding & Body Guard:** Parse `Origin` as a strict URL and reject any request whose `Origin` host is not `127.0.0.1` or `tauri://localhost` (requests with no `Origin` header from CLI/Hermes are allowed); cap request bodies at `1 MiB`.
- **Live UI Refresh & Dirty-Edit Conflict Guard:**
  - Every mutating MCP call emits `desk://store-changed` with payload `{ domain, action, ids, updated_at }`.
  - Open rooms coalesce bursts (`150ms`). If the user has unsaved local edits on the exact same `id` (e.g., Lyceum 400ms debounce or Boards inline editor), do **not** overwrite the active editor — show a non-blocking conflict banner (*"Updated by agent — Reload or Keep my edits"*).
- **Tiered Read/Write Guardrails & Confirm-Gate Lifecycle:**
  - **Reads (autonomous):** All `list_*` / read verbs across Boards, Cards, Focus, Calendar, Lyceum, Library (metadata/notes/highlights only — **never** arbitrary filesystem reads), Agents, and Rooms, plus `get_proposal_status(proposal_id)`.
  - **Safe reversible local writes (autonomous + audit-logged):** `add_board_card`, `update_board_card`, `move_board_card`, `place_board_card`, `set_board_card_*`, `archive_board_card`, `restore_board_card`, `add_calendar_event`, `update_calendar_event`, Focus line/sitting writes, Lyceum draft create/save, Library note/highlight create/edit.
  - **Confirm-Gated Destructive & External Diablo Writes:** `delete_board`, `delete_board_group`, `delete_column`, `delete_board_card` (pre-validates ADR 0008 archived state before proposing), `delete_calendar_event`, `delete_draft`, `delete_book`, `delete_book_note`, `delete_book_highlight`, `delete_room`, `delete_agent` (rejecting protected seeded agents), and `dispatch_diablo_calendar` (confirm-gated per ADR 0011).
  - **Non-Blocking Proposal Protocol:** A confirm-gated MCP tool validates preconditions, stores a pending proposal in `HostState` (10-minute TTL + target `updated_at` version check to prevent TOCTOU), emits `desk://mcp-approval-requested` to open the shell Confirm/MCP-Approval modal, and returns `{ status: "pending_approval", proposal_id, summary }` immediately (no blocking HTTP hang). When the user clicks **Approve**, Rust re-checks preconditions/version, executes the mutation atomically, marks the proposal `approved`, and emits `desk://store-changed`. On **Deny** or TTL expiry, the proposal transitions to `denied` / `expired`. Agents can inspect outcomes via `get_proposal_status(proposal_id)`.

---

## 4. Platform Pillar 3 — Shared Shell Chrome & Global Navigation (`#21`)

- **Sidebar:** Strictly follows `GLOSSARY.md` in fixed order: **1. Home, 2. Focus, 3. Boards, 4. Calendar, 5. Library, 6. Lyceum, 7. Chat** — removing `"Reader"` / `"Writer"` overrides — and swaps to active faction **coats** when a 40K Paint is active. **Themes**, **Settings**, and **Mode toggle** stay pinned in the footer.
- **Canonical Lyceum Route:** `/lyceum` is canonical (`App.tsx` mounts `/lyceum` and redirects `/writing-desk` → `/lyceum`; internal room `id` stays `"writing-desk"` per `GLOSSARY.md`).
- **3-Slot Room Header Bar (`.shell-head`):**
  - *Left:* Room title (+ monochrome faction emblem when a 40K Paint is active) + optional sub-pane toggle.
  - *Center/Right:* Room-specific primary toolbar actions.
  - *Far Right:* Global **Agent Drawer** toggle.
- **Bottom Desk Status Bar:** Replaces the `MusicBar` stub with a compact, full-app status bar hosting **reorderable, clickable widgets/dockets** (order persisted in `localStorage`):
  - Hermes connection status (popover: gateway status & quick jump to Chat)
  - Desk MCP server status (popover: bind address, active proposals count, Settings jump)
  - Active Focus timer (shown when running; popover: pause/reset or jump to Focus)
  - Due-reminder counter (Shell-level 60s poll of `dueBoardCards`; popover: list due cards & dismiss/open)
  - Optional ambient/music widget slot (hidden by default until a real audio backend is wired)
- **Universal Context Menu (`DeskContextMenu`):** Shared Radix/shadcn primitive (`src/components/ui/context-menu.tsx`) replacing `BoardPaneMenu` and used across Boards (boards/groups: `Open, Rename, Cut, Copy, Paste, Delete`; cards: `Open, Duplicate, Ask Agent, Archive/Delete`), Focus lines (`Graduate to Board, Ask Agent, Delete`), Library (`Open, Edit, Send to Lyceum, Create Board Card, Delete`), Lyceum drafts (`Open, Rename, Export .md, Push to Board, Ask Agent, Delete`), and Chat (`Rename, New Session, Delete`).
- **Shell-Level Modals & Toasts:** Upgrade existing `src/ConfirmDialog.tsx` into the shell's shared Confirm + MCP-Approval modal (also handling `SettingsRoom` confirmation), and replace per-room `.toaster` divs with one Radix-based shell Toast stack (no external `sonner` dependency).
- **Global Keyboard Shortcuts** (suppressed inside `<input>`, `<textarea>`, `<select>`, `[contenteditable]`, and while a blocking modal is open, except `Esc`):
  - `Ctrl/Cmd+1–7`: Jump to sidebar rooms `1=Home, 2=Focus, 3=Boards, 4=Calendar, 5=Library, 6=Lyceum, 7=Chat`
  - `Ctrl/Cmd+B`: Toggle collapsible sidebar (replacing `sidebar.tsx`'s unguarded listener)
  - `Ctrl/Cmd+J`: Toggle Agent Drawer
  - `Ctrl/Cmd+,`: Open Settings
  - `Esc`: Deterministic close stack via a shared Shell dismiss-stack hook (preventing double-handling with `BoardsRoom`) — **Blocking Modal > `DeskContextMenu` > `BoardPalette` / `ShortcutOverlay` (`?`) > Agent Drawer > Card Detail Pane**

---

## 5. Room Specifications (`#22`–`#28`)

### 5.1 Chat — Conclave (`#22`)
- Retire `send_chat` stand-in stub completely (archive existing `chat_threads` as read-only history).
- Left rail splits into **Agents** (1-on-1 direct threads) and **Rooms** (multi-agent Conclave rooms). Add `position INTEGER NOT NULL DEFAULT 0` to `room_agents` (`ORDER BY position, agent_id`) so seating order is persistent and reorderable, plus `rename_room` / `delete_room` / `delete_agent` store verbs.
- **Multi-Agent Turn-Taking:**
  - `@mention` parsing: case-insensitive word-boundary match on agent profile or quoted name, ignoring code blocks and email addresses (`a@b.com`). Mentioning an unknown/unseated agent shows an inline error hint (never silently broadcasts).
  - Unmentioned messages run seated agents **sequentially** in `position` order, passing the room's recent history **including prior agents' replies** into each turn, with **Stop** to halt mid-chain. If an agent fails mid-chain, halt cleanly with a **Retry from here** button; disable new room sends while a chain is in flight.
- Full `#20` streaming, tool-activity pills, session/token badge, `/new session`, plus an in-Chat **Manage Agents** modal (name, role, Hermes profile/host URL validated for `:8642`, auto-discovered model, online/offline indicator).

### 5.2 Focus — Vigil (`#23`)
- Migrate Focus lines and sitting notes out of `localStorage` into SQLite (`focus_lines`, `focus_sittings` with nullable `pinned_card_id` FK `ON DELETE SET NULL`), updating `docs/store-verbs.md` and exposing Focus verbs via Desk MCP.
- **Idempotent Migration:** Run once at **Shell boot** when backed by the real Tauri store (never written by `previewAdapter.ts`), guarded by `focus_migrated_v1` in `localStorage`, merging any existing local lines into SQLite without overwriting MCP-created rows.
- **Untimed Default + Shell-Level Timer:** Untimed by default; optional quiet countdown timer (`25 / 50 / Custom`) lives in a Shell-level context (persisting target end-timestamp across reloads), mirrors into the bottom Desk Status Bar, and fires an in-app Toast + Status Bar pulse at `00:00`.
- **Bidirectional Boards Link:** Pin one live Boards card onto the top of the Focus sheet (gracefully clears if archived/deleted; one-click Complete / Open in Boards). Graduating a Focus line opens a compact **Board + Column picker**, creates the card, and marks the Focus line done.

### 5.3 Boards — Strategium (`#24`)
- Fold toolbar controls (compact search/filter, **Sort**, New Column, **Archive toggle** per ADR 0008 — not "Trash") into the `#21` 3-slot room header bar. Keep room-local `BoardPalette` (`Ctrl/Cmd+K`) intact until global `Cmd+K` lands.
- Keep card faces minimal and scannable (title, priority/due pill, assignee dot, repeat indicator); make assignee swimlanes a toggle.
- Replace preview/edit mode toggle with one **inline-editable card detail side-pane** preserving all fields: Title, Description, **Priority (`1–99`)**, Simple/Advanced, Date/Time/Cadence/Reminder, Assignee, Diablo Queue toggle, and Append-only History.
- Route card-level agent help through the unified `#20` **Agent Drawer** pre-attached to `scope_type="card"` (retiring the duplicate embedded `card-diablo` box while preserving `confirm_diablo_card` confirmation flow).

### 5.4 Calendar — Chronarium & Talk to Diablo (`#25`)
- Show `#20` Session/token badge on Talk to Diablo + **opt-in daily auto-reset boundary** (default: manual `/new session`). When enabled, evaluates lazily at local midnight on next Calendar open or message send (inserts a read-only day divider and sends `/new session` when online; queues retry if offline).
- **Manual Calendar Sync Controls (ADR 0011 compliant):**
  - Toggle: **"Prompt to queue for Diablo on date change"** (persisted in `localStorage`; ON = saving a date on an Advanced card offers a *"Queue for Diablo?"* prompt; OFF = manual queuing only — never auto-writes to Diablo's server).
  - Action: **"Sync queued cards with Diablo"** opens one confirmation modal listing all queued cards before sequentially dispatching `confirm_diablo_card` via Hermes (reporting any per-card failure cleanly).
- Render Calendar notes/tasks alongside dated **Advanced** board cards across Month, Week, and Day spans with distinct subtle edge markers and click-through to Boards (completed dated cards shown dimmed/struck-through; Simple cards never appear).

### 5.5 Lyceum — Scriptorium (`#26`)
- Upgrade from single `latest_draft` to a **multi-draft SQLite library** (`drafts` with `id, title, body, folder, tags_json, updated_at`, full CRUD + search in `core/src/db/` + `docs/store-verbs.md` + Desk MCP). Flat folder name + comma/tag array.
- Provide **Markdown live split-view / preview toggle** (`src/markdown.tsx`) and one-click `.md` file export (via `tauri-plugin-dialog` save picker / browser download in preview mode).
- Replace hardcoded first-board push with an explicit **Target Board + Column picker** (`push_draft_to_board(draft_id, board_id, column_id)` copying draft title and optional body excerpt into card description).
- Remove the hardcoded `STAND_IN` chat in `Writer.tsx` and use the unified `#20` **Agent Drawer** (auto-attaching the active draft).

### 5.6 Library — Athenaeum (`#27`)
- Support **local PDF (`.pdf`), EPUB (`.epub`), and Markdown (`.md`)** files right in v1 (stored as canonical local path references in SQLite — never duplicating binaries), alongside web article URLs and manual books.
- **Local File Rendering & Security Guardrails:**
  - Files may **only** be registered via the native OS file picker (`tauri-plugin-dialog`) — **never** by arbitrary path from Desk MCP or remote agents.
  - Validate canonical path, extension allowlist (`.pdf`, `.epub`, `.md`), reject symlinks outside the chosen file, cap file reads at `100 MiB`, and show a clean *"File moved or missing — Relocate"* action if a file disappears.
  - Render `.md` with existing `src/markdown.tsx`, `.pdf` with `pdfjs-dist` (bundled local worker; update `tauri.conf.json` CSP with `worker-src 'self' blob:`), and `.epub` with `epubjs` reading bytes exclusively via a custom Rust Tauri command keyed by `book_id` (update CSP with `frame-src 'self' blob:; font-src 'self' data: blob:`). Web URLs continue opening via `tauri-plugin-opener` or sanitized reader view.
- Add full **edit, delete, and search** across books, notes, and highlights (`docs/store-verbs.md` + Desk MCP), plus one-click **"Send to Lyceum"** and **"Create Board Card"** via `DeskContextMenu`.

### 5.7 Home — Aegis (`#28`)
- Calm 3-block daily launchpad styled by the active `#19` Skin (replacing legacy `BoardJump`):
  1. **Focus Strip:** Pinned live Board card + top 3 open Focus lines (`#23`), one-click enter Focus or jump to card.
  2. **Live Room Doors (4 doors — Calendar lives in Block 3, no duplicate):**
     - **Boards:** `<N> open cards`
     - **Library:** `<N> books`
     - **Lyceum:** `<N> drafts` (or latest draft title)
     - **Chat:** `<N> agents online`
  3. **Today's Calendar & Due Reminders:** Today's events + due board cards, clickable to Calendar or Boards.
- **Quick-Capture / Ask Hermes Bar:** One input bar with a compact target selector pill (**Focus** *(default)* | **Board** *(opens inline board/column picker)* | **Ask Hermes** *(opens Agent Drawer with prompt)*).

---

## 6. Themes & Warhammer 40K Faction Paints (`#29` — Phase 5)

- Full **`Mode × Paint × Skin` Themes room** with the 5 Quiet Standard Palettes, **Adeptus Custodes as flagship 40K Paint** (Retributor Gold, Parchment/Obsidian, Mephiston Crimson, Custodes coats, Spear & Eagle emblems), and **all 9 factions from `src/coats.ts`** (Custodes, Iron Hands, Necrons, Aeldari, Drukhari, Black Templars, World Eaters, Adeptus Mechanicus, Dark Mechanicum).
- Every Paint verified for **WCAG AA contrast** in both Light and Dark modes.
- Author crisp `--mark`-tinted monochrome SVG emblems in `src/emblems.tsx` for the remaining 8 factions alongside Custodes' `Spear` & `Eagle`. Iconography renders strictly inside the sidebar badge, room header bar, Focus plate, and bottom Desk Status Bar — zero background watermarks behind body text, and completely off in Quiet mode.

---

## 7. Phased Implementation Plan & Verification Surface

Implementation proceeds in **5 vertical phases** (each passing `cargo test`, `bun test`, `tsc && vite build`, and `impeccable critique`/`polish` before merge):

1. **Phase 1 — Foundation (`#19` + `#21`):** Unified `src/styles/globals.css` token contract (`Mode × Paint × Skin` with 5 Quiet Standard Palettes + 3 Skins), `LookProvider` persistence + `src/seam.test.ts` migration, `GLOSSARY.md` + `DESIGN.md`, glossary-aligned sidebar + `/lyceum` route, 3-slot room header, modular Desk Status Bar, `DeskContextMenu`, upgraded `ConfirmDialog` + Radix Toast, global shortcuts.
2. **Phase 2 — Hermes & MCP Platform (`#20` + `#22`):** `src-tauri/src/mcp.rs` Streamable HTTP MCP server (bearer auth, opt-in NetBird bind, `Origin` check, `desk://store-changed` + conflict banner, non-blocking confirm-gate proposals), async streaming `hermes.rs` + `Diablo`/`Frey` seed rows + `scoped_threads`, unified Agent Drawer, and live Chat (Conclave) with `room_agents.position`.
3. **Phase 3 — Core Daily Rooms (`#23` + `#25` + `#26` + `#27`):** SQLite Focus (+ Shell timer + Boards link), Calendar Diablo session/sync polish, multi-draft Lyceum (+ Board/Column picker), and Library with local PDF/EPUB/Markdown (`tauri-plugin-dialog`, `tauri-plugin-fs`, `pdfjs-dist`, `epubjs`, CSP + path security) + CRUD/search/export.
4. **Phase 4 — Hero Surfaces (`#24` + `#28`):** Un-Frankenstein Boards polish + Home (Aegis) live dashboard & Quick-Capture/Ask Hermes bar.
5. **Phase 5 — Warhammer 40K Faction Paints (`#29`):** Dedicated visual craft pass for flagship Adeptus Custodes + the other 8 factions in `src/coats.ts` (9 total), monochrome SVG bar/header iconography (`src/emblems.tsx`), and WCAG AA contrast verification.

### Verification & Testing Contract
- **Rust (`cargo test`):** Unit + integration tests for every new SQLite migration/verb, MCP tool dispatch, bearer auth + fail-closed + `Origin` check, non-blocking confirm-gate proposal TTL/TOCTOU, `desk://store-changed` emission, async streaming cancellation, and local file path canonicalization/allowlist.
- **Frontend (`bun test` + `bun run build`):** `DeskClient` + `previewAdapter.ts` parity tests, `src/seam.test.ts`, keyboard shortcut suppression & `Esc` stack, multi-agent `@mention`/sequential routing, dirty-edit conflict banner, and idempotent `localStorage` → SQLite Focus migration.
- **Visual Gate:** `impeccable critique` + `impeccable polish` across Light & Dark modes on all 3 Skins before shipping each phase.
