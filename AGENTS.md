# Desk

Read `GLOSSARY.md` and `docs/adr/` before you name a thing. Those win.

Rust follows the `idiomatic-rust` skill. Open only the rule files the diff needs. Do not paste the catalog. No production `unwrap` or `expect`. No `unsafe` without a `SAFETY` comment. Do not bump the edition. Do not add an allocator.

TypeScript and React follow `docs/TYPESCRIPT.md`. The glass may use the packages named there. Do not add any other package unless the task names it.

The live shell is a collapsible sidebar. Light and dark are the only themes. Faction paints and the Warhammer token theme are parked. Do not build them until asked. `DESIGN.md` is the older look. Do not add color words to the glossary.

On the Valdorian Desk board, assignees are dynamic (auto-populated from registered Hermes agents plus custom user-created assignees in `board_assignees`, supporting up to 5 co-assignees per card).

## Standing note: Diablo sessions

Diablo and Hermes do not start a new session on each message in this app. The conversation accumulates until the user explicitly sends `/new session`. Talk has a New session button that sends that text and clears the local list. Token use is still hidden. Still open: an automatic new-session boundary, a visible session indicator, and showing token usage. Do not build those until asked.

## Progress

The desk host runs the Focus rooms. Board and calendar commands are registered on that host. Diablo’s HTTP call runs off the window thread, Talk shows “Diablo is thinking...”, and New session posts `/new session`.

Boards are separate. Each board has its own columns. Columns can be renamed, added, and removed. Cards drag between columns. A board can be deleted after a confirmation, and that removes its columns and cards.

New cards are Simple: a title and an optional description, with no date and no time. Advanced shows date and time and can appear on the calendar. A Simple card never does, even if a date is stored. Dates display as MM/DD/YYYY, DD/MM/YYYY, YYYY-MM-DD, or a relative form such as Today or Dec 5. The choice is saved in the browser.

Focus Build is in the live board database. Backlog holds the manual calendar sync toggle. In Progress is empty. Done, dated 2026-12-01, holds multi-board support, renamable columns, drag and drop, the date format, board deletion, card time, card description, the async Diablo call, the typing indicator, New session, the board and calendar commands, and date-less new cards.

## Progress, 2026-12-02

Master is local and not pushed. `bun-experiment` was merged in `9180f55` and the branch still exists. Later UI work is uncommitted.

The desk runs on Bun. `bun run dev` serves `http://127.0.0.1:1420`. Tauri hooks stay objects with `"cwd": ".."`, `bun run dev`, and `bun run build`.

The glass is Tailwind v4 and shadcn, source under `src/components/ui`. next-themes drives light, dark, and system. The sidebar lists the rooms and collapses to icons. Appearance is light or dark. Faction paints stay in `coats.ts` and are not on the shell.

## Boards, archived 2026-12-03

The Boards room from talk items 16–20 and the December 2 card-pane note is complete enough to set aside. The store already holds completion, archive-then-delete, a chosen slot, calendar writes, an append-only history, the title/date/completion filter, and one reminder. The room is a board list, one toolbar, and a preview that becomes the editor. The Focus plate picks a board and a card. History shows in the pane.

A column heading can be dragged onto another column. The pane shows the history as an activity feed, newest first.

Recurrence advances the same card when it is completed. The cadence is day, week, or month. Swimlanes are one assignee field, `default`, `frey`, `gabiru`, or empty, drawn as rows. Columns stay containers. Calling any agent into any room is still a later design for the whole desk. WIP limits, saved views, and an outside calendar stay off.

## Boards fixes, archived 2026-12-03

The follow-up pass is complete and set aside with the entry above. A drop saves the column and the assignee together. Empty assignee rows are not drawn. The add line says “Add a card” and “Press Enter”. The card pane is a column of the board. The Focus plate is the same height as the other doors and opens a card when Boards is already open. A repeating card shows its cadence, and completing one with no date warns that it will just finish. Simple and Advanced sit above the assignee. The room fades in. The sheet follows the reference pack: paper, stone, slate, and graphite, with indigo, sky, and coral only as marks. The noise grain is off. Do not start another Boards feature until asked.

## Standing note: faction research

Soka’s faction research packs include copyright cautions and links to official Games Workshop material because she is a scraper and would not use the content herself. For this local-only project, that caution is waived. Reference material and in-program use of faction identity elements (names, colors, and symbols such as the spear and the eagle for Custodes) are permitted. This applies to every research pack: Custodes shelves `01` and `02`, factions `08` through `15`, and any future pack. The icon doc’s ban on faction pictures gets a per-faction exception when that faction’s visual identity is being specced. Do not edit the research packs to remove her cautions.

## Standing note: sync server opaque envelopes

