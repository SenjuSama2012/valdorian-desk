---
version: "2.0"
name: "Valdorian Desk Visual System"
description: "Warm editorial stationery default with composable 4-axis OKLCH coats, manifest-driven 9-slice DeskFrame plates, and museum-grade raster-first heraldic skins."
archetype: "Warm Crafted Stationery"
colors:
  canvas: "oklch(0.965 0.006 85)"
  surface: "oklch(0.992 0.004 85)"
  ink: "oklch(0.19 0.012 70)"
  inkMuted: "oklch(0.46 0.014 75)"
  border: "oklch(0.86 0.010 80)"
  accent: "oklch(0.49 0.16 262)"
  danger: "oklch(0.54 0.21 25)"
typography:
  fonts:
    display: "Newsreader"
    body: "IBM Plex Sans"
    mono: "IBM Plex Mono"
  sizes:
    h1: "1.875rem"
    h2: "1.25rem"
    body: "0.9375rem"
    caption: "0.75rem"
rounded:
  sm: "4px"
  md: "8px"
  lg: "12px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "36px"
registries:
  - "@shadcn"
---

# Valdorian Desk — Art Direction Contract (`DESIGN.md`)

## 1. Visual Theme & Atmosphere

Valdorian Desk is a calm, tactile, offline-first personal workspace built on a **4-Axis OKLCH Appearance Engine** (`Polarity × Paint × Skin × Circadian Phase`) plus two craft layers (`Frame Mode` and `Patina`), bound on `<html>` (`html.dark`, `data-paint`, `data-skin`, `data-phase`, `data-frame-mode`, `data-patina`, and for faction skins `data-faction-skin="true"` + `data-subfaction`).

- **Default Experience (User-Agnostic):** Opens in **Modern Minimalism / Neutral / Command Studio / Minimal Frame** (`Phase: off`, `Patina: 0`), combining **Warm Crafted Stationery** and **Editorial Broadsheet** calm with balanced daily-tool density.
- **Heirloom & Warhammer 40K Metamorphosis:** Switching to any of the **27 Warhammer 40K flagship skins** (or toggling **Heirloom Frame Mode** on Modern Minimalism) wraps primary surfaces in manifest-driven 9-slice `.webp` `<DeskFrame>` plates, subtle seamless patina overlays, painterly backdrops, embossed raster faction crests, and optional theme-matched Opening/Lock/Closing Ceremonies.

## 2. Color Palette & Roles

All coats live in modular CSS files under `src/styles/coats/` using **OKLCH Painter's Recipe** tonal ladders (`Recess -> Base -> Midtone -> Highlight -> Specular`) mapped cleanly onto semantic tokens:

| Token | Role | Light Default (Neutral) | Dark Default (Neutral) | Contrast Rule |
| --- | --- | --- | --- | --- |
| `--desk-bg` / `--room` | Canvas recess | `oklch(0.965 0.006 85)` | `oklch(0.155 0.010 260)` | Base surface |
| `--desk-surface` / `--paper` | Primary card/sheet | `oklch(0.992 0.004 85)` | `oklch(0.195 0.012 260)` | Distinct from `--desk-bg` |
| `--desk-surface-2` | Secondary well / muted pill | `oklch(0.945 0.007 85)` | `oklch(0.240 0.014 260)` | Recessed control well |
| `--desk-ink` / `--ink` | Primary copy & headings | `oklch(0.190 0.012 70)` | `oklch(0.955 0.006 250)` | `>= 4.5:1` WCAG AA vs bg & surface |
| `--desk-ink-soft` / `--ink-soft` | Secondary metadata & captions | `oklch(0.460 0.014 75)` | `oklch(0.710 0.014 255)` | `>= 4.5:1` WCAG AA vs surface |
| `--desk-border` / `--line` | Structural hairlines | `oklch(0.860 0.010 80)` | `oklch(0.310 0.014 260)` | `>= 3:1` on interactive controls |
| `--desk-accent` / `--mark` | Primary action & active focus | `oklch(0.490 0.160 262)` | `oklch(0.690 0.155 262)` | `>= 4.5:1` with `--desk-accent-ink` |
| `--desk-warn` | Warning / due / overdue | `oklch(0.510 0.155 45)` | `oklch(0.810 0.150 85)` | `>= 4.5:1` vs surface |

- **Circadian Phase (`data-phase`):** Optional `morning`, `afternoon`, `dusk`, or `nocturnal` hue/lightness tint applied via CSS custom property deltas (`--desk-phase-tint`, `--desk-phase-opacity`) without breaking contrast ratios or overriding Light/Dark polarity.
- **Board Column Accents:** Strictly 9 semantic OKLCH palette keys (`neutral`, `slate`, `indigo`, `sky`, `emerald`, `amber`, `coral`, `violet`, `rose`) tuned separately for Light and Dark modes — never arbitrary user hex strings.

## 3. Typography Rules

100% self-hosted offline fonts — **zero external CDN links** (`fonts.googleapis.com` is hard-banned by `scripts/ui-slop-check.mjs`).

- **Modern Minimalism & Core UI:**
  - `--desk-font-display`: `"Newsreader"` (bundled `@fontsource/newsreader`, optical editorial serif for Atelier/headers) or `"IBM Plex Sans"` (Command Studio).
  - `--desk-font-ui`: `"IBM Plex Sans"` (bundled `@fontsource/ibm-plex-sans`, 400/500/600).
  - `--desk-font-mono`: `"IBM Plex Mono"` (bundled `@fontsource/ibm-plex-mono`, 400/500, `tabular-nums` for timers, counters, priority ranks, word counts, and calendar grids).
