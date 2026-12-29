# ADR-0018: Four-Axis OKLCH Themes, Raster-First Craft Assets & Ceremonies

- **Status:** Accepted
- **Date:** 2026-12-28
- **Wave:** Wave 6A (`docs/specs/v0-13-wave-6a-craft-themes-and-ceremonies.md`)
- **Context:** Valdorian Desk's theme layer had grown to a single 5,714-line `src/styles/globals.css` with flat hex palettes, unbundled font names (`IBM Plex Sans` / `IBM Plex Mono` / `Source Serif 4`), 14 factions built heavily on hand-coded inline SVG geometry, and no 9-slice framing, writing paper surfaces, column accent tokens, or app ceremonies. Meanwhile, the sibling First Principles desktop app proved a cleaner craft foundation: a 4-axis OKLCH engine (`Polarity × Paint × Skin × Phase` + `Patina` + `Frame Mode`), modular coat stylesheets, manifest-driven `.webp` 9-slice frames validated by a deterministic CI asset gate, and raster-first generated visual assets.

## Decisions

1. **Modular 4-Axis OKLCH Theme Architecture:**
   - Extend `<html>` appearance attributes to `data-paint`, `data-skin`, `data-phase` (`off|morning|afternoon|dusk|nocturnal`), `data-frame-mode` (`minimal|heirloom`), `data-patina` (`0..5`), and for factions `data-faction-skin="true"` + `data-subfaction` (preserving `data-host` for Custodes legacy tests).
   - Split per-coat and per-faction CSS out of `src/styles/globals.css` into modular stylesheets under `src/styles/coats/` (`modern.css` + one file per faction family/pack imported cleanly into `globals.css`), using OKLCH tonal ramps (`--desk-bg`, `--desk-surface`, `--desk-surface-2`, `--desk-ink`, `--desk-ink-soft`, `--desk-border`, `--desk-accent`, `--desk-accent-soft`, `--desk-accent-ink`, `--desk-warn`).
   - Bundle offline `@fontsource/newsreader`, `@fontsource/ibm-plex-sans`, and `@fontsource/ibm-plex-mono` alongside existing local `Cinzel` and `Cormorant Garamond` `.woff2` files so typography never falls back to arbitrary OS fonts and makes zero external CDN requests.
   - Upgrade `src/themeContrast.test.ts` to parse `globals.css` + all imported `src/styles/coats/*.css` files and evaluate WCAG AA (`>= 4.5:1`) contrast across both hex and `oklch(...)` declarations for all 12 Modern + 27 Faction × 4 Sub-Factions in Light and Dark modes.

2. **Raster-First Gemini Asset Pipeline & Static Asset Gate:**
   - Shift rich visual craft away from brittle hand-coded multi-polygon SVG artwork to Gemini-generated local `.webp` assets registered in a single ES-imported `src/assets/manifest.json` (`public/assets/{frames,surfaces,patina,crests,props}/` + `src/assets/themes/*.webp`).
   - Keep inline SVG strictly for tiny `14–16px` monochrome `currentColor` UI chrome glyphs (sidebar icons, badges, bookmarks).
   - Enforce a deterministic CI asset gate (`scripts/check-desk-assets.mjs`) verifying WebP magic bytes (`RIFF....WEBP`), exact pixel dimensions, `sliceInsetPx` bounds, zero symlinks or path traversal, zero external URLs, zero unsafe SVG primitives (`<script>`, `on*`, `<feTurbulence>`), and a hard `<= 12 MiB` combined visual asset budget across `public/assets/` and `src/assets/themes/`.
   - Wrap primary heirloom surfaces in `<DeskFrame>` (`src/components/DeskFrame.tsx`) and `<CoatPatinaOverlay>` (`src/components/CoatPatinaOverlay.tsx`), collapsing automatically to `1px` hairlines in `Minimal` mode or `html[data-perf="compat"]`.

3. **Compositor-Only Opening, Lock & Closing Ceremonies:**
   - Implement `<CeremonyOverlay>` (`src/components/CeremonyOverlay.tsx`) using strictly compositor-only properties (`transform`, `opacity`), click/`Esc` instant dismissal, `<= 850ms` duration for Boot & Lock/Unlock, and `0ms` instant bypass under `prefers-reduced-motion: reduce`, `html[data-perf="compat"]`, or `RoomUiState.ceremonies === false`.
   - For Closing Ceremonies, trigger a crisp `<= 250ms` veil **only** on user-initiated quit paths (`Ctrl+Q` or Quit action calling Tauri `quit_app` after the veil finishes). **Never** delay or block `WindowEvent::CloseRequested`, `close_to_tray`, OS logout/SIGTERM, or `perform_clean_restart()`.

4. **Synced Semantic Board Column Accents (Migration v46):**
   - Add nullable `accent TEXT` to `board_columns` in Migration v46 (`core/src/db/schema.rs`) and a 3-state optional field (`Missing` / `Clear` -> explicit JSON `null` / `Set(String)`) on `BoardColumnPayload` in `SyncCodec` (`core/src/db/sync_codec.rs`) so older peers omitting `accent` never wipe a column's accent while clears back to `"neutral"` (`NULL`) propagate cleanly — zero `valdorian-sync` server changes.
   - Restrict `accent` strictly to the 9-token semantic allowlist (`neutral` normalized to `NULL`, plus `slate`, `indigo`, `sky`, `emerald`, `amber`, `coral`, `violet`, `rose`). Reject invalid local writes with an error and quarantine invalid remote sync payloads via `DecodePayloadError::Serde { field_path: "board_column.accent" }` (metadata-only `sync_quarantine`, never halting the sync pull loop or storing raw CSS strings).

## Consequences

- **Positive:** Cuts `globals.css` monolith complexity dramatically; delivers cohesive museum-grade raster visual craft across all 27 factions (completing all 18 First Founding Legions) and 12 Modern Minimalism palettes; adds tactile Lyceum paper surfaces (`#136`), synced Board column accents (`#10`), and skippable Ceremonies (`#307`) with zero external network leaks and zero Linux/NVIDIA WebKitGTK performance regressions.
- **Trade-offs:** Adding ~80 curated `.webp` assets increases the desktop binary/frontend dist footprint by ~4–6 MiB (strictly capped at `<= 12 MiB` total by `scripts/check-desk-assets.mjs`), and maintaining 27 faction packs requires strict single-registry discipline (`src/faction/registry.ts` + `src/styles/coats/`).
- **Split Scope:** Pure-Rust studio audio (`crates/desk-audio`, WSOLA audiobooks, and opt-in Writing/Faction Foley `#83`) is cleanly deferred to **Wave 6B** so binary asset generation and CSS architecture do not entangle with Cargo audio crate / Linux `libasound2-dev` CI plumbing.