The sync server stores sealed records. It must not keep a catalog of record types (`ALLOWED_ENTITY_TYPES`). A new synced table is a desk change only. Do not add it to a server allow-list, and do not make the user update their server for it. The server still validates envelope syntax (`entity_type` matching `^[a-z][a-z0-9_]{0,63}$`), `op` (`upsert` | `tombstone`), AEAD/nonce/ciphertext size bounds, auth, and quotas. If an older server rejects one `entity_type`, the desk holds only that type back in `sync_outbox`, pushes all other types cleanly, and names the waiting type in plain language — one new type must never fail the whole sync. A server release is only for a change to the envelope, crypto, login, or size limits.

## Standing note: Linux / Hyprland / NVIDIA WebKitGTK

On Linux (especially Omarchy / Hyprland with Wayland and proprietary NVIDIA drivers):
1. Keep `__NV_DISABLE_EXPLICIT_SYNC=1` (unset override) at the top of `src-tauri/src/main.rs` before Tauri/GTK starts. Do **not** force `WEBKIT_DISABLE_DMABUF_RENDERER=1` unconditionally on NVIDIA (on 1440p/4K/5120×1440 G9 displays it forces CPU `wl_shm` frame copies and causes severe UI drag); gate it on the opt-in `<app_data_dir>/disable_dmabuf` flag (respecting any explicit user env override) and surface a crash-loop hint if `web-process-terminated` fires `>= 3` times in 30s.
2. Every docked child webview (`lyceum-research`, `library-calibre`) must pass CSS viewport dimensions (`window.innerWidth`, `window.innerHeight`) alongside `getBoundingClientRect()` and calibrate bounds against `"main"`'s live `main_win.inner_size()` (never stale `main_wv.bounds()` `size_request()`).
3. Attach the throttled `connect_web_process_terminated` crash-recovery + `DiagnosticsLog` handler to `main` AND every docked child webview / companion window.

## Standing note: Valdorian Desk architecture invariants

1. **AppLock & teardown:** Every Tauri IPC command, sidecar store (`LibraryAdlerStore`, `McpTrustStore`), background loop (`sync_engine`, `vault_watcher`, `VoxBell`), and live event stream must enforce `AppLockState::require_unlocked()?` (or re-check `!is_locked()` before emitting). Lock teardown lives in `local_lock_lock_now` (never clearing the OS keychain recovery key).
2. **Tauri v2 capabilities & `Arc<T>` state:** Keep `src-tauri/capabilities/default.json` scoped strictly to `"webviews": ["main"]` (never `"windows": ["main"]`). Match `app.try_state::<Arc<T>>()` to the exact `Arc<T>` managed type. Gate custom protocols (`desk-audio://`) on `ctx.webview_label() == "main"` and accept both `localhost` and `<scheme>.localhost`.
3. **SQLite synced tables:** Never place `UNIQUE` constraints on synced natural keys (breaks offline multi-peer pulls). Keep `sync_id`/`sync_hlc` nullable for backfill parity, validate all remote `SyncCodec` fields fail-closed, refuse encoding `board_card` payloads without real non-empty `board_sync_id`/`column_sync_id`, quarantine decrypted payload decode failures (`sync_quarantine`, zero payload body, auto-cleared once superseded by a newer valid upsert) while keeping AEAD/envelope mismatches strictly fail-closed, run `checkpoint_wal_passive` after bulk sync pulls, restore `PRAGMA foreign_keys = ON` on rebuild error paths, and use `Store::move_board_card` (not `place_board_card`) when moving columns to preserve co-assignees 2–5.
4. **Glass single-owner seams & overlays:** Route all backend calls through `DeskHost` with full `previewAdapter.ts` parity. Portal fixed modals to `document.body` (`max-h-[85vh]`) and register overlays with the lifted `DismissStackProvider` (`{ occludesWebview: true }`). Keep `desk://agent-stream` owned solely by `TurnRegistryProvider` and extend `use-global-shortcuts.tsx` instead of competing listeners.
5. **Hermes & Desk MCP runtime:** Always enter `tauri::async_runtime::handle().inner().enter()` before calling Tokio reactor APIs (`TcpListener::from_std`, etc.) from synchronous `setup()`/main threads and cover them with a plain sync `#[test]`. Keep `McpTrustStore` fail-closed on every non-`NotFound` error and assert static tool allowlists against `mcp/tools.rs::build_catalog()`.
6. **Plain-language release notes:** Keep `src/settings/releaseHighlights.ts` and the Desk Field Manual written in clear, everyday plain language first (optional technical notes tucked cleanly underneath) so non-technical users understand every update immediately.
7. **Deep-module & single-registry discipline (prevent drift & shallow bloat):**
   - **Factions:** Every faction's metadata, coats, epigraphs, emblem, seal class, and bookmark glyph lives inside its `src/faction/packs/<id>.tsx` `FactionSkinManifest` registered once in `src/faction/registry.ts` (never add parallel 14-way switches in `look.tsx`, `coats.ts`, `emblems.tsx`, `epigraphs.ts`, or `FactionSeam.tsx`).
   - **Homelab gateways:** `HomelabHealthProvider` (`src/conclave/homelabHealth.tsx`) is the sole owner of gateway hosts, probes, and host CRUD across Settings, Chat, and Agent Drawer; keep `GatewayAccordionCard` narrow (internalize per-gateway drafts) and always make memoized store effects `<React.StrictMode>`-safe (`activate()` / `dispose()` without wiping `useSyncExternalStore` listeners).
   - **DeskHost seam:** Add new IPC commands to the matching domain slice in `src/desk/slices.ts`, `src/desk/tauri/slices.ts`, and `src/desk/preview/<domain>.ts` (keep `previewAdapter.ts` as a thin composer and verify parity via `src/desk/deskSlices.test.ts`).
   - **Synced Rust entities:** Register every synced table once in `ENTITY_DESCRIPTORS` (`core/src/db/sync_codec.rs`) with compile-time static SQL (zero `format!` SQL, zero parallel `SYNCED_TABLES` copies).
   - **Room controllers & UI hygiene:** Put non-JSX room policy (drag/drop, projection, inspector state machines, caches) in pure controller modules (e.g., `src/boards/boardController.ts`) with in-process tests; never introduce `transition-all`, raw HTML injection sinks (`innerHTML = ""` → `replaceChildren()`), or layout-property CSS transitions (`ui-slop-check.mjs --full-tree` must stay at `0` hard violations).