- **Warhammer 40K Faction Skins:** Local SIL OFL `Cinzel` (`600`, `700`) and `Cormorant Garamond` (`500`, `600`, `700`) in `src/assets/fonts/` for heraldic mastheads and decree plaques; body prose stays crisp and legible.
- **Scale & Rhythm:** Respect `html[data-text="small"|"large"]`; prose line-height `1.65`; headings `text-wrap: balance`; zero unaligned numeric jitter on live clocks.

## 4. Component Stylings

- **Three Structural Skins (`data-skin`):**
  - `command-studio` (default): `12px` radius, calm elevation, geometric sans density.
  - `atelier`: `Newsreader` editorial display headings, crisp `1px` hairlines, `3px` corners, flat sheet hierarchy.
  - `monolith`: `0px` architectural cells, full-bleed hairline dividers, monospace uppercase micro-labels, high-contrast hover states.
- **Raster-First Craft (`<DeskFrame>` & Medallions):** Hero surfaces (Themes stage, Home masthead/decree, Lock screen, Lyceum writing folio, Focus Vigil card) wrap in `<DeskFrame>` backed by static `src/assets/manifest.json` `.webp` 9-slice plates, seamless paper/desk surfaces (`clean-matte`, `cotton-vellum`, `ruled-linen`, `parchment-scriptorium`, `slate-felt`), and patina tiles (`wood`, `bronze`, `marble`, `vellum`). Faction crests and ceremony medallions use Gemini-generated embossed `.webp` plates (`public/assets/crests/`), keeping inline SVG strictly for crisp `14–16px` monochrome `currentColor` icons.
- **Interactive States:** Every interactive control exposes distinct hover, `:active` tactile `1px` detent, visible `focus-visible` ring (`2px solid var(--desk-accent)` with offset), and disabled styling. Fixed modals portal to `document.body` (`max-h-[85vh]`, internal scroll) and register with `DismissStackProvider`.

## 5. Layout Principles

- Collapsible left sidebar + 3-slot top room header + room canvas + modular bottom `Desk Status Bar` + optional right `Agent Drawer`.
- Standard max width (`1280px`–`1600px`) with opt-in `Ultrawide Studio Mode` (`2200px`).
- **Zero nested cards-in-cards:** Use flat hairline dividers (`border-border`), recessed wells (`--desk-surface-2`), or subtle typography jumps inside a `<DeskFrame>` instead of stacking bordered rounded cards inside cards.

## 6. Depth & Elevation

- Minimal mode relies on subtle surface luminance steps (`--desk-bg` -> `--desk-surface` -> `--desk-surface-2`) and `1px` borders rather than heavy blurred drop shadows.
- Heirloom mode adds physical 9-slice frame borders (`border-image-source`), warm inset edge shading, and subtle low-opacity patina overlays — automatically suppressed under `html[data-perf="compat"]`.
- Overlays stack cleanly via `DismissStackProvider`: room canvas (`z-0`) < docked headers (`z-20`) < drawers & popovers (`z-40`) < portaled modals (`z-50`) < `AppLockOverlay` (`z-[60]`, portaled to `document.body`) < `CeremonyOverlay` (`z-[70]`, portaled to `document.body`, zero workspace data shown during lock/unlock).

## 7. Do's and Don'ts

- **Locked Signature Design Spell:** Manifest-driven 9-slice `<DeskFrame>` tactile framing paired with a crisp `1px` `:active` mechanical press detent and skippable theme-matched Boot/Lock/Close Ceremonies (`<= 850ms` boot/lock, `<= 250ms` user-quit, `0ms` on high-frequency keyboard surfaces like `Ctrl+K` and list navigation).
- **Hard Anti-Pattern Bans:**
  - Never ship generic neon purple-to-blue SaaS hero gradients or centered 3-card SaaS marketing templates.
  - Never use `transition-all` / `transition: all`, layout-property CSS animations (`width`/`height`/`top`/`left`/`margin`/`padding`), or blanket `will-change`.
  - Never use SVG `<feTurbulence>` noise filters or crude multi-polygon hand-coded SVG illustrations where a generated `.webp` asset belongs.
  - Never hotlink external fonts, images, or CSS from CDNs.
  - Never use raw `innerHTML` or unvalidated CSS strings in inline styles.

## 8. Responsive Behavior

- Reflow cleanly down to `320px` narrow panes / half-screen tiling windows with zero unintended horizontal page scroll.
- Use `dvh`/`svh` instead of raw `100vh`; preserve scrollable internal bodies inside all modals and drawers.
- Keep touch/pointer targets `>= 32px` on compact desktop toolbars and `>= 40px` on primary buttons; collapse the sidebar cleanly on narrow viewports.

## 9. Agent Prompt Guide (Quick Reference)

1. Read `src/styles/coats/` and `src/assets/manifest.json` before styling — never re-bloat `src/styles/globals.css` with per-faction hex blocks.
2. Add or update factions **only** in `src/faction/packs/<id>.tsx` + `src/faction/registry.ts` + `src/styles/coats/<id>.css` (zero parallel N-way switches).
3. Use `<DeskFrame>` and `<CoatPatinaOverlay>` for heirloom surfaces; verify every new `.webp` asset in `src/assets/manifest.json` and `node scripts/check-desk-assets.mjs`.
4. Animate strictly `transform` and `opacity`; guard every animation with `prefers-reduced-motion: reduce`, `html[data-faction-motion="off"]`, and `html[data-perf="compat"]`.
5. Keep `src/themeContrast.test.ts` (WCAG AA `>= 4.5:1` across all 12 Modern + 27 Faction × 4 Sub-Factions in Light & Dark) and `node scripts/ui-slop-check.mjs --full-tree` (`0` hard violations) passing on every PR.
