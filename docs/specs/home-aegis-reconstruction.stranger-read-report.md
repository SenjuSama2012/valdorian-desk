# Stranger-Read Report — `docs/specs/home-aegis-reconstruction.md`

**Spec:** `docs/specs/home-aegis-reconstruction.md`
**Fence:**
- **IS:** Reconstructing the `Home` (`Aegis`) landing dashboard (`src/Home.tsx`) with a pure view-model (`src/home/homeModel.ts` + tests) and wiring `?date=YYYY-MM-DD` deep-link support in `src/Calendar.tsx`, reusing existing `DeskClient` methods only.
- **IS NOT:** Adding Rust/SQLite `Store` verbs or migrations, adding inline card/focus/event editors on Home, adding live network polling of Hermes gateways on Home, or modifying Focus/Boards/Lyceum/Library/Settings rooms.

---

## Round 1

**Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed)
**Verdict:** Failed early-exit (1 Blocker, 7 deduplicated Majors — all autonomously fixable; 0 Hand-Back). Proceeded to Round 2 after fixing all findings cleanly.

| ID | Severity | Raised By | Summary | Triage & Real Fix Applied |
| --- | --- | --- | --- | --- |
| F1 | **Blocker** | Naive, Skeptic, Hostile | `BoardCard` uses `card_date` (not `day`) and has no `updated_at` field. | **Fix:** Renamed all `card.day` to `card.card_date` and changed `selectPriorityCards` tie-breaker to `priority ASC → card_date !== null → card_date ASC → position ASC → id ASC`. |
| F2 | **Major** | Naive, Skeptic, Hostile | `buildHomeDayMap` omitted `card_type === "advanced"` (violating `AGENTS.md` / `Calendar.tsx`) and duplicated `CalendarItem` / `sortDayItems`. | **Fix:** Specified `buildHomeDayMap` returning `Map<string, CalendarItem[]>` sorted via `sortDayItems`, requiring `archived_at === null && card_type === "advanced" && card_date !== null`, fed directly from `allActive` (removing redundant `listDatedBoardCards()`). |
| F3 | **Major** | Naive, Skeptic, Hostile | Duplicated `isEditableTarget` from `src/hooks/use-global-shortcuts.tsx`; Shadow DOM & modal/`Escape` precedence underspecified. | **Fix:** Reused `isEditableTarget` inside `isEditableKeyboardEvent(event)` checking `target` + `composedPath()`, guarded `/` and `Escape` with `!dismissCtx?.hasBlockingModal()`. |
| F4 | **Major** | Naive, Hostile | Missing async race guards (`loadDashboard` overlap, board/column switch race, deleted board on refresh, optimistic vs disabled ambiguity, load vs action errors, `dueBoardCards` local timestamp format). | **Fix:** Added `loadSeqRef` generation counter, `columnsLoading` submit guard + `resolveBoardId`/`resolveColumnId` on refresh, disabled-in-flight `busyFocusIds`/`busyReminderIds`, separate `loadError` vs `actionError`, `formatLocalNow` (`YYYY-MM-DD HH:MM`), and 60s clock tick. |
| F5 | **Major** | Naive, Hostile | Tablet stacking order contradicted 2-column Desktop DOM grouping. | **Fix:** Aligned Tablet stacking order to natural DOM order (`Focus → Priority/Reminders → Mini Calendar + Day Preview → Hermes Pulse`). |
| F6 | **Major** | Naive, Hostile, Skeptic | `Calendar.tsx` `?date=` lifecycle (snap-back risk) and state names (`selected`/`cursor`/`selectDay`). | **Fix:** Specified calling existing `selectDay(dateParam, { openInspector: true })` and clearing `?date` via `setSearchParams(..., { replace: true })` on consume. |
| F7 | **Major** | Naive, Hostile, Skeptic | Hardcoded `"Open Conclave →"` violated `GLOSSARY.md`; `timeOfDayGreeting` boundary hours (`0–4`) and non-Custodes faction masthead undefined; duplicate Hermes masthead pill. | **Fix:** Replaced hardcoded room labels with `wornName(...)`, locked `timeOfDayGreeting` (`5–11` morning, `12–17` afternoon, `18–23`/`0–4` evening), defined all 3 paint registers, and removed duplicate masthead Hermes pill. |
| F8 | **Minor** | Naive, Skeptic, Hostile | `Storage` injection for `bun test`, `WEEKDAYS.slice(0, 2)`, `FactionSeal`/`Skeleton`/`isoDate` reuse, Due Reminders strip details, and all 4 Room Doors secondary lines. | **Fix:** Explicitly specified all helpers, reuse seams, and exact copy/empty states in `docs/specs/home-aegis-reconstruction.md`. |

---

## Round 2 (Final)

**Readers:** `Naive R2` (completed), `Skeptic R2` (completed), `Hostile R2` (completed)
**Verdict:** **Pass.** All Round 2 findings (1 Blocker + 2 Majors + Minors) were unambiguous and fixed cleanly in `docs/specs/home-aegis-reconstruction.md`. Spec Hygiene Gate is clean. Zero `goldfish-followup` issues needed.

| ID | Severity | Raised By | Summary | Triage & Real Fix Applied |
| --- | --- | --- | --- | --- |
| R2-F1 | **Blocker** | Naive R2, Skeptic R2, Hostile R2 | `DismissStackContext` is module-private in `src/hooks/use-global-shortcuts.tsx`, and `hasBlockingModal()` does not cover non-blocking overlays (`AgentDrawer`, popovers) on `Escape`. | **Fix:** Added minimal `useHasBlockingModal()` export to `src/hooks/use-global-shortcuts.tsx` in Scope for `/` guard, and switched `Escape` blur to `useDismissLayer("home-capture-focus", 50, captureFocused, ...)` so `DismissStackProvider` closes overlays first. |
| R2-F2 | **Major** | Hostile R2, Naive R2 | Board Quick-Capture could leave stale `captureColumns` on board switch / `listColumns` failure / `useStoreRefresh`, and persistence timing during async column load was unclear. | **Fix:** Cleared `captureColumns = []` on board switch, disabled column `<select>` while `columnsLoading`, reset `columnsLoading = false` in `finally`, refreshed columns on `loadDashboard`, and persisted destination on resolve when user-initiated. |
| R2-F3 | **Major** | Naive R2, Skeptic R2 | `actionError` render location, `dismissBoardCardReminder` error path, `hasLoaded` initial failure vs silent refresh failure, `priorityCount` uncapped definition, and Hermes/Chat Door duplication. | **Fix:** Specified `actionError` inline below Quick-Capture, `dismissBoardCardReminder` error handling, `hasLoaded` gating, uncapped `totalPriorityCount`, and deduplicated Chat Room Door secondary copy. |
| R2-F4 | **Minor** | Hostile R2, Naive R2 | Untrimmed `?date=` in `Calendar.tsx`, missing `submittingCapture` guard, `isEditableKeyboardEvent` optional `composedPath`, `formatDayInspectorHeading`, `CalendarDays` fallback, and semantic Shield Host badge tokens. | **Fix:** Applied all minor clarifications cleanly in `docs/specs/home-aegis-reconstruction.md`. |
