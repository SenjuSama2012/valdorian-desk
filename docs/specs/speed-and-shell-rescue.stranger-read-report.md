# Stranger-Read Report — `docs/specs/speed-and-shell-rescue.md`

## Round 1

**Fence:**
- **IS:** Linux `WebviewWindow` + companion-window fix; removing Custodes card `backdrop-filter`; splitting Web Audio soundscapes from visibility-gated/diffed MPRIS2 polling and collapsing `media.rs` `busctl` calls; splitting `FocusTimerProvider` clock leaf; single-mount domain-filtered `DeskScopeProvider`; decomposing `DeskStatusBar` into per-widget modules with anchored popovers, click-outside/`×` close, and drag-and-drop reordering.
- **IS NOT:** Splitting `src-tauri/src/lib.rs` or `DeskClient` (Track 2); Settings nav pane or diagnostics redaction (Track 2); Boards card navigation (Track 2); Hermes/Conclave turn-stream extraction, placeholder agent cleanup, or `docked_webview` unification (Track 3); Login/2FA or multi-device sync (Track 4). No SQLite schema or `core/src/db/` Store verbs are added or changed.

**Reader Status:**
- Naive (Cold Builder): completed
- Skeptic (YAGNI & Duplication): completed
- Hostile (Break-It Adversary & AppSec): completed

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Finding Summary | Move | Resolution |
| --- | --- | --- | --- | --- | --- |
| R1-1 | **Blocker** | Hostile, Skeptic, Naive | `research_browser.rs` lacks userinfo rejection, `ip.is_broadcast()`, and `strip_userinfo` on emitted URLs; contradicts §§2.1 & 3 | **Fix** | Explicitly required adding userinfo rejection, `ip.is_broadcast()`, and `strip_userinfo` to `src-tauri/src/research_browser.rs` with unit tests. |
| R1-2 | **Blocker** | Hostile, Skeptic, Naive | `DeskScopeProvider` used nonexistent domains (`"agent"`, `"chat"` instead of `"agents"`, `"rooms"`, `"scoped"`), lacked `globalReloadVersion`, and left `storeChangeEffect` gating ambiguous | **Fix** | Updated §2.5 to use actual `mcp.rs` domains (`["agents", "rooms", "scoped"]` for `AgentDrawer`, `["focus"]` for `FocusSheetWidget`), increment `domainVersions[note.domain]` unconditionally per coalesced note before conflict return, add `globalReloadVersion`, define `shouldRefreshForDomains`, and normalize `domains` deps. |
| R1-3 | **Blocker** | Skeptic, Naive, Hostile | `WidgetPopover` mixed viewport `left` clamping with `<footer>`-relative `position: absolute` (offset by sidebar width) and `.desk-status-widgets` `overflow-x: auto` clipping | **Fix** | Specified `position: fixed` viewport coordinates (`bottom = window.innerHeight - barRect.top + 6`, `left = clampPopoverLeft(...)`) with `ResizeObserver` on the bar + `window` `resize`. |
| R1-4 | **Major** | Hostile, Skeptic, Naive | `busctl --json=short call ... GetAll` wraps `"data"` in a 1-element JSON array (`data[0]`); `Identity` cache & bus cap unspecified | **Fix** | Documented exact `data[0]` envelope, `(status, title, artist)` return order with `"Stopped"` default, skipping failed `GetAll`, caching only successful `Identity` reads, poisoned-`Mutex` recovery without `.unwrap()`, and capping `buses` at 16. |
| R1-5 | **Major** | Hostile, Skeptic, Naive | `FocusTimerControlContext` named `stop` instead of `reset`, omitted `setGoalMinutes`, left `safeTotalSec` coupled to `remainingSec`, and didn't specify `FocusTimerCountdown` inside the popover header | **Fix** | Corrected action names (`reset`, `setGoalMinutes`), decoupled `totalSec` from `remainingSec` in control context, and required `FocusTimerCountdown` in both bar pill and popover header. |
| R1-6 | **Major** | Hostile, Skeptic, Naive | `calibre_browser.rs` `on_new_window` navigates allowlisted same-origin targets before returning `Deny`; `set_visible` is a no-op in companion-window mode | **Fix** | Clarified §2.1 to preserve `calibre_browser.rs`'s existing allowlisted `on_new_window` handler and keep `bounds`/`set_visible` as no-ops in companion-window mode. |
| R1-7 | **Major** | Hostile, Skeptic, Naive | `MediaStatusProvider` mount site (`Shell.tsx`), unfocused startup `mediaChecked`, `blur`/fast-poll `0->1` transitions, transient error policy, and YAGNI compatibility wrapper ambiguous | **Fix** | Specified mounting `<MediaStatusProvider>` in `src/Shell.tsx` inside `<DeskToastProvider>`, direct caller updates (`FocusRoom.tsx` + `MediaWidget.tsx`, no wrapper), initial mount check, `blur` pause + `0->1` immediate refresh, transient error retry, `sendMediaAction` equality guard, and `FocusRoom.tsx` `useFastMediaPolling(true)`. |
| R1-8 | **Major** | Hostile, Naive, Skeptic | `reorderWidgets(order, sourceId, targetId)` couldn't express left/right drop edges; WebKitGTK HTML5 DnD (`setData`/`preventDefault`) and `loadWidgetOrder` deduplication unspecified | **Fix** | Updated to `reorderWidgets(order, sourceId, targetId, edge: "left" | "right")`, specified HTML5 DnD `dataTransfer.setData` + `preventDefault`, and explicitly required deduplicating `loadWidgetOrder`. |
| R1-9 | **Minor** | Hostile, Skeptic, Naive | Empty-state copy drift (`"The Focus sheet is clear."`), focus-return guard on click-outside vs `×`/`Escape`, and visibility-resume behavior for `HermesWidget`/`RemindersWidget` | **Fix** | Preserved `"The Focus sheet is clear."`, specified focus return only on `×`/`Escape`, and clarified visibility-gated 60s polls. |

