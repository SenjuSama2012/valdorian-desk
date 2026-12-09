# Lyceum (`Scriptorium`) Writing & Knowledge Studio Reconstruction (Phase 1)

**Target Room:** `Lyceum` (`id: "writing-desk"`, Custodes coat: `Scriptorium`, route: `/lyceum`) + `AgentDrawer` Co-Author Actions
**Store / SQLite Changes:** None — reuses existing `DeskClient` draft, board, and focus methods (`listDrafts`, `getDraft`, `saveDraftMeta`, `deleteDraft`, `pushDraftToBoardColumn`, `exportDraftMarkdown`, `addFocusLine`, `listBoards`, `listColumns`). No new `Store` verbs in `core/src/db.rs`.
**New npm Dependencies (User-Approved in Q2B):** `@codemirror/state`, `@codemirror/view`, `@codemirror/lang-markdown`, `@codemirror/commands` (imports strictly limited to these 4 packages — no direct imports from transitive `@codemirror/language` or `@lezer/*`).
**New Rust Host Modules (Zero New Cargo Crates):**
- `src-tauri/src/vaults.rs`: Authoritative Rust-side mounted vault registry (`vaults.json` in `app_data_dir`), symlink-safe path-confined filesystem bridge, server-enforced `read_only` lock, atomic temp+rename writes, and `mtime` conflict guard.
- `src-tauri/src/research_browser.rs`: Embedded Tauri v2 child webview (`tauri` `features = ["unstable"]`, `Window::add_child`) with `on_navigation` URL allowlist enforcement, hide/show modal-occlusion control, URL telemetry event, and graceful fallback to a companion Tauri `WebviewWindow`.

---

## 1. Fence & Scope

