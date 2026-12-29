# ADR 0017 — Writing Craft Persistence, `desk-asset://` Image Confinement, Self-Hosted KaTeX, and Pure-Rust EPUB 3 Export

**Status:** Accepted  
**Date:** 2026-12-28  
**Context:** Wave 5B ([docs/specs/v0-13-wave-5b-writing-craft-and-packaging.md](../specs/v0-13-wave-5b-writing-craft-and-packaging.md))

## Decision

1. **Migration v45 Synced Craft Tables + Zero-Schema `Series Manifest`:**
   - Add three additive synced SQLite tables in Migration v45 (`lyceum_voice_profiles`, `lyceum_snippets`, `lyceum_marginalia`), appended to `ENTITY_DESCRIPTORS` (`17 -> 20`, `topo_tier = 5`, surrogate PKs, nullable `sync_id`/`sync_hlc`/`deleted_at`, zero `UNIQUE` constraints on mutable natural keys, zero `valdorian-sync` server changes).
   - Anchor `Marginalia` by `(doc_kind, doc_ref)` plus `quote_text`, `prefix_context`, and `suffix_context` rather than inline HTML comments so user Markdown files remain clean, portable across Obsidian/Git, and commentable even on Read-Only vaults. Orphaned anchors degrade visibly to an *Unanchored* badge rather than deleting user notes.
   - Keep `Series Manifest` strictly zero-schema over existing YAML frontmatter (`series`, `series_order`), `#series/<slug>` tags, and folder conventions so mounted vaults and Desk Drafts organize multi-part works without vendor lock-in.

2. **Confined Local Image Storage & `desk-asset://` Protocol (`#131`):**
   - Accept only magic-byte-verified raster formats (`.png`, `.jpg`/`.jpeg`, `.webp`, `.gif`, `<= 10 MiB`; **SVG blocked** to eliminate inline script/XSS sinks).
   - Write dropped images to `<vault>/_assets/<uuid>.<ext>` (for writable mounted vaults via `openat`/`O_NOFOLLOW` ancestor-verified confinement) or `<app_data_dir>/draft_assets/<draft_id>/<uuid>.<ext>` (for Desk Drafts).
   - Serve local images strictly to `ctx.webview_label() == "main"` through a dedicated `desk-asset://` custom URI scheme handler gated by `AppLockState::is_locked()`, shared `audiobook.rs` origin guards, raw `%`/query/fragment rejection, read-time magic-byte re-sniffing (fail closed `403`/`415`), and `Some("localhost") | Some("desk-asset.localhost")` host validation (with a `buildDeskAssetUrl` helper matching `buildDeskAudioUrl` for Windows WebView2). Add `desk-asset: http://desk-asset.localhost` to `img-src` in `src-tauri/tauri.conf.json`. Never embed base64 blobs into Markdown or enable remote third-party `https://` `<img>` fetches in Reading Mode.
   - Filter `_assets` out of `list_folders_for_vault` and `vault_watcher.rs`, use binary IPC (`InvokeBody::Raw`) with mutex-serialized asset-count checks on upload, and purge `<app_data_dir>/draft_assets/<draft_id>/` + matching `lyceum_marginalia` rows inside `delete_draft` so local `draft_id` reuse can never leak images.

3. **Self-Hosted Lazy-Loaded `katex` (`#134`) & Pure-Rust Stored-ZIP EPUB 3 (`#141`):**
   - Install one pinned npm package (`katex`), bundling its fonts locally into Vite `dist/` (zero CDN requests) and lazy-loading its chunk only when `$...$` or `$$...$$` math tokens are present. Render exclusively with `trust: false`, `strict: "warn"`, `maxSize: 15`, `maxExpand: 100`, `throwOnError: false` inside an isolated `<MathNode>` boundary (`overflow-x: auto`, ErrorBoundary) while keeping raw HTML banned across the rest of `src/markdown.tsx`.
   - Generalize `library_files::write_markdown_file` into a shared `write_user_export_file` helper (canonical parent check, `<app_data_dir>` exclusion, symlink refusal, atomic temp + `sync_all` + `rename`) powering `.md`, `.html`, binary `.png` (OG Cover), and `.epub` (`export_draft_epub`). Implement `export_draft_epub` in `#![forbid(unsafe_code)]` Rust using a compact self-contained stored-ZIP (`STORE` method 0 + IEEE CRC-32) EPUB 3 writer over pre-rendered XHTML chapters from `packagingHtml.ts` — stripping XML 1.0 illegal control chars, using fixed `OEBPS/chapter-NNNN.xhtml` filenames, capping input & output at `16 MiB`, with zero new Rust crates and zero external binaries.

## Alternatives Considered

- **Storing Voice Profiles, Snippets, and Marginalia in `localStorage`:** Rejected because users working across machines lose editorial style guides, macros, and review comments between synced Desk instances.
- **Embedding base64 images or inline `<!-- comment -->` markup in Markdown:** Rejected because base64 bloats SQLite, E2EE sync envelopes, and CodeMirror buffers, and HTML comments corrupt published prose.
- **Loading KaTeX from jsDelivr CDN or shelling out to `pandoc`:** Rejected because CDN fonts leak user IP/activity and external CLI dependencies fail across desktop platforms and expand command-injection risk.

## Consequences

- `ENTITY_DESCRIPTORS` grows cleanly from `17` to `20` synced entities (`topo_tier = 5`, compile-time static SQL, `DecodePayloadError::Serde` static-field quarantine, remote pulls exempt from local per-doc/global caps).
- One pinned npm dependency (`katex`) is added; zero new Rust crates are added.
- `src-tauri/tauri.conf.json` `img-src` expands narrowly to `'self' data: blob: desk-asset: http://desk-asset.localhost`.
