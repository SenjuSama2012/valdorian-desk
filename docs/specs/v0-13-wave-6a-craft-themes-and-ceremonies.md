# Wave 6A Spec — First Principles Craft Overhaul: 4-Axis OKLCH Themes, Raster-First `<DeskFrame>` & Assets, 13 Remaining Factions, Column Accents & Ceremonies

- **Target Branch:** `feat/v0-13-wave-6a-craft-themes-and-ceremonies`
- **ADR:** [ADR-0018](../adr/0018-four-axis-oklch-themes-raster-assets-and-ceremonies.md)
- **Art Direction Contract:** [DESIGN.md](../../DESIGN.md)
- **V-Desk Cards Covered:** `#307` (Opening, Closing & Lock Ceremonies + subtle motion), `#136` (Lyceum Lined-Paper & Parchment Surface Textures), `#29` (Remaining First Founding Loyalist Space Marine Factions), `#308` (Remaining Chaos Space Marine / Traitor Legions), `#10` (Board Per-Column Accent Colors in Light & Dark Mode)
- **Explicit Non-Goals (Deferred to Wave 6B / Later):**
  - Pure-Rust 3-channel audio engine (`crates/desk-audio`), WSOLA pitch-preserved audiobooks, opt-in Writing/Faction Foley (`#83`), retiring `desk-audio://`, CSP `media-src 'none'` -> **Wave 6B**.
  - Shareable user-importable `.desk-theme.json` custom theme packs -> **Deferred**.
  - Changing `valdorian-sync` server code or envelope validation -> **Zero server changes** (opaque envelope invariant).
  - Exposing `set_column_accent` as a Desk MCP mutation tool or adding accents to `board_templates` -> **Out of scope** (`BoardColumn.accent` appears read-only inside existing MCP board responses only).
  - Bumping `package.json` / `tauri.conf.json` version (`0.12.1`) -> **Out of scope** for Wave 6A (append plain-language updates under `NIGHTLY_IN_PROGRESS` in `src/settings/releaseHighlights.ts`).

---

## 1. Architecture Overview & Settled Decisions

Wave 6A ports the proven visual-craft foundation of `first-principles-app` into Valdorian Desk while keeping the fresh-install experience 100% **user-agnostic** for public GitHub users (`Modern Minimalism / Neutral / Command Studio / Minimal Frame / Phase: off / Patina: auto -> 0`):

### 1.1 Root Provider Lifting & 4-Axis OKLCH Appearance Engine (`src/main.tsx`, `src/App.tsx`, `src/look.tsx`, `src/styles/coats/`)
- **Provider Lift (fixes `useLook()` and occlusion across boot states):**
  - Lift `<LookProvider>` out of `src/Shell.tsx` and unify the three separate `<DismissStackProvider>` mounts (`src/App.tsx:372, 380, 401`) into a single `<LookProvider>` + `<DismissStackProvider>` pair wrapping `<DeskBootstrap />` inside `src/main.tsx` (so `DeskBootstrap` loading/error, plus `App` `loading`, `error`, `locked`, `onboarding`, and `ready` all share live `<html>` theme attributes, bundled fonts, `Esc` stack priority, and docked-webview occlusion). Move the `document.documentElement.dataset.factionMotion` sync effect out of `src/Shell.tsx:169,419-425` into `LookProvider` (or `App.tsx`) alongside `RoomUiState.ceremonies`.
  - **Pre-unlock `get_linux_graphics_mode` exemption (`src-tauri/src/commands/system.rs:1577-1582`):** Explicitly remove `app_lock.require_unlocked()?;` from `get_linux_graphics_mode` **only** (leaving `set_linux_graphics_mode` strictly locked; documented narrow non-workspace-data boot exemption alongside `tray::quit_app` at `src-tauri/src/tray.rs:634`, returning only sanitized flags in `LinuxGraphicsModeStatusDto`). Expose the resolved `perfCompat: boolean` in React state (or `MutationObserver`) in `App.tsx`/`LookProvider` so `CeremonyOverlay` and `CoatPatinaOverlay` react immediately when `getLinuxGraphicsMode()` resolves on `loading`/`locked`. Also update `index.html:25` pre-hydration paint allowlist to cover all 12 Modern + 27 Faction paints so new factions never flash to `neutral` before mount.
- **Device-Local Appearance Controls (`src/look.tsx` + `src/desk/roomUiState.ts`):**
  - `desk-phase`: `"off" | "auto" | "morning" | "afternoon" | "dusk" | "nocturnal"` (default `"off"`). In `"auto"`, a single 60-second local-clock `setInterval` **plus** `visibilitychange` and `window.focus` listeners resolve local hour (`05:00–11:59` -> `morning`, `12:00–16:59` -> `afternoon`, `17:00–20:59` -> `dusk`, `21:00–04:59` -> `nocturnal`) and write `data-phase` on `document.documentElement` (removed when `"off"`). Only updates React state when the bucket actually changes; cleans up cleanly under `React.StrictMode`.
  - `desk-frame-mode`: `"auto" | "heirloom" | "minimal"` (default `"auto"`). `"auto"` resolves to `"heirloom"` on Warhammer 40K faction paints and `"minimal"` on Modern Minimalism paints. Written as resolved `data-frame-mode="minimal"|"heirloom"` on `<html>`.
  - `desk-patina`: `"auto" | "0" | "1" | "2" | "3" | "4" | "5"` (default `"auto"`). `"auto"` resolves to `2` when `resolvedFrameMode === "heirloom"` and `0` when `"minimal"`; explicit `"0".."5"` overrides (always clamped visually to `0` when `resolvedFrameMode === "minimal"` or `data-perf="compat"`). Written as resolved `data-patina="<0..5>"` on `<html>`. Modern Minimalism in opt-in Heirloom mode defaults to `patinaMaterial: "wood"` and `frameId: "heirloom-walnut"`.
  - `RoomUiState.ceremonies`: `boolean` (default `true`, stored inside `src/desk/roomUiState.ts` alongside existing `factionMotion: boolean` — **no** separate `desk-ceremonies` key). `factionMotion === false` suppresses decorative faction hover/motion effects; `ceremonies === false` disables Boot/Lock/Close Ceremonies; `prefers-reduced-motion: reduce` or `data-perf="compat"` always forces `0ms` bypass regardless of toggle.
  - `isLivePaint(id)`: derive from `quietPaintIds` + `FACTION_SKIN_MANIFESTS` instead of duplicating a hardcoded 27-way `switch`. Leave unused `PaletteId` untouched (YAGNI).
