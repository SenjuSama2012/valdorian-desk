# Goldfish Stranger-Read Report — Wave 5B

**Spec:** `docs/specs/v0-13-wave-5b-writing-craft-and-packaging.md`  
**ADR:** `docs/adr/0017-writing-craft-assets-and-packaging.md`

---

## Round 1

**Fence:**
- **IS:** Wave 5B (`#288` packaging/craft, `#131` Marginalia & Image Drop via `desk-asset://`, `#134` self-hosted lazy-loaded `katex` & Footnote Popovers, `#137` bounded `![[Note#Heading]]` transclusion, `#138` `/` Snippets, `#141` Styled Print/PDF/HTML & pure-Rust EPUB 3 export, `#142` Visual Revision Timeline) built across 4 vertical slices with Migration v45 (`ENTITY_DESCRIPTORS` `17 -> 20`).
- **NOT:** Wave 6 (4-axis OKLCH themes, 9-slice frames, `desk-audio`), Wave 7 (`atelier-oui`, MCP tools), Wave 8 (Canvas graph, CalDAV, OPDS, Superwhisper), `valdorian-sync` server changes, remote `<img>` loading, `.svg` drops, or external CLI binaries (`pandoc`/`wkhtmltopdf`).

**Readers:**
- Naive (Cold Builder): ran (`flash`) — `1 Blocker, 4 Majors, 3 Minors, 1 Nit`
- Skeptic (YAGNI & Duplication): ran (`flash`) — `0 Blockers, 5 Majors, 4 Minors, 1 Nit`
- Hostile (Break-It & AppSec): ran (`inherit`) — `0 Blockers, 5 Majors, 3 Minors, 1 Nit`

### Deduplicated Findings & Triage

