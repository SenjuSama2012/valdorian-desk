# v0.12.0 Wave 2 — Lyceum Writer's Workbench (`#262` & `#211`)

## Summary

Wave 2 upgrades **Lyceum** (`src/Writer.tsx`, `src/lyceum/*`, `src-tauri/src/vaults.rs`, `src-tauri/src/commands/lyceum.rs`) into a full daily-driver Obsidian/Hermes Markdown workbench without breaking E2EE SQLite drafts:

1. **Dual-Storage Architecture & Bridge (`#211`, ADR 0014):** Keep `Desk Drafts (SQLite)` and `Mounted Vaults (.md)` as coequal first-class worlds, persist the last active vault per device in `RoomUiState`, and add 1-click **Copy to Vault** / **Copy to Desk Drafts** actions.
2. **Full Obsidian-Style Vault Explorer (`#262`):** Expand `vaults.rs` + `LyceumHost` + `LyceumSidebar` with empty-folder visibility, drag-resizable width (`220px–480px`), persisted collapsed folders, inline tree filter + sort (`A–Z` / `Recent`), **New Note in Folder**, **New Folder**, **Rename** (note or folder), **Move to Folder**, **Safe Delete** (notes and empty folders only; refuse recursive delete of non-empty folders), and **Reveal in OS File Manager** (`tauri-plugin-opener`).
3. **Obsidian-Grade Wikilinks & Auto-Spawn (`#211`):** Fix `[[` autocomplete so missing notes show a `Create "[[<Title>]]"` option, move autocomplete & `[[...]]` exit handling into high-priority CodeMirror 6 `keymap` so `Enter`/`Tab` completes and jumps immediately past `]]` (never inserting a newline inside brackets), render `[[Note|Alias]]` and `[[Note#Heading]]` cleanly, style unresolved links distinctly in both Live Preview and Read mode, and make clicking an unresolved `[[Note]]` auto-spawn and open it in the active writable storage.
4. **Obsidian Core Markdown Ergonomics (`#211`):** Add smart list & blockquote continuation (`Enter` continues `- [ ] `, `- `, `1. `, `> `; `Enter` on an empty item exits; `Tab`/`Shift-Tab` indents/outdents lists), expanded auto-pairing with safe multi-delimiter expansion (`**bold**`, `__italic__`, ```` ```fence``` ````) and single-pair backspace delete, and hover tooltips on `[[wikilinks]]`.

---

## Settled Design Decisions (Touchpoint 1)

