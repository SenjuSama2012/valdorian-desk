# Goldfish Stranger-Read Report: `v0.12.0` Wave 1

- **Spec Path:** `docs/specs/v0-12-wave-1-stability-and-boards-power.md`
- **Branch:** `feat/v0-12-wave-1-stability-and-boards-power`

---

## Round 1

- **Fence:**
  - **IS:** Wave 1 of `v0.12.0`: (1) Linux `WebKitWebProcess` intentional-shutdown crash guard + AppImage GStreamer plugin fallback + documented NVIDIA exit race (`#327`), (2) Forgejo `#120` `/p/<slug>/v1` endpoint slug parser deduplication, (3) resizable `AgentDrawer` + portaled viewport-clamped `ModelSwitcher` popover + `(i)` composer shortcut hint (`#323`), (4) atomic `Store::duplicate_board` with `Templates` / `Duplicate Existing` modal & sidebar `Duplicate…` menu (`#348`), and (5) Boards multi-select (marquee drag, `Ctrl/Cmd+Click`, `Shift+Click`, `Ctrl/Cmd+A`, `Esc`) + floating `BulkActionDock` + atomic `Store::bulk_update_board_cards` (`#349`).
  - **IS NOT:** Wave 2 Lyceum Vault/Markdown (`#262`, `#211`), Wave 3 Theme transitions (`#307`) & `v0.12.0` version bump, dead-code cleanup (`#22`, `#25`), or sync server changes.
- **Reader Status:**
  - Naive (Cold Builder): `completed` (2 Blockers, 6 Majors, 4 Minors)
  - Skeptic (YAGNI & Duplication): `completed` (2 Blockers, 4 Majors, 5 Minors, 2 Nits)
  - Hostile (Break-It & 7-Point AppSec): `completed` (3 Blockers, 7 Majors, 3 Minors)
- **Round 1 Verdict:** **FAIL — proceeding to Round 2 after autonomous fixes.** (No `Hand back` items required — every finding had a single codebase-verified or safe-default fix.)

### Deduplicated Round 1 Findings & Triage

