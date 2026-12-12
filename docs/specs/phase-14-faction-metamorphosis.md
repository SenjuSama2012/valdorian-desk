Status: ready-for-agent

# Phase 14: Faction Metamorphosis & App-Wide UI/UX Polish

## 1. Goal & Scope

Elevate Valdorian Desk's visual craft and daily-driver ergonomics in one cohesive frontend pass:
1. **Declarative Faction Pack Manifest Architecture (`#72`)**: Replace Custodes-hardcoded branching across `src/faction/FactionSeam.tsx`, `src/look.tsx`, `src/ThemesRoom.tsx`, and `src/styles/globals.css` with a declarative registry (`src/faction/registry.ts` + `src/faction/packs/*`) so switching flagship factions transforms the entire shell (geometry, crests, 28 bespoke room icons, active sidebar silhouettes, typography, controls, watermarks, epigraphs, and Dark/Light WebP backdrops) while keeping Quiet paints and palette-only factions 100% untouched.
2. **Four Radically Distinct Flagship Faction Skins**:
   - **Adeptus Custodes Polish (`custodes`)**: Fix Light-mode `--desk-gold` WCAG AA failures, fix the `[data-card]` vs `[data-card-id]` Kanban card CSS selector bug, tune 32:9 ultrawide backdrop scrims, extend craft to Phase 10–13 surfaces (Status Bar, portaled `CommandPalette`, portaled `FieldManualModal`, Focus Audio Deck, Conclave Council, Calendar timed blocks), add 3-stop Auramite top-edge sheen, `#71` Purity Seal & Wax-Ribbon Bookmarks, and `#97` Toggleable Daily Epigraph.
   - **Necrons Full Faction Skin (`necrons`)**: Ancient Xenos Cyber-Architecture (`0px` octagonal chamfers, 45° circuit-trace corners, Triarch Ankh dividers, glowing vertical Gauss-conduit chevron sidebar bar, hexagonal engram seals, 90ms mechanical snap, 4 Dynasties, Dark & Light Tomb World `.webp` backdrops).
   - **Adeptus Sororitas Full Faction Skin (`sororitas` — new)**: Ecclesiarchy Gothic Cathedrum (`--desk-radius: 5px` + `--desk-radius-frame: 6px 6px 2px 2px` gothic lancet frames, Leadbelcher leadwork, diagonal Fleur-de-Lis corners, Rose-Window dividers, vertical stained-glass lancet sidebar bar with rose-pip, pointed reliquary seals, 7 new room coats, 4 Orders Militant, Dark & Light Cathedrum `.webp` backdrops).
   - **Dark Angels Full Faction Skin (`dark-angels` — new)**: Monastic Fortress Stonework (`2px` carved ashlar recesses, crenellated battlement corner brackets, Winged Sword & Hexagrammaton dividers, forward-pointing hooded tabard sidebar banner, octagonal wax-oath seals, 7 new room coats, 4 Wings, Dark & Light The Rock `.webp` backdrops).
   - **Custom Faction Controls (`#73`) & Subtle Per-Room Watermarks (`#82`)**: Faction-styled checkboxes, switches/toggles, range sliders, and progress bars + low-opacity (`<= 0.05`) per-room atmospheric crest/icon watermarks behind room mastheads and empty states (zero text occlusion).
3. **Targeted Shakedown Fixes & App-Wide UI/UX Polish**:
   - **`#206`**: Reorder Settings sidebar (`Account & Security` top of `General`; `Updates & Rollback` under `System`), change `readSettingsSection` default to `"account"`, and rebuild `PreferencesSection` into clean `bg-card` cards with themed segmented controls.
   - **`#208`**: Box Focus Ambient Mixer to match System Media Player, extract shared debounced `SystemVolumeSlider` (eliminating mid-drag jitter in Focus & Status Bar), add monotonic `volumeSeqRef` guard across all 3 volume operations in `MediaStatusProvider`, and upgrade `AudioDevicePicker` with friendly PipeWire labels & a read-only Input Sources selector.
   - **`#210`**: Auto-detect natural-language Calendar dates/times in `Ctrl+K` `CommandPalette` without requiring a leading `+`.
   - **`#207`**: Fix EPUB 2-page spread rendering 3 columns under App Zoom via guarded `ResizeObserver` + `rendition.resize(evenW, h)` + `minSpreadWidth: 0` and outer-container margin instead of multi-column `body` horizontal padding.
   - **Forgejo `#91`**: All 4 Phase 13 non-blocking follow-ups (Lyceum Outline `↓` descendant skip, `previewAdapter` `updateCalendarEvent` `undefined` `durationMinutes` parity, PDF Outline `outlineLoading` state, `MediaStatusProvider` stale-sink fallback dedup).
   - **3 Bonus App-Wide Polish Drops**: Live Faction Preview Card + `Full Skin` badges in `ThemesRoom.tsx`; purge hardcoded `#3a4fd1` / `#e2664b` hexes in `src/shell.css`; portal `CommandPalette` to `document.body` (`max-h-[85vh]`) with faction framing.

### Explicit Out of Scope (Fence)
- No Rust/SQLite schema migrations, no Tauri IPC additions, no `sync-server` changes, no new npm packages.
- `#204` (Dedicated In-App Browser Architecture + Search Engine Bar) and `#205` (Crash Reporter Modal) are explicitly deferred to Phase 15.
- Faction tactile audio cues (`#83`), PipeWire input-source switching IPC, and remaining unskinned factions (`03`, `06`, `07`, `08`, `10`–`15`) are out of scope.

---

## 2. Locked Design Decisions (Round 1: Q1–Q5 = A)

