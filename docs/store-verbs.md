# Store verbs

This list is a manual habit. When a new Store method lands in `core/src/db.rs`, add one line here in the same change. Keep doing that by hand until the verb list stabilizes. Automation can be considered after that, not before.

Each line is the method name, what it does in plain words, and the day it appeared in `db.rs`. A date of 2026-12-03 on a method that is still only in the working tree means it has not been committed yet. This covers every room, not only Boards.

## Store

- `open` — Opens the desk database at a path. Landed 2026-12-01.
- `open_readonly` — Opens an existing WAL desk database strictly read-only (`PRAGMA query_only = ON`) with zero migrations or writes. Landed 2026-12-28.

## Desk settings

- `desk_settings` — Reads the MCP port and the optional NetBird bind address. Landed 2026-12-07.
- `set_desk_settings` — Saves the MCP port and the NetBird bind, or clears the bind. Landed 2026-12-07.

## Reader

- `list_books` — Lists the books on the shelf. Landed 2026-12-01.
- `add_book` — Adds a book with a title and an author. Landed 2026-12-01.
- `list_book_notes` — Lists the notes on one book. Landed 2026-12-01.
- `add_book_note` — Adds a note to a book, with a location in the book. Landed 2026-12-01.
- `list_book_highlights` — Lists the highlights on one book. Landed 2026-12-01.
- `add_book_highlight` — Adds a highlight to a book. Landed 2026-12-01.

## Agents

- `list_agents` — Lists the desk agents. Landed 2026-12-01.
- `agent_api_base` — Resolves the Hermes address for an agent name or profile. Landed 2026-12-01.
- `agents_missing_model` — Lists agents that do not yet have a model name stored. Landed 2026-12-01.
- `agent_thread` — Lists the saved messages with one agent. Landed 2026-12-01.
- `append_agent_message` — Appends one message on an agent thread. Landed 2026-12-01.
- `update_agent` — Updates an agent's stored name, role, address, or profile. Landed 2026-12-01.
- `insert_agent` — Adds a new agent row. Landed 2026-12-01.
- `set_agent_model` — Stores the model name Hermes reported for an agent. Landed 2026-12-01.
- `delete_agent` — Deletes any Desk agent by id (core-agent lock removed 2026-12-09). Landed 2026-12-07.
- `set_agent_session` — Stores the Hermes session id on a direct chat, or clears it. Landed 2026-12-07.
- `add_agent_tokens` — Adds prompt and completion tokens on a direct chat. Landed 2026-12-07.
- `find_duplicate_agent` — Finds an existing agent sharing a normalized gateway origin and profile slug, optionally excluding one agent id. Landed 2026-12-15.
- `set_agent_model_and_effort` — Updates an agent's validated model ID and reasoning effort level (`low`, `medium`, `high`, `xhigh`, or cleared). Landed 2026-12-15.
- `reorder_agents` — Transactionally updates the display order of all agents from an exact, duplicate-free list of agent ids. Landed 2026-12-15.
- `set_agents_env_path_by_origin` — Sets or clears `env_path` across every agent sharing a normalized gateway origin and returns the updated row count. Landed 2026-12-15.

## Rooms

- `create_room` — Creates a room with a name and a description. Landed 2026-12-01.
- `list_rooms` — Lists the rooms. Landed 2026-12-01.
- `room` — Loads one room by id. Landed 2026-12-01.
- `add_room_agent` — Seats an agent in a room. Landed 2026-12-01.
- `remove_room_agent` — Removes an agent from a room. Landed 2026-12-01.
- `room_agent_ids` — Lists the agent ids seated in a room. Landed 2026-12-01.
- `room_thread` — Lists the messages in a room. Landed 2026-12-01.
- `append_room_message` — Appends one message in a room. Landed 2026-12-01.
- `rename_room` — Renames a room. Landed 2026-12-07.
- `delete_room` — Deletes a room and its seated agents and messages. Landed 2026-12-07.
- `reorder_room_agents` — Sets the seating order in a room. Landed 2026-12-07.
- `room_seats` — Lists seated agents in position order, with session id and token totals. Landed 2026-12-07.
- `set_room_agent_session` — Stores the Hermes session id for one seated agent, or clears it. Landed 2026-12-07.
- `add_room_agent_tokens` — Adds prompt and completion tokens for one seated agent. Landed 2026-12-07.