| ID | Severity | Readers | Summary | Move | Fix Applied |
| --- | --- | --- | --- | --- | --- |
| G1-01 | **Blocker** | Skeptic, Hostile, Naive | `BEGIN IMMEDIATE` / `sync_outbox` atomicity contradicted `Store::open` (no `busy_timeout`) and `maybe_enqueue_sync_upsert` (post-commit, no-op in Local-Only Mode, swallows errors). | **Fix** | Specified `PRAGMA busy_timeout = 5000;` in `core/src/db/mod.rs`, `SAVEPOINT` + non-nesting inner helpers matching `Store`, and strict `enqueue_sync_upsert_in_tx` (only no-op when `sync_device_id()` is `None`; errors roll back the savepoint). |
| G1-02 | **Blocker** | Skeptic, Hostile, Naive | `Store::bulk_update_board_cards` contradicted itself (`skipped_count` vs fail-closed), missed dedupe before `<= 200` / recurring advance, `assignees.len() <= 5` raw cap, `Add` overflow policy, archived-card rule, serde casing, move ordering, `cards` return shape, and O(N·M) `move_board_card` storm. | **Fix** | Fully specified `#[serde(tag = "kind", rename_all = "snake_case")]`, `dedup` before `<= 200`, raw `assignees.len() <= 5` cap, fail-closed on missing/wrong-board/archived cards and `Add` overflow `> 5`, `skipped_count` = no-op cards, `cards` = full `list_board_cards(board_id)`, single-pass O(N+M) column shift, and non-nesting inner SQL helpers. |
| G1-03 | **Blocker** | Hostile, Skeptic, Naive | `app_exiting` guard cited non-existent `attach_web_process_terminated_handler`, omitted `.build().run(...)` refactor, missed `tray::perform_quit`, `restart_desk_app`, and `perform_lock_now`, misstated `CloseRequested` (already closes children unconditionally), and latched permanently on prevented `ExitRequested`. | **Fix** | Cited real functions (`register_gtk_web_process_recovery`, `static STATE`), specified `.build(...).run(|app, event| ...)` refactor, wired `app_exiting` in `perform_quit`, `restart_desk_app`, non-tray `CloseRequested`, and `RunEvent::Exit` (never permanently on prevented `ExitRequested`), plus explicit per-slot `closing` flag for intentional tray-minimize / AppLock closes. |
| G1-04 | **Blocker** | Hostile, Naive | `resolve_appimage_gst_env` lacked `APPDIR` absolute/non-symlink validation, conflated dir vs file existence predicate, omitted multi-dir `:` join / multi-arch fallback / executable check, `Some("")` handling, and `// SAFETY:` requirement. | **Fix** | Specified exact pure signature (`dir_exists` + `file_exists` + `AppImageGstEnvPlan`), absolute non-symlink `APPDIR` guard, preserve `Some("")`, `:`-joined existing dirs, x86_64/aarch64 Arch+Debian fallbacks, and explicit `// SAFETY:` block before GTK/threads start. |
| G1-05 | **Blocker** | Naive, Skeptic, Hostile | Direct delegation to `focus_core::extract_profile_slug_from_url` relaxes `validate_agent_endpoint_path` (full URL vs path, lowercases slug, accepts `//p//foo//v1`, skips `validate_profile_slug`). | **Fix** | Mandated strict shared `focus_core::parse_profile_endpoint_path(path: &str) -> Option<&str>` (rejects empty interior segments, preserves casing); `extract_profile_slug_from_url` lowercases on top; `validate_agent_endpoint_path` keeps `has_raw_traversal` first and runs `validate_profile_slug`. |
| G1-06 | **Blocker** | Naive, Skeptic, Hostile | Board Sidebar context menu & `BoardTemplateModal` live in `src/BoardPane.tsx` (not `src/boards/BoardsRoom.tsx`); missing `BoardTemplateModalProps` & column preview loader; `BoardTemplateModal` does not currently portal. | **Fix** | Corrected file target to `src/BoardPane.tsx`, defined full `BoardTemplateModalProps` additions, specified `desk.listColumns(sourceBoardId)` loading/error/stale-request guard, and added explicit `createPortal(..., document.body)` requirement. |
| G1-07 | **Major** | Skeptic, Naive, Hostile | `Store::duplicate_board` duplicated `copy_board`; omitted `lane`, `group_id = None`, `position`, `name` control-char check, `else`-branch clearing of Diablo/reminder/forgejo/Mirrored Card fields, `card_type`, deleted-column filter, and 0-column boards. | **Fix** | Extracted private `clone_board_inner` shared by `copy_board` and `duplicate_board` (and preview helper), resolved `group_id = None` to `source.group_id`, computed `COALESCE(MAX(position), -1) + 1`, rejected ASCII control chars, set `lane = mapped_column.name`, always cleared Mirrored Card/Pulse/Diablo/reminder/forgejo fields on duplicated cards, filtered active cards to non-deleted mapped columns, allowed 0-column source boards. |
| G1-08 | **Major** | Naive, Skeptic, Hostile | Boards Multi-Select lacked `swimId` in anchor, `view === "active"` / collapsed-column scoping, exact `DISMISS_PRIORITY`, sub-popover-only `occludesWebview: true`, `Ctrl/Cmd+A` guards, marquee `button === 0`/cancel/click-suppression/auto-scroll, inspector ring precedence, and inline draft question at L109. | **Fix** | Specified `selectionAnchor: { columnId, swimId, cardId }`, active-view-only scoping, skip collapsed columns in `Ctrl/Cmd+A`, selection-clear priority `120` (above `cardDetailPane: 100`, below `agentDrawer: 200` / `activeTurnStop: 250`), `occludesWebview: true` on open sub-popovers only, extended `resolveBoardKeyAction` with editable/modal/drawer guards, locked marquee cleanup/click suppression, reused `readPriority`/`PRIORITY_VALUES` and `AssigneePicker`, cited `ConfirmDialog`, and settled post-mutation clear rule declaratively. |
| G1-09 | **Major** | Naive, Hostile, Skeptic | Portaled `ModelSwitcher` breaks existing `containerRef` outside-click check; omitted `computeModelPopoverPosition` return shape / flip / `z-index` / `< 16px` guard / `getModelSwitcherPopoverPlacementClass` disposition. | **Fix** | Added `popoverRef` to outside-click check, defined `ModelPopoverPosition` return shape + flip + `z-[60]` + `< 16px` guard + StrictMode cleanup, and removed unused `getModelSwitcherPopoverPlacementClass` (+ updated test). |
| G1-10 | **Major** | Hostile, Naive | `AgentDrawer` width clamp inverts when `viewportWidth < 450`; missed `pointercancel`/`lostpointercapture`/`blur` cleanup and removing `w-[410px] max-w-[92vw]`. | **Fix** | Fixed clamp (`maxWidth = Math.min(760, Math.max(0, Math.floor(viewportWidth * 0.8)))`, `effectiveMin = Math.min(360, maxWidth)`), added full drag cancellation cleanup, and noted removing hardcoded width classes. |
| G1-11 | **Minor** | Skeptic, Naive | Wrong slot name `composerModelSlot` (actual: `composerPlugin?.footerSlot`), `360px` footer crowding, `(i)` popover accessibility/dismiss vs Radix `tooltip.tsx`. | **Fix** | Updated to `composerPlugin?.footerSlot`, added `min-w-0 shrink` rules for `360px`, specified click+hover+focus `(i)` popover registered with `DismissStackProvider` (replacing inline hint only, keeping textarea placeholders). |
| G1-12 | **Minor** | Skeptic | Missing `tauri::generate_handler![...]` registration for `bulk_update_board_cards` and `duplicate_board`. | **Fix** | Added explicit registration requirement in `src-tauri/src/lib.rs`. |
| G1-13 | **Minor** | Naive | `BoardTemplateModal` tab-switch `boardName`, 120-char truncation, and empty-boards state. | **Fix** | Specified cleanly in Section 4.2. |
| G1-14 | **Minor** | Naive | Slice numbering swap between Sections 4–5 and Section 9. | **Fix** | Ordered Sections 4 (`#348` Slice 3) and 5 (`#349` Slice 4) to match Section 9. |
| G1-15 | **Nit** | Skeptic | Third `/p/<slug>/v1` regex in `src/conclave/ModelSwitcher.tsx:151`. | **Drop** | Out of `#120`'s Rust-only fence. |

