# Stranger-Read Report — `docs/specs/focus-vigil-reconstruction.md`

**Spec:** `docs/specs/focus-vigil-reconstruction.md`
**Fence:**
- **IS:** Reconstructing `Focus` (`Vigil`) (`src/FocusRoom.tsx`), pure model (`src/focus/focusModel.ts` + tests), upgraded `src/focus/focusTimer.tsx`, global `src/focus/ambientAudio.tsx` (mounted in `src/Shell.tsx`), Linux MPRIS2 bridge (`src-tauri/src/media.rs` + `src-tauri/src/lib.rs` + `DeskClient` adapters), celebration CSS in `src/styles/globals.css`, and global `DeskStatusBar` mini-widgets (`focus-timer`, `focus-sheet`, `media`).
- **IS NOT:** Adding SQLite tables or Rust `Store` verbs in `core/src/db/`, adding native macOS/Windows media player backends, adding external audio files or streaming APIs, or modifying Home/Boards/Calendar/Writer/Reader/Settings rooms.

---

## Round 1

**Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed)
**Verdict:** Failed early-exit (0 Blockers, 6 deduplicated Majors — all autonomously fixable; 0 Hand-Back). Applied all fixes cleanly and proceeded to Round 2.

| ID | Severity | Raised By | Summary | Triage & Real Fix Applied |
| --- | --- | --- | --- | --- |
| F1 | **Major** | Hostile, Naive, Skeptic | `busctl` default 25s timeout, TOCTOU `supported: false`, missing `--json=short` & exact Rust/TS signatures, continuous polling when unsupported. | **Fix:** Added `--timeout=2s` and `--json=short` (`serde_json`), distinguished `list` vs per-player errors, locked exact Rust/TS signatures & `is_valid_mpris_bus` edge cases, added in-flight overlap guard, `mediaChecked`, and stopped polling when `supported === false`. |
| F2 | **Major** | Skeptic, Naive, Hostile | Missing cross-room sync between `FocusRoom` and `DeskStatusBar` (`focus-sheet`). | **Fix:** Added `FOCUS_CHANGED_EVENT` (`"desk:focus-changed"`) + `emitFocusChanged()` on all Focus-line mutations in both surfaces, plus popover-open refresh. |
| F3 | **Major** | Hostile, Naive, Skeptic | `FocusMode` defaults, midnight rollover, active-mode lock, `completedSittings` on break, paused reload, and `totalSec === 0` ring math. | **Fix:** Defined `FOCUS_MODES` with defaults & semantic dot classes, local `isoDate(new Date())` rollover on completion/goal change, locked mode while active, persisted `{ endAt, pausedRemaining, totalSec, mode }`, clamped `totalSec >= 1`, gated `completedSittings` on `mode !== "break"`, closed chime `AudioContext` on `onended`. |
| F4 | **Major** | Hostile, Naive | Web Audio node cleanup / autoplay races in `ambientAudio.tsx`. | **Fix:** Single lazy `AudioContext`, explicit `activeNodesRef` teardown on switch/stop/unmount, awaited/caught `ctx.resume()`, persisted `muted` & `preferredBus`. |
| F5 | **Major** | Naive, Hostile, Skeptic | `"open"` filter unmounting 600ms celebration, Sitting Notes debounce unmount loss & `loadAll()` overwrite, inline edit `useDismissLayer` priority, legacy `.focus-room` CSS, Pin vs Queue coexistence. | **Fix:** Added `celebratingIds` preservation in `filterFocusLines`, `sittingDirtyRef`/`latestSittingRef` unmount flush + `loadSeqRef`, `DISMISS_PRIORITY.boardOverlay` for inline edit, removed legacy `.focus-*` classes & unused exports, reused `sortBoardCards`, omitted `pinnedCardId` from queue rendering, used semantic CSS vars for celebration. |
| F6 | **Major** | Hostile, Skeptic, Naive | `DeskStatusBar` 6-widget horizontal overflow at `<= 640px` and popover clipping inside `<SidebarInset>`. | **Fix:** Added `min-w-0 overflow-x-auto` on `.desk-status-widgets`, `max-w-[140px] truncate` on media pill, `hidden lg:inline` on shortcut hint, `max-w-[calc(100%-1.5rem)] w-80` on popovers, and `wornName` for Focus labels. |

---

## Round 2 (Final)

**Readers:** `Naive R2` (completed), `Skeptic R2` (completed), `Hostile R2` (completed)
**Verdict:** **Pass.** Zero Blockers across all 3 readers (Hostile R2: 0 Blockers, 0 Majors). All remaining unambiguous Majors & Minors fixed cleanly in `docs/specs/focus-vigil-reconstruction.md`. Spec Hygiene Gate is clean. Zero `goldfish-followup` issues needed.

| ID | Severity | Raised By | Summary | Triage & Real Fix Applied |
| --- | --- | --- | --- | --- |
| R2-F1 | **Major** | Naive R2 | `bg-[var(--desk-gold)]` Planning dot invisible in non-Custodes paints. | **Fix:** Changed to `bg-[var(--desk-gold,var(--desk-warn))]`. |
| R2-F2 | **Major** | Skeptic R2 | `DailyFocusLog.sessions` & `finishedAt` had no UI consumer (YAGNI), and `DeskStatusBar` `focus-sheet` lacked `useStoreRefresh`. | **Fix:** Removed unused `sessions`/`finishedAt` from `DailyFocusLog` and added `useStoreRefresh` alongside `FOCUS_CHANGED_EVENT` in `DeskStatusBar`. |
| R2-F3 | **Minor** | Skeptic R2, Hostile R2, Naive R2 | `busctl list --acquired`, fatal vs non-fatal `get-property` fallbacks, `media_control` passing `Some(bus_name)`, drop unused `"play"`/`"pause"`, `mediaChecked` init in preview, `playSeqRef`/`mediaSeqRef` guards, `.desk-status-widget` `flex-shrink: 0; white-space: nowrap`, shared `AMBIENT_SOUNDS`. | **Fix:** Applied all refinements cleanly in `docs/specs/focus-vigil-reconstruction.md`. |