- **Q1 = A**: Full Grimdark Metamorphosis across all 4 flagship factions + custom faction controls (`#73`) + subtle per-room watermarks (`#82`), all respecting WCAG AA (`>= 4.5:1`) and `prefers-reduced-motion`.
- **Q2 = A**: Generate **6 new atmospheric `.webp` backdrops** (`necrons-tomb-{dark,light}.webp`, `sororitas-cathedrum-{dark,light}.webp`, `dark-angels-rock-{dark,light}.webp`, 16:9, `<= 120 KB` each, EXIF/XMP metadata stripped, calm center 60% for 8-hour legibility) and tune existing Custodes Imperial Palace scrims for 32:9 ultrawide readability. Keep all crests, corners, dividers, watermarks, and 28 room icons as crisp inline SVGs (`currentColor`).
- **Q3 = A**: Generalize **`#71` Purity Seal / Faction Bookmarks** (`P1`–`P9` or pinned cards) and **`#97` Toggleable Daily Faction Epigraph** (12 curated lore-grounded lines per faction, zero invented Latin, deterministic daily rotation by local `YYYY-MM-DD`, toggleable in `ThemesRoom`) across all 4 flagship factions.
- **Q4 = A**: Full non-theme polish bundle (`#206`, `#208`, `#210`, `#207`, Forgejo `#91`, plus Themes Live Preview Card, `shell.css` hex purge, and `CommandPalette` body portal).
- **Q5 = A**: Canonical room coats (`Sororitas`: `Sanctum`, `Oratory`, `Preceptory`, `Missal`, `Canonry`, `Chantry`, `Matins`; `Dark Angels`: `The Rock`, `Watch`, `Hexagram`, `Chronicle`, `Librarius`, `Cloister`, `Reckoning`) + per-faction sub-faction persistence in `localStorage` (`desk-subfactions`, migrating legacy `desk-host`).

---

## 3. Declarative Faction Pack Manifest Architecture (`#72`)

### 3.1 Registry & Pack Modules
Create `src/faction/registry.ts` with these exact types and helpers:
```ts
export type FactionSubFaction = {
  readonly id: string;
  readonly label: string;
  readonly gist: string;
  readonly swatch: string;
};

export type FactionGeometryProfile = {
  readonly radius: string; // single CSS <length>, e.g. "3px" | "0px" | "5px" | "2px"
  readonly bookmarkShape: "forked-pennant" | "gauss-conduit" | "lancet-ribbon" | "hooded-tabard";
  readonly sealShape: "wax-medallion" | "hex-engram" | "reliquary-shield" | "octagonal-oath";
  readonly motionProfile: "ceremonial" | "phase-snap" | "liturgical" | "vigilant";
};

export type FactionSkinManifest = {
  readonly id: FactionPaintId;
  readonly label: string;
  readonly subFactionTitle: string;
  readonly subFactionDescription: string;
  readonly defaultSubFaction: string;
  readonly subFactions: readonly [FactionSubFaction, FactionSubFaction, FactionSubFaction, FactionSubFaction];
  readonly geometry: FactionGeometryProfile;
  readonly Crest: ComponentType<{ className?: string }>;
  readonly MastheadOrnament: ComponentType<{ side: "left" | "right"; className?: string }>;
  readonly Divider: ComponentType<{ className?: string }>;
  readonly Corners: ComponentType;
  readonly Watermark: ComponentType<{ roomId?: string; className?: string }>;
  readonly roomIcons: Record<CoatSeat, ComponentType<{ className?: string }>>;
};
```
*(Room coat names remain in `src/coats.ts` as single source of truth; backdrop URLs remain static relative `url("../assets/themes/...")` in `src/styles/globals.css` so Vite bundles and hashes them cleanly.)*

