# Phase 11 — Desk OS Command Layer, First Principles & Adler Mastery Engine, Hermes Ops & Whole-Desk Polish

Branch target: `feat/phase-11-desk-os-mastery`
Supersedes / Closes: Forgejo `#73` (Phase 10 review follow-ups), plus Board cards `#8`, `#13`, `#21`, `#55`, `#56`, `#58`, `#87`, `#88`, `#90`, `#91`, `#98`, `#99`, `#101`, `#110`, `#117`, `#150`, `#153`, `#159` and all Tier 1–8 Phase 11 drops.

---

## 1. Objective & Fence

### In Scope (Phase 11 — 4 Vertical Slices across All 8 Tiers)

1. **Slice 1 — Rust Core (`v37` `mastery_items` + `SyncCodec` + `sync-server`), Cryptographic MCP Trust Policy, Ephemeral Council `TurnEngine`, Audio Bookmarks & Forgejo `#73` Backend:**
   - **SQLite `v37` (`core/src/db/schema.rs`):** Add synced `mastery_items` table (`SYNCED_TABLES` grows 15 -> 16, `EntityType::MasteryItem` at `topo_tier = 1` in `core/src/db/sync_codec.rs`, `sync-server/src/sync.rs` `ALLOWED_ENTITY_TYPES` adds `"mastery_item"`).
   - **Deterministic FSRS-Lite Scheduler & Store Verbs (`core/src/db/mastery.rs`, `core/src/db/agents.rs`, `docs/store-verbs.md`):** 6 new Store verbs (`list_mastery_items`, `list_due_mastery_items`, `upsert_mastery_item`, `record_mastery_review`, `delete_mastery_item`, `agent_telemetry_summary`) with Rust as the single authoritative scheduler.
   - **Cryptographic MCP Trust Policy (`src-tauri/src/mcp/trust.rs`):** Local-only `0600` JSON sidecar `<app_data_dir>/mcp_trust.json` (never synced) backed by a shared `Arc<McpTrustStore>` (`RwLock`) wired into both Tauri state and `McpState` for immediate live enforcement & revocation. Stores `global_tier` (`standard` [default], `boards_calendar_write`, `read_only`) plus optional per-agent SHA-256 token digests (`token_sha256` of 32-byte CSPRNG bearer tokens, copy-once, never stored in plaintext) bound server-side to `(agent_id, tier)`. Cascade-revoked on `delete_agent` / `delete_agent_guarded`. Emits redacted `desk://vox-bell` events for mutating MCP calls when unlocked.
   - **Ephemeral `TurnTarget::Council` (`src-tauri/src/turn_engine.rs`, `src-tauri/src/commands/conclave.rs`):** Removes `Copy` from `TurnTarget`, adds `TurnTarget::Council { session_id: String, agent_id: i64 }`, and adds `stream_council_turn` IPC command (ephemeral streaming with `session_id: None`, auto-denying any `ApprovalRequestPayload`, never mutating `agent_messages` or `hermes_session_id`), powering Conclave Council Critique, Lyceum Philosophical Lenses, Adlerian Reading Coach, Feynman Teach-Back, Syntopical Roundtable, and Agent Playbooks.
   - **Audiobook Timestamped Bookmarks & Server-Side Detach Undo (`src-tauri/src/library_adler.rs`, `src-tauri/src/commands/library.rs`):** Adds `audio_bookmarks: Vec<AudioBookmark>` (`#[serde(rename_all = "camelCase")]`, `positionSeconds`, `MAX_AUDIO_BOOKMARKS = 500`) + narrow `library_audiobook_add_bookmark` / `library_audiobook_delete_bookmark` + short-lived server-side CSPRNG opaque undo stash (`library_undo_detach_audiobook(token)`).
   - **Forgejo `#73` Backend Fixes:** Arch-aware Unix `O_NOFOLLOW` (`x86_64: 0x20000`, `aarch64: 0x10000`, `macos: 0x0100`) + post-open `file.metadata()?.is_file()` in `src-tauri/src/audiobook.rs`; fixed generic error strings on ambient-folder failures in `src-tauri/src/audiobook.rs` and `src-tauri/src/commands/focus.rs` (including `spawn_blocking` `JoinError`).

