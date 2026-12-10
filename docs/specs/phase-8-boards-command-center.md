# Phase 8: Dynamic Multi-Assignees, Hermes Kanban Live Mirror & Boards Command Center

## Context & Goal

Upgrade the Valdorian Desk **Boards** room and **Desk MCP** into a collaborative, agent-ready Kanban command center covering Passes 1–6:

1. **Dynamic Multi-Assignees (Passes 1 & 3):** Rebuild `board_cards` in SQLite `v36` to drop the legacy `CHECK (assignee IN ('default', 'frey', 'gabiru'))` constraint, add a synced `board_assignees` table for custom human/role assignees (`Me`, etc.), auto-populate live registered Hermes agents, and support up to 5 co-assignees per card (`assignees_json` mirrored to legacy `assignee = assignees[0]`) with stacked card chips, multi-select popover, toolbar assignee filter, and dynamic multi-assignee Swimlanes with swap-on-drag.
2. **Hermes Kanban Live Mirror & Agent Pulse (Pass 4, `#35`):** Add optional `external_source`, `external_key`, `agent_pulse` (`idle` | `running` | `blocked` | `needs_review` | `done`), `pulse_note`, and `pulse_updated_at` columns on `board_cards`, plus two atomic Desk MCP mirror verbs (`upsert_mirrored_card`, `sync_kanban_snapshot`) and live pulse indicators on card faces + board toolbar.
3. **Desk MCP Verb Suite Expansion (Passes 2, 3, 4):** Expose `list_assignees`, `list_assigned_cards`, `set_board_card_assignees`, `add_board_card_assignee`, `remove_board_card_assignee`, `upsert_mirrored_card`, `sync_kanban_snapshot`, `list_board_templates`, `create_board_with_columns`, and `add_board_card_with_details` on Desk MCP with strict bounds, redacted audit summaries in `mcp_audit_log`, and multi-ID `store-changed` emission.
4. **Boards Power-Ups (Pass 5, `#36`, `#37`, `#38`):** Interactive Markdown + clickable `- [ ]` / `- [x]` checklists in Card Preview (reusing existing `<Markdown onToggleCheckbox>` from `src/markdown.tsx`) with card-face `✓ 3/5` progress pills, atomic Priority Auto-Sync on drag when `sortAxis === "priority"`, and 1-click **Pin to Focus** (`desk.setFocusPinnedCard`) in Card Preview.
5. **Operator Ergonomics & Bug Polish (Pass 6, `#12`):** Non-clobbering live MCP refresh guard when `panelDirty`, 1-click **"Mirror from Hermes"** prompt handoff button with structural data-fencing, **"Ask Assigned Agent"** quick-launch using `openAgentDrawer(prompt, { preferredAgentName })`, **Column Focus Mode** (`#12`), and the **Group Drag Gap-Jitter Fix** in `src/BoardPane.tsx`.

---

## Fence

- **IS:** Passes 1–6 listed above across Rust `core` (`v36` migration, `SyncCodec`, `Store`), `sync-server` (`ALLOWED_ENTITY_TYPES` 15 entries), `src-tauri` (Tauri IPC + `mcp/tools.rs`), `DeskClient` / `previewAdapter`, `BoardsRoom.tsx`, `BoardPane.tsx`, `docs/store-verbs.md`, `AGENTS.md` (updating the stale 3-name assignee sentence), and TDD unit/integration tests.
- **IS NOT:** Lyceum/Library inline browser overhaul, Forgejo Issue/PR live polling (`#39`), Home dashboard widgets (`#87`–`#91`), Conclave modernization (`#143`), universal context menu lifting (parked per `AGENTS.md`), or Warhammer faction skins/paints (`#69`–`#73`, parked per `AGENTS.md`).

---

## Domain & Glossary Terms

- **Board Assignee:** An owner or collaborator assigned to a card — either an auto-populated registered Hermes agent or a user-created custom person/role persisted in SQLite (`board_assignees`) and synced via `SyncCodec`.
- **Mirrored Card:** A board card linked by `(external_source, external_key)` to a live external task (such as a Hermes Kanban cycle) carrying an optional `Agent Pulse` status and 1-line pulse note.
- **Agent Pulse:** A live operational state on a mirrored card (`idle`, `running`, `blocked`, `needs_review`, `done`) updated atomically over Desk MCP.

---

## Architecture & Technical Design

### 1. SQLite Schema Migration `v36` (`core/src/db/schema.rs`)

Add `migrate_v36` (`user_version = 36`):
1. Create `board_assignees` table with a **non-unique** slug lookup index (avoiding offline multi-peer sync `UNIQUE` wedges):
   ```sql
   CREATE TABLE IF NOT EXISTS board_assignees (
       id INTEGER PRIMARY KEY,
       slug TEXT NOT NULL,
       display_name TEXT NOT NULL,
       kind TEXT NOT NULL DEFAULT 'person',
       created_at TEXT NOT NULL,
       updated_at TEXT NOT NULL,
       sync_id TEXT,
       sync_hlc TEXT,
       deleted_at TEXT
   );
   CREATE UNIQUE INDEX IF NOT EXISTS idx_board_assignees_sync_id
       ON board_assignees(sync_id) WHERE sync_id IS NOT NULL;
   CREATE INDEX IF NOT EXISTS idx_board_assignees_slug
       ON board_assignees(LOWER(slug)) WHERE deleted_at IS NULL;
   ```
