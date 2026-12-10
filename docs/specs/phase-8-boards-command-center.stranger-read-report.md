# Stranger-Read Report: `docs/specs/phase-8-boards-command-center.md`

## Fence
- **IS:** Passes 1–6 (dynamic multi-assignees + synced `board_assignees` + SQLite `v36` rebuild + `SyncCodec` + `sync-server` allowlist, Hermes Kanban Live Mirror + Agent Pulse + Desk MCP verb suite, interactive Markdown checklists in Card Preview, atomic Priority Auto-Sync on drag, 1-click Pin to Focus, non-clobbering live refresh, data-fenced Mirror from Hermes / Ask Assigned Agent handoffs, Column Focus Mode, Group Drag gap-jitter fix).
- **IS NOT:** Lyceum/Library inline browser overhaul, Forgejo Issue/PR live polling (`#39`), Home dashboard widgets, Conclave modernization, universal context menu lifting, or Warhammer faction skins/paints.

---

## Round 1

**Reader Status:** Naive (ran), Skeptic (ran), Hostile (ran).

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Finding | Move | Resolution |
| :--- | :--- | :--- | :--- | :--- | :--- |
| R1-1 | **Blocker** | Skeptic, Naive | `migrate_v24` added `CHECK (assignee IN ('default', 'frey', 'gabiru'))` on `board_cards.assignee`; `ALTER TABLE` alone cannot drop it, causing `SQLITE_CONSTRAINT_CHECK` on every dynamic assignee. | **Fix** | Specified atomic `board_cards` table rebuild inside `migrate_v36` (`PRAGMA foreign_keys = OFF/ON` + `PRAGMA foreign_key_check`) dropping the legacy `CHECK` and backfilling lowercased `assignees_json`. |
| R1-2 | **Blocker** | Hostile, Skeptic, Naive | `UNIQUE` indexes on `board_assignees(LOWER(slug))` and `board_cards(board_id, external_source, external_key)` can wedge offline multi-peer sync pulls and collide on archived mirrored cards. | **Fix** | Changed both to non-unique lookup indexes; enforced local slug uniqueness against both `board_assignees` and active `agents`; specified deterministic dedup in `list_assignee_roster` and `archived_at = NULL` restore in `upsert_mirrored_card`. |
| R1-3 | **Blocker** | Hostile, Naive | `apply_board_card` omitted validation on remote `external_source`/`external_key`/`agent_pulse`/`pulse_note`/legacy `assignee`, and `apply_board_assignee` lacked the `100` row cap. | **Fix** | Mandated fail-closed validation of all remote fields in `apply_board_card` and `MAX_BOARD_ASSIGNEES = 100` in `apply_board_assignee`. |
| R1-4 | **Blocker** | Hostile | `"Ask Assigned Agent"` and `"Mirror from Hermes"` interpolated untrusted card/board text directly into prompts (indirect prompt injection). | **Fix** | Mandated bounded JSON serialization inside `<untrusted_desk_context>` delimiters with an explicit inert-data preamble in `buildCardAgentPrompt` and `buildHermesMirrorPrompt`. |
| R1-5 | **Blocker** | Naive, Hostile | `Option<Option<i64>>` cannot distinguish "leave untouched" vs "clear priority" over Tauri JSON IPC, and frontend multi-IPC priority shifts were non-atomic. | **Fix** | Replaced with tagged `PriorityPatch` (`keep` / `clear` / `set`) + atomic `shifted_priorities: Vec<PriorityShift>` inside `place_board_card_with_assignees`. |
| R1-6 | **Major** | Skeptic, Hostile, Naive | Card Preview Markdown checklists duplicated existing `<Markdown onToggleCheckbox>` (`src/markdown.tsx`) and risked line-index desync / rapid-click lost writes. | **Fix** | Reused `<Markdown onToggleCheckbox>` + `parseMarkdownBlocks` + `toggleMarkdownCheckboxAtLine` with `checkboxBusyRef` serialization. |
| R1-7 | **Major** | Hostile, Naive, Skeptic | `sync_kanban_snapshot` allowed empty-batch `archive_missing: true` wipe, O(N×M) outbox amplification, raw prose in `mcp_audit_log`, and single-ID `finish_mutation` missing open card IDs. | **Fix** | Rejected `tasks.is_empty() && archive_missing`, wrapped batch in 1 atomic tx with O(N+M) per-column shift, mandated redacted audit summaries, and added `finish_multi_mutation`. |
| R1-8 | **Major** | Hostile, Naive, Skeptic | `list_assigned_cards` lacked safe `json_valid` + `json_each` SQL before `LIMIT 200`; `Store::place_board_card` kept `checked_assignee`; `copy_board` dropped co-assignees; `add_board_card_with_details` lacked `assignees` param. | **Fix** | Specified `json_valid` + `json_each` SQL + `ORDER BY`, lifted `checked_assignee` on `place_board_card`, updated `copy_board` (`assignees_json` copied, mirror fields cleared), and added optional `assignees` to `add_board_card_with_details`. |
| R1-9 | **Major** | Skeptic, Naive | Non-clobbering live refresh conflicted with `DeskScopeProvider` / `BoardsRoom.tsx:259-266` `useEffect`; Swimlanes drag lacked source-lane protocol; `computeDroppedPriority` omitted `sortDirection`; `BoardFilter` / `Mirror from Hermes` / `Pin to Focus` / `Focus Mode` / `Group Drag` contracts had minor gaps. | **Fix** | Guarded `BoardsRoom.tsx` `useEffect` on `panelDirty`, defined `card:${id}:${swimId}` drag payload + drag-time empty lane targets, added `sortDirection` to `computeDroppedPriority`, specified `BoardFilter.assignee?: string`, `Pin to Focus` `useDeskToast` + archive guard, and `findNearestGroupDropTarget` (32px). |