| ID | Severity | Finding | Triage | Fix Applied |
|---|---|---|---|---|
| `R1-B1` | **Blocker** | Missing IPC/`DeskHost` contracts for `.html`, OG Cover `.png`, and `export_draft_epub`; `write_markdown_file` hard-rejects non-`.md` (`src-tauri/src/library_files.rs:116-117`); missing `<app_data_dir>` exclusion, symlink refusal, XML 1.0 control-char strip, output ZIP cap, fixed chapter filenames, and print trigger. | **Fix** | Generalized `write_markdown_file` → `write_user_export_file` shared by `.md`/`.html`/binary `.png`/`.epub`; specified `EpubExportRequest` passing pre-rendered XHTML from `packagingHtml.ts` (zero duplicated Rust Markdown parser), fixed `OEBPS/chapter-NNNN.xhtml`, XML control-char strip, `16 MiB` input+output caps, and `window.print()` `@media print` container. |
| `R1-M1` | **Major** | Windows WebView2 `http://desk-asset.localhost/...` mismatch in Markdown image sanitizer (`src/focus/audiobookPlayer.tsx:41-44`). | **Fix** | Added `buildDeskAssetUrl` helper and allowed exact `desk-asset://localhost/...` and `http://desk-asset.localhost/...` only. |
| `R1-M2` | **Major** | `desk-asset://` missing explicit `%`/query/fragment rejection, `draft_assets/` `O_DIRECTORY\|O_NOFOLLOW` ancestor traversal, read-time magic-byte fail-closed, `_assets/` filtering in `vaults.rs`/`vault_watcher.rs`, and reuse of `audiobook.rs`/`vaults.rs` guards. | **Fix** | Specified shared `audiobook.rs` guards, `vaults.rs` helper reuse (`pub(crate)`), `_assets` exclusion from folder tree & watcher, `%`/query/fragment rejection, and `403`/`415` fail-closed magic-byte check on read. |
| `R1-M3` | **Major** | Missing sidecar purge on `delete_draft` risks integer `draft_id` reuse leak in local-only mode. | **Fix** | Specified transactional `lyceum_marginalia` cleanup in `delete_draft` + symlink-safe `<app_data_dir>/draft_assets/<draft_id>/` directory purge in the Tauri command handler. |
| `R1-M4` | **Major** | `lyceum_save_image_asset` `Vec<u8>` JSON IPC amplification (~40 MiB for 10 MiB image) + concurrent drop count-cap race. | **Fix** | Switched to binary `InvokeBody::Raw` IPC + frontend pre-read size check + mutex-serialized count check & `create_new` write. |
| `R1-M5` | **Major** | Missing `assetContext` seam on `<Markdown>`, unstated Live Preview/Read-Only image UX, `!` collision in `wikiRe` (`src/lyceum/CodeMirrorEditor.tsx:333`), duplicate `[^key]:` line rendering, and transclusion reuse. | **Fix** | Added `assetContext` prop (propagated to `ProseCompareModal` & `TransclusionCard`), scoped inline images to Reading Mode (uploads in Live/Source, blocked on Read-Only), guarded `wikiRe` against `![[`, extracted/suppressed `[^key]:` definitions, and reused `wikilinkModel.ts`/`lyceumSelectors.ts`/`lyceumModel.ts`. |
| `R1-M6` | **Major** | `Series Studio` & `Transclusion` assumed unopened vault note bodies/frontmatter were in `VaultFileEntry`. | **Fix** | Clarified exact scope (loaded drafts + open/cached vault buffers + optional bounded lazy `vaultReadNote` cache), Draft `series_order` YAML frontmatter storage, and `readLyceumWordGoals` reuse. |
| `R1-M7` | **Major** | Missing DTO schemas (`id: Option<i64>`, partial `LyceumMarginaliaUpdate`, `SavedAssetRef`), Voice Profile assignment key, `/` hyphen regex (`CodeMirrorEditor.tsx:1318`), single-pass token expander, and modal entry points. | **Fix** | Specified all 5 DTOs, `valdorian.lyceum.voiceAssignments.v1` key, `[a-z0-9-]*` slash regex + `trigger`/`label` filter, shared single-pass token expander with explicit `{{date}}`/`{{time}}`/`{{title}}`/`{{cursor}}` semantics, and toolbar/slash-footer entry points. |
| `R1-m1` | Minor | KaTeX `maxSize: 500` layout-bomb DoS. | **Fix** | Tightened `maxSize` to `15`, added `overflow-x: auto; max-width: 100%` + React ErrorBoundary. |
| `R1-m2` | Minor | `migrate_v45` transaction wrapper, `LIMIT 500` reads above local caps, reserved built-in `/` precedence over synced rows, helper reuse (`validate_linked_doc_pair`). | **Fix** | Applied in §3.1–§3.3 and Slice 1. |
| `R1-m3` | Minor | Dead `desk-asset://` links in external HTML/EPUB exports. | **Fix** | Specified `[Image: <alt>]` placeholder in Wave 5B external exports. |
| `R1-m4` | Minor | Exact `prefix_context`/`suffix_context` callback + resolved `Sources \| Margin` sub-toggle inside `Sources` tab. | **Fix** | Locked `Sources \| Margin` sub-toggle (`grid-cols-6` unchanged) and dedicated selection-anchor callback in Slice 3. |
| `R1-m5` | Minor | `isWritingPlaybook` flag for Voice Profile playbook handoffs + frontend reuse (`computeWritingStats`, `parseFrontmatter`, `packagingHtml.ts` single serializer). | **Fix** | Specified in §4.4, §4.5, Slice 2, and Slice 3. |
| `R1-n1` | Nit | Hardcoded `ENTITY_DESCRIPTORS.len() == 17` tests (`sync_codec.rs:2271`, `sync.rs:2408`) + `LyceumSidebar` `grid-cols-4` tab padding at `220px`. | **Fix** | Noted in Slice 1 and Slice 3. |

**Round 1 Verdict:** `1 Blocker, 7 Majors` fixed autonomously — proceeding to **Round 2** with 3 brand-new isolated readers.

---

## Round 2 (Final Verification Round)

**Readers:**
- Naive (Cold Builder): ran (`flash`) — `0 Blockers, 4 Majors, 4 Minors, 2 Nits`
- Skeptic (YAGNI & Duplication): ran (`flash`) — `0 Blockers, 3 Majors, 5 Minors, 1 Nit`
- Hostile (Break-It & AppSec): ran (`inherit`) — `0 Blockers, 3 Majors, 2 Minors, 1 Nit`