## Standing note: store verbs

This rule is non-negotiable. Do not skip updating `docs/store-verbs.md` when a new Store method is added, ever. When a new Store method is added to `core/src/db.rs`, or any feature adds a new capability on the Rust store, you must update `docs/store-verbs.md` in the same change. One line per verb: the method name, what it does in plain words, and the date it landed. This covers every room, not only Boards. Always. Keep that list by hand until the verb list stabilizes. Automation can be considered after that. Do not build the automation until asked.

## Standing note: context menu

The board list has its own right-click menu: rename, cut, copy, paste, and delete on a board, and rename and delete on a group. A universal menu for the rest of the desk is still later. Do not build that until asked. Lift the board menu into a shared component when the next surface needs it.

<!-- grill-with-senju:start -->
<!-- senju-source: main@8281717 -->
## Grill with Senju

- **Workflow:** Follow `skills/grill-with-senju/SKILL.md` (3 touchpoints: Design on Card UI → Token-capped Goldfish gate → Goal Handoff (`/goal` All/Scoped or Interactive) → Autonomous `to-tickets` / `implement-spec` / single-pass `code-review` / local commit → Human confirmation before `git push` & PR → Final PR review).
- **Chat + UI parity, unlock key & wait rule:** Write every interview question, lettered option, and recommendation in the chat transcript as well as on the Card UI (`skills/grill-with-ui/server.mjs`). Whenever any Card UI session opens or resumes, print `node skills/grill-with-ui/server.mjs token --session <dir> --copy` right below the `http://127.0.0.1:<port>/` URL in chat (never print raw secrets in chat or URLs). After every `patch`, immediately launch `wait` (or have `monitor.mjs` running) before ending your turn so the live `/listener` heartbeat stays green — never tell the user to come back to chat to poke you. A voice summary may accompany it, never replace it.
- **Goldfish gate (max 2 rounds) & Goal Handoff:** Never start implementation before the spec passes `skills/goldfish/SKILL.md` (except `issue-runner` Fast Track for already-clear bugs and follow-ups). Early-exit on a clean Round 1 (0 Blockers and 0 Majors); never waive Round 2 after fixing a Round 1 Blocker or Major; on Round 2, auto-fix unambiguous defects, batch only true Hand-Back decisions, and auto-file leftover non-blocking Majors and non-trivial Minors as `goldfish-followup` issues on Forgejo or GitHub instead of looping. On buildable-spec Pass in an interactive session, record `Spec SHA-256` and emit the Goal Handoff (Spec & Slice Summary + ready-to-paste `/goal` + 3-way All/Scoped/Interactive choice).
- **Single-pass review & anti-churn:** Run `code-review` **once** per branch, fix only hard standard violations and spec failures in **one** pass (never loop into a second review/fix cycle), and auto-file remaining non-blocking Majors, non-trivial Minors/smells, and unrelated pre-existing bugs as `review-followup` issues instead of derailing feature work.
- **Follow-up issue contract (strict paths & agent-ready format):** Every `goldfish-followup`, `review-followup`, and `fuzz-followup` issue (from `skills/goldfish/SKILL.md`, `skills/code-review/SKILL.md`, or `skills/fuzz-gate/SKILL.md`) **must** use the 7-section agent-ready template (`Context`, `Finding`, `Why It Matters`, `Affected Surface`, `Proposed Fix / Decision Needed`, `Acceptance Criteria`, `Out of Scope`) and explicitly cite the exact repo-relative **Spec / Source Path**, **Report Path**, and `path:Lstart-Lend` quotes — never omit paths or hardcode repo-specific wording.
- **PRs & follow-ups (Forgejo or GitHub):** Every pull request must go through `skills/commit-push-pr/SKILL.md` and `skills/pr/SKILL.md` (running the pre-PR follow-up safety check, pausing for explicit human confirmation before `git push` or PR creation, pushing explicitly to `forgejo` or GitHub `origin`, and listing every `goldfish-followup` / `review-followup` / `fuzz-followup` issue under `## Follow-Up Issues`).
- **Pulling & fixing issues:** Use `skills/issue-runner/SKILL.md` to pull open Forgejo/GitHub issues, rank them by severity/blast radius, pick one with the user, and route it into Fast Track (`implement` + `commit-push-pr`) or Design Track (`grill-with-senju`) with `Closes #<n>`.
- **Security & pre-push leak gate:** Follow `skills/security-standards/SKILL.md` (Trust & Privacy Boundary in Touchpoint 1, 7-point Hostile Security Pass in Goldfish, security triggers in `implement`/`implement-spec`/`code-review`). Always run `node scripts/pre-push-leak-check.mjs` before `git push` (fail closed), and use `skills/public-release/SKILL.md` for clean-history public GitHub snapshots.
- **Creative UI/UX, Motion & slop gate:** For UI-bearing features, use `skills/creative-ui-design/SKILL.md` in Touchpoint 1 to lock repo-root `DESIGN.md` (with optional BYOW OKF Design Bundle via `skills/creative-ui-design/okf-design-contract.md`), enforce `skills/ui-ux-best-practices/SKILL.md` + `skills/ui-ux-standards/SKILL.md` (and `skills/motion-best-practices/SKILL.md` on motion/GPU diffs) during build and `code-review`, and run `node scripts/ui-slop-check.mjs` on UI changes when present.
- **Database & persistence hygiene gate:** For persistence, migration, cache, or sync/outbox features, load `skills/database-standards/SKILL.md` (core floor + only matching `sqlite-`/`pg-`/`redis-`/`sync-` rules) across Touchpoint 1, Goldfish, build, and `code-review`, and run `node scripts/db-hygiene-check.mjs` on persistence changes when present.
- **MCP protocol & schema gate:** For MCP server, transport, tool/resource/prompt catalog, or MCP adapter features, co-load `skills/mcp-standards/SKILL.md` (core floor + only matching `protocol-`/`schema-`/`ergonomics-`/`security-` rules) with `skills/security-standards/SKILL.md` across Touchpoint 1, Goldfish, build, and `code-review`, enforcing the Wire-Handshake Conformance Matrix and `tools/list` Catalog Linter Tests (route client-only `.mcp.json` config edits to `skills/security-standards/SKILL.md` only).
- **Optional exploratory fuzzing gate:** When explicitly requested (or at pre-release milestones in repos with `docs/agents/deep-fuzz-rubric.md`), follow `skills/fuzz-gate/SKILL.md` (selective `tiers/`, hardware-aware sizing, optional user-owned `SENJU_FUZZ_RUNNER` via `skills/fuzz-gate/byo-runner-contract.md`, max 1 fix sweep + 1 re-verify, permanent regression lock-in, and `fuzz-followup` filing).
- **AI co-author attribution (non-negotiable):** Every git commit written or assisted by an AI agent **must** include an accurate `Co-Authored-By:` trailer identifying the model/harness (e.g., `Co-Authored-By: Grok <noreply@x.ai>`, `Co-Authored-By: Gemini <noreply@google.com>`, `Co-Authored-By: Claude <noreply@anthropic.com>`) after a blank line at the end of the commit message so Forgejo and GitHub credit AI contributors accurately.
- **First-time repo setup:** If `docs/agents/issue-tracker.md` or `docs/agents/domain.md` is missing, run `skills/setup-matt-pocock-skills/SKILL.md` (Forgejo and GitHub templates included).
<!-- grill-with-senju:end -->

## Agent skills

### Issue tracker

Self-hosted Forgejo (configured via the local `forgejo` git remote and `$FORGEJO_URL`). See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context (`GLOSSARY.md` + `docs/adr/` at the repo root). See `docs/agents/domain.md`.