### 7-Point Hostile Security Pass (Round 1)
1. **Injection & Untrusted LLM Output:** Pass (parameterized SQL only; zero raw HTML/SVG sinks).
2. **Access Control, Auth & Listeners:** Pass (`HostState::with_store` enforces `AppLockState::require_unlocked()?`; transactional `board_id` ownership verification).
3. **SSRF & Webview/Sandbox Escape:** Fixed via **G1-05** (strict `parse_profile_endpoint_path` + `has_raw_traversal` + `validate_profile_slug`).
4. **Filesystem, Symlinks & TOCTOU:** Fixed via **G1-04** (`APPDIR` absolute non-symlink validation + candidate existence checks).
5. **Crypto, Deserialization, Archives & Bounds:** Fixed via **G1-01/G1-02/G1-07/G1-10** (raw `assignees.len() <= 5` cap before `HashSet::with_capacity`, `card_ids` dedupe + `<= 200`, `name` control-char check, `viewportWidth < 450` clamp).
6. **AI-Agent & MCP Safety:** N/A (no new MCP tools exposed).
7. **Secrets, Logging & Personal-Data Hygiene:** Pass (static slot + reason enum only in shutdown log; `sanitizeDiagnosticsText`; atomic outbox enqueue errors fail closed).

---

## Round 2 (Final Verification Round)

- **Fence:** Unchanged from Round 1.
- **Reader Status:**
  - Naive (Cold Builder): `completed` (0 Blockers, 4 Majors, 5 Minors, 1 Nit)
  - Skeptic (YAGNI & Duplication): `completed` (0 Blockers, 2 Majors, 6 Minors, 2 Nits)
  - Hostile (Break-It & 7-Point AppSec): `completed` (1 Blocker, 7 Majors, 7 Minors, 1 Nit)