Exports from `src/faction/registry.ts`:
- `FACTION_SKIN_MANIFESTS: ReadonlyMap<FactionPaintId, FactionSkinManifest>`
- `getFactionManifest(paint: PaintId): FactionSkinManifest | null`
- `hasFactionSkin(paint: PaintId): boolean`
- `resolveSubFaction(paint: PaintId, saved?: string | null): string | null` (returns `saved` iff it matches one of the manifest's `subFactions[].id`, otherwise `manifest.defaultSubFaction`, or `null` when `!manifest`).

Create:
- `src/faction/epigraphs.ts` — exports `getDailyFactionEpigraph(paint: PaintId, dateKey?: string): string | null` with 12 curated, lore-grounded, non-Latin lines each for `custodes`, `necrons`, `sororitas`, and `dark-angels`. When `dateKey` is omitted, uses local `YYYY-MM-DD`; empty/invalid `dateKey` falls back cleanly to index `0`.
- `src/faction/packs/custodes.tsx`, `necrons.tsx`, `sororitas.tsx`, `darkAngels.tsx` — each exporting its `FactionSkinManifest`.

### 3.2 `LookProvider`, Boot Script & State (`src/look.tsx`, `index.html`)
- Extend `FactionPaintId` and `PaletteId` in `src/look.tsx` with `"sororitas"` and `"dark-angels"`. Update `isLivePaint`, `factionPaints` (keep `flagship` and add `fullSkin: true` on `custodes`, `necrons`, `sororitas`, `dark-angels`), `src/coats.ts`, and `src/emblems.tsx` (`SororitasFleur`, `DarkAngelsSword`).
- Update `index.html` inline boot script `validPaints` list to include `"sororitas"` and `"dark-angels"`, and immediately after setting `data-paint`, if `paint` is one of the 4 flagship IDs (`"custodes"`, `"necrons"`, `"sororitas"`, `"dark-angels"`), set `document.documentElement.setAttribute("data-faction-skin", "true")` (and seed `data-subfaction` / `data-host` from `desk-subfactions` / `desk-host`) so cold reloads have zero 1-frame geometry/backdrop flash.
- Persist per-faction sub-factions under `SUBFACTION_STORAGE_KEY = "desk-subfactions"` as a validated JSON object. Deserialization MUST reject non-plain objects/arrays (`typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)`), iterate own enumerable entries via `Object.entries(parsed)`, require `typeof val === "string"`, and copy only allowlisted `(factionId, subFactionId)` entries matching `FACTION_SKIN_MANIFESTS` into a fresh `Map` or `Object.create(null)`. On initial read, if `desk-subfactions` is absent and legacy `desk-host` holds a valid Custodes host id, seed `custodes -> legacyHost`.
- `setSubFaction(id: string)` MUST validate `id` against the active manifest's `subFactions` before mutating state, `document.documentElement.dataset`, or `localStorage` (ignoring unknown ids).
- Persist `showEpigraph: boolean` under `EPIGRAPH_STORAGE_KEY = "desk-faction-epigraph"` (default `true`, parsed strictly as `raw === "false" ? false : true`).
- Expose `subFaction: string | null`, `setSubFaction`, `showEpigraph`, `setShowEpigraph` on `LookContext` (keep `host` / `setHost` as thin Custodes compatibility accessors).
- In `LookProvider`'s DOM sync effect:
  - When `manifest = getFactionManifest(activePaint)` is non-null: set `root.dataset.factionSkin = "true"`, `root.dataset.subfaction = activeSubFaction`, and when `activePaint === "custodes"` mirror `root.dataset.host = activeSubFaction`.
  - When `manifest` is `null`: `delete root.dataset.factionSkin`, `delete root.dataset.subfaction`, `delete root.dataset.host`.

### 3.3 Generalized Seam (`src/faction/FactionSeam.tsx`)
- Replace Custodes-only branching with manifest dispatch:
  - `hasFactionSkin(paint)` (keep `isCustodesSkin(paint)` as thin `paint === "custodes"` helper).
  - `FactionCrest({ paint, className })`, `FactionMastheadOrnament({ paint, side, className })`, `FactionRoomIcon({ roomId, paint, fallback, className })`, `FactionDivider({ paint, className })`, `FactionCorners({ paint })`, `FactionFrame({ paint, className, children })`, `FactionSeal({ paint, label, className })`, `factionSealClassName(paint)` (returns `"faction-seal custodes-seal ..."` for Custodes so existing `factionSeam.test.ts` assertions remain valid, and `"faction-seal ..."` for Necrons/Sororitas/Dark Angels), `FactionBookmark({ paint, priority, pinned, className })` (`#71`), `FactionWatermark({ paint, roomId, className })` (`#82`), `FactionEpigraph({ paint, className })` (`#97`).
- Migrate all room call sites to use generalized seam components, `var(--desk-ornament)`, and `.faction-framed` / `.faction-masthead` / `.faction-seal`:
  - `src/Shell.tsx`, `src/Home.tsx`, `src/FocusRoom.tsx`, `src/focus/FocusTimeline.tsx`, `src/boards/BoardsRoom.tsx`, `src/boards/CardPickers.tsx`, `src/ChatRoom.tsx`, `src/conclave/ConclaveCouncil.tsx`, `src/Calendar.tsx`, `src/AgentDrawer.tsx`, `src/Writer.tsx`, `src/lyceum/LyceumToolbar.tsx`, `src/lyceum/LyceumEditorPanes.tsx`, `src/lyceum/LyceumModals.tsx`, `src/Reader.tsx`, `src/library/AthenaeumHall.tsx`, `src/library/AdlerStudyRail.tsx`, `src/library/ExportDossierModal.tsx`, `src/components/CommandPalette.tsx`, `src/help/FieldManualModal.tsx`, `src/ThemesRoom.tsx`.

---

## 4. UI Surface Contract — Four Flagship Faction Skins (`src/styles/globals.css`)

### 4.0 CSS Architecture & Specificity Rules (Non-Negotiable)
1. **Single-`<length>` `--desk-radius` invariant**: `--desk-radius` MUST always be a single CSS `<length>` (`3px` Custodes, `0px` Necrons, `5px` Sororitas, `2px` Dark Angels) because `globals.css:715-721` and 45+ components compute `calc(var(--desk-radius) * ...)`. Asymmetric radii (like Sororitas's gothic lancet `6px 6px 2px 2px`) MUST use a separate token `--desk-radius-frame` scoped to framed panels, cards, and modals. Generalized button rules (`globals.css:1514-1518`) MUST use `border-radius: var(--desk-radius);` (never hardcoded `3px`).
2. **Source-order specificity after `data-skin`**: All flagship geometry & display-font overrides (`--desk-radius`, `--desk-radius-frame`, `--desk-font-display-faction`, etc.) MUST be placed **after** `html[data-skin="..."]` (`globals.css:1390-1403`) using `html[data-faction-skin="true"][data-paint="..."]` (specificity `(0, 2, 1)`) so `data-skin="command-studio"` never overwrites `0px` (Necrons) or `2px` (Dark Angels).
3. **Unified `--desk-ornament` + `--desk-gold` alias**: Every flagship skin defines `--desk-ornament`, `--desk-ornament-bright`, `--desk-ornament-soft`, and aliases `--desk-gold: var(--desk-ornament)` / `--desk-gold-bright: var(--desk-ornament-bright)` / `--desk-gold-soft: var(--desk-ornament-soft)` so any remaining `var(--desk-gold)` token renders cohesively across all 4 skins.
4. **Never target `[role="dialog"]` globally**: Portaled modals (`CommandPalette`, `FieldManualModal`) opt into faction framing strictly via `.faction-framed` (which works outside `.desk-shell` without colliding with `AppLockOverlay`, `McpApprovalHost`, or Radix popovers).

### 4.1 Adeptus Custodes Polish (`data-paint="custodes"`)
- **Host Selector Compatibility**: Keep comma-separated selectors preserving `html[data-paint="custodes"][data-host="..."]` alongside `html[data-paint="custodes"][data-subfaction="..."]` (and matching `html.dark` variants) so `src/seam.test.ts` and legacy `[data-host]` hooks continue passing without breakage.
- **Light-mode `--desk-gold` / `--desk-ornament` WCAG AA fix**: Base/Shadowkeepers `#7a5410` (6.12/5.36), Aquilan Shield `#7c5b19` (5.92/5.26), Solar Watch `#805b11` (6.03/5.45), Dread Host `#7c510f` (6.25/5.53). Keep `#c29534` / `#c78b24` in `--desk-ornament-bright` for borders/ornaments only.
- **Muted ink tuning**: Dark `--desk-ink-soft: #d2c09e`; Light `--desk-ink-soft: #4a3b24`.
- **32:9 G9 Backdrop Scrims**: Raise mid-stops to `0.78` (Light) and `0.72` (Dark; `0.70` Dread Host Dark); bump `.faction-framed` / `.custodes-framed` `color-mix` opacity to `95%` (Light) / `94%` (Dark).
- **Kanban Card Selector Fix**: Change `[data-card-id]` to `[data-card], [data-card-id]` so board cards receive Auramite hairline borders, 3-stop metallic top-edge sheen (`#e9c278` → `#ceae65` → `#b89342`), and gold hover lift.
- **Phase 10–13 Surfaces**: Style `DeskStatusBar` (double-hairline top rail, themed zoom pill, active widget bottom tick, `0.9` shortcut hint opacity), `CommandPalette` (`.faction-framed` + `FactionCorners` + `<FactionSeal>`), `FieldManualModal` (`.faction-framed` + `FactionCorners` + `faction-masthead` + cloth active chapter tab), `FocusRoom` Audio Deck (themed active ambient tiles + progress gradient), `ConclaveCouncil` (`.faction-framed` + `FactionCorners` on Seat Config & Verdict + `FactionDivider`), and `Calendar` timed blocks (3px left cloth/ornament stripe + crimson current-time line).

### 4.2 Necrons (`data-paint="necrons"`) — *Tomb World Obsidian & Gauss / Sun-Bleached Necrodermis*
- **Base Dark (`szarekhan` default)**: `bg #070b0a`, `surface #0e1513`, `surface-2 #15201c`, `ink #e6f5ee`, `ink-soft #8cb3a2`, `accent #2be680`, `accent-ink #05140c`, `ornament #c9a86b`, `cloth #114d33`, `cloth-ink #dcffec`, `cloth-border #2be680`, `radius 0px`.
- **Base Light (`szarekhan` default)**: `bg #e7edea`, `surface #f4f7f5`, `surface-2 #d8e2dd`, `ink #0b1612`, `ink-soft #365046`, `accent #0d6b42`, `accent-ink #f4fbf7`, `ornament #6b5a3e`, `cloth #0b5c39`, `cloth-ink #f0fdf6`, `cloth-border #2be680`, `radius 0px`.
- **4 Dynasties (`data-subfaction`, WCAG AA verified in Light & Dark)**:
  - `szarekhan` *(swatch `#c9a86b`)*: Inherits base Dark/Light tokens above.
  - `sautekh` *(swatch `#b1b5b8`)*: Light `bg #e8ecef, surface #f5f7f9, surface-2 #d9e0e5, ink #0c1418, ink-soft #3a4d57, accent #0c6b3a, accent-ink #f4fbf7, ornament #475659, cloth #1e3a34, cloth-ink #e6fff2, cloth-border #39e673`; Dark `bg #080b0d, surface #10161a, surface-2 #182126, ink #e8f0f4, ink-soft #93a8b3, accent #39e673, accent-ink #05140b, ornament #b1b5b8, cloth #163b2c, cloth-ink #d9ffea, cloth-border #39e673`.
  - `novokh` *(swatch `#8f1822`)*: Light `bg #efeae9, surface #f9f6f5, surface-2 #e2d8d6, ink #170c0d, ink-soft #593b3e, accent #8f1822, accent-ink #fff6f6, ornament #5e4a47, cloth #7a141d, cloth-ink #fff5f5, cloth-border #f25560`; Dark `bg #0c0708, surface #160e10, surface-2 #221518, ink #f5e8e9, ink-soft #bd989c, accent #f25560, accent-ink #170507, ornament #b59a95, cloth #6e131b, cloth-ink #ffebed, cloth-border #f25560`.
  - `nephrekh` *(swatch `#e3b53c`)*: Light `bg #f0ece2, surface #faf7f0, surface-2 #e3dccb, ink #171308, ink-soft #574b30, accent #855a0a, accent-ink #fffcf5, ornament #7a5e22, cloth #6e4908, cloth-ink #fffaf0, cloth-border #f0b429`; Dark `bg #0c0a06, surface #16120b, surface-2 #221c11, ink #f7f0df, ink-soft #c2b08a, accent #f0b429, accent-ink #140e04, ornament #e3b53c, cloth #573b08, cloth-ink #fff5d6, cloth-border #f0b429`.
- **Distinct Geometry & Motion**: `0px` radius + 45° chamfered pseudo-element frames (preserving unclipped `:focus-visible`), 45° circuit-trace corner SVGs, Triarch Ankh cartouche divider, vertical glowing Gauss-conduit chevron sidebar bar, hexagonal engram seals, pure-CSS obsidian circuit-grid texture (`<= 4%` opacity), local monospace/geometric display typography (`"IBM Plex Mono", "IBM Plex Sans", ui-monospace, system-ui, sans-serif`, uppercase `0.16em`), and `90ms cubic-bezier(0.16, 1, 0.3, 1)` snap transitions + gentle `3.6s` conduit pulse (disabled under `prefers-reduced-motion`).
- **Backdrops**: `src/assets/themes/necrons-tomb-dark.webp` and `necrons-tomb-light.webp`.

### 4.3 Adeptus Sororitas (`data-paint="sororitas"`) — *Cathedrum Obsidian & Stained Rose / Sanctum Alabaster*
- **Base Dark (`martyred-lady` default)**: `bg #110e10`, `surface #1a1518`, `surface-2 #251e22`, `ink #f6efea`, `ink-soft #c2b0b6`, `accent #e56374`, `accent-ink #16090c`, `ornament #ceae65`, `cloth #991115`, `cloth-ink #fdf9f6`, `cloth-border #ceae65`, `radius 5px`, `radius-frame 6px 6px 2px 2px`.
- **Base Light (`martyred-lady` default)**: `bg #f5f0ec`, `surface #fdfbf9`, `surface-2 #eae2dc`, `ink #1c1618`, `ink-soft #59494f`, `accent #991115`, `accent-ink #fdf9f6`, `ornament #8a651b`, `cloth #991115`, `cloth-ink #fdf9f6`, `cloth-border #b88b2e`, `radius 5px`, `radius-frame 6px 6px 2px 2px`.
- **4 Orders Militant (`data-subfaction`, WCAG AA verified in Light & Dark)**:
  - `martyred-lady` *(swatch `#991115`)*: Inherits base Dark/Light tokens above.
  - `bloody-rose` *(swatch `#a6161d`)*: Light `bg #f6ecea, surface #fffaf9, surface-2 #ece0dd, ink #1c1314, ink-soft #5c4548, accent #a6161d, accent-ink #fffaf7, ornament #8a651b, cloth #a6161d, cloth-ink #fffaf7, cloth-border #c49a3f`; Dark `bg #150b0d, surface #211114, surface-2 #2d181c, ink #f8efed, ink-soft #cbb3b7, accent #f06e77, accent-ink #1a080a, ornament #e3be68, cloth #a6161d, cloth-ink #fffaf7, cloth-border #e3be68`.
  - `sacred-rose` *(swatch `#e8e4df`)*: Light `bg #f2f1f3, surface #fcfbfc, surface-2 #e5e3e8, ink #19171c, ink-soft #524d59, accent #8f182e, accent-ink #fcfbfc, ornament #6a5724, cloth #e8e4df, cloth-ink #1b1719, cloth-border #6f7a82`; Dark `bg #121216, surface #1b1b21, surface-2 #25252d, ink #f4f3f6, ink-soft #b8b5c2, accent #e07086, accent-ink #17090d, ornament #d6c598, cloth #ebe7e2, cloth-ink #1b1719, cloth-border #9aa6ae`.
  - `valorous-heart` *(swatch `#5c1f2e`)*: Light `bg #eeecee, surface #f9f8f9, surface-2 #e0dce0, ink #1a161a, ink-soft #544b54, accent #7a2335, accent-ink #fbf8f9, ornament #6f5928, cloth #5c1f2e, cloth-ink #fbf5f6, cloth-border #8a9299`; Dark `bg #131215, surface #1c1a1f, surface-2 #26232a, ink #f3eff3, ink-soft #bab3bf, accent #d67589, accent-ink #170a0d, ornament #cdb888, cloth #6e2234, cloth-ink #fbf5f6, cloth-border #a6afb6`.
- **Distinct Geometry & Typography**: Single-length `--desk-radius: 5px` + asymmetric `--desk-radius-frame: 6px 6px 2px 2px` on `.faction-framed` / cards, Leadbelcher stained-glass came borders + subtle top rose-light radial wash, diagonal 22×22 Fleur-de-Lis corner SVGs, 8-petal Rose-Window & Inquisitorial-I divider, vertical stained-glass lancet active sidebar marker with glowing diamond rose-pip, pointed reliquary priority seals, pure-CSS diamond-quarry lattice texture (`<= 4%` opacity), and bundled `Cormorant Garamond` small-caps headings.
- **Backdrops**: `src/assets/themes/sororitas-cathedrum-dark.webp` and `sororitas-cathedrum-light.webp`.

### 4.4 Dark Angels (`data-paint="dark-angels"`) — *The Rock Caliban Pine & Bone / Deathwing Vellum*
- **Base Dark (`greenwing` default)**: `bg #09100c`, `surface #101a14`, `surface-2 #17251d`, `ink #ebe3d2`, `ink-soft #b3baa8`, `accent #4aa66a`, `accent-ink #07140b`, `ornament #d6cab0`, `cloth #00401e`, `cloth-ink #f2ead8`, `cloth-border #cfc1a3`, `radius 2px`.
- **Base Light (`greenwing` default)**: `bg #ebe4d4`, `surface #f6f1e5`, `surface-2 #e0d7c3`, `ink #131c16`, `ink-soft #425246`, `accent #00401e`, `accent-ink #f6f1e5`, `ornament #5c4d32`, `cloth #00401e`, `cloth-ink #f2ead8`, `cloth-border #8c1419`, `radius 2px`.
- **4 Wings (`data-subfaction`, WCAG AA verified in Light & Dark)**:
  - `greenwing` *(swatch `#00401e`)*: Inherits base Dark/Light tokens above.
  - `deathwing` *(swatch `#d9ccb0`)*: Light `bg #f0eadb, surface #f8f4e8, surface-2 #e4dcc8, ink #17140e, ink-soft #4d4536, accent #8c1419, accent-ink #faf5ea, ornament #5c4d32, cloth #d9ccb0, cloth-ink #17140e, cloth-border #8c1419`; Dark `bg #0f0d0a, surface #15130f, surface-2 #201c16, ink #efe6d4, ink-soft #bfb5a0, accent #dfd2b5, accent-ink #15120c, ornament #dfd2b5, cloth #d9ccb0, cloth-ink #17140e, cloth-border #8c1419`.
  - `ravenwing` *(swatch `#231f20`)*: Light `bg #e7eaed, surface #f4f6f7, surface-2 #dae0e5, ink #111518, ink-soft #434d55, accent #252b31, accent-ink #f5f7f8, ornament #47525c, cloth #1b1d20, cloth-ink #eceef0, cloth-border #9aa5ae`; Dark `bg #0b0c0e, surface #131518, surface-2 #1c2025, ink #eceff2, ink-soft #adb6bf, accent #b4c0ca, accent-ink #0c0f12, ornament #b4c0ca, cloth #1b1d20, cloth-ink #eceef0, cloth-border #9aa5ae`.
  - `inner-circle` *(swatch `#132920`)*: Light `bg #e8e3d6, surface #f5f0e4, surface-2 #ded7c5, ink #121a15, ink-soft #435047, accent #163829, accent-ink #f6efe0, ornament #5e4b25, cloth #132920, cloth-ink #f0e5cc, cloth-border #b89148`; Dark `bg #080f0c, surface #0f1713, surface-2 #18231d, ink #efe7d6, ink-soft #b7beae, accent #cfa658, accent-ink #0d120e, ornament #cfa658, cloth #132920, cloth-ink #f0e5cc, cloth-border #b89148`.
- **Distinct Geometry & Typography**: `2px` carved ashlar stonework recesses (Dark) / double-ruled manuscript ink rules (Light), orthogonal crenellated battlement corner SVGs, Winged Sword & Hexagrammaton divider, forward-pointing hooded tabard active sidebar banner, octagonal Hexagrammaton crimson wax-oath seals (`#8c1419` / `#f7f1e3`), pure-CSS granite/laid-vellum texture (`<= 3%` opacity), and bundled `Cormorant Garamond` bold small-caps headings.
- **Backdrops**: `src/assets/themes/dark-angels-rock-dark.webp` and `dark-angels-rock-light.webp`.

### 4.5 Custom Faction Controls (`#73`), Card Bookmarks (`#71`), Watermarks (`#82`) & Epigraphs (`#97`)
- **Custom Controls (`#73`)**: Under `html[data-faction-skin="true"]`, style native checkboxes (`accent-color: var(--desk-accent)`), range sliders (`accent-color: var(--desk-ornament)`), toggle switches, and progress bars (`linear-gradient` using `--desk-ornament` / `--desk-accent`), plus `2px solid var(--desk-ornament-bright)` `:focus-visible` inlays.
- **Card Bookmarks (`#71`)**: Add `relative` to `<li data-card={card.id}>` in `src/boards/BoardsRoom.tsx:2671`. Render `<FactionBookmark paint={paint} priority={card.priority} pinned={pinned} />` (`pointer-events-none`, `aria-hidden="true"`) **clear of `<PriorityEntry>`** (as a compact `14px`-wide heraldic ribbon/glyph anchored at the bottom-right corner of the card for `priority !== null && priority <= 9`, or alongside the pinned badge on Focus/Home pinned cards where `pinned` is known — never colliding with top-right `<PriorityEntry>` or card titles).
- **Per-Room Watermarks (`#82`)**: Mount `<FactionWatermark paint={paint} roomId={roomId} />` (`opacity-[0.04]` Light / `opacity-[0.05]` Dark, `pointer-events-none`, `aria-hidden="true"`, pure inline SVG) in the top-right corner of the Home masthead (`Home.tsx`), Focus studio header (`FocusRoom.tsx`), empty Boards/Library/Lyceum states, and `ThemesRoom` header — never behind dense prose.
- **Daily Faction Epigraph (`#97`)**: `<FactionEpigraph paint={paint} />` renders inside `src/Home.tsx`'s masthead when `hasFactionSkin(paint) && showEpigraph`, with a 1-click toggle in `ThemesRoom.tsx`.

---

## 5. Shakedown Fixes & App-Wide UI/UX Polish

### 5.1 `#206` — Settings Sidebar Reorder & `PreferencesSection` Overhaul
- `src/settings/settingsModel.ts`: Reorder `SETTINGS_NAV_GROUPS` to:
  - `General`: `Account & Security` (`account`), `Preferences` (`preferences`)
  - `Integrations`: `Hermes Homelab` (`hermes`), `Desk MCP` (`mcp`)
  - `System`: `Updates & Rollback` (`updates`), `Diagnostics & Issues` (`diagnostics`)
  - **Change** `readSettingsSection` fallback default from `"preferences"` to `"account"` (matching top-of-nav, preserving all `?section=...` deep-links) and update `src/settings/settingsModel.test.ts`.
- `src/settings/PreferencesSection.tsx`: Group controls into uniform `rounded-[var(--desk-radius)] border border-border bg-card p-4 space-y-4` cards while preserving all `role="radiogroup"` / `role="radio"` / `aria-checked` semantics:
  - **Display & Layout**: Interface Zoom, Workspace Width (`Standard` / `Ultrawide Studio`), Text Size, Reading Measure, Compact Status Bar.
  - **Time & Date**: Date Format (`<select>` styled with `rounded-[var(--desk-radius)] border border-border bg-background px-2.5 py-1.5 text-xs text-foreground`), Military Time.
  - **Audio & Voice**: Ambient Audio Loops folder button, Dictation & Voice companion card.
  - Replace `.shell-settings-choices` with themed segmented pills (`border-primary bg-accent text-accent-foreground font-medium` vs `border-border bg-background text-muted-foreground hover:bg-accent/50`).

### 5.2 `#208` — Focus Audio Deck Box, Smooth Debounced Volume Slider & Friendly PipeWire Picker
- `src/FocusRoom.tsx`: Wrap Ambient Mixer in matching `rounded border border-border/70 bg-background/60 p-2.5 space-y-2.5 text-xs`.
- `src/focus/SystemVolumeSlider.tsx` *(new)*: Shared slider used by both `FocusRoom.tsx` and `src/components/status-bar/MediaWidget.tsx`:
  - Holds local `draftPct: number | null` and `draggingRef`, suppressing external `systemVolume.volume` sync while dragging.
  - Releases `draggingRef` reliably via `setPointerCapture` + React `onPointerUp`/`onLostPointerCapture` (or removes any active `window` `pointerup`/`pointercancel` listeners in `useEffect` unmount cleanup alongside `clearTimeout`, resetting `draggingRef.current = false` without flushing IPC on unmount).
  - Debounces `setSystemVolume` (~80ms trailing), flushes immediately on pointer-up / keyboard commit, clamps value to finite `[0, 1]`, and **clears any pending timer in `useEffect` unmount cleanup** (never firing IPC after unmount or AppLock).
- `src/focus/mediaStatus.tsx`: Add a monotonic `volumeSeqRef` incremented inside shared `runWithSinkFallback` for **all three** operations (`refreshSystemVolume`, `setSystemVolume`, `toggleSystemMute`), dropping any primary or `@DEFAULT_AUDIO_SINK@` fallback result when `seq !== volumeSeqRef.current`.
- `src/focus/AudioDevicePicker.tsx` + pure `formatAudioDeviceLabel(raw: string): string`: Strip PipeWire boilerplate suffixes (`Analog Stereo`, `Digital Stereo (IEC958)`, `Pro Audio`, `Multichannel`, `Easy Effects Sink` → `EasyEffects`) with linear-time patterns, falling back to `raw.trim()` if stripping yields `""`. Preserve exact raw `device.name` as `<option value>` and `title`. Upgrade Output `<select>` to `text-xs py-1.5` and render Input Sources as a clean, read-only `<select disabled aria-label="PipeWire input sources (read-only)">` listing active default source first (no fake setter since input-source switching IPC is out of scope).

### 5.3 `#210` — `Ctrl+K` Command Palette Calendar Auto-Detect
- `src/desk/quickCapture.ts`: Export `detectNaturalCalendarIntent(rawInput: string, now?: Date): ParsedQuickCapture | null` — returns `null` if `trimmed.length === 0 || trimmed.length > 500 || trimmed.startsWith(">") || trimmed.startsWith("+")`; otherwise runs `parseQuickCapture(trimmed, now)` and returns the parsed object iff `(parsed.date !== null || parsed.time !== null || /^cal:\s*/i.test(trimmed))` and `parsed.title.length > 0`.
- `src/components/CommandPalette.tsx`:
  - Portal overlay to `document.body` via `createPortal` (guarded by `typeof document !== "undefined"`) with `max-h-[85vh]` and `.faction-framed` + `<FactionCorners paint={paint} />` (Architecture Invariant #4).
  - Refactor `submitCalendarEventCapture(parsed: ParsedQuickCapture)` to accept `parsed` explicitly (never closing over `+`-only `parsedCapture`) and create `"note"` consistently with `executeQuickCapture` (preserving undo + `/calendar?date=${day}` jump).
  - When `!isCaptureMode && !isActionMode` and `detectNaturalCalendarIntent(trimmed)` matches:
    - Prepend **`Add Calendar Event: "<title>"`** (`Schedule on <date> [at <time>]`) at index `0` when fuzzy search has no high-score match OR when an explicit `cal:` prefix / time token is present.
    - Otherwise (e.g., searching `"Sun Tzu"` matching a book/note), place it *after* the top matching items so `Enter` never hijacks real library/note hits.
  - Update empty-state and footer hints to mention natural-date calendar capture alongside `+` quick-capture.

### 5.4 `#207` — EPUB 2-Page Spread Zoom Fix
- `src/library/LocalBookViewer.tsx`:
  - Expose `resize(width: number, height: number): void` (required numeric params matching `epubjs` `Rendition.resize`) on `renditionRef`.
  - Pass `minSpreadWidth: 0` in `book.renderTo(...)` so `spread: "always"` never falls back unpredictably under App Zoom.
  - Read `appZoom` from `useRoomUiState()`, attach a `ResizeObserver` on `hostRef.current` (debounced via `requestAnimationFrame`), and enforce 4 mandatory safety guards:
    1. Measure `w = Math.floor(container.clientWidth)`, `h = Math.floor(container.clientHeight)` and bail out when `w < 64 || h < 64` (never call `resize(0, 0)` on hidden/collapsed mounts).
    2. Compute `evenW = twoPageSpread ? w - (w % 2) : w`, compare against `lastSizeRef.current` (`{ w: evenW, h, spread: twoPageSpread }`), skip redundant `r.resize()` calls when unchanged, and reset `lastSizeRef.current = null` inside the `[bytes]` book-load effect / cleanup.
    3. Cancel any pending `requestAnimationFrame` and disconnect `ResizeObserver` on effect cleanup, and verify `renditionRef.current === r` before mutating.
    4. Only re-anchor via `r.display(lastCfiRef.current)` when `spread` toggled (never on every resize frame, preventing `relocated` spam and StrictMode `book.destroy()` races).
  - Apply `pageMargin` on the outer wrapper around `hostRef` instead of overriding `padding-left`/`padding-right` on `epubjs`'s internal multi-column `body`.

### 5.5 Forgejo `#91` — Phase 13 Review Follow-Ups
1. `src/lyceum/lyceumModel.ts` + `src/lyceum/LyceumInspectorRail.tsx`: Add pure `findNextNonDescendantHeadingIndex(headings, index)` so clicking `↓` on a parent heading moves the entire section past its children to the next sibling/higher heading (and disables `↓` when none exists).
2. `src/desk/previewAdapter.ts`: Normalize `durationMinutes ?? null` in `updateCalendarEvent` so `undefined` clears `duration_minutes` identically to `tauriAdapter.ts`.
3. `src/library/LocalBookViewer.tsx`: Add `outlineLoading` state to PDF Outline drawer (set `true` before `loadOutline()`, `false` in `finally` guarded by `!cancelled`, showing `"Loading table of contents…"` while loading).
4. `src/focus/mediaStatus.tsx`: Deduplicate stale-sink retry across `refreshSystemVolume`, `setSystemVolume`, and `toggleSystemMute` via shared `runWithSinkFallback` (also hosting `volumeSeqRef`).

### 5.6 Bonus UI/UX Polish
- `src/ThemesRoom.tsx`: Render a live **Faction Preview Card** at the top of the Warhammer 40K Faction Paints section showing live `FactionFrame` + `FactionCorners`, `FactionCrest`, `FactionDivider`, active sidebar bookmark sample, and `FactionSeal` when a flagship skin is active (or a clean compact callout inviting the user to select any `Full Skin` faction when a Quiet or palette-only paint is active), plus `Full Skin` badges on manifested factions and the `#97` Daily Epigraph toggle.
- `src/shell.css`: Replace hardcoded `#3a4fd1` and `#e2664b` declarations (`:365, 419, 442, 465-466`) with `var(--primary)` and `var(--destructive)`.

---

## 6. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

- **Zero external network requests**: `Cinzel` and `Cormorant Garamond` are statically bundled in `src/assets/fonts/`; `IBM Plex Sans` and `IBM Plex Mono` use local system font stacks with `system-ui`/`ui-monospace` fallbacks. All inline SVGs, pure-CSS surface textures, and EXIF/XMP-stripped `.webp` backdrops are local assets — zero CDN fetches or remote URLs.
- **Prototype-safe `localStorage` parsing**: `desk-subfactions` copies only allowlisted `(factionId, subFactionId)` entries from `FACTION_SKIN_MANIFESTS` into a fresh `Map` / `Object.create(null)`, rejecting arrays and non-plain objects; `setSubFaction` validates against the active manifest; `desk-faction-epigraph` parses strictly (`raw === "false" ? false : true`).
- **No XSS / HTML injection**: All faction ornaments, bookmarks, watermarks, epigraphs, and live previews render exclusively via typed React JSX + static SVG paths — zero `dangerouslySetInnerHTML`, zero dynamic `url(...)` from user input.
- **AppLock & Overlay Safety**: Portaled `CommandPalette` remains inside `Shell` (unmounted on lock) with `DismissStackProvider` (`occludesWebview: true`); faction framing targets `.faction-framed` strictly and never touches `AppLockOverlay`; `SystemVolumeSlider` cancels debounce timers on unmount.

---

## 7. Verification & Acceptance Criteria

1. **Automated Contrast & Unit Tests (`bun test`)**:
   - `src/themeContrast.test.ts`: Parses comma-separated selectors and merges base faction tokens with sub-faction override tokens to assert WCAG AA (`>= 4.5:1`) for **all 4 flagship factions × 4 sub-factions × Light & Dark (32 combos)** across `ink/bg`, `ink/surface`, `inkSoft/surface`, `inkSoft/surface-2`, `accentInk/accent`, `clothInk/cloth`, and `--desk-ornament` / `--desk-gold` on `surface` & `bg`.
   - `src/faction/factionSeam.test.ts` & `src/seam.test.ts`: Tests manifest lookup, per-faction sub-faction persistence + legacy `desk-host` migration, prototype-pollution & invalid-id resilience, daily epigraph determinism/fallback, Custodes `"custodes-seal"` compatibility, Quiet-paint null/no-op behavior, and `src/seam.test.ts` updated with `"sororitas"` + `"dark-angels"` in `otherPaints` (keeping `<Spear>`/`<Eagle>` Custodes-specific or updating lines 117–120 accordingly).
   - Unit tests for `detectNaturalCalendarIntent` (including `+`/`>`/`>500` exclusion and `"Sun Tzu"` non-hijack), `formatAudioDeviceLabel` (including empty-after-strip fallback), `findNextNonDescendantHeadingIndex`, `previewAdapter` `updateCalendarEvent` `undefined` parity, `readSettingsSection` `"account"` default, and `SystemVolumeSlider` drag-suppression / unmount-cleanup behavior.
2. **Build & Typecheck**: `bun run build` and `./node_modules/typescript/bin/tsc --noEmit` pass with 0 errors and 0 warnings.
3. **Asset Check**: All 6 new `.webp` backdrops exist under `src/assets/themes/`, are valid metadata-stripped WebP files `<= 120 KB` each, and are referenced statically from `src/styles/globals.css`.
4. **Security & Standards**: Single-pass two-axis `code-review` (Standards + Spec Drift) with 0 hard failures + `node scripts/pre-push-leak-check.mjs --full-tree --check-identity` exits `0` (`0 findings`).
