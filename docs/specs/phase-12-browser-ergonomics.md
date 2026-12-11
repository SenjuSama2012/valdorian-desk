# Phase 12 — Hyprland Docked Browser, Sync Forward-Compatibility, Persistent Room State & Daily-Driver Ergonomics

**Status:** Goldfish-Verified Spec (Round 2 PASS — 0 Blockers, 0 Majors)  
**Target Version:** `v0.8.0`  
**Tracking Cards / Issues:** Local Desk Cards `#176`, `#177`, `#180`, `#181`, `#182`, `#183`, `#184`, `#185`, `#186`, `#16`, `#20`, `#48`, `#94`, `#95`, `#120`, `#140`, plus Forgejo `#79` (`review-followup`) and already-committed `3b5c2e9` (Update Modal portal fix).

---

## 1. Fence (In Scope vs. Out of Scope)

### In Scope
1. **Track A — Hyprland / Linux Docked Browser Reliability (`#176`) & Permanent Linux/Hyprland Contract:**
   - Self-calibrating viewport-to-container dock bounds (`src/components/EmbeddedWebviewDock.tsx` → `src-tauri/src/docked_webview.rs`) so GTK3 integer scaling aligns pixel-exact on Wayland fractional scales (`1.25x`, `1.5x`, etc.) and any zoom level.
   - Automatic `WEBKIT_DISABLE_DMABUF_RENDERER=1` on Linux when an NVIDIA driver is present (`/dev/nvidiactl` or `/sys/module/nvidia`) and the user has not explicitly set the env var (`src-tauri/src/main.rs`).
   - Shared Linux `connect_web_process_terminated` crash-recovery handler (logging `"ERROR"` to `DiagnosticsLog` + 3-second-throttled `wv.reload()`) attached to `main` (`src-tauri/src/lib.rs`) AND every docked child webview (`tauri::Webview`) and companion window (`tauri::WebviewWindow`) in `src-tauri/src/docked_webview.rs`.
   - Permanent Linux/Hyprland/NVIDIA WebKitGTK development contract in `AGENTS.md`.

2. **Track B — Sync Forward-Compatibility (`sync-server` + `sync_engine` + `SyncWidget`):**
   - Replace hardcoded `ALLOWED_ENTITY_TYPES` in `sync-server/src/sync.rs` with strict **Opaque Sync Envelope** syntax validation (`^[a-z][a-z0-9_]{0,63}$`, non-empty, `<= 64` bytes), preserving all existing op (`upsert` | `tombstone`), AEAD/nonce/ciphertext size, auth, and rate-limit checks.
   - Add optional backward-compatible `"accepts_opaque_entity_types": true` to `HealthResp` in `sync-server/src/auth/mod.rs` (`GET /health`).
   - Teach `src-tauri/src/sync_engine.rs` (`HttpSyncServerAdapter` + `sync_now`) to stream-read up to `4 KiB` of non-2xx push bodies, classify errors without leaking raw server text or sentinel strings, partition failed batches by `entity_type` (immediately quarantining single-type rejections without redundant re-POST), hold back only rejected `entity_type`(s) safely in `sync_outbox` via `Store::list_outbox_batch_excluding`, drain all legal rows with a strict forward-progress loop guard, and report plain-language status messages (`held_entity_types`, `held_notice`, and friendly network/protocol errors) in `SyncStatusDto` (snake_case), `src/components/status-bar/SyncWidget.tsx`, and `src/settings/AccountSecuritySection.tsx`.
   - Permanent Sync Server opaque-envelope rule in `AGENTS.md`.

3. **Track C — Persistent Room UI State (`#185`) & Boards / Chat Morning Fixes & Features (`#177`, `#180`, `#181`, `#182`, `#183`, `#184`, `#186`, `#16`, `#20`, Forgejo `#79`):**
   - Versioned `localStorage` state helper `src/desk/roomUiState.ts` (`valdorian:room-ui-state:v1`) with prototype-pollution-safe deserialization and bounded entry counts (`<= 256`), persisting: collapsed board groups, per-column sort modes (`#20`), collapsible Assignee Picker categories (`#183`/`#184`), Chat sidebar collapsed Host/Node groups & Agent sort order (`#181`), and Recently Touched Card IDs (`#16`, IDs only — titles resolved live from unlocked store).
   - Rust Store verb `Store::move_board_card_to_board` (`core/src/db/cards.rs`, `docs/store-verbs.md`), Tauri IPC command `move_board_card_to_board`, Desk MCP tool `move_board_card_to_board`, and "Transfer to Board" control in `src/boards/BoardsRoom.tsx` (`#177`).
   - **Edit Columns & Insert Template Modal** (`src/boards/EditColumnsModal.tsx`, `#180`) on existing boards with a **live mini-board preview strip** supporting both **`←` / `→` reorder arrows** and **drag-to-reorder** directly in the preview, non-destructive Append/Merge template insertion, and safe non-empty column deletion (counting & moving open + archived cards via `moveBoardCard` backed by existing `Store::move_board_card`, preserving all 1–5 co-assignees, in strict create→move→delete→rename/reorder order).
   - **Organize Agents in Chat Pane** (`src/ChatRoom.tsx`, `#181`): collapsible Host/Node groups (`MainRig`, `Optiplex`, `Laptop`, `Local`, etc.), top search filter, persisted **Agent Sort** (`Last Chat`, `Active / Approval First`, `A → Z`, `Z → A`), and preserved active/approval status dots.
   - **Card Type Switch & Adaptive Description Box** (`src/BoardKeys.tsx`, `src/boards/BoardsRoom.tsx`, `src/BoardPane.tsx`, `#182`, `#186`): never clobber user-edited text when switching Plain / Bug / Feature; update ghost placeholder per type; tighten starter template blank lines to at most 1 blank line; reusable `src/components/AutoGrowTextarea.tsx` (full-width, auto-growing up to `40vh` with smooth internal scroll).
   - **Collapsible Assignee Picker Subcategories** (`src/boards/AssigneePicker.tsx`, `#183`, `#184`): collapsible `Agents` and `People & Roles` subcategories persisted in `roomUiState.ts`.
   - **Forgejo `#79` (`review-followup`)**: fail-closed `McpTrustStore::open` (`src-tauri/src/mcp/trust.rs`) so only `ErrorKind::NotFound` defaults to `McpTrustTier::Standard` while every symlink/IO/size/UTF-8/JSON failure degrades to `McpTrustTier::ReadOnly` + `agent_tokens: vec![]` + `DiagnosticsLog` `WARN`; `sanitizeDiagnosticsText` on toast errors in `src/library/AdlerStudyRail.tsx` & `src/library/AthenaeumHall.tsx`; inline 2-step confirms on MCP token revoke (`src/settings/McpSection.tsx`) & custom Agent Playbook delete (`src/conclave/ConclaveCouncil.tsx`); and replace listed widening `as` casts in `AdlerStudyRail.tsx`, `MasteryDrillModal.tsx`, and `McpSection.tsx`.