2. **Slice 2 — Desk OS Command Layer, Vox Bell, Universal Context Menu, Unified Undo & Home Cockpit (Tiers 1, 5, 8):**
   - **Global Command Palette (`Ctrl+K` / `Cmd+K`, `src/components/CommandPalette.tsx`):** Replaces `BoardsRoom.tsx`'s local `BoardPalette` (`src/BoardKeys.tsx`). Centered spotlight modal (`aria-modal`, `occludesWebview: true`) with fuzzy search across Board cards, Lyceum vault notes/drafts, Library books, Calendar events, registered Hermes agents, and `>` slash actions (`> start 25m focus`, `> lock desk`, `> mode: deep research`, `> teach back`, `> weekly digest`). Opens on `Ctrl+K` even when focus is inside an input unless a blocking modal is already open.
   - **Natural-Language Quick-Capture (`+ ` prefix in `Ctrl+K` & Home bar, `src/desk/quickCapture.ts`):** Deterministic local parser extracting title, relative dates (`today`, `tomorrow`, `mon`..`sun` [next occurrence, +7d if today], `YYYY-MM-DD`), time (`2pm`/`14:30` — time-only defaults date to today), `#p1` -> 1 / `#p2` -> 2 / `#p3` -> 3 priority, `@agent` assignee, and optional `cal:` prefix (explicitly routes to Calendar note; default routes to Board card via `readCaptureDestination()` fallback to first board/first column).
   - **Chord Navigation & Shortcut Sheet (`src/hooks/use-global-shortcuts.tsx`):** Replaces `BoardsRoom.tsx`'s local `ShortcutOverlay` (`src/BoardKeys.tsx`). Adds `g h` (Home), `g f` (Focus), `g b` (Boards), `g c` (Calendar), `g l` (Lyceum), `g r` (Library), `g t` (Chat — displaying `wornName("Chat", "chat", paint)` per `GLOSSARY.md`), `g s` (Settings) with a 1000ms chord window and `?` Shortcut Cheat Sheet modal. Updates shared `isEditableTarget` to include `.closest(".cm-editor")` so `?`, `g <key>`, and `Alt+B` never fire inside CodeMirror or blocking modals.
   - **Inline Cross-Room Entity Links & Derived Backlinks (`src/desk/entityLinks.ts`):** Thin target classifier & navigator wired into existing `tokenizeInline` (`src/markdown/parser.ts`), `onWikiLinkClick` (`src/markdown.tsx`), and `useLyceumVaultSync.ts` / `LyceumInspectorRail`'s existing `Links` tab — supporting `[[card:#<id>]]`, `[[book:<id>]]`, and `[[note:<relPath>]]` (or `[[note:<vaultId>:<relPath>]]`; rejects `..`, `\`, leading `/`, control chars `[\x00-\x1f\x7f]`, and percent-encoded `%2e%2e`/`%2f`/`%5c`). Wires query-param receivers in `BoardsRoom.tsx` (`/boards?board=<bid>&card=<cid>`, resolving `<bid>` via `listBoardCards` when needed) and `Writer.tsx` (`/lyceum?note=<encodedPath>&vault=<vid>`, defaulting to first mounted vault if `vault` is omitted) alongside existing `/library?book=<id>`. Derived backlinks cap vault searches to `<= 200` hits per active vault.
   - **Vox Bell & Focus Quiet Mode (`src/desk/voxBell.tsx`, `src/components/VoxBell.tsx`):** Bounded 100-item in-memory + `sessionStorage` inbox (purged on `lockDeskNow` AND locked startup in `App.tsx`) collecting `desk://vox-bell` backend events plus frontend Focus/Turn/Sync events. Validates `jumpRoute` against `^\/(home|focus|boards|calendar|lyceum|library|chat|settings)(\?[a-zA-Z0-9_=&%-]{0,256})?$` and scrubs `title`/`detail` via `sanitizeDiagnosticsText`. Starting a Focus Vigil timer auto-engages **Quiet Mode** (routes non-error toasts into Vox Bell; 1-click override in Vox Bell).
   - **Workspace Modes (`src/desk/workspaceModes.ts`):** 3 built-in presets (**Deep Research**: navigates `/lyceum` + opens Research Browser + Rain ambient; **War Room**: navigates `/boards` + opens pinned Agent Drawer; **Reading Vigil**: navigates `/library` + enables Quiet Mode) + up to 20 custom saved modes in `localStorage` (validated JSON, field caps `<= 120` chars, prototype-key stripped).
   - **Universal Context Menu & Unified 8-Second Command Undo (`src/desk/commandUndo.tsx`):** Reuses existing `src/components/ui/context-menu.tsx` (`DeskContextMenu` Radix primitive) across Board cards, Calendar events, Lyceum notes, Library books, and Chat messages (*Copy Desk Link, Pin to Focus, Send to Hermes, Open in Split*). Migrates `BoardsRoom.tsx`'s existing `complete` and `create` undo actions into `commandUndo.tsx` alongside card archive, bookmark delete, and server-side audiobook detach undo (single global `Ctrl+Z` listener firing *only* when an undo toast is active and no editable input is focused).
   - **Home Cockpit & Status Bar Polish (`src/Home.tsx`, `src/components/status-bar/SyncWidget.tsx`, `src/components/status-bar/HermesWidget.tsx`):** Enhances existing `SyncWidget.tsx` with explicit Sync Pulse states (`synced`/`syncing`/`offline`/`error`); lifts `HermesWidget` probe state into a lightweight shared context so `Home.tsx` renders **Homelab Node Health** without duplicate polling (zero direct frontend `fetch()`); upgrades `Home.tsx` with **Live Focus Vigil Timer tile**, **Continue Reading / Continue Writing** resume cards, **5-Min Interleaved Mastery Drill** card, **Due Decision Reviews**, and **1-Click Morning Briefing** (opens Agent Drawer with grounded daily context).
   - **Forgejo `#73` Frontend Fixes:** Live `"valdorian:status-bar-compact"` event listener in `DeskStatusBar.tsx`; live `?severity=` query sync in `DiagnosticsSection.tsx` via `useEffect` on `searchParams`; `sanitizeDiagnosticsText` wrapping on error toasts and inline error banners in `Reader.tsx` and `FocusRoom.tsx`.

