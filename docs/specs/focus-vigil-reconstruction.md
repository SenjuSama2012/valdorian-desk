# Focus (`Vigil`) Productivity & Audio Studio Reconstruction

**Target Room:** `Focus` (`id: "focus"`, Custodes coat: `Vigil`, route: `/focus`) + Global `DeskStatusBar` Mini-Widgets
**Store / SQLite Changes:** None — reuses existing `DeskClient` Focus & Board methods (`listFocusLines`, `addFocusLine`, `setFocusLineDone`, `updateFocusLine`, `deleteFocusLine`, `focusSitting`, `saveFocusSitting`, `setFocusPinnedCard`, `graduateFocusLine`, `listBoards`, `listColumns`, `listBoardCards`, `setBoardCardCompleted`). No new `Store` verbs in `core/src/db.rs`.
**New Rust Host Module (`src-tauri/src/media.rs`):** Linux MPRIS2 D-Bus system media controller (`busctl --user --timeout=2s`) exposed via two Tauri commands (`media_status`, `media_control`), with graceful unavailable fallback on non-Linux targets and in browser preview mode. Zero new Cargo or npm dependencies.

---

## 1. Fence & Scope

### In Scope
1. **Rust Linux MPRIS2 System Media Bridge (`src-tauri/src/media.rs` + `src-tauri/src/lib.rs`):**
   - Pure, testable parser + validator module (`src-tauri/src/media.rs`, no production `unwrap`/`expect`, no `unsafe`):
     - `MediaPlayerInfo { bus_name: String, name: String, status: String, title: String, artist: String }`
     - `MediaStatusSnapshot { supported: bool, active_bus: Option<String>, players: Vec<MediaPlayerInfo> }`
     - `MediaAction` allowlist: `"play-pause"`, `"next"`, `"previous"` (mapped to MPRIS2 methods `"PlayPause"`, `"Next"`, `"Previous"`).
     - Bus-name allowlist validator `is_valid_mpris_bus(bus: &str) -> bool`: MUST start with `"org.mpris.MediaPlayer2."`, have a non-empty suffix, have total length `<= 255`, contain no `".."`, not end with `"."`, and contain only ASCII alphanumerics, `.`, `_`, or `-`.
     - On `#[cfg(target_os = "linux")]`: uses `std::process::Command::new("busctl")` (never invoking a shell!) with `--user` and `--timeout=2s`:
       - Lists running buses via `busctl --user --timeout=2s list --no-legend --acquired` (using `--acquired` so activatable/closed players are never auto-launched); if `busctl` is missing or `list` fails, returns `Ok(MediaStatusSnapshot { supported: false, active_bus: None, players: vec![] })`. If `list` succeeds with 0 MPRIS buses, returns `Ok(MediaStatusSnapshot { supported: true, active_bus: None, players: vec![] })`.
       - For each valid MPRIS bus, reads `PlaybackStatus` (`org.mpris.MediaPlayer2.Player`), `Identity` (`org.mpris.MediaPlayer2`), and `Metadata` (`org.mpris.MediaPlayer2.Player`) using `busctl --user --timeout=2s --json=short get-property ...` parsed cleanly via `serde_json` (unwrapping systemd's `{"type":"...","data":...}` variant objects: `xesam:title` string, `xesam:artist` string-array joined by `", "`, fallback `name` derived from bus-name suffix if `Identity` is absent). Failure to read `PlaybackStatus` skips that player without flipping `supported` to `false`; failures on `Identity` or `Metadata` are non-fatal and fall back cleanly to the bus-name suffix / empty title & artist.
       - `media_control(bus_name, action)` validates `is_valid_mpris_bus(&bus_name)` and `action`, invokes `busctl --user --timeout=2s call <bus> /org/mpris/MediaPlayer2 org.mpris.MediaPlayer2.Player <Method>`, then returns the refreshed `MediaStatusSnapshot` passing `Some(bus_name)` as `preferred_bus`.
       - Picks `active_bus`: honors `preferred_bus` if still present in `players`, else first player whose `status == "Playing"`, else first player.
     - On `#[cfg(not(target_os = "linux"))]`: `media_status` returns `Ok(MediaStatusSnapshot { supported: false, active_bus: None, players: vec![] })`; `media_control` returns `Err("System media control is currently supported on Linux (MPRIS2).")`.
   - Register `media_status(preferred_bus: Option<String>) -> Result<MediaStatusSnapshot, String>` and `media_control(bus_name: String, action: String) -> Result<MediaStatusSnapshot, String>` in `src-tauri/src/lib.rs` via `tauri::async_runtime::spawn_blocking` so subprocess calls never block the UI thread.
   - Wire into `src/desk/types.ts`, `src/desk/index.ts` (re-export `MediaPlayerInfo`, `MediaStatusSnapshot`, `MediaAction`), `src/desk/client.ts` (`mediaStatus(preferredBus?: string | null): Promise<MediaStatusSnapshot>`, `mediaControl(busName: string, action: MediaAction): Promise<MediaStatusSnapshot>`), `src/desk/tauriAdapter.ts`, and `src/desk/previewAdapter.ts` (preview returns `{ supported: false, active_bus: null, players: [] }` for `mediaStatus` and rejects `mediaControl` with `"System media control requires the desktop app."`).

2. **Pure Focus View-Model Seam (`src/focus/focusModel.ts` + `src/focus/focusModel.test.ts`):**
   - **Session Modes (Rize-inspired):**
     - `export type FocusMode = "deep-work" | "planning" | "learning" | "break";`
     - `export const FOCUS_MODES = [{ id: "deep-work", label: "Deep Work", defaultMinutes: 25, dotClass: "bg-primary" }, { id: "planning", label: "Planning", defaultMinutes: 15, dotClass: "bg-[var(--desk-gold,var(--desk-warn))]" }, { id: "learning", label: "Learning", defaultMinutes: 45, dotClass: "bg-accent-foreground" }, { id: "break", label: "Break", defaultMinutes: 5, dotClass: "bg-muted-foreground" }] as const;`
   - **Daily Sittings Log & Focus Goal (`localStorage` key `"desk-focus-daily-log"`):**
     - `type DailyFocusLog = { day: string; completedSittings: number; focusedMinutes: number; goalMinutes: number };`
     - `readDailyFocusLog(todayIso: string, storage?: Pick<Storage, "getItem"> | null): DailyFocusLog` — uses local `isoDate(new Date())` from `src/calendar/calendarModel.ts` at call sites; recovers cleanly from corrupt JSON/invalid fields; resets counts when stored `day !== todayIso` while preserving valid `goalMinutes` (default `120`, clamped `15..720`).
     - `recordCompletedSitting(log: DailyFocusLog, todayIso: string, mode: FocusMode, minutes: number): DailyFocusLog` — rolls over first if `log.day !== todayIso`; when `mode !== "break"`, increments `completedSittings` by 1 and `focusedMinutes` by `minutes`.
     - `writeDailyFocusLog(log: DailyFocusLog, storage?: Pick<Storage, "setItem"> | null): void`
     - `computeFocusProgressPct(focusedMinutes: number, goalMinutes: number): number` — returns `0` when `goalMinutes <= 0`, else clamps `Math.round((focusedMinutes / goalMinutes) * 100)` to `0..100`.
   - **Today's Pulled Board Cards Queue (`localStorage` key `"desk-focus-today-queue"`):**
     - `readTodayQueue(storage?: Pick<Storage, "getItem"> | null): number[]` — deduplicated finite positive integers; recovers cleanly on corrupt JSON.
     - `writeTodayQueue(cardIds: readonly number[], storage?: Pick<Storage, "setItem"> | null): void`
     - `reconcileTodayQueue(queueIds: readonly number[], activeCards: readonly BoardCard[], pinnedCardId: number | null): BoardCard[]` — maps IDs in order to live non-archived `BoardCard`s, dropping missing/archived IDs and omitting `pinnedCardId` (since the pinned card already renders in the Hero spotlight above the queue).
     - `filterBoardPickerCards(cards: readonly BoardCard[], boardId: number | null, query: string, excludeIds: ReadonlySet<number>): BoardCard[]` — filters to open (`archived_at === null && completed_at === null`), optional `boardId`, case-insensitive title/board match, excluding `excludeIds`, sorted using `sortBoardCards(filtered, "priority", "asc")` from `src/boards/boardModel.ts` (priorities `1..99` first, `null` last, then title ASC), capped at 30.
   - **Focus Line Filter & Cross-Room Sync Event:**
     - `export type FocusLineFilter = "open" | "all" | "done";`
     - `filterFocusLines(lines: readonly FocusLineRecord[], filter: FocusLineFilter, celebratingIds?: ReadonlySet<number>): FocusLineRecord[]` — under `"open"`, keeps `!line.done || celebratingIds?.has(line.id)` so newly checked-off rows remain visible during the 600ms celebration before exiting.
     - `export const FOCUS_CHANGED_EVENT = "desk:focus-changed";` and helper `emitFocusChanged()` dispatching `window.dispatchEvent(new CustomEvent(FOCUS_CHANGED_EVENT))` so `FocusRoom` and `DeskStatusBar` stay instantaneously synchronized on all UI Focus-line mutations.

3. **Upgraded Focus Timer Provider (`src/focus/focusTimer.tsx`):**
   - Backward-compatible extension of `FocusTimerValue`:
     - Keeps `running`, `paused`, `remainingSec`, `pulsing`, `startMinutes(minutes, mode?)`, `pause`, `resume`, `reset`, `clearPulse`.
     - Adds `totalSec: number` (always clamped `>= Math.max(remainingSec, 1)` when active so SVG ring math never divides by zero), `mode: FocusMode`, `setMode(mode: FocusMode)` (no-op while `running || paused` so active sessions cannot be re-tagged mid-sprint), `chimeEnabled: boolean` (persisted in `"desk-focus-chime"`, default `true`), `setChimeEnabled(enabled: boolean)`, `dailyLog: DailyFocusLog`, `setGoalMinutes(minutes: number)` (clamped `15..720`, checking `isoDate(new Date())` rollover).
   - Persists `{ endAt, pausedRemaining, totalSec, mode }` in `localStorage` (`"desk-focus-timer-state"`) so both running and paused timers restore accurately on reload; expired `endAt <= Date.now()` on reload is cleared without double-recording.
   - On countdown completion (`00:00`): computes fresh `isoDate(new Date())`, updates `dailyLog` via `recordCompletedSitting` + `writeDailyFocusLog`, triggers `pushToast`, and plays a soft 2-tone Web Audio sine chime when `chimeEnabled` is true (closing the short-lived `AudioContext` on oscillator `onended`, wrapped in `try/catch`).

4. **Global Ambient Audio & Media Provider (`src/focus/ambientAudio.tsx`):**
   - Mounted in `src/Shell.tsx` alongside `FocusTimerProvider` so audio and system media state persist seamlessly across every room and are shared by `FocusRoom` and `DeskStatusBar`.
   - **Procedural Web Audio Soundscapes:**
     - `export type AmbientSoundId = "rain" | "brown" | "study" | "cathedral";` + exported `AMBIENT_SOUNDS` descriptor array shared by `FocusRoom` and `DeskStatusBar`.
     - Single lazy `AudioContext` (created on first user click, closed on provider unmount), with an explicit `activeNodesRef` teardown list stopped & disconnected before switching soundscapes and on `stopAmbient()`/unmount, plus a monotonic `playSeqRef` guard checked after `await ctx.resume()` so rapid clicks never layer or leak nodes.
     - Controls: `activeSound: AmbientSoundId | null`, `playing: boolean`, `volume: number` (`0..1`, persisted in `"desk-ambient-volume"`, default `0.35`), `muted: boolean` (persisted in `"desk-ambient-muted"`, default `false`), `toggleSound(id)` (clicking active sound calls `stopAmbient()`, setting `activeSound = null, playing = false`), `stopAmbient()`, `setVolume(v)`, `toggleMute()`.
   - **System Media Polling & Control:**
     - Tracks `media: MediaStatusSnapshot`, `mediaChecked: boolean` (initialized to `!deskBridge()` and set to `true` in `finally` on first poll so browser preview never sticks on `"Checking system media…"`), `preferredBus: string | null` (persisted in `"desk-media-preferred-bus"`), `setPreferredBus(bus)` (persists + immediately refreshes `mediaStatus(bus)`), `sendMediaAction(action: MediaAction)` (no-op if `active_bus === null`; surfaces toast on error), with a monotonic `mediaSeqRef` guard so stale polls never overwrite newer action snapshots.
     - Polls `desk.mediaStatus(preferredBus)` with an **in-flight overlap guard** every 5 seconds ONLY while `supported !== false` and `deskBridge()` is true — once `mediaStatus` reports `supported: false` (or in browser preview), stops polling permanently.

5. **Reconstructed Focus (`Vigil`) Room (`src/FocusRoom.tsx` + celebration CSS in `src/styles/globals.css`):**
   - Preserves literal `paint === "custodes"` check (`src/seam.test.ts:119`).
   - Removes legacy `.focus-room` / `.focus-sheet` / `.focus-add` / `.focus-line` classes from `FocusRoom.tsx` (using clean Tailwind v4 layout classes instead) and drops unused legacy exports (`readFocusLines`, `focusWidgetLine`, `FocusLine`).
   - Uses monotonic `loadSeqRef` for `loadAll()`, tracks `sittingDirtyRef` / `latestSittingRef` (flushing pending 350ms debounced `saveFocusSitting` on unmount and never clobbering unsaved textarea text during `loadAll()` / `useStoreRefresh`), and listens to `FOCUS_CHANGED_EVENT`.
   - **Masthead:** Dual-register header (`CustodesCrest` + `Vigil` + Shield Host badge using `--desk-cloth*` tokens in Custodes; `FactionEmblem` + `wornName` in other faction paints; calm `"Focus · Daily Launchpad"` in Quiet) + daily focus progress pill (`Xm / Ym`) + `"Send to Hermes"` button (`openAgentDrawer(...)`).
   - **Asymmetric 2-Column Vigil Studio (`grid-cols-1 lg:grid-cols-12`, Left `lg:col-span-7` / Right `lg:col-span-5`):**
     - **Left Column (`lg:col-span-7`):**
       1. **Daily Focus To-Do Sheet:**
          - Header with `Spear` + `Eagle` (when `paint === "custodes"`) or `FactionEmblem`, open count badge, `Open | All | Done` filter pills (default `"open"`), and `"Clear done"` button (deletes completed lines sequentially, updating state per succeeded item and releasing `clearingDone` in `finally`).
          - Standalone quick-add `<form>` (`input` + `Add` button, `submittingLine` guard; switches filter to `"open"` if adding while `"done"` is active).
          - Each line row:
            - Interactive checkbox button (`aria-pressed={line.done}`). Checking `!line.done -> true` adds `line.id` to `celebratingIds` for 600ms and applies `.focus-celebrate` (using `var(--desk-gold)` in Custodes, `var(--success, var(--desk-accent))` in Quiet; disabled under `@media (prefers-reduced-motion: reduce)`).
            - Inline editing: Pencil button or double-click text opens inline `<input>` with `Save` (`Enter`, rejects blank) and `Cancel` (`Escape` via `useDismissLayer("focus-inline-edit", DISMISS_PRIORITY.boardOverlay, editingId !== null, cancelEdit)`), calling `desk.updateFocusLine`.
            - `"Graduate to Board"` button (inline Board + Column picker with `columnsLoading` guard calling `desk.graduateFocusLine`) and `"Delete"` button (`desk.deleteFocusLine`). All line mutations call `emitFocusChanged()`.
          - Explicit empty states per filter (`"The sheet is clear. Add a line to start your day."`, `"All open items complete!"`, `"No completed items yet."`).
       2. **Sitting Notes / Distraction Parking Lot:**
          - Auto-saving textarea (`desk.saveFocusSitting`, 350ms debounce, `"Saved"` / `"Saving…"` status) with unmount flush and dirty-state protection.
     - **Right Column (`lg:col-span-5`):**
       1. **Vigil Timer Studio Card:**
          - Mode selector pills (`Deep Work`, `Planning`, `Learning`, `Break` — disabled while `running || paused`).
          - Centered **SVG Circular Progress Ring** (`140×140`) showing `formatCountdown(remainingSec)` (or active mode's `defaultMinutes` when idle), mode label, and smooth `stroke-dashoffset`.
          - Controls: idle `Start` (uses active mode's `defaultMinutes`), `Pause` / `Resume` / `Reset`, quick instant-start presets (`25m`, `50m`, `5m`, `15m`), custom minutes (`1–240`) + `Custom`, chime toggle, and **Daily Focus Goal bar** (`focusedMinutes / goalMinutes min · N sittings` + goal switcher `60m / 120m / 180m / 240m`).
       2. **Today's Pulled Board Cards Queue & Pinned Card:**
          - Hero **Pinned Card** spotlight (`focus_sitting.pinned_card_id`) with `<FactionSeal />` (when `priority !== null`), board/lane pill, `Complete`, `Open in Boards`, and `Unpin`.
          - **Today's Queue** list (`reconcileTodayQueue`): shows `<FactionSeal />` (when `priority !== null`), title (`line-through` if completed), board pill, `Pin` (sets `pinned_card_id`), `Complete` (`setBoardCardCompleted`), `Open in Boards`, and `Remove`.
          - `"+ Pull Board Cards"` toggle opening an inline searchable, board-filterable picker (`filterBoardPickerCards`) with `"Add to Today"` and `"Pin"` actions.
       3. **Audio Deck Card (System Media + Ambient Soundscapes):**
          - **System Media:** Shows player selector `<select>`, track title & artist, and `Prev` / `Play-Pause` / `Next` when `media.supported && media.players.length > 0`; `"Checking system media…"` while `!mediaChecked`; `"No active media player detected (start Spotify, YouTube, or SciSonic)."` when `mediaChecked && media.supported && players.length === 0`; `"System media control available on Linux desktop."` when `mediaChecked && !media.supported`.
          - **Ambient Soundscapes:** 4 toggle pills (`Warm Rain`, `Brown Noise`, `Study Hum`, `Cathedral Drone`) + volume `<input type="range">` + mute toggle.

6. **Global Desk Status Bar Mini-Widgets (`src/components/DeskStatusBar.tsx` + `src/styles/globals.css`):**
   - Extend `StatusWidgetId` to: `"hermes" | "mcp" | "focus-timer" | "focus-sheet" | "media" | "reminders"`.
   - Fix `DeskStatusBar`'s `dueBoardCards` call to use `formatLocalNow(new Date())` from `src/home/homeModel.ts`.
   - Update `.desk-status-widgets` in `src/styles/globals.css` with `min-w-0 overflow-x-auto`, add `flex-shrink: 0; white-space: nowrap;` on `.desk-status-widget`, and hide the trailing keyboard hint below `lg` (`hidden lg:inline`) so all 6 widgets fit cleanly with zero horizontal page overflow at `<= 640px`. Clamp popover container with `max-w-[calc(100%-1.5rem)] w-80`.
   - **`focus-timer` (always visible):** `"Timer"` when idle or `MM:SS` + mode dot when active → **Mini Timer Deck** popover (`25m / 50m / 5m / 15m`, custom minutes, Pause/Resume/Reset, chime toggle, daily progress, `"Open ${focusLabel} →"`).
   - **`media` (always visible):** Truncated (`max-w-[140px] truncate`) active playing track, active ambient soundscape name, or `"Audio"` → **Mini Audio Deck** popover (MPRIS Play/Pause/Prev/Next + player selector + Ambient 4-pill switcher + volume slider + mute).
   - **`focus-sheet` (always visible):** `${focusLabel} · ${openCount}` (using `wornName("Focus", "focus", paint)`) → **Mini Focus Sheet** popover (quick-add form + top 6 open Focus lines with 1-click inline check-off + `"Open ${focusLabel} →"`), synced via `FOCUS_CHANGED_EVENT`, `useStoreRefresh`, and refreshed on popover open.

### Out of Scope
- No new SQLite tables or Rust `Store` verbs in `core/src/db/`.
- No macOS/Windows native media player integration in this pass.
- No third-party audio files or streaming APIs.
- No changes to `Home.tsx`, `BoardsRoom.tsx`, `Calendar.tsx`, `Writer.tsx`, `Reader.tsx`, or `SettingsRoom.tsx`.

---

## 2. UI Surface Contract (`ui-ux-standards`)

- **Layout & Responsive:** `mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 sm:p-6`. Desktop `lg:grid-cols-12` (Left 7: To-Do Sheet + Sitting Notes; Right 5: Timer Ring + Today's Board Queue + Audio Deck). Stacks cleanly below `lg` with zero horizontal overflow at `<= 640px`.
- **Theme & Contrast:** 100% semantic `--desk-*` / Tailwind theme tokens; `.custodes-framed` + `<FactionCorners />` when `isCustodesSkin(paint)`; Shield Host badge uses `--desk-cloth*` tokens; celebration uses `var(--desk-gold)` / `var(--success, var(--desk-accent))`. Zero hardcoded hex colors.
- **Interactive States:** Loading `<Skeleton />` on initial mount (silent refreshes never flash), explicit empty states everywhere, top-level `loadError` with `"Retry"`, dismissible `actionError`, and in-flight mutation guards (`submittingLine`, `busyLineIds`, `clearingDone`, `columnsLoading`).
- **Accessibility:** Native focusable controls with `focus-visible:ring-2 focus-visible:ring-ring`, `aria-pressed` on checkboxes/mode pills/soundscapes, `aria-label` on icon buttons, `prefers-reduced-motion` guard on `.focus-celebrate`, and `useDismissLayer` for inline edit cancel & Status Bar popovers.

---

## 3. Verification Plan
1. **Rust tests (`cargo test --manifest-path src-tauri/Cargo.toml`):**
   - `media::tests`: `is_valid_mpris_bus` (valid names + rejects empty suffix, `..`, trailing `.`, >255 bytes, shell metacharacters), `parse_busctl_player_list`, `parse_mpris_json_string`, `parse_mpris_metadata_json` (with escaped quotes & multi-artist arrays).
2. **TypeScript unit tests (`src/focus/focusModel.test.ts`):**
   - `readDailyFocusLog` / `recordCompletedSitting` / `computeFocusProgressPct` (day rollover, corrupt JSON, break mode skips `completedSittings` & `focusedMinutes`, zero goal).
   - `readTodayQueue` / `writeTodayQueue` / `reconcileTodayQueue` / `filterBoardPickerCards` (corrupt JSON, archived & pinned pruning, priority-first sorting via `sortBoardCards`, board/search filtering).
   - `filterFocusLines` (`open` preserving `celebratingIds`, `all`, `done`).
3. **Full suite:** `bun test`, `bun run build` (`tsc && vite build`), and `cargo test --manifest-path src-tauri/Cargo.toml` all green.
