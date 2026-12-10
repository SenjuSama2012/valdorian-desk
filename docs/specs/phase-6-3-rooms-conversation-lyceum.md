# Phase 6.3 — ConversationThread, Webview Dock, Shell/Boards Hygiene, LyceumWorkspace & Pure Markdown (Wave 3)

## Goal

Eliminate ~800 lines of duplicated transcript/composer logic across `Chat` and `Agent Drawer`, fix live native-webview IPC spam and stale `BoardPane` synchronization while slimming the eager boot bundle, extract a single-flight testable `LyceumWorkspace` engine (splitting the 559 kB CodeMirror chunk), and extract a true $O(N)$ pure Markdown parser removing the inverted `markdown.tsx` → `conclave` dependency.

**Prerequisite:** Wave 2 (`docs/specs/phase-6-2-glass-seam-onboarding.md`) is merged to `main` before Wave 3 begins, providing `DeskHost` (`useDesk()`, `subscribe()`, `isSafeHttpUrl`) and the deepened `TurnEngine` (`useTurnTarget`, `useTurnAlerts`, `useTurnNavigation`).

## Fence & Out of Scope

- **IS:** Structural deepening and live bug fixes in `src/ChatRoom.tsx`, `src/AgentDrawer.tsx`, `src/conclave/`, `src/Shell.tsx`, `src/App.tsx`, `src/ConfirmDialog.tsx`, `src/BoardPane.tsx`, `src/BoardKeys.tsx`, `src/boards/BoardsRoom.tsx`, `src/boards/BoardTargetPicker.tsx`, `src/Writer.tsx`, `src/Reader.tsx`, `src/Home.tsx`, `src/FocusRoom.tsx`, `src/lyceum/`, `src/library/ReadingCarrel.tsx`, `src/library/AdlerStudyRail.tsx`, `src/library/LocalBookViewer.tsx`, `src/components/EmbeddedWebviewDock.tsx`, `src/components/RoomErrorBoundary.tsx`, `src/components/ui/sidebar.tsx`, `src/hooks/use-global-shortcuts.tsx`, `src/desk/previewAdapter.ts` (in-memory vault test support), `src/markdown.tsx`, and `src/markdown/parser.ts`.
- **IS NOT:** New `Boards` features or lifting the Boards context menu into a universal menu (respecting `AGENTS.md` standing notes), new Obsidian-style inline Linux browser UX for `Lyceum`/`Library` (parked for its own dedicated Grill right after Phase 6), Rust backend changes (Wave 1), or new npm packages (`docs/TYPESCRIPT.md`).

---

## 1. Unified `ConversationThread` Module (`Chat` + `Agent Drawer`)

