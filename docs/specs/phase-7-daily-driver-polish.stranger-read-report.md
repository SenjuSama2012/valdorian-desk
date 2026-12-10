# Stranger-Read Report: `docs/specs/phase-7-daily-driver-polish.md`

## Fence
- **IS:** The 8 active Batch 1 features/bugfixes (Board Column Templates + Custom Creator synced via SQLite v35/`SyncCodec`/`sync-server`, Top-of-Column `+` Add Card, Card Preview Edit-Mode Nav Guard, Horizontal Scrollbar Padding & Column Scroll Containment, Group Dragging, WebKitGTK Column Rename-on-`Enter` Crash Fix, Wider Full-Bleed 3-Col Vigil Studio Layout, Hermes `404` cached-slug re-verification) + `src-tauri` `sha2@0.11.2` lockfile update, with full Rust + `DeskClient` + `previewAdapter` + React/TS + TDD coverage.
- **IS NOT:** Lyceum/Library inline browser overhaul, Focus mini progress ring/marquee/timeline/Pomodoro auto-cycling, Home dashboard widgets, Conclave modernization, universal context menu lifting, Settings Nav Pane (`#104` already shipped), or Warhammer faction skins/paints.

---

## Round 1

**Reader Status:** Naive (ran), Skeptic (ran), Hostile (ran).

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Finding | Move | Resolution |
| :--- | :--- | :--- | :--- | :--- | :--- |
| R1-1 | **Blocker** | Hostile | `sync-server/src/sync.rs` `ALLOWED_ENTITY_TYPES` (13 entries) would reject `"board_template"` with `400 Bad Request`. | **Fix** | Added `sync-server/src/sync.rs` update (14 entries) + integration test to Section 1.3 & Verification. |
| R1-2 | **Blocker** | Skeptic, Hostile, Naive | `#103` Card Preview Column Navigation (`adjacentColumnCardId`, `←`/`→`, `ArrowLeft`/`ArrowRight`) is already shipped in `BoardsRoom.tsx:840-869,899-920,1821-1857`. | **Fix** | Narrowed Section 3 to the real unshipped gap: disabling `←`/`→` buttons when `inspectorMode === "edit" && panelDirty`, keeping existing hotkeys/guards intact. |
| R1-3 | **Blocker** | Naive, Hostile, Skeptic | `#31` `add_board_card_with_details` had unresolved `"OR"`, missed sync outbox for shifted cards, ignored `sortBoardCards` (`priority` tie-breaker), omitted `cardTemplates` & Swimlanes key, and left IPC return type ambiguous. | **Fix** | Resolved to atomic `position = 0` + shift all non-deleted non-archived cards `+1` + enqueue sync for all shifted cards; added `position` tie-breaker to `sortBoardCards`; preserved `cardTemplates` chips & `${swim.id}:${column.id}` key; matched `Vec<BoardCard>` IPC return. |
| R1-4 | **Blocker** | Hostile, Naive, Skeptic | `#170` Hermes `404` probe omitted non-`404` outcomes, 4s timeout, 3-caller scope, and referenced non-existent structured error fields on `GatewayEvent::Error(String)`. | **Fix** | Scoped shared `reverify_profile_on_404` across all 3 callers with 4s timeout, deterministic `404`/`401`/`403`/`200`/`5xx`/timeout outcomes, `validate_profile_slug`, and existing `Result<_, String>` / `GatewayEvent::Error(String)` contract. |
| R1-5 | **Blocker** | Skeptic, Naive, Hostile | `#168` WebKitGTK rename fix duplicated already-shipped `committingColumnRef`/`closeColumnEditorDeferred`. | **Fix** | Narrowed Section 6 to exact unshipped gaps: `draggable={editingColumn !== column.id}`, `onDragStart` guard, explicit `.blur()`, rAF ID check, and named pure helper `beginColumnRenameCommit`. |
| R1-6 | **Major** | Skeptic, Naive, Hostile | `src/desk/host.ts` does not exist (`src/desk/client.ts`); `topo_tier = 0` violates `1..=5` root tier `1`; `maybe_enqueue_sync_delete` doesn't exist (`maybe_soft_delete_sync_row`); `db_board_err` doesn't exist yet; `HostState::with_store` already calls `require_unlocked()?`. | **Fix** | Corrected all paths/signatures (`src/desk/client.ts`, `topo_tier = 1`, `EntityType::ALL` `[14]`, `maybe_soft_delete_sync_row`, explicit `db_board_err` creation, `state.with_store(...)`). |
| R1-7 | **Major** | Hostile, Naive, Skeptic | `board_templates` lacked `LIMIT 100` / max 100 cap, uniform local+sync `normalize_template_input`, LWW resurrection rule, `group_id` existence check, board `name` cap, and TS `BoardTemplate` type / modal flow. | **Fix** | Added `normalize_template_input`, `LIMIT 100` + 100 cap, LWW resurrection, `group_id` check, `Default` matching `seed_columns` + `Classic Kanban`, `Blank` empty-board CTA, TS `BoardTemplate`, and modal group/submit spec. |
| R1-8 | **Major** | Naive, Skeptic | `#166` `pb-5` alone wouldn't constrain unbounded column heights; `#85` `data-group` collision on `<section>` + missing `suppressClick` + `draggingId` collision; `#108` telemetry placement mismatch. | **Fix** | Specified exact flex height chain + `overflow-y-auto` on `<ul>` (`max-h-[420px]` in swimlanes), `data-group-header` + discriminated `dragging` union + `suppressClick`, and accurate `FocusRoom.tsx` 3-column mapping. |
| R1-9 | **Minor** | Naive, Hostile | `cargo update -p sha2` ambiguous (`0.10.9` vs `0.11.2`); `add_board_card_with_details` lacked title/description length caps. | **Fix** | Specified `cargo update -p sha2@0.11.2` and added `title` (`1..=200` chars) & `description` (`<= 10_000` chars) caps. |