## Scoped threads

- `open_scoped_thread` — Opens the drawer thread for one scope and one agent, or starts it. Landed 2026-12-07.
- `scoped_thread` — Loads one drawer thread by id. Landed 2026-12-07.
- `scoped_messages` — Lists the lines on a drawer thread, oldest first. Landed 2026-12-07.
- `append_scoped_message` — Adds a line to a drawer thread and marks the thread updated. Landed 2026-12-07.
- `set_scoped_session` — Stores the Hermes session id on a drawer thread. Landed 2026-12-07.
- `add_scoped_tokens` — Adds prompt and completion tokens on a drawer thread. Landed 2026-12-07.

## MCP

- `append_mcp_audit` — Appends one row to the MCP audit log and returns the log, oldest first. Landed 2026-12-07.
- `append_mcp_audit_with_actor` — Appends one row to the MCP audit log with an optional redacted caller actor label and returns the log, oldest first. Landed 2026-12-15.
- `record_mcp_audit` — Inserts one validated MCP audit log row without scanning the table and returns its row id. Landed 2026-12-26.
- `list_mcp_audit_log` — Lists paginated MCP audit log rows newest first with optional `before_id`, validated `outcome`, and `actor` (`"__shared__"` for `NULL`) filters (limit `1..=100`, default `25`). Landed 2026-12-26.
- `list_mcp_audit_actors` — Lists up to 100 distinct non-null actor labels from the MCP audit log. Landed 2026-12-26.
- `mcp_guard` — Reads one row's updated time, its child count, and the newest child stamp for an MCP confirm check. Landed 2026-12-07.

## Boards

- `list_board_groups` — Lists the board groups. Landed 2026-12-03.
- `create_board_group` — Creates a group for boards. Landed 2026-12-03.
- `rename_board_group` — Renames a group. Landed 2026-12-03.
- `delete_board_group` — Moves that group's boards onto General, then deletes the group. General itself stays. Landed 2026-12-03.
- `move_board_group` — Reorders a board group to a target index and enqueues sync updates for changed positions. Landed 2026-12-10.
- `list_board_templates` — Lists up to 100 custom board column templates ordered by name. Landed 2026-12-10.
- `create_board_template` — Saves a validated custom board column template (up to 100 saved templates, 20 unique columns each). Landed 2026-12-10.
- `delete_board_template` — Removes a custom board column template (soft-deletes with tombstone when sync is active, hard-deletes locally). Landed 2026-12-10.
- `list_boards` — Lists the boards. Landed 2026-12-01.
- `create_board` — Creates a board in the home group. Landed 2026-12-01.
- `create_board_in` — Creates a board in a chosen group and seeds Today, Week, and Routines. Landed 2026-12-03.
- `create_board_with_columns` — Creates a board in a validated group and atomically seeds the chosen ordered column titles (including blank). Landed 2026-12-10.
- `rename_board` — Renames a board. Landed 2026-12-03.
- `copy_board` — Copies a board's columns and cards into a group. History stays on the original. Landed 2026-12-03.
- `move_board` — Moves a board into a group at an index. Landed 2026-12-03.
- `delete_board` — Deletes a board, and its columns and cards with it. Landed 2026-12-01.
- `list_columns` — Lists one board's columns. Landed 2026-12-01.
- `create_column` — Adds a column to a board. Landed 2026-12-01.
- `rename_column` — Renames a column. Landed 2026-12-01.
- `move_column` — Reorders a column. Landed 2026-12-01.
- `set_column_accent` — Sets or clears a board column's allowlisted semantic accent token (`NULL` for neutral) atomically with sync outbox capture. Landed 2026-12-28.
- `delete_column` — Deletes a column when it has no cards and the board would still have one column. Landed 2026-12-01.

## Cards

