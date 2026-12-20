# Goldfish Stranger-Read Report — `docs/specs/v0-12-wave-2-lyceum-workbench.md`

## Round 1

**Fence:**
- **IS:** Wave 2 Lyceum Writer's Workbench (`#262` & `#211`) — (1) dual-storage persistence of active vault + 1-click Copy Bridge (`Desk Drafts` ↔ `Mounted Vaults`), (2) Vault Explorer filesystem primitives (`list_folders`, `create_folder`, `rename_note`, `rename_folder`, `delete_note`, `delete_folder` empty-only, `reveal_in_os`), `DeskHost` parity, and `LyceumSidebar` UI, (3) Obsidian-grade wikilink typing, `Enter`/`Tab` exit, alias/heading display, click navigation & auto-spawn with path sanitization, and (4) smart list/blockquote continuation, list indent/outdent, and expanded auto-pairing/backspace pair-delete in `CodeMirrorEditor.tsx`.
- **IS NOT:** Deprecating SQLite Desk Drafts, adding recursive non-empty folder deletion, building a new sync protocol for local vault folders, modifying the sync server, changing Themes/Motion/Opening screens (Wave 3), or touching other rooms outside Lyceum's existing seams.

**Reader Status:**
- Naive (Cold Builder): completed (`flash`)
- Skeptic (YAGNI & Duplication): completed (`flash`)
- Hostile (Break-It Adversary & AppSec Threat Modeler): completed (`inherit`)

### Deduplicated Findings & Round 1 Triage

