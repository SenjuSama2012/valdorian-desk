# Spec: Deepen Frontend Glass (`DeskClient` Two-Adapter Seam + `Boards` Extraction)

## Goal
Deepen the React/TypeScript frontend glass of Valdorian Desk in one coordinated pass with zero visual regressions and zero new features:
1. **Candidate 02 (Two-Adapter `DeskClient` Seam):** Replace all inline `deskBridge() ? invoke(...) : preview*(...)` branches and raw `@tauri-apps/api/core` `invoke(...)` calls across all room files with one typed `DeskClient` module (`src/desk/index.ts`, deleting `src/desk.ts`) behind two real adapters (`TauriDeskAdapter` for desktop, `PreviewDeskAdapter` for browser preview and unit tests).
2. **Candidate 04 (Extract `Boards` & Pure `boardModel.ts` out of `src/App.tsx`):** Shrink `src/App.tsx` (2,705 lines) to a slim route shell by extracting `SettingsRoom` / `Themes` / `UpdateSection`, `CardPickers`, `BoardsRoom`, and a pure in-process `boardModel.ts` core (tested via `bun test`), while eliminating the N+1 `list_card_diablo_lines` IPC loop on board load.

## Fence
- **In scope:**
  - Replacing `src/desk.ts` with `src/desk/` (`types.ts`, `client.ts`, `tauriAdapter.ts`, `previewAdapter.ts`, `index.ts`) as the sole `"./desk"` / `"../desk"` entrypoint.
  - Migrating all 8 UI files (`Home.tsx`, `Calendar.tsx`, `ChatRoom.tsx`, `Reader.tsx`, `Writer.tsx`, `BoardPane.tsx`, `BoardsRoom.tsx`, `SettingsRoom.tsx`) to call `desk.*` with zero `deskBridge()` branches and zero `@tauri-apps/api/core` imports outside `src/desk/`.
  - Extracting `src/boards/boardModel.ts`, `src/boards/CardPickers.tsx`, `src/boards/BoardsRoom.tsx`, and `src/SettingsRoom.tsx` so `src/App.tsx` is a slim (<150-line) route shell.
  - Replacing the N+1 `list_card_diablo_lines` loop in `loadBoard()` with lazy loading on `panelId` selection via `desk.listCardDiabloLines(panelId)` with a stale-request cancellation guard.
  - Replacing the 4 pre-existing overriding `as` casts in modified/extracted files (`src/Writer.tsx:175`, `src/Calendar.tsx:546`, and `src/App.tsx:1906,1930` moving into `src/boards/BoardsRoom.tsx`) with safe narrow runtime checks per `docs/TYPESCRIPT.md`.
  - Adding Bun unit tests (`src/desk/previewAdapter.test.ts` and `src/boards/boardModel.test.ts`).
- **Out of scope:**
  - Adding any new Boards or Desk product features (respects `AGENTS.md`: *"Do not start another Boards feature until asked"*).
  - Editing any Rust files (`core/`, `src-tauri/`, `src/lib.rs`) or `docs/store-verbs.md`.
  - Editing `src/components/theme-provider.tsx`, `src/App.css`, or `src/shell.css`.
  - Adding any npm package outside `docs/TYPESCRIPT.md`.

---

## Part A: Two-Adapter `DeskClient` Seam (`src/desk/`)