- `list_board_cards` — Lists the cards on a board. Landed 2026-12-01.
- `get_board_snapshot` — Returns a board's metadata, group, columns, open cards, and optional archived cards with configurable truncation caps. Landed 2026-12-28.
- `add_board_card` — Adds a Simple card with a title and no date. Landed 2026-12-01.
- `add_board_card_with_details` — Adds a Simple card with optional description, priority, and assignees at position 0, shifting existing open cards in that column down by 1. Landed 2026-12-10.
- `update_board_card` — Renames a card. Landed 2026-12-01.
- `move_board_card` — Moves a card to a column and an optional slot. Landed 2026-12-01.
- `move_board_card_to_board` — Transfers an active card to a column on another board at position 0, shifting target cards and recording board/column events. Landed 2026-12-11.
- `place_board_card` — Moves a card and sets its assignee in one save, so neither write lands alone. Landed 2026-12-03.
- `delete_board_card` — Deletes a card that is already archived. Landed 2026-12-01.
- `set_board_card_date` — Sets or clears a card's date. Landed 2026-12-01.
- `set_board_card_time` — Sets or clears a card's time. Landed 2026-12-01.
- `set_board_card_description` — Sets a card's description. Landed 2026-12-01.
- `set_board_card_type` — Sets a card to Simple or Advanced. Landed 2026-12-01.
- `set_board_card_cadence` — Sets a card to repeat each day, week, or month, or clears the repeat. Landed 2026-12-03.
- `set_board_card_assignee` — Sets a single normalized assignee slug (dynamic agents or custom people/roles) or clears assignees. Landed 2026-12-03 (dynamic slugs 2026-12-10).
- `set_board_card_assignees` — Sets up to 5 normalized co-assignees on a card and mirrors the primary assignee. Landed 2026-12-10.
- `add_board_card_assignee` — Idempotently adds one normalized assignee slug to a card (up to 5). Landed 2026-12-10.
- `remove_board_card_assignee` — Idempotently removes one normalized assignee slug from a card. Landed 2026-12-10.
- `place_board_card_with_assignees` — Atomically moves a card, updates its multi-assignee list, applies a priority patch, and applies neighbor priority shifts in one transaction. Landed 2026-12-10.
- `list_assigned_cards` — Lists up to 200 open cards assigned to a normalized assignee slug across all boards or one board. Landed 2026-12-10.
- `list_board_assignees` — Lists up to 100 active custom board assignees (people and roles). Landed 2026-12-10.
- `list_assignee_roster` — Merges active registered Hermes agents with custom board assignees into a deduplicated roster. Landed 2026-12-10.
- `create_board_assignee` — Creates a custom person or role assignee with a validated slug (up to 100 active, rejecting agent collisions). Landed 2026-12-10.
- `delete_board_assignee` — Deletes (or soft-deletes when synced) a custom board assignee by id. Landed 2026-12-10.
- `upsert_mirrored_card` — Idempotently creates or updates one externally mirrored card keyed by `(board_id, external_source, external_key)` with agent pulse telemetry. Landed 2026-12-10.
- `sync_kanban_snapshot` — Reconciles up to 50 externally mirrored tasks onto a board in one atomic transaction with O(N+M) per-column position shifting and safe archival of missing tasks. Landed 2026-12-10.
- `duplicate_board` — Duplicates a board's columns (and optionally active cards, assignees, and dates) inside one `BEGIN IMMEDIATE` transaction with fresh sync IDs, clearing mirrored/Diablo/reminder/Forgejo metadata. Landed 2026-12-20.
- `bulk_update_board_cards` — Atomically moves, reprioritizes, updates assignees (add/replace/clear), completes (advancing recurring dates), or archives up to 200 active cards on one board inside `BEGIN IMMEDIATE` with parent-before-child transactional outbox enqueueing. Landed 2026-12-20.
- `patch_board_card` — Atomically applies a multi-field tri-state patch to one board card inside `BEGIN IMMEDIATE`, preserving co-assignees 2–5 on column moves unless `assignees` is provided, preserving stored date/time on type toggles, advancing recurring cards on completion, recording card events, and enqueueing transactional sync deltas. Landed 2026-12-26.
- `search_board_cards` — Searches board cards across boards by escaped case-insensitive `LIKE` query (max 200 chars) with optional board, assignee, completion, and archive filters (limit `1..=100`, default `50`). Landed 2026-12-26.
- `set_board_card_priority` — Sets a card's priority to 1 through 99, or clears it. Landed 2026-12-04.
- `set_board_card_forgejo_ref` — Sets or clears a card's validated Forgejo issue/PR reference (`owner/repo#number`) and captures a sync delta. Landed 2026-12-15.
- `set_board_card_completed` — Completes a card, or advances the same card when it repeats and has a date. Landed 2026-12-01.
- `set_board_card_reminder` — Sets how many minutes before the card to remind, or clears the reminder. Landed 2026-12-01.
- `dismiss_board_card_reminder` — Marks a reminder as already shown. Landed 2026-12-01.
- `due_board_cards` — Lists cards whose reminder is due. Landed 2026-12-01.
- `list_card_events` — Lists a card's history, oldest first in storage. Landed 2026-12-01.
- `list_archived_board_cards` — Lists the archived cards on a board. Landed 2026-12-01.
- `archive_board_card` — Archives a card. Landed 2026-12-01.
- `restore_board_card` — Restores an archived card. Landed 2026-12-01.
- `dated_board_cards` — Lists cards that have a date, for the calendar. Landed 2026-12-01.

