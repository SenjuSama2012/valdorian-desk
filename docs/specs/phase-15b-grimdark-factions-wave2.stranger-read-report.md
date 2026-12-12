# Goldfish Stranger-Read Report — Phase 15B (Wave 2)

- **Spec:** `docs/specs/phase-15b-grimdark-factions-wave2.md`
- **Status:** `Pass` (Round 2 clean — `0 Blockers, 0 Majors`)
- **Spec SHA-256:** `2a673d83e0669332b79ebd5b326f4de66aeaa593d078f5f3c9276e4c420ccc25`
- **Date:** 2026-12-12
- **Follow-Up Issues Filed:** None (`0` leftover Majors/Minors)

---

## Round 1 Summary (3 Isolated Readers: Naive, Skeptic, Hostile)

### Fixed Round 1 Findings
1. **Blocker — Missing 12 Sub-Faction Hex Tables (§4.1):** Inlined all 16 sub-faction Light & Dark hex token tables + `FactionSubFaction` metadata (`label`, `gist`, `swatch`) for `mechanicus` (`mars`, `ryza`, `stygies-viii`, `metalica`), `black-templars` (`eternal`, `armageddon`, `helsreach`, `declates`), `aeldari` (`ulthwe`, `biel-tan`, `saim-hann`, `alaitoc`), and `blood-angels` (`baal-host`, `sanguinary-guard`, `death-company`, `flesh-tearers`), programmatically verified against `themeContrast.test.ts` (`256/256` pairs `>= 4.5:1`).
2. **Blocker — Calibre-Web Clear URL Blocked by `library_adler.rs:846-848`:** Added narrow clear-all carve-out (`clean_primary.is_empty() && clean_lan.is_empty()`) in `LibraryAdlerStore::save_calibre_config` (revoking `self.calibre_live` while still rejecting half-empty endpoints), mirrored in `previewAdapter.ts`, plus `purgeCalibreUrlsFromSessionStorage()` on Clear URL.
3. **Majors — Registry Switch, `FactionSeam` Branches, WebKitGTK Occlusion, `epubjs` Sandbox Invariant, & Test Expectations:**
   - Explicit 8-case `getFactionManifest()` switch in `src/faction/registry.ts` and 4 new `sealShape`/`bookmarkShape` branches in `src/faction/FactionSeam.tsx`.
   - Calibre-Web restore strip pinned in normal flex flow (`h-7`) above `calibreDockRef` (banning floating/absolute pills over WebKitGTK) and pure `toggleScholarly(next?: boolean)` with `[scholarly]` dep.
   - `FieldManualModal.tsx` `desk.updateStatus()` gated on `if (!open) return;` with `cancelled` cleanup and `.catch(() => null)`.
   - `LocalBookViewer.tsx` `cleanup` idempotent (`destroyed` guard around `book.destroy()`) with explicit security invariant forbidding any swallowing `try/catch` around `rendition.hooks.content.register`, `sanitizeEpubDocument`, or iframe `sandbox`.
   - Exact test expectations for `factionSeam.test.ts`, `themeContrast.test.ts` (64 combos / 512 pairs, 17 paints), `seam.test.ts`, and zero-`EXIF`/`XMP ` RIFF chunk checks on all 10 `.webp` backdrops.

---

## Round 2 Summary (3 Fresh Isolated Readers: Naive, Skeptic, Hostile)

| Reader | Blockers | Majors | Minors | Nits | Verdict |
| --- | :---: | :---: | :---: | :---: | --- |
| **Naive** | 0 | 0 | 1 | 1 | **PASS** |
| **Skeptic** | 0 | 0 | 0 | 3 | **PASS** (256/256 AA pairs verified) |
| **Hostile (7-Point Security)** | 0 | 0 | 0 | 2 | **PASS** |

### Round 2 Surgical Polish Applied
- Explicitly defined `const isNightly = Boolean(status && (status.channel === "nightly" || status.is_prerelease));` in §5.2 (`FieldManualModal.tsx`).
- Clarified `previewAdapter.ts` `is_prerelease: previewUpdateChannel === "nightly"`, URL trimming + `normalizeSafeHttpUrl` parity, explicit `variant="compact"` at `src/ThemesRoom.tsx:157`, and `purgeCalibreUrlsFromSessionStorage` / `useDesk` imports.
- Upgraded `GLOSSARY.md` `Necrons` entry to match the other 7 flagship faction entries (zero color words).

---

## Gate Result

**PASS** — Spec is frozen (`Status: ready-for-agent`, SHA-256 `2a673d83e0669332b79ebd5b326f4de66aeaa593d078f5f3c9276e4c420ccc25`) and cleared for Goal Handoff.