### 1. Module Structure (Single Entrypoint — Delete `src/desk.ts`)
Delete `src/desk.ts` (avoiding bundler self-import ambiguity with `src/desk/index.ts`) and create `src/desk/`:
- `src/desk/types.ts`: All shared domain types currently in `src/desk.ts` (`LaneId`, `BoardGroup`, `BoardRecord`, `BoardColumn`, `CardDiabloLine`, `BoardCard`, `CalendarEvent`, `DraftRecord`, `ChatThread`, `ChatLine`, `ReaderBook`, `ReaderNote`, `ReaderHighlight`) plus `CardEventRecord` (`{ id: number; field: string; old_value: string | null; new_value: string | null; at: string }`), `CalendarTurn` (`{ role: string; content: string }`), and `UpdateOffer` (`{ version: string; notes: string | null }`).
- `src/desk/client.ts`: Defines `export interface DeskClient` with async typed methods covering every Tauri IPC command invoked by `src/`:
  - **Groups & Boards:** `listBoardGroups(): Promise<BoardGroup[]>`, `createBoardGroup(name: string): Promise<BoardGroup>`, `renameBoardGroup(id: number, name: string): Promise<BoardGroup>`, `deleteBoardGroup(id: number): Promise<BoardGroup[]>`, `listBoards(): Promise<BoardRecord[]>`, `createBoard(name: string, groupId?: number): Promise<BoardRecord>`, `renameBoard(id: number, name: string): Promise<BoardRecord>`, `copyBoard(id: number, groupId: number): Promise<BoardRecord>`, `moveBoard(id: number, groupId: number, index: number): Promise<BoardRecord[]>`, `deleteBoard(id: number): Promise<BoardRecord[]>`.
  - **Columns:** `listColumns(boardId: number): Promise<BoardColumn[]>`, `createColumn(boardId: number, name: string): Promise<BoardColumn[]>`, `renameColumn(id: number, name: string): Promise<BoardColumn[]>`, `deleteColumn(id: number): Promise<BoardColumn[]>`, `moveColumn(id: number, index: number): Promise<BoardColumn[]>`.
  - **Cards:** `listBoardCards(boardId: number): Promise<BoardCard[]>`, `listArchivedBoardCards(boardId: number): Promise<BoardCard[]>`, `addBoardCard(boardId: number, columnId: number, title: string): Promise<BoardCard[]>`, `updateBoardCard(id: number, title: string): Promise<BoardCard[]>`, `placeBoardCard(id: number, columnId: number, index: number | null, assignee: BoardCard["assignee"]): Promise<BoardCard[]>`, `deleteBoardCard(id: number): Promise<BoardCard[]>`, `setBoardCardDate(id: number, day: string | null): Promise<BoardCard[]>`, `setBoardCardTime(id: number, at: string | null): Promise<BoardCard[]>`, `setBoardCardDescription(id: number, description: string): Promise<BoardCard[]>`, `setBoardCardType(id: number, cardType: "simple" | "advanced"): Promise<BoardCard[]>`, `setBoardCardCompleted(id: number, completed: boolean): Promise<BoardCard[]>`, `setBoardCardCadence(id: number, cadence: BoardCard["cadence"]): Promise<BoardCard[]>`, `setBoardCardAssignee(id: number, assignee: BoardCard["assignee"]): Promise<BoardCard[]>`, `setBoardCardPriority(id: number, priority: number | null): Promise<BoardCard[]>`, `setBoardCardDiabloMark(id: number, marked: boolean): Promise<BoardCard[]>`, `setBoardCardReminder(id: number, minutes: number | null): Promise<BoardCard[]>`, `dismissBoardCardReminder(id: number): Promise<BoardCard[]>`, `dueBoardCards(now: string): Promise<BoardCard[]>`, `archiveBoardCard(id: number): Promise<BoardCard[]>`, `restoreBoardCard(id: number): Promise<BoardCard[]>`, `listCardEvents(cardId: number): Promise<CardEventRecord[]>`, `listCardDiabloLines(cardId: number): Promise<CardDiabloLine[]>`, `confirmDiabloCard(id: number): Promise<CardDiabloLine[]>`, `replyDiabloCard(id: number, text: string): Promise<CardDiabloLine[]>`.
  - **Calendar & Diablo:** `listCalendarEvents(): Promise<CalendarEvent[]>`, `listDatedBoardCards(): Promise<BoardCard[]>`, `addCalendarEvent(day: string, kind: CalendarEvent["kind"], text: string, at: string | null): Promise<CalendarEvent[]>`, `updateCalendarEvent(id: number, text: string, at: string | null): Promise<CalendarEvent[]>`, `deleteCalendarEvent(id: number): Promise<CalendarEvent[]>`, `calendarAskDiablo(turns: CalendarTurn[]): Promise<string>`, `hermesNewSession(): Promise<string>`.
  - **Chat:** `listChatThreads(): Promise<ChatThread[]>`, `createChatThread(): Promise<ChatThread>`, `chatLines(threadId: number): Promise<ChatLine[]>`, `sendChat(threadId: number, content: string): Promise<ChatLine[]>`.
  - **Library (Reader):** `listBooks(): Promise<ReaderBook[]>`, `addBook(title: string, author: string): Promise<ReaderBook[]>`, `listBookNotes(bookId: number): Promise<ReaderNote[]>`, `addBookNote(bookId: number, content: string, location: string): Promise<ReaderNote[]>`, `listBookHighlights(bookId: number): Promise<ReaderHighlight[]>`, `addBookHighlight(bookId: number, text: string, location: string): Promise<ReaderHighlight[]>`.
  - **Lyceum (Writer):** `latestDraft(): Promise<DraftRecord | null>`, `saveDraft(id: number | null, title: string, body: string): Promise<DraftRecord>`, `pushDraftToBoard(id: number, lane: LaneId): Promise<void>`.
  - **Updater:** `checkForUpdate(url: string): Promise<UpdateOffer | null>`, `installUpdate(url: string): Promise<void>`.