2. **Rebuild `board_cards` to drop the legacy `CHECK (assignee IN ('default', 'frey', 'gabiru'))` constraint from `migrate_v24`** (`core/src/db/schema.rs:1196`) while adding the 6 new columns atomically:
   - Execute `PRAGMA foreign_keys = OFF` before opening the rebuild transaction, and unconditionally restore `PRAGMA foreign_keys = ON` after the transaction (even on error paths) before returning `?`.
   - Inside a single transaction:
     - `CREATE TABLE board_cards_new (...)` preserving every existing column and constraint (`id INTEGER PRIMARY KEY`, `lane TEXT NOT NULL`, `title TEXT NOT NULL`, `position INTEGER NOT NULL`, `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`, `card_date TEXT`, `board_id INTEGER`, `column_id INTEGER`, `at_time TEXT`, `description TEXT`, `card_type TEXT NOT NULL DEFAULT 'simple'`, `completed_at TEXT`, `archived_at TEXT`, `diablo_marked_at TEXT`, `remind_minutes INTEGER`, `reminded_at TEXT`, `cadence TEXT CHECK (cadence IN ('day', 'week', 'month'))`, `assignee TEXT`, `priority INTEGER CHECK (priority IS NULL OR (priority >= 1 AND priority <= 99))`, `diablo_synced_at TEXT`, `sync_id TEXT`, `sync_hlc TEXT`, `deleted_at TEXT`) **without** the legacy `assignee` `CHECK`, plus:
       - `assignees_json TEXT`
       - `external_source TEXT`
       - `external_key TEXT`
       - `agent_pulse TEXT`
       - `pulse_note TEXT`
       - `pulse_updated_at TEXT`
     - Copy all rows from `board_cards` into `board_cards_new`, backfilling `assignees_json` as `CASE WHEN assignee IS NOT NULL AND TRIM(assignee) != '' THEN json_array(LOWER(TRIM(assignee))) ELSE NULL END` and normalizing `assignee` to `CASE WHEN assignee IS NOT NULL AND TRIM(assignee) != '' THEN LOWER(TRIM(assignee)) ELSE NULL END`.
     - `DROP TABLE board_cards; ALTER TABLE board_cards_new RENAME TO board_cards;`
     - Recreate all 4 existing indexes (`board_cards_column`, `board_cards_date`, `board_cards_lane`, and `idx_board_cards_sync_id`) and add **non-unique** lookup index `idx_board_cards_mirror_key` on `board_cards(board_id, external_source, external_key) WHERE external_source IS NOT NULL AND external_key IS NOT NULL AND deleted_at IS NULL`.
   - Restore `PRAGMA foreign_keys = ON` unconditionally and verify `PRAGMA foreign_key_check` returns 0 violations.

---

### 2. Canonical Normalization, `SyncCodec`, `SYNCED_TABLES`, & `sync-server` (`core/src/db/sync.rs`, `core/src/db/sync_codec.rs`, `sync-server/src/sync.rs`)

#### 2.1 Shared Normalization & Validation Helpers (`core/src/db/sync_codec.rs`)
- `pub const MAX_CARD_ASSIGNEES: usize = 5;`
- `pub const MAX_BOARD_ASSIGNEES: i64 = 100;`
- `pub fn normalize_assignee_key(raw: &str) -> Result<String, String>`:
  - Trims whitespace, rejects control chars (`c.is_control()`), maps runs of whitespace/punctuation to single `-`, keeps lowercase ASCII `[a-z0-9_-]`, strips leading/trailing `-`/`_`, and requires `1..=64` ASCII chars.
- `pub fn derive_assignee_slug(display_name: &str) -> Result<String, String>`:
  - Calls `normalize_assignee_key(display_name)`. If `display_name.trim()` is non-empty (`1..=64` non-control chars) yet contains no ASCII alphanumeric characters (e.g., non-Latin script like `"太郎"`), derives deterministic `"u-<first-8-hex-of-sha256(trimmed)>"` so international display names never fail.
- `pub fn normalize_assignees(raw: &[String]) -> Result<Vec<String>, String>`:
  - Normalizes every entry via `normalize_assignee_key`, deduplicates preserving order, and enforces `len <= MAX_CARD_ASSIGNEES (5)`.
- `pub fn normalize_agent_pulse(raw: Option<&str>) -> Result<Option<String>, String>`:
  - `None` or blank → `Ok(None)`; `"idle" | "running" | "blocked" | "needs_review" | "done"` (case-insensitive) → `Ok(Some(lower))`; anything else → `Err`.
