# Stranger-Read Report — Wave 6A (`v0-13-wave-6a-craft-themes-and-ceremonies`)

**Spec Path:** `docs/specs/v0-13-wave-6a-craft-themes-and-ceremonies.md`
**Fence:**
- **IS:** Wave 6A — 4-axis OKLCH theme architecture (`data-phase`, `data-frame-mode`, `data-patina`, modular `src/styles/coats/*.css`, offline `@fontsource` fonts), raster-first Gemini `.webp` asset kit + `src/assets/manifest.json` + `<DeskFrame>` + `<CoatPatinaOverlay>` + `scripts/check-desk-assets.mjs` (`<= 12 MiB` budget), 13 remaining First Founding Loyalist & Traitor Legions (27 factions total via `FactionSkinManifest`), upgraded `ThemesRoom`, Lyceum per-pane Paper Surface selector (`#136`), synced semantic `board_columns.accent` (`#10`, Migration v46 + additive `SyncCodec`), and compositor-only Boot/Lock/Quit Ceremonies (`#307`).
- **IS NOT:** Pure-Rust studio audio (`crates/desk-audio`), WSOLA audiobooks, Writing/Faction Foley (`#83`), retiring `desk-audio://`, CSP `media-src 'none'` (Wave 6B), shareable `.desk-theme.json` custom theme imports, or any `valdorian-sync` server changes.

---

## Round 1 — Completed (Triage Applied, Proceeding to Round 2)