- `src/desk/tauriAdapter.ts`: Implements `createTauriDeskClient(): DeskClient` calling `@tauri-apps/api/core`'s `invoke<T>(command, args)` with the exact existing command strings and camelCase parameter names expected by `src-tauri/src/lib.rs`.
- `src/desk/previewAdapter.ts`: Implements `createPreviewDeskClient(): DeskClient` backed by isolated per-instance in-memory state (porting the existing preview data and mutations from `src/desk.ts` into a fresh factory per call so unit tests have zero shared state):
  - `updateBoardCard(id, title)`: trims `title`, rejects with `new Error("A card needs a title.")` if empty, updates the matching card and returns that board's cards (falling back to board 1's cards if `id` is not found, matching existing preview setters).
  - `pushDraftToBoard(id, lane)`: looks up the in-memory draft matching `id` (or current draft), uses its trimmed title (falling back to `"Untitled draft"` if missing/empty), and adds a card to `lane` (`laneColumn(lane)`) on board 1.
  - `addBook` / `addBookNote` / `addBookHighlight`: trims text/author/location inputs consistently.
  - Desktop-only capabilities reject with `new Error(...)` using exact UX messages:
    - `confirmDiabloCard`, `replyDiabloCard`, `calendarAskDiablo`, `hermesNewSession`: `new Error("Diablo answers in the Focus window.")`.
    - `checkForUpdate`, `installUpdate`: `new Error("Updates are only available in the desktop app.")`.
  - `listCardEvents` / `listCardDiabloLines`: return `[]`.
- `src/desk/index.ts`:
  - Exports `deskBridge(): boolean` guarded for non-DOM environments (`typeof window !== "undefined" && "__TAURI_INTERNALS__" in window && window.__TAURI_INTERNALS__ != null`).
  - Exports `desk: DeskClient` selected once at module init (`deskBridge() ? createTauriDeskClient() : createPreviewDeskClient()`), `errorMessage(err: unknown): string` (`err instanceof Error ? err.message : String(err)`), `createPreviewDeskClient`, `createTauriDeskClient`, and re-exports all types from `./types` and `DeskClient` from `./client`.