- `pub fn normalize_mirror_fields(...)`:
  - `external_source`: `1..=40` chars, `[a-zA-Z0-9_-]`.
  - `external_key`: `1..=128` non-control chars, trimmed.
  - Rejects half-set mirror pairs (`external_source.is_some() != external_key.is_some()`).
  - `pulse_note`: trims, collapses `\r`/`\n` to single space, rejects any remaining `c.is_control()`, blank → `None`, max `240` `.chars().count()`.
  - `pulse_updated_at`: trims, blank → `None`, max `64` non-control chars.

#### 2.2 New Synced Entity #15 (`BoardAssignee`) & Extended `BoardCardPayload`
- Add `"board_assignees"` to `SYNCED_TABLES` (`core/src/db/sync.rs`, 15 tables).
- Add `EntityType::BoardAssignee` (`"board_assignee"`, `topo_tier = 1`, `EntityType::ALL: [EntityType; 15]`) in `core/src/db/sync_codec.rs`.
- Add `"board_assignee"` to `ALLOWED_ENTITY_TYPES` in `sync-server/src/sync.rs` (15 entries) + integration test in `sync-server/tests/integration.rs`.
- Add `BoardAssigneePayload { slug: String, display_name: String, kind: String, created_at: Option<String>, updated_at: Option<String> }` wired into `SyncCodec::encode_row`, `decode_payload`, `to_json_string`, `select_sync_meta`, `stamp_sync_meta`, `soft_delete_sync_meta`, `Store::backfill_entity_tx`, and `Store::apply_board_assignee`:
  - `apply_board_assignee` validates `slug` (`normalize_assignee_key`), `display_name` (`1..=64` non-control), `kind` (`"person" | "role"`), enforces `COUNT(*) WHERE deleted_at IS NULL < MAX_BOARD_ASSIGNEES` on **both** new inserts AND tombstone resurrections (`deleted_at IS NOT NULL → NULL`), applies LWW by `sync_hlc`, and clears `deleted_at = NULL` on resurrection (conflict-free because `idx_board_assignees_slug` is non-unique).
- Extend `BoardCardPayload` with optional `#[serde(default, skip_serializing_if = "Option::is_none")]` fields:
  - `assignees: Option<Vec<String>>`
  - `external_source: Option<String>`
  - `external_key: Option<String>`
  - `agent_pulse: Option<String>`
  - `pulse_note: Option<String>`
  - `pulse_updated_at: Option<String>`
- `SyncCodec::encode_row` for `EntityType::BoardCard`: decodes `assignees_json` (falling back to `assignee`) and emits `assignees: Some(vec)` when non-empty (`None` when empty, stored as `NULL` in `assignees_json`), plus the 5 mirror fields.
- `apply_board_card`: validates **all** remote fields fail-closed:
  - `assignees`: if `Some(list)`, validate via `normalize_assignees`; if `None` (older peer), validate legacy `assignee` via `normalize_assignee_key` (`Ok(Some(k))` → `vec![k]`, blank/`None` → `vec![]`). Mirror `assignee = list.first().cloned()`, `assignees_json = if list.is_empty() { None } else { Some(json) }`.
  - Validate `external_source`, `external_key`, `agent_pulse`, `pulse_note`, and `pulse_updated_at` via `normalize_mirror_fields` / `normalize_agent_pulse`.
  - Replace the stale `normalize_assignee` import in `core/src/db/sync.rs:16,1369`.

---

### 3. Rust `Store` Verbs (`core/src/db/boards.rs`, `core/src/db/cards.rs`, `core/src/db/mod.rs`, `docs/store-verbs.md`)