**Round 1 Verdict:** 5 Blockers and 4 Majors resolved cleanly in-place (zero human Hand-Backs). Proceeding to **Round 2 (final verification round)**.

---

## Round 2 (Final Verification Round)

**Reader Status:** Naive (ran), Skeptic (ran), Hostile (ran).

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Finding | Move | Resolution |
| :--- | :--- | :--- | :--- | :--- | :--- |
| R2-1 | **Major** | Hostile, Skeptic, Naive | `v36` `board_cards` rebuild omitted recreating 3 existing indexes (`board_cards_column`, `board_cards_date`, `board_cards_lane`), `cadence` `CHECK`/`NOT NULL` constraints, and unconditional `PRAGMA foreign_keys = ON` restore on error paths. | **Fix** | Updated Section 1 to preserve all existing constraints, recreate all 4 existing indexes + `idx_board_cards_mirror_key`, and unconditionally restore `PRAGMA foreign_keys = ON`. |
| R2-2 | **Major** | Hostile, Skeptic, Naive | `StoreChange` has `{ domain, action, ids, updated_at }` (no `kind` field) and `McpGuardTarget::from_name` requires `"board_card"` with `domain: "boards"` to trigger Boards live refresh. | **Fix** | Fixed `finish_multi_mutation` and `StoreChange` in Section 4.2 to `domain: "boards"`, `kind: "board_card"`, and flat top-level MCP args on `upsert_mirrored_card`. |
| R2-3 | **Major** | Hostile | `apply_board_assignee` only checked `< MAX_BOARD_ASSIGNEES` on inserts (allowing resurrection cap bypass); `pulse_note` lacked `c.is_control()` rejection; `normalize_mirror_fields` lacked half-set `(external_source, external_key)` rejection. | **Fix** | Added resurrection cap enforcement, `c.is_control()` rejection on `pulse_note`, and half-set mirror-pair rejection in Section 2. |
| R2-4 | **Major** | Hostile, Skeptic | `JSON.stringify` inside `<untrusted_desk_context>` did not escape `<`/`>` (delimiter breakout), and legacy `"Send to Hermes"` footer button remained unfenced (and omitted person-only assigned cards). | **Fix** | Escaped `<`/`>` as `\u003c`/`\u003e` in both prompt builders, routed `"Send to Hermes"` through `buildCardAgentPrompt`, and clarified fallback when 0 co-assignees are registered agents. |
| R2-5 | **Major** | Hostile, Naive | `sync_kanban_snapshot` lacked a cap on cards archived per call (`<= 50`) and `K` shift needed to include moved + restored cards; `None` update semantics on optional fields needed explicit statement. | **Fix** | Added `<= 50` max-archived-per-snapshot cap, updated `K = inserted + moved_into_column + restored_into_column`, and stated explicit `None` preserves / `Some("")` or `Some([])` clears semantics. |
| R2-6 | **Major** | Naive, Skeptic, Hostile | `computeDroppedPriority` signature omitted `dropIndex: number | null`, `sortAxis`, and `draggedPriority`; `DeskScopeProvider` reconciliation and external-delete toast needed explicit mechanism; `onDoubleClick` needed `HTMLInputElement` guard. | **Fix** | Updated `computeDroppedPriority` signature + TS `PriorityPatch` shape, specified `dirty: false` on `usePublishScope` + toast on external delete, guarded `onDoubleClick` for `HTMLInputElement`, clarified Unassigned swimlane drag, and noted `phase7_store.rs` call-site update. |

### Final Verdict

**Pass.**

- **Blockers:** 0
- **Unresolved Majors:** 0
- **Follow-Up Issues Filed:** None required (all Round 2 findings resolved cleanly in-place).
- **Real Fixes Applied:**
  - `docs/specs/phase-8-boards-command-center.md` — tightened `v36` table rebuild (indexes, constraints, unconditional `foreign_keys = ON`), fixed `StoreChange` (`domain: "boards"`, `kind: "board_card"`), hardened sync resurrection cap / `pulse_note` / half-mirror / prompt `<`/`>` escaping, capped snapshot archive at `<= 50` with `K = inserted + moved + restored`, and locked exact `computeDroppedPriority`, `DeskScopeProvider`, and `onDoubleClick` contracts.