### In Scope
1. **Rust Authoritative Obsidian Vault Bridge (`src-tauri/src/vaults.rs` + `src-tauri/src/lib.rs`):**
   - Zero production `unwrap`/`expect`, zero `unsafe`, zero new Cargo crates.
   - **Authoritative Vault Registry (`VaultRegistry` managed in Tauri app state, persisted to `<app_data_dir>/vaults.json`):**
     - `MountedVault { id: String, name: String, root_path: String, read_only: bool }`
     - Rust is the **sole authority** for `root_path` and `read_only`. All file operations take `vault_id: String` — NEVER a raw `root_path` or client-supplied `read_only` boolean!
     - Commands:
       - `vault_list_mounted() -> Result<Vec<MountedVault>, String>`
       - `vault_mount(name: String, root_path: String, read_only: bool) -> Result<MountedVault, String>` — verifies `root_path` is an existing directory, canonicalizes it, assigns a unique `id`, persists `vaults.json`.
       - `vault_set_read_only(vault_id: String, read_only: bool) -> Result<MountedVault, String>` — toggles `read_only` authoritatively in `vaults.json`.
       - `vault_unmount(vault_id: String) -> Result<Vec<MountedVault>, String>` — removes from `vaults.json` (never touches files on disk).
   - **Data Types:**
     - `VaultFileEntry { rel_path: String, title: String, folder: String, mtime_ms: u64, size_bytes: u64 }` (`title` derived from filename stem without `.md`).
     - `VaultNoteContent { rel_path: String, title: String, body: String, mtime_ms: u64 }`
     - `VaultSearchHit { rel_path: String, title: String, snippet: String, line: usize }`
   - **Security & Path Confinement (`resolve_vault_file` & `resolve_create_target`):**
     - Rejects empty/absolute `rel_path`, any `..` segment, any hidden segment starting with `.` (`.git`, `.obsidian`, `.trash`) or `node_modules`, and non-`.md` extensions (case-insensitive).
     - **Existing files (`resolve_vault_file`):** verifies target is not a symlink (`symlink_metadata`), asserts `meta.is_file()` and `meta.len() <= 5 * 1024 * 1024` before reading, canonicalizes target, and verifies `canonical_target.starts_with(&canonical_root)`.
     - **New files (`resolve_create_target`):** walks segments from `canonical_root`, verifies every existing ancestor is NOT a symlink and canonicalizes inside `canonical_root` before creating missing subdirectories safely.
     - **Recursive walk (`vault_list_files`, `vault_search_files`):** uses `entry.file_type()` (non-following) and skips ALL symlinks (both files and directories) + hidden dirs + `node_modules`, capping scan at 5,000 `.md` files and reads/writes at 5 MiB. `vault_search_files` skips non-UTF-8 or `> 5 MiB` files cleanly without aborting.
   - **File Commands (all via `tauri::async_runtime::spawn_blocking`, keyed by `vault_id`):**
     - `vault_list_files(vault_id: String) -> Result<Vec<VaultFileEntry>, String>`
     - `vault_read_note(vault_id: String, rel_path: String) -> Result<VaultNoteContent, String>`
     - `vault_write_note(vault_id: String, rel_path: String, body: String, expected_mtime_ms: Option<u64>) -> Result<VaultNoteContent, String>` — **hard-rejects** when Rust's registry has `vault.read_only == true` (`"This vault is locked Read-Only."`); rejects `body.len() > 5 * 1024 * 1024`; errors if file was externally deleted; returns `Err("CONFLICT: File was modified externally.")` if `expected_mtime_ms` does not match current `mtime_ms`; writes atomically via a unique dot-prefixed sibling temp file (`.lyceum-<pid>-<nonce>.tmp`, cleaned up on failure) + `std::fs::rename`.
     - `vault_create_note(vault_id: String, rel_path: String, body: String) -> Result<VaultNoteContent, String>` — rejects if `vault.read_only == true`, `body.len() > 5 MiB`, or file already exists; writes atomically via unique dot-prefixed temp file + rename.
     - `vault_search_files(vault_id: String, query: String, limit: Option<usize>) -> Result<Vec<VaultSearchHit>, String>` — case-insensitive search up to `limit.unwrap_or(50)`.
   - Wire all 9 camelCase methods (`vaultListMounted`, `vaultMount`, `vaultSetReadOnly`, `vaultUnmount`, `vaultListFiles`, `vaultReadNote`, `vaultWriteNote`, `vaultCreateNote`, `vaultSearchFiles`) into `src/desk/types.ts`, `src/desk/index.ts`, `src/desk/client.ts`, `src/desk/tauriAdapter.ts`, and `src/desk/previewAdapter.ts` (preview returns empty lists / desktop-only error messages cleanly).

2. **Rust Embedded Research Browser (`src-tauri/src/research_browser.rs` + `src-tauri/Cargo.toml` + `src-tauri/src/lib.rs`):**
   - Enable `tauri = { version = "2", features = ["unstable"] }` in `src-tauri/Cargo.toml`.
   - URL allowlist validator `validate_research_url(raw: &str) -> Result<url::Url, String>`: strictly permits `http://` and `https://` only, and blocks ALL loopback & unspecified hosts by parsed `url::Host` (`localhost`, `*.localhost`, IPv4 `127.0.0.0/8` & `0.0.0.0`, IPv6 `::1` & `::`) as well as `file://`, `javascript:`, `data:`, `tauri://`.
   - `WebviewBuilder::on_navigation` enforces `validate_research_url` on **every** post-load navigation/redirect and emits `"desk://research-url"` (`{ url: String }`) to the main window so the frontend URL bar and `"Cite in Active Draft"` always track the live page.
   - Tauri commands:
     - `research_browser_open(app, url: String, x: f64, y: f64, width: f64, height: f64) -> Result<String, String>`: validates URL and finite positive bounds (`width > 0 && height > 0`), creates or navigates embedded child webview `"lyceum-research"` inside `"main"` (`main_window.add_child(...)`), returning `"embedded"`. If `add_child` fails, falls back to companion `WebviewWindowBuilder` (`"lyceum-research-win"`, 1100×820, same `on_navigation` guard) and returns `"window"`.
     - `research_browser_bounds(app, x: f64, y: f64, width: f64, height: f64) -> Result<(), String>`: guards non-finite / `<= 0` dimensions (hides instead of passing zero/NaN) and updates embedded child webview position & size.
     - `research_browser_set_visible(app, visible: bool) -> Result<(), String>`: calls `webview.show()` / `webview.hide()` on `"lyceum-research"`, driven reactively in `Writer.tsx` via a `MutationObserver` on `document.body` checking `[role="dialog"], aside[aria-label="Agent Drawer"]` so native webview NEVER occludes `McpApprovalHost`, `ConfirmDialog`, `AgentDrawer`, `Quick Switcher`, `ProseCompareModal`, or `MountVaultModal`.
     - `research_browser_close(app) -> Result<(), String>`: closes `"lyceum-research"` or `"lyceum-research-win"` (always invoked on `Writer.tsx` unmount so it never leaks onto other rooms!).
   - Wire into `DeskClient` (`researchBrowserOpen`, `researchBrowserBounds`, `researchBrowserSetVisible`, `researchBrowserClose`); preview adapter opens in `window.open(url, "_blank", "noopener,noreferrer")` and returns `"external"`.