### Deduplicated Findings & Triage

| ID | Severity | Finding | Triage | Fix Applied |
|---|---|---|---|---|
| `R2-M1` | **Major** | MCP `delete_draft` (`src-tauri/src/mcp/tools/mod.rs:1004`) bypasses `draft_assets/<draft_id>/` purge; `core/src/db/writer.rs::delete_draft` lacks `run_immediate_tx`. | **Fix** | Specified `run_immediate_tx` in `delete_draft`, preview marginalia cleanup, and shared `delete_draft_with_assets` helper called by both Tauri and MCP `delete_draft`. |
| `R2-M2` | **Major** | `vaults::open_confined_regular_file_capped` decodes UTF-8 `String` (breaks binary PNG/JPEG/GIF/WebP) and is already `pub(crate)`; `_assets` must stay out of `is_skipped_segment` while excluded from `walk_vault_md` & `scan_review_dates_for_vaults`. | **Fix** | Specified `pub(crate) fn open_confined_regular_bytes_capped` (keeping UTF-8 wrapper), `0o700` on `_assets/` creation, and explicit `_assets` exclusion across folder/walk/review-date/watcher code paths. |
| `R2-M3` | **Major** | `epub_export.rs` omitted explicit XML entity escaping on `title`, `author`, and chapter titles in `content.opf`/`nav.xhtml`. | **Fix** | Added explicit `&amp;`/`&lt;`/`&gt;`/`&quot;`/`&apos;` escaping + XML 1.0 control-char stripping on all EPUB metadata and titles. |
| `R2-M4` | **Major** | Undefined `EpubChapterInput`, output DTOs (`LyceumVoiceProfile`, `LyceumSnippet`, `LyceumMarginalia`), and serde casing (`snake_case`). | **Fix** | Defined all output DTOs, `EpubChapterInput { title, xhtml_body }`, draft `rel_path`, and explicit `snake_case` contract in §3.3. |
| `R2-M5` | **Major** | Unstated portable drop syntax, cross-draft `draft_assets/` check, and `playbookMode` reset lifecycle. | **Fix** | Specified portable `![image](${saved.rel_path})`, exact `draftId` match check, `buildDeskAssetUrl(..., isWindows?)`, and strict `playbookMode` reset on dispatch / clear / note switch / close. |
| `R2-M6` | **Major** | `editBuffer` lacks `rawFrontmatter` patch support (risking duplicate YAML on Vault save) and shared token expander omitted `{{reviewDate}}` (`decision-journal`). | **Fix** | Added `patchBufferFrontmatter` / `editBuffer` extension for Vault buffers and preserved optional `{{reviewDate}}` in shared token expander. |
| `R2-m1` | Minor | Non-existent `validate_protocol_request` cited in `audiobook.rs`, `desk-asset://` MIME/extension match & `x-desk-target-id` validation, block-only transclusion, empty `## References` heading suppression, Voice Profile `tierCHelpers.ts` reuse, and dropped redundant `Series` Pipeline Stage badge cache. | **Fix** | Updated §3.3, §4.1–§4.4, and Slice 3 accordingly. |
| `R2-n1` | Nit | Stale `CodeMirrorEditor.tsx:1318` line citation (now `:1240`), UUID temp filename in `write_user_export_file`, and uncrowded `LyceumToolbar` (entry points inside `/` footer & `AgentDrawer`). | **Fix** | Updated citations, temp filename entropy, and toolbar entry points. |

### Final Verdict

**Pass.**  
**Spec SHA-256:** `d8f38bbeee941128498ffc267dbf339d4fe999e3cabb0bdc34db75677cb02c46`  
**Follow-Up Issues Filed:** None — all Round 1 and Round 2 findings were resolved cleanly in `docs/specs/v0-13-wave-5b-writing-craft-and-packaging.md` and `docs/adr/0017-writing-craft-assets-and-packaging.md`.  
**Card UI Session:** `20261229T012438-4236` stopped cleanly.