3. **Slice 3 — First Principles Engine, Adlerian Reading Coach, Feynman Teach-Back & 4-Rung Mastery Ladder (Tiers 3, 6, 7):**
   - **Generalized Prompt Fence Sanitizer (`src/desk/promptFence.ts`):** Shared fixed-point `sanitizeFencedBlock(text: string, tagName: string): string` validating `tagName` against `^[a-z][a-z0-9_-]{0,31}$`, iteratively stripping `/<\/?\s*${tagName}(?:\s[^>]*)?>/gi` and triple-backtick runs to fixed point, plus a 24 KiB payload cap — used by every Slice 3 & 4 Hermes prompt.
   - **First Principles Axiom Stripper & Decision Journal (`src/lyceum/firstPrinciples.ts`, `src/lyceum/FirstPrinciplesRail.tsx`):**
     - Extends existing `NOTE_TEMPLATES` (`src/lyceum/lyceumModel.ts`) with **Axiom Canvas** (4 stages: *Surface Belief -> Constraint Audit -> Irreducible Axioms -> Rebuild*) and **Decision Entry** (*Thesis, Key Assumptions, Confidence %, Expected Outcome, Review Date*) saved as YAML-frontmatter Markdown in the active Lyceum Vault (or prepended into local SQLite `draft.body` if no vault is mounted).
     - Due Decision Journal entries (`reviewDate <= today` parsed from vault/draft frontmatter) surface on Home.
     - **5 Philosophical Lenses** (*Inversion*, *Steel-Man & Red-Team*, *Second/Third-Order Effects*, *Aristotelian Four Causes*, *Falsification Test*) + **Socratic Stripping Mode** run via `stream_council_turn` (ephemeral, never polluting 1-on-1 chat history) and render as collapsible **Dialectical Margin Cards** in `LyceumInspectorRail` (widened to `w-72`) with 1-click **Promote to Note / Board Card / Mastery Ladder**.
   - **Adlerian Reading Coach, Quote-to-Lyceum, Audio Bookmarks & Syntopical Roundtable (`src/library/adlerCoach.ts`, `AdlerStudyRail.tsx`, `ReadingCarrel.tsx`, `AthenaeumHall.tsx`):**
     - Extends existing `AdlerStudyRail.tsx` with level-aware grounded actions obeying the book's chosen Adler level (`Inspectional`: X-Ray Skeleton Check; `Analytical`: Come-to-Terms & Proposition Extractor; `Rule 11–15 Fair Criticism Guard` requiring `criteria.length > 0` alongside `canUnlockTruthVerdict` before setting `FourQuestionsState.verdict = "disagree"`). Enforces the **Empty-Box Rule** (never summarizes whole chapters; never auto-writes a belief).
     - **Quote-to-Lyceum:** 1-click sends a selected passage/highlight to a chosen vault note (from `vaultListFiles`) or local draft (from `listDrafts` / new draft) with citation block (`Book`, `Author`, `Location`, `[[book:<id>]]`) + empty reflection box.
     - **Audio Bookmarks:** Upgrades existing `Capture Audio Moment` button in `ReadingCarrel.tsx` (plus `Alt+B` shortcut obeying `isEditableTarget` & `hasBlockingModal`) to save a seekable `AudioBookmark` (`library_audiobook_add_bookmark`) and render clickable `[mm:ss]` jump pills.
     - **Syntopical Roundtable:** Extends existing `Syntopical Topics` tab in `AthenaeumHall.tsx` with a 1-click **Citation-Only Roundtable** invoking `stream_council_turn` strictly on the user's extracted quotes/propositions wrapped in distinct data fences.
   - **Feynman Teach-Back Arena (`src/lyceum/FeynmanTeachBack.tsx`):**
     - Tab in `LyceumInspectorRail` (and `> teach back` in `Ctrl+K`): veils active note prose while user types/dictates their plain-language explanation, streams Hermes evaluation via `stream_council_turn` with distinct `<source_material>` and `<user_explanation>` fences, and parses a resilient 4-section Scorecard (*Clarity, Jargon Crutches, Missing Links, Edge Cases*, with raw Markdown fallback) + 1-click **Add Gap to Mastery Ladder**.
   - **4-Rung FSRS Mastery Ladder (`src/mastery/MasteryDrillModal.tsx`):**
     - Full modal (`aria-modal`, `occludesWebview: true`) + Home 5-Min Interleaved Drill card calling Rust `mastery_*` IPC commands. Supports Rungs 1–4 (`Recall`, `Contrast`, `Transfer`, `Defend`), keyboard ratings `1`–`4`, explicit "Advance Rung" toggle on `Good`/`Easy`, and optional grounded Hermes prompt for Rungs 3–4 (degrades gracefully offline to self-prompting).