All new/updated methods use static parameterized SQL and opaque error mappers (`db_board_err` / `db_card_err`), and MUST be documented in `docs/store-verbs.md` (also updating `set_board_card_assignee`'s stale line at `docs/store-verbs.md:108`).

#### 3.1 Structs (`core/src/db/mod.rs`, `core/src/lib.rs`)
- `BoardAssignee { id: i64, slug: String, display_name: String, kind: String, created_at: String, updated_at: String }`
- `AssigneeOption { slug: String, display_name: String, kind: String, agent_id: Option<i64>, custom_id: Option<i64> }`
- `PriorityPatch`:
  ```rust
  #[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
  #[serde(tag = "mode", rename_all = "snake_case")]
  pub enum PriorityPatch {
      Keep,
      Clear,
      Set { value: i64 },
  }
  ```
- `PriorityShift { pub id: i64, pub priority: i64 }`
- `MirroredCardInput { external_key: String, column_name: String, title: String, description: Option<String>, assignees: Option<Vec<String>>, priority: Option<i64>, agent_pulse: Option<String>, pulse_note: Option<String> }`
- `SnapshotSyncResult { created: usize, updated: usize, archived: usize, board_id: i64, touched_card_ids: Vec<i64> }`
- Extend `BoardCard` with: `assignees: Vec<String>`, `external_source: Option<String>`, `external_key: Option<String>`, `agent_pulse: Option<String>`, `pulse_note: Option<String>`, `pulse_updated_at: Option<String>`.

#### 3.2 Assignee Roster Verbs (`core/src/db/boards.rs`)
- `Store::list_board_assignees(&self) -> Result<Vec<BoardAssignee>, String>` — returns up to `100` active custom assignees (`WHERE deleted_at IS NULL ORDER BY display_name COLLATE NOCASE, id LIMIT 100`).
- `Store::list_assignee_roster(&self) -> Result<Vec<AssigneeOption>, String>` — merges all active registered `agents` (`kind = "agent"`, `slug = derive_assignee_slug(agent.profile.filter(non-empty).unwrap_or(agent.name))`, `display_name = agent.name`, `agent_id = Some(agent.id)`) with active `board_assignees` (`kind = "person" | "role"`, `custom_id = Some(row.id)`), deduplicating by `LOWER(slug)` (registered agents first, then oldest `id` custom assignee).
- `Store::create_board_assignee(&self, display_name: &str, kind: Option<&str>) -> Result<BoardAssignee, String>` — enforces `COUNT(*) < 100`, validates `display_name` (`1..=64` non-control), derives `slug` via `derive_assignee_slug`, validates `kind` (`"person"` default or `"role"`), rejects if `slug` already exists in active `board_assignees` OR active `agents` (preventing hidden/shadowed custom assignees), inserts row, and calls `maybe_enqueue_sync_upsert("board_assignee", id)`.
- `Store::delete_board_assignee(&self, id: i64) -> Result<Vec<BoardAssignee>, String>` — uses `maybe_soft_delete_sync_row("board_assignees", "board_assignee", id)?` (hard-delete in Local-Only mode), idempotent on missing ID, returns updated list.
- Update `copy_board` / `CardSnapshot` (`core/src/db/boards.rs`, `core/src/db/mod.rs`) to copy `assignees_json` and keep all 5 mirror columns (`external_source`, `external_key`, `agent_pulse`, `pulse_note`, `pulse_updated_at`) `NULL` on copied cards.

#### 3.3 Multi-Assignee, Atomic Placement, & Query Verbs (`core/src/db/cards.rs`)
- Update `Store::set_board_card_assignee` AND `Store::place_board_card` to validate via `normalize_assignee_key` (lifting `"default" | "frey" | "gabiru"`), mirroring `assignees_json` and updating `core/src/db/mod.rs:1987-1991` unit test accordingly.
- Extend `Store::add_board_card_with_details(&self, board_id: i64, column_id: i64, title: &str, description: Option<&str>, priority: Option<i64>, assignees: Option<&[String]>) -> Result<BoardCard, String>` (updating `core/tests/phase7_store.rs` call sites to pass `None`) so top-of-column `+` composer creates cards with assignees atomically in one call.
- `Store::set_board_card_assignees(&self, id: i64, assignees: &[String]) -> Result<BoardCard, String>` — validates via `normalize_assignees`, stores `assignees_json` (`NULL` if empty) + `assignee = list.first().cloned()`, records `"assignee"` event in `board_card_events` as sorted comma-separated slugs (e.g., `"me, rimuru"` or `None`), and enqueues `maybe_enqueue_sync_upsert("board_card", id)`.
- `Store::add_board_card_assignee(&self, id: i64, assignee: &str) -> Result<BoardCard, String>` — idempotently appends one normalized assignee (failing if at max 5 and not already present), delegates to `set_board_card_assignees`.
- `Store::remove_board_card_assignee(&self, id: i64, assignee: &str) -> Result<BoardCard, String>` — idempotently removes one normalized assignee, delegates to `set_board_card_assignees`.
- `Store::place_board_card_with_assignees(&self, id: i64, column_id: i64, index: Option<i64>, assignees: &[String], priority: PriorityPatch, shifted_priorities: &[PriorityShift]) -> Result<BoardCard, String>`:
  - Rejects archived/deleted `id`, cross-board `column_id`, negative `index`, out-of-range `PriorityPatch::Set { value }` (`!(1..=99)`), or any `PriorityShift` targeting another board or out-of-range priority (`!(1..=99)`).
  - Runs in **one atomic SQLite transaction**: moves card, updates `assignees_json`/`assignee`, applies `priority`, applies all `shifted_priorities` (max 99 entries), and enqueues sync upserts for the card + all shifted cards.
- `Store::list_assigned_cards(&self, assignee: &str, board_id: Option<i64>, include_completed: bool) -> Result<Vec<BoardCard>, String>`:
  - Normalizes `assignee` via `normalize_assignee_key`. If `board_id` is `Some(bid)`, verifies board exists (`deleted_at IS NULL`).
  - Queries with static parameterized SQL using `json_valid(c.assignees_json) AND EXISTS (SELECT 1 FROM json_each(c.assignees_json) WHERE LOWER(value) = ?1)` OR `(c.assignees_json IS NULL AND LOWER(COALESCE(c.assignee, '')) = ?1)` **before** `ORDER BY COALESCE(c.priority, 999), c.updated_at DESC, c.id ASC LIMIT 200`.

#### 3.4 Hermes Kanban Live Mirror Verbs (`core/src/db/cards.rs`)
- `Store::upsert_mirrored_card(&self, board_id: i64, external_source: &str, input: &MirroredCardInput) -> Result<(BoardCard, bool), String>`:
  - Validates `board_id` exists (`deleted_at IS NULL`), `external_source`, `external_key`, `column_name` (`<= 60` chars), `title` (`1..=200` chars), `description` (`<= 10_000` chars; `Some("")` clears to `NULL`), `priority` (`1..=99` if `Some`), `assignees` (via `normalize_assignees`), `agent_pulse` (via `normalize_agent_pulse`), `pulse_note` (via `normalize_mirror_fields`; `Some("")` clears to `NULL`).
  - Resolves target column: case-insensitive exact match on `input.column_name` among active columns of `board_id`, else first column (error if 0 columns).
  - Looks up existing row by `(board_id, external_source, external_key) WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1`:
    - **If found:** restores `archived_at = NULL`, updates `column_id`, `lane`, `position` (if column changed or restored from archive, places at `position = 0` and shifts target column open cards `+1`), `title`, optional fields (`None` preserves existing value; `Some("")` clears `description`/`pulse_note`/`agent_pulse`; `Some(vec![])` clears `assignees`), `pulse_updated_at = now`, `updated_at = now`; does **not** mutate `completed_at` when `agent_pulse == "done"`; enqueues sync upserts.
    - **If not found:** inserts at `position = 0` (shifting target column open cards `+1`), stamps mirror fields + `pulse_updated_at = now`, enqueues sync upserts.
- `Store::sync_kanban_snapshot(&self, board_id: i64, external_source: &str, tasks: &[MirroredCardInput], archive_missing: bool) -> Result<SnapshotSyncResult, String>`:
  - Validates `board_id` exists (`deleted_at IS NULL`), `external_source`, `tasks.len() <= 50`, rejects duplicate `external_key`s in `tasks`, and rejects `tasks.is_empty() && archive_missing` (`"Refusing to archive all mirrored cards with an empty task list."`).
  - Runs the entire batch + optional `archive_missing` sweep inside **one atomic SQLite transaction**, shifting existing open cards **once per affected column** (`+K` where `K` counts `inserted + moved_into_column + restored_into_column` in that column — O(N+M), zero O(N×M) outbox amplification!).
  - When `archive_missing == true`, enforces a hard cap of `<= 50` cards archived per call (`"Refusing to archive more than 50 mirrored cards in one snapshot."`) and sets `archived_at = now` (**never** permanent delete) on any non-archived card (`archived_at IS NULL AND deleted_at IS NULL`) on `board_id` with matching `external_source` whose `external_key` is absent from `tasks`.
  - Returns `SnapshotSyncResult` including `touched_card_ids` (all created, updated, and archived card IDs) and enqueues sync upserts for all touched/shifted cards.

---

### 4. Tauri IPC & Desk MCP Exposure (`src-tauri/src/commands/boards.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/mcp/tools.rs`)

#### 4.1 Tauri IPC Commands (all via `state.with_store(...)`)
- `list_board_assignees() -> Result<Vec<BoardAssignee>, String>`
- `list_assignee_roster() -> Result<Vec<AssigneeOption>, String>`
- `create_board_assignee(display_name: String, kind: Option<String>) -> Result<BoardAssignee, String>`
- `delete_board_assignee(id: i64) -> Result<Vec<BoardAssignee>, String>`
- `set_board_card_assignees(id: i64, assignees: Vec<String>) -> Result<Vec<BoardCard>, String>`
- `add_board_card_assignee(id: i64, assignee: String) -> Result<Vec<BoardCard>, String>`
- `remove_board_card_assignee(id: i64, assignee: String) -> Result<Vec<BoardCard>, String>`
- `place_board_card_with_assignees(id: i64, column_id: i64, index: Option<i64>, assignees: Vec<String>, priority: PriorityPatch, shifted_priorities: Vec<PriorityShift>) -> Result<Vec<BoardCard>, String>`
- `list_assigned_cards(assignee: String, board_id: Option<i64>, include_completed: Option<bool>) -> Result<Vec<BoardCard>, String>`
- Update `add_board_card_with_details` IPC command to accept `assignees: Option<Vec<String>>` (defaulting to `None`).
- Register all 9 new commands in `src-tauri/src/lib.rs` `generate_handler!`.

#### 4.2 Desk MCP Tools (`src-tauri/src/mcp/tools.rs`)
Add `opt_bool(args, key)` helper, `finish_multi_mutation(store, tool, audit_summary_json, domain: "boards", kind: "board_card", ids: Vec<i64>, value)` (emitting `StoreChange { domain: "boards", action: tool, ids, updated_at }` and handling empty `ids` gracefully), and **redacted bounded audit summaries** (for `upsert_mirrored_card`, `sync_kanban_snapshot`, and `add_board_card_with_details`: log only `{ board_id, external_source, external_key, task_count, archive_missing, card_id }` — NEVER raw `description`, `title`, or `pulse_note` prose in `mcp_audit_log`!).
- **Read (`ToolClass::Read`):**
  - `list_assignees` → `store.list_assignee_roster()`
  - `list_assigned_cards(assignee, board_id?, include_completed?)` (`include_completed` defaults `false`)
  - `list_board_templates` → `store.list_board_templates()`
- **Direct Write (`ToolClass::Write`):**
  - Update `set_board_card_assignee` & `place_board_card` descriptions to document dynamic assignee slugs.
  - `set_board_card_assignees(id, assignees: string[])`
  - `add_board_card_assignee(id, assignee: string)`
  - `remove_board_card_assignee(id, assignee: string)`
  - `create_board_with_columns(name, group_id?, columns: string[])` (`columns` required, `[]` allowed for blank board)
  - `add_board_card_with_details(board_id, column_id, title, description?, priority?, assignees?)`
  - `upsert_mirrored_card(board_id, external_source, external_key, column_name, title, description?, assignees?, priority?, agent_pulse?, pulse_note?)` (flat top-level JSON args) → returns JSON `{"card": BoardCard, "created": bool}` and emits `StoreChange { domain: "boards", action: "upsert_mirrored_card", ids: vec![card.id], updated_at }`.
  - `sync_kanban_snapshot(board_id, external_source, tasks: [{ external_key, column_name, title, description?, assignees?, priority?, agent_pulse?, pulse_note? }], archive_missing?)` → returns JSON `SnapshotSyncResult` and emits `StoreChange { domain: "boards", action: "sync_kanban_snapshot", ids: result.touched_card_ids, updated_at }`.

---

### 5. Glass `DeskClient`, `previewAdapter`, & Boards UI (`src/desk/`, `src/boards/`, `src/BoardPane.tsx`)

#### 5.1 `DeskClient` & `previewAdapter` (`src/desk/{types,client,index,tauriAdapter,previewAdapter}.ts`)
- Update `BoardCard` in `src/desk/types.ts` with `assignee: string | null`, `assignees: string[]`, `external_source: string | null`, `external_key: string | null`, `agent_pulse: "idle" | "running" | "blocked" | "needs_review" | "done" | null`, `pulse_note: string | null`, `pulse_updated_at: string | null` (and update all existing `BoardCard` test fixtures across `src/`).
- Add `BoardAssignee`, `AssigneeOption`, `PriorityPatch`, `PriorityShift` types and wire all 9 new methods + updated `addBoardCardWithDetails(..., assignees?)` into `client.ts`, `index.ts`, `tauriAdapter.ts`, and `previewAdapter.ts`.

#### 5.2 Multi-Assignee Popover, Filter, Swimlanes & "Ask Assigned Agent" (`src/boards/AssigneePicker.tsx`, `src/boards/BoardsRoom.tsx`)
- Create `src/boards/AssigneePicker.tsx`:
  - Multi-select popover registered with `useDismissLayer` (`Esc` closes popover without closing Card Inspector), showing **Agents** (Bot icon) and **People & Roles** (User icon + delete button for custom entries), plus inline **`+ Add person / role`** input calling `desk.createBoardAssignee(name, "person")`.
  - Used in both the Card Inspector and the top-of-column `+` inline composer (passed directly into `desk.addBoardCardWithDetails`).
- **Toolbar Assignee Filter:** Add optional `assignee?: string` to `BoardFilter` (`undefined` = All, `"__unassigned__"` = Unassigned, else normalized slug) integrated into `cardMatches`.
- **Card-face & Preview Chips:** Render `display_name` from `roster` (fallback to slug), up to 2 pills + `+N` overflow badge on card faces, and update Card Preview metadata strip (`BoardsRoom.tsx:2102-2104`) to render all `openCard.assignees`.
- **Dynamic Multi-Assignee Swimlanes:**
  - Build swimlanes from `roster` + any assignee keys on `activeCards` (+ Unassigned). Keep `AGENTS.md`'s rule hiding empty swimlanes at rest, and reveal empty `roster` swimlanes as drop targets only while dragging a card (`draggingCardId !== null`).
  - Encode `card:${card.id}:${swim.id}` in `dataTransfer` (parsing legacy `${card.id}` as fallback) so `onDrop` knows source swimlane `A`: dragging `A → B` swaps `A` for `B` (dragging from Unassigned `""` → `B` adds `B`; no-op if `A === B`; avoids duplicate if `B` already present); dropping on Unassigned clears `assignees = []`.
- **"Ask Assigned Agent" Quick-Launch (Data-Fenced):**
  - Pure helper `buildCardAgentPrompt(card, boardName, columnName)` serializes untrusted card fields (`title`, truncated `description <= 1500`, `pulse_note <= 240`, `boardName`, `columnName`) as JSON with `<` / `>` escaped as `\u003c` / `\u003e` inside `<untrusted_desk_context>...</untrusted_desk_context>` with an inert-data preamble.
  - When 1+ co-assignees match a registered agent (`kind === "agent"`), show an **"Ask <Agent>"** button (or `useDismissLayer`-guarded dropdown for 2+ agents) in Card Preview calling `openAgentDrawer(prompt, { preferredAgentName: agent.display_name })`; when 0 co-assignees match a registered agent, keep the existing `"Send to Hermes"` footer button and route it through `buildCardAgentPrompt` as well.

#### 5.3 Live Mirror Pulse, Non-Clobbering Refresh, & "Mirror from Hermes" Handoff
- **Card-face Agent Pulse:** Render semantic status badge (`Running`, `Blocked`, `Needs Review`, `Done`, `Idle`) + truncated 1-line `pulse_note` when `card.agent_pulse` is set.
- **Board Toolbar Live Mirror Badge & Handoff Button:**
  - When any active card on the board has `pulse_updated_at`, show `"Live Mirror · updated <relative>"` (pure formatter `formatRelativeAgo(iso, nowMs)` in `src/boards/boardModel.ts`).
  - **"Mirror from Hermes"** button opens Agent Drawer (`openAgentDrawer(buildHermesMirrorPrompt(board, columns))`) with a companion Copy-Prompt icon button; `buildHermesMirrorPrompt(board: { id: number; name: string }, columns: readonly { name: string }[])` wraps `board.name` and `columns` in `<untrusted_desk_context>` JSON (`<` / `>` escaped as `\u003c` / `\u003e`) with the inert-data preamble.
- **Non-Clobbering Live Refresh (`BoardsRoom.tsx:259-266`):**
  - Pass `dirty: false` to `usePublishScope` in `BoardsRoom.tsx` so `DeskScopeProvider` does not render a duplicate shell banner, and guard the `openCard` draft-sync `useEffect` so when `inspectorMode === "edit" && panelDirty`, background `store-changed` updates to `openCard` do **not** overwrite `editTitle` / `noteDraft`; instead set `externalUpdatePending = true` and render a single in-inspector `"Updated externally — Reload"` bar. If `openCard` is permanently deleted while open (`panelId !== null && !openCard`), emit a toast `"This card was removed externally."` and clear `panelId` (external archival keeps `openCard` in `archived` and surfaces `panelArchived`).

#### 5.4 Interactive Checklists (`#36`), Priority Drag-Sync (`#37`), Pin to Focus (`#38`), Column Focus Mode (`#12`), & Group Drag Gap Fix
- **Markdown & Interactive Checklists (`#36`):**
  - Render Card Preview description via existing **`<Markdown source={openCard.description} onToggleCheckbox={handleToggleChecklist} />`** (`src/markdown.tsx:390-406,539-548`).
  - Pure helpers in `src/boards/boardModel.ts` (using `parseMarkdownBlocks` from `src/markdown/parser.ts` so line indices match 100%):
    - `countMarkdownChecklists(md: string): { done: number; total: number }`
    - `toggleMarkdownCheckboxAtLine(md: string, lineIndex: number, checked: boolean): string`
  - Guard checkbox clicks with a serialized `checkboxBusyRef` queue (preventing rapid-click lost writes) and guard `BoardsRoom.tsx:2139` `onDoubleClick` with `if (event.target instanceof HTMLInputElement) return;` so rapid checkbox clicks never trigger Edit mode. Show compact `✓ 3/5` pill on card faces when `total > 0`.
- **Priority Drag-Sync (`#37`):**
  - Pure helper `computeDroppedPriority(orderedWithoutDragged: readonly BoardCard[], dropIndex: number | null, sortAxis: BoardSort, sortDirection: "asc" | "desc", draggedPriority: number | null): { priority: PriorityPatch; shifted: PriorityShift[] } | null` in `src/boards/boardModel.ts`:
    - Returns `null` when dropping on column background (`dropIndex === null`), under non-priority sort axes (`sortAxis !== "priority"`), or into an unprioritized tail when `draggedPriority === null` (if `draggedPriority !== null` and dropped into an unprioritized tail, returns `{ priority: { mode: "clear" }, shifted: [] }` so it stays where dropped!).
    - Handles both `asc` and `desc`, dropping at index `0` above `#1`/`#5`, midpoint when gap >= 2, and atomic neighbor shifting within `1..=99` passed directly into `placeBoardCardWithAssignees`.
- **One-Click "Pin to Focus" (`#38`):**
  - Button in Card Preview header (hidden when `panelArchived` is true) calling `desk.setFocusPinnedCard(openCard.id)` + `pushToast("Pinned to Focus.", "success")` via existing `useDeskToast`.
- **Column Focus Mode (`#12`):**
  - Toggle button (`aria-pressed={focusedColumnId === column.id}`) on each column header; dims all other columns (including collapsed columns and `+ Add column` ghost card) with `opacity-45 hover:opacity-85 transition-opacity`, clearing on board switch.
- **Group Drag Gap-Jitter Fix (`src/BoardPane.tsx`):**
  - Extract pure helper `findNearestGroupDropTarget(rects: readonly { id: number; top: number; height: number }[], clientY: number, draggingGroupId: number, maxGapPx?: number): { targetGroupId: number; position: "before" | "after" } | null` (default `maxGapPx = 32`) used as fallback in `readGroupDrop` when `elementsFromPoint` hits the vertical gap between groups (unit tested in `boardModel.test.ts` or `BoardPane` test).

---

## Trust & Privacy Boundary

Per `.agents/skills/security-standards/SKILL.md`:
- **IPC Lock Enforcement:** All 9 new Tauri commands delegate through `state.with_store(...)` (`src-tauri/src/lib.rs:129-137`, enforcing `app_lock.require_unlocked()?`).
- **Desk MCP Bounds, Redacted Audit, & Non-Destructive Mirror:** Authenticated Desk MCP enforces strict bounds (`tasks.len() <= 50`, `title <= 200`, `description <= 10_000`, `pulse_note <= 240`, `assignees <= 5`, `external_source <= 40`, `external_key <= 128`, rejecting `tasks.is_empty() && archive_missing`), archives only (never permanent delete), and logs redacted bounded summaries (never raw prose) to `mcp_audit_log`.
- **Indirect Prompt Injection Guard:** `"Ask Assigned Agent"` and `"Mirror from Hermes"` wrap untrusted board/card text in JSON inside `<untrusted_desk_context>` delimiters with strict length caps and an explicit inert-data preamble.
- **SQLi & Query Bounds:** Static parameterized SQL (`rusqlite::params!`), `json_valid(assignees_json)` guard before `json_each`, `LIMIT 100` on `list_board_assignees`, `LIMIT 200` on `list_assigned_cards`, `MAX_BOARD_ASSIGNEES = 100` enforced on both local and remote sync apply, opaque `db_board_err` / `db_card_err`.
- **XSS / Markdown Safety:** Reuses `<Markdown>` + `src/markdown/parser.ts` (zero `dangerouslySetInnerHTML`, zero `<img>`, `normalizeSafeHttpUrl`).
- **Docs Hygiene:** Update stale 3-name assignee sentence in `AGENTS.md` and `docs/store-verbs.md`.

---

## UI Surface Contract

Per `.agents/skills/ui-ux-standards/SKILL.md`:
- **Semantic Tokens Only:** All badges, pulse dots, assignee chips, and dim states use semantic Tailwind/CSS tokens (`bg-card`, `border-border`, `text-foreground`, `text-muted-foreground`, `bg-accent`, `rounded-[var(--desk-radius)]`).
- **Accessibility & Keyboard Hygiene:**
  - `AssigneePicker` and multi-agent dropdown register with `useDismissLayer` (`Esc` closes without dismissing Card Inspector) and use `aria-hidden="true"` on decorative icons.
  - Card Preview interactive checkboxes use `<Markdown>`'s native `<input type="checkbox">` and never trigger Edit mode.
  - Column Focus Mode button uses `aria-pressed` and `aria-label`.

---

## Verification & Testing Plan

1. **Rust `core` (`cargo test --manifest-path core/Cargo.toml`):**
   - `v36` migration on fresh and pre-v36 DBs (dropping `board_cards.assignee` `CHECK`, preserving FKs via `PRAGMA foreign_key_check`, backfilling `assignees_json`).
   - `board_assignees` CRUD (100 cap, agent-collision rejection, non-ASCII slug derivation, Local-Only + Sync delete) and `list_assignee_roster` dedup.
   - Multi-assignee verbs (`set/add/remove_board_card_assignee`, max-5 cap, `list_assigned_cards` with `json_each` + `LIMIT 200`, `place_board_card_with_assignees` with `PriorityPatch` + atomic `PriorityShift`, `copy_board` copying `assignees_json` & clearing mirror fields).
   - Mirror verbs (`upsert_mirrored_card` idempotency + archived-card restore + column fallback, `sync_kanban_snapshot` 50-task cap + empty-batch `archive_missing` rejection + single-tx O(N+M) positioning).
   - `SyncCodec` round-trip (`BoardAssignee` upsert/tombstone/resurrection/cap + extended `BoardCardPayload` validation & older-peer fallback).
2. **Rust `sync-server` (`cargo test --manifest-path sync-server/Cargo.toml`):**
   - `"board_assignee"` accepted by `ALLOWED_ENTITY_TYPES` in push/pull integration test.
3. **Rust `src-tauri` (`cargo test --manifest-path src-tauri/Cargo.toml --lib -- --skip dry_run_local_capabilities`):**
   - MCP tool dispatch tests for `list_assignees`, `list_assigned_cards`, `add/remove_board_card_assignee`, `upsert_mirrored_card`, and `sync_kanban_snapshot` (51-task rejection, empty-batch `archive_missing` rejection, redacted audit log verification).
4. **Frontend (`bun test` + `bun run build`):**
   - `src/boards/boardModel.test.ts`: `countMarkdownChecklists`, `toggleMarkdownCheckboxAtLine`, `computeDroppedPriority` (`asc`/`desc`/tail/saturation), `buildCardAgentPrompt` & `buildHermesMirrorPrompt` data-fencing, `formatRelativeAgo`, `findNearestGroupDropTarget`, and assignee filter matching.
   - `src/desk/previewAdapter.phase8.test.ts`: all new `DeskClient` assignee + roster + placement methods.
   - Zero TypeScript errors (`bun run build`), zero `any` / `as` / `!` / `@ts-*`.
5. **Leak & Hygiene Gate:**
   - `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` → `0 findings`.
   - `docs/store-verbs.md` and `AGENTS.md` updated.
