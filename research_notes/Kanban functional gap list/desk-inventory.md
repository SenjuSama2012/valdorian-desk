# Boards inventory

What the Valdorian Desk code does today for the kanban (Boards), the local calendar rows, and Talk to Diablo. Absence is stated only where a search of `core/src/db.rs`, `src/App.tsx`, `src/Calendar.tsx`, `src/desk.ts`, `src/dates.ts`, `src/Writer.tsx`, `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, `src-tauri/src/hermes.rs`, and `src/lib.rs` found no symbol. Names follow `GLOSSARY.md`: Boards is the kanban, Calendar is the room, a span is a month, a week, or a day, and Talk to Diablo is the talk inside Calendar.

The window that actually loads is the Vite glass (`src-tauri/tauri.conf.json` `frontendDist` `../dist`, dev server `http://127.0.0.1:1420`). That glass is `src/App.tsx` and the modules it imports. It does not call `look`, `click`, or `home`.

A second model sits in the brain (`src/lib.rs`). `Door::Boards` opens `Room::Empty`. `Door::Calendar` opens `Room::Calendar`, whose `Room::piles` returns the three path strings in `PILES`: `/jahmal/events/`, `/jahmal/daily/`, `/jahmal/agent/`. The comment on `PILES` says those are names only and nothing is held under them. No Rust or TypeScript file contains the private CalDAV host address or port.

## Where the rows live

`Store::open` in `core/src/db.rs` opens SQLite, sets `foreign_keys` ON and `journal_mode` WAL, then `migrate` through `user_version` 17 and `seed_if_empty`. The window calls `valdorian_desk_host::open_desk` (`src-tauri/src/lib.rs`), which opens `app_data_dir/focus.db`. An ignored test, `upgrade_user_database`, names a different file, `~/.local/share/calibrate.desk.focus/focus.db`. That path is not what `main` opens.

`deskBridge` in `src/desk.ts` is true when `window.__TAURI_INTERNALS__` is set. Without it, Boards and Calendar use the in-memory preview functions in the same file. Those previews are not the database.

## Schema that Boards and Calendar use

There is no single `CREATE` that lists every card column. The effective columns are the v9 table plus later `ALTER`s.

`board_cards`, created in `migrate_v9`, then altered:

| Column | Added | Definition in code |
| --- | --- | --- |
| `id` | v9 | `INTEGER PRIMARY KEY` |
| `lane` | v9 | `TEXT NOT NULL` |
| `title` | v9 | `TEXT NOT NULL` |
| `position` | v9 | `INTEGER NOT NULL` |
| `created_at` | v9 | `TEXT NOT NULL` |
| `updated_at` | v9 | `TEXT NOT NULL` |
| `card_date` | `migrate_v11` | `TEXT`, nullable |
| `board_id` | `migrate_v15` | `INTEGER`, nullable in the `ALTER`, backfilled |
| `column_id` | `migrate_v15` | `INTEGER`, nullable in the `ALTER`, backfilled |
| `at_time` | `migrate_v16` | `TEXT`, nullable |
| `description` | `migrate_v16` | `TEXT`, nullable |
| `card_type` | `migrate_v17` | `TEXT NOT NULL DEFAULT 'simple'` |

`migrate_v17` then runs `UPDATE board_cards SET card_type = 'advanced' WHERE card_date IS NOT NULL`. Index from v9: `board_cards_lane` on `(lane, position, id)`. No index on `column_id` or `card_date`. No `REFERENCES` on `board_id` or `column_id`.

`boards`, `migrate_v15`:

```text
id INTEGER PRIMARY KEY
name TEXT NOT NULL
created_at TEXT NOT NULL
updated_at TEXT NOT NULL
```

`board_columns`, `migrate_v15`:

```text
id INTEGER PRIMARY KEY
board_id INTEGER NOT NULL
name TEXT NOT NULL
position INTEGER NOT NULL
created_at TEXT NOT NULL
updated_at TEXT NOT NULL
```