## Diablo on a card

- `set_board_card_diablo_mark` — Queues a card for Diablo, or clears that queue. Landed 2026-12-01.
- `diablo_calendar_request` — Builds the text Diablo is asked about for one card. Landed 2026-12-01.
- `list_card_diablo_lines` — Lists the Diablo chat stored on a card. Landed 2026-12-01.
- `card_diablo_turns` — Those same lines as role and text pairs. Landed 2026-12-01.
- `append_card_diablo_line` — Stores one Diablo chat line on a card. Landed 2026-12-01.
- `record_diablo_sync` — Clears the Diablo queue mark and records that the card was synced. Landed 2026-12-07.
- `queued_diablo_cards` — Lists cards marked for Diablo that are not synced yet. Landed 2026-12-07.

## Calendar

- `list_calendar_events` — Lists the calendar notes and tasks (including optional duration_minutes). Landed 2026-12-01 (duration_minutes 2026-12-12).
- `list_calendar_events_range` — Lists calendar notes and tasks within optional inclusive `YYYY-MM-DD` bounds with limit clamped to `1..=500` (default `200`). Landed 2026-12-26.
- `add_calendar_event` — Adds a calendar note or task. Landed 2026-12-01.
- `add_calendar_event_with_duration` — Adds a calendar note or task with a validated optional duration in minutes (1..=1440). Landed 2026-12-12.
- `update_calendar_event` — Updates a calendar note or task. Landed 2026-12-01.
- `update_calendar_event_with_duration` — Updates a calendar note or task including its validated optional duration in minutes (1..=1440). Landed 2026-12-12.
- `patch_calendar_event` — Patches one calendar event inside `BEGIN IMMEDIATE`, supporting optional `day` reschedule while preserving omitted fields and clearing nullable fields on `FieldPatch::Clear`. Landed 2026-12-26.
- `delete_calendar_event` — Deletes a calendar note or task. Landed 2026-12-01.

## Chat

- `list_chat_threads` — Lists chat threads. Landed 2026-12-01.
- `create_chat_thread` — Starts a chat thread. Landed 2026-12-01.
- `chat_lines` — Lists the lines in one thread. Landed 2026-12-01.
- `send_chat` — Stores the user line and a stand-in reply. It does not call a model. Landed 2026-12-01.

## Writer

- `latest_draft` — Loads the newest draft. Landed 2026-12-01.
- `save_draft` — Saves a draft title and body. Landed 2026-12-01.
- `push_draft_to_board` — Copies a draft title onto a column of the first board. Landed 2026-12-01.
- `list_drafts` — Lists Lyceum drafts newest first with optional search across title, body, folder, and tags. Landed 2026-12-08.
- `list_draft_summaries` — Lists lightweight Lyceum draft summaries (frontmatter-stripped word count, excerpt, and `reviewDate`) without loading full bodies. Landed 2026-12-28.
- `get_draft` — Loads one Lyceum draft by id. Landed 2026-12-08.
- `save_draft_meta` — Creates or updates a Lyceum draft with folder and tags. Landed 2026-12-08.
- `patch_draft` — Creates or updates a Lyceum draft inside `BEGIN IMMEDIATE` with tri-state `folder` and `tags` patches, failing closed if an explicit `id` is missing or deleted. Landed 2026-12-26.
- `delete_draft` — Deletes one Lyceum draft by id. Landed 2026-12-08.
- `push_draft_to_board_column` — Copies a Lyceum draft title and optional body excerpt onto a chosen board and column. Landed 2026-12-08.

