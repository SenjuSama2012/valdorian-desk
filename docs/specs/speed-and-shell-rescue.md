# Spec: Speed, Shell Rescue & Modular Desk Status Bar (Track 1)

## 1. Problem & Goals

After updating to `v0.2.1`, Valdorian Desk exhibits whole-app mouse-hover lag and sluggish room switching on Linux (even in `Quiet` paint, and worse in `Custodes` paint). Root-cause diagnosis and architecture review identified five compounding causes:

1. **Linux `GtkFixed` main window (`v0.2.1`):** `src-tauri/src/lib.rs` switched the main window from a standard `WebviewWindow` to `WindowBuilder` + `add_child(WebviewBuilder)` so GTK uses `GtkFixed`.
2. **Custodes `backdrop-filter: blur(4px)`:** `src/styles/globals.css` applies `backdrop-filter: blur(4px)` to 10+ simultaneous `.custodes-framed` cards over a full-screen `.webp` backdrop, causing expensive WebKitGTK hover repaints.
3. **5-second `busctl` subprocess storm & no-op context updates:** `src/focus/ambientAudio.tsx` polls `src-tauri/src/media.rs` every 5s globally (forking `1 + 3*N` synchronous `busctl` processes per poll) and emits a fresh context object even when unchanged.
4. **Shell-wide 2Hz timer ticks & per-keystroke listener churn:** `src/focus/focusTimer.tsx` ticks `remainingSec` at 500ms inside the same context as slow controls, and `src/conclave/deskScope.tsx` tears down and re-registers Tauri's `desk://store-changed` listener on every route, card, or `dirty` change.
5. **Monolithic Desk Status Bar (`src/components/DeskStatusBar.tsx`, 889 lines):** Subscribes to all global providers at once, anchors popovers in a fixed corner, lacks click-outside and `×` close controls, and supports only arrow-button reordering.

