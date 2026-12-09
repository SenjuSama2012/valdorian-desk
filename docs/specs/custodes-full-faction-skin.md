Status: ready-for-agent

# Step 6: Adeptus Custodes Full Faction Skin

## 1. Problem Statement & Goal

Today, selecting **Adeptus Custodes** (`data-paint="custodes"`) in Valdorian Desk only swaps color tokens (`--desk-bg`, `--desk-surface`, `--desk-accent`, etc.) and room coat names (`Aegis`, `Vigil`, `Strategium`, `Scriptorium`, `Athenaeum`, `Conclave`, `Chronarium`). Every React surface remains structurally identical to plain `Neutral`.

This spec elevates **Adeptus Custodes** into Valdorian Desk's flagship **Full Faction Skin** across **both Dark Mode ("Imperial Obsidian & Auramite") and Light Mode ("Illuminated Vellum & Retributor")**, while:
1. Establishing a reusable **Faction Seam** (`src/faction/FactionSeam.tsx`) so future Warhammer 40K factions (`03`–`15` in the user's research library) can plug in their own drawn craft without scattering faction conditionals across room logic.
2. Keeping all Quiet/Standard paints (`neutral`, `study`, `midnight`, `emerald`, `amber`) and other unskinned factions 100% clean, flat, and untouched.
3. Preserving 8-hour daily readability and WCAG AA (`>= 4.5:1`) contrast verified by `src/themeContrast.test.ts`.
4. Folding in the Settings polish: upgrading `"You're on the latest version."` in `UpdateSection` (`src/SettingsRoom.tsx`) into a prominent green-check status callout banner with discriminated status state.

## 2. Locked Design Decisions (Round 1: Q1–Q5 = A)

- **Q1 — Auto-Activation & Reusable Faction Seam:** Selecting `Adeptus Custodes` (`data-paint="custodes"`) automatically activates the full drawn architectural craft in both Light and Dark mode. All drawn ornaments flow through `src/faction/FactionSeam.tsx` (`isCustodesSkin`, `CustodesCrest`, `FactionRoomIcon`, `FactionDivider`, `FactionCorners`, `FactionFrame`, `FactionSeal`, `factionSealClassName`).
- **Q2 — Balanced Imperial Craft Density:** High-craft drawn heraldry on focal points — (a) Sidebar Aquila crest + custom drawn golden room icons + forked ribbon bookmark on the active room (expanded mode), (b) Engraved serif room masthead in `.shell-head` + subtle golden Aquila/Spear divider, (c) Delicate gold filigree corner brackets on major panels/columns/inspectors (omitted on collapsed `w-11` columns and dense inner rows), (d) Wax-seal styling on `#1`–`#99` priority pills in Boards and Calendar Day Inspector, and (e) subtle weathered iron/vellum surface grain.
- **Q3 — Shield Host Cloth/Ribbon Accents (`data-host`):** Mounted in **`Themes`** (`src/SettingsRoom.tsx`, route `/themes`) directly below the Warhammer 40K Faction Paints grid whenever `paint === "custodes"`. Persisted in `localStorage` under `desk-host` and applied as `document.documentElement.dataset.host` (removed when `paint !== "custodes"`). Swaps only `--desk-cloth`, `--desk-cloth-ink`, and `--desk-cloth-border`:
  - `shadowkeepers` *(default)* — Mephiston Crimson (`#991115`, ink `#FDFBF5`, border `#C9A24D`)
  - `aquilan-shield` — Royal Violet (`#6D4C9E`, ink `#FDFBF5`, border `#C9A24D`)
  - `solar-watch` — Imperial Ivory (`#EFEAE0`, ink `#1D170E`, border `#8A6A22`)
  - `dread-host` — Burnished Iron (`#2C2826`, ink `#F7F0DF`, border `#D4AF4E`)
- **Q4 — Offline-Safe Engraved Typography & Weathered Surface Grain:**
  - Zero external network fonts. Engraved classical serif display stack (`"Cinzel", "Cormorant Garamond", "Palatino Linotype", "Book Antiqua", Georgia, serif`) with uppercase tracking on `.shell-room` and `.custodes-masthead` (with explicit higher specificity than `data-skin="atelier"` / `data-skin="monolith"` when `data-paint="custodes"` is active).
  - Weathered iron (Dark, `0.035` alpha) / illuminated vellum (Light, `0.04` alpha) surface grain applied as a tiled `220px × 220px` URL-encoded inline SVG `data:image/svg+xml` `background-image` layer directly on `.desk-shell` and `[data-sidebar="sidebar"]` (never `body::before` at `z-index: 0`, so it is never occluded by opaque surfaces and never overlaps `z-40`/`z-50` modals).
- **Q5 — Full Room Coverage + Settings Latest-Version Banner:** Applied cohesively across Shell/Sidebar, Home (`Aegis`), Boards (`Strategium`), Calendar (`Chronarium`), Focus (`Vigil`), Lyceum (`Scriptorium`), Library (`Athenaeum`), Chat (`Conclave`), Themes, and Settings — plus the `UpdateSection` discriminated status banner.

## 3. UI Surface Contract

### 3.1 Color, Cloth & Contrast Tokens (`src/styles/globals.css`)
- Retain existing WCAG AA (`>= 4.5:1`) verified Light (`html[data-paint="custodes"]`, `--desk-accent: #9b1c1c`) and Dark (`html.dark[data-paint="custodes"]`, `--desk-accent: #e0b44b`) palettes.
- Add Custodes craft tokens on `html[data-paint="custodes"]` and `html.dark[data-paint="custodes"]`:
  - `--desk-gold`: `#9A7220` (Light, `>= 3.8:1` on `#F5F0E3` / `#FDFBF5`) / `#D4AF4E` (Dark).
  - `--desk-gold-soft`: `rgba(154, 114, 32, 0.30)` (Light) / `rgba(212, 175, 78, 0.30)` (Dark).
  - `--desk-cloth`: `#991115`, `--desk-cloth-ink`: `#FDFBF5`, `--desk-cloth-border`: `#C9A24D`.
  - `--desk-font-display-faction`: `"Cinzel", "Cormorant Garamond", "Palatino Linotype", "Book Antiqua", Georgia, serif`.
- Define all 4 explicit host blocks **after** `html.dark[data-paint="custodes"]` so they win specificity cleanly in both Light and Dark modes:
  - `html[data-paint="custodes"][data-host="shadowkeepers"]`
  - `html[data-paint="custodes"][data-host="aquilan-shield"]`
  - `html[data-paint="custodes"][data-host="solar-watch"]`
  - `html[data-paint="custodes"][data-host="dread-host"]`
- `.custodes-framed`: uses `box-shadow: inset 0 0 0 1px var(--desk-gold-soft)` instead of Tailwind `ring-1`, so drag-and-drop `ring-2 ring-primary/40` highlights never collide.
- `.custodes-masthead`: engraved serif heading (`font-family: var(--desk-font-display-faction); letter-spacing: 0.06em; text-transform: uppercase;`).
- Active sidebar ribbon (`html[data-paint="custodes"] [data-slot="sidebar-menu-button"][data-active="true"]`):
  - When expanded (not inside `[data-collapsible="icon"]`), paints the forked ribbon tail on a `::before` pseudo-element (`z-index: -1`, `background: var(--desk-cloth)`, `border-left: 3px solid var(--desk-gold)`, `clip-path: polygon(0 0, 100% 0, calc(100% - 8px) 50%, 100% 100%, 0 100%)`), keeping the button's `focus-visible:ring-2` 100% unclipped.
  - When collapsed (`[data-collapsible="icon"]`), renders a crisp solid `--desk-cloth` rounded icon square with `1px solid var(--desk-cloth-border)` and no `clip-path`, so the 32×32 icon button and focus ring stay crisp.

### 3.2 Reusable Faction Seam (`src/faction/FactionSeam.tsx`)
All artwork is pure inline SVG with `aria-hidden="true"` and `pointer-events-none`:

1. **`isCustodesSkin(paint: PaintId): boolean`** — returns `paint === "custodes"`.
2. **`CustodesCrest({ className })`** — detailed golden Custodes Aquila + Guardian Spear-nib crest rendered inside the expanded sidebar brand header (`group-data-[collapsible=icon]:hidden`).
3. **`FactionRoomIcon({ roomId: string, paint: PaintId, fallback: LucideIcon, className?: string })`**
   - When `!isCustodesSkin(paint)`, renders `<Fallback className={className} strokeWidth={1.5} aria-hidden="true" />`.
   - When `isCustodesSkin(paint)`, renders bespoke 16px (`size-4`) Custodes heraldic SVGs for `"home"`, `"focus"`, `"boards"`, `"calendar"`, `"library"`, `"writing-desk"`, `"chat"`, falling back to `<Fallback />` for `"themes"` / `"settings"` or unknown ids.
4. **`FactionDivider({ paint: PaintId, className?: string })`** — renders `null` when `!isCustodesSkin(paint)`; renders a compact golden hairline with diamond finials and centered mini Aquila crest (`h-4 text-[var(--desk-gold)]`).
5. **`FactionCorners({ paint: PaintId })`** — renders `null` when `!isCustodesSkin(paint)`; renders 4 `pointer-events-none` `12px × 12px` golden filigree corner-bracket SVGs (`absolute top-1 left-1`, etc.) meant to be dropped directly inside any existing `relative` landmark (`<section>`, `<aside>`, `<article>`) without breaking flex sizing, `absolute` positioning, or ARIA landmarks.
6. **`FactionFrame({ paint, className, children })`** — convenience wrapper `<div className={...}><FactionCorners paint={paint} />{children}</div>` for plain card containers (Home plates/widgets, Focus sheet, Settings cards).
7. **`factionSealClassName(paint: PaintId): string`** & **`FactionSeal({ paint, label, className })`**
   - `factionSealClassName` returns the Custodes wax-seal Tailwind/token classes (`border-[var(--desk-cloth-border)] bg-[var(--desk-cloth)] text-[var(--desk-cloth-ink)] shadow-xs`) when `isCustodesSkin(paint)` is true so interactive `<button>`s like `PriorityEntry` (`src/boards/CardPickers.tsx`) can wear the wax seal natively without nesting interactive elements.
   - `FactionSeal` renders a static `<span>` badge (used in Calendar Day Inspector).

### 3.3 Shell & Room-by-Room Integration
- **`src/look.tsx`:**
  - Export `HostId = "shadowkeepers" | "aquilan-shield" | "solar-watch" | "dread-host"`, `HOST_STORAGE_KEY = "desk-host"`, `ShieldHostOption = { id: HostId; label: string; gist: string; swatch: string }`, `shieldHostOptions`, `normalizeStoredHost(raw: string | null): HostId`, and add `host` / `setHost` to `LookContext`.
  - Sync `data-host` attribute on `document.documentElement` when `paint === "custodes"`, removing `data-host` otherwise.
- **`src/Shell.tsx`:**
  - Sidebar header displays `CustodesCrest` + engraved serif `Valdorian Desk` inside the existing `group-data-[collapsible=icon]:hidden` brand wrapper.
  - Sidebar room items use `FactionRoomIcon`.
  - Top `.shell-head` bar displays engraved serif `.shell-room` + subtle inline golden spear/eagle flourish when `paint === "custodes"` (avoiding duplicated `<h1>` mastheads inside full-height `overflow-hidden` rooms).
- **`src/Home.tsx`:** Preserve literal `paint === "custodes"` (for `src/seam.test.ts`), add `FactionDivider` under the Home header, and render `<FactionCorners paint={paint} />` + `.custodes-framed` on door plates and Calendar/Focus widgets.
- **`src/boards/BoardsRoom.tsx` & `src/boards/CardPickers.tsx`:**
  - Add `<FactionCorners paint={paint} />` + `.custodes-framed` inside expanded board columns (skipped when `col.collapsed` is true so `w-11` columns stay uncluttered) and inside the `absolute` slide-over Card Inspector `<aside>`.
  - Apply `factionSealClassName(paint)` to the interactive priority `<button>` in `PriorityEntry` (`src/boards/CardPickers.tsx`) when a priority is set.
- **`src/Calendar.tsx`:**
  - Add `<FactionCorners paint={paint} />` + `.custodes-framed` inside the collapsible Day Inspector `<aside>`.
  - Use `FactionSeal` for dated board card priority badges in the Day Inspector (keeping Month-grid cells crisp and compact).
- **`src/FocusRoom.tsx`:** Preserve literal `paint === "custodes"` (for `src/seam.test.ts`), add `FactionDivider` + `<FactionCorners paint={paint} />` on the Focus sheet.
- **`src/Writer.tsx`, `src/Reader.tsx`, `src/ChatRoom.tsx`:** Add `<FactionCorners paint={paint} />` + `.custodes-framed` on primary workspace frame panes while keeping prose, PDF viewer, and chat bubbles uncluttered.
- **`src/SettingsRoom.tsx` (`Themes` & `UpdateSection`):**
  - In **`Themes`** (`/themes`), render the compact **Shield Host** selector right below the Warhammer 40K Faction Paints grid whenever `paint === "custodes"`.
  - In **`UpdateSection`** (`/settings`), replace `status: string | null` with discriminated union `type UpdateStatus = { kind: "up-to-date"; message: string } | { kind: "error"; message: string } | null`, reset to `null` at the start of `look()`, `install()`, and `runRollback()`, and render `"up-to-date"` as a prominent emerald green check callout banner (`CheckCircle2` from `lucide-react`, `role="status"`).

## 4. Testing Plan
- **`src/seam.test.ts`:** Test `normalizeStoredHost` (null, unknown, all 4 valid hosts), verify `globals.css` contains `--desk-gold`, `--desk-cloth`, `--desk-cloth-ink`, `--desk-cloth-border`, and all 4 `[data-host="..."]` blocks, and preserve all existing assertions.
- **`src/themeContrast.test.ts`:** Add `extractHostBlock()` and verify WCAG AA `>= 4.5:1` for `--desk-cloth-ink` on `--desk-cloth` across all 4 Shield Hosts (`shadowkeepers`, `aquilan-shield`, `solar-watch`, `dread-host`).
- **`src/faction/factionSeam.test.ts`:** Verify `isCustodesSkin` returns `true` only for `"custodes"`, `factionSealClassName` returns empty string for non-Custodes paints and cloth tokens for Custodes, and `shieldHostOptions` has all 4 hosts with complete metadata.
- **Verification:** `bun test` + `bun run build` (`tsc && vite build`).