- **Concrete `data-phase` OKLCH Tint Deltas (applied via subtle CSS overlay / token tint without breaking WCAG AA `>= 4.5:1`):**
  - `morning`: `--desk-phase-tint: oklch(0.88 0.045 85); --desk-phase-opacity: 0.04;`
  - `afternoon`: `--desk-phase-tint: oklch(0.92 0.025 90); --desk-phase-opacity: 0.02;`
  - `dusk`: `--desk-phase-tint: oklch(0.72 0.065 45); --desk-phase-opacity: 0.05;`
  - `nocturnal`: `--desk-phase-tint: oklch(0.28 0.045 265); --desk-phase-opacity: 0.07;`
  - Applied cleanly in `globals.css` (and tested in `src/themeContrast.test.ts` as composited worst-case overlay checks over `bg`/`surface` so ink stays `>= 4.5:1`).
- **Modular Stylesheet Split (replaces 5,714-line `globals.css` monolith in Slice 1):**
  - `src/styles/globals.css` (Tailwind v4 imports, `@fontsource` + local `@font-face`, base `:root`/`.dark` OKLCH tokens, `.theme-preview-scope`, `data-skin`, `data-phase` tint deltas, `--col-accent-*` column tokens, ceremony keyframes, `data-faction-motion="off"`, `data-perf="compat"` including `border-image`/patina/ceremony suppression, and `prefers-reduced-motion`).
  - `src/styles/coats/modern.css` (12 Modern Minimalism OKLCH palettes, Light + Dark + `.theme-preview-scope`).
  - `src/styles/coats/factions-imperium.css` (Custodes + legacy `[data-host]` parity, Sisters of Silence, Sororitas, Mechanicus).
  - `src/styles/coats/factions-loyalist.css` (9 First Founding Loyalist Chapters + Black Templars = 10 packs).
  - `src/styles/coats/factions-chaos.css` (9 Traitor Legions + Dark Mechanicum = 10 packs).
  - `src/styles/coats/factions-xenos.css` (Necrons, Aeldari, Drukhari = 3 packs).
  - `src/styles/coats/faction-metamorphosis.css` (shared flagship layout/chrome rules placed **after** `data-skin` so `(0,2,1)` faction selectors never get clobbered).
  - Rewrite moved backdrop CSS URLs from `url("../assets/themes/...")` to `url("../../assets/themes/...")`.
  - **Test update in Slice 1 (not Slice 3):** Update `src/seam.test.ts` to concatenate `src/styles/globals.css` + all `src/styles/coats/*.css` files so Slice 1 passes `bun test` immediately.
- **Offline Bundled Fonts (`package.json` & `docs/TYPESCRIPT.md`):**
  - Install `@fontsource/newsreader`, `@fontsource/ibm-plex-sans`, and `@fontsource/ibm-plex-mono` (exact versions locked via `bun install`; SIL OFL; zero external font URLs). Import `400/500/600` weights in `src/main.tsx`. Document the three packages in `docs/TYPESCRIPT.md`.
  - Update `atelier` `--desk-font-display` token to `"Newsreader", "IBM Plex Serif", Georgia, serif`, and bind `--font-sans` / `--font-mono` in `src/styles/globals.css` (`:root` / `@theme inline`) to `"IBM Plex Sans"` / `"IBM Plex Mono"` so `DeskBootstrap` and `AppLockOverlay` use bundled offline fonts before `.desk-shell` mounts.

### 1.2 Raster-First Gemini Asset Pipeline, `manifest.json`, `<DeskFrame>` & Lyceum Paper Surfaces (`#136`)
- Note: `image-generator` is an author/build-time generation tool only (zero runtime dependency).
- **Two Cleanly Defined Asset Roots (preserving all 28 existing backdrop files with zero churn):**
  - `src/assets/themes/*.webp` (**54 painterly backdrops** — keeping the **28 existing** `<faction>-<place>-{light,dark}.webp` files verbatim + adding **26 new** `<faction-id>-{light,dark}.webp` files), referenced via CSS `url("../../assets/themes/...")` (Vite hashes them into `dist/assets/`).
  - `public/assets/{frames,surfaces,patina,crests,props}/*.webp` (**51 new generated craft assets**), copied verbatim by Vite into `dist/assets/{frames,surfaces,patina,crests,props}/`.
  - **Total budget:** `<= 12 MiB` (`12_582_912` bytes) combined across `public/assets/` and `src/assets/themes/` (excluding `.woff2` font files in `src/assets/fonts/` and `node_modules/@fontsource/*`).