### Goals
- Restore `v0.2.0`-level snappy hover and room-switch responsiveness on Linux.
- Deepen the shell background-activity and event-subscription seams (Architecture Candidate #1) so each Desk Status Bar widget owns its own narrow subscription.
- Deliver anchored, dismissible Desk Status Bar popovers and HTML5 drag-and-drop widget reordering.

### Fence
- **IS:** Linux `WebviewWindow` + companion-window fix (including `research_browser.rs` URL-userinfo/broadcast hardening); removing Custodes card `backdrop-filter`; splitting Web Audio soundscapes from visibility-gated/diffed MPRIS2 polling and collapsing `media.rs` `busctl` calls; splitting `FocusTimerProvider` clock leaf; single-mount domain-filtered `DeskScopeProvider`; decomposing `DeskStatusBar` into per-widget modules with anchored popovers, click-outside/`×` close, and HTML5 drag-and-drop reordering.
- **IS NOT:** Splitting `src-tauri/src/lib.rs` or `DeskClient` (Track 2); Settings nav pane or diagnostics redaction (Track 2); Boards card navigation (Track 2); Hermes/Conclave turn-stream extraction, placeholder agent cleanup, or `docked_webview` unification (Track 3); Login/2FA or multi-device sync (Track 4). No SQLite schema or `core/src/db/` Store verbs are added or changed.

---

## 2. Technical Design

### 2.1 Linux Main Window & Companion Webviews (`src-tauri/src/lib.rs`, `research_browser.rs`, `calibre_browser.rs`)
- In `src-tauri/src/lib.rs` setup:
  - Under `#[cfg(target_os = "linux")]`, create the `"main"` window using `tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::default()).title("Valdorian Desk").inner_size(1440.0, 900.0).build()?` so GTK uses native single-webview compositing without `GtkFixed`.
  - Under `#[cfg(not(target_os = "linux"))]`, preserve the existing `WindowBuilder` + `add_child(WebviewBuilder::new("main", ...).auto_resize(), ...)` path for docked child webviews on macOS/Windows.
- In `src-tauri/src/research_browser.rs` (`open_research_browser`) and `src-tauri/src/calibre_browser.rs` (`open_calibre_browser`):
  - Under `#[cfg(target_os = "linux")]`, skip the `main_win.add_child(...)` docked-child branch and proceed directly to the existing companion `WebviewWindowBuilder` branch (returning `Ok("window".to_string())`).
  - **Hardening `research_browser.rs` to match Security Standards:**
    - In `validate_research_url`, reject embedded URL credentials (`!parsed.username().is_empty() || parsed.password().is_some()`) and reject IPv4 broadcast (`ip.is_broadcast()`, both on `Host::Ipv4` and IPv4-mapped IPv6 `to_ipv4_mapped()`).
    - Add a `strip_userinfo(url: &Url) -> String` helper (matching `calibre_browser.rs`) and apply it before every `"desk://research-url"` IPC emission.
  - **Preserving existing companion-window guards:**
    - `research_browser.rs` keeps `validate_research_url` on `on_navigation` and `on_new_window(|_, _| NewWindowResponse::Deny)`.
    - `calibre_browser.rs` keeps `is_url_allowed_for_config` on `on_navigation`, `strip_userinfo` on emitted URLs, and its existing `on_new_window` handler (navigating allowlisted same-origin targets in-place within `WINDOW_LABEL` before returning `NewWindowResponse::Deny`).
    - Both companion windows receive zero Tauri IPC capabilities.
  - `bounds` and `set_visible` commands remain safe no-ops when operating in companion-window mode (matching existing `let Some(webview) = app.get_webview(CHILD_LABEL) else { return Ok(()); }` behavior).

### 2.2 Custodes Paint Compositing (`src/styles/globals.css`)
- Remove `backdrop-filter: blur(4px);` from `html[data-paint="custodes"] .custodes-framed`.
- Increase `.custodes-framed` surface opacity from `88%` → `93%` (light) and `86%` → `92%` (dark) via `color-mix(in srgb, var(--desk-surface) 93%, transparent)` / `92%`, preserving the gold bevel, inset highlight, and box-shadow.

### 2.3 Split Ambient Soundscapes & MPRIS2 Media Status (`src/focus/ambientAudio.tsx`, `src/focus/mediaStatus.tsx`, `src/Shell.tsx`, `src-tauri/src/media.rs`)
- **Backend (`src-tauri/src/media.rs`):**
  - Cap acquired MPRIS2 buses processed per poll to `MAX_MPRIS_PLAYERS = 16` (`buses.truncate(MAX_MPRIS_PLAYERS)`) so runaway D-Bus services cannot stall `spawn_blocking`.
  - Replace the per-player `PlaybackStatus` and `Metadata` `busctl get-property` calls with a single `busctl --user --timeout=2s --json=short call <bus> /org/mpris/MediaPlayer2 org.freedesktop.DBus.Properties GetAll s org.mpris.MediaPlayer2.Player` call per player bus. If `GetAll` fails for a bus, skip that player (matching existing behavior).
  - Replace `parse_mpris_metadata_json` by factoring a shared `extract_title_artist(map: &serde_json::Map<String, Value>) -> (String, String)` helper called by `pub fn parse_mpris_player_props_json(stdout: &str) -> (String, String, String)` returning `(status, title, artist)` (avoiding `dead_code` warnings):
    - Handle `busctl --json=short call` array-wrapped output (`{"type":"a{sv}","data":[{"PlaybackStatus":{"type":"s","data":"Playing"},"Metadata":{"type":"a{sv}","data":{"xesam:title":{"type":"s","data":"..."},"xesam:artist":{"type":"as","data":["..."]}}}}]}`) by reading `parsed.get("data").and_then(Value::as_array).and_then(|a| a.first()).and_then(Value::as_object)`.
    - Default missing or non-string `PlaybackStatus` to `"Stopped"`. Default missing title/artist to `""`, supporting both array and string `xesam:artist`.
  - Resolve display `name` from a process-local `OnceLock<Mutex<HashMap<String, String>>>` cache keyed by bus name:
    - Recover from poisoned `Mutex` via `lock().unwrap_or_else(|e| e.into_inner())` (no `.unwrap()`).
    - Evict any cached bus keys not present in the current `buses` list on each poll.
    - On cache miss, **drop the `MutexGuard` before invoking `busctl`** (so concurrent `media_control` calls never stall on the lock), query `Identity` once, and re-acquire the lock to insert **only** when `Identity` succeeds with a non-empty string (on transient error, return `format_bus_fallback_name(&bus)` without caching so a later poll can resolve the real name).
  - Keep `is_valid_mpris_bus` validation and fixed argv `Command::new("busctl")` calls (zero shell interpolation).
- **Frontend split:**
  - Extract MPRIS2 media state into `src/focus/mediaStatus.tsx`:
    - Exports `MediaStatusProvider`, `useMediaStatus()`, `useFastMediaPolling(active: boolean)`, and pure helper `mediaSnapshotsEqual(a: MediaStatusSnapshot, b: MediaStatusSnapshot): boolean`.
    - `useMediaStatus()` exposes `{ media, mediaChecked, preferredBus, setPreferredBus, sendMediaAction, refreshMedia }`.
    - Mount `<MediaStatusProvider>` in `src/Shell.tsx` inside `<DeskToastProvider>` (so `sendMediaAction` can call `useDeskToast()`) alongside `<AmbientAudioProvider>`.
    - Lifecycle & polling cadence:
      - Run one initial `refreshMedia()` on mount (when `deskBridge()` is true) even if launched unfocused, so `mediaChecked` settles promptly.
      - Maintain polling timer only when `!document.hidden && document.hasFocus()` and polling is not disabled. Pause/clear the timer immediately on `window` `"blur"` or `document` `"visibilitychange"` (when hidden); resume and trigger an immediate `refreshMedia()` on `window` `"focus"` or `document` `"visibilitychange"` (when visible and focused).
      - Default focused cadence: `15_000ms`. When reference-counted fast-poll count `> 0`, cadence is `3_000ms`. Transitioning fast-poll count from `0 -> 1` triggers an immediate `refreshMedia()` when visible and focused.
      - Structural equality guard: both `refreshMedia` and `sendMediaAction` compare `mediaSnapshotsEqual(prev, next)` before updating state so identical snapshots preserve reference identity and trigger zero re-renders.
      - Stop polling permanently for the session only when `!deskBridge()` or `!snapshot.supported`. On transient IPC errors in `catch`, preserve the previous `media` snapshot (do not overwrite with `EMPTY_MEDIA`), leave polling enabled, and set `mediaChecked = true`.
  - Keep Web Audio soundscape synthesis in `src/focus/ambientAudio.tsx`:
    - Exports `AMBIENT_SOUNDS`, `AmbientSoundId`, `AmbientSoundOption`, `AmbientAudioProvider`, and `useAmbientSound()` (`{ activeSound, playing, volume, muted, toggleSound, stopAmbient, setVolume, toggleMute }`).
    - Zero `AudioContext` allocation and zero background timers until the user clicks a soundscape.
    - Update both callers directly (`src/FocusRoom.tsx` and `src/components/status-bar/MediaWidget.tsx`) — no redundant `useAmbientAudio` compatibility wrapper. `FocusRoom.tsx` calls `useFastMediaPolling(true)` while mounted; `MediaWidget.tsx` calls `useFastMediaPolling(open)`.

### 2.4 Focus Timer Clock Leaf Split (`src/focus/focusTimer.tsx`)
- Split `FocusTimerContext` into two contexts:
  1. `FocusTimerControlContext` (`useFocusTimerControls()`): exposes `running`, `paused`, `pulsing`, `totalSec` (derived purely from `Math.max(totalSecState, 1)` without reading `remainingSec`), `mode`, `chimeEnabled`, `dailyLog`, and all existing control actions (`startMinutes`, `pause`, `resume`, `reset`, `setMode`, `setChimeEnabled`, `setGoalMinutes`, `clearPulse`). Never changes during the 500ms tick loop.
  2. `FocusTimerClockContext` (`useFocusTimerClock(): number`, throwing outside `FocusTimerProvider`): returns `remainingSec` as a bare `number` (updating at 500ms only while `running === true`).
- Keep `useFocusTimer()` returning the combined `FocusTimerValue` object (with `totalSec: Math.max(controls.totalSec, remainingSec, 1)` preserved for progress-bar math in `FocusRoom.tsx`).
- `FocusTimerWidget` subscribes only to `useFocusTimerControls()` and renders a tiny leaf `<FocusTimerCountdown />` (subscribing to `useFocusTimerClock()`) for **both** the status bar pill countdown and the popover header countdown, so opening the popover does not re-render its buttons or custom-minutes `<input>` at 2Hz.

### 2.5 Single-Mount, Domain-Filtered `DeskScopeProvider` (`src/conclave/deskScope.tsx`)
- Store `active` (`PublishedScope`) in a `useRef<PublishedScope>` updated during render so the `useEffect` registering `listen("desk://store-changed", ...)` has an empty dependency array `[]` and mounts **once** for the shell lifetime.
- Statically import `listen` from `@tauri-apps/api/event`.
- Track three counters in `DeskScopeContext`:
  - `refreshKey: number` (scope-matched refreshes + `reloadConflict`)
  - `globalReloadVersion: number` (incremented **only** by `reloadConflict()`)
  - `domainVersions: Readonly<Record<string, number>>` (incremented for **every** coalesced `note.domain` in `folded` inside `flush()`, independently of `storeChangeEffect` / current room scope, and applied to all notes in `folded` even if one note triggers a conflict banner).
- Export pure helper `shouldRefreshForDomains(prevVersions: Readonly<Record<string, number>>, nextVersions: Readonly<Record<string, number>>, prevGlobalReload: number, nextGlobalReload: number, domains: readonly string[]): boolean`:
  - Returns `true` if `nextGlobalReload !== prevGlobalReload` OR for any `d` in `domains`, `(nextVersions[d] ?? 0) !== (prevVersions[d] ?? 0)`.
- Extend `useStoreRefresh(callback: () => void, domains?: readonly string[])`:
  - Normalize `domains` into a stable string key (`const domainKey = domains !== undefined ? domains.join("\0") : ""`) so inline array literals never retrigger effects, branching on `domains !== undefined` (not `domainKey !== ""`).
  - When `domains` is provided, fire `callback` only when `shouldRefreshForDomains(...)` returns `true` (skipping initial mount).
  - When `domains` is omitted, preserve existing behavior (fire when `refreshKey` increments).
- Use the actual domains emitted by `src-tauri/src/mcp.rs`:
  - `FocusSheetWidget`: `useStoreRefresh(loadFocusOpen, ["focus"])`
  - `AgentDrawer`: `useStoreRefresh(loadAgents, ["agents"])`

### 2.6 Modular Desk Status Bar & UI Surface Contract (`src/components/DeskStatusBar.tsx` → `src/components/status-bar/*`)

#### Module Layout
- `src/components/DeskStatusBar.tsx`: thin shell bar owning `order` (persisted in `localStorage` under `desk-status-bar-order`), `openWidget`, `anchorEl` ref map, HTML5 drag-and-drop state, and rendering the 6 isolated widget modules. Re-exports `StatusWidgetId` from `src/components/status-bar/statusBarModel.ts`.
- `src/components/status-bar/statusBarModel.ts`: pure helpers `isStatusWidgetId`, `loadWidgetOrder` (with deduplication via `Set` + missing-ID backfill), `reorderWidgets(order: readonly StatusWidgetId[], sourceId: StatusWidgetId, targetId: StatusWidgetId, edge: "left" | "right"): StatusWidgetId[]`, and `clampPopoverLeft(triggerCenterX: number, popoverWidth: number, viewportWidth: number, margin?: number): number`.
- `src/components/status-bar/WidgetPopover.tsx`: shared `position: fixed` anchored popover container.
- `src/components/status-bar/HermesWidget.tsx`: owns `hosts`, `hostProbes`, `probingCluster`, and 60s homelab poll (paused while `document.hidden`; refreshes on becoming visible if >60s elapsed).
- `src/components/status-bar/McpWidget.tsx`: owns Desk MCP popover.
- `src/components/status-bar/FocusTimerWidget.tsx`: uses `useFocusTimerControls()` + isolated `<FocusTimerCountdown />` leaf in both pill and popover header.
- `src/components/status-bar/FocusSheetWidget.tsx`: uses `useStoreRefresh(..., ["focus"])` and owns mini Focus sheet state.
- `src/components/status-bar/MediaWidget.tsx`: uses `useMediaStatus()`, `useAmbientSound()`, and `useFastMediaPolling(open)`.
- `src/components/status-bar/RemindersWidget.tsx`: owns `dueCount` and 60s due-card poll (paused while `document.hidden`; refreshes on becoming visible if >60s elapsed).

#### UI Surface Contract (aligned with `skills/ui-ux-standards/SKILL.md`)
- **Popover Anchoring (`position: fixed` viewport coordinates):**
  - `WidgetPopover` renders with `position: fixed` (immune to `<SidebarInset>` horizontal offset and `.desk-status-widgets` `overflow-x: auto` vertical clipping).
  - On open, measure `triggerEl.getBoundingClientRect()` and `barEl.getBoundingClientRect()` (keeping `w-80 max-w-[calc(100vw-1rem)]`, fallback width `popoverRef.current?.offsetWidth ?? 320`):
    - `bottom = Math.max(8, window.innerHeight - barRect.top + 6)`
    - `left = clampPopoverLeft(triggerRect.left + triggerRect.width / 2, popoverWidth, window.innerWidth, 8)`
  - Recompute coordinates on `window` `"resize"`, on `order` change (when keyboard `ArrowLeft`/`ArrowRight` moves the open widget), and via a `ResizeObserver` on the status bar element (so sidebar expand/collapse keeps the popover aligned with its widget).
- **Popover Dismissal (3 equal paths):**
  1. **Click outside:** a document-level `pointerdown` listener closes the popover when the event target is outside both `popoverRef` and the active trigger button (clicking the active trigger toggles it closed without reopening). Does **not** steal focus back to the trigger button.
  2. **Escape key:** existing `useDismissLayer("status-bar-popover", DISMISS_PRIORITY.contextMenu, openWidget !== null, closePopoverAndFocusTrigger)`. Returns focus to the triggering widget button.
  3. **Explicit close button:** every popover header renders a clearly visible `×` button (`aria-label="Close popover"`, `title="Close"`) next to the widget title / reorder controls. Clicking `×` closes the popover and returns focus to the triggering widget button.
- **Widget Reordering (HTML5 Drag-and-Drop + Keyboard Fallback):**
  - Each widget button sets `draggable={true}` with `onDragStart` (calling `event.dataTransfer.setData("text/plain", id)` and `event.dataTransfer.effectAllowed = "move"` for WebKitGTK compatibility, and closing any open popover), `onDragOver` (calling `event.preventDefault()` and computing `edge: "left" | "right"` from whether `event.clientX` is left or right of the target button's horizontal midpoint), `onDrop` (calling `reorderWidgets(order, sourceId, targetId, edge)` and persisting to `localStorage`), and `onDragEnd` (clearing drag state).
  - Dragging over another widget sets `data-drop-edge="left" | "right"` on `.desk-status-widget`, styled via an explicit unlayered rule in `src/styles/globals.css` (e.g., `box-shadow: inset 2px 0 0 var(--desk-accent)` / `inset -2px 0 0 var(--desk-accent)`) so it is never overridden by `.desk-status-widget`'s unlayered border rule in Tailwind v4.
  - Existing Left/Right (`ArrowLeft` / `ArrowRight`) reorder buttons remain inside each popover header for keyboard accessibility.
- **Interactive States:**
  - Loading: `HermesWidget` shows spinning refresh icon during cluster probe; `FocusSheetWidget` disables submit while adding.
  - Empty: `MediaWidget` shows `"No player active (Spotify, YouTube, SciSonic)."`, `FocusSheetWidget` preserves existing `"The Focus sheet is clear."`, `RemindersWidget` shows `"No due board reminders right now."`.
  - Error: action failures (adding/toggling Focus lines, media control, Web Audio) surface via `useDeskToast(..., "error")`; background polling errors fail silently without spamming toasts.

---

## 3. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

- **External Webviews & SSRF (Linux companion windows):** Switching Linux `research_browser` and `calibre_browser` to companion `WebviewWindow` enforces `http(s)`-only schemes, embedded-userinfo rejection, loopback/unspecified/link-local/multicast/broadcast/IPv4-mapped-IPv6 blocking for Research Browser, live configured-origin allowlist for Calibre-Web, `on_new_window` denial (with Calibre-Web's existing allowlisted same-origin in-place navigation), `strip_userinfo` before every emitted URL event in both modules, and zero Tauri IPC capabilities.
- **OS Subprocess Safety (`src-tauri/src/media.rs`):** `busctl` is invoked with fixed argument arrays (`Command::new("busctl").args(...)`), never via `sh -c`. Every bus name is validated by `is_valid_mpris_bus` (`org.mpris.MediaPlayer2.` prefix, ASCII `[A-Za-z0-9._-]`, max 255 bytes, no `..`), and processed buses are capped at `MAX_MPRIS_PLAYERS = 16`.
- **Client Persistence (`localStorage`):** `loadWidgetOrder` validates every parsed entry via `isStatusWidgetId`, deduplicates entries, appends any missing default IDs, and falls back to `DEFAULT_ORDER` on parse failure.
- **Secrets & Personal Data:** Zero hardcoded private IPs, tokens, or personal home paths introduced. No new network listeners or filesystem write paths.

---

## 4. Verification Plan & Acceptance Criteria

- **Rust unit tests (`cargo test` in `src-tauri/`):**
  - `parse_mpris_player_props_json`: parses `busctl --json=short call` array-wrapped `GetAll` JSON (`PlaybackStatus`, `xesam:title`, array & string `xesam:artist`), defaults missing status to `"Stopped"`, and tolerates malformed JSON without panicking.
  - `research_browser::validate_research_url`: rejects embedded userinfo (`https://user:pass@example.com/`), IPv4 broadcast (`255.255.255.255`), IPv4-mapped broadcast (`[::ffff:255.255.255.255]`), and `strip_userinfo` strips credentials cleanly.
  - Existing `calibre_browser` URL policy tests continue passing.
  - Zero production `unwrap`/`expect` in modified Rust code.
- **TypeScript unit tests (`bun test`):**
  - `mediaSnapshotsEqual`: returns `true` for structurally identical snapshots and `false` on any change (`supported`, `active_bus`, player count/status/title/artist).
  - `reorderWidgets` & `loadWidgetOrder`: tests left/right edge insertion, self-drop, unknown IDs, and duplicate-ID deduplication.
  - `clampPopoverLeft`: centers over trigger and clamps cleanly at left/right viewport edges (including narrow viewports).
  - `shouldRefreshForDomains`: fires only for matching domains or `globalReloadVersion` increment, and ignores unrelated domains.
- **Build & Performance Probe:**
  - `bun run build` succeeds with zero TypeScript errors.
  - Headless Chromium perf probe confirms `backdropBlurCount: 0` in Custodes theme across all rooms and `0` console errors.
  - `node scripts/pre-push-leak-check.mjs` passes with `0 findings`.
