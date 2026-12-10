# Stranger-Read Report — `docs/specs/phase-6-3-rooms-conversation-lyceum.md`

## Fence
- **IS:** Structural deepening and live bug fixes in `src/ChatRoom.tsx`, `src/AgentDrawer.tsx`, `src/conclave/`, `src/Shell.tsx`, `src/App.tsx`, `src/BoardPane.tsx`, `src/BoardKeys.tsx`, `src/boards/BoardsRoom.tsx`, `src/boards/BoardTargetPicker.tsx`, `src/Writer.tsx`, `src/Reader.tsx`, `src/Home.tsx`, `src/FocusRoom.tsx`, `src/lyceum/`, `src/library/ReadingCarrel.tsx`, `src/library/AdlerStudyRail.tsx`, `src/components/EmbeddedWebviewDock.tsx`, `src/hooks/use-global-shortcuts.tsx`, `src/desk/previewAdapter.ts` (in-memory vault test support), `src/markdown.tsx`, and `src/markdown/parser.ts`.
- **IS NOT:** New `Boards` features or universal context menu, new Obsidian-style inline Linux browser UX for `Lyceum`/`Library`, Rust backend changes (Wave 1), or new npm packages.

---

## Round 1 — 2026-12-10

**Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed).

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Summary | Triage |
| --- | --- | --- | --- | --- |
| W3-R1-01 | Blocker | Hostile | `Local App Lock` (`handleLockNow`) locks Rust before unmounting `<Shell>`, rejecting unmount webview `close()`. | **Fix** (close webviews before `localLockLockNow()` in §2 + Rust close-on-lock in Wave 1) |
| W3-R1-02 | Blocker | Naive, Skeptic, Hostile | `DismissStackProvider` is a non-reactive ref mounted inside `Shell` (missing `McpApprovalHost`, `calibreSettingsOpen`, compact `AdlerStudyRail`) and mixes non-occluding layers (`activeTurnStop`, `home-capture-focus`, slash menus). | **Fix** (lift `DismissStackProvider` in `App.tsx`, add reactive `useWebviewOcclusionCount()` + `occludesWebview`, updated §2) |
| W3-R1-03 | Blocker | Hostile | `isSafeHttpUrl` allowing `mailto:` is a scheme-confusion bypass and creates silent dead clicks in Lyceum/AgentDrawer; preview `open()` lacked `isSafeHttpUrl` check. | **Fix** (strict `http:`/`https:` only + empty credentials in §2 & §4) |
| W3-R1-04 | Blocker | Naive, Skeptic, Hostile | Wave 2 `DeskHost` / `TurnEngine` prerequisite & Fence file list (`BoardTargetPicker` path conflict, missing `Home`/`FocusRoom`/`AdlerStudyRail`/`use-global-shortcuts`/`previewAdapter` vault stub) needed locking down. | **Fix** (added explicit Wave 2 prerequisite, complete Fence, `src/boards/BoardTargetPicker.tsx`, and `previewAdapter` vault stub in §3) |
| W3-R1-05 | Blocker | Naive, Hostile | `ConversationThread` missing extension props (`@mention`, chip/retry slots, slash delegation, `system` + `archive` modes), multi-instance `useDismissLayer` ID collisions, `Esc`-closes-search bug, per-thread 200-`<mark>` budget, raw draft rollback rules, and `srcDoc` CSP meta. | **Fix** (updated §1 & Trust Boundary) |
| W3-R1-06 | Blocker | Naive, Skeptic, Hostile | `LyceumWorkspace` missing full interface + single-flight save lock, trailing dirty flush, TOCTOU-safe `"Keep Mine"` (`incomingMtimeMs`), `null` frontmatter deletion on `"Apply Disk"`, non-silent unmount error reporting, and queued `applyAgentAction` across lazy `CodeMirrorEditor` (with named-export adapter & `ErrorBoundary`). | **Fix** (updated §3) |
| W3-R1-07 | Major | Naive, Skeptic, Hostile | `src/markdown/parser.ts` needs true $O(N)$ inline scanning (no $O(N^2)$ `[` DoS), `h1..h4` + 0-based `lineIndex` + `fenceAt` + `checked` + custom callout title + unified `-{2,}` tables, keeping `src/markdown.tsx` at root. | **Fix** (updated §4) |
| W3-R1-08 | Major | Naive, Skeptic, Hostile | `BoardTargetPicker` must separate cascading Board+Column selector with custom `onSubmit(boardId, columnId)` from optional `createBoardCardWithDescription` (`max(id)` in `columnId`). | **Fix** (updated §3) |
| W3-R1-09 | Major | Naive, Hostile | Lazy `AgentDrawer` & `OnboardingWizard` need `<ErrorBoundary>` + `<Suspense>` fallbacks; reunited `BoardPane` needs `boardId === null` & deleted-active-board recovery, explicit loading/error states, `<= 640px` collapsible drawer, and `aria-modal="true"` on `BoardPalette`/`ShortcutOverlay`. | **Fix** (updated §2 & UI Surface Contract) |

