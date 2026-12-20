# Spec: v0.12.0 Wave 1 — Stability, Agent Drawer & Boards Power

- **Branch:** `feat/v0-12-wave-1-stability-and-boards-power`
- **Target Version Context:** Wave 1 of 3 leading into `v0.12.0` (version bump deferred to Wave 3)
- **Originating Cards & Issues:**
  - `#327` — Diagnose & harden recurring Omarchy/Hyprland `WebKitWebProcess` crash toasts (Software Factory)
  - `#323` — Bug: Agent Drawer Size, LLM Selection Window Clipping & Composer Hint Collision (Chat & Agents Drawer)
  - `#348` — Board Duplication with Configurable Clone Scope (Boards Room)
  - `#349` — Boards Multi-Select (Marquee Drag, `Ctrl/Cmd+Click`, `Shift+Click`) & Bulk Action Dock (Boards Room)
  - Forgejo `#120` — Deduplicate `/p/<slug>/v1` URL segment parsing between `focus-core` and `src-tauri`
- **Out of Scope (Explicit):**
  - Wave 2: Lyceum File Manager Nav Pane (`#262`) and Obsidian-grade Markdown / `[[wikilink]]` UX (`#211`)
  - Wave 3: Theme-specific Opening/Closing Screens & ambient motion polish (`#307`) and the `v0.12.0` version bump / release notes
  - Dead-code cleanup cards `#22` (`.room-stub`) and `#25` (unused Hermes peers)
  - Exposing `bulk_update_board_cards` or `duplicate_board` as MCP tools
  - Changing legacy `Store::copy_board`'s post-commit outbox behavior (tracked as a `goldfish-followup` issue)
  - Sync server changes (all sync envelopes remain opaque per standing invariant)

---

## 1. Settled Vocabulary (`GLOSSARY.md`)

- **Card Selection:** The ephemeral set of board card IDs highlighted via marquee drag, `Ctrl/Cmd+Click`, or `Shift+Click` for bulk actions in Boards Room. *(Avoid: batch mode, multi-card clipboard.)*
- **Bulk Action Dock:** The floating bottom action bar that appears when one or more cards are selected in Boards Room, applying one atomic mutation across the selection. *(Avoid: mass edit modal.)*
- **Board Duplication:** Creating a new board by cloning an existing board's columns (and optionally its active cards, assignees, and dates) in one atomic transaction with fresh `sync_id`s. *(Avoid: board copy-paste, board fork.)*

---

## 2. Slice 1 — Linux `WebKitWebProcess` Hardening & Forgejo `#120` (`#327`, `#120`)

### 2.1 Confirmed Root Cause (`coredumpctl` Evidence)
- `coredumpctl info 422020` on `valdorian-desk` confirmed a `SIGSEGV / SEGV_MAPERR` inside `WebKitWebProcess`: during process `exit()`, the main thread tears down `libEGL_nvidia.so.0` while `SkiaGPUWorker` concurrently executes `__call_tls_dtors` → `libnvidia-eglcore.so`.
- Separately, `src-tauri/tauri.conf.json` does not yet set `bundle.linux.appimage.bundleMediaFramework: true` and `src-tauri/src/main.rs` lacks the AppImage `APPDIR` GStreamer plugin fallback (`GST_PLUGIN_PATH_1_0` / `GST_PLUGIN_SCANNER`), which causes `SIGABRT` in `WebKitWebProcess` when `<audio>` initializes inside an AppImage without bundled GStreamer plugins.

### 2.2 Required Changes
1. **Intentional-Shutdown & Intentional-Close Guard (`src-tauri/src/lib.rs`, `src-tauri/src/docked_webview.rs`, `src-tauri/src/tray.rs`, `src-tauri/src/commands/system.rs`):**
   - Store a process-global `APP_EXITING: AtomicBool = AtomicBool::new(false)` alongside a `closing_labels: HashSet<&'static str>` inside the existing module-private `static STATE: OnceLock<Mutex<DockedWebviewState>>` in `src-tauri/src/docked_webview.rs` (do not create a parallel Tauri-managed state). Expose helpers:
     - `pub(crate) fn set_app_exiting(exiting: bool)`
     - `pub(crate) fn mark_slot_closing(label: &'static str, closing: bool)`
     - `pub(crate) fn should_record_termination(app_exiting: bool, slot_closing: bool) -> bool` (returns `!app_exiting && !slot_closing`)
   - In `docked_webview::register_gtk_web_process_recovery` (`src-tauri/src/docked_webview.rs:384`, which backs both `attach_web_process_recovery` and `attach_window_web_process_recovery`): when `!should_record_termination(app_exiting, slot_closing)`, record an `"INFO"` diagnostic entry (`"{label} WebKitWebProcess exited during intentional teardown ({reason:?})"`) and **return early** — skipping `write_crash_report`, `desk://crash-captured`, `desk://webview-crash-loop`, and reload.
   - Refactor `src-tauri/src/lib.rs:697` from `.run(tauri::generate_context!())` to:
     ```rust
     let app = builder.build(tauri::generate_context!())?;
     app.run(|_app, event| {
         if matches!(event, tauri::RunEvent::Exit) {
             docked_webview::set_app_exiting(true);
         }
     });
     Ok(())
     ```
     *(Never latch `APP_EXITING` on `RunEvent::ExitRequested`, which another handler may cancel via `api.prevent_exit()`.)*
   - Wire `docked_webview::set_app_exiting(true)` **before** closing child webviews in:
     - `tray::perform_quit` (`src-tauri/src/tray.rs:332-339`, covers tray Quit and `Ctrl+Q`/`Cmd+Q` `quit_app`)
     - `commands::system::restart_desk_app` (`src-tauri/src/commands/system.rs:1396-1405`, also call `tray.set_allow_exit(true)` when `TrayState` is present and call `close_research_browser` / `close_calibre_browser` before `app.restart()`)
   - In `WindowEvent::CloseRequested` for `"main"` (`src-tauri/src/lib.rs:412-425`): check `should_minimize_on_close()` **first** (treating `try_state::<Arc<tray::TrayState>>()` == `None` as non-minimizing / closing). Close child webviews via `research_browser::close_research_browser` / `calibre_browser::close_calibre_browser` in both branches (relying on `mark_slot_closing` inside `docked_webview::close` — do **not** latch `APP_EXITING` permanently inside `CloseRequested` so any later prevented exit never disables main-window crash recovery).
   - Inside `src-tauri/src/docked_webview.rs` itself (single owner — do not duplicate in callers like `lib.rs` or `auth.rs`):
     - In `close()` (`:829-838`): call `mark_slot_closing(child_label, true)` and `mark_slot_closing(window_label, true)` **before** calling `webview.close()` / `win.close()`. **Do not** clear them synchronously after `close()` returns (WebKitGTK delivers `web-process-terminated` asynchronously on a later GTK main-loop tick).
     - In `park(..., clear_page: true)` (`:810-812`) and `open()` stale-window closes (`:537-539, 584-586`): call `mark_slot_closing(spec.window_label, true)` before closing the stale/parked window.
     - In `open()` **only on recreation**: clear `mark_slot_closing(spec.child_label, false)` immediately before attaching recovery to the new child webview, and `mark_slot_closing(spec.window_label, false)` immediately before attaching recovery to the new companion window.
   - Unit test `should_record_termination` across all 4 boolean combinations.
