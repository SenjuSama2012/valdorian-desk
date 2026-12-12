# Phase 13 — Docked Browser Final Fix, G9 Zoom & Ultrawide Studio, PipeWire Audio Picker, Desk Field Manual & Tier 3 Polish

**Status:** Goldfish-Verified Spec (Round 2 TRIPLE CLEAN — 0 Blockers, 0 Majors)  
**Target Version:** `v0.9.0`  
**Tracking Cards / Issues:** Local Desk Cards `#176` (final nail), `#201`, `#202` (verified already landed in `AGENTS.md`), `#194`, `#195`, `#157`, `#133`, `#115`, `#42`, `#96`, plus Forgejo `#85` (`review-followup`) and shakedown items (Global Zoom, Ultrawide Studio Mode, Desk Field Manual + What's New + Release History + README/MCP verbiage sync, Calendar mini-month dots + `Ctrl+K` Calendar capture, Transfer-to-Board grouped picker, Lyceum `[` / `[[` auto-pair & wikilink picker).

---

## 1. Fence (In Scope vs. Out of Scope)

### In Scope
1. **Track A — Docked Browser Final Fix (`#176`) & G9 GPU Speed Default (`#201`):**
   - Fix `src/components/EmbeddedWebviewDock.tsx`: track explicit `closed` state (set only by `close()`/`dispose()`, cleared by `open()`) + `openingUrl` state; **never** call `closeSlot()` when a newer `open()` supersedes an in-flight `open()`, and guard `useEffect([active, url])` against duplicate `open()` while `isOpening()` for the same URL. Subscribe bounds sync to `appZoom` so native child webviews recalibrate immediately after zoom changes.
   - Persist preferred presentation mode (`"embedded"` vs `"window"`) per browser slot (`"research"` | `"calibre"`) in `roomUiState.ts`: default `forceWindow` inside `useEmbeddedWebview` from `roomUiState.browserPreferredMode[slot] === "window"` when omitted (`useResearchBrowser.ts` passes `opts?.forceWindow` directly rather than `mode === "window"`), and persist only on explicit Pop Out / Re-dock toggles.
   - Fix `src-tauri/src/docked_webview.rs`: compute main container dimensions from `main_win.inner_size()` (converted via `scale_factor`, falling back to `main_wv.bounds()` only if `inner_size()` fails) rather than `wry`'s stale `1440×900` `size_request()`. On Linux GTK3 (adding Linux-only direct dep `gtk = "0.19"`, already resolved in `src-tauri/Cargo.lock` with zero new crate downloads), `use gtk::prelude::WidgetExt;` to call `gtk_wv.queue_draw()` and `if let Some(gdk_win) = gtk_wv.window() { gdk_win.raise(); }` (inherent `gdk::Window::raise()` method) after `add_child`, `set_bounds`, and `set_visible(true)`.
   - **G9 GPU Speed Default + Opt-In Linux Compatibility Mode (`#201`):**
     - In `src-tauri/src/main.rs`: keep `__NV_DISABLE_EXPLICIT_SYNC=1` default, **stop** forcing `WEBKIT_DISABLE_DMABUF_RENDERER=1` unconditionally on NVIDIA; instead read opt-in flag `<app_data_dir>/disable_dmabuf` (accepting `$XDG_DATA_HOME` / `$HOME` only when non-empty and `Path::is_absolute()`, verifying `!is_symlink() && is_dir()` on `<app_data_dir>` AND `!is_symlink() && is_file()` on `disable_dmabuf`) via pure helper `dmabuf_renderer_value(current_env, flag_file_present)` before GTK starts (with `// SAFETY:` comment; explicit user env var always wins).
     - Expose Tauri IPC `get_linux_compat_mode` / `set_linux_compat_mode(enabled: bool)` (`src-tauri/src/commands/system.rs`, `AppLockState::require_unlocked()?`, symlink-safe atomic `OpenOptions::create_new(true)` `0o600` + `sync_all()` + `fs::rename` on enable, non-symlink file check + `fs::remove_file` on disable, generic error strings) wired into **Settings → Diagnostics** (`src/settings/DiagnosticsSection.tsx`, canonical home, with loading/error states and restart note).
     - In `src-tauri/src/docked_webview.rs` (`register_gtk_web_process_recovery`), track termination timestamps in a bounded 30-second sliding window (`VecDeque<Instant>`, cap 8): if `>= 3` terminations occur within 30s and `app.try_state::<Arc<crate::auth::AppLockState>>().is_some_and(|l| !l.is_locked())`, emit a static payload (`{ slot: label }`) via `app.emit_to("main", "desk://webview-crash-loop", ...)` (throttled once per 60s), wired through `DeskHostEvents` (`"webview-crash-loop"`) so Shell displays a calm one-click toast pointing directly to **Settings → Diagnostics → Linux Compatibility Mode**.

2. **Track B — Global App Zoom, Ultrawide Studio Mode & PipeWire / Dictation (`#194`, `#195`):**
   - **Global App Zoom (`80%`–`150%`, step `5%`, default `100%`):**
     - Tauri IPC `set_app_zoom(factor: f64) -> Result<f64, String>` (`src-tauri/src/commands/system.rs`, enforcing `AppLockState::require_unlocked()?`, rejecting `!factor.is_finite()` BEFORE `.clamp(0.80, 1.50)`, calling `app.get_webview("main")?.set_zoom(clamped)`), plus CSS preview fallback (clearing `document.documentElement.style.fontSize = ""` when `appZoom === 1.0` so existing `data-text` preference is preserved).
     - Persisted in `roomUiState.ts` (`appZoom: number`), wired to global keyboard shortcuts `Ctrl+=` / `Ctrl++` (allowing `shiftKey` for `+`), `Ctrl+-`, `Ctrl+0` placed ahead of `hasBlockingModal`/`editable` guards in `src/hooks/use-global-shortcuts.tsx`, zoom controls in `src/settings/PreferencesSection.tsx`, and a responsive compact zoom pill in `src/components/DeskStatusBar.tsx` (hidden at `<= 640px`).
   - **Ultrawide Studio Mode:**
     - Persisted in `roomUiState.ts` (`ultrawideStudio: boolean`, default `false`). Sets `document.documentElement.dataset.deskLayout = ultrawideStudio ? "ultrawide" : "standard"` (`src/shell.css`), unlocking `max-w-[2200px]` studio containers at wide breakpoints (`>= 1536px` so narrow/zoomed screens never clip or overflow horizontally) across Home (3-column studio grid), Boards, Focus, Calendar, and Lyceum, and defaulting PDF 2-page spread (`#157`) ON when `pdfTwoPageSpread === null`.
   - **PipeWire / OS Audio Device Selector (`#194`):**
     - Extend `src-tauri/src/media.rs`: add bounded `run_wpctl(args: &[&str]) -> Result<String, String>` (`Stdio::piped()` stdout / `Stdio::null()` stderr, `256 KiB` stdout cap, `2s` deadline with `kill()`+`wait()`, concurrency bounded via 2-permit `tokio::sync::Semaphore` around `spawn_blocking`).
     - Parse `wpctl status` on Linux (`Audio` → `Sinks:`, `Sources:`, and `Filters:` nodes tagged `[Audio/Sink]` / `[Audio/Source]`, excluding internal `.split` / `superwhisper_muffle` helper nodes, stripping control/bidi chars, capping name `<= 128` chars and list `<= 64`) into `AudioDeviceInfo { id: u32, name: String, kind: String, is_default: bool }`.
     - Validate `target_sink` strictly via `validate_wpctl_target`: `None` or `"@DEFAULT_AUDIO_SINK@"` → `"@DEFAULT_AUDIO_SINK@"`; otherwise strictly 1–6 ASCII digits parsing to `u32` with `id >= 1`.
     - Expose `list_audio_devices() -> AudioDevicesSnapshot` and add optional `target_sink: Option<String>` to existing `media_volume_get`, `media_volume_set`, and `media_volume_toggle_mute` (`src-tauri/src/commands/focus.rs`, `AppLock`-gated, `spawn_blocking`).
     - Wire through `MediaStatusProvider` (`src/focus/mediaStatus.tsx`), `src/components/status-bar/MediaWidget.tsx`, and `src/FocusRoom.tsx`: persist `preferredAudioSinkName: string | null` in `roomUiState.ts`, resolve against `listAudioDevices()` on startup/refresh, and retry `"@DEFAULT_AUDIO_SINK@"` on stale sink ID before ever marking `volumeSupportedRef = false`.
   - **Dictation Companion Hook (`#195`, read-only v1):**
     - Add `detect_dictation_companion() -> DictationStatusDto` (`src-tauri/src/commands/system.rs`, `AppLock`-gated, `spawn_blocking`): splits `$PATH` via `std::env::split_paths`, skips empty/relative/`ParentDir` entries, caps `<= 64` dirs, checks `symlink_metadata` + safe `canonicalize` + `is_file()` + Unix execute bit `(mode & 0o111) != 0` for `superwhisper` and `voxtype`, returning static tool names only (never OS paths, zero execution/installs).
     - Render a **Dictation & Voice** card in `src/settings/PreferencesSection.tsx` (loading/error/detected states + button opening the **Desk Field Manual → Dictation** section).

3. **Track C — Desk Field Manual (Help Wiki), Plain-Language Release History, `README.md` & MCP Verbiage Sync:**
   - **Desk Field Manual (`src/help/fieldManualData.ts` + `src/help/FieldManualModal.tsx`):**
     - Accessible via a **Field Manual** button in `src/Shell.tsx` sidebar right above Themes/Settings AND via `F1` shortcut (when not inside a blocking modal).
     - Portaled to `document.body`, `role="dialog"`, `aria-modal="true"`, `useDismissLayer(..., { occludesWebview: true })`, initial focus on search input, focus restoration on close, keyboard-navigable sidebar tabs, React text nodes only (zero `dangerouslySetInnerHTML`), literal case-insensitive `toLowerCase().includes(...)` search (query capped `<= 200` chars, zero `new RegExp`) with `"No guide entries match '<query>'"` empty state + **Clear search**.
     - **Dynamic "What's New" & Inline Version Badges:** Every guide entry carries `sinceVersion: string`. Entries matching the active app version render a WCAG AA **`NEW · v0.9.0`** badge and auto-populate the **"What's New"** section directly under **Quick Start**; older entries show a subtle muted version stamp.
     - **Plain-Language "Release History" Section** at the bottom of the sidebar mirroring `RELEASE_HIGHLIGHTS` (`src/settings/releaseHighlights.ts`) in everyday plain language with optional collapsible technical notes.
   - **Repo `README.md` & Desk MCP Verbiage Sync:**
     - Refresh `README.md` in plain language covering all rooms, E2EE sync, Hermes MCP, and install instructions.
     - Audit `src-tauri/src/mcp/tools.rs` descriptions/schemas (including `move_board_card_to_board`, multi-assignees, Kanban mirroring, `reorder_focus_lines`, and Calendar `duration_minutes` with ID/metadata-only audit summaries via `finish_multi_mutation`) and refresh `src/settings/McpSection.tsx` setup guidance if stale.

4. **Track D — Shakedown Polish, Forgejo `#85`, `AGENTS.md` `#202` & Tier 3 Power-Ups (`#42`, `#157`, `#133`, `#115`, `#96`):**
   - **Calendar Event Duration & Proportional Time Blocks (`#42`, SQLite `v38`):**
     - `core/src/db/schema.rs`: `migrate_v38()` checks `if self.table_exists("calendar_events") && !self.column_exists("calendar_events", "duration_minutes")` and runs `ALTER TABLE calendar_events ADD COLUMN duration_minutes INTEGER`.
     - Canonical `pub fn validate_calendar_duration(duration: Option<i64>) -> Result<Option<i64>, String>` enforcing `1..=1440` fail-closed across `add_calendar_event`, `update_calendar_event` (`core/src/db/calendar.rs`), `SyncCodec::decode_payload(EntityType::CalendarEvent, ...)` (`core/src/db/sync_codec.rs`), `Store::apply_calendar_event` (`core/src/db/sync.rs`), and Desk MCP calendar tools.
     - Update `CalendarEvent` (`core/src/db/mod.rs`), `CalendarEventPayload` (`#[serde(default, skip_serializing_if = "Option::is_none")]`) + `SyncCodec::encode_row` (`core/src/db/sync_codec.rs`), `src-tauri/src/commands/calendar.rs`, `docs/store-verbs.md`, and `DeskClient`/`tauriAdapter`/`previewAdapter`.
     - `src/calendar/calendarModel.ts` + `src/Calendar.tsx`: duration selector (`None`, `30m`, `1h`, `1.5h`, `2h`, `3h`); refactor Week/Day 24-hour grids into per-day `position: relative` columns of height `24 * HOUR_ROW_PX` behind an absolutely positioned timed-block layer with start-minute offset, midnight clamp `min(duration, 1440 - startMin)`, minimum height, and side-by-side overlap lane layout; plus **Mini-Month Event Indicator Dots** (distinct dots on days with events or dated cards, separate from selected-day border).
   - **`Ctrl+K` Calendar Quick-Add (`src/components/CommandPalette.tsx`):** When typing `+ <text>`, offer both **Create Board Card** and **Add Calendar Event** (using `parseQuickCapture` date/time preview).
   - **Transfer-to-Board Grouped Picker (`src/boards/BoardsRoom.tsx`):** Pass `groups={boardGroups}` into `TransferCardPopover` and group boards under `<optgroup>` headers by Board Group name (plus `"Ungrouped"`).
   - **Lyceum Obsidian `[` / `[[` Auto-Pair & Outline Heading Drag-Reorder (`#133`):**
     - `src/lyceum/CodeMirrorEditor.tsx`: `EditorView.inputHandler` guarded by `if (view.state.readOnly || text !== "[") return false;` outside `computeFencedLines()` and inline backticks: first `[` inserts `[]` (`[|]`), second `[` inside `[|]` inserts `[]` (`[[|]]`) and triggers wikilink popup; `applyWikiItem` consumes up to 2 trailing `]` immediately after cursor (`sliceDoc(cursor, cursor + 2)`) so selecting a note produces `[[Title]]` cleanly; also make the `LyceumEditorPanes.tsx` Word Goal pill clearer.
     - `src/lyceum/lyceumModel.ts` + `src/lyceum/LyceumInspectorRail.tsx`: update `extractHeadings` to skip both ` ``` ` and `~~~` fences; add linear-time `reorderMarkdownHeadingSection(markdown, fromIndex, toIndex)` and wire `onReorderHeading` with drag-to-reorder (suppressing trailing click) + `↑`/`↓` keyboard buttons (hidden/disabled when `activeBuffer.readOnly`).
   - **Library PDF Two-Page Spread & Native Outline Drawer (`#157`, `src/library/LocalBookViewer.tsx`):**
     - Dual independent awaited `RenderTask` refs (cancelling and awaiting both before re-render so `pdfjs` never throws canvas concurrency errors), spread-aware `Fit Width` (`2 * page1Width + gap`), `overflow-x-auto`, per-page `onMouseUp` location tagging (`page:${pageNum}` vs `page:${pageNum + 1}`), spread-aware `ArrowLeft`/`ArrowRight` & `Next` disabled state (`twoPageSpread ? pageNum + 1 >= pageCount : pageNum >= pageCount`).
     - Collapsible **PDF Outline** drawer (`Escape` close, empty state `"No table of contents in this PDF"`): traverse `docRef.current.getOutline()` bounded to `MAX_OUTLINE_DEPTH = 16`, `MAX_OUTLINE_ITEMS = 500`, explicitly ignoring `item.url` / `item.unsafeUrl`, resolving only valid integer `0 <= pageIndex < numPages` (`pageIndex + 1` for 1-based viewer), stripping control/bidi chars `<= 200` chars, React text nodes only.
   - **Focus Drag-and-Drop Reordering (`#115`):**
     - Add `Store::reorder_focus_lines(&self, ordered_ids: &[i64]) -> Result<Vec<FocusLine>, String>` (`core/src/db/focus.rs`, rejecting duplicate IDs and oversized slices `> 512`, single transaction rewriting `position` + `maybe_enqueue_sync_upsert("focus_line", id)` for changed rows + `docs/store-verbs.md`), IPC `reorder_focus_lines` (`src-tauri/src/commands/focus.rs`), MCP `reorder_focus_lines` (`ToolClass::Write`, metadata-only audit `{"count": N}`), and `DeskClient.reorderFocusLines` (emitting `focus-changed`).
     - Wire drag-to-reorder (with drag-then-click suppression) + `↑`/`↓` keyboard controls on Focus Sheet lines (persisted via `desk.reorderFocusLines`) and Today's Board Queue (persisted via `writeTodayQueue`).
   - **Home Inline Priority Reordering & Quick-Complete (`#96`):**
     - Add pure `planPrioritySwap(ordered, cardId, delta)` in `src/home/homeModel.ts` handling ties, gaps, and `1..=99` bounds safely; wire inline quick-complete (`desk.setBoardCardCompleted(card.id, true)` with `Ctrl+Z` undo branching on `card.cadence !== null && card.card_date !== null` to restore `card_date` via `setBoardCardDate`, otherwise calling `setBoardCardCompleted(card.id, false)`) and `↑`/`↓` priority bump with per-card in-flight lock & error toast.
   - **Housekeeping (`#85` + `#202`):**
     - Forgejo `#85`: wrap `errorMessage(err)` in `sanitizeDiagnosticsText` in `src/Home.tsx:474-478, 494-498`, track `archivedLoadError` inline warning in `src/boards/EditColumnsModal.tsx:355`, and update `src/ChatRoom.tsx:1121-1126` approval badge to `text-amber-800 dark:text-amber-300`.
     - Card `#202`: already folded into `AGENTS.md` (verify-only during implementation).

### Out of Scope
- Zero `sync-server` changes (opaque `calendar_event` envelopes already carry `duration_minutes` seamlessly).
- Zero new npm packages; zero new downloaded Rust crates (Linux-only `gtk = "0.19"` is already resolved in `src-tauri/Cargo.lock`).
- No blind installation of external dictation binaries (`#195` is read-only detection + setup tips).

---

## 2. Explicit `DeskClient` / `DeskHostEvents` / `previewAdapter.ts` Parity Table

Every new Tauri IPC command and event routes strictly through `DeskHost` (`src/desk/client.ts`, `src/desk/types.ts`, `src/desk/eventBus.ts`, `src/desk/tauriAdapter.ts`, `src/desk/previewAdapter.ts`):

| Method / Event | Rust IPC / Store Seam | Preview Adapter Behavior |
|---|---|---|
| `getLinuxCompatMode(): Promise<boolean>` | `commands/system.rs` (`AppLock`) | Returns in-memory boolean (`false`) |
| `setLinuxCompatMode(enabled: boolean): Promise<boolean>` | `commands/system.rs` (`AppLock`) | Updates in-memory boolean |
| `setAppZoom(factor: number): Promise<number>` | `commands/system.rs` (`AppLock`) | Clamps `0.8..1.5`, returns clamped |
| `listAudioDevices(): Promise<AudioDevicesSnapshot>` | `commands/focus.rs` → `media.rs` (`AppLock`, `spawn_blocking`) | Returns `{ supported: false, devices: [] }` |
| `mediaVolumeGet(targetSink?: string \| null)` | `commands/focus.rs` (`AppLock`, `spawn_blocking`) | Accepts optional arg, returns stub |
| `mediaVolumeSet(volume: number, targetSink?: string \| null)` | `commands/focus.rs` (`AppLock`, `spawn_blocking`) | Accepts optional arg, returns stub |
| `mediaVolumeToggleMute(targetSink?: string \| null)` | `commands/focus.rs` (`AppLock`, `spawn_blocking`) | Accepts optional arg, returns stub |
| `detectDictationCompanion(): Promise<DictationStatusDto>` | `commands/system.rs` (`AppLock`, `spawn_blocking`) | Returns `{ detected_tool: null, candidates_checked: ["superwhisper", "voxtype"] }` |
| `reorderFocusLines(orderedIds: number[]): Promise<FocusLineRecord[]>` | `commands/focus.rs` → `Store::reorder_focus_lines` (`AppLock`) | Reorders in-memory focus lines, emits `focus-changed` |
| `addCalendarEvent(..., durationMinutes?: number \| null)` | `commands/calendar.rs` → `Store::add_calendar_event` (`AppLock`) | Stores `duration_minutes` on preview event |
| `updateCalendarEvent(..., durationMinutes?: number \| null)` | `commands/calendar.rs` → `Store::update_calendar_event` (`AppLock`) | Updates `duration_minutes` on preview event |
| Event `"webview-crash-loop"` (`{ slot: string }`) | `docked_webview.rs` `emit_to("main", "desk://webview-crash-loop", ...)` | Registered in `DeskHostEvents`, `eventBus.ts`, `tauriAdapter.ts`, `previewAdapter.ts` |

---

## 3. UI Surface Contract (`skills/ui-ux-standards/SKILL.md`)

- **Modals & Overlays:** `FieldManualModal` portals to `document.body` (`max-h-[85vh]`, internal scrollable body), `role="dialog"`, `aria-modal="true"`, `useDismissLayer(..., { occludesWebview: true })`, initial focus on search input, keyboard-navigable sidebar tabs, focus restoration on close. `PDF Outline` drawer supports `Escape` close.
- **Loading, Empty & Error States:**
  - `FieldManualModal`: explicit `"No guide entries match '<query>'"` empty state with **Clear search**.
  - `PDF Outline`: explicit `"No table of contents in this PDF"` empty state.
  - `AudioDevicePicker`: loading state, inline `wpctl` error fallback, 0-sinks empty state, and `"System audio selection requires Linux PipeWire (wpctl)"` when unsupported.
  - `Linux Compatibility Mode` toggle (`DiagnosticsSection.tsx`): loading state while fetching, inline error banner on failure, clear restart notice.
  - `Dictation & Voice` card (`PreferencesSection.tsx`): loading/error/detected states + working action button opening **Desk Field Manual → Dictation** (zero dead clicks).
  - `EditColumnsModal` (`#85`): inline `archivedLoadError` warning banner when archived-card load fails.
- **Responsive Overflow & 150% Zoom Safety:** Home's 3-column Ultrawide Studio grid activates only at `>= 1536px` (collapsing cleanly on narrow or 150%-zoomed viewports); `DeskStatusBar` zoom pill hides at `<= 640px`; `PdfViewer` 2-page spread uses `overflow-x-auto`.
- **Drag-Then-Click Suppression:** Focus line drag-reorder (`#115`) and Lyceum Outline heading drag-reorder (`#133`) suppress trailing click on drag end and provide `↑` / `↓` keyboard alternatives.
- **Contrast & Shortcuts:** `NEW` version badges and Chat approval badge (`#85`) use WCAG AA tokens (`text-amber-800 dark:text-amber-300` / `text-emerald-800 dark:text-emerald-300`). Zoom shortcuts (`Ctrl+=`/`Ctrl++`/`Ctrl+-`/`Ctrl+0`) run ahead of `hasBlockingModal`/`editable` guards in `resolveGlobalShortcut`.

---

## 4. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

- **AppLock Enforcement:** `get_linux_compat_mode`, `set_linux_compat_mode`, `set_app_zoom`, `list_audio_devices`, `media_volume_*`, `detect_dictation_companion`, `reorder_focus_lines`, and `calendar_events` duration commands all enforce `AppLockState::require_unlocked()?`. `desk://webview-crash-loop` checks `app.try_state::<Arc<AppLockState>>().is_some_and(|l| !l.is_locked())` before `emit_to("main", ...)`.
- **Filesystem Safety (`disable_dmabuf`):** `main.rs` requires absolute `$XDG_DATA_HOME`/`$HOME` and verifies `!is_symlink() && is_dir()` on `<app_data_dir>` + `!is_symlink() && is_file()` on `disable_dmabuf` (with `// SAFETY:` on `set_var`). `set_linux_compat_mode` uses `OpenOptions::create_new(true)` (`0o600`) + `sync_all()` + `fs::rename` and returns generic errors only.
- **Subprocess & PATH Safety (`wpctl` & Dictation):** `run_wpctl` enforces `Command::new("wpctl")` (no shell), `validate_wpctl_target` (`@DEFAULT_AUDIO_SINK@` or strictly 1–6 ASCII digits parsing to `1..=999_999`), `256 KiB` stdout cap drained on a helper thread so stalled stdout cannot block the `2s` `try_wait()` deadline loop (`kill()`+`wait()` on timeout), and 2-permit `Semaphore` around `spawn_blocking`. `detect_dictation_companion` scans `<= 64` absolute-only `$PATH` dirs (no `ParentDir`) in `spawn_blocking`, checks symlink-resolved regular executable files (`0o111`), and returns static tool names only (never OS paths).
- **SyncCodec Fail-Closed (`v38`) & MCP Audit:** Canonical `validate_calendar_duration` (`1..=1440`) enforced fail-closed in Store CRUD, `SyncCodec::decode_payload`, `Store::apply_calendar_event`, and MCP tools; MCP `add_calendar_event` / `update_calendar_event` log ID/metadata-only audit summaries via `finish_multi_mutation`.
- **Untrusted PDF Outlines & Prototype-Safe `localStorage`:** PDF outlines enforce `MAX_OUTLINE_DEPTH = 16`, `MAX_OUTLINE_ITEMS = 500`, ignore `url`/`unsafeUrl`, and render React text nodes only. All new `roomUiState.ts` fields (`appZoom`, `ultrawideStudio: boolean`, `pdfTwoPageSpread: boolean | null`, `browserPreferredMode`, `preferredAudioSinkName`) read via `getOwn`, check `Number.isFinite` on `appZoom`, restrict `browserPreferredMode` to `["research", "calibre"]`, and cap `preferredAudioSinkName` `<= 256` chars with no control chars.

---

## 5. Verification Plan

1. **Rust Core (`core`):** `cargo test --manifest-path core/Cargo.toml` (`migrate_v38`, unified `validate_calendar_duration` `1..=1440` CRUD + `SyncCodec` roundtrip/fail-closed + `apply_calendar_event`, `reorder_focus_lines` + sync outbox).
2. **Sync Server (`sync-server`):** `cargo test --manifest-path sync-server/Cargo.toml` (zero regressions).
3. **Tauri Backend (`src-tauri`):** `cargo test --manifest-path src-tauri/Cargo.toml` (`dmabuf_renderer_value` with compat flag, `parse_wpctl_audio_devices`, `validate_wpctl_target`, `calibrate_bounds`, `detect_dictation_companion` PATH filtering, MCP calendar duration + redacted audit).
4. **Glass Frontend:** `bun test` (`EmbeddedWebviewDock` superseded-`open()` non-close regression, `roomUiState` zoom/ultrawide/audio/browserMode allowlist, `fieldManualData` `What's New` + literal search, `reorderMarkdownHeadingSection` + `extractHeadings` `~~~` fence skip, `calendarModel` proportional overlap/midnight clamping, `homeModel` `planPrioritySwap`, `CodeMirrorEditor` `applyWikiItem` trailing `]]` consumption) + `bun run build`.
5. **Security & Leak Gate:** `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` (`0 findings`).