**Round 1 Verdict:** Needs Round 2 verification (all Blockers/Majors fixed autonomously; 0 Hand-Backs).

---

## Round 2 (Final) — 2026-12-10

**Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed).

### Real Fixes Applied to `docs/specs/phase-6-3-rooms-conversation-lyceum.md`
1. **Sandboxed Preview & HITL Occlusion Blockers:** Added pure `buildSandboxedPreviewSrcDoc` (`src/conclave/previewSrcDoc.ts`) stripping `<meta http-equiv="refresh">`/`<base>`/`<script>`/`<iframe>`/`<object>`/`<embed>`, enforcing 256 KiB cap, injecting full CSP inside deterministic `<head>`, and adding `referrerPolicy="no-referrer"`. Assigned unique internal registration tokens in `DismissStackProvider.register()` + `useId()` in `ConfirmDialog`/`ProseCompareModal`, switched `pickHighestDismiss` to LIFO (`>=`), defaulted `occludesWebview: true` only at `>= blockingModal` (explicitly opting in `AgentDrawer`, mobile `Sidebar` `<Sheet>`, `calibreSettingsOpen`, compact `AdlerStudyRail`), and force-reconciled `setVisible(occlusionCount === 0)` after every `open()`/`openNow()` resolution.
2. **LyceumWorkspace & ProseCompareModal Safety:** Separated `ProseCompareModal`'s `onDismiss` (`Esc`/`X`, no disk write) from explicit `onKeep` button; chained `pendingResave` only on save success; keyed conflicts per `docKey`; routed `"keep-mine"` through `inFlightSaves`; bound queued editor actions to `{ paneId, targetDocKey }` with drain-time `readOnly` re-check; expanded `previewAdapter.ts` in-memory Vault CRUD (`vaultCreateNote`, `vaultListFiles`, `vaultSetReadOnly`, `vaultUnmount`, monotonic `mtime_ms`, `read_only` & path-traversal guards).
3. **ConversationThread, Markdown, BoardTargetPicker & Shell Hygiene:** Specified full `ConversationThread` props (`draftRequest`, `searchOpen`, `error`, `boardDropVariant`, `contextPrefix`, `reasoning`, `try/catch` on `onSend`, StrictMode-safe per-message `maxHighlightMarks`, `DISMISS_PRIORITY.searchBar = 275`, `!event.shiftKey` on `Ctrl+F`, default `host.openExternalUrl` on `<a>` clicks); required strictly $O(N)$ `tokenizeInline` even on hit-then-reject inputs + block/table/highlight caps + `LocalBookViewer` TOC from `parseMarkdownBlocks` + never emitting `<img>` for `![alt](url)`; composed `BoardTargetPicker` inside `BoardDropPicker` with selection-only mode for `Home` and monotonic `listColumns` sequence guard; generalized `<ErrorBoundary>` from `RoomErrorBoundary`, exported re-entrancy-guarded `lockDeskNow(host)`, added accessible `<= 640px` `BoardPane` dialog drawer + `aria-modal` on `ChatRoom.tsx:1981` + `!hasBlockingModal()` on `Writer.tsx:873`.

### Filed `goldfish-followup` Issues
None (all Round 2 Blockers and Majors resolved directly in the spec).

**Spec Hygiene Gate:** Clean (zero process residue, zero open working rules).
**Pass.**