4. **Slice 4 — Conclave Council Critique, MCP Trust UI, Playbooks, Telemetry, Focus Timeline & Weekly Digest (Tiers 2, 4, 8):**
   - **Conclave Council Mode (`src/conclave/ConclaveCouncil.tsx` inside `ChatRoom.tsx`):**
     - Header mode toggle: **Chat** | **Council Critique** (using `wornName("Chat", "chat", paint)`).
     - Pick 2–3 registered Hermes agents + role lens per seat (*Architect*, *Skeptic*, *First-Principles*, *Custom*) -> parallel `stream_council_turn` calls -> side-by-side live streaming columns with per-seat Stop buttons -> 1-click **Synthesize Verdict** -> **Promote to Lyceum Note** or **Create Board Card**.
   - **MCP Trust UI, Playbooks & Telemetry (`src/settings/McpSection.tsx`, `src/conclave/agentPlaybooks.ts`):**
     - Extends existing `McpSection.tsx` with **MCP Trust Policy** selector (`Standard`, `Boards & Calendar Only`, `Read-Only`), optional **Per-Agent MCP Token** generator/revoker (copy-once modal, never re-displayed after close), and **Homelab Token & Session Telemetry** card (`agent_telemetry_summary`).
     - **Reusable Agent Playbooks:** Editable preset library (`Break Card into Subtasks`, `Critique Note Assumptions`, `Compare Against Library`, `Draft Test Plan`) stored in `localStorage` (cap 30, label `<= 120` chars, prompt `<= 4000` chars, prototype-key stripped) launchable from `DeskContextMenu` or toolbars.
   - **Focus Daily Timeline, Shutdown Ritual & Weekly Digest (`src/focus/focusModel.ts`, `src/focus/FocusTimeline.tsx`, `src/focus/ShutdownRitualModal.tsx`, `src/desk/weeklyDigest.ts`):**
     - Bounded `localStorage` sitting-history ring buffer (`desk-focus-sitting-history-v1`, max 500 entries, 30-day retention, label `<= 200` chars, prototype-key stripped) recording `{ id, startedAt, endedAt, durationMin, mode, label }` on every completed Pomodoro or Flow Stopwatch log.
     - **Daily Focus Timeline:** 24h/active-day visual strip + best-hour indicator computed from sitting history.
     - **Shutdown Ritual Modal:** 3-step modal reviewing today's sittings, clearing completed items from `desk-focus-today-queue` while carrying open ones forward, and appending a formatted daily summary directly via `DeskHost` (`vaultWriteNote` on the first mounted vault's daily note path, or `saveDraftMeta` local draft fallback if no vault is mounted).
     - **Weekly Synthesis Digest:** Computes 7-day completed cards, hours focused (from sitting history), reading sittings, and mastery items reviewed (`last_reviewed_at >= 7d ago`) -> formatted Markdown with 1-click **Copy** or **Save to Lyceum Vault**.
   - **Shared Lyceum/Library Typography Comfort:** Shared prose measure (`60ch` / `68ch` / `76ch`, default `68ch`) persisted in `localStorage` (`desk-prose-measure`) layered cleanly on top of existing `applyTextSize` (`small`/`default`/`large`), plus `prefers-reduced-motion` compliance.

### Explicitly Out of Scope (Queued as Phase 12 Heavy-Infra Cards on User's Boards)
- Live Read-Only Proxmox CalDAV Mirror (`#27`)
- Interactive Canvas Knowledge Graph (`#132`), `![[Note#Heading]]` Transclusion (`#137`), KaTeX Math (`#134`)
- EPUB Inline Persistent DOM Highlights (`#156`), OPDS / Calibre-Web 1-Click Download Sync (`#149`), Styled PDF/EPUB Export (`#141`)
- Homelab Scheduled Cron Monitor (`#57`) & Offline Laptop Outbox (`#64`)
- Monolithic room file decompositions (`BoardsRoom.tsx`, `FocusRoom.tsx`, `Calendar.tsx`, `ChatRoom.tsx`) & Full Sync Conflict Diff Modal
- Encrypted `.vdesk` Full Backup/Restore (`#32`)

---

## 2. Data Schema, Sync & IPC Contracts

