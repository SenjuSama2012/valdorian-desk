# Calendar UI/UX Reconstruction Specification

> **Origin:** Grill with Senju session (`20261208T185547-a960`, `Q1=A`..`Q6=A`) + Goldfish Round 1 fixes (`Naive`, `Skeptic`, `Hostile`).
> **Scope:** Frontend UI/UX reconstruction of **Calendar** (`src/Calendar.tsx`, `src/calendar/calendarModel.ts`, `src/calendar/calendarModel.test.ts`) onto Tailwind v4 + `--desk-*` semantic tokens (`src/styles/globals.css`). Zero Rust backend or SQLite schema changes.

---

## 1. Fence & Non-Goals

### In Scope
1. **Unified Token Migration & Root Container (`src/Calendar.tsx`):**
   - Use `<section aria-label="Calendar" className="flex h-full min-h-0 flex-1 flex-col overflow-hidden text-xs text-foreground">` (NOT `<main>`, avoiding unlayered `App.css` `main { min-height: 100vh; padding: 48px 40px; }`).
   - Replace all legacy `.cal-*`, `.day-*`, `.timeline`, `.dock.cal-talk` classes with Tailwind v4 utilities backed strictly by `--desk-*` / shadcn semantic tokens. Keep shared `App.css` rules intact.
2. **Top Workspace Toolbar & Compact Diablo Sync Bar (`Q1=A`, `Q2=A`, `Q6=A`):**
   - **Toolbar:**
     - View switcher (`Month | Week | Day` as `role="tablist"` / `role="tab"`, `aria-selected`, all tabs focusable) — switching views anchors on `selected`.
     - Navigation (`Prev`, `Today`, `Next`): `Today` sets both `selected = today` and `cursor = parseIsoDate(today)`. Period title uses `formatMonth` (Month), `formatWeekRange` (Week), or `formatStoredDate` (Day).
     - Mutually exclusive layer filter pills (`All | Notes | Tasks | Board Cards`, `aria-pressed`) filtering Month, Week, Day, `+N more` counts, and Day Inspector counts consistently.
     - Day Inspector toggle (`PanelRight`, `aria-expanded`, starts **expanded**).
   - **Compact Diablo Sync Bar:**
     - `Sync queued cards (N)` button: refreshes `listQueuedDiabloCards()` on mount, `useStoreRefresh`, and in `finally` after sync; when `N === 0`, clicking shows the existing info toast (`"No board cards are currently queued for Diablo."`). When `N > 0`, opens unified `ConfirmDialog` (ADR 0011) before calling `syncQueuedDiabloCards`, toasting success or partial failure via `useDeskToast` and showing inline error if needed.
     - `Prompt on date change` opt-in toggle (`readDiabloDatePrompt` / `writeDiabloDatePrompt`).
     - **`Ask Diablo`** button: calls `openAgentDrawer(\`Calendar (${formatStoredDate(selected, dateStyle)}): \`)`.
   - Remove the duplicate hardcoded `cal-talk` sidebar from `Calendar.tsx` (`Q2=A`). Keep `src/talkMidnight.ts` and `src/talkMidnight.test.ts` untouched.
3. **Scope Publishing & Live Refresh:**
   - `usePublishScope` publishes `{ scopeType: "calendar", scopeId: "global", label: \`Calendar · ${formatStoredDate(selected, dateStyle)}\`, dirty: editingEventId !== null }` — keeping `scopeId: "global"` so `storeChanged.ts` `useStoreRefresh` and `AgentDrawer` thread continuity work cleanly.
   - `useStoreRefresh` reloads `listCalendarEvents()`, `listDatedBoardCards()`, and `listQueuedDiabloCards()`.