4. **Track D — Tier C Daily-Driver Power-Ups (`#94`, `#95`, `#120`, `#48`, `#140`):**
   - **Home Smart "Next Up" Countdown Banner (`src/Home.tsx`, `#95`):** Shows the single next timed Calendar event or dated Board card within the next 120 minutes with a live `"in Xm"` countdown pill (auto-updates every 30s, hidden when nothing is imminent).
   - **Home Pinned Scratchpad Tile (`src/Home.tsx`, `#94`):** Auto-saving `localStorage` scratchpad (`valdorian:home-scratchpad:v1`, capped at `<= 16 KiB`, cleared on Sign Out, not auto-cleared on Lock) with 1-click **Clear**, **Promote to Board Card**, and **Promote to Lyceum Draft** (`desk.saveDraft(null, title, body)`).
   - **Focus Per-Task Sitting Estimates & Direct Play (`src/FocusRoom.tsx`, `#120`):** Optional sitting estimate badge (`—` → `1×` → `2×` → `3×` → `4×` 25m) keyed by `String(line.id)` in `valdorian:focus-estimates:v1` + 1-click Play button on each Focus row to start/link a Focus timer (updating the linked task label if already running, or starting a fresh sitting if idle).
   - **Calendar Natural-Language Quick-Add (`src/Calendar.tsx`, `#48`):** Fix `WEEKDAY_INDEX` prototype lookup in `src/desk/quickCapture.ts` (`Object.hasOwn` / `Map`) and reuse `parseQuickCapture` inside Calendar's quick-add input so `"Proxmox backup Fri 14:00"` or `"Call Mom tomorrow 5pm"` schedules directly with live parsed preview chip.
   - **Lyceum Writing Session Goals & Pace Meter (`src/lyceum/LyceumEditorPanes.tsx`, `#140`):** Optional per-draft word target keyed strictly by opaque `draftId` (or relative vault note key — never absolute OS paths) in `valdorian:lyceum-word-goals:v1`, with progress bar and live `wpm` pace (`(currentWords - sessionStartWords) / elapsedMinutes`, shown once `elapsed >= 30s` and delta `> 0`).

### Out of Scope
- No SQLite schema version bump (`v27` remains current; zero new synced tables).
- Do **not** rebuild the user's self-hosted LXC `valdorian-sync` container as part of this PR — the Desk client must survive the untouched `0.2.3` server first.
- No new npm packages (strictly existing `docs/TYPESCRIPT.md` stack) and no new Rust crates.
- No CalDAV, Knowledge Graph, EPUB inline DOM highlights, or `.vdesk` encrypted backup (deferred to Phase 13).

---

## 2. Track A — Hyprland / Linux Docked Browser Reliability (`#176`)

### 2.1 Self-Calibrating Viewport-to-Container Dock Bounds
- **Root Cause:** On Linux GTK3/Wayland (`tauri 2.13`, `wry 0.58`, `tao 0.38`), `"main"` fills 100% of `GtkFixed` via `.auto_resize()`, while GTK3 reports an integer `scale_factor`. Under Hyprland fractional scaling (e.g. `1.25x`), WebKitGTK lays out CSS at `1.25x`, so `window.innerWidth == 0.8 * W_gtk`. Passing `getBoundingClientRect()` directly as `LogicalPosition` / `LogicalSize` yields a `0.8x` up-left shift and shrink.
- **Frontend Contract (`src/components/EmbeddedWebviewDock.tsx`, `src/desk/client.ts`, `src/desk/tauriAdapter.ts`, `src/desk/previewAdapter.ts`):**
  - Extend `DockRect` in `EmbeddedWebviewDock.tsx` with `viewportWidth: number` and `viewportHeight: number` populated from `window.innerWidth` and `window.innerHeight` inside `getRect()`.
  - Add **optional trailing parameters** `viewportWidth?: number, viewportHeight?: number` to `researchBrowserOpen`, `researchBrowserBounds`, `calibreBrowserOpen`, and `calibreBrowserBounds` on `DeskHost`, `tauriAdapter.ts`, and `previewAdapter.ts` (preserving 100% backward compatibility with existing single-arg tests in `previewAdapter.test.ts`).