Index `board_columns_board` on `(board_id, position, id)`. `board_id` has no `REFERENCES`.

`calendar_events`, `migrate_v11`, plus `at_time` from `migrate_v12`:

```text
id INTEGER PRIMARY KEY
day TEXT NOT NULL
kind TEXT NOT NULL
text TEXT NOT NULL
created_at TEXT NOT NULL
updated_at TEXT NOT NULL
at_time TEXT
```

Index `calendar_events_day` on `(day, id)`. The struct comment on `CalendarEvent` says the board does not read these.

`drafts`, `migrate_v10`: `id`, `title TEXT NOT NULL`, `body TEXT NOT NULL`, `created_at`, `updated_at`. The struct comment on `Draft` says pushing onto a board does not read the board back.

Other tables in the same database, not read or written by card commands: `books`, `notes`, `highlights`, `research_entries`, `agents`, `agent_messages`, `rooms`, `room_agents`, `room_messages`, `chat_threads`, `chat_messages`. `research_entries` is created in `SCHEMA_V1` and has no `Store` method.

### Structs the commands return

`Board` (`core/src/db.rs`): `id`, `name`. `created_at` and `updated_at` stay in the table.

`BoardColumn`: `id`, `board_id`, `name`, `position`.

`BoardCard`: `id`, `column_id`, `title`, `position`, `card_date`, `at_time`, `description`, `card_type`, `board_id`, `board_name`. `CARD_SQL` joins `boards` for `board_name`. `lane`, `created_at`, and `updated_at` are stored and not selected. The TypeScript `BoardCard` in `src/desk.ts` matches those selected fields, with `card_type: "simple" | "advanced"`.

`CalendarEvent`: `id`, `day`, `kind`, `text`, `at_time`. Timestamps are stored and not selected. TypeScript `kind` is `"note" | "task"`.

## Card fields and lifecycle

### Create

`Store::add_board_card(board_id, column_id, title)`:

- Trims `title`. Empty title returns `"A card needs a title."`.
- Loads the column. If `column.board_id != board_id`, returns `"A card stays on its board."`.
- `position` is `next_board_position`: `COALESCE(MAX(position), 0) + 1` for that `column_id`. First card in a column is position 1.
- Inserts `lane` = the column's `name` at insert time, `card_date` NULL, `card_type` `'simple'`. `at_time` and `description` are omitted, so they stay NULL.
- Does not take a date, time, description, or type argument.

`DeskDb::add_board_card` and the `add_board_card` command return `list_board_cards` for that board, not the single row.

UI: `Boards.add` in `src/App.tsx` sends `{ boardId, columnId, title }` from the per-column input. Each column has its own draft in `drafts`. Submit is disabled while `saving` or the trim is empty. With the bridge, it `invoke`s `add_board_card`. Without the bridge, `previewAddCardOn` appends an in-memory simple card.

There is no duplicate, copy, or template command.

### Edit title

`Store::update_board_card(id, title)` trims, rejects an empty title with `"A card needs a title."`, and updates `title` and `updated_at` only. Column, date, time, description, and type are unchanged.

UI: clicking the title calls `beginEdit`. Save calls `saveEdit`, which always `invoke`s `update_board_card`. There is no preview branch. Cancel clears the editor without a write. Save is disabled when the trim is empty. Save is a button, not blur.

### Move

`Store::move_board_card(id, column_id)`:

- Destination column must have the same `board_id` as the card, or it returns `"A card stays on its board."`.
- Same `column_id` returns the card unchanged. Position is not rewritten.
- Otherwise sets `column_id`, sets `lane` to the destination column's current `name`, sets `position` to `MAX(position)+1` on that column, and bumps `updated_at`.

The card is always appended. There is no index argument and no command that sets `position` to a chosen slot. Dragging a card onto its own column is a no-op in the store.

