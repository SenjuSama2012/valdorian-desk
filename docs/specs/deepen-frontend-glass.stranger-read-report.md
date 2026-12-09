# Goldfish Stranger-Read Report: `docs/specs/deepen-frontend-glass.md`

## Fence
- **IS:** Replacing `src/desk.ts` with `src/desk/` two-adapter `DeskClient` seam (`TauriDeskAdapter` + `PreviewDeskAdapter`), migrating all 8 UI files to `desk.*`, extracting `src/boards/boardModel.ts`, `src/boards/CardPickers.tsx`, `src/boards/BoardsRoom.tsx`, and `src/SettingsRoom.tsx` so `src/App.tsx` is <150 lines, eliminating the N+1 `list_card_diablo_lines` loop on board load, removing 2 pre-existing `as` casts in modified files, and adding Bun unit tests.
- **IS NOT:** Adding new Boards/Desk features, editing Rust files or `docs/store-verbs.md`, editing `theme-provider.tsx`/`App.css`/`shell.css`, or adding new npm packages.

---

## Round 1

- **Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed)
- **Status:** Failed Round 1 (3 Blockers, 3 Majors, 3 Minors) → all resolved via autonomous `Fix`; proceeding to Round 2.

| ID | Severity | Raised By | Summary | Triage | Resolution |
| --- | --- | --- | --- | --- | --- |
| R1-1 | **Blocker** | Hostile, Skeptic | Keeping both `src/desk.ts` and `src/desk/index.ts` creates a bundler circular self-import (`src/desk.ts -> src/desk.ts`). | **Fix** | Deleted `src/desk.ts`; `src/desk/index.ts` is the sole `"./desk"` / `"../desk"` entrypoint. |
| R1-2 | **Blocker** | Hostile, Naive, Skeptic | `sortBoardCards` invented `"manual"`, omitted `"done"`, and omitted `sortDir: "asc" | "desc"`. | **Fix** | Defined `BoardSort = "title" | "date" | "done" | "priority"`, `BoardSortDir = "asc" | "desc"`, and `sortBoardCards(cards, sortAxis, sortDir)` matching `orderedCards` verbatim. |
| R1-3 | **Blocker** | Hostile, Naive, Skeptic | `filterBoardCards` contradicted the 4 independent `Boards` filter states and duplicated `cardMatches` in `src/desk.ts`. | **Fix** | Moved `cardMatches` to `src/boards/boardModel.ts` with `BoardFilter = { title, dateMode, day, done }` and `filterBoardCards(cards, filter)`. |
| R1-4 | **Major** | Hostile, Naive, Skeptic | `Home.tsx:boardsLine()` synchronously branched on `deskBridge()` during render. | **Fix** | Specified `boardsLine()` returns `"The kanban."` directly (matching desktop, zero sync bridge check). |
| R1-5 | **Major** | Hostile, Naive | `deskBridge()` without `typeof window !== "undefined"` throws `ReferenceError` in `bun test`. | **Fix** | Added explicit `typeof window !== "undefined"` guard in `src/desk/index.ts`. |
| R1-6 | **Major** | Hostile, Naive, Skeptic | `PreviewDeskAdapter` lacked specs for `updateBoardCard`, `pushDraftToBoard`, exact Diablo error string (`"Diablo answers in the Focus window."`), and `errorMessage(err)` unwrapping. | **Fix** | Specified exact `DeskClient` signatures, `PreviewDeskAdapter` methods, exact error strings, and `errorMessage(err)` helper. |
| R1-7 | **Minor** | Hostile, Naive, Skeptic | Lazy `panelId` effects needed `cancelled` cleanup guards and separate `[panelId]` effect for `listCardDiabloLines`; `Calendar.tsx:546` & `Writer.tsx:175` had pre-existing `as` casts; `App.css` placement and `RoomRoute` visibility. | **Fix** | Added `cancelled` guards + separate `[panelId]` effect, required removing both `as` casts, kept `import "./App.css"` in `App.tsx`, and kept `RoomRoute` internal. |

---

## Round 2

- **Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed)
- **Status:** **Pass.** (All 2 Blockers, 1 Major, and 2 Minors were unambiguous codebase-verifiable fixes applied directly in `docs/specs/deepen-frontend-glass.md`; 0 `goldfish-followup` issues needed; Spec Hygiene Gate clean.)

| ID | Severity | Raised By | Summary | Triage | Resolution |
| --- | --- | --- | --- | --- | --- |
| R2-1 | **Blocker** | Naive, Skeptic, Hostile | `PRIORITY_VALUES` was truncated to `[1..5]` instead of `1..99` (`src/App.tsx:709`). | **Fix** | Restored `Array.from({ length: 99 }, (_, index) => index + 1)`. |
| R2-2 | **Blocker** | Hostile, Naive, Skeptic | `DeskClient` widened `assignee` and `kind` to `string`, causing `strict: true` compile errors in `previewAdapter.ts`. | **Fix** | Narrowed to `BoardCard["assignee"]` and `CalendarEvent["kind"]`. |
| R2-3 | **Major** | Naive, Skeptic, Hostile | 2 overriding `as` casts in `src/App.tsx:1906,1930` moving into `BoardsRoom.tsx` were omitted from the Fence count. | **Fix** | Updated Fence to replace all 4 overriding `as` casts (`Writer.tsx:175`, `Calendar.tsx:546`, `App.tsx:1906,1930`) with safe runtime checks. |
| R2-4 | **Minor** | Hostile, Naive | Lazy `listCardDiabloLines` effect needed `[panelId, boardId]` deps (for board round-trips) + `.catch(() => {})`; `updateBoardCard`/`pushDraftToBoard` preview edge cases; grandfathering 3 pre-existing moved `CardPickers.tsx` effects. | **Fix** | Updated effect deps & error handling, pinned preview edge cases, and grandfathered the 3 moved `CardPickers.tsx` effects. |

### Applied Fixes
- `docs/specs/deepen-frontend-glass.md`: Restored `PRIORITY_VALUES` 1..99, tightened `DeskClient` `assignee`/`kind` unions, included all 4 overriding `as` casts, updated lazy `listCardDiabloLines` effect deps to `[panelId, boardId]` with `.catch(() => {})`, pinned preview edge cases, and grandfathered the 3 moved `CardPickers.tsx` effects.

**Pass.**