### 2.1 SQLite Migration `v37` & FSRS-Lite (`core/src/db/schema.rs`, `core/src/db/mastery.rs`)
```sql
CREATE TABLE IF NOT EXISTS mastery_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sync_id TEXT UNIQUE,
    sync_hlc TEXT,
    deleted_at TEXT,
    title TEXT NOT NULL,
    prompt TEXT NOT NULL,
    reference_answer TEXT NOT NULL DEFAULT '',
    source_ref TEXT NOT NULL DEFAULT '',
    rung INTEGER NOT NULL DEFAULT 1 CHECK (rung BETWEEN 1 AND 4),
    stability REAL NOT NULL DEFAULT 1.0,
    difficulty REAL NOT NULL DEFAULT 5.0,
    reps INTEGER NOT NULL DEFAULT 0,
    lapses INTEGER NOT NULL DEFAULT 0,
    due_at TEXT NOT NULL,
    last_reviewed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mastery_items_due ON mastery_items(due_at) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_mastery_items_sync_id ON mastery_items(sync_id);
```
- **DTOs (`#[serde(rename_all = "camelCase")]`):**
  - `MasteryItem`: `{ id, title, prompt, referenceAnswer, sourceRef, rung, stability, difficulty, reps, lapses, dueAt, lastReviewedAt, createdAt, updatedAt }`.
  - `MasteryItemInput`: `{ id?: i64, title: String, prompt: String, referenceAnswer?: String, sourceRef?: String, rung?: i64 }`.
  - `MasteryItemPayload` (SyncCodec): `{ title, prompt, reference_answer, source_ref, rung, stability, difficulty, reps, lapses, due_at, last_reviewed_at, created_at, updated_at }`.
  - `AgentTelemetryRow` (`#[serde(rename_all = "camelCase")]`): `{ agentId: i64, turnCount: i64, totalPromptTokens: i64, totalCompletionTokens: i64, avgElapsedMs: i64 }` — aggregated directly in SQL from `agent_messages` (`WHERE role = 'assistant'`) discrete columns `prompt_tokens`, `completion_tokens`, `elapsed_ms`.
- **SyncCodec & Sync Server:**
  - Append `"mastery_items"` to `SYNCED_TABLES` (16 total) and include `mastery_items` in `backfill_sync_ids`.
  - Add `EntityType::MasteryItem` (`as_str() => "mastery_item"`, `topo_tier() => 1`) and `"mastery_item"` in `sync-server/src/sync.rs` `ALLOWED_ENTITY_TYPES`.
  - Conflict policy: **HLC LWW**. `delete_mastery_item` sets `deleted_at` tombstone and enqueues sync delete delta.
  - Fail-closed validation on `MasteryItemPayload` and `upsert_mastery_item`:
    - `title`: trimmed non-empty, `<= 240` chars; `prompt`: trimmed non-empty, `<= 4000` chars; `reference_answer <= 8000` chars.
    - `source_ref`: `""` or matches `^card:#[1-9][0-9]*$`, `^book:[a-zA-Z0-9_-]{1,64}$`, or `^note:[^\0\r\n\\]{1,480}$` with zero `..` segments, no leading `/`, and no `%2e%2e`/`%2f`/`%5c`.
    - `rung` in `1..=4`; `stability` finite in `0.5..=36500.0`; `difficulty` finite in `1.0..=10.0`; `reps >= 0`, `lapses >= 0`.
    - `due_at`, `created_at`, `updated_at`, optional `last_reviewed_at`, and `now_iso` validated as RFC 3339 UTC (`chrono::DateTime::parse_from_rfc3339`).
- **Authoritative Deterministic FSRS-Lite Formula (`core/src/db/mastery.rs`, mirrored only in `previewAdapter.ts`):**
  - `MasteryRating`: `Again = 1`, `Hard = 2`, `Good = 3`, `Easy = 4`.
  - `Again (1)`: `lapses = lapses.saturating_add(1)`, `reps = 0`, `stability = (stability * 0.5).max(0.5)`, `difficulty = (difficulty + 1.0).min(10.0)`, `interval_days = 1`.
  - `Hard (2)`: `reps = reps.saturating_add(1)`, `stability = (stability * 1.2).clamp(1.0, 36500.0)`, `difficulty = (difficulty + 0.3).min(10.0)`, `interval_days = stability.round().max(1.0) as i64`.
  - `Good (3)`: `reps = reps.saturating_add(1)`, `stability = if reps == 1 { 2.0 } else { (stability * 2.1).clamp(1.0, 36500.0) }`, `difficulty = (difficulty - 0.1).max(1.0)`, `interval_days = stability.round().max(1.0) as i64`.
  - `Easy (4)`: `reps = reps.saturating_add(1)`, `stability = if reps == 1 { 4.0 } else { (stability * 2.8).clamp(1.0, 36500.0) }`, `difficulty = (difficulty - 0.5).max(1.0)`, `interval_days = stability.round().max(2.0) as i64`.
  - `due_at = (now + Duration::days(interval_days)).to_rfc3339()`, `last_reviewed_at = Some(now.to_rfc3339())`.
  - If `advance_rung && matches!(rating, Good | Easy) && rung < 4`, `rung += 1`.
  - `upsert_mastery_item`: when `id: Some(existing_id)`, updates metadata while **preserving** FSRS state.