UI: each card `<li>` is `draggable`. `dragstart` puts the id in `text/plain`. The column `<section>` `drop` calls `move(id, column.id)`. With the bridge that is `move_board_card`. Without it, `previewMoveCard` also appends and does not check that the column belongs to the card's board. The only control under `.moves` is Delete. There are no left/right or up/down buttons.

`rename_column` does not update `board_cards.lane`. `lane` changes only on insert and on a real move.

### Delete

`Store::delete_board_card` deletes the row and returns `list_board_cards` for that `board_id`. A second delete returns `"No board card with id {id}"` because `board_card` fails. Positions of the remaining cards are left as they are. There is no `archived`, `archived_at`, or trash table, and no restore function.

UI: `remove` calls `delete_board_card` or `previewRemoveCard`. No confirmation dialog. If that card was being titled, the editor closes.

Deleting a board (`delete_board`) also `DELETE`s every `board_cards` row for that `board_id`, then its columns, then the board. Those cards leave `dated_board_cards`. The test `boards_keep_their_own_columns` asserts that.

### Date

`Store::set_board_card_date(id, day)`:

- `None` or blank stores NULL.
- Otherwise `calendar_day` requires length 10, `'-'` at bytes 4 and 7, and only ASCII digits and dashes. Failure text: `"A date looks like 2026-12-01."`. It does not check that the month is 1–12 or that the day exists.
- It does not change `card_type`. A simple card can hold a `card_date`. The test sets a date on a simple card and `dated_board_cards` stays empty until `set_board_card_type(..., "advanced")`.

UI: `CardDate` is rendered only when `card.card_type === "advanced"`. The `<input type="date">` value is `card.card_date ?? ""`. Clearing the input sends `day: null`. The visible label is `formatStoredDate` or the string `"Add date"`. The picker button calls `showPicker` when present.

`formatStoredDate` (`src/dates.ts`) is display only. Stored value stays `YYYY-MM-DD`. Styles: `mdy` → `MM/DD/YYYY`, `dmy` → `DD/MM/YYYY`, `iso` → `YYYY-MM-DD`, `relative` → `Today`, `Tomorrow`, `Yesterday`, or `Dec 5` / `Dec 5, 2027`. The choice is `localStorage` key `focus.dateStyle` via `readDateStyle` / `writeDateStyle`. Default is `mdy`. Boards and Calendar share that key. It is not a column on `boards`.

### Time

`Store::set_board_card_time(id, at)`:

- Blank stores NULL.
- Otherwise `calendar_time` requires `HH:MM`, hour 0–23, minute 0–59. Failure text: `"A time looks like 09:30."`.
- Does not require `card_date` or `card_type` advanced.

UI: `CardTime` is rendered only for advanced cards. Typed text goes through `parseTypedTime`, which accepts `9:30`, `14:30`, and `9:30 AM` / `PM` (12-hour, midnight as `12:00 AM`). Empty text clears. Invalid text sets the status `"A time looks like 9:30 AM or 14:30."` and restores the previous label. The native `type="time"` input writes `HH:MM` straight through `setTime`. Commit is blur or Enter. `formatStoredTime` prints 24-hour for `dmy` and `iso`, and 12-hour `AM`/`PM` for `mdy` and `relative`.

A time with no date does not put the card on Calendar. `dated_board_cards` requires `card_date IS NOT NULL`.

### Description

`Store::set_board_card_description(id, description)` stores `blank(description)`: trim, and empty becomes NULL. It does not check `card_type`.

UI: every card, simple or advanced, has a description control. Closed, the button shows `description` or `"Add a description"`. Open, a textarea is seeded from `description` and `saveNote` runs on blur, invoking `set_board_card_description`. Only one card is open (`noteId`). Without the bridge, `saveNote` returns immediately and writes nothing. `preview*` has no description setter.

Calendar receives `description` on `BoardCard` from `list_dated_board_cards` and never reads it.

### Card type

`Store::set_board_card_type` allows only `"simple"` and `"advanced"`. Anything else returns `"A card is simple or advanced."`. The update sets `card_type` and `updated_at` only. Switching to simple does not clear `card_date`, `at_time`, or `description`. Switching to advanced does not set a date.