| # | Decision | Settled Choice |
| --- | --- | --- |
| Q1 | Desk Drafts vs. Mounted Vaults | Keep both first-class + persist last active vault in `RoomUiState` + 1-click Copy Bridge (`Copy to Vault` / `Copy to Desk Drafts`). See `docs/adr/0014-lyceum-dual-storage-vaults-and-drafts.md`. |
| Q2 | File Manager Nav Pane Scope | Full Obsidian-style **Vault Explorer**: drag-resizable width (`220–480px`), persisted collapsed folders, inline tree filter + sort (`A–Z` / `Recent`), empty folders listed, New Note in Folder, New Folder, Rename (note/folder), Move to Folder, Safe Delete, Reveal in OS. |
| Q3 | Mount Default & Delete Safety | Mount modal defaults to **Read-Write** (with explicit checkbox to mount Read-Only + 1-click Read-Only lock in sidebar). ConfirmDialog shows exact `rel_path` before deleting a note or **empty** folder; **refuse recursive delete of non-empty folders**. |
| Q4 | Wikilink Typing & `Enter` Exit | Keep popover open with `Create "[[<Title>]]"` row when no exact match exists; `Enter`/`Tab` completes + consumes trailing `]]` + places cursor right of `]]`; `Enter` inside any closed `[[Text]]` exits past `]]`; support `[[Note|Alias]]` and `[[Note#Heading]]`. |
| Q5 | Clicking `[[Note]]` & Auto-Spawn | Click in Read mode + single-click on non-cursor lines (or `Ctrl/Cmd+Click` anywhere via `posAtCoords`) in Live Preview. Existing notes open (`Ctrl/Cmd+Click` splits; `#Heading` scrolls in both Live Preview and Read mode). Unresolved `[[Note]]` renders muted/dashed and auto-spawns in active writable storage (active RW vault's current folder or Desk Drafts; RO vault shows clear toast) with strict path sanitization. |
| Q6 | Markdown Ergonomics | Smart list & blockquote continuation + `Tab`/`Shift-Tab` list indent/outdent + expanded auto-pairing & single-pair backspace delete (outside code blocks) + hover tooltip on `[[wikilinks]]`. |

---

## Slice 1 — Rust Vault Filesystem Primitives & `DeskHost` Seam (`#262`)

### 1.1 Rust `src-tauri/src/vaults.rs`
Keep all existing functions intact, add `const MAX_SCAN_DIRS: usize = 2_000;`, and enforce `MAX_SCAN_DIRS` in both `walk_vault_md` and `list_folders_for_vault` (gracefully stopping traversal and returning discovered entries without error when the cap is reached).

Shared internal helpers (avoid duplicating symlink/confinement loops):
- **Shared segment validator:** factor one parameterized helper reused by `validate_rel_path`, `validate_rel_folder`, and `resolve_reveal_target` rejecting `\0`, `\`, `..`, `.` (`CurDir`), absolute/drive prefixes, non-UTF-8 segments, and hidden/skipped segments (`is_skipped_segment`: leading `.` or `node_modules`).
- **`verify_no_symlink_ancestors(canonical_root: &Path, clean_rel: &Path) -> Result<PathBuf, String>`:** walks **every** ancestor segment AND the leaf with `fs::symlink_metadata`, rejecting symlinks and verifying `canonicalize(&next).starts_with(canonical_root)` at every step. Reused by `resolve_vault_file` (hardened so in-vault ancestor symlinks cannot redirect reads/renames/deletes!) and `resolve_vault_dir`.
- **`validate_rel_path(rel_path: &str) -> Result<PathBuf, String>` (hardened):** uses the shared segment validator + requires `.md` suffix.
- **`validate_rel_folder(rel_folder: &str) -> Result<PathBuf, String>`:** uses the shared segment validator + rejects empty strings (no `.md` suffix required).
- **`resolve_vault_dir(root: &Path, rel_folder: &str) -> Result<PathBuf, String>`:** canonicalizes `root`, validates `rel_folder` via `validate_rel_folder`, runs `verify_no_symlink_ancestors`, verifies regular directory, and rejects `target == canonical_root`.
- **`ensure_vault_dir_chain(canonical_root: &Path, parent_rel: &Path) -> Result<PathBuf, String>`:** extracted from `resolve_create_target`. Walks every segment of `parent_rel`: rejects symlinks and non-directory collisions, creates missing segments with `fs::create_dir`, and verifies `canonicalize(&next).starts_with(canonical_root)` at every step. Reused by `resolve_create_target`, `create_folder_for_vault`, `rename_note_for_vault`, and `rename_folder_for_vault`.
- **`two_step_case_rename(src: &Path, dst: &Path) -> Result<(), String>`:** used for same-parent case-only renames (`old_parent == new_parent && old_norm.to_lowercase() == new_norm.to_lowercase() && old_norm != new_norm`). Picks a unique sibling `.lyceum-rename-<pid>-<nonce>.tmp` where `fs::symlink_metadata(&tmp).is_err()` (retrying nonce on collision), renames `src -> tmp`, checks `fs::symlink_metadata(&dst).is_err()` **after** step 1 (prevents overwriting an existing sibling on case-sensitive Linux while avoiding false positives on APFS/NTFS; rolls back `tmp -> src` if `dst` exists), then renames `tmp -> dst` (rolling back `tmp -> src` on step-2 failure).
- **Iterative traversal:** `walk_vault_md` and `list_folders_for_vault` use an explicit `Vec<PathBuf>` stack (matching `vault_watcher::register_safe_subtree`) capped at `MAX_SCAN_DIRS = 2_000`.

New public vault functions:
- **`list_folders_for_vault(vault: &MountedVault) -> Result<Vec<String>, String>`:**
  - Walks `canonical_root` with non-symlink `is_skipped_segment` checks capped at `MAX_SCAN_DIRS = 2_000`.
  - Returns sorted, forward-slash-normalized relative folder paths (including empty folders).
- **`create_folder_for_vault(vault: &MountedVault, rel_folder: &str) -> Result<String, String>`:**
  - Rejects if `vault.read_only`. Validates `rel_folder`, checks leaf does not exist (`symlink_metadata`), creates chain via `ensure_vault_dir_chain`, returns normalized `rel_folder`.
- **`rename_note_for_vault(vault: &MountedVault, old_rel_path: &str, new_rel_path: &str) -> Result<VaultFileEntry, String>`:**
  - Rejects if `vault.read_only`.
  - Validates both paths via `validate_rel_path`, resolves `src` via `resolve_vault_file`.
  - If `old_norm == new_norm`, returns fresh `VaultFileEntry` as a no-op.
  - Checks `is_same_parent_case_only = old_parent == new_parent && old_norm.to_lowercase() == new_norm.to_lowercase()`.
  - If `is_same_parent_case_only`: runs `two_step_case_rename(&src, &canonical_root.join(&new_clean))` directly (**do not** call `resolve_create_target`).
  - Otherwise: ensures destination parent via `ensure_vault_dir_chain(&canonical_root, new_parent)` (allowing moving notes into a new folder path or changed parent casing on Linux), verifies destination does not exist via `symlink_metadata`, and performs `fs::rename(&src, &dst)`.
  - Note: metadata-only rename/delete inherit `MAX_FILE_BYTES` from `resolve_vault_file` (or callers may pass `check_size: false` on rename/delete if oversized `.md` cleanup is needed).
  - Returns fresh `VaultFileEntry`.
- **`rename_folder_for_vault(vault: &MountedVault, old_rel_folder: &str, new_rel_folder: &str) -> Result<String, String>`:**
  - Rejects if `vault.read_only`.
  - Validates both paths via `validate_rel_folder` and resolves `src` via `resolve_vault_dir` (ancestor + leaf symlink checks).
  - If `old_norm == new_norm`, returns `old_norm` as a no-op.
  - Checks `is_same_parent_case_only = old_parent == new_parent && old_norm.to_lowercase() == new_norm.to_lowercase()`.
  - When `!is_same_parent_case_only`, rejects moving a folder into itself or a descendant using **separator-aware** matching (`new_norm == old_norm || new_norm.starts_with(&format!("{old_norm}/"))`) so sibling renames like `Research` → `Research2` succeed.
  - If `is_same_parent_case_only`: runs `two_step_case_rename(&src, &dst)` with post-step-1 collision check and rollback.
  - Otherwise: ensures destination parent via `ensure_vault_dir_chain`, verifies `dst` does not exist via `symlink_metadata`, and performs `fs::rename(&src, &dst)`.
- **`delete_note_for_vault(vault: &MountedVault, rel_path: &str) -> Result<(), String>`:**
  - Rejects if `vault.read_only`. Resolves via `resolve_vault_file` and calls `fs::remove_file(&target)`.
- **`delete_folder_for_vault(vault: &MountedVault, rel_folder: &str) -> Result<(), String>`:**
  - Rejects if `vault.read_only`. Resolves via `resolve_vault_dir` and calls `fs::remove_dir(&target)` (**never** `remove_dir_all`). Non-empty directories return: `"Only empty folders can be deleted from Lyceum. Move or delete the files inside first."`
- **`resolve_reveal_target(vault: &MountedVault, rel_path: Option<&str>) -> Result<PathBuf, String>`:**
  - When `rel_path` is `None` or empty, canonicalizes and verifies `vault.root_path` is a non-symlink directory.
  - When `rel_path` is `Some(p)`: inspects `fs::symlink_metadata(canonical_root.join(clean_rel))` **first** (after rejecting `\0`, `\`, `..`, absolute, `.`, hidden, `node_modules`) so folders ending in `.md` are handled cleanly: symlinks are rejected, directories route through `resolve_vault_dir`, and files route through `resolve_vault_file`.
  - Called by Tauri command `vault_reveal_in_os` which invokes `app.opener().reveal_item_in_dir(&target)` (zero shell execution).

### 1.2 Vault Watcher Cleanup (`src-tauri/src/vault_watcher.rs`)
- In the event loop alongside `EventKind::Remove(_)`, also call `unwatch_removed_subtree` when `EventKind::Modify(ModifyKind::Name(_))` removes/renames a directory path that no longer exists, preventing watched-dir drift toward `MAX_WATCHED_DIRS`.

### 1.3 Tauri Commands (`src-tauri/src/commands/lyceum.rs` & `src-tauri/src/lib.rs`)
Register 7 new commands. Every new command calls `app_lock.require_unlocked()?`, resolves `vault_id` from `VaultRegistry` (never accepting raw client paths), offloads I/O via `spawn_blocking`, and maps raw `std::fs` / `opener` errors to fixed generic user-facing strings (zero OS home path leaks):
- `vault_list_folders(vault_id)`
- `vault_create_folder(vault_id, rel_folder)`
- `vault_rename_note(vault_id, old_rel_path, new_rel_path)`
- `vault_rename_folder(vault_id, old_rel_folder, new_rel_folder)`
- `vault_delete_note(vault_id, rel_path)`
- `vault_delete_folder(vault_id, rel_folder)`
- `vault_reveal_in_os(vault_id, rel_path: Option<String>)`

### 1.4 `DeskHost` & Preview Parity (`src/desk/slices.ts`, `src/desk/tauri/slices.ts`, `src/desk/preview/lyceum.ts`, `src/desk/deskSlices.test.ts`)
Add matching methods to `LyceumHost`, `tauri/slices.ts`, and in-memory `preview/lyceum.ts`:
- `vaultListFolders(vaultId: string): Promise<string[]>`
- `vaultCreateFolder(vaultId: string, relFolder: string): Promise<string>`
- `vaultRenameNote(vaultId: string, oldRelPath: string, newRelPath: string): Promise<VaultFileEntry>`
- `vaultRenameFolder(vaultId: string, oldRelFolder: string, newRelFolder: string): Promise<string>`
- `vaultDeleteNote(vaultId: string, relPath: string): Promise<void>`
- `vaultDeleteFolder(vaultId: string, relFolder: string): Promise<void>`
- `vaultRevealInOs(vaultId: string, relPath?: string | null): Promise<void>` (resolves cleanly as a no-op in preview adapter).

---

## Slice 2 — Vault Explorer UI, `RoomUiState` Persistence & Storage Bridge (`#262` & `#211`)

### 2.1 `RoomUiState` Extensions (`src/desk/roomUiState.ts`)
Add 4 sanitized per-device fields (reusing `safeParseRecord` + `FORBIDDEN_KEYS` + `MAX_RECORD_ENTRIES = 256`; read/write stays in `Writer.tsx`, passing `initialActiveVaultId` into `createLyceumWorkspace` so headless unit tests never mutate module-level `cachedState`):
- `lyceumSidebarWidthPx: number` — `clampLyceumSidebarWidth(value: unknown, viewportWidth?: number): number`, clamping `[220, Math.min(480, Math.max(220, Math.floor(viewportWidth * 0.45)))]`, default `264`.
- `lyceumActiveVaultId: string` — default `"desk"`, trimmed, max 128 chars, rejects control chars. If unmounted on load, falls back cleanly to `"desk"` in UI state (overwriting only when user changes vaults or unmounts).
- `lyceumCollapsedFolders: Record<string, boolean>` — keyed by `${vaultId}:${folderPath}`, updated via existing `toggleCollapsedKey`. Documented tradeoff: entries beyond `MAX_RECORD_ENTRIES = 256` evict oldest keys.
- `lyceumTreeSort: "alpha_asc" | "mtime_desc"` — default `"alpha_asc"`.

### 2.2 `lyceumModel.ts` & `lyceumWorkspace.ts` Updates
- **`TreeItem.mtimeMs`:** Add optional `mtimeMs?: number` to `TreeItem` (keeping `lyceumModel.test.ts` untouched; `buildFolderTree` defaults missing `mtimeMs` to `0`). `selectTreeItems` populates `f.mtime_ms` for vault files and `Date.parse(d.updated_at) || 0` for Desk Drafts.
- **`buildFolderTree(items, emptyFolders = [], sortMode = "alpha_asc", filterQuery = "")`:**
  - Merges `emptyFolders` (from `vaultListFolders`) into the `FolderNode` hierarchy so empty folders always render.
  - Sorts folders alphabetically (case-insensitive) and notes by `alpha_asc` (title A–Z) or `mtime_desc` (newest first, tie-breaking by title A–Z).
  - When `filterQuery` is non-empty, case-insensitively matches note title OR folder path; if a folder matches, keeps all descendant notes/subfolders inside it visible and auto-expands ancestor paths without mutating persisted `lyceumCollapsedFolders`.
- **`LyceumWorkspace` state & operations:**
  - Track `vaultFolders: Record<string, string[]>` alongside `vaultFiles`. Refresh both inside the existing `setActiveVault`, `refreshVaultFiles` (avoiding duplicate fetches from `useLyceumVaultSync.ts`), `loadInitial` (when restoring a mounted vault), and `desk://vault-changed`.
  - **Initial load precedence:** pass deep-link intent (`?draft=<id>` or `?note=...&vault=...`) into `loadInitial` so URL deep links override `initialActiveVaultId` and set `activeVaultId` cleanly without flashing `draftList[0]`. When restoring a mounted vault without a deep link, fetch its `vaultFiles` and `vaultFolders` (leaving `pane-1` empty unless a note is clicked).
  - **`createVaultFolder(vaultId, relFolder)`:** creates folder and refreshes `vaultFolders`.
  - **`createNoteInFolder(folderPath, title?, body?, opts?: { exactFileName?: boolean })`:**
    - When `opts?.exactFileName` is `true` (used by **Wikilink Auto-Spawn**), uses the sanitized display title as the filename (`Research/My Note.md`) so `VaultFileEntry.title` (`rel.file_stem()`) matches `"My Note"` immediately and the link turns resolved!
    - When `opts?.exactFileName` is omitted/`false` (used by `+ Note` / `New Note Here`), uses `slugFilename` with `-2`, `-3` collision suffixing.
  - **`renameVaultNote(vaultId, oldRelPath, newRelPath)`:**
    - Flushes dirty buffer (`await flushBuffer(oldKey)`) and clears pending `saveTimers` / awaits `inFlightSaves` / clears `pendingResave` before calling `host.vaultRenameNote`. If `flushBuffer` returns `"conflict"` or `"error"`, **abort** the rename cleanly (no silent data loss).
    - On success, call `renameDocSnapshots(pairs)` *before* `updateState` swaps `activeBuffer`, atomically remap `buffers`, `panes` (`tabs`, `activeKey`), `conflicts`, `pendingEditorActions`, and `pendingScrolls`, and fire `onDocKeysRemapped(pairs)` so `Writer.tsx` remaps React `pinnedKeys` + `LYCEUM_PINS_KEY` and `LyceumEditorPanes.tsx` remaps React `wordGoals` + `LYCEUM_WORD_GOALS_STORAGE_KEY`.
  - **`renameVaultFolder(vaultId, oldRelFolder, newRelFolder)`:**
    - Flushes all dirty buffers under `${oldRelFolder}/` (aborting on flush conflict/error), calls `host.vaultRenameFolder`, and remaps all matching keys with the same pipeline as `renameVaultNote`.
  - **`deleteVaultNote(vaultId, relPath)`:**
    - Cancels pending `saveTimers`, calls `host.vaultDeleteNote` **first**, and only on success closes open tabs/buffers/auxiliary maps for that key (never losing open tabs if deletion fails).
  - **`deleteVaultFolder(vaultId, relFolder)`:** calls `host.vaultDeleteFolder` and refreshes `vaultFolders`.
  - **`copyDraftToVault(draftId, targetVaultId, targetFolder?)`:**
    - Reads live edits from `state.buffers` if the draft is open (else `state.drafts`).
    - Always fetches `host.vaultListFiles(targetVaultId)` if not yet cached (so `-2`/`-3` collision detection works even when viewing `"desk"`), then refreshes `vaultFiles`/`vaultFolders` after creating.
    - Sanitizes `targetFolder ?? draft.folder` via `sanitizeRelativeVaultKey` (falling back to `""` on invalid segments). Serializes YAML frontmatter (`---\ntags:\n  - ...\n---\n`) only when `tags.length > 0`, followed by `# <title>\n\n<body>`.
    - Returns the created `VaultNoteContent` so `Writer.tsx` shows a toast with an `"Open"` button (`PushToastOptions`) that switches `activeVaultId` and opens the note.
  - **`copyVaultNoteToDrafts(vaultId, relPath)`:**
    - Reads live edits from `state.buffers` if open (else `host.vaultReadNote`), strips YAML frontmatter via `parseFrontmatter` (stripping surrounding `[...]` when importing YAML flow array `tags: [a, b]`), creates a new SQLite Desk Draft preserving title and folder, switches `activeVaultId` to `"desk"`, and opens the new draft in `activePane`.

### 2.3 `LyceumSidebar.tsx`, `LyceumModals.tsx` & `ProseCompareModal.tsx`
- Update `LyceumSidebar.tsx` empty-state guard to check `folderTree.children.length === 0 && folderTree.items.length === 0` so empty folders render even when a vault has 0 `.md` files.
- Replace ephemeral `collapsedFolders` `useState` in `LyceumSidebar.tsx` with `RoomUiState.lyceumCollapsedFolders` + `toggleCollapsedKey`.
- **Drag-resizable right edge** on `LyceumSidebar` (`220px–480px` on desktop, `role="separator"`, `aria-orientation="vertical"`, keyboard `ArrowLeft`/`ArrowRight` resize by 16px, double-click resets to `264px`), calling `bumpLayoutEpochRaf()` so any docked Research Browser realigns cleanly.
- **Files tab controls:** Vault switcher `<select>` + `Mount` button (`FolderPlus`), inline `Filter files…` input with clear button, and compact action row (`+ Note`, `+ Folder` [RW vault only], `Daily`, `Template`, `Sort A–Z / Recent`, `Collapse All / Expand All` scoped strictly to the active vault's folders).
- **Folder row context menu:** `New Note Here` (when writable), `New Subfolder` (when writable, **vault only** — SQLite Desk Drafts cannot store empty folders), `Rename Folder` (when writable, vault only), `Reveal in File Manager` (vault only, desktop), `Delete Empty Folder` (when writable, vault only → ConfirmDialog).
- **File row context menu:** Existing (`Open in Split`, `Copy Desk Link`, `Pin to Focus`, `Send to Hermes`) plus `Rename` (vault note when writable, stem-only preserving folder + `.md`), `Move to Folder…` (vault note when writable, dropdown of `vaultFolders` + `(Root)`), `Copy to Vault…` (when viewing Desk Drafts and >= 1 RW vault mounted; copies directly if 1 RW vault, opens picker modal if >= 2), `Copy to Desk Drafts` (when viewing a vault note), `Reveal in File Manager` (vault note, desktop), `Delete` (ConfirmDialog showing exact `rel_path` or draft title).
- **Mount Vault Modal (`LyceumModals.tsx`):** Default `mountReadOnly` to `false` (Read-Write ready), with explicit checkbox `"Mount as Read-Only (lock edits)"`.
- **Modal Portals:** Portal `Quick Switcher`, `Mount Vault`, `New Folder / Rename / Move / Copy to Vault` dialog, and `ProseCompareModal.tsx` to `document.body` (`max-h-[85vh]`) with `useDismissLayer(..., { occludesWebview: true })` (`ConfirmDialog.tsx` is already portaled and dismiss-layered). Defer any modal/inline-input unmount triggered by `Enter` via `requestAnimationFrame` (WebKitGTK AT-SPI safety).

---

## Slice 3 — Obsidian-Grade Wikilinks, `Enter` Exit & Auto-Spawn (`#211`)

### 3.1 Pure Wikilink Helper Module (`src/lyceum/wikilinkModel.ts` + unit tests)
Single source of truth for wikilink parsing, sanitization, cursor exit, and resolution (update `extractWikiLinks`, `computeBacklinks`, and `stripForCleanMarkdown` in `src/lyceum/lyceumModel.ts` to delegate to `parseWikiLinkRaw` so `[[Note#Heading]]` works everywhere):
- **`parseWikiLinkRaw(rawInner: string)`:** parses `[[Target#Heading|Alias]]`, `[[Target|Alias]]`, `[[Target#Heading]]`, `[[#Heading]]`, `[[Target]]` → `{ raw, target, heading, alias, displayText }`.
- **`sanitizeWikiSpawnPath(rawTarget: string, baseFolder: string)`:** strips heading/alias, layers strict checks (Windows drive prefixes, hidden `.` segments, `node_modules`, raw `%` / double-encoded `%252e%252e`) on top of `isSafeNoteRelPath`, strips trailing `.md` for leaf `title`, joins with `baseFolder` only when `rawTarget` has no `/`, returns `{ ok: true; folder; title; relPath } | { ok: false; reason }`.
- **`findEnclosingWikiLink(lineText: string, offsetInLine: number)`:** detects caret inside an open or closed `[[...]]` token on the current line (outside fenced code blocks and inline backticks) → `{ openFrom, closeTo, innerText, hasClosingBrackets }`.
- **`resolveWikiLinkTarget(rawInner, activeVaultId, drafts, vaults, vaultFiles)` (in `lyceumSelectors.ts`):**
  1. Desk entity links (`parseEntityLinkTarget`) handled first by callers (`isWikiLinkResolved` returns `true` for valid `card:#id` / `book:id` / `note:...`).
  2. Intra-note `[[#Heading]]` (`target === "" && heading`) returns `{ kind: "heading", heading }`.
  3. Priority order for note targets: active storage (`activeVaultId`) → Desk Drafts (if not already checked) → other mounted vaults in registry order. Matches exact `rel_path` (with or without `.md`), exact case-insensitive title, or suffix path (`Subfolder/Note`).
- **`isWikiLinkResolved(rawInner, ctx): boolean`:** delegates to `parseEntityLinkTarget` + `resolveWikiLinkTarget` so Live Preview and Read mode never disagree.

### 3.2 `CodeMirrorEditor.tsx` Wikilink UX
- **CM6 `Prec.high` Keymap (replacing React `onKeyDown` div handler):**
  - Read live `slashOpen`, `wikiOpen`, filtered lists, indices, and callbacks from refs so closures never go stale across `cacheKey` lifetimes.
  - Precedence: (1) Slash menu keys (`ArrowUp`/`ArrowDown`/`Enter`/`Tab`/`Escape`), (2) Wiki autocomplete keys (`ArrowUp`/`ArrowDown`/`Enter`/`Tab`/`Escape`), (3) `findEnclosingWikiLink` `Enter`/`Tab` exit (jumps caret immediately to right of `]]`, closing `]]` if unclosed), (4) Slice 4 smart list/blockquote `Enter`, `Tab`/`Shift-Tab`, and `Backspace` pair-delete (outside fenced code blocks and inline backticks).
  - Update/close `wikiOpen` on **both** `update.docChanged` and `update.selectionSet`: close `wikiOpen` when the caret moves out of `[[...`, enters an already-closed `[[...]]` token, or after `#` / `|` is typed (so `Enter`/`Tab` hits Precedence (3) cleanly without wiping `|Alias` or `#Heading`!).
  - When `wikiQuery` has no exact case-insensitive match, keep the popover open with `Create "[[<Title>]]"`.
- **Live Preview Rendering & Live Staleness Fix:**
  - Forward `isWikiLinkResolved`, `wikiVersion`, and `onWikiLinkClick` through `LazyCodeMirrorEditor.tsx` into `CodeMirrorEditor`.
  - Pass `isWikiLinkResolvedRef` / `wikiVersion: number` into `CodeMirrorEditor` and include `wikiVersion` in the `visualCompartment` reconfigure `useEffect` so auto-spawning or renaming a note immediately updates styling.
  - Skip inline-backtick spans in `buildLivePreviewDecorations` so `` `[[Code]]` `` is never decorated as a clickable wikilink.
  - Non-cursor lines:
    - `[[Target|Alias]]` hides `[[Target|` and `]]` (`.cm-lp-mark-hidden`) and renders `Alias`.
    - `[[Target#Heading]]` renders `Target#Heading` via `.cm-lp-wikilink` / `.cm-lp-wikilink-unresolved` (dashed muted style).
    - Adds `data-wikilink-target` and React/DOM-escaped `title` tooltip (`"Open <target> (Ctrl/Cmd+Click for split)"` vs `"Click to create <target>"`).
- **Live Preview Click Handler (`mousedown` in `EditorView.domEventHandlers`):**
  - On non-cursor lines: clicking a `.cm-lp-wikilink` / `.cm-lp-wikilink-unresolved` span calls `event.preventDefault()` + `onWikiLinkClick(target, { split: event.ctrlKey || event.metaKey })`.
  - On cursor lines (no `.cm-lp-wikilink` DOM span): `Ctrl/Cmd+Click` computes `view.posAtCoords({ x: event.clientX, y: event.clientY })` + `findEnclosingWikiLink`; if inside `[[...]]`, calls `event.preventDefault()` + `onWikiLinkClick(...)`.

### 3.3 Auto-Spawn in `Writer.tsx` & Read Mode (`src/markdown.tsx`, `src/lyceum/LyceumEditorPanes.tsx`)
- `activeNoteFolder`: if `activeBuffer` belongs to the active RW vault (or Desk Drafts when viewing Desk Drafts), use its `folder`; otherwise `""`.
- `handleWikiLinkClick(rawTarget, event)`:
  1. Parse `rawTarget` with `parseWikiLinkRaw` **first** so aliased entity links (`[[card:#12|Task]]`) resolve via `parseEntityLinkTarget`.
  2. Intra-note `[[#Heading]]` scrolls the active pane to the matching heading (case-insensitive text or slug match).
  3. Resolved notes open (`split` on `Ctrl/Cmd+Click`) and scroll to `#Heading` if present.
  4. Unresolved notes sanitize via `sanitizeWikiSpawnPath(parsed.target, activeNoteFolder)` — invalid paths toast an error; Read-Only vaults toast an unlock hint; RW vaults call `workspace.createNoteInFolder(sanitized.folder, sanitized.title, "# <Title>\n\n", { exactFileName: true })` (from explicit user click only, never programmatic/agent calls); Desk Drafts call `workspace.createNewNote({ title: sanitized.title, body: "# <Title>\n\n", folder: sanitized.folder })`.
- `src/markdown.tsx` & `LyceumEditorPanes.tsx`:
  - Pass `isWikiLinkResolved` prop into `<Markdown>` so unresolved links render with muted dashed styling in Read mode too.
  - Reuse the existing **boolean** `headingIds` prop on `<Markdown>` (do **not** change its type — keeps `LocalBookViewer.tsx` working) and consume `pendingScrolls` in Read mode by scrolling `paneScrollRef.current?.querySelector(\`#md-heading-${scroll.line - 1}\`)` scoped to the active pane container.

---

## Slice 4 — Obsidian Core Markdown Editing Ergonomics (`#211`)

Create `src/lyceum/markdownErgonomics.ts` (+ unit tests) wired into `CodeMirrorEditor.tsx`. **Keep `export function planBracketAutoPair(...)` as a thin wrapper in `CodeMirrorEditor.tsx`** so `src/lyceum/lyceumModel.test.ts` continues passing untouched.

1. **Smart List & Blockquote Continuation (`Enter`, below autocomplete & wikilink exit):**
   - Outside fenced code blocks with collapsed selection:
     - **Check task list FIRST** (`^(\s*)([-*+])\s+\[([ xX])\]\s*(.*)$`): non-empty inserts `\n${indent}${marker} [ ] ` (splitting mid-line text after caret onto the new line); empty/whitespace-only clears the marker line.
     - Unordered list (`^(\s*)([-*+])\s+(.*)$`): same continuation / empty exit.
     - Ordered list (`^(\s*)(\d+)([.)])\s+(.*)$`): increments `${num + 1}${delim} ` / empty exit.
     - Blockquote (`^(\s*(?:>\s*)+)(.*)$`): repeats prefix / empty exit.
2. **List Indent / Outdent (`Tab` / `Shift-Tab`, below autocomplete):**
   - Matches task, unordered, and ordered (`1.` / `1)`) list lines across single or multi-line selections (indents/outdents only list lines when a selection mixes list and non-list lines). `Tab` prepends 2 spaces per line (preserving cursor offset); `Shift-Tab` strips up to 2 leading spaces. Falls back to `indentWithTab` when no selected line is a list item.
3. **Expanded Auto-Pairing & Single-Pair Backspace Delete:**
   - **Asymmetric pairs (`[`, `(`):** auto-pair outside code blocks/inline backticks; typing closing `]` or `)` skips over if immediately after caret.
   - **Symmetric multi-delimiter pairs (`*`, `_`, `` ` ``):**
     - Inside fenced code blocks: disabled.
     - When immediately preceded by a matching opening char inside an empty pair (`*|*`, `_|_`, `` `|` ``, ```` ``|`` ````): typing the same char **expands** (`**|**`, `__|__`, ```` ```|``` ````) instead of skipping over (so `**bold**` and ```` ```fence``` ```` always work!).
     - When skipping over a **closing** delimiter after non-empty content (e.g. `*word|*`, `` `code|` ``): jumps right of the closing delimiter.
     - Word-boundary guard for `_` and `*`: skip auto-pair when immediately preceded by an alphanumeric char (avoids `foo_bar` / `2*3`).
   - **Quotes (`"`):** auto-pair only at start-of-line or after whitespace/opening bracket; skip over if immediately followed by `"`.
   - **Selection wrapping (`from !== to`):** wrap selected text in `${open}${selected}${close}` and keep selection inside (`anchor: from + open.length, head: to + open.length`).
   - **Backspace pair-delete:** registered in the `Prec.high` keymap, disabled inside fenced code blocks and inline backticks; collapsed cursor between matching single-char delimiters (`[]`, `()`, `""`, `` `` ``, `**`, `__`) deletes exactly 1 char on each side (`**|**` → `*|*`, `*|*` → `|`).

---

## Trust & Privacy Boundary

Following `skills/security-standards/SKILL.md` and `skills/desktop-os-nuances/SKILL.md`:
- **Access Control & AppLock:** Every new Tauri vault command enforces `app_lock.require_unlocked()?` and resolves `vault_id` strictly from backend `VaultRegistry` (never trusting raw client paths or client-side `read_only` flags). *(Note: pre-existing draft commands in `commands/lyceum.rs` are untouched by Wave 2.)*
- **Filesystem Confinement, Symlinks & TOCTOU:** Every path op validates relative paths fail-closed (no `..`, `.`, `\`, `\0`, absolute/drive prefixes, hidden `.git`/`.obsidian`/`node_modules` segments), rejects symlinks at every ancestor AND leaf via `symlink_metadata`, verifies `canonicalize(...).starts_with(&canonical_root)`, caps `MAX_FILE_BYTES` (5 MiB) and `MAX_SCAN_DIRS` (2,000), uses `fs::remove_dir` (never `remove_dir_all`), and rolls back step-2 failures on case-only renames.
- **No Shell Invocation:** `vault_reveal_in_os` uses `tauri-plugin-opener::OpenerExt::reveal_item_in_dir` directly — zero shell execution.
- **Wikilink Auto-Spawn Safety:** Runs strictly from explicit user click events (never programmatic/agent navigation), sanitized by `sanitizeWikiSpawnPath` on the client and authoritatively validated by `create_note_for_vault` in Rust.
- **Redacted Errors:** All 7 new Rust commands return fixed generic user-facing strings (no raw `std::fs` / `opener` `{err}` OS paths).

---

## UI Surface Contract

Referencing `DESIGN.md`, `skills/ui-ux-standards/SKILL.md`, and `skills/ui-ux-best-practices/SKILL.md`:
- **Layout Hierarchy:** `LyceumSidebar` (`Vault Explorer`) is collapsible and drag-resizable `220px–480px` on desktop (`>= 1024px`), overlay drawer on compact (`< 1024px`), persisted in `RoomUiState`. Includes vault switcher + Mount, `Filter files…` input, action row (`+ Note`, `+ Folder`, `Daily`, `Template`, `Sort`, `Collapse/Expand All`), Pinned section, and folder/file tree.
- **Interactive States:** Loading skeletons, empty vault/filter states, muted empty folders (for right-click `New Note Here` / `Delete Empty Folder`), disabled write controls with tooltips on Read-Only vaults, inline error banner with dismiss button.
- **Modals & Overlays:** All Lyceum dialogs (`Quick Switcher`, `Mount Vault`, `New Folder / Rename / Move`, `Delete ConfirmDialog`, `ProseCompareModal`) portal to `document.body` (`max-h-[85vh]`) and register with `useDismissLayer(..., { occludesWebview: true })`.
- **CSS & Motion Hygiene:** Zero `transition-all`, zero layout-property CSS transitions, zero raw `innerHTML` sinks; `node scripts/ui-slop-check.mjs --full-tree` stays at `0` hard violations.

---

## Verification Plan

- **Rust (`src-tauri`):** Unit tests in `src-tauri/src/vaults.rs` covering `MAX_SCAN_DIRS`, `list_folders_for_vault` (including empty folders & skipped dirs), `create_folder_for_vault`, `rename_note_for_vault` (including case-only rename & `old == new` no-op), `rename_folder_for_vault` (sibling prefix `Research`→`Research2`, descendant rejection, case-only rename), `delete_note_for_vault`, `delete_folder_for_vault` (empty succeeds, non-empty rejected), `resolve_reveal_target` (including folder named `notes.md`), symlink escape on ancestor & leaf, `\0`/`\` rejection, and Read-Only lock enforcement.
- **TypeScript (`bun test`):** `deskSlices.test.ts`, `roomUiState.test.ts`, `wikilinkModel.test.ts`, `markdownErgonomics.test.ts`, `lyceumModel.test.ts` (preserving `planBracketAutoPair` import), and `lyceumWorkspace.test.ts`.
- **Full Repo Gates:** `cargo test --workspace`, `cargo test --manifest-path core/Cargo.toml`, `cargo test --manifest-path src-tauri/Cargo.toml`, `cargo deny check`, `bun test`, `bun run build`, `node scripts/ui-slop-check.mjs --full-tree`, `node scripts/db-hygiene-check.mjs`, `node scripts/pre-push-leak-check.mjs`.
