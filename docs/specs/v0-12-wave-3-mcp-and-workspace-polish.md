# v0.12.0 Wave 3 — Desk MCP Ergonomics, Hardening & Workspace Polish

## Summary

Wave 3 upgrades the **Valdorian Desk MCP server** (`src-tauri/src/mcp/*`, `core/src/db/*`) into a complete, low-friction, hardened interface for Hermes and external coding agents, sweeps concrete backend and frontend defects surfaced in the whole-repo audit, and lands high-impact daily-driver workspace improvements across Home, Focus, Boards, Calendar, Conclave, Lyceum, Library, and Settings:

1. **Full Workspace Core MCP Verbiage & Opt-In Read-Only Vaults:** Wire missing `Store` & `LibraryAdlerStore` verbs across Boards/Columns/Templates/Cards/Bulk/Forgejo/Assignees, Focus, Lyceum Drafts, Library Books & Adler Study state, **Mastery Ladder (FSRS)**, and Conclave Rooms/Seats/Telemetry/Outbox — plus 5 confined read-only Mounted Vault MCP tools gated behind an off-by-default `allow_vault_read` toggle in `McpTrustStore` (`mcp_trust.json`).
2. **Low-Friction MCP Protocol & Agent Ergonomics:** Add concise `instructions` to MCP `initialize`, emit standard MCP tool `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), filter `tools/list` by caller trust tier and `allow_vault_read`, accept both `2025-03-26` and `2025-06-18` protocol versions, add JSON Schema `enum` constraints, add 5 composite/ergonomic tools (`get_boards_structure`, `get_board_snapshot`, `get_daily_brief`, `patch_board_card`, `search_board_cards`) while keeping all 89 legacy tool names visible and callable, add optional bounded filters (`from_day`/`to_day`, `limit`), and make `save_draft` and `update_calendar_event` preserve omitted optional fields (and allow rescheduling `day`).
3. **MCP Security, Privacy & Audit Hardening + Settings Visibility:** Eliminate raw user prose leaks into `mcp_audit_log` across **all 36 `finish_mutation` call sites** plus `guarded()` (`ProposalDraft.args_json`), replace the O(N²) full-table read in `append_mcp_audit_with_actor` with insert-only `record_mcp_audit` plus paginated `list_mcp_audit_log` (scrubbing legacy rows on read), attribute per-agent tokens as `"Agent #<id>"` across audit rows, approval events, and UI, fix Linux `aarch64` `O_NOFOLLOW` in `mcp/server.rs`, fix wrong `book_id` mutation stamps and missing `McpGuardTarget` variants, audit stale TOCTOU approvals, tighten `BoardsCalendarWrite` rules fail-closed against `BulkCardPatch` and empty/multi-assignee wipes, harden `vaults.rs` against TOCTOU/FIFO-hang/DoS/path leaks, enforce strict public-only SSRF validation on MCP `source_url`, strip `source_path` across all book & Adler MCP DTOs, add Settings **MCP Audit Log Viewer**, and upgrade `McpApprovalHost` to a dedicated 3-button portaled modal where `Esc`/backdrop minimizes to a clickable Status Bar badge (never denying) with reload rehydration.
4. **Critical Whole-App Bug Sweep & Hygiene:** Split `HostState::with_store_read` from `with_store` so reads stop waking the background sync loop, migrate all 18 `VaultRegistry` Tauri command extractors to `Arc<VaultRegistry>`, add SQLite indexes on `board_cards(board_id)`, `boards(group_id)`, and `mcp_audit_log(outcome, id DESC)` (schema v42), fix `set_focus_pinned_card` (`deleted_at IS NULL`) and `import_focus_legacy` (`BEGIN IMMEDIATE` + sync enqueue), fold in minor Forgejo follow-ups (`#146`, `#147`, `#150` low-risk polish), flush pending `libraryAdlerSaveBook` timers on `Reader.tsx` unmount (when unlocked), fix broken deep-links (`CommandPalette`, `Calendar`, `VoxBell`, `<Route path="*">`), fix the 50ms `CommandPalette` lazy-route race via query params, fix `BoardsRoom`/`Calendar` missing `keydown` dependency arrays, guard `LocalBookViewer` arrow keys against blocking modals, and portal all 8 non-portaled modals to `document.body` (`max-h-[85vh]`).
5. **High-Impact Daily-Driver Workspace Wins:** Persist Lyceum open tabs/split panes per vault across room switches, unlock Forgejo ref linking on Simple board cards, lift Focus `activeTaskId` into `FocusTimerProvider` (Status Bar + Home visibility), make Home Hermes Pulse badges clickable and cache/debounce Home's vault `reviewDate:` scan, lift `ConclaveCouncil` runs into a shell-level store (surviving room switches with last-10 memory-only session history) + add inline Room rename in `ChatRoom`, replace hardcoded `"Raphael"`/`"Luminous"` in Library with configurable **Library Agent Roles** (`Study Coach` + `Research Assistant`) in `RoomUiState`, and unify user-facing Calendar `"Diablo"` copy to `"Hermes"`.

---

## Settled Design Decisions (Touchpoint 1)