UI: a two-button group, `"Simple"` and `"Advanced"`. Simple is marked `on` when `card_type !== "advanced"`. Advanced is `on` only when it equals `"advanced"`. `setType` invokes `set_board_card_type`. Without the bridge it returns without changing the preview card. New cards from `add_board_card`, `previewAddCard`, and `previewAddCardOn` are `"simple"`.

`Store::dated_board_cards` is the calendar read:

```text
WHERE c.card_type = 'advanced' AND c.card_date IS NOT NULL
ORDER BY c.card_date, c.id
```

It is every board, not the open one. `previewDatedCards` uses the same predicate.

### Reminders

No card column, no scheduler, and no notification call. `add_calendar_event` rejects any `kind` other than `"note"` and `"task"` with `"An entry is a note or a task."`. The test `calendar_keeps_entries_and_reads_dated_cards` passes `kind` `"reminder"` and expects that error.

### Recurrence

No column, no rule string, and no function that copies a card onto another day.

### Order inside a column

`list_board_cards` is `ORDER BY c.position, c.id`. The UI keeps that array order and filters with `card.column_id === column.id`. There is no reorder command. A move onto another column appends. A move onto the same column does not change `position`.

## Column behaviors

`seed_columns` inserts three columns at positions 0, 1, 2 named `"Today"`, `"Week"`, `"Routines"`. `migrate_v15` does that for the first board when it has no columns. `create_board` does it for every new board. The migration also maps old `lane` values onto those positions: `'week'` → position 1, `'routines'` → position 2, anything else (including `'today'`) → position 0.

`list_columns` checks the board exists, then `ORDER BY position, id`.

`create_column(board_id, name)` trims, rejects an empty name with `"A column needs a name."`, and inserts at `next_column_position`: `COALESCE(MAX(position), -1) + 1`. New columns go at the end. The UI form under the lanes calls `create_column`. Without the bridge, `addColumn` returns without adding a column. There is no `previewCreateColumn`.

`rename_column(id, name)` trims, rejects empty, updates `name` and `updated_at`, and returns that board's columns. The UI edits the column heading in place and Save calls `rename_column` or `previewRenameColumn`. Rename does not rewrite `board_cards.lane` and does not move cards.

`delete_column(id)`:

- If any `board_cards.column_id` matches, returns `"Move the cards off this column first."`. It does not delete or archive those cards.
- If this is the only column on the board, returns `"A board keeps at least one column."`.
- Otherwise `DELETE`s the column. It does not renumber the remaining `position` values.

The UI shows `"Remove column"` only when that column's card list is empty. `removeColumn` invokes `delete_column`. Without the bridge it returns without removing anything.

No command changes a column's `position` after insert. The UI renders columns in `list_columns` order and does not drag columns.

No WIP limit column, no per-column rule, and no automation that fires on add, move, or rename.

`BOARD_LANES` is still `&["today", "week", "routines"]`. `board_lane` returns `"A card sits on Today, Week, or Routines."` for any other string. Only `push_draft_to_board` calls `board_lane`. The live board UI does not send those lane ids. It sends `column_id`.

## Board behaviors

`list_boards` is `SELECT id, name FROM boards ORDER BY id`.

`create_board` trims, rejects an empty name with `"A board needs a name."`, inserts the row, calls `seed_columns`, and returns the `Board`. The UI `"Add board"` input then reloads `list_boards` and `openBoard`s the new id. `openBoard` loads `list_columns` and `list_board_cards` together. On mount, the bridge loads `list_boards` and opens `loaded[0]`, the lowest id.

`delete_board` loads the board (missing id → `"No board with id {id}"`), deletes its cards, its columns, then the board, and returns the remaining boards. The UI asks `"Delete this board and its cards?"` and then calls `delete_board`. It opens the first remaining board, or clears `boardId`, columns, and cards when none remain. The last board can be deleted. There is no rename-board function. The select shows `board.name`. Nothing filters boards by text.

