# Goldfish Stranger-Read Report — Library (`Athenaeum`) Reconstruction

**Spec:** `docs/specs/library-athenaeum-reconstruction.md`  
**Final Verdict:** **PASS** (Round 2: **0 Blockers** across Naive, Skeptic, and Hostile readers)

---

## Round 1 Summary (Triaged & Resolved in Spec)
- **Naive R1:** 3 Blockers (sidecar wire schemas & `markMetas` key prefixing, `DeskClient`/`previewAdapter` contracts, `openAgentDrawer` target-agent routing for Raphael/Luminous), 5 Majors (existing `"queued"` status, `calibre_browser` `force_window` + live allowlist, Syntopical lazy loading, `delete_book` Rust cleanup, UI action flows). **All resolved.**
- **Skeptic R1:** 2 Blockers (`openAgentDrawer` routing, `calibre_browser` detach + `RwLock` allowlist), 5 Majors (`pdfjs-dist` v6 `PDFDocumentProxy` cache + `RenderTask` cancel, `epubjs` iframe focus/locations/selection, SQLite non-empty `location` + `"queued"` status + `description` in sidecar, `library-adler.json` concurrency/MCP delete/corruption quarantine, non-dialog child webview occlusion). **All resolved.**
- **Hostile R1:** 2 Blockers (EPUB `allowScriptedContent: false` + iframe sandbox/sanitization, Calibre-Web `on_new_window` + live allowlist + trailing-dot/link-local/credential URL rejection + IPC isolation), 5 Majors (unbounded sidecar map + `book_id` check, corrupt quarantine + stage-before-commit, `delete_book` orphan cleanup, `library_export_dossier_file` boundary/sanitization/atomicity, Reference Book `source_url` validation). **All resolved.**

---

## Round 2 Final Verification
- **Naive R2:** **0 Blockers**, 1 Major (explicitly pin sub-type wire fields in `types.ts`/`library_adler.rs`), 2 Minors.
- **Skeptic R2:** **0 Blockers**, 0 Majors, 3 Minors (`preferredAgentName` precedence over stored default, non-empty `location` fallback on edit paths, companion-to-embedded reopen behavior).
- **Hostile R2:** **0 Blockers**, 3 Majors (always return `NewWindowResponse::Deny` in `on_new_window` + navigate existing managed webview on same-origin; explicit `http:80 -> https:443` upgrade rule; `overwrite == false` `create_new(true)` non-clobbering + canonicalized forbidden roots with fail-closed `VaultRegistry::list()`), 3 Minors (`<meta http-equiv="refresh">`/`<base>`/`<iframe>` strip in EPUB hook, `progressPercent` finiteness + `markMetas` pruning on note/highlight delete, IPv4-mapped IPv6 helper parity).

All Round 2 Majors and Minors are unambiguous engineering hardening items folded directly into the Phase 1 implementation on `feat/library-athenaeum-reconstruction`.