### 2. Room Migration Invariants
- Migrate all 8 UI files (`Home.tsx`, `Calendar.tsx`, `ChatRoom.tsx`, `Reader.tsx`, `Writer.tsx`, `BoardPane.tsx`, `BoardsRoom.tsx`, `SettingsRoom.tsx`) to call `desk.<method>(...)` and format caught errors via `errorMessage(err)` (so `"Error: "` is never prepended in UI banners).
- `Home.tsx`: `boardsLine()` returns `"The kanban."` directly (matching desktop behavior and removing the synchronous `deskBridge()` render branch).
- `Calendar.tsx`: `placeCard` calls `desk.setBoardCardDate(id, day)`, `desk.setBoardCardTime(id, atTime)`, and `desk.listDatedBoardCards()` uniformly in both desktop and preview modes; replace `event.currentTarget.value as Kind` (`Calendar.tsx:546`) with a safe runtime check.
- `Writer.tsx`: `push` calls `desk.pushDraftToBoard(idRef.current, lane)`; replace `event.currentTarget.value as LaneId` (`Writer.tsx:175`) with a safe runtime check.
- `Reader.tsx`: use `ReaderBook` directly (drop unused `BookRow` alias).
- **Structural invariants:**
  - `grep -rn "@tauri-apps/api/core" src/` matches **only** `src/desk/tauriAdapter.ts`.
  - `grep -rn "deskBridge(" src/` matches **only** `src/desk/index.ts`.

---

## Part B: Extract `Boards` & Pure `boardModel.ts` Out of `src/App.tsx`

### 1. Pure In-Process Board Logic (`src/boards/boardModel.ts`)
Extract pure, React-free types and functions from `src/App.tsx` and `src/desk.ts` into `src/boards/boardModel.ts`:
- `export type BoardSort = "title" | "date" | "done" | "priority";`
- `export type BoardSortDir = "asc" | "desc";`
- `export type BoardDateFilterMode = "any" | "on" | "before" | "after" | "empty";`
- `export type BoardDoneFilter = "any" | "open" | "complete";`
- `export type BoardFilter = { title: string; dateMode: BoardDateFilterMode; day: string; done: BoardDoneFilter };`
- `export const PRIORITY_VALUES: readonly number[] = Array.from({ length: 99 }, (_, index) => index + 1);`
- `monthCells(year: number, month: number): Array<number | null>`
- `isoDay(year: number, month: number, day: number): string`
- `historyLine(event: Pick<CardEventRecord, "field" | "old_value" | "new_value">): string`
- `cadenceLabel(cadence: BoardCard["cadence"]): string`
- `boardQuery(search: string): number | null`
- `readBoardLink(state: unknown): { boardId: number; cardId: number } | null`
- `readPriority(raw: string): number | null | undefined`
- `cardMatches(card: BoardCard, filter: BoardFilter): boolean` (moved from `src/desk.ts:585-618`, preserving exact title/date/done matching semantics).
- `filterBoardCards(cards: readonly BoardCard[], filter: BoardFilter): BoardCard[]`
- `sortBoardCards(cards: readonly BoardCard[], sortAxis: BoardSort, sortDir: BoardSortDir): BoardCard[]` (preserving exact `orderedCards` behavior from `src/App.tsx:1021-1059`: `"title"`, `"date"`, `"done"`, `"priority"` with `sortDir`, `null` dates/priorities always last regardless of `sortDir`, and exact tie-breaking).