Without the bridge, `previewCreateBoard` adds a board plus Today/Week/Routines. `removeBoard` filters a copy from `previewBoards()` into React state and does not remove the board from the module-level `boards` array.

No saved-view table, no swimlane axis, and no grouping other than `column_id`. The board screen has no search, assignee, label, or type filter. The only client filter is `cards.filter((card) => card.column_id === column.id)`.

Cards do not move across boards. Both `add_board_card` and `move_board_card` reject a column whose `board_id` differs, with `"A card stays on its board."`. The open board's drop targets are its own columns.

### Drafts pushed onto a board

This is Lyceum's draft table, reached from the Vite room labeled `"The writer"` (`src/Writer.tsx`), not from the Boards screen.

`save_draft` updates the row when that id already exists, otherwise inserts. `latest_draft` is the newest by `updated_at`, `id`.

`push_draft_to_board(id, lane)`:

- Requires a non-empty draft title.
- `board_lane` must accept `lane`.
- Takes the first board from `list_boards` (lowest id), not a chosen board.
- Maps `"today"` → column `position` 0, `"week"` → 1, `"routines"` → 2. If that position is gone, it uses `columns.first()`.
- Calls `add_board_card`, so the new card is simple, with NULL date, time, and description. The draft `body` is not copied. The draft row is kept.
- Returns `()`.

The writer select offers those three lane ids. `"Add to board"` calls `push_draft_to_board` when the bridge is up, else `previewAddCard`, which always targets board id 1 and the hardcoded column ids 1, 2, or 3. The writer does not reload Boards.

`latest_draft`, `save_draft`, and `push_draft_to_board` are commands on `valdorian_desk_host::run` in `src-tauri/src/lib.rs`. The process entry `main` in `src-tauri/src/main.rs` does not register them. `run` is not called from `main`. The store methods exist. The window handler that `main` builds does not expose them. The writer still `invoke`s them.

## Data model

Relationships that exist:

- One `boards` row has many `board_columns` via `board_id`, and many `board_cards` via `board_id`. Neither column is a declared foreign key. `foreign_keys` is ON, and these columns do not participate.
- One `board_columns` row has many `board_cards` via `column_id`, also undeclared. `delete_column` refuses while any card points at it. `delete_board` deletes the cards itself before the columns.
- `board_cards.lane` is a copy of the column name from the last insert or cross-column move. It is not a key.
- `board_name` on `BoardCard` is the join to `boards.name` at read time.
- `drafts` has no card id. A push copies the title once and leaves no link.
- `calendar_events` has no card id. Nothing in `Store` joins the two tables. Calendar matches them in the client by comparing `event.day` and `card.card_date` as strings.

Not present:

- No card-to-card link, blocker, parent, or dependency table.
- No assignee, label, priority, checklist, comment, attachment, estimate, or color column. The standing note in `AGENTS.md` about assignees `default`, `frey`, and `gabiru` is not a column in this schema.
- No activity or history table. `created_at` and `updated_at` are overwritten in place on boards, columns, cards, events, and drafts. Previous titles, columns, and dates are not stored. The structs the UI receives do not include those timestamps.
- No completed flag. A card leaves a column only by `move_board_card` or `delete_board_card`.

## Calendar

The Vite calendar (`src/Calendar.tsx`) is a local view over two reads, both once on mount:

- `list_calendar_events` → `Store::list_calendar_events`, `ORDER BY day, id`.
- `list_dated_board_cards` → `Store::dated_board_cards`.

Leaving the room unmounts Calendar. Coming back runs the effect again. Editing a card on Boards does not push into an already-open Calendar, because the two rooms are not mounted together (`App` returns one room).

### Which cards appear

A card appears when `card_type` is `'advanced'` and `card_date` is non-NULL. Board does not matter. Simple cards are omitted even when `card_date` is stored. Advanced cards with only `at_time` are omitted. The title, `board_name`, and `at_time` are what the glass shows. `description` is ignored.