**Round 1 Verdict:** 5 Blockers and 4 Majors resolved cleanly in-place (zero human Hand-Backs). Proceeding to **Round 2 (final verification round)**.

---

## Round 2 (Final Verification Round)

**Reader Status:** Naive (ran), Skeptic (ran), Hostile (ran).

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Finding | Move | Resolution |
| :--- | :--- | :--- | :--- | :--- | :--- |
| R2-1 | **Major** | Skeptic, Naive, Hostile | `reverify_profile_on_404` referenced non-existent `AgentConfig`, incompatible `bearer_for` for `send_message_async`, uncapped probe body, and `redact_secrets` instead of `format_redacted_http_error` / `redact_and_cap_error`. | **Fix** | Updated helper to `reverify_profile_on_404(&self, v1_base: &str, token: &str, original_err: String) -> String`, structurally extracting `/p/{slug}/v1`, probing `GET {v1_base}/models` with 4s timeout + `read_capped_body_async`, and citing actual redaction helpers. |
| R2-2 | **Major** | Skeptic | Section 1.3 named `export_board_template` / `initial_backfill` instead of actual `SyncCodec::encode_row` and `Store::backfill_sync_ids` / `backfill_entity_tx`. | **Fix** | Updated Section 1.3 to exact repo symbols (`SyncCodec::encode_row`, `select_sync_meta`, `stamp_sync_meta`, `soft_delete_sync_meta`, `decode_payload`, `to_json_string`, `Store::backfill_sync_ids` / `backfill_entity_tx`). |
| R2-3 | **Minor** | Skeptic | `BoardsRoom.tsx` `addCard` `undoStack` lookup (`[...next].reverse().find(...)`) would pick an older duplicate-title card when inserting at `position = 0`. | **Fix** | Specified max-`id` lookup in `columnId` (matching `BoardTargetPicker.tsx:27-34`) in Section 2. |
| R2-4 | **Minor** | Skeptic, Naive, Hostile | `GLOSSARY.md` `Vigil Studio` third column wording drift; `Plain` default vs `cardTemplates`; `duplicate column-title rejection` phrasing; missing `cargo deny` check in Verification Plan. | **Fix** | Aligned `GLOSSARY.md` (`System Media & Ambient Audio Deck`), clarified `Plain` default + `cardTemplates` (`Bug`/`Feature`), clarified duplicate column-title rejection, and added `cargo deny check` to Verification Plan. |

### Final Verdict

**Pass.**

- **Blockers:** 0
- **Unresolved Majors:** 0
- **Follow-Up Issues Filed:** None required (all Round 2 findings resolved cleanly in-place).
- **Real Fixes Applied:**
  - `docs/specs/phase-7-daily-driver-polish.md` — tightened `reverify_profile_on_404` signature/body cap/redaction helpers, corrected `SyncCodec::encode_row` & `backfill_sync_ids` symbol names, added max-`id` `undoStack` lookup rule, clarified `Plain` + `cardTemplates` and duplicate column-title rejection, and added `cargo deny` verification step.
  - `GLOSSARY.md` — aligned `Vigil Studio` third column wording with `FocusRoom.tsx`.