### Problem
`src/ChatRoom.tsx` (2,037 lines) and `src/AgentDrawer.tsx` (1,238 lines) duplicate 3 message loops, `Ctrl+F` search (`"1 matches"` bug in `ChatRoom`), slash-command listbox + `/new`/`/retry`/`/clear`, prompt history, auto-scroll detachment, `Esc`-to-stop, `BoardDropPicker`, and optimistic send rollback (`AgentDrawer` drops the user's draft on send failure). Additionally, `Esc` inside `Ctrl+F` search currently dismisses the entire `AgentDrawer`, per-message 200-`<mark>` budgets allow $200 \times N$ DOM nodes, and hardcoded `useDismissLayer` IDs collide when `ChatRoom` and `AgentDrawer` are open simultaneously.

### Design & Contracts
- **Extract `src/conclave/ConversationThread.tsx` + pure `src/conclave/conversationModel.ts`** (absorbing `composerHelpers.ts` and `useSmartAutoScroll.ts`; keep `MAX_QUEUED_PROMPTS` cleanly exported for `turnEngine`/`turnRegistryReducer` and update `phase5Harness.test.ts` imports):
  - **Normalized `TranscriptItem`:** `{ id: number; role: "user" | "assistant" | "system"; speaker: string; content: string; reasoning?: string | null; toolCalls?: PersistedToolCall[] | null; promptTokens?: number | null; completionTokens?: number | null; elapsedMs?: number | null; stopped?: boolean; createdAt?: string }`.
  - **Explicit Extension Props Contract:**
    - `items: TranscriptItem[]`, `target: TurnTarget | null`, `readOnly?: boolean` (for `archive` `ChatLine[]` — hiding composer while keeping search — and `selection === null` empty state), `emptyState?: ReactNode`
    - `draftRequest?: { text: string; nonce: number; cursor?: number } | null` (supports external prompt handoff from `AgentDrawer` `initialPrompt` and `ChatRoom` `handoffToAgent` / `@mention` cursor placement)
    - `searchOpen?: boolean`, `onSearchOpenChange?: (open: boolean) => void` (connects outer header Search buttons), `error?: string | null`, `onClearError?: () => void`, `errorAction?: ReactNode`, `boardDropVariant?: "popover" | "inline"`, `onBoardCardSaved?: (boardId: number, cardId: number | null, boardName: string) => void`
    - `onSend: (rawText: string) => Promise<{ ok: boolean; persisted?: boolean }>` (wrapped in `try/catch`, treating uncaught rejections as `{ ok: false, persisted: false }` with `sanitizeDiagnosticsText` display)
    - `onSlashCommand: (cmd: "new" | "retry" | "clear") => Promise<void>`
    - `composerPlugin?`: `{ contextPrefix?: string | null (forwarded into queued follow-up prompts), onDraftChange?, onKeyDown? (runs before slash/history when active, e.g. ChatRoom `@mention`), banner?, renderPopover?, footerSlot? (e.g. ChatRoom `Retry from here`), headerSlot? (e.g. AgentDrawer `Detachable Room Context Chip`) }`
    - `renderMessageActions?: (item: TranscriptItem) => ReactNode`, `onLinkClick?: (href: string, event: MouseEvent) => void` (defaulting to `event.preventDefault(); void host.openExternalUrl(href)` so desktop WebKitGTK links never dead-click or bypass `DeskHost`), `onPreview?: (lang: string, content: string) => void`
  - **Unified Invariants:**
    - Instance-scoped `useDismissLayer` IDs via `useId()` prefix (`${prefix}-search`, `${prefix}-active-turn-stop`, `${prefix}-board-drop-picker`).
    - Register `searchOpen` on `useDismissLayer` at explicit `DISMISS_PRIORITY.searchBar = 275` (`> DISMISS_PRIORITY.activeTurnStop`, `occludesWebview: false`) so `Esc` closes search without aborting an active turn or closing `AgentDrawer`, and require `!event.shiftKey && !event.altKey` on `Ctrl+F` (preventing collision with Lyceum `Ctrl+Shift+F`).
    - `Ctrl+F` search counts filtered messages (matching `content` and `reasoning`, excluding `role === "system"`, including `archive` view) with `"1 match"` / `"N matches"`, and precomputes StrictMode-safe per-message `maxHighlightMarks` allocations from **one thread-wide 200-`<mark>` budget** inside `conversationModel.ts`.
    - **Consistent send & queue rollback:** Render a transient optimistic user item only while `onSend` is pending; if `enqueue` fails (queue full), keep the draft intact; if `onSend` returns `{ ok: false, persisted: false }` (or throws), restore the **raw user draft** only if target hasn't changed and composer is empty; if `persisted: true`, let parent `items` retain the persisted message without restoring the draft.
    - Sanitize all displayed error banners/toasts via `sanitizeDiagnosticsText`.
  - **HTML preview iframe hardening (`src/conclave/previewSrcDoc.ts` + `ChatRoom.tsx`):** Extract pure `buildSandboxedPreviewSrcDoc(raw: string)` that caps input size (256 KiB), strips `<meta ... http-equiv="refresh" ...>`, `<base>`, `<script>`, `<iframe>`, `<object>`, `<embed>` (case-insensitive, quoted/unquoted attributes), wraps deterministically in `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"></head><body>...</body></html>`, and sets `referrerPolicy="no-referrer"` alongside `sandbox=""` on the `<iframe>` (keeping the explicit `bg-white` preview canvas exception). Add `aria-modal="true"` to `ChatRoom.tsx`'s Homelab drawer dialog.

---

## 2. Unified `EmbeddedWebviewDock`, Reactive Occlusion Stack, Slim Boot Shell & Reunited `BoardPane`

### Problem
1. `Writer.tsx` (`Lyceum`) and `ReadingCarrel.tsx` (`Library`) duplicate ~230 lines of native child-webview docking; `Writer.tsx` lacks an unmount cancel guard, passes untrimmed raw `url` to `open`, and fires `desk.researchBrowserSetVisible` on every `document.body` mutation.
2. `Local App Lock` (`App.tsx:handleLockNow`) locks Rust state before unmounting `<Shell>`, causing unmount `close()` IPC to fail; `<McpApprovalHost />` sits outside `<DismissStackProvider>`, so switching to `DismissStackProvider` without lifting it would hide MCP approval dialogs behind native webviews.
3. `Shell.tsx` hardcodes `RoomPane` (`/boards`) outside `<RoomErrorBoundary>` (where `BoardPane` misses store refreshes and drifts from `BoardsRoom`'s `Ctrl+K` palette) and eagerly bundles `BoardPane` + `AgentDrawer`, while `App.tsx` eagerly bundles `OnboardingWizard`.

### Design & Contracts
- **Reactive Webview Occlusion Stack (`src/hooks/use-global-shortcuts.tsx`, `src/App.tsx`, `src/ConfirmDialog.tsx`, `src/lyceum/ProseCompareModal.tsx`, `src/components/ui/sidebar.tsx`):**
  - Ensure `<McpApprovalHost />` sits inside `App.tsx`'s lifted `<DismissStackProvider>` (lifted in Wave 2).
  - Assign an internal unique registration token (`Symbol` / monotonic counter) inside `DismissStackProvider.register()` (plus `useId()` in `ConfirmDialog` and `ProseCompareModal`) so two simultaneous dialogs can **never** unregister each other, and switch `pickHighestDismiss` to `>=` (LIFO tie-break so `AgentDrawer` on top beats obscured room layers).
  - Add `occludesWebview?: boolean` on `DismissEntry` defaulting to `true` **only** at `>= DISMISS_PRIORITY.blockingModal` (safe default — prevents inline CodeMirror slash/wiki menus, `focus-inline-edit`, `searchBar`, and `activeTurnStop` from ever accidentally hiding webviews), and explicitly register `AgentDrawer`, mobile `Sidebar` `<Sheet>` (`openMobile`), `ReadingCarrel`'s `calibreSettingsOpen` popover, and compact `AdlerStudyRail` (`isCompact && open`) with `occludesWebview: true`. Expose reactive `useWebviewOcclusionCount(): number`.
- **Safe Lock-Time Teardown (`src/App.tsx`):**
  - Export a re-entrancy-guarded `lockDeskNow(host)` helper (used by both `App.tsx` and `LocalAppLockCard`) that calls `await Promise.allSettled([host.researchBrowserClose(), host.calibreBrowserClose()])` **before** `await host.localLockLockNow()`.
- **`src/components/EmbeddedWebviewDock.tsx` (`useEmbeddedWebview`):**
  - Parameterized by `{ slot: "research" | "calibre", url: string, active: boolean, dockRef: RefObject<HTMLElement | null>, onUrlChange?: (url: string) => void }`.
  - Returns `{ mode: ResearchBrowserMode | null, openNow: (url: string, forceWindow?: boolean) => Promise<void>, closeNow: () => Promise<void> }` (`forceWindow` forwarded for `calibre`; declarative effect skips duplicate open when imperative `openNow` already opened the same URL).
  - Validates & canonicalizes URL strictly via `normalizeSafeHttpUrl` before calling `open`; shares one mounted/generation cancellation guard across **both** effect-driven rAF open and imperative `openNow()` (calling `close()` if unmounted or superseded mid-flight); resets `lastVisibleRef.current = null` and force-reconciles `setVisible(occlusionCountRef.current === 0)` immediately after every `open()`/`openNow()` resolution when `mode === "embedded"`; syncs bounds via `ResizeObserver` + window resize + 220ms settle timer; subscribes via `host.subscribe("research-url", ...)` for `slot === "research"`; guarantees unmount `close()` (removing redundant close in `Reader.tsx`). Pass all webview error toast strings through `sanitizeDiagnosticsText` + URL query/userinfo stripping.
- **Reunited `BoardPane`, Shared `<ErrorBoundary>` & Lazy Shell Overlays (`src/Shell.tsx`, `src/App.tsx`, `src/components/RoomErrorBoundary.tsx`, `src/boards/BoardsRoom.tsx`, `src/BoardPane.tsx`, `src/BoardKeys.tsx`):**
  - Generalize `src/components/RoomErrorBoundary.tsx` to export a reusable `<ErrorBoundary variant="room" | "panel" | "fullscreen">` (keeping `RoomErrorBoundary` as a thin wrapper) so `AgentDrawer`, `OnboardingWizard`, and `LazyCodeMirrorEditor` share one boundary implementation.
  - Remove `RoomPane` and all `/boards` / `BoardPane` imports from `Shell.tsx`.
  - Mount `BoardPane` inside `BoardsRoom.tsx` (inside `<RoomErrorBoundary>`) backed by one shared `useBoardsWorkspace` hook managing `groups`, `boards`, active `boardId`, `columns`, `cards`, `archived`, explicit loading + sanitized error state (deleting raw `faultText` and silent `.catch(() => undefined)`), and a single `useStoreRefresh(["boards", "cards", "columns"])` subscription handling `boardId === null` and MCP deletion of the active board cleanly (showing a clear empty-board state instead of an inert `"+ Add column"` button).
  - On viewports `<= 640px`, collapse `BoardPane` into a toggleable drawer starting closed (`role="dialog"`, `aria-modal="true"`, `useDismissLayer` `Esc` dismiss, focus return) keeping the Boards context menu strictly local and adding zero new Boards features. Add `aria-modal="true"` to `BoardPalette` and `ShortcutOverlay` in `src/BoardKeys.tsx`.
  - Lazy-load `AgentDrawer` in `Shell.tsx` (wrapped in `<ErrorBoundary variant="panel">` + `<Suspense>` fallback; clearing `drawerPrompt`/`drawerPreferredAgent` on both close and `Ctrl+J` toggle; keeping `TurnRegistryProvider` eager in `Shell`) and lazy-load `OnboardingWizard` in `App.tsx` (wrapped in `<ErrorBoundary variant="fullscreen">` + `<Suspense>` fallback).

---

## 3. Headless `LyceumWorkspace` Engine, Lazy CodeMirror Seam & `BoardTargetPicker`

### Problem
`src/Writer.tsx` (2,944 lines, 559 kB chunk) traps Lyceum's autosave, YAML frontmatter, Vault `mtimeMs` conflict handling, and MCP draft sync inside 4 shadow refs with zero tests — and has live concurrency/data-loss bugs (concurrent flushes cause false self-`CONFLICT:`; rapid edits mid-save drop the trailing flush; conflict `"Keep Mine"` passes `expectedMtimeMs = null` creating a TOCTOU overwrite; conflict `"Apply Disk"` resurrects deleted frontmatter; unmount flush silently swallows errors). CodeMirror 6 is bundled synchronously into `Writer.tsx`, and 5 surfaces duplicate board/column selectors.

### Design & Contracts
- **`src/lyceum/lyceumWorkspace.ts` (headless controller):**
  - Accepts `{ host: DeskHost, schedule?: (fn: () => void, ms: number) => unknown, cancel?: (id: unknown) => void }`.
  - Exposes: `getState()`, `subscribe(listener)`, `loadInitial(initialDraftId?)`, `openDocument(ref)`, `createNewNote(...)`, `deleteDraft(id)`, `editBuffer(docKey, patch: { body?, title?, folder?, tagsText? })`, `flushBuffer(docKey)`, `flushAll()`, `resolveConflict(docKey, choice: "apply-disk" | "keep-mine")`, `handleMcpDraftChanged(...)`, `queueAgentAction(action)` / `consumePendingEditorAction(paneId, docKey)`, `queueScrollToLine(paneId, docKey, line)`, `splitPane()`, `closePane(paneId)`, `closeTab(paneId, docKey)`, `setActivePane(paneId)`, `setActiveTab(paneId, docKey)`, `setPaneMode(paneId, mode)`, `toggleFocusDim()`, `applyPreset(preset)`, `mountVault(...)`, `unmountVault(...)`, `setActiveVault(...)`, `refreshVaultFiles(...)`, `toggleVaultReadOnly(...)`.
  - **Single-flight save, TOCTOU-safe conflict & `ProseCompareModal` invariants:**
    1. Per-`docKey` single-flight save lock (`inFlightSaves`): if edits arrive while a save is in flight, mark `pendingResave`; chain a trailing save **only on save success** (clearing/pausing on `CONFLICT:` or I/O error so conflicts never loop). Explicit `flushBuffer` awaits any in-flight save + trailing save.
    2. Store conflicts keyed per `docKey` (`Record<string, ConflictState>`, never a single clobberable slot). Route `resolveConflict(docKey, "keep-mine")` through `inFlightSaves` using `expectedMtimeMs = conflict.incomingMtimeMs` for Vault files (never `null`, re-prompting if disk changed a third time; for MCP draft conflicts where `incomingMtimeMs === null`, overwrite the SQLite draft cleanly). On `"apply-disk"`, replace `rawFrontmatter` directly (`conflict.incomingRawFrontmatter`, allowing `null` to delete removed frontmatter) and refresh `properties`. Separate `ProseCompareModal`'s `onDismiss` (`Esc` / `X`, closing without writing to disk) from explicit `onKeep` button click!
    3. `flushAll()` on unmount returns failed/conflicted doc keys and surfaces a sanitized error toast + diagnostic log instead of silently swallowing errors.
    4. Bind every queued editor action to `{ paneId, targetDocKey }` (preserving the `"Hermes Reply"` new-draft fallback when `readOnly` is true), re-verify `!buffer.readOnly && pane.activeKey === targetDocKey` inside `consumePendingEditorAction(paneId, docKey)` (draining both on lazy mount AND immediately when already mounted), and clear queued actions on `setActiveTab`, `closeTab`, `deleteDraft`, `unmountVault`, and `toggleVaultReadOnly(..., true)`. Guard `Writer.tsx`'s `Ctrl+O`/`Ctrl+Shift+F` shortcut with `!hasBlockingModal()`.
  - Add complete in-memory Vault CRUD (`vaultMount`, `vaultListMounted`, `vaultListFiles`, `vaultCreateNote`, `vaultReadNote`, `vaultWriteNote`, `vaultSetReadOnly`, `vaultUnmount`, `vaultSearchFiles` with monotonic `mtime_ms`, `read_only` enforcement, path-traversal rejection, and `expectedMtimeMs` `CONFLICT:` check) to `src/desk/previewAdapter.ts` (`createPreviewDeskClient(): DeskHost`) so Bun tests exercise full Vault `CONFLICT:` and frontmatter round-trips.
- **Lazy `CodeMirrorEditor` seam (`src/lyceum/LazyCodeMirrorEditor.tsx`):**
  - `React.lazy(() => import("./CodeMirrorEditor").then((m) => ({ default: m.CodeMirrorEditor })))` wrapped in `<ErrorBoundary variant="panel">` + non-shifting skeleton `<Suspense>` fallback, draining `consumePendingEditorAction(paneId, docKey)` and `scrollToLine` on mount and updates.
- **Shared `src/boards/BoardTargetPicker.tsx`:**
  - Reusable cascading Board + Column selector (no `<form>` tag so it nests cleanly inside `Home.tsx`'s capture form) with a monotonic `listColumns` sequence guard (preventing stale column overwrites on rapid board switching), explicit empty/loading/error states, and both `onSelectionChange(boardId, columnId)` (for `Home.tsx` `localStorage` persistence) and optional `onSubmit(boardId, columnId)` (for `FocusRoom`, `Writer`, and composed inside `BoardDropPicker` to eliminate selector duplication). Export `createBoardCardWithDescription(host, boardId, columnId, title, description?): Promise<BoardCard | null>` identifying the created card via highest `card.id` matching `column_id === columnId` (used by `BoardDropPicker` and `AdlerStudyRail`).

---

## 4. Unified $O(N)$ Pure Markdown Parser (`src/markdown/parser.ts`)

### Problem
`src/markdown.tsx` (664 lines) imports `isSafeHttpUrl` from `./conclave/ChatMessageBody` (inverted dependency), `homelabModel.ts` holds 181 lines of unrelated Markdown block parsing (`parseMessageBlocks`), both parsers diverge on GFM tables/callouts/headings/inline tokens, and `ChatMessageBody.tsx`'s inline scanner has an $O(N^2)$ DoS on repeated unclosed `[` / `[[`.

### Design & Contracts
- **Extract `src/markdown/parser.ts` (100% pure, zero React/I/O; keep `src/markdown.tsx` at root so existing imports stay intact and do NOT create `src/markdown/index.ts`):**
  - Imports `normalizeSafeHttpUrl` / `isSafeHttpUrl` (strictly `http:`/`https:`, zero credentials — **never** `mailto:`) from `../desk/urlGuard`.
  - `parseMarkdownBlocks(text: string): MarkdownBlock[]` (capped at 2,000 blocks and 2,500 table cells) supports:
    - Headings `level: 1 | 2 | 3 | 4` with 0-based `lineIndex` (reused by `LocalBookViewer.tsx`'s TOC builder so fenced `#` comments never create broken TOC links).
    - Code fences (streaming-safe unclosed fences) with `fenceAt: number` (preserving `onLanguage(fenceAt, lang)` in `Writer.tsx`).
    - Lists supporting mixed regular and task items `{ text, checked?: boolean, lineIndex: number }[]` (preserving interactive `onToggleCheckbox(lineIndex, checked)` in `Writer.tsx`).
    - Unified GFM tables (`-{2,}` separator rule).
    - Unified callouts (`NOTE | TIP | IMPORTANT | WARNING | CAUTION | QUOTE | QUESTION`) with optional custom `title?: string` and `body: string`, all 7 styled with WCAG-AA light+dark semantic tokens in both `src/markdown.tsx` and `src/conclave/ChatMessageBody.tsx`.
    - Paragraphs preserving newline-vs-space semantics per renderer.
  - **Strictly $O(N)$ `tokenizeInline(text, { wikilinks?: boolean })`:** Disallows nested `[`/`\n` inside link/wikilink labels and advances/memoizes rejected spans monotonically so even hit-then-reject inputs (`"[a".repeat(20_000) + "](javascript:alert(1))"`, `"[".repeat(20_000) + "](" + "a".repeat(20_000)`, `"[[a".repeat(20_000) + "]]"`) execute in linear time; caps at 5,000 inline tokens per block (emitting remainder as plain text); supports `*italic*` in both renderers; **never** emits `<img>` for `![alt](url)`; defaults external `<a>` clicks to `host.openExternalUrl(href)` when `onLinkClick` is omitted. Reuse `tokenizeInline` inside `highlightMarkdown` and fall back to plain text in `highlight()` past 50 KB code blocks.
  - Remove `parseMessageBlocks` from `src/conclave/homelabModel.ts` (updating `homelabModel.test.ts` and `phase5Harness.test.ts` imports) and remove `src/markdown.tsx`'s import from `src/conclave/ChatMessageBody.tsx`.

---

## Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

1. **XSS, CSP & Linear-Time Markdown:** `src/markdown/parser.ts` produces React AST nodes (zero `innerHTML`/`dangerouslySetInnerHTML`); `isSafeHttpUrl` allows strictly `http:`/`https:` with empty credentials (no `mailto:` trap); `tokenizeInline` is guaranteed $O(N)$ with bounded token counts; `ChatRoom.tsx` `srcDoc` HTML preview enforces `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">`.
2. **Webview Sandbox, HITL Visibility & Lock Hygiene:** `App.tsx` lifts `DismissStackProvider` above `McpApprovalHost` (so MCP HITL confirmations are never occluded by native webviews) and closes Research/Calibre webviews *before* `localLockLockNow()`. `EmbeddedWebviewDock` validates URLs via `isSafeHttpUrl` before `open()` and strips query/userinfo from error toasts.
3. **Vault Integrity:** `LyceumWorkspace` enforces single-flight saves, TOCTOU-safe `incomingMtimeMs` retry on `"Keep Mine"`, accurate `null` frontmatter deletion on `"Apply Disk"`, and engine-level `readOnly` enforcement.
4. **Strict TS & Dependencies:** Zero new npm packages; zero `any`, overriding `as`, non-null `!`, `@ts-*`.

---

## UI Surface Contract (`skills/ui-ux-standards/SKILL.md`)

- **Interactive states:** `ConversationThread`, `BoardsRoom` + `BoardPane`, `LazyCodeMirrorEditor`, lazy `AgentDrawer` / `OnboardingWizard`, and `BoardTargetPicker` all provide explicit loading, empty, and sanitized error states (with `<ErrorBoundary>` around every `React.lazy` boundary) and zero silent dead clicks.
- **Keyboard & Focus Accessibility:** Unique `useDismissLayer` IDs prevent multi-instance collisions; `Esc` closes `Ctrl+F` search before `AgentDrawer`; `BoardPalette` & `ShortcutOverlay` set `aria-modal="true"`; shortcuts never hijack typing inside inputs or CodeMirror.
- **Theme & Contrast Parity:** Reuse semantic CSS variables and palette/coat tokens (`Quiet` plain state and faction coats per `GLOSSARY.md`); zero hardcoded light/dark colors.
- **Responsive bounds & Bundle Hygiene:** `BoardPane` collapses cleanly at `<= 640px`; `Writer-*.js` splits CodeMirror below 500 kB; `index-*.js` shrinks via lazy `AgentDrawer` + `OnboardingWizard`.

---

## Verification & Acceptance Criteria

- [ ] `ConversationThread` / `conversationModel` tests verify `"1 match"` vs `"2 matches"`, thread-wide 200-`<mark>` cap, `Esc`-closes-search priority, unique `useDismissLayer` IDs, raw draft rollback on pre-persistence failure (and non-rollback on persisted partial room turn), and `srcDoc` CSP meta injection.
- [ ] `EmbeddedWebviewDock` & `DismissStackProvider` tests verify unmount cancellation, `lastVisible` deduplication driven by `useWebviewOcclusionCount()` (occluding on `McpApprovalHost`, `AgentDrawer`, and `calibreSettingsOpen`, NOT on `activeTurnStop`), URL validation, and `App.tsx` close-before-lock ordering.
- [ ] `Shell.tsx` has zero `/boards` or `BoardPane` imports; `BoardPane` renders inside `BoardsRoom` under `<RoomErrorBoundary>`, refreshes on MCP store updates (including `boardId === null` and deleted active board), and collapses cleanly at `<= 640px`.
- [ ] `LyceumWorkspace` tests (against `createPreviewDeskClient()` + fake timers) verify single-flight save + trailing dirty flush, TOCTOU-safe `"Keep Mine"` passing `incomingMtimeMs`, frontmatter deletion on `"Apply Disk"`, queued `applyAgentAction` across lazy CodeMirror mount, and non-silent unmount failure handling.
- [ ] `src/markdown/parser.ts` tests verify $O(N)$ performance on `"[".repeat(50_000)` / `"[[".repeat(50_000)`, strict `isSafeHttpUrl` blocking, `h1..h4` `lineIndex` + `fenceAt` + `checked` AST parity, unified callouts & GFM tables, and `grep -rn "conclave" src/markdown*` returns zero matches.
- [ ] `bun test`, `bun run build` (`Writer-*.js` < 500 kB, zero TS errors), and `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` pass with 0 errors and 0 findings.