## Focus

- `list_focus_lines` — Lists Focus sheet lines in position order. Landed 2026-12-08.
- `add_focus_line` — Adds a Focus line to the top of the sheet. Landed 2026-12-08.
- `set_focus_line_done` — Marks a Focus line open or done. Landed 2026-12-08.
- `update_focus_line` — Edits the text of one Focus line. Landed 2026-12-08.
- `delete_focus_line` — Deletes one Focus line. Landed 2026-12-08.
- `reorder_focus_lines` — Transactionally reorders Focus sheet lines to match a validated unique ID list (up to 512) and enqueues sync updates for changed rows. Landed 2026-12-12.
- `focus_sitting` — Returns the Focus sitting note and pinned board card strictly read-only (hiding archived pins in memory). Landed 2026-12-08 (readonly 2026-12-28).
- `save_focus_sitting` — Saves the Focus sitting note body. Landed 2026-12-08.
- `set_focus_pinned_card` — Pins or unpins one live board card on the Focus sitting. Landed 2026-12-08.
- `graduate_focus_line` — Creates a board card from a Focus line and marks the Focus line done. Landed 2026-12-08.
- `import_focus_legacy` — Idempotently merges legacy localStorage Focus lines and sitting note into SQLite without overwriting existing rows. Landed 2026-12-08.

## Library (Phase 3 CRUD & Search)

- `get_book` — Loads one Library book summary by id. Landed 2026-12-08.
- `add_book_with_source` — Adds a book with source kind (`manual`, `url`, `pdf`, `epub`, `md`), path, and URL. Landed 2026-12-08.
- `update_book` — Edits a book's title, author, status, path, or URL. Landed 2026-12-08.
- `delete_book` — Deletes a book and its notes and highlights. Landed 2026-12-08.
- `search_library` — Searches across Library books, notes, and highlights. Landed 2026-12-08.
- `update_book_note` — Edits one Library note's content and location. Landed 2026-12-08.
- `delete_book_note` — Deletes one Library note. Landed 2026-12-08.
- `update_book_highlight` — Edits one Library highlight's text and location. Landed 2026-12-08.
- `delete_book_highlight` — Deletes one Library highlight. Landed 2026-12-08.

## Sync Account & Local App Lock

- `get_sync_account_state` — Reads the persisted non-secret Sync Account connection state. Landed 2026-12-09.
- `set_sync_account_state` — Saves or updates the non-secret Sync Account state. Landed 2026-12-09.
- `clear_sync_account_state` — Clears the Sync Account state on sign-out or revocation. Landed 2026-12-09.
- `get_local_app_lock` — Reads the Local App Lock passphrase verifier and idle timeout. Landed 2026-12-09.
- `set_local_app_lock` — Enables or updates the Local App Lock passphrase hash and idle timeout. Landed 2026-12-09.
- `update_local_app_lock_timeout` — Updates the Local App Lock idle timeout in seconds. Landed 2026-12-09.
- `clear_local_app_lock` — Disables Local App Lock by removing its verifier row. Landed 2026-12-09.

## E2EE Sync

- `backup_snapshot` — Writes a symlink-safe atomic `0o600` online SQLite backup snapshot to a destination path. Landed 2026-12-09.
- `get_sync_cursor` — Reads the last pulled server sequence, last sync timestamp, backfill flag, and last HLC. Landed 2026-12-09.
- `set_sync_cursor` — Persists the updated sync pull cursor, timestamp, and HLC. Landed 2026-12-09.
- `clear_sync_state` — Clears sync cursor, outbox, and deferred queue on sign-out or account switch. Landed 2026-12-09.
- `count_outbox` — Returns the number of pending encrypted deltas queued for push. Landed 2026-12-09.
- `count_sync_deferred` — Returns the number of remote sync deltas currently waiting in `sync_deferred` for missing parent records. Landed 2026-12-16.
- `list_outbox_batch` — Lists pending sync outbox deltas in topological push order. Landed 2026-12-09.
- `list_outbox_batch_excluding` — Lists pending sync outbox deltas in topological push order while excluding up to 64 held entity types. Landed 2026-12-11.
- `ack_outbox_deltas` — Removes acknowledged delta IDs from the local sync outbox. Landed 2026-12-09.
- `backfill_sync_ids` — Assigns deterministic/UUID `sync_id`s across synced tables and enqueues initial deltas. Landed 2026-12-09.
- `apply_remote_delta` — Applies one authenticated remote sync delta with HLC LWW, append-only union, Conflict Copy, and deferred parent handling. Landed 2026-12-09.
- `record_sync_quarantine` — Records metadata for a decrypted remote sync delta that failed payload decode (never storing the payload body). Landed 2026-12-15.
- `clear_sync_quarantine_for_entity` — Removes any superseded quarantine rows for an `entity_sync_id` once a later valid delta applies. Landed 2026-12-16.
- `list_sync_quarantine` — Lists locally quarantined decode-failed sync delta records ordered by sequence and entity sync id. Landed 2026-12-15.
- `checkpoint_wal_passive` — Runs a best-effort non-blocking SQLite passive WAL checkpoint (`PRAGMA wal_checkpoint(PASSIVE)`). Landed 2026-12-16.