- **Rust IPC & Calibration (`src-tauri/src/commands/lyceum.rs`, `src-tauri/src/commands/library.rs`, `src-tauri/src/research_browser.rs`, `src-tauri/src/calibre_browser.rs`, `src-tauri/src/docked_webview.rs`):**
  - Add optional `viewport_width: Option<f64>` and `viewport_height: Option<f64>` parameters to the 4 Tauri commands.
  - Add pure helper `calibrate_bounds(bounds: Bounds, container: Option<(f64, f64)>, viewport: Option<(f64, f64)>) -> Bounds`:
    - If `container = Some((cw, ch))` and `viewport = Some((vw, vh))` with all four finite and `> 10.0`:
      - `sx = (cw / vw).clamp(0.25, 4.0)`, `sy = (ch / vh).clamp(0.25, 4.0)`.
      - Return `Bounds { x: bounds.x * sx, y: bounds.y * sy, width: bounds.width * sx, height: bounds.height * sy }`.
    - Otherwise return `bounds` unchanged.
  - Add `scale_bounds_to_main_container(app: &AppHandle, bounds: Bounds, viewport: Option<(f64, f64)>) -> Bounds`:
    - Reads `app.get_webview("main")?.bounds()` and `app.get_window("main")?.scale_factor().unwrap_or(1.0)`, converts `bounds.size.to_logical::<f64>(scale_factor)` to `(cw, ch)`, and calls `calibrate_bounds`.
  - Apply `scale_bounds_to_main_container` before `normalize_bounds` / `bounds_to_rect` in both `docked_webview::open` (existing child + `add_child`) and `docked_webview::set_bounds`.
  - **Unit Tests:** Verify `calibrate_bounds` at `1.0x` (no-op), `1.25x` (`cw = 1920, vw = 1536` → scales by `1.25`), `1.5x`, invalid/NaN/zero viewport (fallback to identity), and extreme clamp bounds (`0.25..=4.0`).

### 2.2 Linux NVIDIA DMA-BUF Crash Mitigation (`src-tauri/src/main.rs`)
- Add constant `DMABUF_RENDERER: &str = "WEBKIT_DISABLE_DMABUF_RENDERER"`.
- Add pure helper `dmabuf_renderer_value(current: Option<&OsStr>, nvidia_present: bool) -> Option<&'static str>`:
  - Returns `Some("1")` **only** when `current.is_none() && nvidia_present`.
  - Leaves any explicit user override (`"0"`, `"1"`, `""`, etc.) untouched, and leaves non-NVIDIA systems untouched.
- On `#[cfg(target_os = "linux")]` at the top of `main()` (main thread, before `valdorian_desk_host::run()`, right next to `EXPLICIT_SYNC` with an explicit `// SAFETY:` comment), detect `nvidia_present = Path::new("/dev/nvidiactl").exists() || Path::new("/sys/module/nvidia").exists()` and set `WEBKIT_DISABLE_DMABUF_RENDERER=1` if `dmabuf_renderer_value` returns `Some("1")`.
- **Unit Tests:** Cover unset+NVIDIA → `Some("1")`, unset+non-NVIDIA → `None`, explicit `"0"`+NVIDIA → `None`, explicit `""`+NVIDIA → `None`.

### 2.3 Shared Child-Webview Crash Auto-Reload (`src-tauri/src/docked_webview.rs`, `src-tauri/src/lib.rs`)
- Extract a shared `#[cfg(target_os = "linux")]` inner helper `register_gtk_web_process_recovery(app: &AppHandle, gtk_wv: &webkit2gtk::WebView, label: &'static str)` that connects `connect_web_process_terminated`, logs an `"ERROR"` entry (`category: "webview"`, `detail: "<label> WebKitWebProcess terminated (<reason>)"`) to `DiagnosticsLog` (matching existing `lib.rs:363` severity), and triggers `wv.reload()` throttled to at most once every 3 seconds (preventing crash loops).
- Expose two tiny wrappers:
  - `pub(crate) fn attach_web_process_recovery(app: &AppHandle, webview: &tauri::Webview, label: &'static str)` (for `main` in `lib.rs` and docked child webviews `"lyceum-research"` / `"library-calibre"`).
  - `pub(crate) fn attach_window_web_process_recovery(app: &AppHandle, window: &tauri::WebviewWindow, label: &'static str)` (for popped-out companion windows created via `WebviewWindowBuilder::build()`).

---

## 3. Track B — Sync Forward-Compatibility (`sync-server` + `sync_engine`)

### 3.1 Opaque Sync Envelope on `sync-server` (`sync-server/src/sync.rs`, `sync-server/src/auth/mod.rs`)
- Delete `const ALLOWED_ENTITY_TYPES` in `sync-server/src/sync.rs`.
- Replace `is_valid_entity_type(s: &str) -> bool` with:
  ```rust
  pub fn is_valid_entity_type(s: &str) -> bool {
      let bytes = s.as_bytes();
      !bytes.is_empty()
          && bytes.len() <= 64
          && bytes[0].is_ascii_lowercase()
          && bytes
              .iter()
              .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'_')
  }
  ```
- Keep all other envelope checks unchanged: `is_valid_op` (`"upsert" | "tombstone"`), `is_valid_ascii_token` for `delta_id`/`entity_sync_id`/`hlc`, `MAX_DELTAS_PER_BATCH`, `MIN_CIPHERTEXT_BYTES..=MAX_CIPHERTEXT_BYTES`, 24-byte nonce, auth, and quota checks.
- In `sync-server/src/auth/mod.rs` (`HealthResp` / `health()`), include `"accepts_opaque_entity_types": true` alongside `status` and `version`.
- **Unit Tests (`sync-server/src/sync.rs`):** Verify valid legacy labels (`board_card`), future opaque labels (`future_widget_v2`), and rejected malformed labels (`""`, `"BoardCard"`, `"../etc"`, `"a b"`, `"1abc"`, 65-char label).