2. **AppImage GStreamer Plugin Hardening (`src-tauri/tauri.conf.json`, `src-tauri/src/main.rs`):**
   - Set `"linux": { "appimage": { "bundleMediaFramework": true } }` under `bundle` in `src-tauri/tauri.conf.json`.
   - In `src-tauri/src/main.rs` (Linux-only, single-threaded start of `main()` before GTK/WebKitGTK initializes, with an explicit `// SAFETY:` comment explaining single-threaded pre-GTK startup):
     - Add pure helper:
       ```rust
       pub(crate) struct AppImageGstEnvPlan {
           pub set_plugin_path: Option<String>,
           pub set_plugin_scanner: Option<String>,
       }

       pub(crate) fn resolve_appimage_gst_env(
           appdir: Option<&std::ffi::OsStr>,
           current_plugin_path: Option<&std::ffi::OsStr>,
           current_scanner: Option<&std::ffi::OsStr>,
           is_valid_dir: impl Fn(&std::path::Path) -> bool,
           is_valid_exec_file: impl Fn(&std::path::Path) -> bool,
       ) -> AppImageGstEnvPlan
       ```
     - Validate `appdir` is `Some`, non-empty, absolute (`Path::is_absolute`), and does not resolve to a symlink (`symlink_metadata` check in the caller). If invalid or `$APPDIR/usr/lib/gstreamer-1.0` satisfies `is_valid_dir`, return empty plan (bundled plugins are present or not an AppImage).
     - When `current_plugin_path` is `None` (preserve any explicit user override including `Some("")`, matching `explicit_sync_value`), collect every candidate directory passing `is_valid_dir` in priority order and join with `:` (omit if none exist):
       - `/usr/lib/gstreamer-1.0`
       - `/usr/lib64/gstreamer-1.0`
       - `/usr/lib/x86_64-linux-gnu/gstreamer-1.0`
       - `/usr/lib/aarch64-linux-gnu/gstreamer-1.0`
     - When `current_scanner` is `None` (preserve `Some("")`), select the **first** candidate passing `is_valid_exec_file` (exists, regular file, non-symlink, executable bit set):
       - `/usr/lib/gstreamer-1.0/gst-plugin-scanner`
       - `/usr/lib64/gstreamer-1.0/gst-plugin-scanner`
       - `/usr/lib/x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner`
       - `/usr/lib/aarch64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner`
   - Unit test `resolve_appimage_gst_env` covering: unset/empty/relative `APPDIR`, AppImage with bundled plugins present, AppImage missing bundled plugins with 1 vs 2 existing system dirs (`:`-joined), missing scanner (leaves `None`), and explicit `Some("")` / custom env overrides respected.
3. **Document Scar in Global Skill:**
   - Record the `SkiaGPUWorker` / `libnvidia-eglcore.so` exit-race finding in the machine-local `webkitgtk-hyprland-nuances` skill (outside this repo — do not commit machine-local skill edits to git).