**Round 1 Verdict:** 3 Blockers, 5 Majors, 1 Minor found — all unambiguous codebase-verifiable fixes applied. Proceeding to **Round 2**.

---

## Round 2

**Reader Status:**
- Naive (Cold Builder): completed
- Skeptic (YAGNI & Duplication): completed
- Hostile (Break-It Adversary & AppSec): completed (7-Point Hostile Security Pass: **Pass**)

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Finding Summary | Move | Resolution |
| --- | --- | --- | --- | --- | --- |
| R2-1 | **Major** | Naive | Transient IPC error `catch` in `MediaStatusProvider` did not state whether to preserve previous `media` or reset to `EMPTY_MEDIA` | **Fix** | Specified preserving previous `media` snapshot on transient IPC error so active player UI does not flip to `"Available on Linux desktop (MPRIS2)."`. |
| R2-2 | **Minor** | Hostile | Hold-lock-across-I/O hazard in `media.rs` `Identity` cache | **Fix** | Specified dropping `MutexGuard` before invoking `busctl` and re-acquiring only to insert resolved name. |
| R2-3 | **Minor** | Hostile | Popover anchor drifts when keyboard `ArrowLeft`/`ArrowRight` reorders open widget | **Fix** | Added `order` change trigger to popover coordinate recomputation. |
| R2-4 | **Minor** | Hostile | `useStoreRefresh` empty-array `[]` vs omitted `domains` sentinel | **Fix** | Specified branching on `domains !== undefined` rather than `domainKey !== ""`. |
| R2-5 | **Minor** | Naive | `useFocusTimerClock()` return shape (`number` vs object) & throw contract | **Fix** | Specified `useFocusTimerClock(): number` throwing outside `FocusTimerProvider`. |
| R2-6 | **Minor** | Naive | Unlayered `.desk-status-widget` border overrides Tailwind v4 utilities for drop-edge indicator | **Fix** | Specified `data-drop-edge="left" | "right"` unlayered rule in `src/styles/globals.css`. |
| R2-7 | **Minor** | Naive, Skeptic | Unused `parse_mpris_metadata_json` dead_code risk & `WidgetPopover` width (`w-80` / `320px`) & `AgentDrawer` `["agents"]` narrowing & `StatusWidgetId` re-export | **Fix** | Factored shared `extract_title_artist` helper, aligned popover fallback to `320px` (`w-80`), narrowed `AgentDrawer` to `["agents"]`, and pinned `StatusWidgetId` re-export. |

**Round 2 Verdict:** **Pass.** 0 Blockers, 0 remaining Majors, clean Spec Hygiene Gate, 0 `goldfish-followup` issues required. All Round 1 and Round 2 fixes applied to `docs/specs/speed-and-shell-rescue.md`. Ready for Autonomous Build Engine.