| # | Decision | Settled Choice |
| --- | --- | --- |
| Q1 | MCP Room Coverage | **Full Workspace Core:** Boards/Columns/Templates/Cards/Bulk/Forgejo/Assignees + Focus + Lyceum Drafts + Library Books/Adler + Mastery Ladder (5 FSRS tools) + Conclave Rooms/Seats/Telemetry/Outbox. |
| Q2 | Mounted Obsidian Vaults over MCP | **Opt-in Read-Only (`allow_vault_read`, default `false`):** 5 read/search tools (`vault_list_mounted`, `vault_list_files`, `vault_list_folders`, `vault_read_note`, `vault_search_files`); zero OS writes/deletes over MCP. |
| Q3 | MCP Ergonomics & Catalog Visibility | **Full Ergonomics, all legacy tools stay visible:** `initialize` `instructions`, MCP tool `annotations`, trust-tier-filtered `tools/list`, JSON Schema `enum`s, accept `2025-03-26` & `2025-06-18`, 5 composite/ergonomic tools (`get_boards_structure`, `get_board_snapshot`, `get_daily_brief`, `patch_board_card`, `search_board_cards`), bounded date/limit filters, non-destructive `save_draft` & `update_calendar_event` (with `day` reschedule). |
| Q4 | MCP Security, Privacy & Audit Hardening | **Fix all 6 audited defects + Settings UI:** Redacted metadata-only audit summaries across all 36 `finish_mutation` sites + `guarded()`, insert-only audit write, `"Agent #<id>"` attribution, arch-aware `O_NOFOLLOW`, `BoardsCalendarWrite` tightening, `McpApprovalHost` minimize-on-`Esc` + reload rehydration + Settings paginated **MCP Audit Log Viewer**. |
| Q5 | Whole-App Critical Bug Sweep | **Include all critical backend & frontend bugs** (`with_store_read`, SQLite indexes, `set_focus_pinned_card`, `import_focus_legacy`, `Reader.tsx` unmount flush, deep-link fixes, lazy-route race, keydown deps, modal key guard, 8 portaled modals, plus small `#146`/`#147`/`#150` polish). |
| Q6 | Workspace Power-Ups Scope | **Daily-Driver Wins in Wave 3:** Lyceum tab/split persistence, Forgejo refs on Simple cards, Focus `activeTaskId` lifted to Status Bar/Home, Home clickable Hermes Pulse + cached vault `reviewDate:` scan, shell-level `ConclaveCouncil` persistence + inline Room rename, configurable Library Agent Roles, Calendar `"Hermes"` copy. Defer FTS5 search, Calendar drag-reschedule, Adler E2EE sync, and monolith splits to Wave 4. |
| Q7 | Vault Read Toggle Storage & Tiers | Persist `allow_vault_read: bool` (default `false`, fail-closed `false`) in `McpTrustStore` (`mcp_trust.json`). When `false`, omit vault tools from `tools/list` and deny fail-closed. When `true`, **all authenticated tiers** (`Standard`, `BoardsCalendarWrite`, `ReadOnly`) may call the 5 read-only vault tools. |
| Q8 | `BoardsCalendarWrite` Allowlist Rules | Allow non-destructive new Board/Column/Template/Assignee/Forgejo writes (`create_column`, `rename_column`, `move_column`, `rename_board`, `duplicate_board`, `create_board_template`, `create_board_assignee`, `set_board_card_forgejo_ref`), `patch_board_card` (rejecting `assignees`, `assignee`, and unknown keys), and `bulk_update_board_cards` (positive fail-closed allowlist over tagged `BulkCardPatch.kind`: allow only `"move_column"`, `"set_priority"`, `"set_completed"`, and `"update_assignees"` with `mode == "add"`). Remove `set_board_card_assignee` and `place_board_card` from `BOARDS_CALENDAR_WRITE_ALLOWLIST` to close both empty-string clear and co-assignee 2–5 wipe loopholes (`BoardsCalendarWrite` keeps `move_board_card` + `add_board_card_assignee`). All `delete_*` stay `Confirm` (`Standard` only). |
| Q9 | `McpApprovalHost` Esc/Minimize & Rehydration | Dedicated 3-button portaled modal (**Approve**, **Deny**, **Decide Later**). `Esc` or backdrop click minimizes without denying, surfacing a clickable pending-approval badge in `DeskStatusBar` / `McpWidget` until explicit **Approve** / **Deny** or 10-min TTL expiry. New proposals arriving while minimized **stay minimized** and pulse the Status Bar badge (plus emit a Vox Bell entry). Modal displays exact tool name, caller actor (`Agent #<id>`, `External: <label>`, or `Shared`), and summary. Rehydrate active proposals on mount via `list_pending_mcp_proposals`. |
| Q10 | Library Agent Roles | Two per-device configurable slots in `RoomUiState`: `libraryStudyCoachAgentId: number | null` and `libraryResearchAgentId: number | null` (editable via compact pickers in Library's study header), auto-resolving to case-insensitive `"raphael"` / `"luminous"` if unset and present in the roster, else first registered agent. |
| Q11 | Council Persistence, Audit Viewer & Calendar Copy | Shell-level memory-only `ConclaveCouncil` store (active stream + last 10 session runs survive room switches, explicit **Stop Run** button, cleared on AppLock lock), paginated 25/page filterable Settings MCP Audit Log Viewer, and unified `"Hermes"` user-facing Calendar copy (internal DB columns & MCP tool names unchanged). |

---

## Slice 1 — Core SQLite, Sync Hygiene & Backend Foundations (`core/src/db/`, `src-tauri/src/`)

### 1.1 Shared Types & Schema v42 Indexes (`core/src/db/`)
Define one shared tri-state patch type in `core/src/db/mod.rs` (reused across `cards.rs`, `calendar.rs`, and `writer.rs`):
```rust
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum FieldPatch<T> {
    #[default]
    Unchanged,
    Clear,
    Set(T),
}
```
*(No bare `#[serde(default)]` `Option<T>` confusion between omitted key and explicit JSON `null` — MCP handlers inspect `Map<String, Value>::get(key)` directly to construct `FieldPatch`.)*

Update `core/src/db/schema.rs` (current latest version `41`) to add **schema v42** (idempotent `CREATE INDEX IF NOT EXISTS`, zero table rebuilds, zero `UNIQUE` constraints on synced natural keys):
- `CREATE INDEX IF NOT EXISTS idx_board_cards_board_id ON board_cards(board_id);`
- `CREATE INDEX IF NOT EXISTS idx_boards_group_id ON boards(group_id);`
- `CREATE INDEX IF NOT EXISTS idx_mcp_audit_log_outcome_id ON mcp_audit_log(outcome, id DESC);`

Fix Store bugs and add required read/write methods in `core/src/db/` (and update `docs/store-verbs.md` for **every** new `Store` method added in the same change — non-negotiable):
1. **`core/src/db/platform.rs` — Insert-only audit & paginated audit read:**
   - Add `Store::record_mcp_audit(&self, tool_name: &str, args_json: &str, outcome: &str, actor: Option<&str>) -> Result<i64, String>` executing `INSERT INTO mcp_audit_log` (validating `outcome` against allowlist `["ok", "pending", "approved", "denied", "stale", "error"]`) and returning `last_insert_rowid()` **without** scanning the table. Keep `append_mcp_audit` and `append_mcp_audit_with_actor` for existing callers/tests, delegating the insert to `record_mcp_audit`.
   - Add `Store::list_mcp_audit_log(&self, limit: i64, before_id: Option<i64>, outcome: Option<&str>, actor: Option<&str>) -> Result<Vec<McpAuditEntry>, String>`:
     - Clamp `limit` to `1..=100` (default `25`).
     - Validate `outcome` against allowlist `["ok", "pending", "approved", "denied", "stale", "error"]` (reject invalid values fail-closed).
     - Parameterized query ordered `ORDER BY id DESC LIMIT ?` with optional `id < ?`, `outcome = ?`.
     - Actor filter handling: `None` = all actors; `Some("__shared__")` = `actor IS NULL`; any other trimmed non-empty string = `actor = ?`.
     - Add `Store::list_mcp_audit_actors(&self) -> Result<Vec<String>, String>` running `SELECT DISTINCT actor FROM mcp_audit_log WHERE actor IS NOT NULL ORDER BY actor LIMIT 100` to populate the Settings Actor filter dropdown (UI prepends `"All"` and `"Shared"` → `"__shared__"`).
   - Extend `McpGuardTarget` (`core/src/db/mod.rs` & `core/src/db/platform.rs`) with 5 variants (all `child_sql = None`):
     - `BoardTemplate` (`from_name("board_template")`, table `board_templates`, `AND deleted_at IS NULL`, missing err `"No board template with id {id}"`)
     - `BoardAssignee` (`from_name("board_assignee")`, table `board_assignees`, `AND deleted_at IS NULL`, missing err `"No board assignee with id {id}"`)
     - `FocusLine` (`from_name("focus_line")`, table `focus_lines`, `AND deleted_at IS NULL`, missing err `"No focus line with id {id}"`)
     - `FocusSitting` (`from_name("focus_sitting")`, table `focus_sittings`, no `deleted_at` column, singleton `id = 1`, missing err `"No focus sitting with id {id}"`)
     - `MasteryItem` (`from_name("mastery_item")`, table `mastery_items`, `AND deleted_at IS NULL`, missing err `"No mastery item with id {id}"`)
     *(Fixes `stamp()` swallowing `Err("Unknown guard target ...")` and returning `""` for Focus rows, and ensures soft-deleted rows trigger `ConfirmFail::Stale` on `recheck()`.)*
2. **`core/src/db/focus.rs` — Pinned card & legacy import fixes:**
   - `set_focus_pinned_card`: add `AND deleted_at IS NULL` to the `board_cards` existence check (`focus.rs:240`).
   - `import_focus_legacy`: wrap multi-row import inserts inside `run_immediate_tx` and call `self.maybe_enqueue_sync_upsert("focus_line", line_id)` (transactional outbox enqueue) for every inserted line so imported rows sync cleanly.
3. **`core/src/db/boards.rs` — Consolidate `copy_board` & error sanitization (`#146`, `#147`):**
   - Route `Store::copy_board` through `TransactionBehavior::Immediate` + shared `clone_board_inner` with strict transactional outbox enqueue (removing the dead single-variant `CloneBoardMode` drift from `#147`).
   - Replace raw `.map_err(|err| err.to_string())?` in `duplicate_board` (`boards.rs:631,643,651,664,724`) and `clone_board_inner` (`boards.rs:756-851`) with sanitized `db_board_err`.
4. **`core/src/db/cards.rs` — `patch_board_card`, `search_board_cards`, and `#147` case-insensitive assignee union:**
   - Fix `bulk_update_board_cards` `Add` assignee union to compare lowercased normalized slugs (`cards.rs:2085`, `#147`).
   - Add `Store::patch_board_card(&self, id: i64, patch: &BoardCardPatch) -> Result<BoardCard, String>` running in one `BEGIN IMMEDIATE` transaction with transactional sync outbox enqueue and recording card events:
     - `BoardCardPatch` fields (all `FieldPatch<T>` except `title`/`description`/`card_type`/`completed`/`diablo_marked` which use `Option<T>` since they are non-nullable):
       - `title: Option<String>` (`1..=200` chars)
       - `description: Option<String>`
       - `card_type: Option<String>` (`"simple"` | `"advanced"`; changing `card_type` never deletes stored `card_date`/`at_time`)
       - `card_date: FieldPatch<String>` (`YYYY-MM-DD`; MCP arg key `day`)
       - `at_time: FieldPatch<String>` (`HH:MM`; MCP arg key `at`)
       - `cadence: FieldPatch<String>` (`"day"` | `"week"` | `"month"`)
       - `priority: FieldPatch<i64>` (`1..=99`)
       - `remind_minutes: FieldPatch<i64>` (`>= 0`)
       - `completed: Option<bool>` (advances recurring card when `true` and card has a date)
       - `diablo_marked: Option<bool>`
       - `forgejo_ref: FieldPatch<String>` (validated `owner/repo#number`)
       - `column_id: Option<i64>` + `position: Option<i64>` (MCP arg key `index`) — **preserves all co-assignees 2–5** using `move_board_card` semantics whenever `assignees` is `None`.
       - `assignees: Option<Vec<String>>` (replaces list, up to 5 normalized slugs; `Some(vec![])` clears).
   - Add `Store::search_board_cards(&self, query: &str, board_id: Option<i64>, assignee: Option<&str>, include_completed: bool, include_archived: bool, limit: i64) -> Result<Vec<BoardCard>, String>`:
     - Clamp `limit` to `1..=100` (default `50`), cap `query` to 200 chars, parameterized SQL `WHERE deleted_at IS NULL` filtering title/description case-insensitively (`LIKE ? ESCAPE '\'` with `%`, `_`, `\` escaped) + optional `board_id`, `assignee`, `completed_at`, `archived_at` filters, `ORDER BY updated_at DESC, id DESC LIMIT ?`.
5. **`core/src/db/calendar.rs` — Calendar `day` reschedule + range query + direct single-row fetch:**
   - Add `Store::patch_calendar_event(&self, id: i64, day: Option<&str>, text: Option<&str>, at: FieldPatch<String>, duration_minutes: FieldPatch<i64>) -> Result<CalendarEvent, String>` inside `run_immediate_tx`, validating optional `day` (`YYYY-MM-DD`) and preserving omitted fields (explicit `FieldPatch::Clear` sets `NULL`), fetching the updated row directly via `WHERE id = ?1 AND deleted_at IS NULL`.
   - Add `Store::list_calendar_events_range(&self, from_day: Option<&str>, to_day: Option<&str>, limit: i64) -> Result<Vec<CalendarEvent>, String>` validating `YYYY-MM-DD` bounds and clamping `limit` to `1..=500` (default `200`).
6. **`core/src/db/writer.rs` — `patch_draft` preserving omitted metadata & `serde_json` tags:**
   - Note: `Store::save_draft` (`writer.rs:149-162`) already preserves `folder`/`tags`; the overwrite bug lives in `src-tauri/src/mcp/tools.rs:1438-1448` (which calls `save_draft_meta` with `unwrap_or("")`).
   - Add `Store::patch_draft(&self, id: Option<i64>, title: &str, body: &str, folder: FieldPatch<String>, tags: FieldPatch<Vec<String>>) -> Result<Draft, String>` inside `run_immediate_tx`:
     - When `id` is `Some(existing_id)`: return `Err(format!("No draft with id {existing_id}"))` if missing/deleted (never silently insert under a wrong id); `FieldPatch::Unchanged` preserves existing `folder`/`tags`, `FieldPatch::Clear` sets `""` / `[]`, `FieldPatch::Set(v)` updates.
     - When `id` is `None`: insert a new `Draft` (`Unchanged`/`Clear` default to `""` / `[]`).
   - Replace hand-rolled `parse_tags_json` / `encode_tags` with `serde_json` (defensive fallback on malformed rows).
7. **`core/src/db/reader.rs` — Direct single-row fetch & book status allowlist:**
   - Ensure `add_book_note` and `add_book_highlight` fetch the inserted row directly by `WHERE id = ?1`.
   - Add `pub fn is_valid_book_status(status: &str) -> bool` allowlisting `["reading", "queued", "finished", "reference"]` and enforce it inside `Store::update_book` itself (keeping Tauri and MCP validation identical).
8. **`src-tauri/src/lib.rs`, `commands/*.rs`, `vaults.rs`, `library_adler.rs`, `net_guard.rs`:**
   - Add `HostState::with_store_read<T>(&self, f: impl FnOnce(&Store) -> Result<T, String>) -> Result<T, String>` enforcing `app_lock.require_unlocked()?` and running `self.lock_store(f)??` **without** calling `self.notify_sync_write()` (strictly read-only callers).
   - Add `HostState::with_store_local_write<T>(&self, f: impl FnOnce(&Store) -> Result<T, String>) -> Result<T, String>` enforcing `app_lock.require_unlocked()?` and running `self.lock_store(f)??` **without** calling `self.notify_sync_write()`, exclusively for local-only unsynced tables (`mcp_audit_log`).
   - Switch all read-only Tauri commands (`commands/boards.rs`, `commands/focus.rs`, `commands/library.rs`, `commands/lyceum.rs`, `commands/conclave.rs`, `commands/mastery.rs`, `commands/system.rs`) to `with_store_read`. Remove duplicate `state.notify_sync_write()` in `commands/system.rs:1129-1132`.
   - Wrap `VaultRegistry` in `Arc<VaultRegistry>` on Tauri managed state (`lib.rs:294`), attach it to `HostState` via `with_vaults(Arc<VaultRegistry>)` (`HostState::vaults()`), AND **update all 18 existing Tauri command extractors** from `tauri::State<'_, vaults::VaultRegistry>` to `tauri::State<'_, Arc<vaults::VaultRegistry>>` (`src-tauri/src/commands/library.rs:303` + 17 commands in `src-tauri/src/commands/lyceum.rs:71,80,92,103,116,136,149,163,181,198,214,227,241,258,275,289,304`).
   - Update `VaultRegistry::open(app_data_dir: &Path, diag: Option<&DiagnosticsLog>)` (`src-tauri/src/vaults.rs:54`, matching `LibraryAdlerStore::open` and `McpTrustStore::open`): enforce symlink/`O_NOFOLLOW` (`#[cfg(unix)]`) + `256 KiB` size cap when reading `vaults.json` and `0o600` mode in `atomic_write_file`; on corrupt `vaults.json`, log a redacted `WARN` and move the corrupt file aside to `vaults.json.corrupt` instead of silently overwriting it. Add the missing `MAX_SCAN_DIRS` unit test (`#150`), and check `folders.len() >= MAX_SCAN_DIRS` inside `list_folders_for_vault`'s inner `for entry` loop.
   - Add `open_confined_regular_file_capped(canonical_root: &Path, clean_rel: &Path, max_bytes: u64) -> Result<String, String>` in `src-tauri/src/vaults.rs`:
     - On Unix (`#[cfg(unix)]`), walk every directory segment relative to `canonical_root` with dirfd-anchored traversal (`openat` with `O_DIRECTORY | O_NOFOLLOW` — zero parent-directory symlink TOCTOU), and open the leaf with `O_NOFOLLOW | O_NONBLOCK` (preventing FIFO/named-pipe hang DoS) before post-open `fstat` (`file.metadata().is_file()`). (On non-Unix, verify canonicalized prefix + `symlink_metadata` + `file.metadata().is_file()`.)
     - Read via `.take(max_bytes + 1)` and **return `Err` (never silently truncate)** if `> max_bytes` bytes are read.
     - Route both `read_note_for_vault` and every file read inside `search_files_for_vault` (passing `(canonical_root, clean_rel)`, never a stale collected `abs` path) through this confined opener.
     - In `search_files_for_vault`, cap `query.chars().count() <= 200`, max `500` files scanned, and `32 MiB` total bytes read per call — checking `remaining_budget` **before** each read and passing `min(MAX_FILE_BYTES, remaining_budget)` so worst-case reads never exceed `32 MiB`. Add `sanitize_vault_error` returning fixed generic strings (never raw `std::fs` `{err}` OS paths).
   - Add `pub(crate) fn validate_public_http_url(raw: &str) -> Result<(), String>` in `src-tauri/src/net_guard.rs` reusing existing `is_rfc6598_cgnat` / `is_always_blocked_ip` / `unwrap_ip` rules and rejecting `http`/`https`-outside schemes, userinfo, `localhost`/`localhost.`/`.localhost`, `0.0.0.0/8`, RFC 1918 private IPv4 ranges, RFC 6598 CGNAT space, `127.0.0.0/8`, `169.254.0.0/16`, `192.0.0.0/24`, `192.0.2.0/24`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `224.0.0.0/4`, `240.0.0.0/4`, and IPv6 loopback/unspecified/ULA/link-local/multicast/IPv4-mapped. (Do **not** reuse `library_adler::validate_reference_url` or `validate_calibre_url` for MCP `source_url`.)
   - Add atomic `LibraryAdlerStore::merge_book_study(&self, book_id: i64, patch: BookStudyPatch) -> Result<BookAdlerState, String>` in `src-tauri/src/library_adler.rs` holding `self.state.lock()` across merge + `validate_book_state` + persist. Nested fields in `BookStudyPatch` accept canonical `camelCase` JSON matching `BookXRay` (`wholeSummary`, etc.), `FourQuestionsState` (`q1Whole`, etc.), `BookTerm`, `BookArgument`, and `ReturnPin` (rejecting unknown nested keys; auto-generating UUID `id` when omitted on `terms`/`arguments`/`return_pins` items). Omitted top-level fields stay unchanged; provided top-level collection fields (`terms`, `arguments`, `return_pins`) replace that collection; `xray`/`four_questions` merge non-`None` subfields. Leaves `pinned`, `description`, `cover_data_url`, `adler_level`, `genre`, `pyramid_tier`, `last_location`, `progress_percent`, `sittings`, `mark_metas`, and `audiobook` untouched.

---

## Slice 2 — MCP Protocol, Ergonomics, New Verbs & Hardening (`src-tauri/src/mcp/`)

*(Optional minimal split of `tools.rs` only if keeping files readable; keep `catalog()` / `build_catalog()` as the single source of truth asserted by `trust.rs` tests.)*

### 2.1 MCP Protocol Upgrades (`src-tauri/src/mcp/server.rs`, `trust.rs`)
1. **Protocol version negotiation:**
   - Update `protocol_ok` to accept `"2025-03-26"` and `"2025-06-18"` in the `MCP-Protocol-Version` header (absent header allowed).
   - For `method == "initialize"`, run `initialize` **before** `protocol_ok(headers)` and inspect `rpc.params.get("protocolVersion")` first (rejecting non-string or unsupported values with `-32600`; falling back to the `MCP-Protocol-Version` header if omitted, else `"2025-03-26"`). Return the negotiated version in `initialize_result()`.
2. **Server `instructions` in `initialize_result()`:** Emit a concise `instructions` string (~900 chars) covering:
   - Desk mental model: Board Groups → Boards → Columns → Cards; Simple vs Advanced cards (only Advanced cards with `card_date` appear on Calendar); Focus Sheet + Pinned Card; Lyceum Drafts (+ optional Read-Only Mounted Vaults when enabled); Library Books + Adler study state + Mastery Ladder (4-rung FSRS); Conclave Agents & Rooms.
   - Preferred low-round-trip workflows: start with `get_boards_structure` / `get_board_snapshot` / `get_daily_brief`; use `patch_board_card` for multi-field card edits and `bulk_update_board_cards` for batch updates; use `move_board_card` (not `place_board_card`) to preserve co-assignees 2–5.
   - Approval flow: `Confirm` tools return `pending_approval` with a `proposal_id` requiring explicit user approval in Desk; poll `get_proposal_status`.
3. **Standard MCP tool `annotations`:** Emit `annotations` on every tool in `tools/list`:
   - `ToolClass::Read`: `{ "readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false }`
   - `ToolClass::Write`: `{ "readOnlyHint": false, "destructiveHint": false, "idempotentHint": <bool>, "openWorldHint": false }` where `idempotentHint: true` for `set_*`, `rename_*`, `update_*`, `patch_*`, `move_*`, `restore_*`, `dismiss_*`, `upsert_*`, `reorder_*`, `save_focus_sitting`, `save_book_adler_study`, `add_board_card_assignee`, `remove_board_card_assignee`, `sync_kanban_snapshot`, and `false` for `create_*`, `duplicate_board`, `add_board_card*`, `add_calendar_event`, `add_focus_line`, `graduate_focus_line`, `push_draft_to_board_column`, `add_book*`, `record_mastery_review`, `append_*`, `bulk_update_board_cards`.
   - `ToolClass::Confirm`: `{ "readOnlyHint": false, "destructiveHint": true, "idempotentHint": false, "openWorldHint": <true only for dispatch_diablo_calendar> }`
4. **Caller-scoped `tools/list(caller: &McpCaller, allow_vault_read: bool)`:**
   - Omit all 5 `vault_*` tools when `!allow_vault_read`.
   - `ReadOnly`: return only `ToolClass::Read` tools (including `vault_*` when `allow_vault_read == true`).
   - `BoardsCalendarWrite`: return all `ToolClass::Read` tools (including `vault_*` when `allow_vault_read == true`) plus tools in `BOARDS_CALENDAR_WRITE_ALLOWLIST`.
   - `Standard`: return all tools (respecting `allow_vault_read`).
   - Keep all 89 existing tool names visible (Q3=A). Add JSON Schema `"enum"` arrays on:
     - `card_type`: `["simple", "advanced"]`
     - `cadence`: `["day", "week", "month"]`
     - `agent_pulse`: `["idle", "running", "blocked", "needs_review", "done"]`
     - calendar `kind`: `["note", "task"]`; assignee `kind`: `["person", "role"]`; bulk patch `kind`: `["move_column", "set_priority", "update_assignees", "set_completed", "archive"]`
     - `role`: `["user", "assistant", "system"]`
     - `scope_type`: `["card", "board", "focus", "draft", "book", "calendar", "home"]`
     - mastery `rating`: `["again", "hard", "good", "easy"]`
     - MCP book `source_kind`: `["manual", "url"]`
     - book `status`: `["reading", "queued", "finished", "reference"]`
5. **Arch-aware `O_NOFOLLOW`:** Replace hardcoded `0x20000` in `mcp/server.rs:213-222` with `super::trust::unix_o_nofollow_flag()` inside `#[cfg(unix)]` (noting `x86_64`/`aarch64` Linux and macOS; `0` fallback on other Unix targets).
6. **Per-agent actor attribution:** Update `McpCaller::actor_label()` (`mcp/trust.rs:40-45`) to return:
   - `Some(format!("External: {label}"))` for external tokens
   - `Some(format!("Agent #{id}"))` for per-agent tokens (`agent_id: Some(id)`)
   - `None` for the legacy shared token (UI displays `"Shared"` in `McpApprovalHost` and Audit Viewer; `emit_mcp_vox_bell` uses `"Shared"` instead of `"MCP"`).
7. **Exact 4-branch `server.rs::dispatch` routing:**
   - Check `check_tool_allowed(caller, name, class, args, state.trust.allow_vault_read())?` first on every call.
   - Branch 1 — `Confirm`: `state.proposals.propose(name, args, actor.as_deref())?` + `emit_mcp_vox_bell` (guarded on `!is_locked()`).
   - Branch 2 — `get_proposal_status`: `state.proposals.host().require_unlocked()?` + `state.proposals.status_json(id)?`.
   - Branch 3 — Sidecar tools (never hold SQLite mutex across disk I/O):
     - `vault_*`: explicitly call `host.require_unlocked()?`; get `host.vaults().ok_or("Vault registry is unavailable.")?`; execute read-only confined `vaults::*` helper with sanitized errors and wrap returned note bodies/snippets in structured JSON with `"untrusted_content": true` marker so agents treat them strictly as data.
     - `get_book_adler_state`: explicitly call `host.require_unlocked()?`; verify book exists via `host.with_store_read(|s| s.get_book(book_id))?`; read `host.adler().ok_or("Library Adler store is unavailable.")?`; return DTO with `audiobook.source_path` stripped (setting `source_path` omitted/`null` in JSON; `AudiobookTrack` holds no OS path).
     - `save_book_adler_study`: explicitly call `host.require_unlocked()?`; verify book exists via `host.with_store_read(|s| s.get_book(book_id))?`; call atomic `adler.merge_book_study(book_id, patch)?`; record metadata-only audit row (`{ "book_id": book_id, "fields": [...] }`) via `host.with_store_local_write(|s| s.record_mcp_audit(...))` (never waking the sync loop, never writing inside `with_store_read`); emit `STORE_CHANGED` (`domain: "library", action: "save_book_adler_study", ids: [book_id]`) and `VOX_BELL_EVENT` (guarded on `!is_locked()`); return redacted `McpBookAdlerState` (stripping `audiobook.source_path`).
   - Branch 4 — SQLite tools:
     - `ToolClass::Read`: route through `host.with_store_read(|store| perform_read(store, name, args))?` (never wakes sync loop!).
     - `ToolClass::Write`: route through `host.with_store(|store| perform_write(store, name, args, actor.as_deref()))?` (enforces lock + triggers sync notify for synced tables), then emit `STORE_CHANGED` and `VOX_BELL_EVENT`.

### 2.2 Complete New MCP Tools Catalog (Q1=A, Q2=A, Q3=A)

*(Note: Rust domain structs are `Board`, `Draft`, `BookSummary`, `BoardCard`; TypeScript equivalents are `BoardRecord`, `DraftRecord`, `ReaderBook`, `BoardCard`.)*

#### A. 5 High-Leverage Composite & Ergonomic Tools
1. **`get_boards_structure`** (`Read`) — Returns `{ groups: BoardGroup[], boards: Array<Board & { columns: BoardColumn[], open_card_count: number }> }` (capped at 100 groups, 200 boards, 50 columns/board).
2. **`get_board_snapshot`** (`Read`, args: `board_id`, optional `include_archived?: bool`) — Returns `{ board, group, columns, cards, archived_cards? }` (`cards` capped at 500 open cards, `archived_cards` capped at 200 when requested).
3. **`get_daily_brief`** (`Read`, args: optional `day?: "YYYY-MM-DD"` validated via `calendar_day`, optional `now_iso?: string` validated via `parse_rfc3339_utc`) — Returns `{ day, focus_lines (<=100), focus_sitting, calendar_events (matching day, <=100), dated_cards (card_type=="advanced" && card_date==day, <=100), due_reminders (due_board_cards(now_iso), <=100), due_mastery_items (<=100) }`.
4. **`patch_board_card`** (`Write`) — Exact inputSchema:
   ```json
   {
     "id": "integer (required)",
     "title": "string (1..=200 chars, optional)",
     "description": "string (optional)",
     "card_type": "enum [simple, advanced] (optional)",
     "day": "string YYYY-MM-DD | null (optional; maps to card_date)",
     "at": "string HH:MM | null (optional; maps to at_time)",
     "cadence": "enum [day, week, month] | null (optional)",
     "priority": "integer 1..=99 | null (optional)",
     "remind_minutes": "integer >= 0 | null (optional)",
     "completed": "boolean (optional)",
     "diablo_marked": "boolean (optional)",
     "forgejo_ref": "string owner/repo#num | null (optional)",
     "column_id": "integer (optional; preserves co-assignees 2..5 unless assignees is set)",
     "index": "integer | null (optional; maps to position)",
     "assignees": "string[] (max 5 normalized slugs, optional; replaces list)"
   }
   ```
   Omitted keys = `FieldPatch::Unchanged`; explicit `null` on nullable keys = `FieldPatch::Clear`. Reject unknown keys.
5. **`search_board_cards`** (`Read`, args: `query`, optional `board_id`, `assignee`, `include_completed`, `include_archived`, `limit` default 50 max 100) — Cross-board card search.

#### B. Boards, Columns, Templates, Cards & Assignees Parity
- **Columns:** `create_column(board_id, name)` (`Write`), `rename_column(id, name)` (`Write`), `move_column(id, index)` (`Write`).
- **Boards:** `rename_board(id, name)` (`Write`), `duplicate_board(source_board_id, name, group_id?, include_cards?, include_assignees?, include_dates?)` (`Write`).
- **Templates:** `create_board_template(name, columns)` (`Write`), `delete_board_template(id)` (`Confirm`).
- **Cards & Forgejo:** `get_board_card(id)` (`Read`), `bulk_update_board_cards(board_id, card_ids, patch)` (`Write`, cap 200 cards, `patch` uses exact `BulkCardPatch` tagged enum: `{"kind":"move_column","column_id":int}` | `{"kind":"set_priority","priority":int|null}` | `{"kind":"update_assignees","mode":"add"|"replace"|"clear","assignees":string[]}` | `{"kind":"set_completed","completed":bool}` | `{"kind":"archive"}`), `set_board_card_forgejo_ref(card_id, forgejo_ref)` (`Write`), `list_queued_diablo_cards()` (`Read` → `Store::queued_diablo_cards`).
- **Assignees:** `create_board_assignee(display_name, kind?)` (`Write`, `kind` enum `["person","role"]`), `delete_board_assignee(id)` (`Confirm`).

#### C. Focus, Lyceum Drafts, Library Books/Adler, Mastery Ladder & Conclave Parity
- **Focus:** `graduate_focus_line(line_id, board_id, column_id)` (`Write`), `delete_focus_line(id)` (`Confirm`).
- **Lyceum Drafts:** `push_draft_to_board_column(draft_id, board_id, column_id, include_body?)` (`Write`).
- **Library Books & Adler:**
  - `get_book(id)` (`Read`), `list_books`, and `search_library` — **all** return the redacted `McpBookSummary` DTO (**omitting `source_path`**).
  - `add_book(title, author, source_kind?, source_url?)` (`Write`) — `source_kind` defaults to `"manual"`, allows **only** `"manual"` or `"url"` (rejects `source_path`). When `source_kind == "url"`, requires a non-empty `source_url`. Validates `source_url` via `net_guard::validate_public_http_url` (public `http://`/`https://` only). Returns redacted `McpBookSummary` (**omitting `source_path`**).
  - `update_book(id, title?, author?, status?, source_url?)` (`Write`) — preserves omitted fields (explicit `null` or `""` clears `source_url` unless `source_kind == "url"`); validates `status` via `is_valid_book_status` (`reading`, `queued`, `finished`, `reference`); validates non-empty `source_url` via `net_guard::validate_public_http_url`; never reads or modifies `source_path`. Returns redacted `McpBookSummary` (**omitting `source_path`**).
  - `get_book_adler_state(book_id)` (`Read`) and `save_book_adler_study(book_id, xray?, four_questions?, terms?, arguments?, return_pins?)` (`Write`) — **both** return redacted `McpBookAdlerState` (**stripping `audiobook.source_path`**). `save_book_adler_study` matches `BookAdlerState.xray` and executes via atomic `LibraryAdlerStore::merge_book_study`.
- **Mastery Ladder (FSRS):**
  - `list_mastery_items(limit?)` (`Read`, MCP clamps `1..=200`, default `100`)
  - `list_due_mastery_items(now_iso?, limit?)` (`Read`, default `now_iso` = UTC now validated via `parse_rfc3339_utc`, MCP clamps `1..=200`, default `100`)
  - `upsert_mastery_item(id?, title, prompt, reference_answer?, source_ref?, rung?)` (`Write` — exact match to `core/src/db/mastery.rs::MasteryItemInput`)
  - `record_mastery_review(id, rating, advance_rung?, now_iso?)` (`Write`, maps `"again"→1`, `"hard"→2`, `"good"→3`, `"easy"→4` into `MasteryRating`, fail-closed on unknown string; `advance_rung` defaults `false`; `now_iso` defaults to UTC now)
  - `delete_mastery_item(id)` (`Confirm`)
- **Conclave & Telemetry:**
  - `create_room(name, description?)` (`Write`)
  - `list_room_seats(room_id)` (`Read` → `Store::room_seats`, capped at 64)
  - `add_room_agent(room_id, agent_id)` (`Write`), `remove_room_agent(room_id, agent_id)` (`Write`), `reorder_room_agents(room_id, agent_ids)` (`Write`)
  - `get_scoped_thread(thread_id)` (`Read`)
  - `agent_telemetry_summary()` (`Read`)
  - `list_offline_outbox()` (`Read` — omits/redacts `gateway_origin`, runs `diagnostics::redact_secrets` on `prompt` capped to `<= 200` chars preview and on `last_error` capped to `<= 240` chars).

#### D. Opt-In Read-Only Mounted Vaults (Q2=A, Q7=A)
Gated by `McpTrustStore::allow_vault_read()` (default `false`, fail-closed `false`; available to all authenticated tiers when enabled):
- `vault_list_mounted()` (`Read` — returns `{ id, name, read_only }`, **omitting OS `root_path`**)
- `vault_list_files(vault_id, limit?)` (`Read`, cap 500)
- `vault_list_folders(vault_id)` (`Read`, cap 2000)
- `vault_read_note(vault_id, rel_path)` (`Read`, uses `open_confined_regular_file_capped` inside `vaults::read_note_for_vault`, sanitized errors, `untrusted_content: true`)
- `vault_search_files(vault_id, query, limit?)` (`Read`, cap 50, calls `vaults::search_files_for_vault` with `query <= 200`, 500-file / 32 MiB scan budget, sanitized errors, `untrusted_content: true`)

#### E. Backward-Compatible Fixes on Existing Tools
- `save_draft`: route through `Store::patch_draft` (`FieldPatch::Unchanged` when key omitted, `Clear` on `null`/`""`/`[]`) so updating title/body never wipes `folder` or `tags`.
- `update_calendar_event`: route through `Store::patch_calendar_event`, accepting optional `day` (`YYYY-MM-DD`) and preserving omitted `text` / `at` / `duration_minutes` (explicit `null` clears `at`/`duration_minutes`).
- Filters & limits:
  - `list_calendar_events`: optional `from_day`, `to_day`, `limit` (default `200`, max `500`).
  - `dated_board_cards`: optional `from_day`, `to_day`, `limit` (default `200`, max `500`).
  - `list_drafts`: optional `limit` (default `100`, max `500`), `include_body` (default `true` for backward compatibility; when `false`, returns `body: ""`).
  - `agent_thread`, `room_thread`, `scoped_messages`: optional `limit` (default `100`, max `500`) returning the **newest N messages in chronological (oldest-first) order**.
- Fix `add_book_note` / `update_book_note` / `add_book_highlight` / `update_book_highlight` to pass `note.id` / `mark.id` (NOT `book_id`) to mutation stamping/events.
- Update `dispatch_diablo_calendar` confirmation summary (`mcp/tools.rs:1709`) to `"Send \"{}\" to Hermes Calendar."` (matching Q11 `"Hermes"` copy).

### 2.3 Redacted Metadata-Only Audit, Trust Policy & Proposals (`mcp/tools.rs`, `mcp/trust.rs`, `mcp/proposals.rs`)
1. **Zero raw prose in `mcp_audit_log`:** Refactor `finish_mutation` (all **36 call sites** in `mcp/tools.rs:1063-1493`, matching `finish_multi_mutation`'s pattern) AND `guarded()` (`mcp/tools.rs:1766-1786`) so both take a **required** `audit_summary_json: &str` containing only structural metadata (`id`, `board_id`, `column_id`, `book_id`, `room_id`, `count`, `fields`, `has_description`, etc.) — making it impossible to compile raw `args_json(args)` through. Also scrub historical `mcp_audit_log.args_json` rows on read in the Settings Audit Log Viewer IPC (`diagnostics::redact_secrets` + home-path scrubbing + 240-char preview cap). Add a regression unit test asserting sentinel secret strings passed to *every* prose-bearing MCP tool never appear in `mcp_audit_log`.
2. **Audit stale proposals:** In `ProposalEngine::settle` (`proposals.rs:401-404`), record a `"stale"` row via `self.host.with_store_local_write(|s| s.record_mcp_audit(...))` with `proposal.actor` when TOCTOU `recheck()` fails.
3. **Complete `Confirm` routing & `VoxBell` `jumpRoute`:** Add `prepare_confirm` + `apply_delete_direct` (`mcp/tools.rs`) + `ProposalEngine::approve` (`mcp/proposals.rs`), add `"mastery" => Some("/library")` and `"rooms" => Some("/chat")` to Branch 4's `match change.domain.as_str()` (`mcp/server.rs:1177-1184`), and add a small `confirm_jump_route(tool_name)` helper in Branch 1 (`mcp/server.rs:1154-1164`):
   - `delete_board_template` → `domain: "boards"`, `kind: "board_template"`, `summary: "Delete board template \"{name}\"."`, `jumpRoute: "/boards"`.
   - `delete_board_assignee` → `domain: "boards"`, `kind: "board_assignee"`, `summary: "Delete custom assignee \"{name}\"."`, `jumpRoute: "/boards"`.
   - `delete_focus_line` → `domain: "focus"`, `kind: "focus_line"`, `summary: "Delete Focus line #{id}."`, `jumpRoute: "/focus"`.
   - `delete_mastery_item` → `domain: "mastery"`, `kind: "mastery_item"`, `summary: "Delete Mastery item \"{title}\"."`, `jumpRoute: "/library"`.
4. **Pending proposal listing & live event timestamps:**
   - Add `ProposalQueue::list_pending(&mut self, now: SystemTime) -> Vec<PendingProposalView>` (returning `Pending` and `Approving` items) and `ProposalEngine::list_pending() -> Result<Vec<PendingProposalView>, String>`, exposed via Tauri IPC `list_pending_mcp_proposals` (gated on `app_lock.require_unlocked()?`). `PendingProposalView` fields: `{ proposalId: string, tool: string, summary: string, actor: string | null, createdAt: string (RFC 3339 UTC), expiresAt: string (RFC 3339 UTC) }`.
   - Emit `createdAt` and `expiresAt` (RFC 3339 UTC) inside `ProposalEngine::propose`'s `APPROVAL_REQUESTED` event payload (`proposals.rs:373-381`) so live proposals carry exact expiry timestamps for the 15s sweep.
5. **Trust policy (`mcp/trust.rs`):**
   - Add `#[serde(default)] allow_vault_read: bool` to `McpTrustDiskFile` and `pub(crate) allow_vault_read: bool` to `McpTrustPolicyView` (`#[serde(rename_all = "camelCase")]` serializes as `allowVaultRead`, default `false`, fail-closed `false` on corrupt/symlink/oversized/IO error). Add `McpTrustStore::set_allow_vault_read(&self, enabled: bool)` and Tauri command `mcp_trust_set_allow_vault_read(enabled: bool)` (explicitly calling `app_lock.require_unlocked()?`).
   - Update signature to `check_tool_allowed(caller: &McpCaller, name: &str, class: ToolClass, args: &Value, allow_vault_read: bool) -> Result<(), String>`. Check `if name.starts_with("vault_") && !allow_vault_read { return Err("MCP vault read tools are disabled by trust policy".to_string()); }` **before** the `if class == ToolClass::Read { return Ok(()); }` early return!
   - Update `BOARDS_CALENDAR_WRITE_ALLOWLIST` per **Q8=A**:
     - **Add:** `create_column`, `rename_column`, `move_column`, `rename_board`, `duplicate_board`, `create_board_template`, `create_board_assignee`, `set_board_card_forgejo_ref`, `patch_board_card`, `bulk_update_board_cards`.
     - **Remove:** `set_board_card_assignee`, `place_board_card` (closing both empty-string clear AND co-assignee 2–5 wipe loopholes; `BoardsCalendarWrite` keeps `move_board_card` + `add_board_card_assignee`).
     - In `check_tool_allowed` for `BoardsCalendarWrite`: require `args.as_object()` fail-closed on non-objects, and:
       - `patch_board_card`: fail-closed reject if `args` contains `"assignees"`, `"assignee"`, or unknown keys.
       - `bulk_update_board_cards`: **fail-closed positive allowlist** over `args["patch"]`: require object with no unknown keys and `kind` string in `["move_column", "set_priority", "set_completed"]`, OR `kind == "update_assignees"` with `mode == "add"` (strict string match). Reject everything else (including `"archive"`, `"clear"`, `"replace"`, missing/unknown `kind`, case variants, non-strings).
   - Update existing unit tests in `trust.rs:701` for the new parameter and allowlist assertions.

---

## Slice 3 — Critical Frontend Bug Sweep & Modal Portal Alignment (`src/`)

1. **Prevent silent Adler data loss (`src/Reader.tsx:140-148`):** Track pending payloads alongside `saveTimersRef` and flush pending debounced `libraryAdlerSaveBook` writes on unmount (checked against a synchronous lock ref updated in `lockDeskNow()` / `"auth-updated"` `{ locked: true }`, swallowing lock errors gracefully if locked concurrently by the tray).
2. **Fix broken deep-links & routing:**
   - `src/components/CommandPalette.tsx:412-415`: navigate Lyceum draft selections to `/lyceum?draft=${draft.id}`.
   - `src/components/CommandPalette.tsx:472-475`: navigate Calendar event selections to `/calendar?date=${ev.day}`.
   - `src/Calendar.tsx:655`: fix `"Copy Desk Link"` from `/calendar?day=${entry.day}` → `/calendar?date=${entry.day}`.
   - `src/desk/voxBell.tsx:20-21`: update `SAFE_VOX_ROUTE_RE` to allow `"/"` and `"/themes"` (reject invalid `"/home"`), allow `.` inside query values, and **after regex matching**, iteratively decode query values (`try { decodeURIComponent(...) } catch { return false; }`, max 5 iterations, failing closed if still changing) and reject any decoded `..`, `//`, `\`, `\0`, or ASCII control characters (`\x00-\x1f`, `\x7f`).
   - `src/App.tsx:371-391`: add `<Route path="*" element={<Navigate to="/" replace />} />` fallback.
3. **Fix `CommandPalette` 50ms lazy-route race (`src/components/CommandPalette.tsx:280-301`):** Replace `setTimeout(..., 50)` custom event dispatches with URL query params matching the existing `useSearchParams` pattern (`/lyceum?action=teach-back`, `/focus?action=weekly-digest`), consumed once and stripped with `setSearchParams(..., { replace: true })` inside `Writer.tsx` and `FocusRoom.tsx`. Cache Command Palette index briefly, invalidate on `desk://store-changed`, **clear the cache on AppLock lock**, and show a subtle truncation cue when item lists hit their cap.
4. **Fix per-render `keydown` rebinding & modal keyboard leaks:**
   - Add proper memoized handlers/dependency arrays to the `window` `keydown` `useEffect` in `src/boards/BoardsRoom.tsx:1755-1813` and `src/Calendar.tsx:561-604`.
   - Guard PDF (`src/library/LocalBookViewer.tsx:575-596`) and EPUB (`:1378-1393`, plus checking any EPUB rendition iframe key handler) arrow-key navigation with `useHasBlockingModal()`.
   - Add `desk` to missing hook dependency arrays in `Home.tsx`, `FocusRoom.tsx`, `BoardsRoom.tsx`, and `Reader.tsx`.
   - Import the already-exported `STATUS_BAR_COMPACT_KEY` from `src/components/DeskStatusBar.tsx:37` inside `src/settings/PreferencesSection.tsx:34` (removing the duplicate private constant) and dispatch `valdorian:status-bar-compact` when toggled in `DeskStatusBar`.
5. **Portal all 8 non-portaled modals to `document.body` (`max-h-[85vh]`, `role="dialog"`, `aria-modal="true"`, `useDismissLayer({ occludesWebview: true })`):**
   - `src/boards/EditColumnsModal.tsx`
   - `src/components/ShortcutSheetModal.tsx` (also add missing `F1`, `Ctrl+=`/`-`/`0`, `Ctrl+Q` shortcuts)
   - `src/focus/ShutdownRitualModal.tsx`
   - `src/FocusRoom.tsx` (Weekly Digest modal)
   - `src/library/ExportDossierModal.tsx` (also add backdrop click-to-close)
   - `src/mastery/MasteryDrillModal.tsx` (also cancel active `streamCouncilTurn` on modal close, add compact agent picker, and add unit tests under `src/mastery/`)
   - `src/settings/SyncServerGuideModal.tsx`
   - `src/settings/OwnerInviteModal.tsx`
6. **Clean up tiny Forgejo `#150` frontend polish** (toast / ARIA nits on `LyceumSidebar` where directly adjacent).

---

## Slice 4 — MCP Approval UX, Settings Audit Viewer & Vault Read Toggle (`src/McpApprovalHost.tsx`, `src/components/status-bar/McpWidget.tsx`, `src/settings/McpSection.tsx`, `src/desk/`)

1. **`DeskHost` (`SystemHost`) & `previewAdapter` parity (`src/desk/slices.ts`, `src/desk/tauri/slices.ts`, `src/desk/preview/system.ts`):**
   - Add `mcpTrustSetAllowVaultRead(enabled: boolean): Promise<McpTrustPolicyView>` → Tauri command `mcp_trust_set_allow_vault_read(enabled)` (`app_lock.require_unlocked()?`)
   - Add `listPendingMcpProposals(): Promise<PendingMcpProposal[]>` → Tauri command `list_pending_mcp_proposals` (`app_lock.require_unlocked()?`)
   - Add `listMcpAuditLog(options?: { limit?: number; beforeId?: number | null; outcome?: string | null; actor?: string | null }): Promise<McpAuditEntry[]>` → Tauri command `list_mcp_audit_log(limit, before_id, outcome, actor)` (`host.with_store_read`)
   - Add `listMcpAuditActors(): Promise<string[]>` → Tauri command `list_mcp_audit_actors` (`host.with_store_read`)
   - Extend `McpTrustPolicyView` with `allowVaultRead: boolean`.
   - Extend `McpProposal` (`src/mcpApprovalQueue.ts`), `DeskMcpProposal` (`src/desk/types.ts`), and `parseMcpApprovalPayload` (`src/desk/eventBus.ts`) with `actor?: string | null`, `createdAt?: string`, and `expiresAt?: string` (fallback `Date.now() + 10 * 60_000` if absent).
   - Maintain 100% `deskSlices.test.ts` parity between `tauriAdapter` and `previewAdapter`.
2. **Non-destructive `McpApprovalHost` + Status Bar pending badge (Q9=A):**
   - Lift pending MCP proposals + `minimized: boolean` state into a shared `McpApprovalProvider` (`src/mcpApprovalContext.tsx`) mounted inside the unlocked shell branch so `McpApprovalHost` and `McpWidget` share one live queue.
   - Rehydrate on mount (when unlocked) via `desk.listPendingMcpProposals()`.
   - Run a lightweight periodic expiry sweep (every 15s while `queue.length > 0`) dropping proposals past `expiresAt` so the pulsing badge never stays stale.
   - Clear `queue` and reset `minimized = false` immediately on `desk.subscribe("auth-updated", (p) => { if (p?.locked === true) ... })` and inside `lockDeskNow()` (`src/App.tsx:29-45`).
   - When a new `mcp-approval-requested` event arrives while `minimized === true`, **stay minimized**, enqueue it, and pulse the Status Bar badge (never steal focus from active typing).
   - Replace `ConfirmDialog` in `McpApprovalHost.tsx` with a dedicated **3-button portaled `role="dialog"` modal** (keeping `ConfirmDialog` untouched): shows **Tool Name** (monospace pill), **Caller** (`actor ?? "Shared"`), **Summary**, queue count (`1 of N`), and **Approve** / **Deny** / **Decide Later**. `Esc` and backdrop click call **Decide Later** (`setMinimized(true)`) without denying.
   - Inside `McpWidget` (`DeskStatusBar`), render a **sibling** pulsing amber `<button>` (`N pending approval`) next to the `Desk MCP` trigger button inside `McpWidget`'s fragment whenever `queue.length > 0` (never nested inside a `<button>`).
3. **Settings → Desk MCP upgrades (`src/settings/McpSection.tsx`):**
   - Add **Allow MCP Vault Read (Read-Only)** toggle card (`role="switch"`, default OFF) with plain-language helper text.
   - Add collapsible **MCP Activity & Audit Log** card showing 25-row paginated entries (**Load Older** via `beforeId`, **Refresh**, **Outcome** dropdown, **Actor** dropdown populated with `All`, `Shared` → `"__shared__"`, and `listMcpAuditActors()`), with explicit **loading**, **empty**, and **error** states.

---

## Slice 5 — High-Impact Daily-Driver Workspace Wins (Q6=A, Q10=A, Q11=A)

1. **Lyceum Tab & Split Persistence (`src/desk/roomUiState.ts`, `src/Writer.tsx`, `src/lyceum/lyceumWorkspace.ts`):**
   - Add `lyceumSessionByStorage: Record<string, { panes: Array<{ tabs: LyceumTabRef[]; activeKey: string | null }> }>` to `RoomUiState` matching `lyceumWorkspace.ts`'s existing `PaneState[]` model (max 3 panes, key is `"__drafts__"` or validated `vaultId`, and `LyceumTabRef` matches `DocRef`: `{ kind: "draft"; draftId: number } | { kind: "vault"; vaultId: string; relPath: string }`).
   - Cap to `<= 24` total tabs per storage key; validate on hydrate (rejecting non-positive `draftId`, empty/invalid `vaultId`, traversal/control chars in `relPath`, and forbidden prototype keys); silently drop deleted/missing notes on restore.
2. **Boards — Forgejo Ref on Simple Cards (`src/boards/BoardsRoom.tsx`):**
   - Move `ForgejoRefEditor` out of `openCard.card_type === "advanced"` so both Simple and Advanced cards link live Forgejo issues/PRs.
   - Key activity history / Diablo thread `useEffect` (`BoardsRoom.tsx:1060-1089`) on `panelId` plus relevant `openCard` change fields / a local card-edit revision counter (note: `BoardCard` has no `updated_at` field) instead of the entire `cards` array.
3. **Focus — Lift `activeTaskId` to `FocusTimerProvider` (`src/focus/focusTimer.tsx`, `src/FocusRoom.tsx`, `src/components/status-bar/FocusTimerWidget.tsx`, `src/Home.tsx`):**
   - Add `activeTaskRef: { kind: "focus_line"; id: number; title: string } | null` persisted inside `TIMER_STATE_KEY`, cleared on `reset()`, `stopAndLog()`, or when that Focus line is deleted/completed. Display the active task title in `FocusTimerWidget` and the Home Vigil card.
   - Remove the dead empty `if (deletedCount > 0) {}` block in `FocusRoom.tsx:604-605` and guard **Clear Completed** with `ConfirmDialog`.
4. **Home — Clickable Hermes Pulse & Cached Vault Review Scan (`src/Home.tsx`):**
   - Turn Hermes Pulse agent pills (`Home.tsx:813-820`) into interactive `<button>`s with live status dot opening `AgentDrawer` via `openAgentDrawer(undefined, { preferredAgentName: agent.name })`.
   - Cache Home's `reviewDate:` vault scan (60s TTL, invalidated on `"vault-changed"` or `"store-changed"` for `"lyceum"` / `"drafts"`, cleared inside `lockDeskNow()` / `"auth-updated"` `{ locked: true }`) so `loadDashboard` stops running an N+1 vault-read waterfall on every minor store change.
   - Deep-link Due Decision Reviews rows and add an "Open" action + optional clear on Scratchpad promotion toasts.
5. **Conclave — Shell-Level `ConclaveCouncil` Store & Inline Room Rename (`src/conclave/councilStore.tsx`, `src/conclave/ConclaveCouncil.tsx`, `src/ChatRoom.tsx`, `src/AgentDrawer.tsx`):**
   - Lift active Council run state (prompt, seats, lenses, live outputs, verdict, active `turnId`s, and last 10 completed runs — **memory-only**) into `CouncilStoreProvider` (`<React.StrictMode>`-safe external store, cleared + active turns cancelled immediately inside `lockDeskNow()` and on `"auth-updated"` `{ locked: true }`) with an explicit **Stop Run** button calling `cancelAgentTurn`.
   - Add inline **Rename Room** action in `ChatRoom.tsx` backed by `desk.renameRoom`.
   - Wire `?agent=<id>` and `?room=<id>` query param handling in `ChatRoom.tsx` (passing `?agent=<id>` from `AgentDrawer`'s "Conclave" button).
6. **Library — Configurable Library Agent Roles (`src/desk/roomUiState.ts`, `src/Reader.tsx`, `src/library/*`):**
   - Add `libraryStudyCoachAgentId: number | null` and `libraryResearchAgentId: number | null` (validated positive integers on hydrate) to `RoomUiState`.
   - Add pure resolver `resolveLibraryAgents(agents, roomUiState)`: saved ID if present in roster → case-insensitive `"raphael"` / `"luminous"` → first registered agent → `null`.
   - Replace hardcoded `"Raphael"` / `"Luminous"` labels across `Reader.tsx`, `libraryModel.ts`, `AdlerStudyRail.tsx`, `AthenaeumHall.tsx`, `ReadingCarrel.tsx`, `LocalBookViewer.tsx`, and `ExportDossierModal.tsx` with role-aware labels + compact role pickers in Library's study header.
7. **Calendar — Unify `"Diablo"` → `"Hermes"` User-Facing Copy & Persist View State (`src/Calendar.tsx`):**
   - Update user-facing button/toast strings (`"Ask Diablo"` → `"Ask Hermes"`, `"Queued for Diablo"` → `"Queued for Hermes Calendar"`, `"Synced ... with Diablo"` → `"Synced ... with Hermes"`) while preserving internal DB columns and MCP tool names.
   - Persist `calendarView` (`"month" | "week" | "day"`) in `RoomUiState`.

---

## Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

1. **Loopback / Mesh Auth & Fail-Closed Trust Policy:**
   - Desk MCP binds strictly to `127.0.0.1` (+ opted-in RFC 6598 CGNAT IP), enforcing strict `Host`/`Origin` validation, constant-time SHA-256 bearer auth, and `AppLockState::require_unlocked()?` on **every** MCP branch (including store-less `vault_*` and `get_proposal_status`) and Tauri IPC command.
   - `mcp_trust.json` uses atomic `0o600` temp + `sync_all` + `rename` and arch-aware `O_NOFOLLOW` (shared via `unix_o_nofollow_flag()`); any non-`NotFound` error fails closed to `ReadOnly` with `allow_vault_read = false`.
2. **Mounted Vault MCP Boundary (Q2=A, Q7=A):**
   - Off by default (`allow_vault_read: false`). When off, vault tools are omitted from `tools/list` and denied fail-closed **before** the `ToolClass::Read` early return.
   - Strictly read-only: zero vault create/write/rename/delete MCP tools exist.
   - `vault_list_mounted` omits OS `root_path`; `read_note_for_vault` and `search_files_for_vault` use `open_confined_regular_file_capped` (dirfd-anchored traversal + `O_NOFOLLOW | O_NONBLOCK` + `fstat` + `.take(MAX_FILE_BYTES + 1)` failing closed on overflow), 200-char query cap, 500-file / 32 MiB pre-read budget, sanitized generic errors, and `"untrusted_content": true` framing.
3. **Library, Outbox & External URL Boundary:**
   - MCP `add_book` / `update_book` reject `source_path`, allow only `source_kind` in `["manual", "url"]`, allowlist `status`, and validate `source_url` via `net_guard::validate_public_http_url` (public `http://`/`https://` only; zero userinfo, loopback, private LAN, RFC 6598 CGNAT, `0.0.0.0/8`, TEST-NET/reserved, link-local, metadata, or IPv4-mapped IPv6).
   - **All** book-returning MCP tools (`get_book`, `list_books`, `search_library`, `add_book`, `update_book`) strip `source_path`; **both** `get_book_adler_state` and `save_book_adler_study` strip `audiobook.source_path`; `list_offline_outbox` omits/redacts `gateway_origin` and caps/redacts `prompt` (200 chars) and `last_error` (240 chars).
4. **Log & Audit Redaction (Zero Prose/Secret Leaks):**
   - All **36** `finish_mutation` call sites + `finish_multi_mutation` + `guarded()` require explicit metadata-only `audit_summary_json: &str` — zero raw titles, descriptions, bodies, messages, tokens, or OS paths. Legacy rows are scrubbed and truncated on read by the Settings Audit Log Viewer IPC.
   - Per-agent tokens log `"Agent #<id>"`, external tokens log `"External: <label>"`, and legacy shared token displays as `"Shared"`.
5. **HITL Confirmation Integrity (Explicit Q9 UX Override):**
   - All 15 destructive deletes + `dispatch_diablo_calendar` remain `ToolClass::Confirm` (`Standard` only) with TOCTOU `McpGuard` rechecks and stale-outcome auditing.
   - **Deliberate Q9 UX override of rubric "Deny on dismiss":** pressing `Esc` or clicking the backdrop **minimizes** the dialog without denying *or* approving, leaving the proposal visibly queued in the pulsing `DeskStatusBar` badge until explicit user **Approve**/**Deny** click or fail-closed 10-min TTL expiry (`Expired`).
   - All in-memory caches (`CommandPalette` index, `CouncilStoreProvider`, `McpApprovalProvider`, Home vault review cache) clear immediately inside `lockDeskNow()` and on `desk.subscribe("auth-updated", (p) => { if (p?.locked === true) ... })`.

---

## Data & Persistence Boundary (`skills/database-standards/SKILL.md`)

1. **SQLite Migrations & Indexes (Schema v42):** Additive `CREATE INDEX IF NOT EXISTS` statements only (`idx_board_cards_board_id`, `idx_boards_group_id`, `idx_mcp_audit_log_outcome_id`), `user_version = 42`. Zero table rebuilds, zero `PRAGMA foreign_keys = OFF`, zero `UNIQUE` constraints on synced natural keys.
2. **Transaction & Outbox Hygiene:** `patch_board_card`, `patch_calendar_event`, `patch_draft`, `import_focus_legacy`, `copy_board`, and `duplicate_board` run inside `TransactionBehavior::Immediate` with transactional outbox enqueueing and parameterized SQL only. `HostState::with_store_read` separates reads from `notify_sync_write()`.
3. **Persisted `serde` `null`-vs-Missing Semantics:** `FieldPatch<T>` explicitly distinguishes omitted key (`Unchanged`), explicit JSON `null` (`Clear`), and value (`Set(T)`). `mcp_trust.json` uses `#[serde(default)]` for additive `allow_vault_read: false` and never `#[serde(deny_unknown_fields)]`.
4. **Query Bounds & Append-Only Audit Table:** Explicit row caps on all new reads (`list_mcp_audit_log`: `1..=100`, `search_board_cards`: `1..=100`, `list_calendar_events_range`: `1..=500`, `vault_list_files`: `<= 500`, `vault_search_files`: `<= 50`, `list_mastery_items`/`list_due_mastery_items`: MCP `1..=200`, `get_daily_brief` sections: `<= 100`, `list_room_seats`: `<= 64`, thread `limit`: `<= 500`). `record_mcp_audit` is strictly `INSERT`-only.
5. **Non-Negotiable `docs/store-verbs.md` Update:** Every new `Store` method added during implementation (`record_mcp_audit`, `list_mcp_audit_log`, `list_mcp_audit_actors`, `patch_board_card`, `search_board_cards`, `patch_calendar_event`, `list_calendar_events_range`, `patch_draft`, plus any helper verbs added) must be documented in `docs/store-verbs.md` in the same commit.

---

## UI Surface Contract (`skills/ui-ux-standards/SKILL.md`, `skills/ui-ux-best-practices/SKILL.md`)

All new UI controls reuse existing Tailwind v4 theme tokens and active Light/Dark + Faction Skin coats — zero new packages, zero `transition-all`, zero layout-property CSS transitions, zero `innerHTML` sinks:

1. **Portaled Modals (All 8 Fixed Modals + Dedicated 3-Button `McpApprovalHost`):** `createPortal(..., document.body)`, `role="dialog"`, `aria-modal="true"`, `max-h-[85vh] flex flex-col`, internal `overflow-y-auto` body, `useDismissLayer({ occludesWebview: true })`, visible `focus-visible:ring-2` controls, and focus return. `McpApprovalHost` renders Tool Name badge, Caller Actor badge (`actor ?? "Shared"`), Summary, queue count (`1 of N`), and **Approve** / **Deny** / **Decide Later** buttons.
2. **`DeskStatusBar` / `McpWidget` Pending Approval Pill:** Accessible `<button>` with amber dot and `N pending approval` label whenever `queue.length > 0`; click reopens `McpApprovalHost`.
3. **Settings → Desk MCP (`McpSection.tsx`):** **Allow MCP Vault Read (Read-Only)** `role="switch"` toggle (default OFF) + collapsible **MCP Activity & Audit Log** (25/page, **Load Older**, **Refresh**, **Outcome** & **Actor** filters including `Shared`, explicit **loading**, **empty**, and **error** states).
4. **Library Agent Role Pickers (`AdlerStudyRail.tsx` / `ReadingCarrel.tsx`):** Compact two-slot picker (**Study Coach**, **Research Assistant**) with empty-roster fallback.
5. **ChatRoom Inline Room Rename & `ConclaveCouncil`:** Inline rename input (`Enter` saves, `Esc` cancels); **Stop Run** button + **Recent Runs (up to 10)** switcher.

---

## Testing & Verification Plan

- **Rust (`cargo test --workspace`):**
  - `core`: schema v42 indexes; `record_mcp_audit`, `list_mcp_audit_log` (pagination, `"__shared__"`, outcome allowlist), `list_mcp_audit_actors`; `patch_board_card` tri-state + `move_board_card` co-assignee preservation; `search_board_cards` escaping/caps; `patch_calendar_event` `day` reschedule + preserve omitted; `patch_draft` `FieldPatch` + missing-id error; `set_focus_pinned_card` rejects deleted; `import_focus_legacy` `BEGIN IMMEDIATE` + sync outbox; `copy_board` outbox parity (`#146`, `#147`).
  - `src-tauri`: MCP `2025-03-26` + `2025-06-18` negotiation (`params.protocolVersion` + header); `initialize` `instructions`; `tools/list` annotations + trust-tier filtering + `allow_vault_read` gating; end-to-end dispatch tests for all new MCP tools (including `vault_*` symlink/TOCTOU/`O_NOFOLLOW`/scan-budget/sanitized-error tests, `add_book`/`update_book` public-only SSRF + `status` allowlist, `source_path` stripping, `merge_book_study` atomic merge + orphan check, `MasteryRating` mapping, `list_offline_outbox` redaction); **redacted-audit regression test** across every prose-bearing tool + `guarded()` + legacy row scrub; `"Agent #<id>"` attribution; `BoardsCalendarWrite` positive-allowlist `BulkCardPatch` + removed `set_board_card_assignee`/`place_board_card` denial tests; `ProposalEngine` `list_pending` + stale-audit tests; `HostState::with_store_read` does NOT trigger `sync_write_notify`; all 18 `Arc<VaultRegistry>` command state extractors verified; `vaults.rs` `MAX_SCAN_DIRS` (`#150`) & corrupt `vaults.json` recovery.
- **TypeScript / React (`bun run test`, `./node_modules/typescript/bin/tsc --noEmit`, `bun run build`):**
  - `src/desk/deskSlices.test.ts` parity for all new `SystemHost` methods.
  - Pure tests for `mcpApprovalQueue` (`actor`, minimize, expiry sweep), `resolveLibraryAgents`, `lyceumSessionByStorage` validation, `voxBell` decoded route sanitizer (`/` and `/themes`, blocking `..`/`//`/`\`), `CommandPalette` query-param handoff & deep-links, `Calendar` `?date=` link format, `CouncilStore`, and `src/mastery/`.
- **Hygiene & Security Gates:**
  - `node scripts/ui-slop-check.mjs --full-tree` → `0` hard violations.
  - `node scripts/db-hygiene-check.mjs --diff forgejo/main` → `0` hard violations.
  - `node scripts/pre-push-leak-check.mjs` → pass (before push).

---

## Out of Scope (Wave 4 Fence)

- Unified SQLite FTS5 cross-workspace search (`search_workspace` in Ctrl+K & MCP).
- Calendar drag-to-reschedule events & recurring Calendar events.
- E2EE SQLite sync for `LibraryAdlerStore` study metadata.
- Major monolith file decompositions (`BoardsRoom.tsx`, `FocusRoom.tsx`, `Calendar.tsx`, `ChatRoom.tsx`, `LocalBookViewer.tsx`, `Home.tsx`, `McpSection.tsx`) beyond minimal edits required by Wave 3.
- Write/delete MCP tools for Mounted Obsidian Vaults.
- Exposing Hermes agent creation, gateway API keys, or AppLock/Sync settings over MCP.