- **Store Verbs (`docs/store-verbs.md` updated in same commit):** `list_mastery_items`, `list_due_mastery_items`, `upsert_mastery_item`, `record_mastery_review`, `delete_mastery_item`, `agent_telemetry_summary`.

### 2.2 Cryptographic MCP Trust Policy (`src-tauri/src/mcp/trust.rs`)
- Shared `Arc<McpTrustStore>` (`RwLock`) managed in Tauri state AND held by `McpState` so live changes & revocations take effect immediately without listener rebind.
- Persisted atomically (`create_new` `0o600` + `sync_all` + `rename`, arch-aware `O_NOFOLLOW` on read) in `<app_data_dir>/mcp_trust.json` (never synced; max 64 agent entries). Stores **only SHA-256 hex digests** (`token_sha256`), never plaintext tokens.
- `McpTrustTier` (`#[serde(rename_all = "snake_case")]`):
  - `standard` (default): `ToolClass::Read` + `ToolClass::Write` execute; `ToolClass::Confirm` queues in `ProposalEngine`.
  - `boards_calendar_write`: `ToolClass::Read` allowed; writes allowed **only** for this exact static allowlist (verified against `src-tauri/src/mcp/tools.rs:build_catalog()` by unit test):
    `create_board_with_columns`, `add_board_card`, `add_board_card_with_details`, `update_board_card`, `move_board_card`, `place_board_card`, `set_board_card_date`, `set_board_card_time`, `set_board_card_description`, `set_board_card_type`, `set_board_card_cadence`, `set_board_card_assignee`, `set_board_card_priority`, `set_board_card_completed`, `set_board_card_reminder`, `set_board_card_diablo_mark`, `dismiss_board_card_reminder`, `restore_board_card`, `add_board_card_assignee`, `upsert_mirrored_card`, `sync_kanban_snapshot` (ONLY when `matches!(args.get("archive_missing"), None | Some(Value::Null) | Some(Value::Bool(false)))`), `add_calendar_event`, `update_calendar_event`.
    Explicitly **denies** `archive_board_card`, `remove_board_card_assignee`, `set_board_card_assignees`, `sync_kanban_snapshot` with non-false `archive_missing`, all `ToolClass::Confirm` tools, and all non-Board/Calendar write tools with `"MCP tool denied by boards_calendar_write trust policy"`.
  - `read_only`: allows only `ToolClass::Read`; denies all `Write` and `Confirm` tools with `"MCP tool denied by read_only trust policy"`.
- **Caller Plumbing & Cascade Delete:** `reject_transport` compares `sha256(presented_token)` in constant time against `agent_tokens` first (returning `McpCaller { agent_id: Some(id), tier }`) and then legacy shared `mcp-token` (returning `McpCaller { agent_id: None, tier: global_tier }`), threading `McpCaller` into `handle_post -> call_tool -> dispatch`. Creating a token validates `agent_id` exists in SQLite and overwrites any prior token for that `agent_id`. `delete_agent` (`commands/conclave.rs`) and `delete_agent_guarded` (`mcp/proposals.rs`) cascade-revoke the deleted agent's token.
- `McpTrustPolicyView` (`#[serde(rename_all = "camelCase")]`): `{ globalTier, agentTokens: Array<{ agentId, tier, createdAt }> }` (zero plaintext tokens).

### 2.3 Ephemeral Council `TurnTarget` & IPC (`src-tauri/src/turn_engine.rs`, `src-tauri/src/commands/conclave.rs`)
- Remove `Copy` from `TurnTarget` (`#[derive(Debug, Clone, PartialEq, Eq)]`); add `Council { session_id: String, agent_id: i64 }` with `key(&self) => format!("council:{session_id}:{agent_id}")`.
- Update `TurnTarget` in `src/conclave/turnRegistryReducer.ts` (`| { kind: "council"; sessionId: string; id: number }`), `parseTargetKey`, `formatTargetKey`, and `TARGET_KEY_RE`.
- Exact IPC command:
  `stream_council_turn(turn_id: String, session_id: String, agent_id: i64, role_lens: String, prompt: String, on_event: tauri::ipc::Channel<hermes::AgentStreamPayload>) -> Result<(), String>`
  - Gated by `app_lock.require_unlocked()?`.
  - Validates `turn_id` (non-empty `<= 64` chars), `session_id` (`^[a-zA-Z0-9_-]{1,64}$`), `agent_id > 0`, `role_lens` (`<= 200` chars, no control chars), `prompt` (`<= 64 KiB`).
  - Caps `<= 3` concurrent active seats per `session_id` and `<= 6` total active council runs globally.
  - Passes `session_id: None` to `stream_turn_async`, auto-denies any `ApprovalRequestPayload` received on a council run, never mutates `agent_messages` or `hermes_session_id`, and is cancelled in `local_lock_lock_now`.

