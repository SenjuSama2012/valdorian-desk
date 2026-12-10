# Phase 7: Daily-Driver Polish & Boards/Focus/Hermes Batch 1

## Context & Goal

Bundle eight concrete daily-driver improvements and bugfixes from the user's Valdorian Desk boards (plus one CI supply-chain lockfile fix) into a single cohesive, prioritized release (`v0.4.0` candidate):

1. **Boards `#163` — Board Column Templates + Custom Template Creator** (SQLite `v35` + `SyncCodec` + `sync-server` allowlist)
2. **Boards `#31` — Move "Add Card" to Top of Column** (`+` header button → inline Title / Description / Priority / Card Template composer)
3. **Boards `#103` — Card Preview Column Navigation Edit-Mode Guard** (harden existing `←`/`→` buttons in `BoardsRoom.tsx` against unsaved `panelDirty` edits)
4. **Boards `#166` — Horizontal Scrollbar Padding & Column Scroll Containment** (keep column bottoms clear of the horizontal scrollbar)
5. **Boards `#85` — Fix Group Dragging** (`Store::move_board_group` + pointer-based group reordering in `BoardPane.tsx`)
6. **Boards `#168` — Fix WebKitGTK Column Rename-on-`Enter` Crash (Forgejo `#23`)** (disable `draggable` while editing + explicit blur + rAF guard + pure commit helper)
7. **Focus `#108` — Wider Full-Bleed Vigil Studio Layout** (3-column balanced `max-w-[1600px]` desktop grid)
8. **Hermes `#170` (Bullet #6) — Re-Verify Cached Profile Slug on Chat `404`** (single non-looping 4s probe on `profile_unknown` with explicit outcomes for all HTTP statuses)
9. **CI Hygiene** — `cargo update -p sha2@0.11.2 --manifest-path src-tauri/Cargo.toml` to replace yanked `sha2 0.11.2` so `cargo-deny` passes cleanly.

*(Note: Settings `#104` — Nav Pane for Settings Sub-Categories — was verified already shipped in `src/SettingsRoom.tsx` and is excluded from implementation scope.)*

---

## Fence

- **IS:** The 8 active Batch 1 features/bugfixes listed above + the `src-tauri` `sha2@0.11.2` lockfile update, with full Rust `core` + `sync-server` + `src-tauri` + `DeskClient` (`src/desk/client.ts`) + `previewAdapter` + React/TypeScript + TDD test coverage.
- **IS NOT:** Lyceum/Library inline browser overhaul, Focus mini progress ring / marquee / timeline / Pomodoro auto-cycling (`#107`, `#109`–`#111`), Home dashboard widgets (`#87`–`#91`), Conclave modernization (`#143`), universal context menu lifting (parked per `AGENTS.md`), or Warhammer faction skins/paints (`#69`–`#73`, parked per `AGENTS.md`).

---

## Domain & Glossary Terms

- **Board Template:** A named, ordered list of column titles used to seed a new board in one click (either a built-in preset or a user-created template persisted in SQLite and synced via `SyncCodec`).
- **Vigil Studio:** The full-bleed 3-column desktop Focus room layout (`max-w-[1600px]`, `xl:grid-cols-12`) balancing Daily Vigil Sheet & Notes, Vigil Timer Studio & Pinned Board Queue, and System Media & Ambient Audio Deck.

---

## Architecture & Technical Design

### 1. Board Column Templates + Custom Template Creator (`#163`)

#### 1.1 Built-In Presets (`src/boards/boardTemplates.ts`)
Define `BUILT_IN_BOARD_TEMPLATES`:
1. `default` — **Default**: `["Today", "Week", "Routines"]` *(matches existing `seed_columns` in `core/src/db/schema.rs`)*
2. `classic-kanban` — **Classic Kanban**: `["Backlog", "In Progress", "Done"]`
3. `boards-room` — **Boards Room**: `["Raw Ideas", "Exploring", "Promising", "Parked", "Done"]`
4. `hermes-kanban` — **Hermes Kanban**: `["Inbox", "Queued", "Agent Running", "Needs Review", "Done"]`
5. `blank` — **Blank**: `[]` *(creates a board with 0 columns; `BoardsRoom.tsx` renders an `"Add first column"` CTA and guards `sheet[0]` in `runPalette` `"action-create"`; `Store::delete_column` keeps its existing `"A board keeps at least one column."` rule on non-empty boards)*
6. `sprint` — **Sprint**: `["To Do", "Doing", "Review", "Blocked", "Done"]`
7. `bug-triage` — **Bug Triage**: `["Reported", "Reproduced", "Fixing", "Verified", "Closed"]`
8. `content-pipeline` — **Content Pipeline**: `["Ideas", "Outline", "Drafting", "Editing", "Published"]`

#### 1.2 SQLite Schema Migration `v35` (`core/src/db/schema.rs`)
Add migration `v35` (`user_version = 35`):
```sql
CREATE TABLE IF NOT EXISTS board_templates (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    columns_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    sync_id TEXT,
    sync_hlc TEXT,
    deleted_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_board_templates_sync_id
    ON board_templates(sync_id) WHERE sync_id IS NOT NULL;
```

#### 1.3 `SyncCodec`, `SYNCED_TABLES`, & `sync-server` (`core/src/db/sync.rs`, `core/src/db/sync_codec.rs`, `sync-server/src/sync.rs`)
- Add `"board_templates"` to `SYNCED_TABLES` in `core/src/db/sync.rs` (14 synced tables total).
- Add `EntityType::BoardTemplate` (`"board_template"`, `topo_tier = 1` matching all existing root entities `1..=5`, table `"board_templates"`) and expand `EntityType::ALL` to `[EntityType; 14]` in `core/src/db/sync_codec.rs`.
- Add `"board_template"` to `ALLOWED_ENTITY_TYPES` in `sync-server/src/sync.rs` (14 entries) so `sync-server` accepts `board_template` deltas cleanly instead of returning `400 Bad Request`.
- Add `BoardTemplatePayload`:
  ```rust
  #[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
  pub struct BoardTemplatePayload {
      pub name: String,
      pub columns: Vec<String>,
      #[serde(default, skip_serializing_if = "Option::is_none")]
      pub created_at: Option<String>,
      #[serde(default, skip_serializing_if = "Option::is_none")]
      pub updated_at: Option<String>,
  }
  ```
- Shared validation helper `normalize_template_input(name: &str, columns: &[String]) -> Result<(String, Vec<String>), String>`:
  - Trims `name`; requires `1..=80` Unicode scalar values (`.chars().count()`).
  - Requires `columns.len() <= 20`.
  - Trims each column title; requires `1..=60` `.chars().count()` (rejects blank titles).
  - Rejects duplicate column titles case-insensitively (`to_lowercase()`).
- Implement `SyncCodec::encode_row` (plus `select_sync_meta`, `stamp_sync_meta`, `soft_delete_sync_meta`, `decode_payload`, `to_json_string` in `core/src/db/sync_codec.rs`) and `apply_board_template` in `core/src/db/sync.rs`:
  - `apply_board_template` validates incoming `BoardTemplatePayload` via `normalize_template_input`, applies LWW by `sync_hlc`, clears `deleted_at = NULL` on a newer upsert after a tombstone (resurrection), and sets `deleted_at` on tombstone.
- Ensure `Store::backfill_sync_ids` / `Store::backfill_entity_tx` covers `EntityType::BoardTemplate`.

#### 1.4 Rust Store Verbs (`core/src/db/boards.rs`, `core/src/db/mod.rs`, `docs/store-verbs.md`)
- Add opaque error mapper `fn db_board_err(_err: rusqlite::Error) -> String { "Board database operation failed.".to_string() }` in `core/src/db/boards.rs` and use it for all new board/template/group Store methods (never returning raw `rusqlite::Error`).
- Add `BoardTemplate` struct (`id: i64`, `name: String`, `columns: Vec<String>`, `created_at: String`, `updated_at: String`) in `core/src/db/mod.rs`.
- Add 4 new Store methods (and document all 4 + `move_board_group` + `add_board_card_with_details` in `docs/store-verbs.md` in the same change):
  - `Store::list_board_templates(&self) -> Result<Vec<BoardTemplate>, String>` — returns up to `100` non-deleted custom templates (`WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE, id LIMIT 100`).
  - `Store::create_board_template(&self, name: &str, columns: &[String]) -> Result<BoardTemplate, String>` — enforces max `100` active custom templates (`COUNT(*) WHERE deleted_at IS NULL < 100`), validates via `normalize_template_input`, serializes `columns` as JSON, inserts row, calls `maybe_enqueue_sync_upsert("board_template", id)`.
  - `Store::delete_board_template(&self, id: i64) -> Result<Vec<BoardTemplate>, String>` — calls `self.maybe_soft_delete_sync_row("board_templates", "board_template", id)?`; if `Ok(false)` (Local-Only mode), runs `DELETE FROM board_templates WHERE id = ?1`. Idempotent if `id` is missing or already deleted; returns `self.list_board_templates()`.
  - `Store::create_board_with_columns(&self, name: &str, group_id: Option<i64>, columns: &[String]) -> Result<Board, String>` — trims and validates board `name` (`1..=120` `.chars().count()`), validates `columns` (`0..=20` items, each `1..=60` `.chars().count()`, rejecting blank or case-insensitive duplicate column titles), resolves `group_id` (if `Some(gid)`, verifies `board_groups` row exists with `deleted_at IS NULL`; if `None`, resolves default group), atomically inserts the board and seeds `columns` at `position = 0..columns.len()`, and enqueues `maybe_enqueue_sync_upsert` for the board and each created column. Existing `create_board` / `create_board_in` remain intact for backwards compatibility.

#### 1.5 Tauri IPC, `HostState`, `DeskClient`, `previewAdapter`
- `src-tauri/src/commands/boards.rs` (all delegating through `state.with_store(...)`, which enforces `app_lock.require_unlocked()?` in `src-tauri/src/lib.rs:129-137`):
  - `list_board_templates() -> Result<Vec<BoardTemplate>, String>`
  - `create_board_template(name: String, columns: Vec<String>) -> Result<BoardTemplate, String>`
  - `delete_board_template(id: i64) -> Result<Vec<BoardTemplate>, String>`
  - `create_board_with_columns(name: String, group_id: Option<i64>, columns: Vec<String>) -> Result<Board, String>`
- Wire all 4 into `src-tauri/src/lib.rs` `generate_handler!`, `src/desk/types.ts` (defining `export interface BoardTemplate { id: number; name: string; columns: string[]; created_at: string; updated_at: string }`), `src/desk/client.ts` (re-exported by `src/desk/index.ts`), `src/desk/tauriAdapter.ts`, and `src/desk/previewAdapter.ts`.

#### 1.6 UI Flow (`src/BoardPane.tsx` + `src/boards/BoardTemplateModal.tsx`)
- Clicking **New board** (either the `+` icon on a group header or the `+ New board` button at `src/BoardPane.tsx:554`) opens `BoardTemplateModal` (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `Esc` closes, returns focus to trigger):
  - **Board Name** input (`autoFocus`, defaults to `"New Board"`, `Enter` submits directly — no redundant inline `beginEdit` rename after creation).
  - **Group** selector (pre-selected to the clicked group, or `"General"` / first group when opened from the `BoardPane` top `+ New board` button).
  - **Template** picker showing **Built-in** presets (`Default` pre-selected) + **Custom** templates with column preview pills.
  - **"Manage / Create Template"** section inside the same modal: enter template name, add/remove/reorder column titles (up/down buttons, max 20 columns), save to SQLite, or delete existing custom templates.

---

### 2. Move "Add Card" to Top of Column (`#31`)

- **Rust Store (`core/src/db/cards.rs`, `docs/store-verbs.md`):**
  - Add `Store::add_board_card_with_details(&self, board_id: i64, column_id: i64, title: &str, description: Option<&str>, priority: Option<i64>) -> Result<BoardCard, String>`:
    - Trims `title` (`1..=200` `.chars().count()`, non-empty).
    - Trims `description` (blank becomes `None`; max `10_000` `.chars().count()`).
    - Validates `priority` (`Some(p)` must be `1..=99`).
    - Verifies `column.board_id == board_id` and `deleted_at IS NULL`.
    - Inside a single SQLite transaction: shifts `position = position + 1` for all existing non-deleted, non-archived cards (`archived_at IS NULL AND deleted_at IS NULL`) in `column_id`, inserts the new card at `position = 0` (`card_type = 'simple'`), and calls `maybe_enqueue_sync_upsert("board_card", card_id)` for **the new card AND every shifted card** (preventing peer-device position drift).
    - Uses opaque `db_card_err` on all SQL errors.
- **Tauri IPC / `DeskClient` / `previewAdapter`:**
  - Wire `add_board_card_with_details(board_id, column_id, title, description, priority) -> Result<Vec<BoardCard>, String>` (matching `add_board_card`'s `Vec<BoardCard>` return convention in `src-tauri/src/commands/boards.rs:128-138` and `src/desk/client.ts:89`), delegating through `state.with_store(...)`.
- **Sort Tie-Breaker (`src/boards/boardModel.ts`):**
  - Update `sortBoardCards` (`priority` axis) to break equal-priority (including both-null priority) ties by `left.position - right.position` before `left.title.localeCompare(right.title)`, so a newly inserted `position = 0` card immediately renders at the top of its priority tier directly under the top composer.
- **UI (`src/boards/BoardsRoom.tsx`):**
  - Remove the bottom `"Add a card"` `<form>` (`BoardsRoom.tsx:1686-1728`) from every column.
  - In each column header, directly next to the Trash (delete column) icon button, render a compact `+` icon button (`aria-label={`Add card to ${column.name}`}`, `aria-expanded={addingComposerKey === composerKey}`), respecting `showAdd = isAll || swim.id === ""` in Swimlanes mode.
  - Key the active inline composer by `composerKey = `${swim.id}:${column.id}`` so at most one composer is open across all columns and swimlanes.
  - Clicking `+` expands an inline Simple Card composer at the **top** of that column:
    - **Title** (`<input>`, `autoFocus`, required; `Enter` submits).
    - **Description** (`<textarea rows={2}>`, optional; `Ctrl/Cmd+Enter` submits).
    - **Priority** (`<input type="number" min={1} max={99}>`, optional, validated via existing `readPriority` from `src/boards/boardModel.ts`).
    - **Card template quick-fill chips** (`Plain` empty default + `Bug` / `Feature` from `cardTemplates` in `src/BoardKeys.tsx`) preserved inside the composer to optionally pre-fill Description.
    - **Add** button (disabled while title is blank or submitting) + **Cancel** button (`Esc` closes & resets draft).
    - Identify the newly created card for `undoStack.current` by max `id` in `columnId` (matching `BoardTargetPicker.tsx:27-34`), not `[...next].reverse().find(...)`.

---

### 3. Card Preview Column Navigation — Edit-Mode Guard (`#103`)

- Existing navigation in `src/boards/BoardsRoom.tsx:840-869,899-920,1821-1857` and `src/boards/boardModel.ts:223-234` (`adjacentColumnCardId`) already ships `←`/`→` buttons, `${openColumnIndex + 1} / ${openColumnCardIds.length}`, and guarded `ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown` shortcuts in preview mode. Do **not** duplicate these.
- **Targeted Hardening (`src/boards/BoardsRoom.tsx:1821-1857`):**
  - Disable the `←` and `→` header buttons when `inspectorMode === "edit" && panelDirty` (with `title="Save or discard edits before switching cards"`) so clicking them while editing never silently drops unsaved changes.
  - Preserve all existing modal (`!hasBlockingModal()`, `!helpOpen`, `ask === null`, `queuePromptCard === null`), `!event.shiftKey`, and `isEditableKeyboardEvent(event)` guards on the keyboard handler.

---

### 4. Horizontal Scrollbar Padding & Column Scroll Containment (`#166`)

- In `src/boards/BoardsRoom.tsx`:
  - In standard board view (`!swimlanesOpen`), constrain the board canvas ancestor chain (`flex min-h-0 flex-1 flex-col overflow-hidden`), give the horizontal column strip `min-h-0 flex-1 overflow-x-auto pb-5`, give each column `<section>` `flex max-h-full flex-col`, and make the column card list `<ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">` scroll vertically inside its column so column bottoms never cover or crowd the horizontal scrollbar.
  - In Swimlanes mode (`swimlanesOpen === true`), keep `pb-5` on each horizontal strip and cap each swimlane column's card `<ul>` at `max-h-[420px] overflow-y-auto`.

---

### 5. Fix Group Dragging (`#85`)

- **Rust Store (`core/src/db/boards.rs`, `docs/store-verbs.md`):**
  - Add `Store::move_board_group(&self, id: i64, index: i64) -> Result<Vec<BoardGroup>, String>`:
    - Verifies group `id` exists (`deleted_at IS NULL`).
    - Loads all non-deleted `board_groups` ordered by `position, id`, removes `id`, clamps `index` to `0..=remaining.len()`, inserts `id` at `index`, rewrites sequential `position = 0..N` in a single transaction (using `db_board_err`), and calls `maybe_enqueue_sync_upsert("board_group", group_id)` for every group whose `position` changed.
    - Returns the updated `Vec<BoardGroup>`.
- **Tauri IPC / `HostState` / `DeskClient` / `previewAdapter`:**
  - Wire `move_board_group(id: i64, index: i64) -> Result<Vec<BoardGroup>, String>` via `state.with_store(...)` into `src-tauri/src/commands/boards.rs`, `src-tauri/src/lib.rs`, `src/desk/client.ts`, `src/desk/tauriAdapter.ts`, and `src/desk/previewAdapter.ts`.
- **UI (`src/BoardPane.tsx`):**
  - Replace `draggingId: number | null` with a discriminated union `dragging: { kind: "board"; id: number } | { kind: "group"; id: number } | null` so board and group IDs never collide.
  - Add `data-group-header={group.id}` to the group header `<div>` (keeping `data-group={group.id}` on the outer `<section>` for board drops).
  - Initiate a group drag on pointerdown on the group header (5px threshold, ignoring `[data-no-drag]` controls like `+` and inline rename `<input>`), and check `suppressClick.current` inside the group collapse `<button>` `onClick` so releasing a group drag never accidentally toggles collapse.
  - While `drag.kind === "group"`, `elementsFromPoint` hit-tests `[data-group-header]` exclusively, renders a `before` / `after` drop indicator line, and calls `desk.moveBoardGroup(draggedGroupId, targetIndex)` on drop.

---

### 6. Fix WebKitGTK Column Rename-on-`Enter` Crash (`#168`, Forgejo `#23`)

- `committingColumnRef`, `closeColumnRafRef`, and `closeColumnEditorDeferred` already exist in `src/boards/BoardsRoom.tsx:154-163,470-501`. Apply the remaining targeted fixes:
  1. Change bare `draggable` on `src/boards/BoardsRoom.tsx:1496` to `draggable={editingColumn !== column.id}` and early-return in `onDragStart` when `editingColumn === column.id`.
  2. Explicitly call `columnInputRef.current?.blur()` before `closeColumnEditorDeferred(column.id)` on `Enter` / `Escape`, and verify `closeColumnEditorDeferred` only clears `editingColumn` when `current === id` (preventing a queued `requestAnimationFrame` from closing a different column opened in the same frame).
  3. Extract pure helper `beginColumnRenameCommit(inFlightId: number | null, targetId: number): { allowed: boolean; nextInFlightId: number }` in `src/boards/boardModel.ts` and cover `Enter` + immediate `onBlur` deduplication in `src/boards/boardModel.test.ts`.

---

### 7. Wider Full-Bleed Focus (Vigil Studio) Layout (`#108`)

- In `src/FocusRoom.tsx`:
  - Expand the root `<main>` container from `max-w-6xl` (`FocusRoom.tsx:537`) to `max-w-[1600px]` (`w-full`).
  - Refactor the main studio grid (`FocusRoom.tsx:645`) and loading skeleton grid (`FocusRoom.tsx:630`) to a balanced **3-column Vigil Studio** (`grid-cols-1 gap-5 lg:grid-cols-12 xl:grid-cols-12`):
    - **Column 1 (`lg:col-span-6 xl:col-span-4`):** Daily Vigil Sheet (existing unbounded focus checklist) & Scratchpad Notes.
    - **Column 2 (`lg:col-span-6 xl:col-span-4`):** Vigil Timer Studio (Timer Ring, Sitting Presets, Daily Goal / completed sittings bar) & Pinned Board Queue.
    - **Column 3 (`lg:col-span-12 xl:col-span-4`):** System Media Audio Deck & Ambient Audio Mixer.
  - Keep zero horizontal overflow across `1024px`, `1280px`, `1440px`, and `1920px`.

---

### 8. Hermes Roster Contract — Re-Verify Cached Slug on `404` (`#170`, Bullet #6)

- **Scope (`src-tauri/src/hermes/client.rs`):**
  - Add a shared private async helper `reverify_profile_on_404(&self, v1_base: &str, token: &str, original_err: String) -> String` called by all 3 named-profile chat paths (`stream_turn_async`, `chat_with_agent_async`, `send_message_async`) whenever a request returns HTTP `404` (including `profile_unknown`).
  - Inside `reverify_profile_on_404`:
    1. Structurally extract `{slug}` from a trailing `/p/{slug}/v1` segment on the already-validated `v1_base` (returning `original_err` immediately if `v1_base` is not a `/p/{slug}/v1` URL), and validate `slug` using existing `validate_profile_slug(slug)` (`src-tauri/src/hermes/auth.rs:272-289`) — never allow path traversal.
    2. Issue **at most one** non-looping `GET {v1_base}/models` probe using `self.http` with the already-resolved `token`, existing `net_guard` + `redirect::Policy::none()`, an explicit **4-second timeout** (`Duration::from_secs(4)`, matching `probe_profile`), and bounded body draining via `read_capped_body_async(resp, MAX_CONTROL_JSON_BYTES)`.
    3. Handle every probe outcome deterministically:
       - **HTTP `404`:** Return `"Agent profile '<slug>' is not currently served by this Hermes gateway (404). Re-verify or refresh this gateway's profile slugs in Settings → Hermes Homelab."` (never fall back to unprefixed `/v1/...`).
       - **HTTP `401` / `403`:** Return `"Hermes gateway rejected the bearer token while re-verifying profile '<slug>'. Check your API key in Settings → Hermes Homelab."`
       - **HTTP `200`, `5xx`, or timeout / network error:** Return the sanitized `original_err` (never loop/retry chat, never fall back to `/v1/...`).
  - Surface the returned error string through the existing `Result<_, String>` / `GatewayEvent::Error(String)` turn error pipeline (zero breaking event schema changes; bearer tokens redacted via existing `format_redacted_http_error` / `redact_and_cap_error`).
  - Add Rust unit tests in `src-tauri/src/hermes/client.rs` covering: (1) chat `404` + probe `404` → actionable error and exactly 1 probe call, zero fallback to `/v1/chat/completions`; (2) chat `404` + probe `200` / `500` → returns original sanitized error without looping.

---

### 9. CI Supply-Chain Hygiene (`src-tauri/Cargo.lock`)

- Run `cargo update -p sha2@0.11.2 --manifest-path src-tauri/Cargo.toml` so `src-tauri/Cargo.lock` moves off yanked `sha2 0.11.2` to `>=0.11.3` and `CI & Security Gate` (`cargo-deny`) passes across all 3 crates (`core`, `sync-server`, `src-tauri`).

---

## Trust & Privacy Boundary

Per `.agents/skills/security-standards/SKILL.md`:
- **IPC Lock Enforcement:** All new Tauri board/template/group commands execute inside `state.with_store(...)` (`src-tauri/src/lib.rs:129-137`), which enforces `app_lock.require_unlocked()?` before touching SQLite.
- **SQLi & Input Bounds:** All new SQLite queries use static parameterized SQL (`rusqlite::params!`). Template count (`<= 100`), `list_board_templates` (`LIMIT 100`), template names (`1..=80` chars), board names (`1..=120` chars), column titles (`1..=60` chars, `<= 20` columns, case-insensitive deduplication), card titles (`1..=200` chars), card descriptions (`<= 10_000` chars), and card priorities (`1..=99`) are enforced in Rust `core` and `SyncCodec`. Opaque error mappers (`db_board_err`, `db_card_err`) prevent raw `rusqlite::Error` leaks.
- **Group Existence Check:** `create_board_with_columns` verifies any supplied `group_id` exists with `deleted_at IS NULL` before insert.
- **Hermes 404 Probe SSRF & Redaction:** Reuses already-validated `v1_base` + `token`, `validate_profile_slug`, `net_guard`, `redirect::Policy::none()`, 4s timeout, `read_capped_body_async`, and `format_redacted_http_error` / `redact_and_cap_error`.
- **No Personal Data / Secrets:** Built-in template names and column labels are generic public defaults; zero private IPs, home paths, or personal names in tracked code or tests.

---

## UI Surface Contract

Per `.agents/skills/ui-ux-standards/SKILL.md`:
- **Theme Tokens Only:** All new/updated UI surfaces (`BoardTemplateModal`, top-of-column inline card composer, Vigil Studio 3-column grid) use semantic Tailwind/CSS tokens (`bg-card`, `border-border`, `text-foreground`, `text-muted-foreground`, `bg-accent`, `rounded-[var(--desk-radius)]`) with zero hardcoded hex colors.
- **Keyboard & Accessibility:**
  - `BoardTemplateModal` uses `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `Esc` dismissal, and returns focus to the triggering button on close.
  - Top-of-column `+` button exposes `aria-label` and `aria-expanded`; inline composer submits on `Enter` (Title) / `Ctrl+Enter` (Description) and closes on `Esc`.
  - Card Preview `←` / `→` buttons disable with tooltip when `inspectorMode === "edit" && panelDirty`.
  - Group drag headers (`data-group-header`) suppress accidental collapse clicks on drag release.
- **Responsive Breakpoints:**
  - Boards horizontal strip maintains unobstructed scrollbar clearance (`pb-5`) and internal column scroll at `720p` and `1080p`.
  - Vigil Studio (`FocusRoom.tsx`) adapts cleanly across `<1024px` (1-col), `1024–1279px` (2-col), and `>=1280px` (3-col, `max-w-[1600px]`).

---

## Verification & Testing Plan

1. **Rust `core` (`cargo test --manifest-path core/Cargo.toml`):**
   - Migration `v35` creates `board_templates` cleanly on fresh and existing DBs.
   - `list_board_templates` (`LIMIT 100`), `create_board_template` (bounds + 100 cap + duplicate column-title rejection), `delete_board_template` (Local-Only hard-delete + Sync soft-delete + idempotent missing ID), `create_board_with_columns` (group validation, blank `[]`, bounds), `add_board_card_with_details` (`position = 0` shift + sync outbox for all shifted cards + bounds), and `move_board_group` (reordering + sync outbox).
   - `SyncCodec` round-trip (`export` → `apply` upsert, tombstone, resurrection, and bounds rejection) for `EntityType::BoardTemplate`.
2. **Rust `sync-server` (`cargo test --manifest-path sync-server/Cargo.toml`):**
   - `board_template` accepted by `ALLOWED_ENTITY_TYPES` in push/pull integration test.
3. **Rust `src-tauri` (`cargo test --manifest-path src-tauri/Cargo.toml --lib -- --skip dry_run_local_capabilities`):**
   - `HermesClient` named-profile `404` triggers exactly 1 4s probe to `/p/{slug}/v1/models`, handles `404` / `401` / `200` / `500` deterministically, and never falls back to `/v1/chat/completions`.
4. **Frontend (`bun test` + `bun run build`):**
   - `src/boards/boardTemplates.test.ts`: built-in preset catalog integrity + custom template validation helpers.
   - `src/boards/boardModel.test.ts`: `sortBoardCards` position tie-breaker + `beginColumnRenameCommit` `Enter`/`onBlur` deduplication.
   - `src/desk/previewAdapter.test.ts` (or existing adapter tests): new `DeskClient` template/group/card methods.
   - Zero TypeScript errors (`bun run build`), zero `any` / `as` / `!` / `@ts-*`.
5. **Leak, Supply-Chain & Hygiene Gate:**
   - `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` → `0 findings`.
   - `cargo deny check advisories bans licenses sources --config deny.toml --manifest-path src-tauri/Cargo.toml` (when `cargo-deny` is installed, plus CI `CI & Security Gate` verification).
   - `docs/store-verbs.md` updated with all 6 new `Store` methods.