- **Exact `src/assets/manifest.json` Schema & `src/lib/assetManifest.ts` Accessors:**
  ```ts
  export interface VisualAssetEntry {
    readonly path: string;     // relative to public/assets/ (e.g. "crests/custodes.webp")
    readonly width: number;
    readonly height: number;
    readonly bytes: number;
    readonly license: string;  // "CC0-1.0" or "Project-Generated"
  }
  export interface FrameAssetEntry extends VisualAssetEntry {
    readonly sliceInsetPx: number;
  }
  export interface BackdropAssetEntry {
    readonly path: string;     // relative to src/assets/themes/ (e.g. "custodes-palace-light.webp")
    readonly bytes: number;
    readonly width: number;
    readonly height: number;
  }
  export interface AssetManifest {
    readonly schemaVersion: 1;
    readonly maxTotalAssetBytes: 12582912;
    readonly frames: Readonly<Record<string, FrameAssetEntry>>;
    readonly surfaces: Readonly<Record<string, VisualAssetEntry>>;
    readonly patina: Readonly<Record<string, VisualAssetEntry>>;
    readonly crests: Readonly<Record<string, VisualAssetEntry>>;
    readonly props: Readonly<Record<string, VisualAssetEntry>>;
    readonly backdrops: Readonly<Record<string, BackdropAssetEntry>>; // indexes ALL 54 backdrops
  }
  ```
  - Accessors use prototype-safe `Object.hasOwn` lookups: `getFrameEntry`, `getSurfaceEntry`, `getPatinaEntry`, `getCrestEntry`, `getPropEntry`, `getBackdropEntry`, `listSurfaceEntries`, and `assetUrl(relPath: string)`:
    ```ts
    export function assetUrl(relPath: string): string {
      if (!relPath || relPath.includes("..") || relPath.includes("\\") || relPath.includes(":") || relPath.includes("%") || /\0/.test(relPath)) {
        return "";
      }
      const base = typeof import.meta !== "undefined" && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : "/";
      const cleanBase = base.endsWith("/") ? base : `${base}/`;
      return `${cleanBase}assets/${relPath.replace(/^\/+/, "")}`;
    }
    ```
    Works identically in Vite dev (`http://127.0.0.1:1420/assets/...`), Vite prod (`dist/assets/...`), Tauri (`img-src 'self'`), and non-DOM `bun test` (`"/"`).
- **Asset Inventory (`public/assets/`):**
  - **6 9-Slice `<DeskFrame>` Plates (`frames/*.webp`, `512×512`):** `heirloom-walnut`, `auramite-filigree`, `obsidian-iron`, `cogitator-brass`, `marble-alabaster`, `wraithbone-spire`.
  - **4 Seamless Paper/Surface Tiles (`surfaces/*.webp`, `512×512`, `#136`) + `clean-matte` CSS default:** `cotton-vellum`, `ruled-linen`, `parchment-scriptorium`, `slate-felt`.
  - **8 Seamless Patina Tiles (`patina/*.webp`, `512×512`):** `wood-l3`, `wood-l5`, `bronze-l3`, `bronze-l5`, `marble-l3`, `marble-l5`, `vellum-l3`, `vellum-l5`.
  - **27 Embossed Raster Faction Crest Medallions (`crests/<faction-id>.webp`, `256×256`):** one cohesive medallion for every faction (all 14 existing + all 13 new).
  - **6 Shared Tactile Props (`props/*.webp`, `256×256`):** `editorial-monogram`, `wax-seal-imperial`, `wax-seal-chaos`, `brass-filigree-divider`, `scriptorium-inkwell`, `compass-medallion`.
- **Component Contracts (`<DeskFrame>`, `<CoatPatinaOverlay>`, `FactionFrame` reuse):**
  - `src/components/DeskFrame.tsx`:
    ```ts
    export type DeskFrameVariant = "panel" | "folio" | "card" | "compact" | "minimal";
    export type PatinaMaterial = "wood" | "bronze" | "marble" | "vellum" | "none";
    export interface DeskFrameProps {
      frameId?: string;
      surfaceId?: string;
      patinaMaterial?: PatinaMaterial;
      frameMode?: "minimal" | "heirloom"; // optional draft override for ThemesRoom Live Preview Stage
      patinaLevel?: number;               // optional draft override (0..5) for ThemesRoom Live Preview Stage
      variant?: DeskFrameVariant;
      className?: string;
      style?: CSSProperties;
      children: ReactNode;
    }
    ```
    - Uses `frameMode ?? resolvedFrameMode` and `patinaLevel ?? resolvedPatina` from `useLook()` so `ThemesRoom`'s Live Preview Stage previews draft changes **without** mutating `<html>` before Apply. Reads `perfCompat` from React context/state (`data-perf="compat"` CSS fallback also applies).
    - Border widths in Heirloom mode: `panel: 18px`, `folio: 22px`, `card: 12px`, `compact: 10px`, `minimal: 1px`; `border-image-slice: entry.sliceInsetPx`, `border-image-repeat: stretch`. Collapses to `1px solid var(--desk-border)` + `border-image: none` when `variant === "minimal"`, effective `frameMode === "minimal"`, or `perfCompat` / `html[data-perf="compat"]`.
    - Renders surface tile and patina overlay in separate `pointer-events-none absolute inset-0` layers (never `background-attachment: fixed`, avoiding WebKitGTK scroll jank).
    - Tracks image load failure (`onError`) cleanly -> degrades silently to crisp `1px solid var(--desk-border)` CSS border.
  - `src/components/CoatPatinaOverlay.tsx`: `{ material: PatinaMaterial; patinaLevel: number; opacityScale?: number; className?: string }` -> renders `l3` at level `2–3`, `l5` at level `4–5`, `null` at `0–1`, `material === "none"`, Minimal mode, or `data-perf="compat"`. Zero `<feTurbulence>`.
  - **Existing `.faction-framed` Call Sites (20 direct CSS sites) vs `FactionFrame` (`src/faction/FactionSeam.tsx:124-147`):** Because `FactionFrame` currently has zero callers and 20 surfaces apply raw `.faction-framed` directly (`Home.tsx`, `FocusRoom.tsx`, `AgentDrawer.tsx`, `Calendar.tsx`, `ChatRoom.tsx`, `FieldManualModal.tsx`, `FocusTimeline.tsx`, `ExportDossierModal.tsx`), add explicit CSS collapse rules in `globals.css` (`html[data-frame-mode="minimal"] .faction-framed, html[data-perf="compat"] .faction-framed` suppressing `border-image`, heavy shadows, and decorative `::after` glows) so all 20 existing surfaces collapse cleanly immediately. Also delegate `FactionFrame` to `<DeskFrame>` for new callers (migrating the 20 raw `.faction-framed` divs to `<DeskFrame>` is tracked as a clean non-blocking follow-up).