## Onboarding

- `get_onboarding_state` — Reads whether First-Run Onboarding has been completed. Landed 2026-12-09.
- `set_onboarding_completed` — Marks First-Run Onboarding completed or resets it for re-run. Landed 2026-12-09.

## Turn Records & Thread Clearing (Phase 5)

- `append_agent_message_with_meta` — Appends a direct agent message with Turn Record metadata (reasoning, tool calls, tokens, elapsed time, and stopped flag). Landed 2026-12-09.
- `append_room_message_with_meta` — Appends a Conclave room message with Turn Record metadata and returns the room thread. Landed 2026-12-09.
- `append_scoped_message_with_meta` — Appends a drawer scoped message with Turn Record metadata and returns the inserted message. Landed 2026-12-09.
- `clear_agent_messages` — Deletes local messages in one agent's direct thread while preserving its Hermes session id. Landed 2026-12-09.
- `clear_room_messages` — Deletes local messages in one room while preserving seated agents and their Hermes sessions. Landed 2026-12-09.
- `clear_scoped_thread_messages` — Deletes local messages in one scoped drawer thread while preserving its Hermes session id. Landed 2026-12-09.

## Architecture Deepening (Phase 6)

- `board_card` — Looks up a single non-deleted board card (on a non-deleted board) directly by id. Landed 2026-12-10.
- `finalize_deferred_deltas` — Runs a final deferred-delta drain after pull completion and falls back any `focus_sitting` referencing a permanently missing `pinned_card_sync_id` to `pinned_card_id = NULL`. Landed 2026-12-10.

## Mastery Ladder & Agent Telemetry (Phase 11)

- `list_mastery_items` — Lists non-deleted Mastery Ladder items ordered by due date and id. Landed 2026-12-11.
- `list_due_mastery_items` — Lists non-deleted Mastery Ladder items due at or before a validated RFC 3339 timestamp. Landed 2026-12-11.
- `upsert_mastery_item` — Creates a Mastery Ladder item or updates its metadata while preserving existing FSRS state. Landed 2026-12-11.
- `record_mastery_review` — Applies one deterministic FSRS-lite review rating (and optional rung advance) to a Mastery Ladder item. Landed 2026-12-11.
- `delete_mastery_item` — Soft-deletes a Mastery Ladder item with a `deleted_at` tombstone and enqueues a sync tombstone delta. Landed 2026-12-11.
- `agent_telemetry_summary` — Aggregates assistant turn counts, prompt/completion token totals, and average elapsed ms per agent directly in SQL. Landed 2026-12-11.

## Offline Outbox

- `enqueue_offline_turn` — Queues a local turn for an offline Hermes gateway after authoritatively resolving the agent's normalized gateway origin and enforcing validation and the 50-row cap. Landed 2026-12-15.
- `list_offline_outbox` — Lists all locally queued, sending, and failed offline outbox turns oldest first. Landed 2026-12-15.
- `update_offline_outbox_prompt` — Edits a non-sending offline outbox turn's prompt and re-queues `'failed'` items while clearing `last_error`. Landed 2026-12-15.
- `claim_next_offline_outbox_item` — Atomically claims the oldest `'queued'` offline outbox turn for a gateway origin by transitioning it to `'sending'`. Landed 2026-12-15.
- `recover_stale_sending_outbox_items` — Marks any interrupted `'sending'` offline outbox turns as `'failed'` with `"Interrupted before delivery"` on startup or AppLock teardown. Landed 2026-12-15.
- `update_offline_outbox_status` — Updates an offline outbox turn's validated status (`queued`, `sending`, or `failed`) and caps `last_error` to 240 characters. Landed 2026-12-15.
- `delete_offline_outbox_item` — Deletes a non-sending offline outbox turn by id and returns whether a row was removed. Landed 2026-12-15.