4. **Forgejo `#120` — Strict Shared Slug Path Parser (`core/src/db/agents.rs`, `core/src/lib.rs`, `src-tauri/src/hermes/auth.rs`):**
   - Add and re-export from `focus_core`:
     ```rust
     /// Parses an endpoint path matching exact `/p/<slug>/v1` (with optional single trailing `/`).
     /// Rejects empty interior segments (e.g. `//p//slug//v1`) and preserves original slug casing.
     pub fn parse_profile_endpoint_path(raw_path: &str) -> Option<&str>
     ```
     - Strip at most one trailing `/` (`raw_path.strip_suffix('/').unwrap_or(raw_path)`), split on `'/'`, and require exact segments `["", "p", slug, "v1"]` with `!slug.is_empty()`.
   - Update `focus_core::extract_profile_slug_from_url` (`core/src/db/agents.rs:17-30`) to parse the URL via `url::Url::parse`, pass `url.path()` to `parse_profile_endpoint_path`, and lowercase the returned slug (`slug.to_ascii_lowercase()`). *(Fixes existing acceptance of double slashes like `//p//rimuru//v1`.)*
   - Update `validate_agent_endpoint_path` (`src-tauri/src/hermes/auth.rs:337-352`) to keep `has_raw_traversal(raw_path)` first, handle `raw_path.strip_suffix('/').unwrap_or(raw_path) == "/v1"` (single trailing slash consistently for both `/v1` and `/p/<slug>/v1`), then call `focus_core::parse_profile_endpoint_path(raw_path)` and pass the case-preserved slug to `validate_profile_slug(slug)?` — preserving exact existing error messages (`"Endpoint path must be /v1 or /p/<slug>/v1."` and `validate_profile_slug`'s two messages). *(Intentionally tightens multiple trailing slashes like `/p/foo/v1//` and `/v1//`.)*
   - Unit tests in `core/src/db/agents.rs` and a new `#[cfg(test)] mod tests` in `src-tauri/src/hermes/auth.rs` covering `/v1`, `/v1/`, `/v1//`, `/p/Rimuru/v1` (case-preserved in `auth.rs`, lowercased in `extract_profile_slug_from_url`), trailing `/`, double slashes `//p//foo//v1` and `/p/foo/v1//`, traversal `..`, empty slug `/p//v1`, invalid chars `/p/a!b/v1`, and extra trailing segments `/p/foo/v1/extra`.

---

## 3. Slice 2 — Resizable Agent Drawer, Portaled LLM Popover & Composer Hint (`#323`)

### 3.1 Agent Drawer Drag Resize (`src/AgentDrawer.tsx`, `src/desk/roomUiState.ts`)
- Add `agentDrawerWidthPx: number` to `RoomUiState` in `src/desk/roomUiState.ts`:
  - Constants: `AGENT_DRAWER_WIDTH_MIN = 360`, `AGENT_DRAWER_WIDTH_MAX = 760`, `AGENT_DRAWER_WIDTH_DEFAULT = 440`.
  - Pure helper `clampAgentDrawerWidth(raw: unknown, viewportWidth: number): number`:
    - `maxWidth = Math.min(AGENT_DRAWER_WIDTH_MAX, Math.max(0, Math.floor(viewportWidth * 0.8)))`
    - `effectiveMin = Math.min(AGENT_DRAWER_WIDTH_MIN, maxWidth)`
    - Non-finite or non-number `raw` falls back to `Math.min(Math.max(AGENT_DRAWER_WIDTH_DEFAULT, effectiveMin), maxWidth)`.
    - Returns integer pixel value clamped to `[effectiveMin, maxWidth]` (never inverts when `viewportWidth < 450`).
- Update `src/AgentDrawer.tsx:482`:
  - Remove hardcoded `w-[410px] max-w-[92vw]` classes and apply inline `style={{ width: renderedWidth }}` where `renderedWidth = clampAgentDrawerWidth(draftWidth ?? roomUiState.agentDrawerWidthPx, viewportWidth)`.
  - Track `viewportWidth` via `window` `resize` listener (cleaned up on unmount / StrictMode-safe).
  - Render a left-edge drag resize handle (`role="separator"`, `aria-orientation="vertical"`, `aria-label="Resize Agent Drawer"`, `aria-valuemin={effectiveMin}`, `aria-valuemax={maxWidth}`, `aria-valuenow={renderedWidth}`, `tabIndex={0}`):
    - Uses `setPointerCapture` on `pointerdown` (`event.button === 0`), toggles `select-none` during drag, updates live `draftWidth`, and persists to `roomUiState` on `pointerup`.
    - Cleans up drag state and `select-none` on **`pointercancel`**, **`lostpointercapture`**, and **`window` `blur`** (reverting uncommitted drag without leaving stuck capture/selection lock).
    - Keyboard support: `ArrowLeft` widens by `24px`, `ArrowRight` narrows by `24px`, `Home` / `End` jump to min/max, `Enter` or double-click resets to `AGENT_DRAWER_WIDTH_DEFAULT` (clamped).

### 3.2 Shared Viewport-Clamped Popover Helper & Portaled `ModelSwitcher` (`src/conclave/ModelSwitcher.tsx`, `src/conclave/ModelSwitcher.test.ts`)
- Export a single pure geometry helper `computeAnchoredPopoverPosition` (used by **both** `ModelSwitcher` and the `(i)` composer shortcut popover — zero duplicate clamping code):
  ```ts
  export type AnchoredPopoverPosition = {
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    resolvedPlacement: ModelSwitcherPlacement;
  };

  export function computeAnchoredPopoverPosition(
    triggerRect: { top: number; bottom: number; left: number; right: number; width: number },
    viewport: { width: number; height: number },
    placement: ModelSwitcherPlacement,
    options?: { preferredWidth?: number; preferredMaxHeight?: number; align?: "right" | "left" },
  ): AnchoredPopoverPosition
  ```
  - Defaults: `preferredWidth = 320`, `preferredMaxHeight = 460`, `align = "right"`.
  - Margin `M = 8`, gap `G = 6`, height cap `Math.min(preferredMaxHeight, Math.max(0, Math.floor(viewport.height * 0.72)))`.
  - `width = Math.max(0, Math.min(preferredWidth, viewport.width - M * 2))` (clamps cleanly if `viewport.width < 16`).
  - Horizontal anchor: `align === "right" ? triggerRect.right - width : triggerRect.left`, clamped to `[M, Math.max(M, viewport.width - width - M)]`.
  - Available vertical space above (`triggerRect.top - M - G`) vs below (`viewport.height - triggerRect.bottom - M - G`). Flip `placement` if the preferred side has `< 220px` and the opposite side has strictly more space.
  - Set `maxHeight = Math.max(0, Math.min(cap, availableOnResolvedSide))` and compute exact `top` clamped to `[M, Math.max(M, viewport.height - maxHeight - M)]`.
- Replace `ModelSwitcher`'s inline `absolute right-0 z-40 w-80` popover with `createPortal(..., document.body)` using `position: fixed` and **`z-[45]`** (above the drawer and strictly **below** all `z-50` blocking modals such as `ConfirmDialog`, `BoardTemplateModal`, `CommandPalette`, and `CrashReporterModal`).
- Add a `popoverRef` and update the `document` `mousedown` outside-click listener (`src/conclave/ModelSwitcher.tsx:296-314`) to return early when **either** `containerRef.current?.contains(target)` **or** `popoverRef.current?.contains(target)` is true (prevents clicks inside the portaled popover from closing it before `onClick` fires).
- Reposition on `window` `resize` and capture-phase `scroll` while open (StrictMode-safe cleanup).
- Keep existing `useDismissLayer` (`DISMISS_PRIORITY.contextMenu`) registration with `{ occludesWebview: true }` so `Esc` closes it cleanly and docked webviews never cover it.
- Remove unused `getModelSwitcherPopoverPlacementClass` export (`src/conclave/ModelSwitcher.tsx:69-73`) and replace its unit test in `src/conclave/ModelSwitcher.test.ts:18,270-273` with thorough tests for `computeAnchoredPopoverPosition` (left-edge clip prevention at `360px` drawer, `placement: "up"` flip, narrow viewport `< 16px`, `align: "left"`, and right/bottom clamping).

### 3.3 Composer Hint Cleanup (`src/conclave/ConversationThread.tsx`)
- Replace the colliding inline `Shift+Enter newline · ↑ recall` / `Esc to stop · Enter queues follow-up` span beside `composerPlugin?.footerSlot` (`src/conclave/ConversationThread.tsx:1453-1457`, drawer density) with a compact `<button type="button">` `(i)` `Info` icon button (`aria-label="Composer keyboard shortcuts"`, `aria-expanded`, `aria-controls`):
  - Opens on **hover, keyboard focus, or click** (unlike hover-only Radix Tooltip), closes on pointer-leave (when not click-pinned), blur, outside click, or `Esc` (`useDismissLayer` at `DISMISS_PRIORITY.contextMenu`, `{ occludesWebview: true }`).
  - Renders portaled to `document.body` at **`z-[45]`** using `computeAnchoredPopoverPosition` (`preferredWidth: 240`, `align: "left"`, `placement: "up"`), displaying:
    - `Enter` — Send message (or queue follow-up while busy)
    - `Shift+Enter` — New line
    - `↑` — Recall previous prompt
    - `Esc` — Stop active turn
    - `/` — Slash commands
- Apply `min-w-0 shrink` layout constraints to the drawer composer footer row (and compact `ModelSwitcher` trigger `min-w-0 max-w-[140px] sm:max-w-[180px] truncate`) so `(i)` + `ModelSwitcher` + `Queue`/`Stop`/`Send` stay single-line and collision-free even at `AGENT_DRAWER_WIDTH_MIN = 360`.
- Keep existing textarea `placeholder` strings (`ConversationThread.tsx:1446-1447,1504-1507`) unchanged.

---

## 4. Slice 3 — Board Duplication (`#348`)

### 4.1 Rust `focus-core` Atomic Duplication Verb (`core/src/db/mod.rs`, `core/src/db/sync.rs`, `core/src/db/boards.rs`, `docs/store-verbs.md`)
- **Database concurrency & sync helper visibility:**
  - Add `PRAGMA busy_timeout = 5000;` in `Store::open` (`core/src/db/mod.rs:644-649`) so cross-connection writes wait cleanly instead of failing immediately with `SQLITE_BUSY`.
  - In `core/src/db/sync.rs`: widen `enqueue_sync_upsert_inner` (`:2225`) to `pub(super)` and add `pub(super) fn sync_device_id_strict(&self) -> Result<Option<String>, String>` (propagates `get_sync_account_state()?` DB errors fail-closed instead of swallowing them as Local-Only Mode).
- Add `DuplicateBoardOptions` (`#[derive(Debug, Clone, Copy, serde::Deserialize)]`, `#[serde(rename_all = "snake_case")]`):
  - `include_active_cards: bool`
  - `include_card_assignees_and_dates: bool` *(ignored unless `include_active_cards == true`)*
- Extract a private `Store::clone_board_inner(&self, source_board_id: i64, name: &str, group_id: i64, mode: CloneBoardMode) -> Result<Board, String>` shared by both existing `Store::copy_board` (preserving its exact legacy card-filter & post-commit outbox behavior) and new `Store::duplicate_board` (parameterizing `card_snapshots`'s `WHERE` clause and field clearing by `CloneBoardMode`):
  - `Store::duplicate_board(&self, source_board_id: i64, name: &str, group_id: Option<i64>, options: DuplicateBoardOptions) -> Result<Board, String>`
  - Validates trimmed `name` is non-empty, `name.chars().count() <= 120`, and contains no control characters (`ch.is_control()`, rejecting both ASCII and Unicode control chars).
  - Opens an explicit **`BEGIN IMMEDIATE`** transaction (`self.conn.transaction_with_behavior(TransactionBehavior::Immediate)` — **not** a bare `SAVEPOINT`, which starts a deferred write upgrade under WAL and bypasses `busy_timeout`).
  - Inside the `BEGIN IMMEDIATE` transaction:
    1. Reads `source` board and resolves `group_id = None` to `source.group_id`; validates target group exists and is non-deleted.
    2. Computes `position = COALESCE(MAX(position), -1) + 1` among non-deleted boards in target `group_id`.
    3. Inserts the new `boards` row.
    4. Clones all non-deleted `board_columns` from `source_board_id` in ascending `(position, id)` order, mapping `old_column_id -> new_column_id`. *(A 0-column source board is permitted and clones cleanly.)*
    5. If `options.include_active_cards` is `true`, selects only **active** cards whose `column_id` is in the mapped non-deleted columns (`deleted_at IS NULL AND archived_at IS NULL AND completed_at IS NULL`), ordered by `(position, id)`:
       - Sets `lane = mapped_column.name`, preserves `title`, `description`, `priority`, `position`.
       - Always clears `completed_at`, `archived_at`, `diablo_marked_at`, `diablo_synced_at`, `reminded_at`, `forgejo_ref`, `external_source`, `external_key`, `agent_pulse`, `pulse_note`, `pulse_updated_at` to `NULL` (never clones Mirrored Card links, Agent Pulse state, reminders, Diablo queue flags, or Forgejo refs).
       - If `options.include_card_assignees_and_dates` is `true`: copies `card_type`, `assignee`, `assignees_json`, `card_date`, `at_time`, `cadence`, `remind_minutes`.
       - Else: sets `card_type = 'simple'` and clears `assignee`, `assignees_json`, `card_date`, `at_time`, `cadence`, `remind_minutes` to `NULL`.
    6. Never clones completed cards, archived cards, `board_card_events` history, or `card_diablo_lines`.
    7. **Transactional sync outbox:** Call `let sync_device = self.sync_device_id_strict()?;`. If `Some(device_id)`, call `self.enqueue_sync_upsert_inner(...)` **inside the same `BEGIN IMMEDIATE` transaction** in strict parent-before-child order (new `Board`, then each `BoardColumn`, then each `BoardCard`) — propagating any error to roll back the entire transaction cleanly (zero silent drops). If `None` (Local-Only Mode), skip outbox enqueue cleanly.
    8. Commit transaction and return `self.board(new_id)`.
- Tauri command: `duplicate_board` in `src-tauri/src/commands/boards.rs` (via `state.with_store(...)`, enforcing `AppLockState::require_unlocked()?`) and **registered in `tauri::generate_handler![...]`** (`src-tauri/src/lib.rs:428-696`).
- `DeskHost` parity: add `duplicateBoard` to `BoardsHost` in `src/desk/slices.ts`, `src/desk/tauri/slices.ts`, and `src/desk/preview/boards.ts` (reusing a shared private clone helper with `copyBoard` in preview), covered by `src/desk/deskSlices.test.ts`.
- Update `docs/store-verbs.md` in the same commit with `duplicate_board`.

### 4.2 UI Entry Points (`src/boards/BoardTemplateModal.tsx`, `src/BoardPane.tsx`)
1. **`BoardTemplateModal.tsx`:**
   - Wrap modal overlay in `createPortal(..., document.body)` with `max-h-[85vh]` overflow scroll (existing `DISMISS_PRIORITY.blockingModal` registration at line 82 already defaults `occludesWebview: true`).
   - Reset tab/name/error/options cleanly on close/re-open, and disable backdrop/Esc/Cancel close while `busy === true` (ignoring stale completion if unmounted).
   - Extend `BoardTemplateModalProps`:
     ```ts
     type BoardTemplateModalProps = {
       open: boolean;
       groups: readonly BoardGroup[];
       boards: readonly BoardRecord[];
       activeBoardId: number | null;
       initialGroupId: number | null;
       initialTab?: "templates" | "duplicate";
       initialSourceBoardId?: number | null;
       onClose: () => void;
       onCreated: (board: BoardRecord) => void;
     };
     ```
   - Add a 2-tab source switcher at the top: **`Templates`** (existing Built-in + Custom templates) and **`Duplicate Existing`**.
   - In **`Duplicate Existing`**:
     - If `boards.length === 0`, show a concise empty state (`"No boards to duplicate yet — create one from a template first."`) with submit disabled.
     - Source board `<select>` (grouped/labeled `"Group · Board"`), defaulting to `initialSourceBoardId ?? activeBoardId ?? boards[0]?.id ?? null`.
     - Board Name input: auto-prefills `formatDuplicateBoardName(source.name)` (trims and truncates base so `"<base> Copy"` is `<= 120` chars) when switching to `Duplicate Existing` or changing source **unless** the user has manually edited the name. Switching back to `Templates` resets an unedited auto-prefill back to `"New Board"`.
     - Target Group selector (defaults to source board's `group_id`).
     - Clone scope checkboxes:
       - `[x] Columns` (checked & disabled/locked on — displays live column preview chips loaded via `desk.listColumns(sourceBoardId)` with loading shimmer, inline error, and stale-response cancellation guard via request nonce/effect cleanup).
       - `[ ] Active cards` (unchecked by default).
       - `[ ] Include assignees & dates` (indented, disabled & unchecked unless `Active cards` is checked).
2. **Board Sidebar Right-Click Menu (`src/BoardPane.tsx`):**
   - Add `Duplicate…` action directly below `Rename` inside the `menu.kind === "board"` branch of `BoardPaneMenu` (`src/BoardPane.tsx:103,937-948`).
   - Bump the board menu viewport bottom clamp in `src/BoardPane.tsx:93` from `200` to `236` (so `Delete` never clips with the extra item).
   - Clicking `Duplicate…` opens `<BoardTemplateModal>` (`src/BoardPane.tsx:979-987`) directly on `initialTab="duplicate"` with `initialSourceBoardId={menu.id}` (note `PaneMenu` uses `id`, not `boardId`) and `initialGroupId={sourceBoard.group_id}`.
   - Pass `boards` and existing `openId` (`src/BoardPane.tsx:152`) as `activeBoardId` to `<BoardTemplateModal>` for normal `+ New board` opens as well.

---

## 5. Slice 4 — Boards Multi-Select & Bulk Action Dock (`#349`)

### 5.1 Pure Selection Controller (`src/boards/boardSelection.ts`, `src/boards/boardSelection.test.ts`)
- Add named constant `cardSelection: 120` to `DISMISS_PRIORITY` in `src/hooks/use-global-shortcuts.tsx:23-31` (between `cardDetailPane: 100` and `agentDrawer: 200`).
- Multi-select applies strictly when `view === "active"` (Completed and Archive views keep their existing controls, including `archiveChecked` at `BoardsRoom.tsx:732`).
- Maintain ephemeral state in Boards Room:
  - `selectedCardIds: ReadonlySet<number>`
  - `selectionAnchor: { columnId: number; swimId: string; cardId: number } | null`
  - Cleared automatically when switching boards, switching views (`active`/`completed`/`archive`), or pressing `Esc`.
  - Prune stale IDs whenever board cards refresh.
- **Selection gestures:**
  1. **`Ctrl+Click` / `Cmd+Click`** on a card: toggles that card in `selectedCardIds` and sets `selectionAnchor` to `{ columnId, swimId, cardId }`. Does not open/switch the right-hand card inspector (if an inspector is already open, leaves it untouched).
  2. **`Shift+Click`** on a card: if `selectionAnchor` exists and matches **both** `columnId` and `swimId`, selects the contiguous range of visible cards in that exact `(columnId, swimId)` cell between `selectionAnchor.cardId` and the clicked card (`Ctrl/Cmd` also held = union with existing selection; otherwise replaces). If no matching anchor exists, selects just the clicked card and sets the anchor. Leaves inspector untouched.
  3. **Marquee drag** on empty board/column canvas background:
     - Starts **only** when `event.button === 0` and `pointerdown` originates on non-interactive empty canvas/column backdrop (`data-board-canvas` / `data-column-backdrop` — never on a card, button, input, drag handle, or column header; card HTML5 drag-and-drop stays 100% intact).
     - Captures pointer (`setPointerCapture`), activates marquee box after a `6px` deadzone, and cleans up on `pointerup`, `pointercancel`, `lostpointercapture`, `window` `blur`, or `Esc` mid-drag.
     - While a marquee drag is actively running, register a temporary `useDismissLayer` at `DISMISS_PRIORITY.blockingModal` (or a capture-phase `keydown` listener calling `preventDefault()` + `stopPropagation()`) so `Esc` aborts the drag cleanly without stopping a streaming agent turn (`250`) or closing the Agent Drawer (`200`).
     - Suppresses the trailing `click` event immediately following a completed marquee drag (`> 6px`) so releasing the mouse does not clear the newly selected set.
     - Pure hit-test helper `intersectMarqueeRect(marqueeRect, cardRects)` (operating in scroll-adjusted board-content coordinates so auto-scroll near edges stays accurate) selects every visible card whose bounding box intersects the marquee rectangle (`Shift` or `Ctrl/Cmd` held = union; otherwise replaces).
     - Renders a translucent themed selection rectangle (`pointer-events-none`, semantic `--primary` border/fill tokens).
  4. **Keyboard shortcuts (extending `BoardKeyAction` and `resolveBoardKeyAction` in `src/boards/boardController.ts:181-186,1150-1200`):**
     - `Ctrl/Cmd+A` returns `"select-all"` **only** when `view === "active"`, `!isEditable` (`<input>`, `<textarea>`, `<select>`, `contentEditable`), `!hasBlockingModal`, `!hasAnyOpenDismissOverlay` (no open `searchBar`, `boardOverlay`, or `contextMenu` layer), `!hasConfirmDialog`, `!hasQueuePrompt`, and `document.activeElement` is **not** inside `[data-agent-drawer]` or `[data-card-inspector]` (add those two `data-*` attributes on `AgentDrawer` and the card inspector container); selects all visible cards in **non-collapsed** columns.
     - `Esc` clears `selectedCardIds` via `useDismissLayer` registered at `DISMISS_PRIORITY.cardSelection` (`120`, above `cardDetailPane: 100`, below `agentDrawer: 200` and `activeTurnStop: 250`).
- **Visual precedence:** When a card is in `selectedCardIds`, apply a distinct selection ring (`ring-2 ring-primary bg-primary/8`) plus a subtle top-right checkmark badge that visually supersedes the single-card `cursorId` focus ring while remaining legible alongside an open inspector's `panelId` border.

### 5.2 Floating Bulk Action Dock (`src/boards/BulkActionDock.tsx`)
- Renders portaled to `document.body` (fixed bottom-center of the Boards Room viewport) whenever `view === "active"` and `selectedCardIds.size > 0`.
- **Webview occlusion rule:** The dock bar itself does **not** register `occludesWebview: true` (so docked native webviews stay visible while selecting). Only **open** sub-popovers (`Move Column`, `Priority`, `Assignees`) and `ConfirmDialog` register with `useDismissLayer` at `DISMISS_PRIORITY.boardOverlay` (`300`) / `blockingModal` (`500`) with `{ occludesWebview: true }`.
- Controls:
  1. **Selection count badge** (`N selected`) + **Clear (`Esc`)** button.
  2. **Move Column** popover — pick any column on the active board (if all selected cards are already in that column, button stays disabled with `"Already in <Column>"`); preserves each card's co-assignees 2–5.
  3. **Priority** popover — exports and reuses `QUICK_PRIORITIES` (`src/boards/CardPickers.tsx:325`) plus `PRIORITY_VALUES` / `readPriority` (`src/boards/boardModel.ts`), custom `1–99` input, and `Clear priority`.
  4. **Assignees** popover — extracts a clean inline `AssigneeRosterPanel` subcomponent from `src/boards/AssigneePicker.tsx` (omitting `onDeleteCustom`, outer trigger button, and nested `DISMISS_PRIORITY.contextMenu` layer) wrapped with explicit mode tabs: **Add**, **Replace**, or **Clear all**. In **Add** mode, **disable submit** and display an inline warning naming the first offending card if adding the chosen slugs would push any selected card past the 5-assignee cap.
  5. **Complete** button — marks selected cards completed (advances recurring cards with a date via existing `advance_date`; if any selected repeating card lacks a `card_date`, opens existing `ConfirmDialog` warning that those cards will simply finish without rescheduling before calling IPC). Dock exposes **Complete** only (active view contains non-completed cards only).
  6. **Archive** button — archives all selected cards; opens existing `ConfirmDialog` when `selectedCardIds.size >= 5`.
- **`ConfirmDialog` snapshot & inspector hygiene:** Snapshot `{ boardId, cardIds }` when opening a bulk `ConfirmDialog`, auto-cancel the dialog on board/view switch, and close the Card Inspector (`panelId`) if the open card is in the archived or completed set.
- **Post-mutation selection rule:** Clear selection after `Move Column`, `Complete`, and `Archive`. Keep selection open after `Priority` and `Assignees` so users can chain priority + assignee edits in two clicks (with 1-click `Clear` / `Esc`).
- Busy/disabled state while an IPC mutation is in flight; errors rendered via `sanitizeDiagnosticsText`; success feedback via Boards Room's `role="status"` bar summarizes in plain language (e.g., `"Updated 7 cards — set priority P1"`, appending `"(2 unchanged)"` when `skipped_count > 0`).

### 5.3 Rust `focus-core` Atomic Bulk Verb (`core/src/db/cards.rs`, `docs/store-verbs.md`)
- Define IPC contracts with exact serde casing:
  ```rust
  #[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
  #[serde(rename_all = "snake_case")]
  pub enum BulkAssigneeMode {
      Add,
      Replace,
      Clear,
  }

  #[derive(Debug, Clone, serde::Deserialize)]
  #[serde(tag = "kind", rename_all = "snake_case")]
  pub enum BulkCardPatch {
      MoveColumn { column_id: i64 },
      SetPriority { priority: Option<i64> },
      UpdateAssignees { mode: BulkAssigneeMode, assignees: Vec<String> },
      SetCompleted { completed: bool },
      Archive,
  }

  #[derive(Debug, Clone, serde::Serialize)]
  pub struct BulkCardUpdateResult {
      pub updated_count: usize,
      pub skipped_count: usize,
      pub cards: Vec<BoardCard>, // full list_board_cards(board_id) matching existing board commands
  }
  ```
- Add `Store::bulk_update_board_cards(&self, board_id: i64, card_ids: &[i64], patch: BulkCardPatch) -> Result<BulkCardUpdateResult, String>`:
  - **Input bounds & dedupe (before transaction):**
    - Reject if raw `card_ids.is_empty()` or **raw `card_ids.len() > 200`** (DoS bound before scanning/allocating).
    - Deduplicate `card_ids` preserving first-seen order (prevents `[id, id]` double-advancing a recurring card!).
    - For `SetPriority { priority: Some(p) }`, reject unless `(1..=99).contains(&p)`.
    - For `UpdateAssignees`: **reject raw `assignees.len() > 5` before calling `normalize_assignees`** (closes the `HashSet::with_capacity(raw.len())` pre-allocation DoS in `core/src/db/sync_codec.rs:475`). For `Clear`, require `assignees.is_empty()`. For `Add`, reject `assignees.is_empty()` (empty add is an invalid no-op). For `Replace`, allow `assignees` of length `1..=5` (use `Clear` to remove all assignees — reject empty `Replace` so intent stays explicit).
  - **Transaction & validation (`BEGIN IMMEDIATE` — `self.conn.transaction_with_behavior(TransactionBehavior::Immediate)`):**
    - Verify every ID in `card_ids` exists, belongs to `board_id`, is `deleted_at IS NULL`, and is `archived_at IS NULL` — **fail-closed** with an explicit error if any card is missing, belongs to another board, is deleted, or is archived.
    - For `MoveColumn { column_id }`, verify `column_id` belongs to `board_id` and is `deleted_at IS NULL`.
    - For `UpdateAssignees { mode: Add }`, compute union with each card's existing assignees; if any card would exceed 5 assignees, **fail-closed** returning an error naming that card's title (zero partial updates!).
  - **No-op & `skipped_count` semantics:**
    - Cards already in the desired state (same `column_id`, same `priority`, identical normalized assignee list, already `completed_at IS NOT NULL` for `completed: true`, etc.) are counted in `skipped_count` without emitting redundant history or outbox rows.
    - All other cards are mutated and counted in `updated_count`.
  - **Single-pass `MoveColumn` (O(N)):** Append moved cards not already in `column_id` (ordered by their original `(position, id)`) starting at `COALESCE(MAX(position), -1) + 1` where `column_id = ?1 AND deleted_at IS NULL` (includes archived rows so positions never collide on restore). Source-column positions are left untouched (no existing rows shifted, zero quadratic rewrites). Preserve each card's co-assignees 2–5 untouched, and record a `"column"` event using the authoritative `board_columns.name` (from -> to).
  - **Cadence reuse:** Reuse `advance_date` (`core/src/db/cards.rs:2160`) via a non-nesting private helper for `SetCompleted` (preserving existing `set_board_card_completed` field behavior).
  - **Transactional sync outbox (zero silent drops):**
    - Call `let sync_device = self.sync_device_id_strict()?;` inside the `BEGIN IMMEDIATE` transaction.
    - For each mutated card, insert its `board_card_events` row via a throwing helper `record_event_in_tx(...) -> Result<i64, String>` (**do not** call `self.record()`, which calls `maybe_enqueue_sync_upsert` and swallows errors).
    - When `sync_device` is `Some(device_id)`:
      - First verify the parent board and target column have non-empty `sync_id` (fail-closed rolling back the tx if missing — never stamp `sync_hlc` with zero outbox row!).
      - Enqueue `EntityType::BoardCard` **before** `EntityType::BoardCardEvent` (so the card's `sync_id` is guaranteed stamped before encoding the event!).
      - Propagate any `enqueue_sync_upsert_inner` error so the entire `BEGIN IMMEDIATE` transaction rolls back cleanly.
    - When `sync_device` is `None` (Local-Only Mode), skip outbox enqueue cleanly.
  - Commit and return `BulkCardUpdateResult { updated_count, skipped_count, cards: self.list_board_cards(board_id)? }`.
- Tauri command: `bulk_update_board_cards` in `src-tauri/src/commands/boards.rs` (via `state.with_store(...)`, enforcing `AppLockState::require_unlocked()?`) and **registered in `tauri::generate_handler![...]`** (`src-tauri/src/lib.rs:428-696`).
- `DeskHost` parity: add `bulkUpdateBoardCards` to `BoardsHost` in `src/desk/slices.ts`, `src/desk/tauri/slices.ts`, and `src/desk/preview/boards.ts`, covered by `src/desk/deskSlices.test.ts`.
- Update `docs/store-verbs.md` in the same commit with `bulk_update_board_cards`.

---

## 6. UI Surface Contract

References: `DESIGN.md`, `skills/ui-ux-standards/SKILL.md`, `skills/ui-ux-best-practices/SKILL.md`.
- **Theme & Skin Parity:** All new UI (`BulkActionDock`, marquee rectangle, `Duplicate Existing` tab, `AgentDrawer` resize handle, portaled `ModelSwitcher`, `(i)` shortcut popover) uses semantic CSS tokens (`bg-popover`, `border-border`, `text-popover-foreground`, `bg-primary`, `--desk-radius`) so it adapts across Light/Dark Quiet palettes and all 14 Warhammer 40K faction skins.
- **Portaling & Dismiss Stack:** `ModelSwitcher` popover (`z-[45]`), `(i)` shortcut popover (`z-[45]`), `BulkActionDock` open sub-popovers (`z-[45]` / `boardOverlay`), `ConfirmDialog` (`z-50`), and `BoardTemplateModal` (`z-50`) portal to `document.body` (`max-h-[85vh]`) and register with `DismissStackProvider` (`{ occludesWebview: true }`). The passive `BulkActionDock` bar itself does not set `occludesWebview: true`.
- **Interactive States:** Every new async action (`bulkUpdateBoardCards`, `duplicateBoard`, live column preview fetch) displays clear busy/disabled states, inline error banners (using `sanitizeDiagnosticsText`), and plain-language feedback.
- **Accessibility & Keyboard:**
  - `AgentDrawer` resize handle has `role="separator"`, `aria-orientation="vertical"`, `aria-valuemin`/`aria-valuemax`/`aria-valuenow`, and full keyboard resizing.
  - `(i)` composer hint button is a `<button type="button">` with `aria-label` and hover/focus/click-accessible popover.
  - Marquee selection preserves `Tab` focus order and card `Enter` open; `Ctrl/Cmd+Click`, `Shift+Click`, and `Ctrl/Cmd+A` provide full non-drag selection.
- **CSS & Motion Hygiene:** Zero `transition-all`, zero layout-property transitions (`width`/`height`/`top`/`left`), zero `innerHTML` sinks; `node scripts/ui-slop-check.mjs --full-tree` must remain at `0` hard violations.

---

## 7. Trust & Privacy Boundary

References: `skills/security-standards/SKILL.md`, `AGENTS.md` architecture invariants.
- **AppLock Enforcement:** Both new Tauri IPC commands (`bulk_update_board_cards`, `duplicate_board`) route through `HostState::with_store`, enforcing `AppLockState::require_unlocked()?` fail-closed.
- **Input Validation & DoS Bounds:** Backend verifies `board_id`/`source_board_id`/`group_id`/`column_id` ownership, rejects `name` > 120 chars or containing control chars (`char::is_control()`), rejects raw `card_ids.is_empty()` or raw `card_ids.len() > 200` before deduplicating, checks `priority` in `1..=99`, rejects raw `assignees.len() > 5` before allocating in `normalize_assignees`, and enforces explicit empty-list rules per `BulkAssigneeMode`.
- **URL Slug Validation (`#120`):** `validate_agent_endpoint_path` runs `has_raw_traversal` first, delegates exact `/p/<slug>/v1` splitting (rejecting interior empty segments and multiple trailing slashes, preserving casing) to `focus_core::parse_profile_endpoint_path`, and validates via `validate_profile_slug`.
- **AppImage Env Validation (`#327`):** `resolve_appimage_gst_env` validates absolute non-symlink `APPDIR` and verifies every fallback directory/scanner exists (executable non-symlink file for scanner) before mutating env vars with an explicit `// SAFETY:` comment before GTK/threads start.
- **Diagnostics Redaction (`#327`):** Intentional-teardown entries log only static slot label and WebKit termination reason enum — zero user content, URLs, or tokens.
- **No New External Network, MCP Tool, or Package Surface:** Zero new npm or Cargo dependencies; zero new network endpoints; zero new MCP tools.

---

## 8. Data & Persistence Boundary

References: `skills/database-standards/SKILL.md`.
- **SQLite Concurrency & Atomicity:**
  - Add `PRAGMA busy_timeout = 5000;` in `Store::open` (`core/src/db/mod.rs`).
  - Both `Store::bulk_update_board_cards` and `Store::duplicate_board` execute inside explicit `BEGIN IMMEDIATE` transactions (`TransactionBehavior::Immediate`) using non-nesting inner helpers so partial writes and deferred write-upgrade `SQLITE_BUSY` failures are impossible.
- **Sync Invariants:**
  - No schema migrations required (zero new tables or `UNIQUE` constraints on natural keys).
  - When `sync_device_id_strict()?` returns `Some(device_id)`, both verbs verify non-empty parent `sync_id`s, call `enqueue_sync_upsert_inner(...)` **inside the same `BEGIN IMMEDIATE` transaction** in strict parent-before-child order (`board` → `board_column` → `board_card` → `board_card_event`), and roll back on any failure (zero silent outbox drops). In Local-Only Mode (`None`), outbox enqueue is skipped cleanly.
  - Bulk column moves preserve co-assignees 2–5 (never using `place_board_card`).
- **Store Verb Registry:** `docs/store-verbs.md` updated in the same commit with `duplicate_board` and `bulk_update_board_cards`.
- **Gate:** `node scripts/db-hygiene-check.mjs --full-tree` must remain at `0` hard violations.

---

## 9. Tracer-Bullet Implementation Slices & Verification

1. **Slice 1 (Rust Stability & `#120`):** `APP_EXITING` + per-slot `closing_labels` inside `docked_webview::{close,open,park}`, `.build().run(...)` + trailing `Ok(())` in `lib.rs`, `perform_quit`/`restart_desk_app` (`set_allow_exit(true)`)/`CloseRequested` wiring, `bundleMediaFramework: true` + validated `APPDIR` GStreamer fallback in `main.rs`, `PRAGMA busy_timeout = 5000` in `core/src/db/mod.rs`, strict `parse_profile_endpoint_path` (`#120`) in `core/src/db/agents.rs` & `src-tauri/src/hermes/auth.rs` (new `mod tests`), plus unit tests.
2. **Slice 2 (Agent Drawer `#323`):** `agentDrawerWidthPx` + non-inverting `clampAgentDrawerWidth` in `src/desk/roomUiState.ts`, drag-resizable handle in `src/AgentDrawer.tsx` (removing `w-[410px] max-w-[92vw]`, adding `data-agent-drawer`), shared `computeAnchoredPopoverPosition` + portaled `z-[45]` `ModelSwitcher.tsx` (with `popoverRef` outside-click fix & removing `getModelSwitcherPopoverPlacementClass`), accessible `z-[45]` `(i)` shortcut popover beside `composerPlugin?.footerSlot` in `src/conclave/ConversationThread.tsx`, plus unit tests.
3. **Slice 3 (Board Duplication `#348`):** `sync_device_id_strict` & `pub(super) enqueue_sync_upsert_inner` in `core/src/db/sync.rs`, shared `clone_board_inner` + `BEGIN IMMEDIATE` `Store::duplicate_board` in `core/src/db/boards.rs` + `docs/store-verbs.md` + `duplicate_board` Tauri command & `generate_handler![]` registration + `DeskHost`/preview parity + portaled `BoardTemplateModal.tsx` (`Templates` / `Duplicate Existing` tabs + live column chips) + `Duplicate…` action & updated clamp (`236`) in `src/BoardPane.tsx`, plus Rust & TS tests.
4. **Slice 4 (Boards Multi-Select & Bulk Dock `#349`):** `BEGIN IMMEDIATE` `Store::bulk_update_board_cards` (raw cap, dedupe, `record_event_in_tx`, parent-before-child transactional outbox) in `core/src/db/cards.rs` + `docs/store-verbs.md` + `bulk_update_board_cards` Tauri command & `generate_handler![]` registration + `DeskHost`/preview parity + `DISMISS_PRIORITY.cardSelection = 120` + `src/boards/boardSelection.ts` + `resolveBoardKeyAction` extension + `AssigneeRosterPanel` extraction + exported `QUICK_PRIORITIES` + `src/boards/BulkActionDock.tsx` + `src/boards/BoardsRoom.tsx` integration (`data-card-inspector`, `ConfirmDialog` snapshot, inspector close on archive/complete), plus Rust & TS tests.

### Required Verification Suite
- `cargo test --workspace`
- `cargo deny check` *(required on Valdorian Desk per Factory guide)*
- `bun test`
- `bun run build`
- `node scripts/ui-slop-check.mjs --full-tree`
- `node scripts/db-hygiene-check.mjs --full-tree`
- `node scripts/pre-push-leak-check.mjs`