**Readers:** Naive (`ran`), Skeptic (`ran`), Hostile (`ran`) — all isolated read-only subagents.

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Finding Summary | Move | Fix Applied |
| --- | --- | --- | --- | --- | --- |
| R1-B1 | Blocker | All 3 | `DecodePayloadError::Validation` halts sync instead of quarantining (`core/src/db/sync.rs:1065-1071`). | Fix | Changed to `DecodePayloadError::Serde { field_path: "board_column.accent" }` + added `("accent", OptionalString)` to `entity_field_schema`. |
| R1-B2 | Blocker | All 3 | `BoardColumnPayload.accent` `skip_serializing_if` conflates omitted field vs explicit `null` (`database-standards` Hard No-Go #10). | Fix | Specified 3-state `OptionalAccentField` (`Missing` / `Clear` -> explicit `null` / `Set(String)`). |
| R1-B3 | Blocker | All 3 | `LookProvider` lives inside `src/Shell.tsx:97-120` and `App.tsx:372,380,401` mounts 3 separate `DismissStackProvider`s; `AppLockOverlay`/`CeremonyOverlay` would throw `"Look is missing"` or lose occlusion. | Fix | Lifted `<LookProvider>` and unified `<DismissStackProvider>` above `<App />` in `src/main.tsx`; moved `linux_graphics_mode` compat read before `isUnlockedBoot`. |
| R1-B4 | Blocker | Naive, Hostile | Z-index inversion: `DESIGN.md` placed `AppLockOverlay` at `z-[60]` above `CeremonyOverlay` (`z-50`), hiding lock/unlock ceremonies. | Fix | Fixed stacking order in both `DESIGN.md` and spec: modals `z-50` < `AppLockOverlay` `z-[60]` (portaled) < `CeremonyOverlay` `z-[70]` (portaled, `DISMISS_PRIORITY.ceremony = 700`). |
| R1-M1 | Major | Hostile | `vite.config.ts` lacks `server.fs.strict: true`, scoped `server.fs.allow`, and `server.cors: false`. | Fix | Added to Slice 1 & §4. |
| R1-M2 | Major | All 3 | Missing `BoardColumn` SQL/sync sites (`boards.rs:1187`, `sync.rs:1320-1365`, `sync_codec.rs:1459,1937`), wrong `boardsCache.ts` target (no columns), `BoardsSlice` vs `BoardsHost`, return type `Vec<BoardColumn>`, non-atomic outbox note, and `EditColumnsModal` staged save semantics. | Fix | Listed every exact Rust/TS site, atomic `BEGIN IMMEDIATE` + `enqueue_sync_upsert_inner`, `BoardsHost` returning `BoardColumn[]`, staged `DraftColumn.accent` flushed on Save, and `useBoardsWorkspace` optimistic rollback tests. |
| R1-M3 | Major | All 3 | Ambiguous Boot/Lock/Unlock/Close triggers, `Ctrl+Q` double-press / `Esc` behavior, and Tray Quit bypass. | Fix | Added exact Trigger & Timing Matrix (double `Ctrl+Q` quits immediately, `Esc` cancels close veil, lock ceremony runs after `localLockLockNow()` completes, Tray/OS/restart stay instant). |
| R1-M4 | Major | All 3 | `src/seam.test.ts` breaks on Slice 1 CSS split; missing `url("../../assets/themes/...")`; `FactionGeometryProfile` closed unions; `category` vs pills mismatch; `swatch` hex rule; `FactionFrame` duplication; `themeContrast.test.ts` 10-pair formula + OKLCH parsing; `atelier` font token. | Fix | Updated `seam.test.ts` & `themeContrast.test.ts` in Slice 1, delegated `FactionFrame` -> `<DeskFrame>`, reused closed geometry unions, fixed `category` union & hex `swatch`, updated `atelier` font token to `Newsreader`, clarified 240 combos (~1,728–2,160 assertions) + `data-phase` check. |
| R1-M5 | Major | All 3 | Fragmented `desk-ceremonies` vs `RoomUiState.factionMotion`; 60s timer sleep drift; preview draft isolation. | Fix | Moved `ceremonies: boolean` into `RoomUiState`, added `visibilitychange` + `focus` re-eval, scoped draft overrides strictly to `.theme-preview-scope`. |
| R1-M6 | Major | All 3 | Unspecified `manifest.json` schema; existing 28 backdrops named `<faction>-<place>-{light,dark}.webp` would orphan-fail; dual asset root resolution; `check-desk-assets.mjs` WebP/symlink/CSS scan gaps. | Fix | Kept 28 existing backdrop filenames, indexed all 54 backdrops in `manifest.json`, published exact TypeScript schema + `assetUrl()`, and hardened `check-desk-assets.mjs` (intermediate symlinks, RIFF size vs stat, VP8/VP8L/VP8X dimensions `<= 2048×2048`, key sanitization, all `coats/*.css` scan). |
| R1-M7 | Major | All 3 | Ephemeral `lyceumPaperByPane` keys (`pane-N`), missing concrete OKLCH `data-phase` / `--col-accent-*` values, missing `<DeskFrame>`/`<CoatPatinaOverlay>` props, `data-perf="compat"` CSS gaps, and `onError` fallbacks. | Fix | Keyed `lyceumPaperByPane` by stable slot index (`"0"|"1"|"2"`), specified exact OKLCH values, props, border widths, contrast scrim, `ruled-linen` line-height, `data-perf="compat"` suppression, and `onError` fallbacks. |
| R1-N1..N6 | Minor | All 3 | `GLOSSARY.md` raster crest wording, static SQL in `migrate_v46`, `docs/TYPESCRIPT.md` font packages, `PaletteId` YAGNI / `isLivePaint` derivation, `src/emblems.tsx` parity, `BoardColumn` `Serialize`-only, read-only MCP exposure note, `NIGHTLY_IN_PROGRESS` release note target. | Fix | All resolved cleanly in `GLOSSARY.md` and spec. |

**Verdict (Round 1):** **Fail (4 Blockers, 7 Majors fixed).** Mandatory **Round 2** verification required with 3 brand-new stateless readers.

---

## Round 2 — Completed (Final Pass)

**Readers:** Naive (`ran`), Skeptic (`ran`), Hostile (`ran`) — all brand-new stateless read-only subagents.

### Deduplicated Findings & Triage

| ID | Severity | Raised By | Finding Summary | Move | Fix Applied |
| --- | --- | --- | --- | --- | --- |
| R2-B1 | Blocker | All 3 | `get_linux_graphics_mode` enforces `app_lock.require_unlocked()?` (`src-tauri/src/commands/system.rs:1577-1582`), so calling it before `isUnlockedBoot` silently fails on locked software-mode Linux boots. | Fix | Scoped explicit removal of `app_lock.require_unlocked()?` from `get_linux_graphics_mode` only (`set_linux_graphics_mode` stays locked), documenting the narrow non-workspace-data boot exemption alongside `tray::quit_app` (`src-tauri/src/tray.rs:634`), plus reactive `perfCompat` state. |
| R2-B2 | Blocker | Skeptic, Naive | `<FactionFrame>` (`src/faction/FactionSeam.tsx:124-147`) has zero callers; 20 real surfaces apply raw `.faction-framed` directly. | Fix + Follow-Up | Added explicit CSS collapse rules (`html[data-frame-mode="minimal"] .faction-framed, html[data-perf="compat"] .faction-framed`) so all 20 existing sites collapse cleanly immediately; filed declarative component migration as `#195` (`goldfish-followup`). |
| R2-M1 | Major | All 3 | Spec cited phantom event `desk://lock-state`; actual event is `desk://auth-updated` (`src-tauri/src/commands/auth.rs:827`, `DeskHost` `"auth-updated"` `{ locked?: boolean }`). | Fix | Replaced with `"desk://auth-updated"` / `"auth-updated"` (`src/App.tsx:185`). |
| R2-M2 | Major | Skeptic, Hostile | `OptionalAccentField` rejected inside serde would be masked as `"board_column.<decode:data>"` by `FieldKind::OptionalString` (`core/src/db/sync_codec.rs:1636`). | Fix | Specified accepting raw `Option<String>` in serde and validating allowlist **post-serde** inside `decode_payload_detailed` (`sync_codec.rs:1718-1742`), returning `DecodePayloadError::Serde { field_path: "board_column.accent" }`, and mapping SQLite `NULL` to `OptionalAccentField::Clear` in encode SQL. |
| R2-M3 | Major | Hostile | `unchecked_transaction()` in `rusqlite` starts `BEGIN DEFERRED` (`database-standards` Hard No-Go #2). | Fix | Required `run_immediate_tx(&self.conn, || ...)` explicitly (never `unchecked_transaction()`). |
| R2-M4 | Major | Hostile | `close` ceremony `Ctrl+Q` lacked `event.repeat` guard, capture-phase `Escape` cancel, and bypass-before-starting-veil check. | Fix | Added all three guards to §1.4 & Slice 4. |
| R2-M5 | Major | Naive | `<DeskFrame>` lacked optional `frameMode` / `patinaLevel` draft override props for `ThemesRoom` Live Preview Stage. | Fix | Added optional `frameMode` and `patinaLevel` override props to `DeskFrameProps`. |
| R2-M6 | Major | Naive | `--editor-line-height` did not exist (`CodeMirrorEditor.tsx:469` hardcodes `1.7`); component owner is `src/Writer.tsx:1318`, not `LyceumRoom`. | Fix | Defined `--editor-line-height: 1.7em`, wired `CodeMirrorEditor.tsx:469`, and updated owner to `src/Writer.tsx`. |
| R2-M7 | Major | Naive | Ambiguous `FactionSkinManifest.Crest` / `Watermark` optionality across existing 14 vs new 13 packs. | Fix | Marked `Crest` and `Watermark` optional on `FactionSkinManifest` while rendering raster `.webp` crests inside `<FactionCrest>` / `<FactionWatermark>`. |
| R2-M8 | Major | Skeptic | Missing existing tests/fixtures affected by Wave 6A (`releaseHighlights.test.ts:50-57`, `roomUiState.test.ts:104-131`, `preview/boards.ts:526,589`, `preview/state.ts:46`, `EditColumnsModal.test.ts:46`, `homeModel.test.ts:275`). | Fix | Listed every affected test/fixture explicitly in Slice 1 & Slice 4. |
| R2-N1..N10 | Minor | All 3 | `DESIGN.md` `--desk-phase-opacity` & `ADR-0018` `RoomUiState.ceremonies` naming parity; `data-faction-motion` lifted with `LookProvider`; `clone_board_inner` & `list_columns` refs; avoid `Store::column_exists` (`unwrap_or(false)`); `assetUrl()` traversal guard; `check-desk-assets.mjs` root symlinks, `.webp` strict ext, sub-chunk bounds, `src/**/*.css` & SVG rules; `EditColumnsModal` warning toast; `vite.config.ts` `index.html` allow entry; `--font-sans`/`--font-mono` binding; `index.html:25` pre-hydration paint list; `bun audit` gate. | Fix | All fixed cleanly across `DESIGN.md`, `ADR-0018`, and spec. |

### Follow-Up Issues Filed
- `#195` (`goldfish-followup`, `Minor`): `[goldfish] theming: Migrate 20 raw .faction-framed call sites to <DeskFrame> / <FactionFrame>`

### Final Verdict
**Pass.**
- **Spec SHA-256:** `d345e2df6daaf4cc2783f0ae6ff1483827940501770bde96a3ece1dacce10155`
- **Follow-Up Issues:** `#195`
- **Spec Hygiene Gate:** Clean (no open working-rules sections or process residue in spec).
- **Card UI Session:** Stopped cleanly.
