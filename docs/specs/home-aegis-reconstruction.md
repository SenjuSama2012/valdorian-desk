# Home (`Aegis`) Command Dashboard Reconstruction

**Target Room:** `Home` (`id: "home"`, Custodes coat: `Aegis`, route: `/`)
**Store / Rust Changes:** None — reuses existing `DeskClient` methods (`listFocusLines`, `setFocusLineDone`, `addFocusLine`, `focusSitting`, `listBoards`, `listColumns`, `listBoardCards`, `addBoardCard`, `dueBoardCards`, `dismissBoardCardReminder`, `listCalendarEvents`, `listBooks`, `listDrafts`, `listAgents`). No new `Store` verbs in `core/src/db.rs`.
**New Dependencies:** None (`docs/TYPESCRIPT.md` package list strictly respected).

---

## 1. Fence & Scope

### In Scope
1. **Minimal Shortcut Seam (`src/hooks/use-global-shortcuts.tsx`):**
   - Export `useHasBlockingModal(): () => boolean` reading `DismissStackContext` (returns `() => ctx?.hasBlockingModal() ?? false`) so room-level shortcuts like Home's `/` can respect active blocking modals without exposing the private context.

2. **Pure Home View-Model Seam (`src/home/homeModel.ts` + `src/home/homeModel.test.ts`):**
   - **Greeting generator** `timeOfDayGreeting(hour: number): "Good morning" | "Good afternoon" | "Good evening"`:
     - Normalizes finite hours via `const h = ((Math.floor(hour) % 24) + 24) % 24` (non-finite defaults to `12`).
     - `5 <= h && h <= 11` → `"Good morning"`
     - `12 <= h && h <= 17` → `"Good afternoon"`
     - `h >= 18 || h <= 4` → `"Good evening"`
   - **Local timestamp formatter** `formatLocalNow(date: Date): string`:
     - Returns `"YYYY-MM-DD HH:MM"` in local time (matching `BoardsRoom.tsx`'s `localNow()` and `core/src/db/cards.rs` / `previewAdapter.ts`) for `desk.dueBoardCards(formatLocalNow(now))`.
   - **Deterministic Priority Queue selector** `selectPriorityCards(cards: readonly BoardCard[], limit = 5): BoardCard[]`:
     - Filters to cards where `archived_at === null && completed_at === null && priority !== null && priority >= 1 && priority <= 99`.
     - Sorts deterministically by:
       1. `priority ASC`
       2. Dated cards before undated cards (`card_date !== null` before `card_date === null`), and among dated cards `card_date ASC` (lexicographic ISO `YYYY-MM-DD`)
       3. `position ASC`
       4. `id ASC`
     - Returns at most `limit` items.
   - **Calendar mini-grid day aggregation** `buildHomeDayMap(events: readonly CalendarEvent[], cards: readonly BoardCard[]): Map<string, CalendarItem[]>`:
     - Reuses `CalendarItem` and `sortDayItems` from `src/calendar/calendarModel.ts`.
     - Groups every `CalendarEvent` under `event.day`.
     - Groups every `BoardCard` with `archived_at === null && card_type === "advanced" && card_date !== null` under `card.card_date` (matching `AGENTS.md` and `filterCalendarItems` in `src/calendar/calendarModel.ts` so Simple cards never appear on the calendar even if a date is stored; completed advanced cards remain visible and are styled with `line-through` + muted text).
     - Sorts each day's `CalendarItem[]` using `sortDayItems`.
   - **Quick-capture destination persistence helpers:**
     - `type CaptureDestination = { boardId: number; columnId: number };`
     - `readCaptureDestination(storage?: Pick<Storage, "getItem"> | null): CaptureDestination | null` — reads `localStorage` key `"desk-home-capture-dest"`, parses JSON, validates finite numeric `boardId` and `columnId`, returns `null` on missing/corrupt/restricted storage.
     - `writeCaptureDestination(boardId: number, columnId: number, storage?: Pick<Storage, "setItem"> | null): void` — writes JSON `{ boardId, columnId }` inside `try/catch`.
     - `resolveBoardId(savedBoardId: number | null, currentBoardId: number | null, boards: readonly BoardRecord[]): number | null` — prefers `currentBoardId` if present in `boards`, else `savedBoardId` if present in `boards`, else `boards[0]?.id ?? null`.
     - `resolveColumnId(savedColumnId: number | null, columns: readonly BoardColumn[]): number | null` — prefers `savedColumnId` if present in `columns`, else `columns[0]?.id ?? null`.
   - **Keyboard shortcut event guard** `isEditableKeyboardEvent(event: { target: EventTarget | null; composedPath?: () => EventTarget[] }): boolean`:
     - Delegates to `isEditableTarget` from `src/hooks/use-global-shortcuts.tsx` on `event.target` AND (when `typeof event.composedPath === "function"`) checks every element in `event.composedPath()`.

3. **Home (`Aegis`) Command Dashboard (`src/Home.tsx`):**
   - **Data Loading & Concurrency Contract:**
     - Uses `isoDate` and `formatDayInspectorHeading` from `src/calendar/calendarModel.ts` (removing private `todayIso()`), and `readDateStyle()` / `readMilitaryTime()` from `src/dates.ts`.
     - Runs a 60-second `setInterval` clock tick (`now` state) so greeting and `today` highlight never go stale across hour or midnight boundaries.
     - `loadDashboard(opts?: { silent?: boolean })` uses a monotonically increasing `loadSeqRef` counter so stale overlapping async responses never overwrite newer state.
     - Initial mount sets `loading = true` and renders `<Skeleton />` placeholders (`src/components/ui/skeleton.tsx`); background refreshes (`useStoreRefresh` and post-mutation reloads) pass `{ silent: true }` and never flash skeletons.
     - Tracks `hasLoaded` boolean: if the initial fetch fails (`!hasLoaded`), displays the top-level `loadError` `role="alert"` banner with a working `"Retry"` button (which clears `loadError` and re-runs `loadDashboard()`) and hides the Deck/Doors panels so misleading empty states never appear. If a `{ silent: true }` refresh fails while `hasLoaded` is true, keeps existing data visible and surfaces an error toast.
     - Fetches `listFocusLines`, `focusSitting`, `listBoards`, `listBooks`, `listDrafts`, `listAgents`, `listCalendarEvents`, `dueBoardCards(formatLocalNow(new Date()))`, and `Promise.all(boardList.map((b) => desk.listBoardCards(b.id)))`. Feeds `allActive` (`archived_at === null`) directly into `selectPriorityCards`, `buildHomeDayMap`, `pinnedCard`, and `openCardsCount` (no redundant `listDatedBoardCards()` call).
     - Separates `loadError: string | null` from `actionError: string | null` (rendered as a dismissible inline `role="alert"` directly below the Quick-Capture bar, cleared on the start of the next mutation or dismiss click, never wiped by background `useStoreRefresh`).
   - **Dual-Register Masthead (3 Paint Registers):**
     - Formatted date uses `now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })`.
     - Summary line shows `${focusLines.length} open focus · ${dueCards.length} due reminder${dueCards.length === 1 ? "" : "s"}`.
     - **Adeptus Custodes (`paint === "custodes"`):** Engraved `Cinzel` (`custodes-masthead`) **Aegis** command sanctum header with `CustodesCrest`, active Shield Host badge (from `shieldHostOptions` for `host` via `useLook()`, styled with `--desk-cloth` / `--desk-cloth-ink` / `--desk-cloth-border` semantic tokens), formatted date, and summary line. Literal `paint === "custodes"` check preserved in `src/Home.tsx` (`src/seam.test.ts:118`).
     - **Other non-Quiet faction paints (`!isQuietPaint(paint) && paint !== "custodes"`):** `FactionEmblem` + `wornName("Home", "home", paint)` heading + formatted date + summary line.
     - **Quiet Palettes (`isQuietPaint(paint)`):** Calm editorial header showing `${timeOfDayGreeting(now.getHours())} · ${todayLabel}` + summary line.
   - **Quick-Capture / Ask Hermes Command Bar:**
     - Segmented mode toggle: `Focus` | `Board` | `Ask Hermes`.
     - Input field with contextual placeholder and `/` shortcut hint badge.
     - Pressing `/` focuses the capture input ONLY when `!event.ctrlKey && !event.metaKey && !event.altKey && !hasBlockingModal() && !isEditableKeyboardEvent(event)`.
     - Blurring on `Escape` is registered via `useDismissLayer("home-capture-focus", 50, captureFocused, () => captureInputRef.current?.blur())` (priority `50` < `cardDetailPane: 100` < `agentDrawer: 200` < `blockingModal: 500`), so `DismissStackProvider` deterministically closes any open modal/drawer/popover first and only blurs the capture input when no overlay is open.
     - `submittingCapture` boolean guard disables submit while `addFocusLine` / `addBoardCard` is in flight so rapid Enter/click never creates duplicates.
     - When `Board` is active:
       - Shows Board + Column `<select>` controls.
       - Board selection validates via `resolveBoardId(saved?.boardId ?? null, current, boardList)` on every refresh.
       - Switching `captureBoardId` immediately sets `columnsLoading = true`, `captureColumns = []`, and `captureColumnId = null` (disabling the column `<select>` and Board submit until `desk.listColumns(captureBoardId)` resolves with a `cancelled` guard, resetting `columnsLoading = false` in `finally` when not cancelled).
       - The column loader effect also re-runs when `columnsRefreshTick` increments on `loadDashboard` refreshes so externally added/deleted columns stay in sync.
       - On `listColumns` resolve, picks `resolveColumnId(saved?.boardId === captureBoardId ? saved.columnId : null, cols)` and persists `{ boardId, columnId }` via `writeCaptureDestination` when the user changed the Board or Column `<select>`.
       - If `listColumns` fails, surfaces `actionError` (never silently swallowed). If `!columnsLoading && (boards.length === 0 || captureColumns.length === 0)`, disables Board submit with helper hint `"Create a board and column first."`.
   - **Asymmetric 2-Column Command Deck (`grid-cols-1 lg:grid-cols-12`, Left `lg:col-span-7` / Right `lg:col-span-5`):**
     - **Left Column (`flex flex-col gap-5 lg:col-span-7`):**
       1. **Focus (`Vigil`) Panel:**
          - Preceded by `<FactionDivider paint={paint} />` when `isCustodesSkin(paint)`.
          - Header with `Spear` + `Eagle` (when `paint === "custodes"`) or `FactionEmblem`, room title via `wornName("Focus", "focus", paint)`, open count badge, and `"Enter ${wornName("Focus", "focus", paint)} →"` link (`/focus`).
          - Pinned Board Card banner (when `sitting.pinned_card_id` resolves to a non-archived card, `archived_at === null`, matching `FocusRoom.tsx`) with board name and `"Open card →"` jump to `/boards?board=<board_id>&card=<id>`.
          - Top 5 open Focus lines (`focusLines.slice(0, 5)`) with interactive inline checkboxes calling `desk.setFocusLineDone(line.id, true)`. Uses disabled in-flight state (`busyFocusIds` set — disables the row button while awaiting, no optimistic removal; on success toasts `"Completed in Focus."` and reloads silently; on error re-enables, sets `actionError`, and shows error toast). If `focusLines.length > 5`, renders a `"+N more in ${wornName("Focus", "focus", paint)} →"` link.
          - Empty state: `"The Focus sheet is clear. Capture a line above or enter Focus."`
       2. **Priority Orders (`#1–#99`) & Due Reminders Panel:**
          - Heading: `isCustodesSkin(paint) ? "Priority Orders" : "Priority Queue"` with `"Open ${wornName("Boards", "boards", paint)} →"` link (`/boards`).
          - Renders `selectPriorityCards(allActive, 5)`: each row is a `<button type="button">` navigating to `/boards?board=<board_id>&card=<id>`, showing `<FactionSeal paint={paint} label={`#${card.priority}`} />`, card title, board name badge, and formatted date (`formatStoredDate(card.card_date, dateStyle)` when `card.card_date !== null`).
          - Empty state (0 prioritized cards): `"No prioritized cards yet."` + `"Assign priorities in ${wornName("Boards", "boards", paint)} →"` link (`/boards`).
          - **Due Reminders Strip** (static compact sub-section at the bottom of the panel, separated by a hairline border): shows `"Due Reminders (N)"`. When empty: `"No due reminders."`. When non-empty: each row shows a click-to-open button (`/boards?board=<board_id>&card=<id>`) with title, board name, and formatted `card_date` / `at_time` (if set), plus an explicit `"Dismiss"` icon button (`desk.dismissBoardCardReminder(card.id)`, disabled while in `busyReminderIds`, `aria-label="Dismiss reminder for <title>"`, on success toast `"Reminder dismissed."` + silent reload; on error re-enables, sets `actionError`, and shows error toast).
     - **Right Column (`flex flex-col gap-5 lg:col-span-5`):**
       1. **Calendar (`Chronarium`) Mini-Grid & Day Preview Panel:**
          - Header with `<FactionRoomIcon roomId="calendar" paint={paint} fallback={CalendarDays} ... />`, room title via `wornName("Calendar", "calendar", paint)`, month/year label (`December 2026`), Prev/Next month `<button>` chevrons (shifting `calendarCursor` by -1/+1 month), a `"Today"` reset button (shown whenever `selectedIso !== todayIso` or cursor month differs from today's month; resets both `selectedIso` and `calendarCursor` to today), and `"Open ${wornName("Calendar", "calendar", paint)} →"` link (`/calendar?date=<selectedIso>`).
          - 7-column compact month grid (`monthGridDays(calendarCursor)` from `src/calendar/calendarModel.ts`) with 2-letter weekday headers (`WEEKDAYS.map((d) => d.slice(0, 2))` → `Su Mo Tu We Th Fr Sa`).
          - Each day cell is a `<button type="button">` (`min-h-8`) with `aria-pressed={dayIso === selectedIso}` and `aria-label` containing full date + item count. Distinct styling for Selected Day (`bg-primary text-primary-foreground`), Today (accent ring/border when not selected, plus ring when selected), out-of-month muted days, and an activity dot when `(dayMap.get(dayIso)?.length ?? 0) > 0`.
          - Single-clicking a day sets `selectedIso = dayIso` (and shifts `calendarCursor` if the clicked day is in an adjacent month); double-clicking a day navigates directly to `/calendar?date=<dayIso>`.
          - **Selected Day Schedule** directly beneath the mini-grid: shows heading (`selectedIso === todayIso ? "Today · " + formatDayInspectorHeading(selectedIso) : formatDayInspectorHeading(selectedIso)`) + sorted `CalendarItem[]` from `dayMap.get(selectedIso)` (capped at 6 visible rows with `"+N more in ${wornName("Calendar", "calendar", paint)} →"` link to `/calendar?date=${selectedIso}` if more). Events link to `/calendar?date=<selectedIso>` with time formatted via `formatStoredTime(event.at_time, militaryTime)` and `note`/`task` badge; Board cards navigate to `/boards?board=<board_id>&card=<id>` with `<FactionSeal>` (if prioritized), time, and `line-through text-muted-foreground` if `card.completed_at !== null`. Empty state: `"Nothing scheduled for this day."`
       2. **Hermes Pulse Card (compact):**
          - Displays active registered agent count (`${agents.length} agent${agents.length === 1 ? "" : "s"}`), up to 3 agent name pills (`agents.slice(0, 3)` + `"+K"` if more, or `"No agents configured"` when 0), and two direct actions: `"Summon Drawer"` (`openAgentDrawer()`) and `"Open ${wornName("Chat", "chat", paint)} →"` (`/chat`).
   - **Bottom Anchor — Enriched Live Room Doors (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`):**
     - The 4 doors (`Boards`, `Library`, `Lyceum`, `Chat`) with `FactionCorners`, `FactionRoomIcon`, `wornName` title (`custodes-masthead` in Custodes), primary count, and deterministic secondary contextual line:
       - **Boards:** primary `${openCardsCount} open card${openCardsCount === 1 ? "" : "s"}`; secondary `${totalPriorityCount} prioritized` (uncapped count `selectPriorityCards(allActive, Number.POSITIVE_INFINITY).length`, or `"No priorities set"` when 0).
       - **Library:** primary `${books.length} book${books.length === 1 ? "" : "s"}`; secondary `books[0]?.title` (latest book title) or `"Shelf is empty"`.
       - **Lyceum:** primary `${drafts.length} draft${drafts.length === 1 ? "" : "s"}`; secondary `drafts[0]?.title || "Untitled draft"` (when `drafts.length > 0`) or `"No drafts yet"`.
       - **Chat:** primary `${agents.length} agent${agents.length === 1 ? "" : "s"}`; secondary `"Direct chat & rooms"` (avoiding duplicating the Hermes Pulse pills above).

4. **Calendar Deep-Link Support (`src/Calendar.tsx`):**
   - Read `?date=YYYY-MM-DD` via `useSearchParams()` from `react-router`.
   - In a `useEffect` keyed on `dateParam = searchParams.get("date")`: if `dateParam !== null`, parse via `const parsed = parseIsoDate(dateParam)`. If `parsed !== null`, call `selectDay(isoDate(parsed), { openInspector: true })` (normalized via `isoDate(parsed)` so padded whitespace never leaks into `selected`), then consume/clear the `date` param via `setSearchParams` with `{ replace: true }` (preserving any other search params). Ignore invalid `?date=` strings safely without throwing.

### Out of Scope
- No new Rust/SQLite `Store` verbs or schema migrations.
- No inline editing of Focus line text, board card fields, or calendar event creation inside Home.
- No live HTTP/network polling of Hermes gateways from Home.
- No changes to `FocusRoom.tsx`, `WritingDesk.tsx`, `LibraryRoom.tsx`, `BoardsRoom.tsx`, or `SettingsRoom.tsx`.

---

## 2. UI Surface Contract (`ui-ux-standards`)

### Layout Hierarchy & Responsive Rules
- Container: `mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 sm:p-6`.
- **Desktop (`>= 1024px` / `lg`):** Masthead → Quick-Capture Bar → 12-col Asymmetric Deck (Left 7 cols: Focus + Priority/Reminders; Right 5 cols: Mini Calendar + Day Preview + Hermes Pulse) → 4-col Live Room Doors.
- **Tablet (`640px–1023px`):** Single-column Deck following natural DOM order (`Focus → Priority/Reminders → Mini Calendar + Day Preview → Hermes Pulse`) + 2×2 Room Doors.
- **Narrow (`<= 640px`):** Single-column stack; Quick-Capture controls wrap cleanly (`flex-wrap`), mini-grid cells remain tappable (`min-h-8`), no horizontal page overflow.

### Theme & Contrast Contract
- All colors use semantic `--desk-*` / Tailwind theme tokens (`bg-card`, `text-foreground`, `text-muted-foreground`, `border-border`, `bg-primary`, `text-primary-foreground`, `bg-accent`, `--desk-gold`, `--desk-cloth`, `--desk-cloth-ink`, `--desk-cloth-border`). Zero hardcoded hex colors in `src/Home.tsx`.
- `.custodes-framed` + `<FactionCorners paint={paint} />` applied to all major panels when `isCustodesSkin(paint)` is true.
- All Quiet Palettes + Light/Dark modes + Adeptus Custodes (Dark/Light × all 4 Shield Hosts) maintain `>= 4.5:1` text contrast.

### Interactive State Coverage
- **Loading:** Initial dashboard fetch renders `<Skeleton />` placeholders inside Deck panels. Silent refreshes do not flash skeletons.
- **Empty:** Explicit calm empty states for Focus lines, Priority Queue (with Boards link), Due Reminders, Selected Day Schedule, Hermes Pulse, and all 4 Room Doors.
- **Error:** `loadError` renders a top-level `role="alert"` banner with `"Retry"` (hiding empty panels if `!hasLoaded`). `actionError` renders a dismissible inline `role="alert"` below Quick-Capture + toast without losing capture input.
- **In-flight mutation guards:** `submittingCapture`, `busyFocusIds`, `busyReminderIds`, and `columnsLoading` prevent double-submit and stale-column bugs.

### Keyboard & Focus Accessibility
- Every interactive control (`<button>`, `<Link>`, `<input>`, `<select>`) is natively focusable with `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`.
- `/` shortcut guarded by `!hasBlockingModal()`, no modifier keys, and `!isEditableKeyboardEvent(event)`.
- `Escape` inside Quick-Capture blurs via `useDismissLayer("home-capture-focus", 50, captureFocused, ...)` so modals/drawers/popovers always dismiss first.
- Mini-grid day buttons use `type="button"`, `aria-pressed`, and full-date + count `aria-label`.

---

## 3. Verification Plan
1. **Unit tests (`src/home/homeModel.test.ts`):**
   - `timeOfDayGreeting` boundary hours (`0`, `4`, `5`, `11`, `12`, `17`, `18`, `23`, plus negative/overflow normalization).
   - `formatLocalNow` returns `"YYYY-MM-DD HH:MM"` zero-padded local time.
   - `selectPriorityCards` filtering (excludes archived, completed, null/out-of-range priority), deterministic sorting (`priority ASC` → `card_date !== null` before `null` → `card_date ASC` → `position ASC` → `id ASC`), and `limit` cap.
   - `buildHomeDayMap` grouping of events + advanced dated board cards only (excludes Simple cards even with `card_date` and excludes archived cards; preserves completed advanced cards; sorts via `sortDayItems`).
   - `readCaptureDestination` / `writeCaptureDestination` with injected mock `Storage`, corrupt JSON recovery, and `resolveBoardId` / `resolveColumnId` deleted-item fallback.
   - `isEditableKeyboardEvent` returns `true` for `INPUT`, `TEXTAREA`, `SELECT`, `isContentEditable`, and `composedPath` editable nodes, and `false` for `DIV`/`BUTTON`.
2. **Existing test suite:** `bun test` (including `src/seam.test.ts` and `src/themeContrast.test.ts`), `bun run build` (`tsc && vite build`), and `cargo test --manifest-path src-tauri/Cargo.toml` all green.