### 3.2 Outbox Filtering Store Verb (`core/src/db/sync.rs`, `docs/store-verbs.md`)
- Add `pub fn list_outbox_batch_excluding(&self, limit: usize, excluded_types: &[String]) -> Result<Vec<OutboxDelta>, String>` to `Store`.
  - When `excluded_types.is_empty()`, delegates directly to `self.list_outbox_batch(limit)`.
  - Clamps `limit.clamp(1, 200)` and rejects `excluded_types.len() > 64` with an explicit error (never silently truncating).
  - Builds a parameterized `WHERE entity_type NOT IN (?1, ?2, ...)` query preserving the **exact** topological `ORDER BY` clause and `SyncOp::from_legacy_str` normalization from `list_outbox_batch`:
    `ORDER BY CASE WHEN op = 'upsert' THEN 0 ELSE 1 END ASC, CASE WHEN op = 'upsert' THEN topo_tier ELSE -topo_tier END ASC, created_at ASC LIMIT ?N`.
- Update `docs/store-verbs.md` (under `## Sync`) in the same commit!
- **Unit Tests (`core/src/db/sync.rs`):** Enqueue `board_card`, `board_column`, and `board_assignee`; assert `list_outbox_batch_excluding(100, &["board_assignee".into()])` returns only `board_column` then `board_card` (topological order preserved) while leaving `board_assignee` intact in `sync_outbox`.

### 3.3 Resilient Push Partitioning & Plain-Language Errors (`src-tauri/src/sync_engine.rs`)
- Introduce a typed internal push error enum:
  ```rust
  #[derive(Debug, Clone, PartialEq, Eq)]
  enum PushBatchError {
      InvalidEntityType,
      Unreachable,
      Unauthorized,
      ProtocolMismatch,
      OtherHttp(u16),
  }
  ```
- In `HttpSyncServerAdapter::push_deltas` (and similarly mapping network/status errors in `pull_deltas` / `status`):
  - For non-2xx responses, read at most `4096` bytes via a **streaming chunk-bounded loop** (`while let Some(chunk) = resp.chunk().await ...`), never calling unbounded `resp.text().await`.
  - Classify into fixed internal sentinel tokens parsed by `classify_push_error(&str) -> PushBatchError` and **always** formatted through `friendly_sync_error(&str) -> String` before storing in `SyncRam.last_error` or returning to IPC (so no raw server text or sentinel token can ever reach the UI):
    - `status == 400` with JSON `{"error": msg}` containing `"invalid entity_type"` (case-insensitive) → `PushBatchError::InvalidEntityType`.
    - `status == 401 || status == 403` → `PushBatchError::Unauthorized` → `"Your sync session expired. Sign in again in Settings to resume syncing."`.
    - `status == 404 || status == 426` → `PushBatchError::ProtocolMismatch` → `"This app needs a newer sync server. Your existing records are still on this computer. Update the sync server, then sync again."`.
    - Network/connect errors → `PushBatchError::Unreachable` → `"Could not reach the sync server. Check that it is on, and that this computer can open the address in Settings."`.
    - Any other HTTP status → `PushBatchError::OtherHttp(status)` → `"Sync push failed (HTTP {status})"`.
