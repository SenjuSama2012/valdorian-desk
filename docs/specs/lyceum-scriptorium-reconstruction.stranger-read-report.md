# Stranger-Read Report — `docs/specs/lyceum-scriptorium-reconstruction.md`

**Spec:** `docs/specs/lyceum-scriptorium-reconstruction.md`
**Fence:**
- **IS:** Reconstructing `Lyceum` (`Scriptorium`) (`src/Writer.tsx`) into a multi-pane, multi-tab CodeMirror 6 Obsidian Live-Preview writing studio (`src/lyceum/*`), adding authoritative Rust path-confined local vault mounting (`src-tauri/src/vaults.rs`), embedded Tauri v2 child webview research browser (`src-tauri/src/research_browser.rs`), extending `src/markdown.tsx` & `src/conclave/deskScope.tsx` & `src/conclave/ChatMessageBody.tsx`, and `AgentDrawer` co-authoring actions (`src/AgentDrawer.tsx`), with user-approved `@codemirror/*` packages only.
- **IS NOT:** Adding SQLite tables or Rust `Store` verbs in `core/src/db/`, building Phase 2 items (Marginalia, image drop, outline drag-reorder, Knowledge Graph, LaTeX, footnotes, citations, lined-paper textures, live OS file watcher), or modifying Home/Focus/Boards/Calendar/Reader/Settings rooms.

---

## Round 1

**Readers:** `Naive` (completed), `Skeptic` (completed), `Hostile` (completed)
**Verdict:** Failed early-exit (4 Blockers + 5 deduplicated Majors — all autonomously fixable; 0 Hand-Back). Applied all security and architectural fixes cleanly and proceeded to Round 2.

| ID | Severity | Raised By | Summary | Triage & Real Fix Applied |
| --- | --- | --- | --- | --- |
| F1 | **Blocker** | Hostile, Skeptic | Client-supplied `root_path` & `read_only` in `vaults.rs` defeated path confinement and Read-Only lock. | **Fix:** Moved mounted vault registry to Rust (`<app_data_dir>/vaults.json` in Tauri state) and keyed all `vault_*` commands strictly by `vault_id`. |
| F2 | **Blocker** | Hostile, Naive | Symlink escape/infinite loop in recursive walk, nested `vault_create_note` parent canonicalization bug, non-atomic write truncation, hidden-dir direct access, and missing 5 MiB write cap. | **Fix:** Specified non-following `file_type()` symlink skipping, nearest-existing-ancestor canonicalization for `vault_create_note`, hidden-segment blocking in `resolve_vault_file`, atomic sibling temp-file + `rename` writes, deleted-file error, and 5 MiB write cap. |
| F3 | **Blocker** | Hostile, Naive, Skeptic | `DeskScopeProvider` intercepts dirty MCP conflicts and never fires `useStoreRefresh`; multi-pane drafts would silently clobber secondary dirty tabs. | **Fix:** Added `useDraftConflictHandler` delegation in `src/conclave/deskScope.tsx` forwarding all `"lyceum"`/`"draft"` notes to Lyceum across all open draft tabs while suppressing the duplicate Shell banner. |
| F4 | **Blocker** | Hostile, Naive, Skeptic | Embedded child webview (`research_browser.rs`) lacked `on_navigation` post-load guard, DOM-modal z-order hiding, unmount cleanup, and live URL telemetry. | **Fix:** Added `on_navigation` allowlist blocking non-HTTP(S) & dev loopback origins + `"desk://research-url"` event, `research_browser_set_visible` auto-hiding during modals/drawer, `Writer` unmount close, and companion-window fallback UI. |
| F5 | **Major** | Skeptic, Naive, Hostile | 3rd Markdown renderer duplication, transitive CodeMirror imports, `EditorState` undo wipe, frontmatter line offset, and duplicate same-doc multi-pane buffers. | **Fix:** Extended `src/markdown.tsx` (backward-compatible with `LocalBookViewer.tsx`), restricted imports to the 4 approved `@codemirror/*` packages, cached `EditorState` per `docKey` + `Compartment` toggles, edited body-only in CodeMirror (1:1 heading line alignment), and shared one buffer per `docKey`. |
| F6 | **Major** | Skeptic, Hostile | Unbounded `localStorage` snapshot quota (`QuotaExceededError`) and silent unsaved data loss on tab close/unmount. | **Fix:** Capped snapshots at 10/doc, 200KB/entry, 1.5 MiB global LRU eviction with `try/catch`, and mandated debounced-save flush on tab close / vault unmount / `Writer` unmount. |
| F7 | **Major** | Skeptic, Naive, Hostile | Vault backlinks/hover data loading, `AgentDrawer` `open-research` event & `ChatMessageBody` `onLinkClick`, Read-Only/Reading-Mode `Insert`/`Replace` fallbacks, G9 preset definitions, `Ctrl+O`/`Ctrl+Shift+F` inside CodeMirror, and shared `ProseCompareModal`. | **Fix:** Explicitly specified all contracts, data sources, presets, and shared `ProseCompareModal` in `docs/specs/lyceum-scriptorium-reconstruction.md`. |

---

## Round 2 (Final)

**Readers:** `Naive R2` (completed), `Skeptic R2` (completed), `Hostile R2` (completed)
**Verdict:** **Pass.** Zero Blockers across all 3 readers. All remaining unambiguous Majors & Minors fixed cleanly in `docs/specs/lyceum-scriptorium-reconstruction.md`. Spec Hygiene Gate is clean. Zero `goldfish-followup` issues needed.

| ID | Severity | Raised By | Summary | Triage & Real Fix Applied |
| --- | --- | --- | --- | --- |
| R2-F1 | **Major** | Hostile R2, Naive R2, Skeptic R2 | Native child webview occlusion detection for `McpApprovalHost` & `AgentDrawer` had no reactive signal inside the Fence. | **Fix:** Specified `MutationObserver` on `document.body` checking `[role="dialog"], aside[aria-label="Agent Drawer"]` inside `Writer.tsx` to drive `researchBrowserSetVisible(!hasOverlay)`. |
| R2-F2 | **Major** | Hostile R2, Skeptic R2 | Flattening Obsidian YAML frontmatter could corrupt multi-line YAML arrays/comments/CRLF on vault autosave, and mixing YAML with Desk Draft SQLite columns caused split-brain. | **Fix:** Preserved `rawFrontmatter` verbatim when only `body` changes (handling `\r\n` + `\n`) and scoped YAML frontmatter strictly to mounted `.md` vault notes while Desk Drafts use SQLite `folder` + `tags`. |
| R2-F3 | **Major** | Hostile R2 | `validate_research_url` loopback block needed full `url::Host` loopback/unspecified coverage (`localhost`, `*.localhost`, `127.0.0.0/8`, `0.0.0.0`, `::1`, `::`). | **Fix:** Specified full parsed `url::Host` loopback/unspecified blocking + zero/non-finite bounds guard. |
| R2-F4 | **Major** | Naive R2, Skeptic R2 | Per-pane `EditorState` cache key collision when same doc open in 2 panes; `src/markdown.tsx` `isSafeHttpUrl` + `#{1,4}`; `vaults.rs` `meta.is_file()` + pre-read 5 MiB check + unique dot-prefixed atomic temp file; `DeskScope` `domainMatchesScope`; `useDismissLayer` on `/` and `[[` menus; `Cite in Active Draft` / `Quote into Draft` / `stripForCleanMarkdown` clarity. | **Fix:** Applied all refinements cleanly in `docs/specs/lyceum-scriptorium-reconstruction.md`. |