| ID | Severity | Source(s) | Summary | Move |
| --- | --- | --- | --- | --- |
| B1 | Blocker | Naive #1, Skeptic #2, Hostile #3 | `rename_note_for_vault` calling `resolve_create_target` breaks case-only renames on case-insensitive FS; missing ancestor symlink check, `old == new` rule, sibling prefix check, and two-step rename rollback. | **Fix** — extract `ensure_vault_dir_chain` + `resolve_vault_dir`; check case-only rename before existence check; add step-2 rollback and component-aware descendant check. |
| B2 | Blocker | Naive #2 | Wikilink auto-spawn (`My Note.md`) contradicted `createNoteInFolder` (`folder/slug.md`), breaking round-trip `resolveWikiLinkTarget`. | **Fix** — add `exactFileName?: boolean` option to `createNoteInFolder` (auto-spawn keeps sanitized title stem; `+ Note` keeps slugging). |
| M1 | Major | Hostile #2, Skeptic m1, Naive #4 | `MAX_SCAN_DIRS = 2_000` referenced in spec does not exist in `src-tauri/src/vaults.rs`. | **Fix** — explicitly add `const MAX_SCAN_DIRS: usize = 2_000;` to `vaults.rs` (truncate gracefully when hit). |
| M2 | Major | Hostile #4, Naive #4 | `validate_rel_folder` signature ambiguous on `""`; `validate_rel_path` missing `\0`/`\` POSIX rejection; `sanitizeWikiSpawnPath` omitted `node_modules`/`\` and `isSafeNoteRelPath` alignment. | **Fix** — single-purpose strict `validate_rel_folder`, harden `validate_rel_path`, align `sanitizeWikiSpawnPath` with `isSafeNoteRelPath` + `node_modules`. |
| M3 | Major | Hostile #5 | `resolve_reveal_target` routed folders named `*.md` to `resolve_vault_file`. | **Fix** — inspect `symlink_metadata` first (`is_dir()` vs `is_file()`). |
| M4 | Major | Hostile #6, Skeptic #5, Naive #5 | `renameVaultNote`/`renameVaultFolder`/`deleteVaultNote` lacked dirty flush, in-flight save coordination, `conflicts`/`pendingEditorActions`/`pendingScrolls`/`wordGoals` remapping, and `pinnedKeys` React callback; delete ordering risked losing tabs on error. | **Fix** — flush/cancel timers before rename; remap all keyed maps + `onDocKeysRemapped`; delete on disk before closing tabs. |
| M5 | Major | Naive #6, Skeptic #5 | `copyDraftToVault` / `copyVaultNoteToDrafts` omitted serialization format, unloaded-vault fetch, dirty buffer source, and toast `"Open"` action type. | **Fix** — specify full Copy Bridge contract (fetch `vaultListFiles` if uncached, YAML tags frontmatter, `parseFrontmatter` strip on import, `PushToastOptions` Open action). |
| M6 | Major | Hostile #7, Skeptic #3, Naive #9 | Raw `resolvedWikiSet` drifted from `resolveWikiLinkTarget` / `parseEntityLinkTarget`; Live Preview staleness & cursor-line `Ctrl/Cmd+Click` lacked `posAtCoords`; Read-mode `#Heading` scroll lacked `headingIds`; `activeNoteFolder` undefined; `lyceumModel.ts` wikilink helpers didn't strip `#Heading`. | **Fix** — single `isWikiLinkResolved` helper reusing `parseWikiLinkRaw`/`resolveWikiLinkTarget`/`parseEntityLinkTarget`; live `visualCompartment` updates; `posAtCoords` handler; `headingIds` in Read mode; lock `Target#Heading` mark display; update `lyceumModel.ts` helpers. |
| M7 | Major | Skeptic #4, Naive #10, Hostile m8 | CM6 `keymap` runs before React `onKeyDown`; `wikiOpen` ignored `selectionSet`; `wikiQuery` with `#`/`|` broke substring match. | **Fix** — move autocomplete keys & `findEnclosingWikiLink` exit into `Prec.high` CM6 `keymap` via refs; update `wikiOpen` on `selectionSet`; match query before `#`/`|`. |
| M8 | Major | Skeptic #1, Naive #11 | `planMarkdownAutoPair` skip-over broke `**bold**` & ```` ```fence``` ````; broke `planBracketAutoPair` import in `lyceumModel.test.ts`; task-list regex collided with unordered list; `isInsideInlineBackticks` blocked closing `` ` `` skip-over. | **Fix** — keep `planBracketAutoPair` export wrapper; specify expansion vs skip-over rules, single-char backspace pair-delete, task-before-unordered regex order, and `Tab`/`Shift-Tab` details. |
| M9 | Major | Naive #7, Skeptic m2 | `buildFolderTree` signature missing `filterQuery`; `TreeItem` lacked `mtimeMs`; folder-match filter semantics unstated. | **Fix** — update signature, populate `mtimeMs` for vaults and drafts, keep descendants visible on folder-name match. |
| M10 | Major | Naive #8, Skeptic m5/m6 | `RoomUiState` helper signature & headless test isolation, `loadInitial` deep-link precedence, `New Subfolder` on Desk Drafts, and `lyceumCollapsedFolders` 256-entry cap. | **Fix** — keep `RoomUiState` in `Writer.tsx`, specify `clampLyceumSidebarWidth(value, viewportWidth)`, deep links override saved vault, `New Subfolder` vault-only, document 256-entry cap. |
| m1 | Minor | Hostile m9 | `vault_watcher.rs` only unwatched on `EventKind::Remove`, not `Modify(ModifyKind::Name)`. | **Fix** — add to Slice 1 watcher hygiene. |
| m2 | Minor | Hostile m11 | Raw `{err}` in `vaults.rs` / `opener` can leak OS paths. | **Fix** — fixed generic error strings on all 7 new commands. |
| m3 | Minor | Skeptic m5, Naive #13 | `ProseCompareModal` not portaled; Rename/Move modal input shapes unstated. | **Fix** — portal `ProseCompareModal`; stem-only rename; folder dropdown for Move. |
| m4 | Minor | Naive #12, #15 | Minor wording inconsistencies (`Create`, sidebar action row, preview `vaultRevealInOs`, existing draft `app_lock` note). | **Fix** — aligned wording across spec. |

### Round 1 Verdict
**Not Passed (2 Blockers, 10 Majors, 4 Minors — all autonomously fixed).** Proceeding to **Round 2** with 3 fresh stateless reviewers.

---

## Round 2 (Final Verification Round)

**Reader Status:**
- Naive (Cold Builder): completed (`flash`) — 0 Blockers, 6 Majors, 4 Minors
- Skeptic (YAGNI & Duplication): completed (`flash`) — 0 Blockers, 3 Majors, 8 Minors
- Hostile (Break-It Adversary & AppSec Threat Modeler): completed (`inherit`) — 0 Blockers, 2 Majors, 3 Minors (Injection, Access Control/AppLock, SSRF/Webview/XSS, Bounds, AI/MCP, and Logging all **PASS**)