- In `sync_now` push loop:
  - Maintain `let mut rejected_types: Vec<String> = Vec::new();` (deduplicated) for the current sync pass.
  - At cycle start, clear transient `held_entity_types` / `held_notice` in `SyncRam` (guarded by `session_epoch`).
  - Fetch outbox batches with `store.list_outbox_batch_excluding(MAX_PUSH_BATCH_DELTAS, &rejected_types)`.
  - If `push_deltas` returns `InvalidEntityType`:
    - Collect distinct `entity_type` values present in `wire_deltas` (preserving order).
    - **Single-type fast-path:** If `distinct_types.len() == 1`, quarantine that `entity_type` immediately into `rejected_types` without a redundant re-POST!
    - **Multi-type batch:** Push each distinct `entity_type` sub-batch individually:
      - If accepted → `ack_outbox_deltas` for accepted `delta_id`s (do **not** set `changed = true`, which remains pull-only so we don't trigger spurious `desk://store-changed` reloads).
      - If `InvalidEntityType` → insert that `entity_type` into `rejected_types` (do **not** ack its rows; they remain safely in `sync_outbox`).
      - If any other error → return `Err(friendly_sync_error(...))`.
  - **Forward-progress & cap guard:** On every outer push loop iteration, track `acked_in_iter` (intersecting `pr.accepted_ids` with the `delta_id`s actually sent in `wire_deltas` so bogus server IDs cannot bypass the guard) and `rejected_added_in_iter`. If `rejected_types.len() >= 64` or (`acked_in_iter == 0 && rejected_added_in_iter == 0` when `wire_deltas` was non-empty), abort the loop with a fixed error so a broken/malicious server returning `accepted_ids: []` or bogus IDs can never spin forever.
- **Plain-Language Formatting (`src-tauri/src/sync_engine.rs`):**
  - Sanitize & map `entity_type` to human labels: `"board_assignee"` → `"Assignees"`, `"board_template"` → `"Board templates"`, `"mastery_item"` → `"Mastery items"`, fallback: ASCII alphanumeric/space-only title-cased label.
  - Add `pub held_entity_types: Vec<String>` and `pub held_notice: Option<String>` (snake_case, matching `SyncStatusDto` wire format) to `SyncStatusDto` and `SyncRam`, written at cycle end guarded by `self.session_epoch() == start_epoch`.
  - When `rejected_types` is non-empty after a pass:
    - Set `last_error = None`, `held_entity_types = rejected_types`, and `held_notice = Some("<Labels> are saved on this computer. They will sync to your other devices after you update the sync server. Everything else is syncing.")`.
- **Glass UI (`src/desk/types.ts`, `src/desk/previewAdapter.ts`, `src/components/status-bar/SyncWidget.tsx`, `src/settings/AccountSecuritySection.tsx`):**
  - Extend `SyncStatusDto` in `src/desk/types.ts` with `held_entity_types?: string[]` and `held_notice?: string | null` (snake_case); populate `held_entity_types: []`, `held_notice: null` in `src/desk/previewAdapter.ts`.
  - In `src/components/status-bar/SyncWidget.tsx`, add an amber `"held"` pulse state checked **before** `status.pending_outbox_count > 0` when `status.held_notice` is non-null and `status.last_error` is null, displaying a calm amber badge/tooltip with `status.held_notice` (and in `AccountSecuritySection.tsx`, an accessible amber info banner).
- **Unit Tests (`src-tauri/src/sync_engine.rs`):** Parameterize `test_doubles::InMemorySyncServer` with an optional rejected-types set so existing tests pass unchanged, and add a test simulating an older `0.2.3` server rejecting `"board_assignee"` on a mixed batch of 27 legal rows + 1 `board_assignee` row: verify all 27 legal rows sync and ack, the 1 `board_assignee` row stays in `sync_outbox`, `last_error` is `None`, `held_entity_types == ["board_assignee"]`, and `held_notice` contains `"Assignees are saved on this computer"`. Also test the forward-progress guard against a server returning `accepted_ids: []`.

---

## 4. Track C — Persistent Room UI State, Boards/Chat Ergonomics & Forgejo `#79`

### 4.1 Unified Room UI State (`src/desk/roomUiState.ts`) (`#185`)
- Single versioned `localStorage` module (`KEY = "valdorian:room-ui-state:v1"`), schema-validated on read with a shared prototype-pollution-safe record helper (rejecting `__proto__`, `constructor`, `prototype`, reading via `Object.hasOwn`, capping each record at `<= 256` entries) and safe defaults on corrupt JSON:
  ```ts
  export type ColumnSortMode = "manual" | "priority_asc" | "priority_desc" | "due_asc" | "title_asc";
  export type AgentSortMode = "recent" | "active_first" | "alpha_asc" | "alpha_desc";

  export interface RecentCardRef {
    boardId: number;
    cardId: number;
    touchedAt: number;
  }

  export interface RoomUiState {
    collapsedBoardGroups: Record<string, boolean>;     // keyed by group id or "ungrouped"
    columnSortById: Record<string, ColumnSortMode>;    // keyed by String(columnId) (#20)
    collapsedAssigneeGroups: Record<string, boolean>;  // "agents" | "custom" (#183/#184)
    collapsedChatHosts: Record<string, boolean>;       // keyed by host/node label (#181)
    chatAgentSort: AgentSortMode;                      // (#181)
    recentlyTouchedCards: RecentCardRef[];             // capped at 8, MRU, IDs only (#16)
  }
  ```
- Export a lightweight React hook `useRoomUiState()` backed by `localStorage` + a module-level listener set (using `useSyncExternalStore` or direct subscription — zero state-copying `useEffect`s).
- Wire `src/boards/BoardsRoom.tsx` collapsed board groups directly to `roomUiState.collapsedBoardGroups` so switching rooms or restarting Desk preserves group fold state.

### 4.2 Transfer Card Between Boards (`#177`)
- **Rust Store (`core/src/db/cards.rs`, `docs/store-verbs.md`):**
  - Add `pub fn move_board_card_to_board(&self, card_id: i64, target_board_id: i64, target_column_id: i64) -> Result<BoardCard, String>` using `db_card_err`:
    - Runs in a single transaction.
    - Verifies `card_id` exists (`AND deleted_at IS NULL AND archived_at IS NULL`), `target_board_id` exists (`AND deleted_at IS NULL`), and `target_column_id` belongs to `target_board_id` (`AND deleted_at IS NULL`).
    - Shifts existing cards in `target_column_id` (`WHERE column_id = ?1 AND deleted_at IS NULL AND id != ?2` → `position = position + 1`) and updates the card's `board_id = target_board_id, column_id = target_column_id, lane = target_column.name, position = 0, updated_at = now`.
    - Records structured append-only events via `self.record(card_id, "board", Some(&old_board_name), Some(&target_board_name))` and `self.record(card_id, "column", Some(&old_col_name), Some(&target_col_name))`.
    - Enqueues `sync_outbox` deltas for the moved card, shifted target-column cards, and the recorded events.
- **Tauri IPC, DeskHost & Desk MCP (`src-tauri/src/commands/boards.rs`, `lib.rs`, `mcp/tools.rs`, `mcp/trust.rs`, `src/desk/{client,tauriAdapter,previewAdapter}.ts`):**
  - Expose `move_board_card_to_board(card_id, target_board_id, target_column_id) -> Result<BoardCard, String>` on Tauri IPC and `moveBoardCardToBoard(cardId: number, targetBoardId: number, targetColumnId: number): Promise<BoardCard>` on `DeskHost` + `tauriAdapter` + `previewAdapter`.
  - Expose Desk MCP tool `move_board_card_to_board` (added to `BOARDS_CALENDAR_WRITE_ALLOWLIST` + verified by the catalog-membership test), logging an ID-only `audit_summary_json` (`{ card_id, target_board_id, target_column_id }`) via `finish_multi_mutation`.
- **Glass UI (`src/boards/BoardsRoom.tsx`):**
  - Add a compact **"Transfer to Board..."** popover (with `useDismissLayer` / `Escape` close) inside the card preview pane in `src/boards/BoardsRoom.tsx`: pick target board → target column → **Move Card** (showing an empty state `"Create another board to transfer cards"` when only 1 board exists, and an inline error message on failure). On success, refresh current board cards, close preview, and show a confirmation toast with 1-click **Jump to Board**.

### 4.3 Edit Columns & Insert Template Modal with Live Visual Preview (`#180`)
- New component `src/boards/EditColumnsModal.tsx` opened from an **"Edit Columns"** button in the `src/boards/BoardsRoom.tsx` toolbar (with `role="dialog"`, `aria-modal="true"`, `Escape` close, focus restoration, and `occludesWebview`).
- **Live Mini-Board Preview Strip (top of modal):**
  - Renders a horizontal scrollable row of miniature column cards reflecting the live draft list in real time: column name, total card count badge (`12 cards`), `+New` pill for newly added/template columns, and **`←` / `→` reorder arrows** + **drag-to-reorder** right inside the preview strip!
- **Insert Template (Non-Destructive Append/Merge):**
  - Dropdown of all built-in + custom `BoardTemplate` presets + **"Merge Columns"** button.
  - Appends any template column names not already present (case-insensitive) straight into the draft list and highlights them in the live preview strip so the user can slide them into place before saving.
- **Column Rows Editor & Safe Execution Order:**
  - Rename any column inline, add a blank column, reorder (`↑`/`↓`), or mark a column for deletion (enforcing `survivingColumns.length >= 1`).
  - **Card-Safety Guard (Open + Archived):** Count **all** non-deleted cards (both open and archived) in any column marked for deletion. If count `>= 1`, require picking a surviving destination column before **Apply Changes** is enabled.
  - **Strict Commit Order:** (1) Create newly added columns first (so they have DB IDs and satisfy `total > 1`), (2) move all non-deleted cards (open + archived) out of columns marked for deletion into their chosen destination via `moveBoardCard(cardId, destColumnId, 0)` (exposed on Tauri IPC / `DeskHost` / `tauriAdapter` / `previewAdapter` backed by existing `Store::move_board_card`, preserving all 1–5 co-assignees), (3) delete marked columns, (4) rename and reorder surviving columns. Show an in-flight disabled **Applying...** state and inline error banner if any step fails.

### 4.4 Organize Agents in Chat Pane (`#181`)
- Upgrade the left sidebar in `src/ChatRoom.tsx`:
  - Top compact search input (`Filter agents...`) + persisted **Sort selector** (`Last Chat`, `Active / Approval First`, `A → Z`, `Z → A`) saved in `roomUiState.chatAgentSort`.
  - Group agents by normalized Host/Node label (e.g., `MainRig`, `Optiplex`, `Laptop`, or `Local` fallback when host is unset), rendered as collapsible accordion sections persisted in `roomUiState.collapsedChatHosts`, with agent count badges and preserved live active dots + amber approval badges.
  - Show a clean `"No agents match '<query>'"` empty state with a **Clear filter** button when search matches 0 agents.

### 4.5 Card Type Switch Hygiene, Adaptive Description Box & Collapsible Categories (`#182`, `#183`, `#184`, `#186`)
- **Card Type Switch (`src/BoardKeys.tsx`, `src/boards/BoardsRoom.tsx`, `#182`):**
  - Tighten Bug / Feature starter templates in `src/BoardKeys.tsx` to concise single-blank-line markdown (removing 4–5 blank line gaps).
  - Track `isUntouchedTemplate(text)` (empty OR exact match of a built-in starter template).
  - When switching Plain / Bug / Feature: always update the textarea's `placeholder` ghost text; **never** overwrite `description` if the user has typed or dictated custom text! Only swap the value if `isUntouchedTemplate(description)` is true (with an optional small `"Insert template"` button if they want to append manually).
- **Adaptive Description Textarea (`src/components/AutoGrowTextarea.tsx`, `#186`):**
  - Reusable zero-dep `AutoGrowTextarea`: full-width (`w-full`), `min-h-[120px]`, auto-grows cleanly up to `max-h-[40vh]`, then scrolls smoothly inside.
  - Wire into card composers/description editors in `src/boards/BoardsRoom.tsx`, `src/BoardPane.tsx`, and the Home Scratchpad (`src/Home.tsx`).
- **Collapsible Assignee Subcategories (`src/boards/AssigneePicker.tsx`, `#183`, `#184`):**
  - Make `Agents` and `People & Roles` sections collapsible headers with item counts, persisted in `roomUiState.collapsedAssigneeGroups`.

### 4.6 Boards Power-Ups (`#16` Recently Touched Rail & `#20` Per-Column Sort)
- **Recently Touched Rail (`src/boards/BoardsRoom.tsx`, `#16`):** Whenever a user edits, creates, or opens a card in `BoardsRoom`, record `{ boardId, cardId, touchedAt }` in `roomUiState.recentlyTouchedCards` (MRU, max 8 — IDs only!). Resolve titles/board names live from unlocked board state and render a compact collapsible `"Recent"` strip in the Boards sidebar/toolbar for 1-click jump-back (silently skipping stale/deleted IDs).
- **Per-Column Sort (`src/boards/BoardsRoom.tsx`, `#20`):** Add a compact sort icon/menu in each column header (`Manual`, `Priority ↑`, `Priority ↓`, `Due Date`, `Title A–Z`), persisted in `roomUiState.columnSortById[String(columnId)]`. Manual preserves drag-and-drop position order; sorted modes apply deterministic client-side sorting with a subtle active-sort badge.

### 4.7 Forgejo `#79` (`review-followup`)
- **`src-tauri/src/mcp/trust.rs` & `src-tauri/src/lib.rs`:**
  - Update `McpTrustStore::open(app_data_dir: &Path, diag: Option<&DiagnosticsLog>)` (passing `Some(&diag)` in `lib.rs` and `None` in tests/headless including `src-tauri/src/mcp/mod.rs:73`).
  - In `load_disk_file`: **only** `std::io::ErrorKind::NotFound` on `opts.open(path)` returns `McpTrustDiskFile::default()` (`McpTrustTier::Standard`). Every other failure (symlink along path, `ELOOP`/permission/IO error, `!meta.is_file()`, `meta.len() > MAX_TRUST_FILE_BYTES`, post-read `raw.len() as u64 > MAX_TRUST_FILE_BYTES` TOCTOU check, invalid UTF-8, or corrupt JSON) fails closed to `McpTrustDiskFile { global_tier: McpTrustTier::ReadOnly, agent_tokens: Vec::new() }` and logs a `WARN` to `DiagnosticsLog` if present.
  - Add unit tests for `NotFound` (`Standard`), corrupt JSON (`ReadOnly`), oversized file (`ReadOnly`), and symlink rejection (`ReadOnly`).
- **`src/library/AdlerStudyRail.tsx` & `src/library/AthenaeumHall.tsx`:** Wrap caught error messages in `sanitizeDiagnosticsText` before passing to `pushToast`.
- **`src/settings/McpSection.tsx` & `src/conclave/ConclaveCouncil.tsx`:** Replace single-click destructive MCP token revoke and custom Agent Playbook delete with inline 2-step `Confirm?` buttons (no `window.confirm`).
- **Widening `as` cast cleanup:** Replace the remaining widening `as` casts in:
  - `src/library/AdlerStudyRail.tsx:269, 270, 276` (`[] as MountedVault[]`, `[] as DraftRecord[]`, `[] as VaultFileEntry[]` → explicit catch return type annotations),
  - `src/mastery/MasteryDrillModal.tsx:118, 508-511` (`[] as AgentSummary[]`, `1..4 as MasteryRating` → explicit return type & `satisfies`),
  - `src/settings/McpSection.tsx:154, 155, 182` (`[] as AgentSummary[]`, `[] as AgentTelemetryRow[]`, `[] as string[]` → explicit catch return type annotations).

---

## 5. Track D — Tier C Daily-Driver Power-Ups (`#94`, `#95`, `#120`, `#48`, `#140`)

- **#95 Home Smart "Next Up" Countdown Banner (`src/Home.tsx`):** Computes the single nearest upcoming timed Calendar event or dated Board card within the next 120 minutes (re-evaluating every 30s) and renders a compact countdown pill (`Next up in 24m · <title>`) with 1-click jump to Calendar or Boards.
- **#94 Home Pinned Scratchpad Tile (`src/Home.tsx`):** Lightweight auto-saving card backed by `localStorage` (`valdorian:home-scratchpad:v1`, capped at `<= 16 KiB`, cleared on Sign Out, not auto-cleared on Lock — cleared manually via **Clear**), using `AutoGrowTextarea`, with **Clear**, **Promote to Card** (creates card on active board), and **Promote to Lyceum Draft** (`desk.saveDraft(null, title, body)`).
- **#120 Focus Per-Task Sitting Estimates & Direct Play (`src/FocusRoom.tsx`):** Each Focus line gets a clickable sitting-estimate pill (`—` → `1×` → `2×` → `3×` → `4×`, keyed by `String(line.id)` in `valdorian:focus-estimates:v1`) and a compact **Play** button that starts/links the Focus timer to that task line (if already running, switches the active task link without resetting elapsed seconds; if idle, starts a fresh sitting).
- **#48 Calendar Natural-Language Quick-Add (`src/Calendar.tsx`, `src/desk/quickCapture.ts`):** Fix `WEEKDAY_INDEX` in `src/desk/quickCapture.ts` to use `Object.hasOwn` / `Map` (eliminating `"constructor"`/`"toString"` prototype-lookup bug) and reuse `parseQuickCapture` in the Calendar quick-add bar so `"Proxmox backup Fri 14:00"` parses title + date + time automatically with a live parsed preview chip before Enter.
- **#140 Lyceum Writing Session Goals & Pace Meter (`src/lyceum/LyceumEditorPanes.tsx`):** Optional clickable word-goal pill in the editor footer (e.g., `420 / 1,500 words · 28%` + live `wpm` pace `(currentWords - sessionStartWords) / elapsedMinutes` once `elapsed >= 30s` and delta `> 0`), persisted strictly by opaque `draftId` (or relative vault note key — never absolute OS paths) in `valdorian:lyceum-word-goals:v1`.

---

## 6. UI Surface Contract (`skills/ui-ux-standards/SKILL.md`)

- **Modals & Overlays:** `EditColumnsModal` must implement `role="dialog"`, `aria-modal="true"`, `Escape` to close, focus restoration on close, and `occludesWebview` so docked browsers hide cleanly underneath. Popovers (Card Transfer, Per-Column Sort) must use `useDismissLayer` (`Escape` + outside-click close).
- **Loading, Empty & Error States:**
  - `EditColumnsModal`: disabled `"Applying..."` button during commit, inline error banner on failure, and guard disabling deletion of the last column.
  - Card Transfer popover: explicit empty state (`"Create another board to transfer cards"`) when only 1 board exists, plus inline error banner on failure.
  - Chat agent sidebar search: explicit `"No agents match '<query>'"` empty state with **Clear filter** action.
- **Keyboard & Shortcut Hygiene:** All new text inputs (`AutoGrowTextarea`, Home Scratchpad, Chat search, Lyceum word-goal editor) must be respected by global shortcut input guards (`isEditableTarget` in `use-global-shortcuts.tsx`).
- **Theme Contrast & Terminology:** The amber `held_notice` badge/banner must use WCAG AA dark/light theme tokens (`border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300`). User-facing room labels respect the active paint/coat (or plain room names in Quiet mode).
- **Destructive Actions:** Deleting a non-empty column requires choosing a destination column; revoking an MCP token or deleting an Agent Playbook uses inline 2-step confirmation (never `window.confirm`).
- **No State-Copying Effects:** `useRoomUiState` uses external store subscription + lazy initialization (zero `useEffect` mirroring props into state).

---

## 7. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

- **Sync Server Envelope Hardening:** Removing `ALLOWED_ENTITY_TYPES` does **not** weaken authentication, AEAD integrity, or size limits. `entity_type` is strictly validated as `^[a-z][a-z0-9_]{0,63}$` (rejecting path traversal, SQL metacharacters, uppercase, whitespace, control bytes, and oversized labels). `op` remains strictly `upsert | tombstone`.
- **Sync Client Error Parsing & Loop Safety:** Non-2xx error bodies are read via a **streaming `4 KiB` chunk cap** (never unbounded `resp.text()`). Raw server error bodies and internal sentinel tokens are **never** rendered into toasts or UI — only mapped through `friendly_sync_error` and sanitized ASCII entity labels. Push loop enforces forward progress and caps `rejected_types.len() <= 64`.
- **MCP Trust Fail-Closed (`#79`):** Only `ErrorKind::NotFound` defaults to `McpTrustTier::Standard`; any symlink, IO, size, UTF-8, or JSON failure degrades fail-closed to `McpTrustTier::ReadOnly` with `agent_tokens: vec![]` and a `DiagnosticsLog` `WARN`. `move_board_card_to_board` validates `deleted_at IS NULL` + `archived_at IS NULL` and logs an ID-only `audit_summary_json` via `finish_multi_mutation`.
- **Linux Env Var Safety:** `WEBKIT_DISABLE_DMABUF_RENDERER=1` is set only on `#[cfg(target_os = "linux")]` on the main thread before any threads spawn (with `// SAFETY:` comment), only when NVIDIA is detected, and only when the user has not explicitly configured it.
- **`localStorage` Privacy, Prototype Safety & Lock vs. Sign-Out:**
  - `valdorian:room-ui-state:v1` stores only structural IDs/booleans/sort enums (no card titles or board names — `RecentCardRef` stores `{ boardId, cardId, touchedAt }` only).
  - `valdorian:lyceum-word-goals:v1` keys strictly by opaque `draftId` or relative vault note key (never absolute OS paths).
  - `valdorian:home-scratchpad:v1` stores transient local user scratch notes capped at `<= 16 KiB` and is explicitly cleared on Sign Out.
  - All `localStorage` JSON maps use a shared safe deserializer rejecting `__proto__`, `constructor`, and `prototype`, reading via `Object.hasOwn`, and capping entries at `<= 256`.
  - **Lock vs. Sign-Out:** Inject `sync: tauri::State<'_, crate::sync_engine::SyncEngineState>` into `local_lock_lock_now` (`src-tauri/src/commands/auth.rs`) and call `sync.clear_transient_notices()` to clear only transient `SyncRam` display fields (`held_entity_types`, `held_notice`) — NEVER calling `clear_key_and_state` (preserving the OS keychain recovery key); Sign Out calls `clear_key_and_state` and clears `valdorian:home-scratchpad:v1`.

---

## 8. Verification Plan

1. **Rust Core (`core`):** `cargo test --manifest-path core/Cargo.toml` (covering `list_outbox_batch_excluding` topological order + cap and `move_board_card_to_board` including `lane`, `deleted_at`/`archived_at` guards, and events).
2. **Sync Server (`sync-server`):** `cargo test --manifest-path sync-server/Cargo.toml` (covering opaque `is_valid_entity_type`, malformed rejections, and `/health` `accepts_opaque_entity_types`).
3. **Tauri Backend (`src-tauri`):** `cargo test --manifest-path src-tauri/Cargo.toml` (covering `calibrate_bounds`, `dmabuf_renderer_value`, mock-server `Invalid entity_type` quarantine + 27/28 partial push + forward-progress loop guard, `McpTrustStore` `NotFound`/`corrupt`/`oversized`/`symlink` fail-closed tests, and `move_board_card_to_board` MCP tool).
4. **Glass Frontend:** `bun test` (unit tests for `roomUiState.ts` prototype-pollution guard, `EditColumnsModal` preview/merge/safe-delete commit order, `AutoGrowTextarea`, card type non-clobbering, Chat agent grouping & sort, `quickCapture.ts` `WEEKDAY_INDEX` guard + Calendar NL quick-add, and Home Next-Up) + `bun run build`.
5. **Security & Leak Gate:** `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` (`0 findings`).