### 2.4 Audiobook Bookmarks & Server-Side Detach Undo (`src-tauri/src/library_adler.rs`)
- `AudioBookmark` (`#[serde(rename_all = "camelCase")]`): `{ id: String, trackIndex: usize, positionSeconds: f64, label: String, createdAt: String }`.
- `BookAudiobookState`: add `#[serde(default)] pub audio_bookmarks: Vec<AudioBookmark>` (cap `MAX_AUDIO_BOOKMARKS = 500`, `position_seconds.is_finite() && >= 0.0`, `label <= 240` chars).
- Server-side undo stash in `LibraryAdlerStore`: `Mutex<Option<DetachedAudiobookUndo>>` (CSPRNG 32-hex `token`, 15s TTL, cleared in `local_lock_lock_now` and on `delete_book`/`library_adler_delete_book`). `library_detach_audiobook` returns `DetachAudiobookResult { book: BookAdlerState, undoToken: String }`; `library_undo_detach_audiobook(token: String) -> Result<BookAdlerState, String>` compares `token` in constant time and re-verifies `book_id` exists in SQLite before restoring.

### 2.5 Exact `DeskClient` / Tauri IPC / `DeskHostEvents` Inventory (all mirrored in `previewAdapter.ts`)
- **Mastery:** `listMasteryItems(limit?)`, `listDueMasteryItems(nowIso, limit?)`, `upsertMasteryItem(input)`, `recordMasteryReview(id, rating, advanceRung, nowIso)`, `deleteMasteryItem(id)`.
- **MCP Trust & Telemetry:** `mcpTrustGetPolicy() -> Promise<McpTrustPolicyView>`, `mcpTrustSetGlobalTier(tier)`, `mcpTrustCreateAgentToken(agentId, tier) -> Promise<{ agentId, tier, token }>`, `mcpTrustRevokeAgentToken(agentId)`, `agentTelemetrySummary() -> Promise<AgentTelemetryRow[]>`.
- **Council / Ephemeral Turn:** `streamCouncilTurn(turnId, sessionId, agentId, roleLens, prompt, onEvent) -> Promise<void>`.
- **Audiobook Bookmarks & Undo:** `libraryDetachAudiobook(bookId) -> Promise<DetachAudiobookResult>` (updated callers in `Reader.tsx` & tests), `libraryAudiobookAddBookmark(bookId, trackIndex, positionSeconds, label) -> Promise<BookAdlerState>`, `libraryAudiobookDeleteBookmark(bookId, bookmarkId) -> Promise<BookAdlerState>`, `libraryUndoDetachAudiobook(token) -> Promise<BookAdlerState>`.
- **`DeskHostEvents` (`src/desk/types.ts` + `src/desk/eventBus.ts`):** Add `"vox-bell": VoxBellEventPayload` (`{ id, category: "agent" | "mcp" | "focus" | "sync" | "system", severity: "info" | "warn" | "error", title, detail, jumpRoute?: string, createdAt }`).

---

## 3. UI Surface Contract (`skills/ui-ux-standards/SKILL.md`)

1. **Command Palette (`Ctrl+K` / `Cmd+K`):** Centered modal (`max-w-2xl`, `role="dialog"`, `aria-modal="true"`, `occludesWebview: true`), `ArrowUp/Down/Enter/Esc` focus restoration, fuzzy search + `>` actions + `+ ` NL Quick-Capture with live parsed chips.
2. **Vox Bell & Quiet Mode:** Status Bar popover (`WidgetPopover` with `aria-modal` + `occludesWebview: true`), category filters, Quiet Mode toggle (auto-enabled on Focus start), Clear All, 1-click Jump.
3. **Lyceum First Principles & Teach-Back (`LyceumInspectorRail.tsx`, widened to `w-72`):** Tabs for Outline, Links (with cross-room Backlinks), History, **Lenses**, and **Teach-Back**. Outputs render as collapsible Dialectical Margin Cards / 4-metric Feynman Scorecard with 1-click Promote.
4. **Library Adler Coach, Quote-to-Lyceum, Audio Bookmarks & Roundtable (`AdlerStudyRail.tsx`, `ReadingCarrel.tsx`, `AthenaeumHall.tsx`):** Level-aware Coach actions, Rule 11–15 `criteria.length > 0` guard on `"disagree"`, Quote-to-Lyceum with empty reflection box, clickable `[mm:ss]` Audio Bookmarks, and Citation-Only Roundtable inside existing `Syntopical Topics`.
5. **Conclave Council Mode (`ChatRoom.tsx` + `ConclaveCouncil.tsx`):** Chat | Council Critique toggle (`wornName("Chat", "chat", paint)`), 2–3 parallel streaming seats with individual Stop buttons, 1-click Synthesize Verdict -> Promote to Note/Card.
6. **Home Cockpit & Mastery Drill (`Home.tsx`, `MasteryDrillModal.tsx`):** Live Focus Vigil tile, Continue Reading/Writing, 5-Min Mastery Drill card + full 4-rung modal (`aria-modal`, `occludesWebview: true`), Due Decision Reviews, shared Rust-backed Homelab Health, 1-Click Morning Briefing.
7. **Focus Timeline, Shutdown Ritual & Weekly Digest (`FocusRoom.tsx`):** Daily Timeline strip + best-hour indicator, 3-step Shutdown Ritual modal, Weekly Synthesis Digest export.
8. **Universal Context Menu & Unified Undo:** Shared `src/components/ui/context-menu.tsx` across all rooms; 8-second `CommandUndoToast` unified with `BoardsRoom` `Ctrl+Z` (including migrated `complete`/`create` actions).