Month and week cells (`view` `"month"` or `"week"`) show at most two event texts and two card titles whose `card_date` equals that day. Card titles get the class `from-board`.

The day panel lists events for `selected`, then cards for that `card_date`. An event line is `"Task"` or `"Note"`, then the raw `at_time` string if set, then `text`. A card line is `"From the board · "` plus `board_name`, the title, and `formatStoredTime` when `at_time` is set.

The day span (`view === "day"`) also renders `DayTimeline`. Timed `calendar_events` are placed in the hour of `at_time` (first two characters), offset by the minute. Cards are all rendered in the `"Unscheduled"` block, including cards that have `at_time`. Hour slots do not read cards.

Nothing in Calendar calls `set_board_card_date`, `move_board_card`, `delete_board_card`, or any other card write. The day panel's add form creates a `calendar_events` row only.

### Local entries

`Store::add_calendar_event(day, kind, text, at)`:

- `calendar_day` on `day`.
- `kind` must be `"note"` or `"task"`.
- `text` is trimmed. Empty returns `"An entry needs text."`.
- Optional `at` must pass `calendar_time`.
- Inserts one row. No update and no delete command exists. The UI does not offer edit or delete for an entry or for a board card.

`Calendar.addEntry` sends `{ day: selected, kind, text, at }`. `at` is `null` when the time input is empty. After a successful add it clears the text and leaves the time input as it was. `choose` clears the text when the selected day changes and does not clear `at` or `kind`.

Spans in this component are local `Date` math: month is a 42-day grid from Sunday of the first week, week is Sunday through Saturday, day is the selected date plus the 24 hour rows. Previous and Next step a month, a week, or a day. This component does not read `Room::piles` and does not request `/jahmal/events/`, `/jahmal/daily/`, or `/jahmal/agent/`.

### What a manual sync toggle would have to hook

No toggle, preference, or sync function exists in the source. The reads and writes that already exist, and that such a toggle would have to call, are:

- Outbound from Boards: `dated_board_cards` / command `list_dated_board_cards`. That is the only query that decides which cards are calendar-visible. Fields on that row are `id`, `column_id`, `title`, `position`, `card_date`, `at_time`, `description`, `card_type`, `board_id`, `board_name`. `lane` is not on the struct.
- Inbound to the local calendar table: `add_calendar_event` / command `add_calendar_event`. It can insert a `note` or a `task` on a `YYYY-MM-DD` with an optional `HH:MM`. It cannot update or delete, and it does not store a card id, so a later run cannot tell which event came from which card.
- Card writes that change what the next `dated_board_cards` returns: `set_board_card_type`, `set_board_card_date`, `set_board_card_time`, `delete_board_card`, `delete_board`. `set_board_card_description` changes a field the calendar query returns and the glass does not show. `move_board_card` and `update_board_card` change column, `lane`, `position`, or title. Title is shown. Column is not shown on Calendar.
- The glass load points are the two `invoke`s in `Calendar`'s mount effect. A toggle in the glass would have to call those again. Today they run only on mount.

Talk does not call any of those.

ADR 0003 says Calendar is the calendar Diablo keeps and that a write does not reach that server until it is confirmed. The code that implements Calendar is the SQLite table plus the Hermes chat call below. There is no HTTP client for that server and no confirm step before `add_calendar_event`.

## Talk and Diablo

Talk in `src/Calendar.tsx` is React state (`talk`, `talkDraft`, `talkBusy`). It is not written to SQLite.

`sendTalk` appends the user line, then `invoke`s `calendar_ask_diablo` with `turns`: every previous line as `{ role, content }` plus the new user line. While the call is in flight the transcript shows `"Diablo is thinking..."`. The reply is appended as `role: "assistant"`. On failure the user line stays and `error` is the thrown string. Without the bridge it sets `"Diablo answers in the Focus window."` and does not invent a reply.

