# Boards UI/UX Reconstruction Specification

> **Origin:** Grill with Senju session (`20261208T180355-1675`) + Goldfish Round 1 fixes.
> **Scope:** Visual and interaction reconstruction of **Boards** (`src/boards/BoardsRoom.tsx`, `src/boards/CardPickers.tsx`, `src/BoardPane.tsx`, `src/Shell.tsx` `RoomPane`, `src/BoardKeys.tsx`) off legacy `App.css`/`shell.css` rules onto the unified Tailwind v4 + `--desk-*` semantic token contract (`src/styles/globals.css`), plus color-coded severity filtering in Settings Diagnostics (`src/SettingsRoom.tsx`, `src/diagnostics.ts`).

---

## 1. Fence & Non-Goals

### In Scope
1. **Unified Token Migration (`BoardsRoom.tsx`, `CardPickers.tsx`, `BoardPane.tsx`, `Shell.tsx` `RoomPane`):** Replace legacy board/pane styling with Tailwind v4 utility classes backed strictly by `--desk-*` / shadcn semantic tokens (`bg-background`, `bg-card`, `bg-muted`, `border-border`, `text-foreground`, `text-muted-foreground`, `bg-primary`, `text-primary-foreground`, `bg-accent`, `rounded-[var(--desk-radius)]`). Do **not** delete shared rules in `src/App.css` still used by other rooms (`.toaster`, `.palette-*`, `.confirm-dialog`, `.work-room`, `.empty`, `.status`, `.lede`).
2. **Workspace Layout (`Q1=A`):** Collapsible left **Board Rail** (`Shell.tsx` `RoomPane` `w-56` / `224px` expanded, `w-10` collapsed; `BoardPane.tsx` groups, boards, `+ New Group`, `+ New Board`, right-click context menu using `data-no-drag` on delete buttons). Remove the legacy `"Archive / Trash"` footer button from `BoardPane.tsx` (ADR 0008).
3. **Segmented View Pills (`Q4=C`):** Top toolbar displays `Active` | `Completed (N)` | `Archive (N)` segmented view pills (`role="tablist"` / `role="tab"`, `aria-selected`, synced with `?archive=1` when `Archive` is selected; switching boards resets `view` to `active` and closes `panelId`). Alongside: inline title filter, Sort selector (`Priority` / `Date` / `Title`) + asc/desc toggle, optional date filter, `Swimlanes` toggle (`aria-pressed`), and `+ Column` button. Drop redundant `doneQuery` filter now that `Active` and `Completed` are separate views.
4. **Card Face Density (`Q3=A`):** Calm, scannable card faces showing:
   - Card title + inline-editable `PriorityEntry` pill (`P1`–`P99`, stops click propagation; shows quiet `Priority` trigger on hover when null).
   - Compact bottom metadata row (only when present): formatted due date (Advanced cards only), repeat cadence badge (warning tint if repeating without a date), assignee pill (`default` / `frey` / `gabiru` when swimlanes are off), and Diablo badge (`Queued` from `diablo_marked_at`, upgrading to `Dispatched` when known in-session).
5. **Inline Card Creation & Ghost Column (`Q5=A`):**
   - Inline `"Add a card"` input pinned at the bottom of every column (`Enter` to create) in default mode (`isAll`) AND in the `Unassigned` row when swimlanes are ON (fixing the previous `swim.id === ""` bug that hid it when swimlanes were off).
   - Ghost `"+ Add column"` card at the right edge of the Board Stage in default mode (and toolbar `+ Column` button always available).
6. **Slide-Over Card Inspector (`Q2=B`):**
   - Height-bounded `BoardsRoom` root (`relative flex h-full min-h-0 flex-col overflow-hidden`) so the right-anchored `420px` slide-over (`absolute inset-y-0 right-0 z-30 w-full max-w-[420px] border-l border-border bg-card shadow-xl flex flex-col`) and translucent backdrop (`absolute inset-0 z-20 bg-background/40`) stay strictly inside Boards and **never** cover `AgentDrawer`.
   - Non-modal `role="dialog"` with `aria-labelledby` (so clicking **Ask Agent** coexists cleanly with `AgentDrawer` without focus-trap deadlock); focuses the title input on open and restores focus to the triggering card element on close.
   - Single unified inline-editable surface (Title saves on Enter/blur and reverts on empty blur; Description auto-saves on blur; drafts always sync via a `useEffect` whenever `panelCard` changes, including `?board=X&card=Y` deep-links from Home/Focus/Calendar — fixing the missing `?card=` URL parser!).
   - Preserves all fields: Priority (`1–99`), Simple/Advanced, Assignee, Repeat/Date/Time/Reminder, Queue for Diablo + Send to Diablo (confirm step per ADR 0011 + optional date-change prompt), Diablo latest reply/thinking status (ADR 0011), **Ask Agent** button (`openAgentDrawer()`), Append-only Activity feed (newest first), and sticky footer with Complete/Reopen + Archive/Restore.
   - `usePublishScope` `dirty` flag reflects `editTitle.trim() !== panelCard.title || noteDraft !== (panelCard.description ?? "")`.
7. **Unified `Esc` Dismiss Stack & Keyboard Accessibility (`Q7=A`):**
   - Migrate `BoardPalette` (`DISMISS_PRIORITY.boardOverlay`), `ShortcutOverlay` (`DISMISS_PRIORITY.boardOverlay`), `BoardPaneMenu` (`DISMISS_PRIORITY.contextMenu`), and Card Inspector (`DISMISS_PRIORITY.cardDetailPane`) onto `useDismissLayer`. Remove duplicate raw `Escape` handlers in `BoardsRoom.tsx` and `BoardPane.tsx`.
   - Stop hijacking native `Tab` globally in `BoardsRoom.tsx` so keyboard users can tab naturally through toolbar, tabs, cards, and inspector; skip arrow-key board cursor when focus is inside inputs or `role="tablist"`.
   - Fix drag-and-drop: ignore `column:<id>` drops in card `onDrop` (don't `stopPropagation()` so column reorder works when dropped over a card), and only clear column drag-over highlight when leaving the column itself (`!currentTarget.contains(relatedTarget)`).
   - Preserve `Ctrl/Cmd+K` `BoardPalette`, card templates, `Ctrl/Cmd+Z` undo-complete, due-reminder banner, and live `useStoreRefresh`.
8. **Settings Diagnostics Color & Severity Filtering (`SettingsRoom.tsx`, `diagnostics.ts`, `globals.css`):**
   - Add semantic `--desk-warn` token (Light `#9a3412` / Dark `#fbbf24`, WCAG AA ≥ 4.5:1 verified in `themeContrast.test.ts`).
   - Parse log level (`INFO` / `WARN` / `ERROR`; unrecognized lines inherit prior level or default to `INFO`), render `All` | `INFO` | `WARN` | `ERROR` filter pills, show loading & empty-filtered states, confirm `Clear Log` via `ConfirmDialog`, and make `Copy as Markdown` copy the currently filtered view.

### Explicitly Out of Scope
- Rust backend or SQLite schema changes.
- Calendar, Chat, Focus, Lyceum, or Library visual rewrites.
- New npm packages (`docs/TYPESCRIPT.md` strictness preserved).