### Deduplicated Round 2 Findings & Triage

| ID | Severity | Readers | Summary | Move | Resolution |
| --- | --- | --- | --- | --- | --- |
| G2-01 | **Blocker** | Hostile | Bare `SAVEPOINT` starts a `DEFERRED` write upgrade under WAL, bypassing `PRAGMA busy_timeout = 5000` (`database-standards` Hard No-Go #2). | **Fix** | Switched both `Store::duplicate_board` and `Store::bulk_update_board_cards` to explicit `TransactionBehavior::Immediate` (`BEGIN IMMEDIATE`). |
| G2-02 | **Major** | Hostile, Skeptic, Naive | `sync_device_id` and `enqueue_sync_upsert_inner` are module-private in `core/src/db/sync.rs`; `self.record()` swallows `board_card_event` outbox errors; `encode_row -> Ok(None)` silently skips when parent `sync_id` is `NULL`; `board_card` must enqueue before `board_card_event`; `is_sync_active()` fails open on DB error. | **Fix** | Widened `enqueue_sync_upsert_inner` to `pub(super)`, added fail-closed `pub(super) sync_device_id_strict() -> Result<Option<String>, String>`, added throwing `record_event_in_tx`, mandated parent `sync_id` verification and strict parent-before-child outbox order inside `BEGIN IMMEDIATE`. |
| G2-03 | **Major** | Hostile, Skeptic, Naive | Clearing `mark_slot_closing(label, false)` synchronously after `close()` races async GTK `web-process-terminated`; missed `window_label`, `open()` stale-window closes, and `park(..., clear_page: true)`. | **Fix** | Moved `closing_labels: HashSet<&'static str>` handling inside `docked_webview::{close,open,park}` covering both `child_label` and `window_label`; cleared flags strictly on recreation inside `open()`. |
| G2-04 | **Major** | Hostile | `ModelSwitcher` `z-[60]` sits above `z-50` blocking modals (`ConfirmDialog`, `BoardTemplateModal`, `CommandPalette`, `CrashReporterModal`). | **Fix** | Changed portaled `ModelSwitcher` and `(i)` shortcut popover to `z-[45]`. |
| G2-05 | **Major** | Hostile | `Store::bulk_update_board_cards` lacked a raw `card_ids.len() > 200` cap before deduplication (IPC DoS). | **Fix** | Mandated rejecting raw `card_ids.is_empty()` or raw `card_ids.len() > 200` before deduplicating. |
| G2-06 | **Major** | Hostile, Naive | Permanent `APP_EXITING` latch in `CloseRequested` contradicted `ExitRequested` rule; `TrayState::None` unhandled; `restart_desk_app` lacked `tray.set_allow_exit(true)`; `lib.rs::run()` needs trailing `Ok(())`. | **Fix** | Checked `should_minimize_on_close()` first (treating `None` as closing), relied on `mark_slot_closing` inside `docked_webview::close` instead of latching `APP_EXITING` in `CloseRequested`, added `set_allow_exit(true)` + child close to `restart_desk_app`, added trailing `Ok(())` to `lib.rs::run()`. |
| G2-07 | **Major** | Hostile | `BulkActionDock` `ConfirmDialog` lacked `{ boardId, cardIds }` snapshot & board-switch cancel; `Archive` left open Card Inspector orphaned. | **Fix** | Mandated dialog snapshot, auto-cancel on board/view switch, and closing `panelId` when archived/completed. |
| G2-08 | **Major** | Hostile | `Esc` mid-marquee-drag hit `activeTurnStop (250)` / `agentDrawer (200)` instead of aborting drag. | **Fix** | Mandated active-drag-only `useDismissLayer` at `DISMISS_PRIORITY.blockingModal` (or capture-phase `keydown` stop). |
| G2-09 | **Major** | Skeptic, Naive | `AssigneePicker` lacked an exported inline panel (`onDeleteCustom`, outer trigger, nested `DISMISS_PRIORITY.contextMenu`), and overflow UX said "disabling submit or prompting user". | **Fix** | Specified extracting inline `AssigneeRosterPanel` and declaratively disabling submit with inline warning naming the first offending card. |
| G2-10 | **Major** | Naive, Hostile | `MoveColumn` ambiguity (source compaction vs gaps, `"column"` vs `"position"` events, `board_columns.name` vs `current.lane`, `MAX(position)` including archived rows). | **Fix** | Appends at `COALESCE(MAX(position), -1) + 1` where `column_id = ?1 AND deleted_at IS NULL` (includes archived rows), leaves source-column positions untouched, records `"column"` event with authoritative `board_columns.name`. |
| G2-11 | **Minor** | Skeptic, Naive | `BoardPane.tsx` uses `menu.id` (not `menu.boardId`), needs `menu.kind === "board"` guard, height clamp `200` → `236`, and existing `openId`. | **Fix** | Corrected all four details in Section 4.2. |
| G2-12 | **Minor** | Hostile, Skeptic, Naive | Empty `assignees: []` rules per mode; `/v1//` trailing slash consistency; `Ctrl/Cmd+A` non-modal dismiss overlay guard; `char::is_control()` wording; `BoardTemplateModal` busy/reset state; stray draft fragment; `auth.rs` needs `mod tests`. | **Fix** | Settled every item cleanly in the spec. |
| G2-13 | **Minor** | Skeptic | Legacy `Store::copy_board` uses bare `SAVEPOINT` and post-`RELEASE` `maybe_enqueue_sync_upsert`. | **File Follow-Up** | Filed Forgejo issue **`#146`** (`goldfish-followup`) to keep Wave 1 focused without altering legacy Cut/Copy/Paste behavior. |
| G2-14 | **Minor** | Skeptic | Shared viewport-clamping geometry helper between `ModelSwitcher` and `(i)` shortcut popover. | **Fix** | Extracted shared `computeAnchoredPopoverPosition` in Section 3.2/3.3. |
| G2-15 | **Nit** | Skeptic, Naive | Named `DISMISS_PRIORITY.cardSelection: 120`, reuse exported `QUICK_PRIORITIES`, clarify `BoardsRoom` `role="status"` bar. | **Fix** | Folded into Section 5. |

### 7-Point Hostile Security Pass (Round 2)
1. **Injection & Untrusted LLM Output:** Pass (parameterized SQL only; zero HTML/SVG sinks; no LLM output renderer).
2. **Access Control, Auth & Listeners:** Pass (`HostState::with_store` enforces `AppLockState::require_unlocked()?`; transactional ownership checks; DoS cap fixed in G2-05).
3. **SSRF & Webview/Sandbox Escape:** Pass (strict `parse_profile_endpoint_path` + `has_raw_traversal` + single trailing slash; `z-[45]` stacking fix in G2-04).
4. **Filesystem, Symlinks & TOCTOU:** Pass (`APPDIR` absolute non-symlink validation + regular executable non-symlink scanner checks).
5. **Crypto, Deserialization, Archives & Bounds:** Pass (`card_ids.len() <= 200` before dedupe, `assignees.len() <= 5` before `normalize_assignees`, `name.chars().count() <= 120`, `char::is_control()` rejection).
6. **AI-Agent & MCP Safety:** N/A (zero new MCP tools exposed).
7. **Secrets, Logging & Personal-Data Hygiene:** Pass (static slot + reason enum only in shutdown log; `sanitizeDiagnosticsText`; fail-closed transactional outbox enqueue).

---

### Final Gate Verdict

**Pass.**

- **Spec SHA-256:** `5933dc77360235d29503ab6246db5a0f36fdc78cb755b2f54eb92a3274b69024`
- **Filed `goldfish-followup` Issues:** `#146`
- **Fixes Applied:** All Round 1 (`G1-01`–`G1-14`) and Round 2 (`G2-01`–`G2-12`, `G2-14`–`G2-15`) defects resolved cleanly in `docs/specs/v0-12-wave-1-stability-and-boards-power.md`. Zero unresolved Blockers or Majors. Spec hygiene verified (zero process residue or open working rules).