### Deduplicated Round 2 Findings & Fixes Applied

| ID | Severity | Source(s) | Summary | Move |
| --- | --- | --- | --- | --- |
| R2-M1 | Major | Hostile #1 | `resolve_vault_file` checked leaf symlink only, allowing in-vault ancestor symlinks to redirect reads/renames/deletes. | **Fix** — added shared `verify_no_symlink_ancestors` helper used by both `resolve_vault_file` and `resolve_vault_dir`. |
| R2-M2 | Major | Hostile #2, Skeptic #3, Naive #2 | `two_step_case_rename` could overwrite an existing sibling on case-sensitive Linux, clobber a stale `tmp`, or fail when parent folder casing differed. | **Fix** — restricted direct `two_step_case_rename` to same-parent case changes; added `tmp` non-clobber check before step 1 and `dst` existence check + rollback after step 1. |
| R2-M3 | Major | Skeptic #2, Naive #1 | `<Markdown>` `headingIds` is already a `boolean` prop used by `LocalBookViewer.tsx`. | **Fix** — reuse existing boolean `headingIds` prop and scroll Read mode to `#md-heading-${scroll.line - 1}` scoped to pane container. |
| R2-M4 | Major | Skeptic #1, Naive #3 | `PaneState.tabs` (not `tabKeys`); `wordGoals` lives in `LyceumEditorPanes.tsx` React state; rename flush-failure handling unstated; `renameDocSnapshots` timing. | **Fix** — fixed field name, abort rename on flush conflict/error, sync `wordGoals` via `onDocKeysRemapped`, run `renameDocSnapshots` before `updateState`. |
| R2-M5 | Major | Naive #4 | `sanitizeWikiSpawnPath` omitted `folder` and leaf `title` for `[[Folder/My Note]]`. | **Fix** — return `{ ok: true; folder; title; relPath }` and layer Windows drive / hidden `.` / `node_modules` / raw `%` checks on top of `isSafeNoteRelPath`. |
| R2-M6 | Major | Naive #5 | `wikiOpen` staying open after `#`/`|` or re-opening inside closed `[[...]]` conflicted with `findEnclosingWikiLink` exit. | **Fix** — close `wikiOpen` on caret exiting `[[...`, entering closed `[[...]]`, or typing `#`/`|`. |
| R2-M7 | Major | Naive #6 | `loadInitial` did not coordinate `?note=...&vault=...` deep links with `initialActiveVaultId`. | **Fix** — pass deep-link intent into `loadInitial` so URL deep links override `initialActiveVaultId` cleanly. |
| R2-m1 | Minor | Hostile #3–5, Skeptic m1–m8, Naive m1–m4 | Iterative `Vec<PathBuf>` walk, shared path segment validator, `MAX_FILE_BYTES` note on rename/delete, `setActiveVault`/`refreshVaultFiles` names, optional `TreeItem.mtimeMs?: number`, `LazyCodeMirrorEditor` prop forwarding, `LyceumSidebar.tsx:435` empty-folder guard, `ConfirmDialog` already portaled, `parseWikiLinkRaw` before `parseEntityLinkTarget`, inline-backtick skip in Live Preview, `copyDraftToVault` `sanitizeRelativeVaultKey` + target picker modal for >= 2 vaults, `copyVaultNoteToDrafts` live buffer + `[...]` YAML flow tags, `Backspace` pair-delete in `Prec.high` (disabled in code blocks), mixed-line `Tab`/`Shift-Tab`. | **Fix** — all applied cleanly in `docs/specs/v0-12-wave-2-lyceum-workbench.md`. |

### Round 2 Verdict

**Pass.**

- **Spec Path:** `docs/specs/v0-12-wave-2-lyceum-workbench.md`
- **Spec SHA-256:** `070be3609a7f62c8368cf64359677b4f6e2cbfd5d176e05e324a29dbe9af2eae`
- **Follow-Up Issues Filed:** none (0 Blockers; all Round 2 Majors and Minors resolved cleanly in the spec).
- **Spec Hygiene Gate:** clean (zero process residue, zero open working rules).