### 2. Extracted UI Modules
- `src/boards/CardPickers.tsx`: Exports `CardDate`, `CardTime`, `PriorityChoices`, and `PriorityEntry` (importing `monthCells`, `isoDay`, `readPriority`, `PRIORITY_VALUES` from `./boardModel`).
- `src/boards/BoardsRoom.tsx`: Exports `BoardsRoom` (moved from `Boards()` in `src/App.tsx`), calling `desk.*` instead of inline `deskBridge()`/`invoke(...)`, initializing `cards` as `null` and `archived` as `[]` (loaded asynchronously via `loadBoard`), and using `boardModel` + `CardPickers`.
  - **N+1 IPC fix in `loadBoard()`:** Remove the `for (const card of [...nextCards, ...nextArchived]) { await invoke("list_card_diablo_lines", ...) }` loop from `loadBoard()` and reset `setDiabloThreads({})` on board switch.
  - **Lazy card panel loading with cancellation:**
    - `useEffect` on `[panelId, cards]` fetches `desk.listCardEvents(panelId)` with a `cancelled` cleanup flag.
    - Separate `useEffect` on `[panelId, boardId]` (early-returning if `panelId === null`) fetches `desk.listCardDiabloLines(panelId)` with a `cancelled` cleanup flag, populates `diabloThreads[panelId]`, and silently ignores errors via `.catch(() => {})` (matching `listCardEvents`; `confirmDiablo` and `replyDiablo` update `diabloThreads[id]` directly on response).
- `src/SettingsRoom.tsx`: Exports `SettingsRoom` and `Themes` (with internal `UpdateSection`, `readTextSize`, `applyTextSize`, `readUpdateUrl`, `updateFailure`), calling `desk.checkForUpdate(url)` and `desk.installUpdate(url)`.
- `src/App.tsx`: Slim (<150-line) route shell keeping `import "./App.css"`, exporting `default function App()` with internal `RoomRoute`, wiring `Home`, `FocusRoom`, `BoardsRoom`, `Writer`, `Reader`, `ChatRoom`, `Calendar`, `SettingsRoom`, and `Themes`.

---

## Coding Standards & Invariants (`docs/TYPESCRIPT.md`)
- **Hard no-gos:**
  - Zero `any` in any new or modified `.ts`/`.tsx` file.
  - Zero overriding `as` casts (e.g., `as unknown as T` or narrowing assertions that lie to the checker).
  - Zero non-null `!` assertions.
  - Zero `@ts-ignore`, `@ts-expect-error`, or `@ts-nocheck`.
- **React rules:** Function components only; no **new** state-copying effects (the 3 pre-existing prop-sync effects moved verbatim into `src/boards/CardPickers.tsx` are grandfathered to keep this extraction behavior-preserving); no index keys on changing lists; no keys generated during render.
- **Zero new packages** in `package.json`.

## Testing & Verification Plan
1. **New Bun unit tests:**
   - `src/desk/previewAdapter.test.ts`: Exercises `createPreviewDeskClient()` across boards, columns, cards (`addBoardCard`, `updateBoardCard`, `placeBoardCard`, `setBoardCardPriority`, `archiveBoardCard`, `restoreBoardCard`, `deleteBoardCard`), calendar events, chat threads, reader books/notes/highlights, writer `saveDraft`/`pushDraftToBoard`, isolated per-instance state, and desktop-only error rejections (`"Diablo answers in the Focus window."`, `"Updates are only available in the desktop app."`).
   - `src/boards/boardModel.test.ts`: Exercises `sortBoardCards` (`title`, `date`, `done`, `priority` × `asc`/`desc` + null-last tie-breaking), `cardMatches` & `filterBoardCards`, `readPriority`, `cadenceLabel`, `historyLine`, `boardQuery`, `readBoardLink`, `monthCells`, and `isoDay`.
2. **Full-stack verification:**
   - `bun run build` (`tsc && vite build`) — 0 TypeScript errors, clean Vite build.
   - `bun test` — all existing (`src/seam.test.ts` 7/7) + new unit tests pass.
   - `cargo test --manifest-path Cargo.toml`, `core/Cargo.toml`, `src-tauri/Cargo.toml` — all pass unchanged.
3. **Structural checks:**
   - `grep -rn "@tauri-apps/api/core" src/` matches only `src/desk/tauriAdapter.ts`.
   - `grep -rn "deskBridge(" src/` matches only `src/desk/index.ts`.
   - `wc -l src/App.tsx` is under 150 lines.
   - Zero `list_card_diablo_lines` loop inside `loadBoard()`.
