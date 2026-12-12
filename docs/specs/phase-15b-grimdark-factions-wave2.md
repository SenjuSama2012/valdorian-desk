Status: ready-for-agent

# Phase 15B (Wave 2): Grimdark Faction Wave 2, Necrons Overhaul, Decree Plaque & Library/Manual Polish

## 1. Goal & Scope

Expand Valdorian Desk from 4 to **8 Full Flagship Warhammer 40K Faction Skins** (all with painterly sentinel backdrops, 4 sub-factions each, 20 rotational decrees each, and WCAG AA `>= 4.5:1` across all **64 flagship palettes / 512 contrast pairs**), while shipping 4 targeted ergonomics improvements from the `v0.11.0` shakedown:
1. **Four New Full Flagship Faction Skins** (grounded in Soka's local 40K Reference Material):
   - **Adeptus Mechanicus (`mechanicus`)**: Mars Forge-Cathedral & Cogitator Ochre (`--desk-radius: 2px`), 4 Forge Worlds (`mars`, `ryza`, `stygies-viii`, `metalica`), Opus Machina crest, cog-tooth brass corners, cogitator-tape active sidebar, brass-cog priority seals, 7 bespoke room icons, painterly Tech-Priest Magos sentinel Dark & Light `.webp` backdrops.
   - **Black Templars (`black-templars`)**: Eternal Crusade Obsidian Plate & Oath-Parchment (`--desk-radius: 1px`), 4 Crusades (`eternal`, `armageddon`, `helsreach`, `declates`), Black Sword & Maltese Cross crest, iron-riveted Maltese corners, chained divider, iron-studded oath-banner sidebar, iron-bound Maltese priority seals, 7 bespoke room icons, painterly Emperor's Champion battle-barge chapel Dark & Light `.webp` backdrops.
   - **Aeldari (`aeldari`)**: Webway Obsidian & Craftworld Wraithbone (`--desk-radius: 8px`, `--desk-radius-frame: 14px 14px 8px 8px`), 4 Craftworlds (`ulthwe`, `biel-tan`, `saim-hann`, `alaitoc`), Asuryani Rune crest, sweeping wraithbone rib corners with spiritstone cabochons, Runic Webway arch divider, tapered spiritstone-gem sidebar bar, oval spiritstone-cabochon priority seals, 7 bespoke room icons, painterly Farseer & Wraithlord Craftworld dome Dark & Light `.webp` backdrops.
   - **Blood Angels (`blood-angels` — NEW)**: Arx Angelicum Sanguine Velvet & Baalite Marble (`--desk-radius: 4px`, `--desk-radius-frame: 5px 5px 3px 3px`), 7 new unique room coats (`Arx`, `Chalice`, `Host`, `Canto`, `Scrolls`, `Chorus`, `Vesper`), `BloodAngelsDrop` monochrome emblem, 4 Hosts (`baal-host`, `sanguinary-guard`, `death-company`, `flesh-tearers`), angelic wing & blood-drop corners, Winged Blood-Drop & Grail divider, crimson-velvet stole sidebar, teardrop chalice priority seals, 7 bespoke room icons, painterly Sanguinary Guard & weeping angel cathedral Dark & Light `.webp` backdrops.
2. **Necrons Painterly Backdrop Overhaul (`necrons-tomb-{dark,light}.webp`)**:
   - Replace the geometric-feeling Necrons backdrops with true oil-painted chiaroscuro Tomb Hall & sunlit Tomb Necropolis artwork featuring a **towering, dimly lit Necron Overlord / Cryptek sentinel figure** on the outer flank in mist and emerald rim-light (matching the painterly atmosphere of Custodes, Sororitas, and Dark Angels; zero flat patterns).
3. **Prominent Home Rotational Decree Plaque (`FactionEpigraph`)**:
   - Elevate `<FactionEpigraph>` into a centered engraved **Decree Plaque** directly beneath the Home `<header>` masthead (`text-sm`, `var(--desk-font-display-faction)`, subtle translucent `--desk-surface` backing, `--desk-ornament-soft` top/bottom hairline rules, faction diamond/glyph accents, and a clear click-to-cycle `↻` button), plus expand `src/faction/epigraphs.ts` with 20 lore-grounded grimdark quotes/decrees/demands for each of the 4 new flagship factions (160 total decrees across all 8 flagships, zero fake Latin).
4. **Calibre-Web Distraction-Free Collapsible Toolbar & Clear URL (`src/library/ReadingCarrel.tsx`, `src-tauri/src/library_adler.rs`, `src/desk/previewAdapter.ts`)**:
   - Unify Calibre-Web's top bar with Lyceum Research Browser's clean layout, add a 1-click **Hide Bar** toggle that collapses the Carrel top toolbar in `calibre` mode into a **normal flex-flow `h-7` restore strip above `calibreDockRef`** (never floating/absolute over WebKitGTK, incrementing `calibreLayoutEpoch`), and add a 1-click **Clear URL** action inside the Calibre-Web Settings popover backed by a narrow 1-condition Rust update to `LibraryAdlerStore::save_calibre_config` allowing both URLs empty (`clean_primary.is_empty() && clean_lan.is_empty()`).
5. **Field Manual "Nightly (In Progress)" Section (`src/settings/releaseHighlights.ts`, `src/help/FieldManualModal.tsx`)**:
   - Export `NightlyHighlight` and `NIGHTLY_IN_PROGRESS` in `src/settings/releaseHighlights.ts` and render a **"Nightly Channel (In Progress)"** card inside Field Manual → **What's New** when on Nightly (or via a *"Preview Nightly changes"* toggle when `NIGHTLY_IN_PROGRESS !== null`).
6. **Forgejo `#104` Cleanup & `epubjs` Post-Unmount Lifecycle Guard**:
   - `src/components/CrashReporterModal.tsx`: replace `[] as string[]` with `(): string[] => []` and clear `copiedTimerRef` in a `useEffect` placed before early returns.
   - `src/library/ReadingCarrel.tsx`: make `toggleScholarly(next?: boolean)` pure (preserving `(next?: boolean)` parameter with no-op guard).
   - `src/desk/previewAdapter.ts`: set `is_prerelease: previewUpdateChannel === "nightly"` in `updateStatus()` and `setUpdateChannel()`, and mirror `save_calibre_config` URL trimming, `normalizeSafeHttpUrl` validation, and half-empty rejection.
   - `src/library/LocalBookViewer.tsx`: make `cleanup` idempotent (`destroyed` guard around `book.destroy()`) and guard post-unmount `display()`/`prev()`/`next()`/`resize()`/`spread()`/`themes.*` calls — **never** swallowing errors inside `rendition.hooks.content.register`, `sanitizeEpubDocument`, or iframe `sandbox` enforcement.

### Explicit Out of Scope (Fence)
- No SQLite schema migrations, no new Tauri IPC commands, no `sync-server` or CI workflow changes, and no new Cargo or npm packages. (The ONLY Rust edit permitted is the narrow clear-all condition + unit test in `LibraryAdlerStore::save_calibre_config` in `src-tauri/src/library_adler.rs`.)
- Remaining palette-only factions (`iron-hands`, `drukhari`, `world-eaters`, `dark-mechanicum`) and unadded factions (`03`, `07`) stay untouched in this wave.

---

## 2. Locked Design Decisions (Round 1: Q1–Q4 = A + `v0.11.0` Shakedown Requests)

- **Q1 = A**: 4 new Full Flagship Factions (`mechanicus`, `black-templars`, `aeldari`, `blood-angels`) — bringing total flagship skins to **8**.
- **Q2 = A**: Painterly Tomb Hall + looming Necron Overlord sentinel Dark & Light `.webp` backdrops (zero flat patterns).
- **Q3 = A**: Dedicated centered engraved **Decree Plaque** directly below the Home `<header>` masthead.
- **Q4 = A**: Fold in Forgejo `#104` cleanup + Calibre-Web collapsible Research-style toolbar & Clear URL + Field Manual Nightly In-Progress section + `epubjs` post-unmount guard.

---

## 3. Declarative Registry, Coats, Emblems & Boot Script

### 3.1 `src/faction/registry.ts`, `src/faction/FactionSeam.tsx` & New Packs
- Extend `FactionGeometryProfile` union types in `src/faction/registry.ts`:
  - `bookmarkShape`: `"forked-pennant" | "gauss-conduit" | "lancet-ribbon" | "hooded-tabard" | "cogitator-tape" | "iron-oath-banner" | "spiritstone-ribbon" | "crimson-stole"`
  - `sealShape`: `"wax-medallion" | "hex-engram" | "reliquary-shield" | "octagonal-oath" | "brass-cog" | "maltese-iron-seal" | "spiritstone-cabochon" | "blood-drop-chalice"`
  - `motionProfile`: `"ceremonial" | "phase-snap" | "liturgical" | "vigilant" | "stepper-detent" | "crusade-snap" | "webway-glide" | "elegiac"`
- Create 4 new pack modules exporting their `FactionSkinManifest`:
  - `src/faction/packs/mechanicus.tsx` (`mechanicusManifest`: `subFactionTitle: "Forge World"`, `defaultSubFaction: "mars"`)
  - `src/faction/packs/blackTemplars.tsx` (`blackTemplarsManifest`: `subFactionTitle: "Crusade"`, `defaultSubFaction: "eternal"`)
  - `src/faction/packs/aeldari.tsx` (`aeldariManifest`: `subFactionTitle: "Craftworld"`, `defaultSubFaction: "ulthwe"`)
  - `src/faction/packs/bloodAngels.tsx` (`bloodAngelsManifest`: `subFactionTitle: "Host of Baal"`, `defaultSubFaction: "baal-host"`)
- Register all 4 in `FACTION_SKIN_MANIFESTS` (`ReadonlyMap<FactionPaintId, FactionSkinManifest>`, 8 entries) AND **update `getFactionManifest(paint)`'s explicit `switch (paint)`** (`src/faction/registry.ts:54-64`) to dispatch all 8 allowlisted flagship IDs.
- Update `src/faction/FactionSeam.tsx`:
  - Add all 4 new `sealShape` radius/shape cases in `FactionSeal` (`:182-196`).
  - Add all 4 new `bookmarkShape` SVG branches in `FactionBookmark` (`:227-257`).
- Update `src/faction/epigraphs.ts` with 20 unique, lore-grounded, non-Latin grimdark quotes/decrees/demands for each of `mechanicus`, `black-templars`, `aeldari`, and `blood-angels`.

### 3.2 `src/coats.ts`, `src/emblems.tsx`, `src/look.tsx`, `index.html`
- `src/coats.ts`: Add `"blood-angels": { home: "Arx", focus: "Chalice", boards: "Host", "writing-desk": "Canto", library: "Scrolls", chat: "Chorus", calendar: "Vesper" }`.
- `src/emblems.tsx`: Add `BloodAngelsDrop` (24×24 monochrome winged blood-drop SVG) and wire `case "blood-angels"` in `FactionEmblem`.
- `src/look.tsx`: Add `"blood-angels"` to `FactionPaintId`, `PaletteId`, `isLivePaint`, and `factionPaints` (`fullSkin: true`, `swatch: "#991115"`); flip `fullSkin: true` on `mechanicus`, `black-templars`, and `aeldari`.
- `index.html`: Add `"blood-angels"` to `validPaints`, and update the flagship boot allowlist to all 8 IDs (`"custodes"`, `"necrons"`, `"sororitas"`, `"dark-angels"`, `"mechanicus"`, `"black-templars"`, `"aeldari"`, `"blood-angels"`) so cold reloads have zero 1-frame geometry/sub-faction flash.

---

## 4. UI Surface Contract — 4 New Flagship Skins, Necrons Overhaul & Decree Plaque

### 4.0 Invariants
1. **Single-`<length>` `--desk-radius`**: `2px` (`mechanicus`), `1px` (`black-templars`), `8px` (`aeldari`), `4px` (`blood-angels`). Multi-value asymmetric frame radii use `--desk-radius-frame` only.
2. **Replace legacy palette-only blocks in-place**: Replace existing Light/Dark blocks for `aeldari` (`globals.css:1808-1832`), `black-templars` (`:1860-1883`), and `mechanicus` (`:1911-1934`) in-place (no duplicate shadowed blocks). Every sub-faction (including the 4 defaults) MUST define a non-empty `[data-subfaction="<id>"]` block in both Light & Dark so `src/themeContrast.test.ts:170` verifies all 64 combos.
3. **Post-`data-skin` specificity**: All flagship geometry/font overrides live after `html[data-skin="..."]` under `html[data-faction-skin="true"][data-paint="..."]`.
4. **Unclipped `:focus-visible` on `.faction-seal`**: All polygon/toothed `clip-path` shapes live on `.faction-seal::before` (`z-index: -1; pointer-events: none;`), NEVER directly on `.faction-seal`.
5. **`--desk-gold` aliases**: Every flagship skin aliases `--desk-gold*` to `--desk-ornament*`.
6. **10 metadata-stripped 1920×1080 `.webp` backdrops (`<= 120 KB` each, zero `EXIF`/`XMP ` RIFF chunks)** under `src/assets/themes/`:
   - `necrons-tomb-{dark,light}.webp` *(regenerated painterly Tomb Hall + Overlord sentinel)*
   - `mechanicus-forge-{dark,light}.webp` *(painterly Mars Forge-Cathedral + Magos sentinel)*
   - `black-templars-chapel-{dark,light}.webp` *(painterly Eternal Crusader chapel + Emperor's Champion sentinel)*
   - `aeldari-craftworld-{dark,light}.webp` *(painterly Craftworld Wraithbone dome + Farseer/Wraithlord sentinel)*
   - `blood-angels-arx-{dark,light}.webp` *(painterly Arx Angelicum cathedral + Sanguinary Guard sentinel)*

### 4.1 Complete WCAG AA Verified Palettes & Sub-Faction Tables (`src/styles/globals.css`)

*(Every faction sets `--desk-border` from its ornament/accent at `0.26–0.36` alpha, `--desk-accent-soft` at `0.12–0.16` alpha, `--desk-ornament-soft` at `0.34–0.44` alpha, radial ultrawide `--desk-backdrop-scrim`, and subtle `--desk-gradient`.)*

#### A. Adeptus Mechanicus (`mechanicus`, `--desk-radius: 2px`, `--desk-font-display-faction: "IBM Plex Mono", ui-monospace, SFMono-Regular, monospace`)
- **`mars`** *(Default — Swatch `#991115`, "Mars", "Red robes of the Prime Forge, cogitator ochre, and Runelord brass.")*
  - Light: `bg #f2e9dc, surface #faf4ea, surface-2 #e5d7c3, ink #1c1411, ink-soft #594338, accent #991115, accent-ink #fdf7f2, ornament #6e4e26, ornament-bright #9e733b, cloth #7c1115, cloth-ink #fcf4ed, cloth-border #c49a5c`
  - Dark: `bg #120d0a, surface #1c1410, surface-2 #281d17, ink #f4e9dc, ink-soft #bfa895, accent #e05a47, accent-ink #160705, ornament #c9a46c, ornament-bright #e3c48f, cloth #7c1115, cloth-ink #fcf2e8, cloth-border #d4ae72`
- **`ryza`** *(Swatch `#d45512`, "Ryza", "Plasma-furnace orange robes, scorched iron, and riveted copper.")*
  - Light: `bg #f4ece2, surface #fbf6ef, surface-2 #e8d9c7, ink #1f150e, ink-soft #5c4535, accent #b54209, accent-ink #fffaf5, ornament #6b4b22, ornament-bright #a37030, cloth #8f3407, cloth-ink #fff6ee, cloth-border #e07a32`
  - Dark: `bg #140e0a, surface #1e150f, surface-2 #2b1f16, ink #f7ece0, ink-soft #c4aa94, accent #f07b38, accent-ink #180a03, ornament #d1a362, ornament-bright #ebc486, cloth #8c3508, cloth-ink #fff4ea, cloth-border #f29450`
- **`stygies-viii`** *(Swatch `#231f20`, "Stygies VIII", "Clandestine dark vestments, Mephiston trim, and phosphor-teal optics.")*
  - Light: `bg #e9ebec, surface #f4f6f7, surface-2 #dadfe2, ink #141618, ink-soft #414b52, accent #991115, accent-ink #fcf6f5, ornament #2a6961, ornament-bright #329b8d, cloth #231f20, cloth-ink #f2ece9, cloth-border #c21920`
  - Dark: `bg #0b0c0e, surface #141619, surface-2 #1e2227, ink #eceff2, ink-soft #a4b0ba, accent #e35454, accent-ink #170606, ornament #52b8aa, ornament-bright #7ad4c8, cloth #2b1618, cloth-ink #f7eaea, cloth-border #d94848`
- **`metalica`** *(Swatch `#e3dfd6`, "Metalica", "Sterile white ceramite livery, forge-crimson hems, and burnished steel.")*
  - Light: `bg #f1efe9, surface #faf9f5, surface-2 #e3dfd6, ink #1a1715, ink-soft #524a44, accent #991115, accent-ink #ffffff, ornament #5a534a, ornament-bright #8a7f70, cloth #8a1418, cloth-ink #ffffff, cloth-border #bcafa0`
  - Dark: `bg #141312, surface #1e1c1a, surface-2 #2a2724, ink #f5f2ec, ink-soft #bab2a8, accent #eb605b, accent-ink #190707, ornament #c9bfb2, ornament-bright #e3dcd2, cloth #7d1418, cloth-ink #faf5f0, cloth-border #d6cdc0`

#### B. Black Templars (`black-templars`, `--desk-radius: 1px`, `--desk-font-display-faction: "Cinzel", "Cormorant Garamond", Georgia, serif`)
- **`eternal`** *(Default — Swatch `#1c1c20`, "Eternal Crusade", "Obsidian plate, cold iron chains, bone tabards, and Mephiston crimson.")*
  - Light: `bg #ede8dd, surface #f7f3ea, surface-2 #e1dacb, ink #141416, ink-soft #47464a, accent #991115, accent-ink #faf6ee, ornament #475259, ornament-bright #66747d, cloth #1c1c20, cloth-ink #f4efe4, cloth-border #991115`
  - Dark: `bg #0b0c0e, surface #131519, surface-2 #1c1f25, ink #f2ede2, ink-soft #b3b0a6, accent #e35b5f, accent-ink #160708, ornament #b5bfc6, ornament-bright #dce3e8, cloth #8c1419, cloth-ink #f7f2e8, cloth-border #c4cdd2`
- **`armageddon`** *(Swatch `#8f6d1e`, "Armageddon Crusade", "Scorched umber-black plate, ochre-bronze reliquary iron, and cinder crimson.")*
  - Light: `bg #eee7d5, surface #f8f3e6, surface-2 #e2d7be, ink #1a1610, ink-soft #52493a, accent #8f3218, accent-ink #faf5ea, ornament #664d14, ornament-bright #8f6d1e, cloth #2b2319, cloth-ink #f4ead5, cloth-border #b08422`
  - Dark: `bg #0e0c09, surface #17140f, surface-2 #221d16, ink #f3ead8, ink-soft #bfb59f, accent #df8642, accent-ink #170c04, ornament #cfb063, ornament-bright #ead18e, cloth #6e2714, cloth-ink #f8efe0, cloth-border #d6b35c`
- **`helsreach`** *(Swatch `#3d4c57`, "Helsreach Crusade", "Hive-smoke steel slate, chaplain skull-silver, and cold blood-iron seals.")*
  - Light: `bg #e7eaec, surface #f4f6f7, surface-2 #d8dfe3, ink #11161a, ink-soft #424c54, accent #8f1920, accent-ink #f7f8f9, ornament #3d4c57, ornament-bright #5c6f7d, cloth #1b242b, cloth-ink #eef2f4, cloth-border #8f1920`
  - Dark: `bg #090c0f, surface #10151b, surface-2 #182029, ink #edf1f4, ink-soft #a9b4bd, accent #d96b70, accent-ink #170709, ornament #a9bbc7, ornament-bright #d2e0e8, cloth #22303b, cloth-ink #f0f4f7, cloth-border #c9d4dc`
- **`declates`** *(Swatch `#a6121a`, "Declates Crusade", "Deep blood-iron obsidian, scarlet heraldry, and rose-steel trim.")*
  - Light: `bg #efe8e6, surface #f9f4f2, surface-2 #e3d6d3, ink #1a1112, ink-soft #544143, accent #a6121a, accent-ink #fcf6f5, ornament #5e2326, ornament-bright #873338, cloth #7d1016, cloth-ink #faf3f2, cloth-border #1c1c20`
  - Dark: `bg #0d090a, surface #171012, surface-2 #23181b, ink #f6ecea, ink-soft #c2adb0, accent #eb6067, accent-ink #1a0608, ornament #d49ea2, ornament-bright #eed0d2, cloth #7a1218, cloth-ink #faf2f0, cloth-border #e3c5c0`

#### C. Aeldari (`aeldari`, `--desk-radius: 8px`, `--desk-radius-frame: 14px 14px 8px 8px`, `--desk-font-display-faction: "Cormorant Garamond", Georgia, serif`)
- **`ulthwe`** *(Default — Swatch `#1c222a`, "Ulthwé", "Webway obsidian, bone ivory, and Seer Council teal.")*
  - Light: `bg #f3f0e6, surface #fcfaf3, surface-2 #e6e1d3, ink #161b20, ink-soft #47535c, accent #0d6b66, accent-ink #fafaf6, ornament #6e5a28, ornament-bright #b39448, cloth #1c222a, cloth-ink #f5f1e4, cloth-border #b39448`
  - Dark: `bg #0b0e14, surface #131822, surface-2 #1c2331, ink #f2eee2, ink-soft #b3bcc9, accent #4fd1c5, accent-ink #091718, ornament #d4be7a, ornament-bright #ede0ae, cloth #1e2736, cloth-ink #f4efe2, cloth-border #d4be7a`
- **`biel-tan`** *(Swatch `#146840`, "Biel-Tan", "Swordwind porcelain wraithbone and verdant thorn emerald.")*
  - Light: `bg #f1f4ee, surface #fafcf8, surface-2 #e1e8dd, ink #121f17, ink-soft #3f5748, accent #146840, accent-ink #f7fbf8, ornament #6b5a24, ornament-bright #ad9240, cloth #115435, cloth-ink #f6faf7, cloth-border #ad9240`
  - Dark: `bg #09110d, surface #101c16, surface-2 #182921, ink #eef4ec, ink-soft #a9bfb1, accent #4ad68c, accent-ink #07180f, ornament #d2be78, ornament-bright #ebe0ab, cloth #115435, cloth-ink #f2f8f4, cloth-border #d2be78`
- **`saim-hann`** *(Swatch `#991115`, "Saim-Hann", "Wild Host Mephiston scarlet, Corax ivory, and gold trim.")*
  - Light: `bg #f6f1e9, surface #fdfbf7, surface-2 #eae1d4, ink #1d1616, ink-soft #594847, accent #991115, accent-ink #fdf9f6, ornament #735822, ornament-bright #c29b44, cloth #991115, cloth-ink #fdf9f6, cloth-border #ceae65`
  - Dark: `bg #120c0e, surface #1c1316, surface-2 #281c20, ink #f6efe8, ink-soft #c5b0b2, accent #f06870, accent-ink #1a080a, ornament #d8bc74, ornament-bright #f0dca0, cloth #991115, cloth-ink #fdf9f6, cloth-border #ceae65`
- **`alaitoc`** *(Swatch `#214e82`, "Alaitoc", "Ranger twilight sapphire, astral bone, and golden runes.")*
  - Light: `bg #eef1f6, surface #f8fafd, surface-2 #dfe6f0, ink #131926, ink-soft #44516b, accent #214e82, accent-ink #f7faff, ornament #735b20, ornament-bright #c49e3e, cloth #1c3f6b, cloth-ink #f5f8fc, cloth-border #c49e3e`
  - Dark: `bg #0a0f1a, surface #121a2b, surface-2 #1b263d, ink #eef2f8, ink-soft #a9b7cf, accent #6db0f7, accent-ink #091322, ornament #dfc26b, ornament-bright #f5e29e, cloth #1c3f6b, cloth-ink #f2f6fc, cloth-border #dfc26b`

#### D. Blood Angels (`blood-angels`, `--desk-radius: 4px`, `--desk-radius-frame: 5px 5px 3px 3px`, `--desk-font-display-faction: "Cormorant Garamond", Georgia, serif`)
- **`baal-host`** *(Default — Swatch `#991115`, "Baal Host", "Mephiston vermillion, Sanguinary gold, and warm Baalite marble.")*
  - Light: `bg #f7f1ec, surface #fffcf9, surface-2 #ede2d9, ink #1e1214, ink-soft #5e4347, accent #991115, accent-ink #fffaf6, ornament #825e18, ornament-bright #ceae65, cloth #8f1014, cloth-ink #fffaf6, cloth-border #ceae65`
  - Dark: `bg #130a0c, surface #1d1013, surface-2 #2a171b, ink #f8efe9, ink-soft #cbb0b4, accent #f06a70, accent-ink #18080a, ornament #ceae65, ornament-bright #ecd08b, cloth #991115, cloth-ink #fffaf6, cloth-border #ceae65`
- **`sanguinary-guard`** *(Swatch `#ceae65`, "Sanguinary Guard", "Burnished auric gold, angel-wing alabaster, and blood-drop ruby.")*
  - Light: `bg #f8f3e6, surface #fffdf7, surface-2 #eee5ce, ink #1f180b, ink-soft #5d4e32, accent #7c5711, accent-ink #fffdf7, ornament #7a5612, ornament-bright #ceae65, cloth #991115, cloth-ink #fffaf6, cloth-border #ceae65`
  - Dark: `bg #141009, surface #1f190e, surface-2 #2c2314, ink #faf4e6, ink-soft #cfc2a5, accent #e6c36a, accent-ink #140f07, ornament #dfb95c, ornament-bright #f5db96, cloth #991115, cloth-ink #fffaf6, cloth-border #dfb95c`
- **`death-company`** *(Swatch `#231f20`, "Death Company", "Abaddon mourning obsidian, bone ash, and arterial scarlet saltire.")*
  - Light: `bg #f3f1f0, surface #fcfbfa, surface-2 #e6e2e0, ink #181516, ink-soft #534b4d, accent #9c1218, accent-ink #fffafa, ornament #7d1a20, ornament-bright #c21920, cloth #231f20, cloth-ink #f7f4f2, cloth-border #9c1218`
  - Dark: `bg #0d0c0d, surface #171516, surface-2 #231f20, ink #f5f2f1, ink-soft #bdb6b4, accent #f26369, accent-ink #140607, ornament #c9c4c2, ornament-bright #e6e1df, cloth #8f1116, cloth-ink #fff8f8, cloth-border #f26369`
- **`flesh-tearers`** *(Swatch `#6a0002`, "Flesh Tearers", "Cretacian burgundy, volcanic iron-charcoal, and hammered copper.")*
  - Light: `bg #f2eeec, surface #fbf9f8, surface-2 #e4ddd9, ink #1c1313, ink-soft #594646, accent #7a0b0e, accent-ink #fdf8f6, ornament #6b4832, ornament-bright #a36c48, cloth #6a0002, cloth-ink #fdf8f6, cloth-border #8f5c3c`
  - Dark: `bg #110b0b, surface #1b1212, surface-2 #281a1a, ink #f5eeec, ink-soft #c7b2b0, accent #f06858, accent-ink #180807, ornament #d49b6a, ornament-bright #ebb98c, cloth #78090c, cloth-ink #fdf8f6, cloth-border #d49b6a`

### 4.2 Prominent Home Rotational Decree Plaque (`src/faction/FactionSeam.tsx`, `src/Home.tsx`, `src/ThemesRoom.tsx`)
- Upgrade `<FactionEpigraph>` with optional `variant?: "plaque" | "compact"` (default `"plaque"`):
  - **`"plaque"`**: Centered engraved banner (`rounded-[var(--desk-radius)] border-y border-[var(--desk-ornament-soft)] bg-[var(--desk-surface)]/80 px-4 py-2 text-sm text-foreground`) using `font-family: var(--desk-font-display-faction)` (giving Necrons & Mechanicus crisp monospace telemetry and serif factions editorial ceremony), flanked by faction diamond ornaments (`var(--desk-ornament)`) and a visible `↻` cycle button (`aria-label="Next faction decree"`, `title="Next faction decree"`).
  - **`"compact"`**: Compact inline display; pass `variant="compact"` explicitly at `src/ThemesRoom.tsx:157` Live Preview Card.
- In `src/Home.tsx`, move `<FactionEpigraph paint={paint} />` out of `<header>` (`:878-880`) to sit cleanly directly **below** `<header>` when `hasFactionSkin(paint) && showEpigraph`.

---

## 5. Calibre-Web Collapsible Toolbar, Field Manual Nightly Section & `#104` Cleanup

### 5.1 Calibre-Web Collapsible Toolbar & Clear URL (`src/library/ReadingCarrel.tsx`, `src-tauri/src/library_adler.rs`, `src/desk/previewAdapter.ts`)
- Add `calibreToolbarHidden: boolean` state (default `false`) and derive `const hideCalibreBar = sourceMode === "calibre" && calibreToolbarHidden;` (no state-copying `useEffect`! Reset `setCalibreToolbarHidden(false)` inside Local Book / Close handlers, and call `setCalibreSettingsOpen(false)` whenever hiding the bar or switching away from `calibre`).
- When `hideCalibreBar` is `false`, render the unified Carrel top toolbar with clean Lyceum-style Calibre controls (Back, Forward, Reload, Home, URL pill, Proxy/LAN toggle, Pop Out/Re-dock, Settings gear, **Hide Bar** button, `× Close`).
- When `hideCalibreBar` is `true`, hide the Carrel top toolbar and render a **normal flex-flow `h-7` restore strip directly above `calibreDockRef`** (NEVER `position: absolute` / floating over WebKitGTK!) with a 1-click **"Show Calibre Bar"** button and **Adler Rail** toggle, incrementing `calibreLayoutEpoch` on every hide/show toggle so docked bounds re-calibrate immediately.
- **Clear URL (`ReadingCarrel.tsx` + `library_adler.rs` + `previewAdapter.ts`):**
  - In `src-tauri/src/library_adler.rs:841-848` (`LibraryAdlerStore::save_calibre_config`): allow clearing when **both** `clean_primary.is_empty() && clean_lan.is_empty()` (persisting empty URLs and clearing `self.calibre_live` so the live origin allowlist is revoked immediately), while still rejecting half-empty invalid configs (e.g., `active_endpoint == "lan"` with empty `lan_url` and non-empty `primary_url`). Add a Rust unit test covering clear-all + half-empty rejection. Mirror the same validation in `src/desk/previewAdapter.ts:2993-2996` (trimming both URLs, validating non-empty URLs with `normalizeSafeHttpUrl`, and rejecting half-empty active endpoints).
  - Inside the Calibre-Web Settings popover, add a 1-click **"Clear URL"** button: `const ok = await onSaveCalibreConfig("", "", "primary");` → only on `ok === true`: set `cfgPrimary("")`, `cfgLan("")`, call `purgeCalibreUrlsFromSessionStorage()` (import from `@/desk/roomUiState` — clearing BOTH primary & LAN session keys), `setNavigatedCalibre(null)`, `await parkCalibreNow(true)`, and `setCalibreSettingsOpen(false)`.
- **Pure `toggleScholarly` (Forgejo `#104` #2):** Preserve `(next?: boolean)` signature with no-op guard and `[scholarly]` dependency:
  ```ts
  const toggleScholarly = useCallback((next?: boolean) => {
    const resolved = next === undefined ? !scholarly : next;
    if (resolved === scholarly) return;
    setScholarly(resolved);
    setCalibreLayoutEpoch((epoch) => epoch + 1);
  }, [scholarly]);
  ```

### 5.2 Field Manual "Nightly (In Progress)" Section (`src/settings/releaseHighlights.ts`, `src/help/FieldManualModal.tsx`)
- Export from `src/settings/releaseHighlights.ts`:
  ```ts
  export interface NightlyHighlight {
    readonly targetVersion: string;
    readonly headline: string;
    readonly summary: string;
    readonly items: readonly string[];
    readonly technicalNote?: string;
  }
  export const NIGHTLY_IN_PROGRESS: NightlyHighlight | null = { ... }; // populated with Wave 2 plain-language highlights
  ```
- In `src/help/FieldManualModal.tsx` (importing `useDesk`):
  - Call `desk.updateStatus()` inside a `useEffect` strictly gated on `if (!open) return;` with a `cancelled` cleanup guard and `.catch(() => null)` fail-closed fallback (`const isNightly = Boolean(status && (status.channel === "nightly" || status.is_prerelease));`, defaulting to `false`).
  - Inside **What's New**, when `NIGHTLY_IN_PROGRESS !== null`: show the **"Nightly Channel (In Progress)"** card automatically when `isNightly` is true, or behind a compact *"Preview Nightly changes"* toggle button when on Stable (hiding the toggle completely whenever `NIGHTLY_IN_PROGRESS === null`).

### 5.3 Forgejo `#104` Remaining Fixes & `epubjs` Post-Unmount Lifecycle Guard
- `src/components/CrashReporterModal.tsx`: replace `[] as string[]` with `(): string[] => []`; store `copiedTimerRef` (`useRef<number | null>(null)`), clear any prior timer before scheduling a new one, and place the `useEffect` unmount cleanup **before** the early `if (!report || typeof document === "undefined") return null;` guard.
- `src/desk/previewAdapter.ts`: set `is_prerelease: previewUpdateChannel === "nightly"` in `updateStatus()` and `setUpdateChannel()`.
- `src/library/LocalBookViewer.tsx`:
  - Make `cleanup` idempotent (`let destroyed = false; if (destroyed) return; destroyed = true; try { book.destroy(); } catch {}`) so mid-display unmount never calls `book.destroy()` twice.
  - Guard post-unmount lifecycle calls (`renditionRef.current` `prev`/`next`/`display` with `!destroyed` and `.catch(() => undefined)`; `resize`/`spread`/`themes.*` in `try/catch`).
  - **SECURITY INVARIANT:** NEVER wrap `rendition.hooks.content.register`, `sanitizeEpubDocument`, or iframe `sandbox="allow-same-origin"` enforcement in a swallowing `try/catch`!

---

## 6. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

- **Zero external network requests**: All 10 new/regenerated `.webp` backdrops are static, metadata-stripped (`-strip`) local assets `<= 120 KB` bundled by Vite with zero `EXIF`/`XMP ` RIFF chunks; zero CDN fonts or remote images.
- **Prototype-safe `localStorage` & boot allowlist**: `index.html`, `src/look.tsx`, and `src/faction/registry.ts` validate all 8 flagship IDs and all 32 sub-faction IDs against static allowlists.
- **No XSS / HTML injection & EPUB Sandbox Preservation**: All new SVGs, epigraphs, and Nightly Field Manual entries render via typed React JSX with zero `dangerouslySetInnerHTML`; EPUB `sanitizeEpubDocument` & iframe `sandbox` enforcement remain strictly fail-closed.
- **Calibre Clear URL & Webview Occlusion Safety**: Clearing both Calibre URLs revokes `self.calibre_live` in Rust and purges all `sessionStorage` Calibre URLs; the `h-7` restore strip sits in normal flex flow above `calibreDockRef` (never floating over WebKitGTK).

---

## 7. Verification & Acceptance Criteria

1. **Automated Contrast & Unit Tests (`bun test` + `cargo test`)**:
   - `src/themeContrast.test.ts`: Update describe labels to `8 flagship factions / 64 combos / 512 pairs` and `17 paints`; assert WCAG AA `>= 4.5:1` across all **64 flagship palettes / 512 contrast pairs**.
   - `src/faction/factionSeam.test.ts`: Update `FLAGSHIP_IDS` & `FACTION_SKIN_MANIFESTS.size` to `8`, replace `"aeldari"` null-epigraph assertion with `"drukhari"`, test 20-day decree rotation (`seen.size === 20`) across all 8 flagships, and include all 7 non-custodes flagships in seal assertions.
   - `src/seam.test.ts`: Add `"blood-angels"` to `otherPaints`.
   - `cargo test --manifest-path src-tauri/Cargo.toml`: Add unit test for `save_calibre_config` clear-all (revoking `calibre_live`) + half-empty rejection.
2. **Assets**: All 10 new/regenerated `.webp` files exist under `src/assets/themes/`, are valid WebP `<= 120 KB` each, contain **zero `EXIF`/`XMP ` RIFF chunks**, and bundle cleanly in Vite.
3. **Build, Typecheck, Code Review & Leak Gate**: `cargo test --manifest-path src-tauri/Cargo.toml`, `./node_modules/typescript/bin/tsc --noEmit`, `bun test`, `bun run build`, single-pass two-axis `code-review` (Standards + Spec Drift), and `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` (`0 findings`).