---

## 4. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

- **App Lock Gate:** Every new IPC command enforces `app_lock.require_unlocked()?`. `local_lock_lock_now` cancels active runs (including council runs) and clears `DetachedAudiobookUndo`; `desk://vox-bell` emissions are suppressed while locked; `VoxBell` `sessionStorage` is purged on both `lockDeskNow` and locked startup (`loadBootState`).
- **Prompt-Injection & Citation Grounding:** All Slice 3/4 Hermes prompts use `sanitizeFencedBlock(text, tagName)` (fixed-point tag+attribute + backtick stripping, 24 KiB cap). Desk UI never mutates vault/DB without explicit user click; `TurnTarget::Council` passes `session_id: None` and auto-denies any `ApprovalRequestPayload`; Hermes-side MCP mutations remain strictly governed by the agent's MCP Trust Policy (users can bind a `read_only` per-agent MCP token for strict read-only analysis agents).
- **MCP Auth & Least Privilege:** SHA-256 token digests stored `0600` (atomic `create_new` + `sync_all` + `rename`), constant-time verification, server-side identity binding, explicit static allowlist verified by unit test, `read_only` blocks all writes, cascade-revoke on agent delete.
- **Filesystem & Path Safety (`#73`):** Arch-aware `O_NOFOLLOW` + post-open `is_file()` in `audiobook.rs`; fixed generic error strings in `audiobook.rs` and `commands/focus.rs`; vault writes reuse canonicalized `vault_write_note`.
- **Zero Untrusted HTML / Zero New npm Packages:** All entity links, Margin Cards, and Scorecards render via React JSX / `<Markdown>`. `VoxBell` `jumpRoute` validated by strict internal route regex.
- **Local Hygiene:** `mcp_trust.json`, `VoxBell`, `CommandUndo`, and `localStorage` custom modes/playbooks/sittings are local-only, bounded, prototype-key stripped, and redacted via `sanitizeDiagnosticsText`.

---

## 5. Testing & Verification Surface

- `cargo test --manifest-path core/Cargo.toml`: `v37` migration, `mastery_items` CRUD, FSRS-lite deterministic test vectors (`Again`/`Hard`/`Good`/`Easy` + rung 1..=4 + `saturating_add`), `SyncCodec` round-trip & fail-closed validation (`source_ref`, `rung`, NaN stability, `now_iso`, `last_reviewed_at`), `agent_telemetry_summary`.
- `cargo test --manifest-path sync-server/Cargo.toml`: `ALLOWED_ENTITY_TYPES` accepts `"mastery_item"` and rejects unknown types.
- `cargo test --manifest-path src-tauri/Cargo.toml`: `mcp/trust.rs` SHA-256 constant-time token resolution + live revocation + cascade-delete + unit test asserting every `boards_calendar_write` allowlisted name exists in `build_catalog()` + `archive_missing` fail-closed check + `read_only` denial; `TurnTarget::Council` validation/cap/auto-deny-approval/lock-cancel; `library_adler.rs` audio bookmarks + server-side `undo_detach_audiobook` TTL/deleted-book/lock-clear; `audiobook.rs` `O_NOFOLLOW` + `is_file()` + generic errors (`#73`).
- `bun test` + `bun run build`: unit tests for `quickCapture.ts`, `entityLinks.ts`, `promptFence.ts` (including tag-attribute bypass tests), `firstPrinciples.ts`, `adlerCoach.ts`, `voxBell.tsx`, `commandUndo.tsx`, `workspaceModes.ts`, `focusModel.ts` sitting history, `weeklyDigest.ts`, `turnRegistryReducer.ts` council keys, and `previewAdapter` parity.
- `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` -> `0 findings`, plus single-pass two-axis `code-review`.