`resetSession` `invoke`s `hermes_new_session`. On success it replaces the transcript with one assistant line, the literal `"Session reset"`, and clears the draft. The string returned by the command is ignored.

The window commands (`src-tauri/src/main.rs`):

- `calendar_ask_diablo` is `async`. It `spawn_blocking`s `valdorian_desk_host::reply_to_diablo`.
- `hermes_new_session` is `async`. It `spawn_blocking`s `valdorian_desk_host::reset_diablo_session`, which calls `reply_to_diablo` with one turn, `("user", "/new session")`.

`reply_to_diablo` (`src-tauri/src/lib.rs`) clones `HermesState` and calls `HermesClient::ask_diablo`. It does not take `DeskDb`.

`ask_diablo` (`src-tauri/src/hermes.rs`):

- Rejects an empty turn list with `"Say something to Diablo."`.
- Builds the endpoint with `diablo_endpoint`: `{optiplex_base}/p/diablo/v1`, and requires the base to contain `":8642"`. Otherwise `"Diablo must be reached on port 8642."`.
- POSTs `{base}/chat/completions` through `chat_with_agent` with the transcript as `messages`. Returns the assistant `content` string.

That POST is the only side effect. It does not insert, update, or delete `board_cards` or `calendar_events`. The prompt is the talk transcript alone. Card titles, dates, and events are not added to `turns`.

The same file's synchronous `calendar_ask_diablo` is inside `run`'s handler. `main` registers its own async commands of the same names. The binary uses `main`.

The writer's Talk (`Writer.sendTalk`) appends the user line and the constant `"No model is connected. This is a stand-in reply."`. It does not `invoke` and does not touch cards. `push` is the only writer path that creates a card, and only when `push_draft_to_board` or `previewAddCard` runs.

`send_chat`, `agent_chat`, and `room_say` write `chat_messages`, `agent_messages`, and `room_messages`. None of them call a board or calendar method. `send_chat` and `agent_chat` are registered on `run`, not on `main`.

## Commands the window binary registers

`main`'s `invoke_handler` includes the board and calendar commands the glass uses:

`list_boards`, `create_board`, `delete_board`, `list_columns`, `rename_column`, `create_column`, `delete_column`, `list_board_cards`, `add_board_card`, `move_board_card`, `update_board_card`, `delete_board_card`, `set_board_card_date`, `set_board_card_time`, `set_board_card_description`, `set_board_card_type`, `list_dated_board_cards`, `list_calendar_events`, `add_calendar_event`, `calendar_ask_diablo`, `hermes_new_session`.

It also registers `look`, `click`, and `home` for the brain. The Vite glass does not call them.

`DeskDb` in `src-tauri/src/lib.rs` is a `Mutex<Store>` and forwards those board and calendar methods. Card commands return the board's full card list after the write, except `list_dated_board_cards` and the calendar list, which are global.

## Preview path, when the bridge is down

| Action | Preview symbol | Difference from `Store` |
| --- | --- | --- |
| List and create boards | `previewBoards`, `previewCreateBoard` | In-memory. Starts with one board named `"Board"`. |
| Delete a board | none | `removeBoard` filters a copy for React and leaves the module array in place. |
| Columns | `previewColumns`, `previewRenameColumn` | Add and remove return without changing columns. |
| Add card | `previewAddCardOn`, `previewAddCard` | Always `card_type: "simple"`, null date, time, and description. |
| Move | `previewMoveCard` | Appends. Does not check the board. |
| Delete card | `previewRemoveCard` | Filters the array. |
| Date | `previewSetCardDate` | Writes `card_date` with no format check and no type check. |
| Title save | none | `saveEdit` always `invoke`s, so the preview throws into `error`. |
| Type, time, description | none | `setType`, `setTime`, and `saveNote` return without writing. |
| Dated cards | `previewDatedCards` | Advanced cards with a non-empty `card_date`. |
| Events | `previewEvents`, `previewAddEvent` | In-memory note or task. |