3. **DeskScope Draft-Conflict Delegation (`src/conclave/deskScope.tsx`):**
   - Add an optional `registerDraftConflictHandler(handler: ((draftIds: number[]) => void) | null)` on `DeskScopeContext` (exported via `useDraftConflictHandler(handler)`). When Lyceum registers a handler, `DeskScopeProvider` forwards `domainMatchesScope(note.domain, "draft")` (`"lyceum"` / `"drafts"`) events directly to Lyceum (still incrementing `refreshKey` for sidebar list refreshes while suppressing the duplicate Shell-level conflict banner).

4. **Pure Lyceum Knowledge & Workspace Model (`src/lyceum/lyceumModel.ts` + `src/lyceum/lyceumModel.test.ts`):**
   - `type DocRef = { kind: "draft"; draftId: number } | { kind: "vault"; vaultId: string; relPath: string };` + `docKey(ref)`.
   - **Lossless Obsidian YAML Frontmatter (`parseFrontmatter` / `recombineFrontmatter`):** handles both `\n` and `\r\n` line endings, extracts leading `---` block into `{ rawFrontmatter: string | null; properties: Array<{ key: string; value: string }>; body: string; hasFrontmatter: boolean }`. Scoped strictly to mounted `.md` vault notes (Desk Drafts use their SQLite `folder` + `tags` columns). Preserves `rawFrontmatter` **verbatim** on save whenever only `body` changed so multi-line YAML arrays, nested structures, and `#` comments are never corrupted! CodeMirror edits `body` so `extractHeadings(body)` matches CodeMirror line numbers 1:1.
   - **Markdown Intelligence Helpers:**
     - `extractHeadings(body)` (skips fenced code blocks, supports levels `1..4`).
     - `extractWikiLinks(body)` (`[[Target]]` / `[[Target|Alias]]`, skips code fences & inline code).
     - `computeBacklinks(targetTitle, allDocs, excludeKey)` (`linked` + whole-word `unlinked` mentions with line snippet).
     - `buildFolderTree(items)`, `computeWritingStats(body)`, `NOTE_TEMPLATES` + `renderTemplate(template, vars)`, `stripForCleanMarkdown(raw)` (strips leading YAML frontmatter and converts `[[Target|Alias]]` → `Alias` and `[[Target]]` → `Target`).
     - `Pinned Docs` (`"desk-lyceum-pins"`), `Default Lyceum Agent` (`"desk-lyceum-default-agent"`).
     - **G9 Workspace Presets (`type WorkspacePreset = "solo" | "research-draft" | "wiki-coauthor"`):**
       - `"solo"`: 1 pane, Left & Right rails collapsed, Focus Dim ON.
       - `"research-draft"`: 2 panes (50/50), Left rail open, Right rail collapsed, Focus Dim OFF.
       - `"wiki-coauthor"`: 2 panes (45/55), Left rail open, Right rail open (Outline/Backlinks), Focus Dim OFF, opens Agent Drawer.
   - **Bounded Version Snapshots (`localStorage` key `"desk-lyceum-snapshots"`):**
     - `type DocSnapshot = { id: string; docKey: string; label: string; createdAt: string; title: string; body: string };`
     - Caps at **10 snapshots per document**, truncates/skips snapshots `> 200 KB`, and LRU-evicts oldest documents when total serialized JSON exceeds **1.5 MiB**, wrapped in `try/catch` so checkpointing NEVER throws `QuotaExceededError`.
   - **Lyceum Event Bus:**
     - `LYCEUM_EDITOR_ACTION_EVENT = "desk:lyceum-editor-action"` with payload union:
       - `{ kind: "insert" | "replace"; text: string }`
       - `{ kind: "open-tab"; title: string; text: string }`
       - `{ kind: "open-research"; url: string; external?: boolean }`