4. **Month, Week, and Day Views (`Q4=A`):**
   - **60-second clock tick** derives both `today` (ISO date) and current minute-of-day so the `today` highlight and current-time hairline never go stale across midnight.
   - **Month View:**
     - 7-column weekday header + scrollable 6-row (`42`-cell) grid (`grid-cols-7 auto-rows-[minmax(112px,1fr)] flex-1 overflow-y-auto`).
     - Each cell is `<div role="gridcell">` (never `<button>` wrapping interactive children!) with a clickable day header button and up to **3 visible pills** (ordered via `sortDayItems`) + clickable `+N more` button that selects that day and opens the Day Inspector.
     - Board-card pills are `draggable`, show `#priority` (if set), strikethrough when `completed_at !== null`, and queued dot when `diablo_marked_at !== null`; clicking opens `/boards?board=X&card=Y`.
   - **Week View:**
     - Horizontally scrollable wrapper (`min-w-[680px]`) so Week never crushes when Sidebar + Day Inspector + `AgentDrawer` are open.
     - Sticky 7-day header + sticky **7-column per-day All-Day / Unscheduled strip** (`max-h-24 overflow-y-auto`, each column drops `card:<id>` to `(day, null)`) outside the 24h scroll container (`scrollbar-gutter: stable`).
     - Scrollable 24-hour time grid (`00:00`–`23:00`, auto-scrolled to `07:00` only when entering Week/Day view — never reset on Prev/Today/Next) with `12h`/`24h` labels (`readMilitaryTime()`), current-time hairline on `today`, and clickable empty hour slots that select `(day)`, open Day Inspector, pre-fill Quick-Add `at = "HH:00"`, and focus the Quick-Add title input via a focus-request `useEffect`.
     - Same-hour items stack cleanly inside each hour cell (`flex flex-col gap-0.5`) so concurrent events/cards never overlap or bleed across hour borders; Board Cards remain `draggable`.
   - **Day View:**
     - Single-day All-Day / Unscheduled strip + scrollable 24-hour timeline reusing the same clean stacking, current-time hairline, click-to-prefill, and drag/drop rules.
5. **Drag-and-Drop Card Rescheduling (ADR 0010):**
   - Validate `card:<positive-int>` (`Number.isInteger(id) && id > 0`).
   - Diff IPC calls: only call `desk.setBoardCardDate(id, day)` when `card.card_date !== day`; only call `desk.setBoardCardTime(id, nextAt)` when `hour !== undefined && card.at_time !== nextAt` (avoiding spurious `reminded_at = NULL` resets on Month day drops).
   - Always reload `listDatedBoardCards()` and `listQueuedDiabloCards()` in `finally`.
6. **Day Inspector: Unified Quick-Add & Inline Edit (`Q5=A`):**
   - Collapsible `w-[360px]` right panel showing formatted `selected` date, filtered item count, and collapse button.
   - **Quick-Add Composer:** `<form>` with Title `<input>`, `Note | Task` pill toggle, optional `<input type="time">`, and `Add` button; clears both `text` and `at` on successful submit.
   - **Inline Edit:** Explicit Edit button enters inline edit for `text` and `at_time` (`kind` is immutable per existing Rust API) with explicit `Save` / `Cancel` buttons (blocks empty/whitespace-only text, no `onBlur` race). Registers `useDismissLayer("calendar-inline-edit", DISMISS_PRIORITY.cardDetailPane, editingEventId !== null, cancelEdit)` so `Escape` cancels editing instead of closing `AgentDrawer`. Switching `selected` date cancels any active edit cleanly.
   - **Single Unified `confirm` State:** `{ kind: "delete-event"; id: number; text: string } | { kind: "sync-diablo"; cards: BoardCard[] } | null` so only one `ConfirmDialog` mounts at a time.
7. **Pure Calendar Model & Tests (`src/calendar/calendarModel.ts`, `src/calendar/calendarModel.test.ts`):**
   - Strict `parseIsoDate` (roundtrip validated, returns `Date | null`), `isoDate`, `addDays`, `startOfWeek`, `monthGridDays`, `weekGridDays`, `formatWeekRange`, `hourOf`, `minuteOf`, `parseCardDragId`, `CalendarLayerFilter`, `CalendarItem`, `filterCalendarItems`, and `sortDayItems` (defensively filtering `card_type === "advanced"`).

### Explicitly Out of Scope (`Q3=A`)
- Rust backend or SQLite schema changes.
- Direct Rust CalDAV `.ics` pulling from the configured CalDAV server (tracked on the Calendar board as Promising `#1`).
- New npm packages.