- **Lyceum Paper Surface Selector (`#136`):**
  - Store `lyceumPaperByPane: Record<string, PaperSurfaceId>` in `src/desk/roomUiState.ts` (`PaperSurfaceId = "clean-matte" | "cotton-vellum" | "ruled-linen" | "parchment-scriptorium" | "slate-felt"`), validated via `safeParseRecord` + allowlist, capped at `<= 256` entries.
  - **Stable key:** Key by **pane slot index** (`"0"`, `"1"`, `"2"` — **never** ephemeral `pane-${paneSeq++}` IDs from `lyceumWorkspace.ts`!) so selections persist cleanly across restarts and never leak entries.
  - **State ownership:** `src/Writer.tsx` (which renders `<LyceumEditorPanes>` at `:1318`) reads/updates `lyceumPaperByPane` via `RoomUiState` and passes `paperSurface` + `onChangePaperSurface` into `src/lyceum/LyceumEditorPanes.tsx`.
  - **Readability & contrast:** Apply texture on an `absolute inset-0 pointer-events-none` background layer at low opacity (`0.18` Light / `0.10` Dark) behind a semantic contrast scrim (`color-mix(in oklch, var(--desk-surface) 88%, transparent)`) so prose stays `>= 4.5:1` WCAG AA; define `--editor-line-height: 1.7em` in `globals.css`, wire `src/lyceum/CodeMirrorEditor.tsx:469` from hardcoded `"1.7"` to `"var(--editor-line-height)"`, and scale `ruled-linen` background-size vertically to `var(--editor-line-height)` across `html[data-text="small"|"large"]`. Automatically renders as `clean-matte` under `data-perf="compat"`.

### 1.3 Full 27-Faction Single-Registry Expansion (`#29`, `#308`)
- Extend `FactionSkinManifest` (`src/faction/registry.ts`) with:
  - `category: "imperium" | "loyalist-astartes" | "chaos" | "xenos"`
    - `imperium` (4): `custodes`, `sisters-of-silence`, `sororitas`, `mechanicus`.
    - `loyalist-astartes` (10): `dark-angels`, `white-scars`, `space-wolves`, `imperial-fists`, `blood-angels`, `iron-hands`, `ultramarines`, `salamanders`, `raven-guard`, `black-templars`.
    - `chaos` (10): `emperors-children`, `iron-warriors`, `night-lords`, `world-eaters`, `death-guard`, `thousand-sons`, `black-legion`, `word-bearers`, `alpha-legion`, `dark-mechanicum`.
    - `xenos` (3): `necrons`, `aeldari`, `drukhari`.
  - `frameId: string` (key in `manifest.json -> frames`)
  - `patinaMaterial: PatinaMaterial`
  - `crestAssetId: string` (key in `manifest.json -> crests`)
  - `ceremonySealId: "wax-seal-imperial" | "wax-seal-chaos" | "compass-medallion"`