## Diagnostics & Retention

- `prune_mcp_audit_log_older_than` — Prunes `mcp_audit_log` rows beyond the newest `max_rows` (hard floor `100`, no-op when within cap) inside `BEGIN IMMEDIATE`, unconditionally recreating the append-only delete trigger and appending one immutable `mcp_audit_prune` summary row. Landed 2026-12-28.

## Wave 5A — Content Pipeline & Sources Basket

- `set_board_card_linked_doc` — Sets or clears a card's two-way Content Pipeline Binding (`draft` sync_id or `vault` ref), atomically backfilling a draft's `sync_id` and queueing a `Draft` sync upsert when needed. Landed 2026-12-28.
- `list_cards_for_linked_doc` — Lists open board cards linked to a Lyceum Draft (`id` or `sync_id`) or Vault note, newest updated first. Landed 2026-12-28.
- `spawn_card_for_doc` — Creates a board card pre-bound to a Draft or Vault note in one `BEGIN IMMEDIATE` transaction (excerpt capped at 500 chars; legacy `push_draft_to_board_column` delegates to it). Landed 2026-12-28.
- `get_draft_by_sync_id` — Resolves a synced draft `sync_id` to the local `Draft` strictly read-only. Landed 2026-12-28.
- `list_lyceum_research_items` — Lists active Sources Basket items attached to a Draft or Vault note (cap 200). Landed 2026-12-28.
- `add_lyceum_research_item` — Validates and inserts a Sources Basket item (enforcing the local 200-item per-doc cap and queueing sync upsert). Landed 2026-12-28.
- `update_lyceum_research_item` — Updates an existing active Sources Basket item and queues a sync upsert. Landed 2026-12-28.
- `delete_lyceum_research_item` — Soft-deletes a Sources Basket item with a sync tombstone (or hard-deletes locally). Landed 2026-12-28.
- `append_focus_sitting_line` — Atomically appends one sanitized summary line (<= 500 chars; total body <= 64 KiB) to the singleton `focus_sittings` row inside `BEGIN IMMEDIATE` and queues a sync upsert. Landed 2026-12-28.

## Wave 5B — Writing Craft (Voice Profiles, Snippets & Marginalia)

- `list_lyceum_voice_profiles` — Lists active Lyceum Voice Profiles ordered by name (read limit 500). Landed 2026-12-28.
- `upsert_lyceum_voice_profile` — Creates (cap 50) or updates a synced Voice Profile inside `BEGIN IMMEDIATE` and queues a sync upsert. Landed 2026-12-28.
- `delete_lyceum_voice_profile` — Soft-deletes a Voice Profile with a sync tombstone (or hard-deletes locally). Landed 2026-12-28.
- `list_lyceum_snippets` — Lists active custom `/` Snippets ordered by trigger (read limit 500). Landed 2026-12-28.
- `upsert_lyceum_snippet` — Validates and creates (cap 100, rejecting reserved built-in triggers on insert) or updates a custom `/` Snippet and queues a sync upsert. Landed 2026-12-28.
- `delete_lyceum_snippet` — Soft-deletes a custom `/` Snippet with a sync tombstone (or hard-deletes locally). Landed 2026-12-28.
- `list_lyceum_marginalia` — Lists active quote-anchored Marginalia notes attached to a Draft or Vault note ordered oldest first (read limit 500). Landed 2026-12-28.
- `add_lyceum_marginalia` — Validates and inserts a Marginalia note (backfilling draft `sync_id` when needed, cap 200 per document) and queues a sync upsert. Landed 2026-12-28.
- `update_lyceum_marginalia` — Partially updates `body` and/or `resolved` on an active Marginalia note and queues a sync upsert. Landed 2026-12-28.
- `delete_lyceum_marginalia` — Soft-deletes a Marginalia note with a sync tombstone (or hard-deletes locally). Landed 2026-12-28.