5. **Upgraded Shared Markdown Renderer (`src/markdown.tsx`) + `ChatMessageBody` Link Hook (`src/conclave/ChatMessageBody.tsx`):**
   - Extend existing `src/markdown.tsx` (keeping `LocalBookViewer.tsx`'s existing `<Markdown source={...} />` usage 100% backward-compatible!) instead of adding a 3rd Markdown renderer:
     - Adds GFM tables, `#{1,4}` headings, Obsidian `> [!NOTE]`/`[!TIP]`/`[!WARNING]`/`[!QUOTE]`/`[!QUESTION]` callouts, interactive `- [ ]`/`- [x]` checkboxes (`onToggleCheckbox?: (lineIndex: number, checked: boolean) => void`), clickable `[[Wiki-Links]]` (`onWikiLinkClick?: (target: string, event: React.MouseEvent) => void`), and safe `http://`/`https://` link routing (`onLinkClick?: (href: string, event: React.MouseEvent<HTMLAnchorElement>) => void`, rejecting `javascript:`, `data:`, `file:`, `tauri:` via `isSafeHttpUrl`).
   - Add optional `onLinkClick?: (href: string, event: React.MouseEvent<HTMLAnchorElement>) => void` prop to `src/conclave/ChatMessageBody.tsx` so `AgentDrawer` intercepts `https://` clicks while in Lyceum and dispatches `{ kind: "open-research", url, external: event.shiftKey }` without changing `ChatRoom.tsx`.

6. **CodeMirror 6 Obsidian Live-Preview Editor (`src/lyceum/CodeMirrorEditor.tsx`):**
   - Uses ONLY `@codemirror/state`, `@codemirror/view`, `@codemirror/lang-markdown`, `@codemirror/commands` (zero direct transitive imports).
   - **State & Lifecycle:** Separates the shared per-`docKey` text/dirty/autosave buffer from the per-pane `EditorState` cache (`Map<string, EditorState>` keyed by `${paneId}:${docKey}`), syncing external buffer updates via `view.dispatch` when `value !== view.state.doc.toString()`; uses `Compartment` reconfiguration for `Live` / `Source` / `Focus Dim` / `readOnly` toggles so undo stack and cursor position survive mode switches!
   - **Live Preview Mode:** Custom `ViewPlugin` + `Decoration` renders scaled headings (`#`–`####`), `**bold**`, `*italic*`, `` `code` ``, `[[Wiki-Links]]`, `> blockquote`/callouts, and `- [ ]`/`- [x]` cleanly in-place while revealing raw syntax marks on the active cursor line.
   - **Shortcuts & Overlays:** `Ctrl+B`, `Ctrl+I`, `Ctrl+K`, Smart Paste (`https://` over selection → `[sel](url)`), `/` Slash Menu and `[[` Wiki-Link Autocomplete (both registering `useDismissLayer` at `DISMISS_PRIORITY.boardOverlay` so `Escape` closes them before `AgentDrawer`), and Floating Selection Bar (`Explain`, `Tighten`, `Expand`, `Quote into Draft` — inserts `> quote\n> — [[Source]]` into the other open writable pane or creates a new draft if single pane, `Send to Focus`).
   - Exposes imperative handle (`insertAtCursor`, `replaceSelection`, `scrollToLine`, `getSelection`) while remembering the last cursor/selection range before focus leaves for `AgentDrawer`.

7. **Adaptive 3-Zone G9 Scriptorium Room (`src/Writer.tsx` + shared `src/lyceum/ProseCompareModal.tsx`):**
   - **Shared per-`docKey` document buffer:** If a note is opened in a second pane, both panes share the same live buffer state (preventing duplicate conflicting autosaves!).
   - **Left Collapsible Sidebar:** Vault Switcher (`Desk Drafts` + mounted vaults with `RO`/`RW` badges, `"+ Mount Vault"` modal with Tauri directory picker + Read-Only checkbox, `"RO/RW"` toggle, `"Unmount"`, `"Refresh"`), plus tabs: **Files** (Pinned docs + nested Folder Tree + `"New Draft"` + `"Daily Note"` + `"From Template"` — creates Desk Draft when Desk Drafts is active or `.md` file in active `RW` vault), **Search** (`Ctrl+Shift+F`, searches Desk Drafts + active vault via `vaultSearchFiles`), and **Tags** (clickable `#tag` filter across Desk Drafts).
   - **Center Multi-Pane Tabbed Workspace (1–3 Resizable Panes):**
     - Studio Top Bar: G9 Presets (`Solo Deep Write`, `Research + Draft`, `Wiki + Co-Author`), `Quick Switcher (Ctrl+O)`, `Split Pane` (up to 3), `Research Browser`, and Left/Right rail toggles.
     - Per-Pane Tab Strip, Header (title editable on Desk Drafts, read-only stem on vault files; `Live`/`Read`/`Source`; `Focus Dim`; `Save Checkpoint`; `Copy Clean / Export .md / Push to Board [Desk Drafts]`; `Ask Hermes`), Collapsible **Properties Strip** (YAML properties for vault notes; `Folder` & `Tags` chips + YAML for Desk Drafts), Editor/Reader surface (`"The page is blank."` when empty), and Quiet Footer (word count, reading time, `Read-Only` lock or `Saved`/`Saving…`).
     - **Embedded Research Browser Dock:** Includes URL input, `"Cite in Active Draft"` (inserts `[url](url)` into the active writable pane or opens a new draft tab if Read-Only), `"Open External"`, and `"Close"`. Syncs bounds via `ResizeObserver` + `window` `resize` + rail toggles; hides native webview automatically via `MutationObserver` whenever any modal/dialog or `AgentDrawer` is open; collapses to a compact companion-window bar when falling back to `"window"` mode; closes cleanly on `Writer` unmount.
   - **Right Collapsible Inspector Rail:**
     - **Outline** (clickable headings calling `scrollToLine`), **Backlinks** (Desk Drafts + loaded vault tabs + async `vaultSearchFiles(vaultId, title, 30)` for active vault notes; `Linked` & `Unlinked Mentions` with 1-click `Link` on writable docs), and **History** (bounded Version Snapshots opening shared `ProseCompareModal`).
   - **Shared `ProseCompareModal` (`src/lyceum/ProseCompareModal.tsx`):**
     - Used for BOTH Version History previews AND MCP/Disk `mtime` conflicts: renders **Your Current Version** vs **Incoming / Snapshot Version** as clean rendered Markdown prose (zero red/green code diffs!), with `Apply (Saves Checkpoint First)` or `Keep Mine`.
   - **Shortcuts & Data Safety:**
     - `Ctrl+O` (Quick Switcher) and `Ctrl+Shift+F` (Full-Text Search) work even while typing inside CodeMirror (not blocked by `isEditableTarget`).
     - Flushes pending debounced saves before closing a dirty tab, unmounting a vault, or unmounting `Writer.tsx`.
     - `usePublishScope`: for Desk Drafts publishes `{ scopeType: "draft", scopeId: String(draftId), label, dirty }`; for vault notes publishes `{ scopeType: "draft", scopeId: docKey, label: `${title} (${vault.name}${vault.read_only ? " · Read-Only" : ""})`, dirty }`.

8. **Agent Drawer Co-Authoring Upgrade (`src/AgentDrawer.tsx`):**
   - Remembers default Lyceum agent in `"desk-lyceum-default-agent"` when `pathname.startsWith("/lyceum")`.
   - Adds 1-click **`Insert`**, **`Replace`**, and **`Open Tab`** (reusing `defaultCardTitleFromReply` from `src/conclave/homelabModel.ts`) buttons on assistant replies in Lyceum (if active pane is Read-Only, Lyceum toasts and opens the reply in a new Desk Draft tab; if in Reading Mode, switches to Live Preview and inserts; if selection is empty, `Replace` inserts at last cursor position).
   - Passes `onLinkClick` to `ChatMessageBody` while in Lyceum to dispatch `{ kind: "open-research", url, external: event.shiftKey }`.

### Out of Scope (Staged to Board 4 `Lyceum` Phase 2 Backlog)
- Marginalia comment cards, inline image drop/attachments, outline heading drag-reorder, Knowledge Graph, LaTeX math, footnote hover popovers, citation manager, lined-paper textures, and live OS `notify` file watcher.
- No changes to `core/src/db/`, `Home.tsx`, `FocusRoom.tsx`, `BoardsRoom.tsx`, `Calendar.tsx`, `Reader.tsx`, or `SettingsRoom.tsx`.

---

## 2. UI Surface Contract (`ui-ux-standards`)

- **Responsive:** `h-full min-h-0 flex-1 overflow-hidden`. Desktop (`>= 1024px`) supports 1–3 side-by-side resizable panes + collapsible rails; below `1024px` collapses cleanly to 1 active pane with toggleable rails and zero horizontal overflow at `<= 640px`.
- **Theme & Contrast:** 100% semantic `--desk-*` / Tailwind tokens; `.custodes-framed` + `<FactionCorners />` on rails/headers/modals in Custodes, `Cinzel` titles & optional `Cormorant Garamond` reading typography in Custodes `Scriptorium`, clean editorial minimalism in Quiet. Zero hardcoded hex colors.
- **Interactive States:** Loading `<Skeleton />`, calm empty state (`"The page is blank."`), `role="alert"` banners + toasts, in-flight guards, and authoritative Read-Only lock guards.
- **Accessibility:** Native focusable controls with `focus-visible:ring-2 focus-visible:ring-ring`, `role="dialog"` + `aria-modal="true"` + `useDismissLayer` on Quick Switcher, `ProseCompareModal`, and Mount Vault modal.

---

## 3. Verification Plan
1. **Rust tests (`cargo test --manifest-path src-tauri/Cargo.toml`):**
   - `vaults::tests`: `resolve_vault_file` blocks `..`, absolute paths, hidden dirs (`.git`/`.obsidian`), non-`.md`, and symlink escapes; `resolve_create_target` creates nested dirs safely and blocks symlinked ancestors; `vault_write_note` enforces Rust registry `read_only`, enforces 5 MiB cap, errors on externally deleted file, detects `mtime` conflicts, and writes atomically; `vault_list_files` skips symlinks & hidden dirs; `vault_search_files` skips non-UTF-8 files and returns matches.
   - `research_browser::tests`: `validate_research_url` accepts `http://`/`https://` and blocks `file://`, `javascript:`, `data:`, `tauri://`, and `127.0.0.1:1420` / `localhost:1420`.
2. **TypeScript unit tests (`src/lyceum/lyceumModel.test.ts`):**
   - `parseFrontmatter` / `serializeFrontmatter`, `extractHeadings` (skipping code fences), `extractWikiLinks`, `computeBacklinks` (linked + unlinked), `buildFolderTree`, `computeWritingStats`, `renderTemplate`, `stripForCleanMarkdown`, bounded `saveDocSnapshot` / `readDocSnapshots` (10-per-doc cap, 200KB cap, 1.5 MiB LRU eviction, corrupt JSON recovery).
3. **Full suite:** `bun test`, `bun run build` (`tsc && vite build`), and `cargo test --manifest-path src-tauri/Cargo.toml` all green.