- Reuse existing `FactionGeometryProfile` union literals (`bookmarkShape`, `sealShape`, `motionProfile`) across the 13 new packs (no unnecessary union churn). Keep `manifest.swatch` and `subFaction.swatch` in `#RRGGBB` hex to satisfy `src/faction/factionSeam.test.ts:74,84`.
- **Raster-first crests & watermarks:** `<FactionCrest>` renders `<img src={assetUrl(crest.path)} alt="" />` (with `onError` fallback to the faction's monogram initial inside a subtle bordered disc); `<FactionWatermark>` renders the same raster crest at `opacity-[0.06]` (replacing large inline SVG artwork). Keep `Crest` and `Watermark` fields optional on `FactionSkinManifest` (so the 14 existing packs stay valid without churn, while the 13 new packs supply tiny minimal stub/icon components — zero large inline SVGs!). `Emblem`, `Bookmark`, and `roomIcons` remain tiny `14–16px` monochrome `currentColor` icons. Keep existing named exports in `src/emblems.tsx` intact (new packs are accessed dynamically via `registry.ts`).
- **13 New Packs (`src/faction/packs/`):** `whiteScars.tsx`, `spaceWolves.tsx`, `imperialFists.tsx`, `ultramarines.tsx`, `salamanders.tsx`, `ravenGuard.tsx`, `emperorsChildren.tsx`, `ironWarriors.tsx`, `nightLords.tsx`, `deathGuard.tsx`, `blackLegion.tsx`, `wordBearers.tsx`, `alphaLegion.tsx` — each with 4 `subFactions`, 7 `coats`, 20 unique `epigraphs`, modular OKLCH CSS coat (defining `--desk-bg`, `--desk-surface`, `--desk-surface-2`, `--desk-ink`, `--desk-ink-soft`, `--desk-border`, `--desk-accent`, `--desk-accent-soft`, `--desk-accent-ink`, `--desk-cloth`, `--desk-cloth-ink`, `--desk-ornament`, `--desk-gold` with `--desk-gold === --desk-ornament`), raster crest, and Light/Dark backdrops.
- **Upgraded `src/ThemesRoom.tsx`:** Live Mini-Desk Preview Stage wrapped in `<DeskFrame>` applying draft `data-paint`, `data-subfaction`, `data-skin`, `data-phase`, `data-frame-mode`, and `data-patina` strictly onto `.theme-preview-scope` (never mutating `<html>` until Apply!). Adds Warhammer 40K filter pills (`All (27)` | `Imperium (4)` | `Loyalist Astartes (10)` | `Chaos (10)` | `Xenos (3)`), Frame Mode, Patina `0–5`, Circadian Phase, Ceremonies toggle, and **Replay Ceremony**.

### 1.4 Opening, Lock & Closing Ceremonies (`#307`)
- **Component:** `src/components/CeremonyOverlay.tsx` portaled to `document.body` at **`z-[70]`** (strictly above `AppLockOverlay` at `z-[60]` and modals at `z-50`), registering with the lifted `DismissStackProvider` (`priority: DISMISS_PRIORITY.ceremony` = `700`, `occludesWebview: true`). Zero workspace titles/cards/notes rendered inside the overlay at any time!
- **Visuals (compositor-only `transform` + `opacity`):**
  - *Modern Minimalism:* ink/paper veil + `editorial-monogram.webp` + horizontal hairline rule (`transform: scaleX(0 -> 1)`).
  - *Warhammer 40K:* active faction's embossed raster `crestAssetId` `.webp` + active coat accent veil + Decree line (`transform: scale(0.94 -> 1)`).
  - Crest/prop `onError` falls back cleanly to a minimal typographic disc.
- **Exact Trigger & Timing Matrix:**
  - `boot` (`<= 850ms`): Fires **once** per cold page load when `App` settles into its first non-loading screen (`ready`, `onboarding`, or `locked`). Click/`Esc` dismisses immediately. Never blocks data fetches.
  - `lock` (`<= 550ms`): Fires **after** `lockDeskNow()` finishes and `AppLockOverlay` is mounted opaque (or upon Rust-emitted `"desk://auth-updated"` / `DeskHost` `"auth-updated"` with `payload?.locked === true` at `src/App.tsx:185`), ensuring zero sensitive workspace content flashes beneath a fading veil. Does not steal focus once dismissed; passphrase `<Input>` receives focus cleanly after lock ceremony finishes or is skipped.
  - `unlock` (`<= 550ms`): Fires on transition `locked -> ready`. Click/`Esc` dismisses immediately.
  - `close` (`<= 250ms`): Triggered **solely** by user-initiated `Ctrl+Q` / `Cmd+Q` UI shortcut in `src/App.tsx`:
    - Ignore OS key-repeat events (`if (event.repeat) return;`) so holding `Ctrl+Q` never skips the veil accidentally.
    - Check bypass conditions (`!ceremonies || prefersReducedMotion || perfCompat`) **inside `App.tsx` BEFORE starting the close veil** and call `desk.quitApp()` immediately so bypassed quits never stall.
    - Re-entrancy guard: pressing a fresh non-repeat `Ctrl+Q` / `Cmd+Q` a second time during the 250ms veil calls `desk.quitApp()` immediately.
    - Register a **capture-phase** `Escape` handler while the `close` veil is active so `Escape` cancels the pending quit cleanly (never swallowed by Radix bubble listeners on underlying menus/sheets).
    - Failsafe timer executes `desk.quitApp()` when the veil ends (and never leaves the app stuck on unmount).
    - **Hard invariant:** Tray → Quit (`src-tauri/src/tray.rs:331`), `WindowEvent::CloseRequested`, `close_to_tray`, SIGTERM, and `perform_clean_restart()` execute instantly with **zero** ceremony delay.
- **Bypass:** Returns `null` immediately (`0ms`) when `roomUiState.ceremonies === false`, `prefers-reduced-motion: reduce`, or reactive `perfCompat === true`.

### 1.5 Board Per-Column Accent Colors (`#10`)
- Canonical 9-token type: `ColumnAccentId = "neutral" | "slate" | "indigo" | "sky" | "emerald" | "amber" | "coral" | "violet" | "rose"` (`"neutral"` normalized to `NULL` in SQLite).
- **Concrete OKLCH Palette (`--col-accent-*` in `src/styles/globals.css`, Light & Dark):**
  - `slate`: Light `oklch(0.48 0.03 255)` / Dark `oklch(0.72 0.03 255)`
  - `indigo`: Light `oklch(0.48 0.16 265)` / Dark `oklch(0.72 0.14 265)`
  - `sky`: Light `oklch(0.50 0.13 230)` / Dark `oklch(0.74 0.11 225)`
  - `emerald`: Light `oklch(0.47 0.13 158)` / Dark `oklch(0.74 0.12 158)`
  - `amber`: Light `oklch(0.52 0.14 68)` / Dark `oklch(0.79 0.13 78)`
  - `coral`: Light `oklch(0.53 0.16 28)` / Dark `oklch(0.74 0.14 32)`
  - `violet`: Light `oklch(0.49 0.16 298)` / Dark `oklch(0.74 0.14 298)`
  - `rose`: Light `oklch(0.51 0.16 5)` / Dark `oklch(0.74 0.14 5)`
  - Each defines `--col-accent-soft` (low-alpha tinted surface) and `--col-accent-ink` (WCAG AA `>= 4.5:1` pill text).
- **BoardsRoom UX:** Both expanded and collapsed (`w-11`) columns show a crisp `2px` accent bar (`border-t-2` expanded / `border-l-2` collapsed) and tinted count pill. Expanded headers expose an accessible color-dot + label popover picker (`9` options with text labels & active checkmark — never color-only cues!) calling `desk.setColumnAccent(columnId, accent)` with optimistic `setColumns` update and rollback + redacted error toast in `useBoardsWorkspace` / `BoardsRoom`.
- **EditColumnsModal UX (`src/boards/EditColumnsModal.tsx`):** Stage `accent: ColumnAccentId` inside `DraftColumn[]` and flush changes on **Save / Apply** (so Cancel discards unsaved accent edits consistently with rename/reorder/delete!). For newly created columns, call `createColumn` then `setColumnAccent` for any non-`"neutral"` accent (if setting accent fails, still refresh columns and surface a redacted warning via `useDeskToast()` / inline error banner).

---

## 2. UI Surface Contract (`skills/ui-ux-standards/SKILL.md` & `skills/motion-best-practices/SKILL.md`)

- **Referenced Standards:** [DESIGN.md](../../DESIGN.md), `skills/ui-ux-standards/SKILL.md`, `skills/ui-ux-best-practices/SKILL.md`, `skills/motion-best-practices/SKILL.md`.
- **Interactive States & Accessibility:** Explicit loading/empty/error states, `onError` visual fallbacks on `<DeskFrame>` and `<FactionCrest>`, visible text labels + checkmarks alongside accent dots (WCAG `1.4.1`), full keyboard parity (`Tab`, `Enter`/`Space`, `Esc` restoring focus), zero shortcut hijacking inside inputs/CodeMirror, and fixed modals/ceremonies portaled to `document.body` (`max-h-[85vh]`).
- **Motion & GPU Hard Rules:** Strictly `transform` and `opacity`; zero `transition-all`, zero layout-property transitions, zero blanket `will-change`, zero `<feTurbulence>`, `0ms` entrance delay on high-frequency keyboard UI (`Ctrl+K`, chords, column drags, tabs).
- **Static-Server Production Asset/Font Check:** Verify `dist/` over a plain local HTTP server confirming bundled `@fontsource` `.woff2` files and copied `public/assets/` `.webp` plates return `200 OK` and report `FontFace.status === "loaded"`.

---

## 3. Data & Persistence Boundary (`skills/database-standards/SKILL.md`)

### 3.1 SQLite Migration v46 (`core/src/db/schema.rs`)
- Bump `PRAGMA user_version` `45` -> `46` inside a single `BEGIN IMMEDIATE` transaction (`migrate_v46`):
  - Check column existence using static literal SQL (no `format!`, do **not** reuse `Store::column_exists` at `core/src/db/schema.rs:2405`, and propagate errors with `?` — never `unwrap_or(false)`): `SELECT COUNT(*) FROM pragma_table_info('board_columns') WHERE name = 'accent'`.
  - If `0`, execute `ALTER TABLE board_columns ADD COLUMN accent TEXT;`.
  - Nullable (`NULL` = `neutral`); zero `UNIQUE` constraints.

### 3.2 Allowlisted Validation & Complete `BoardColumn` Rust Sites
- Canonical constant in `core/src/db/boards.rs` (shared with `sync_codec.rs`):
  ```rust
  pub const BOARD_COLUMN_ACCENTS: &[&str] = &[
      "slate", "indigo", "sky", "emerald", "amber", "coral", "violet", "rose",
  ];
  ```
- `normalize_column_accent(raw: Option<&str>) -> Result<Option<String>, String>`: `None`, `Some("")`, or `Some("neutral")` -> `Ok(None)`; trim+lowercase match -> `Ok(Some(canonical))`; anything else -> `Err("Unsupported board column accent".to_string())`.
- Add `pub accent: Option<String>` to `BoardColumn` (`core/src/db/mod.rs:310-315`, keeping `Serialize` only — no unneeded `Deserialize`; stored/returned value is `null` or one of the 8 color tokens, never `"neutral"`).
- **Every required Rust query/update site:**
  - `core/src/db/boards.rs`: `list_columns` (`:1037-1058`), `column` (`:1187-1203`), `clone_board_inner` (`:692-747`, shared by both `copy_board` `:652-657` and `duplicate_board` `:662-690`), and new `Store::set_column_accent(&self, column_id: i64, accent: Option<&str>) -> Result<Vec<BoardColumn>, String>` (runs update + `enqueue_sync_upsert_inner` atomically inside **`run_immediate_tx(&self.conn, || ...)`** — **never** bare `unchecked_transaction()` which is `BEGIN DEFERRED`!).
  - `core/src/db/sync.rs`: `apply_board_column` (`:1320-1365`) `UPDATE` & `INSERT`.
  - `core/src/db/sync_codec.rs`: `BoardColumnPayload`, `entity_field_schema` (`:1459-1465`, adding `("accent", OptionalString)`), and encode SQL (`:1937-1958`, mapping SQLite `NULL` to `OptionalAccentField::Clear` so clears emit explicit `"accent": null`).
- **Mandatory `AGENTS.md` invariant:** Update `docs/store-verbs.md` in the same change with `set_column_accent`.

### 3.3 3-State `SyncCodec` `accent` Semantics & Quarantine (`database-standards` Hard No-Go #10)
- Implement a 3-state field type `OptionalAccentField` on `BoardColumnPayload` (accepts raw `Option<String>` during serde so `diagnose_decode_field_path` catches wrong JSON types as `"board_column.accent"`):
  - `Missing` (field omitted by older v0.12.1 peer): `skip_serializing_if` only when `Missing`; on `apply_board_column` `UPDATE`, **preserves** the existing local `accent` value (`INSERT` stores `NULL`).
  - `Clear` (explicit JSON `"accent": null`, `""`, or `"neutral"`, always emitted when a v0.13+ row has SQLite `NULL` following whole-row LWW): serializes as `"accent": null`; on `apply_board_column` `UPDATE`, sets `accent = NULL`.
  - `Set(String)` (validated canonical token from `BOARD_COLUMN_ACCENTS`): serializes as `"accent": "<token>"`; sets `accent = ?`.
- Validate allowlist **post-serde** inside the `EntityType::BoardColumn` arm of `decode_payload_detailed` (`core/src/db/sync_codec.rs:1718-1742`, matching `validate_linked_doc_pair`), NOT inside `Deserialize` (which would mask errors as `"board_column.<decode:data>"`). On invalid remote string (unknown token, hex color, CSS snippet), return **`Err(DecodePayloadError::Serde { field_path: "board_column.accent".to_string() })`** so `apply_remote_delta` (`core/src/db/sync.rs:1065-1071`) returns `ApplyOutcome::Quarantined { field_path }` and records metadata-only quarantine without halting the sync pull loop!

### 3.4 Tauri IPC & `DeskHost` Parity
- Add `commands::boards::set_column_accent(column_id: i64, accent: Option<String>) -> Result<Vec<BoardColumn>, String>` (runs via `HostState::with_store_async`, enforcing `AppLockState::require_unlocked()?`) and register in `src-tauri/src/lib.rs`.
- Wire `setColumnAccent(columnId: number, accent: ColumnAccentId | null): Promise<BoardColumn[]>` on `BoardsHost` (`src/desk/slices.ts:120-165`), `src/desk/tauri/slices.ts`, `src/desk/preview/boards.ts`, `src/desk/types.ts` (`BoardColumn.accent: ColumnAccentId | null`), `EditColumnsDeskSlice` (`src/boards/EditColumnsModal.tsx:42-45`), and `src/desk/deskSlices.test.ts`.
- Read-only MCP propagation: existing MCP board tools serializing `focus_core::BoardColumn` (`src-tauri/src/mcp/tools/boards.rs:40, 67, 78, 203-218`) automatically include `accent: string | null`.

---

## 4. Trust & Privacy Boundary (`skills/security-standards/SKILL.md`)

1. **Zero CSS / HTML Injection:** All theme/phase/patina/accent values pass strict static allowlists -> `data-*` attributes -> static CSS custom properties or `Object.hasOwn` manifest lookups.
2. **Hardened Vite Dev Server (`vite.config.ts`):** Add `server.fs.strict: true`, `server.fs.allow` scoped explicitly via `root` (`path.resolve(root, "index.html")`, `path.resolve(root, "src")`, `path.resolve(root, "public")`, `path.resolve(root, "node_modules")`), and `server.cors: false` (`security-standards` §6.12); verify `bun run dev` serves `index.html` and `@fontsource` `.woff2` files cleanly.
3. **Fail-Closed Asset Integrity Gate (`scripts/check-desk-assets.mjs`):**
   - Check `lstatSync().isSymbolicLink()` on parent roots (`public/`, `src/assets/`), **every intermediate directory**, and leaf file under `public/assets/` and `src/assets/themes/`.
   - Strictly allowlist `.webp` files inside `public/assets/` and `src/assets/themes/` so smuggled `.svg`/`.html` files fail closed.
   - Reject manifest keys/paths containing `__proto__`, `constructor`, `prototype`, `..`, absolute paths, backslashes, control chars, or `%`.
   - Validate exact WebP header (`RIFF` + chunk size == `stat.size - 8` + `WEBP`), sub-chunk bounds & odd-byte padding, VP8 (`0x9D 0x01 0x2A`) / VP8L (`0x2F`) / VP8X 24-bit LE `(w+1, h+1)` dimensions matching `manifest.json`, hard cap `<= 2048×2048` against decompression bombs, `sliceInsetPx` bounds (`0 < inset < min(w,h)/2`), byte-size parity, zero orphaned files across both `public/assets/` and `src/assets/themes/` (all 54 backdrops indexed in `manifest.json`), and combined budget `<= 12 MiB` (`12_582_912` bytes, excluding `.woff2` fonts).
   - Scan **all** `.css` files under `src/` (not only `globals.css` / `coats/*.css`) + `manifest.json` for `http://`, `https://`, protocol-relative `//`, and unsafe `data:` URLs inside `@import`/`@font-face`/`url(...)`.
   - Reject `<script>`, `on*`, `<foreignObject>`, `javascript:` URIs, `<animate>`, external `<use href>`, and `<feTurbulence>` in any SVG under `src/` or `public/`.
4. **AppLock & Public-Repo Hygiene:** `CeremonyOverlay` renders zero workspace data while locked/locking/unlocking; `AppLockOverlay` keeps passphrase scrub on unmount and redacted errors. Fresh install defaults stay 100% user-agnostic (`node scripts/pre-push-leak-check.mjs --full-tree` = `0` findings).

---

## 5. Ordered Vertical Slices (Autonomous Build Plan)

### Slice 1 — Root Providers, Migration v46, 3-State Synced Column Accents (`#10`) & Modular OKLCH CSS
- Lift `<LookProvider>` & single `<DismissStackProvider>` above `<App />` (`src/main.tsx`, `src/App.tsx`, `src/Shell.tsx`), move `linux_graphics_mode` compat detection before `isUnlockedBoot`, and harden `vite.config.ts` (`server.fs.strict`, scoped `allow`, `cors: false`).
- Implement `migrate_v46` (static SQL), `BOARD_COLUMN_ACCENTS`, `normalize_column_accent`, `Store::set_column_accent` (atomic `BEGIN IMMEDIATE` + `enqueue_sync_upsert_inner`), `Store::column`/`list_columns`/`duplicate_board` updates, 3-state `OptionalAccentField` in `BoardColumnPayload` + `entity_field_schema` + encode SQL + `apply_board_column`, quarantine tests (`DecodePayloadError::Serde`), `commands::boards::set_column_accent`, `docs/store-verbs.md`, and `DeskHost` (`BoardsHost`) parity.
- Install `@fontsource/newsreader`, `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono` (update `src/main.tsx` + `docs/TYPESCRIPT.md`); extend `src/look.tsx` (`phase`, `frameMode`, `patina`, 60s + `visibilitychange`/`focus` clock, derived `isLivePaint`) and `src/desk/roomUiState.ts` (`ceremonies: boolean`).
- Update all existing TS fixtures & tests broken by `BoardColumn.accent` and `RoomUiState` additions: `src/desk/preview/boards.ts:526-532, 589-595`, `src/desk/preview/state.ts:46-48`, `src/boards/EditColumnsModal.test.ts:46-48`, `src/home/homeModel.test.ts:275-276`, and `src/desk/roomUiState.test.ts:104-131`.
- Split `src/styles/globals.css` into `src/styles/coats/*.css` (rewriting backdrop URLs to `url("../../assets/themes/...")`), add concrete `data-phase`, `--col-accent-*`, `--editor-line-height`, `atelier` `Newsreader`, `--font-sans`/`--font-mono`, and `data-perf="compat"` + `data-frame-mode="minimal"` `.faction-framed` suppression rules, and update `src/seam.test.ts` + `src/themeContrast.test.ts` (multi-file parser + OKLCH-to-sRGB gamut-clamping + `data-phase` contrast check via linear sRGB alpha compositing) so Slice 1 passes every test green.

### Slice 2 — Raster-First Gemini Asset Kit, `manifest.json`, `<DeskFrame>` & `check-desk-assets.mjs`
- Generate and optimize all 51 `public/assets/` `.webp` craft assets (6 frames, 4 paper surfaces, 8 patina overlays, 27 embossed crests, 6 props) + 26 new `src/assets/themes/<faction-id>-{light,dark}.webp` backdrops (keeping 28 existing backdrop filenames untouched -> 54 total).
- Author `src/assets/manifest.json` (indexing all 51 `public/assets/` + all 54 `src/assets/themes/` backdrops) + `src/lib/assetManifest.ts` (+ unit tests) + hardened `scripts/check-desk-assets.mjs` (runs cleanly with `0` violations).
- Build `src/components/DeskFrame.tsx` + `src/components/CoatPatinaOverlay.tsx` (+ `onError` fallback, Minimal/Compat collapse unit tests) and delegate `FactionFrame` (`src/faction/FactionSeam.tsx`) through `<DeskFrame>`.

### Slice 3 — Remaining 13 Factions (`#29`, `#308`), Raster Crests & Upgraded `ThemesRoom`
- Extend `FactionSkinManifest` (`category`, `frameId`, `patinaMaterial`, `crestAssetId`, `ceremonySealId`); upgrade all 14 existing packs with raster crests & frame kits; author all 13 new Loyalist & Chaos packs + OKLCH CSS coats in `src/styles/coats/factions-{loyalist,chaos}.css`.
- Update `<FactionCrest>` / `<FactionWatermark>` to render raster `.webp` crests with `onError` monogram fallback; update `src/faction/factionSeam.test.ts` (27 factions), `src/seam.test.ts`, and `src/themeContrast.test.ts` (240 combos = 12 Modern × 2 + 27 Factions × 4 Sub-Factions × 2, asserting all 10 faction pairs per combo including `--desk-cloth`/`--desk-cloth-ink`/`--desk-ornament`/`--desk-gold`, `gold === ornament`, and Custodes `[data-host]` parity).
- Upgrade `src/ThemesRoom.tsx` with `<DeskFrame>` Live Preview Stage (strictly `.theme-preview-scope` draft preview), 5 category filter pills (`All | Imperium | Loyalist Astartes | Chaos | Xenos`), Frame Mode, Patina `0–5`, Circadian Phase, Ceremonies toggle, and Replay Ceremony.

### Slice 4 — Lyceum Paper Surfaces (`#136`), Board Column Accent UI (`#10`), Ceremonies (`#307`) & Verification
- **Lyceum (`#136`):** Add `lyceumPaperByPane` (keyed by stable slot index `"0"|"1"|"2"`) to `RoomUiState`, wire picker in `src/Writer.tsx` -> `LyceumEditorPanes.tsx`, bind `CodeMirrorEditor.tsx:469` to `var(--editor-line-height)`, apply low-opacity contrast-scrimmed tile + `ruled-linen` line-height tracking + `data-perf="compat"` fallback (+ tests).
- **Boards (`#10`):** Add accessible 9-token accent picker popover to expanded & collapsed columns (`src/boards/BoardsRoom.tsx`) with optimistic update/rollback in `useBoardsWorkspace`, plus staged `DraftColumn.accent` in `src/boards/EditColumnsModal.tsx` (flushed on Save, Discard on Cancel, tests updated).
- **Ceremonies (`#307`):** Build `src/components/CeremonyOverlay.tsx` (`z-[70]`, `DISMISS_PRIORITY.ceremony = 700`), portal `AppLockOverlay` (`z-[60]`) wrapped in `<DeskFrame>` + active crest/monogram, wire Boot/Lock/Unlock/`Ctrl+Q` Close matrix in `src/App.tsx` (`event.repeat` guard, capture-phase `Esc` cancel, bypass-before-veil immediate quit, `desk://auth-updated` hook, Tray/OS/restart untouched, zero data leak, reduced-motion/compat/toggle bypass unit tests).
- **Release Notes & Gates:** Append plain-language summary under `NIGHTLY_IN_PROGRESS` in `src/settings/releaseHighlights.ts` (update `src/settings/releaseHighlights.test.ts:50-57` to assert the non-null nightly entry cleanly) and pass every gate:
  - `cargo test --manifest-path core/Cargo.toml`
  - `cargo test --manifest-path sync-server/Cargo.toml`
  - `cargo test --manifest-path src-tauri/Cargo.toml`
  - `bun test`
  - `./node_modules/typescript/bin/tsc --noEmit && bun run build`
  - `bun audit --audit-level=high` (after adding `@fontsource/*` packages)
  - Local static HTTP check verifying `dist/assets/` serves bundled `.woff2` fonts and `.webp` plates (`200 OK`, `FontFace.status === "loaded"`)
  - `node scripts/check-desk-assets.mjs`
  - `node scripts/pre-push-leak-check.mjs --full-tree` (`0` findings)
  - `node scripts/ui-slop-check.mjs --full-tree` (`0` hard violations)
  - `node scripts/db-hygiene-check.mjs --full-tree` (`0` hard violations)
