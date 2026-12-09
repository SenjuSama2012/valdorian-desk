# Valdorian Desk — Design System (`DESIGN.md`)

Valdorian Desk uses a single full-app **3-axis Appearance architecture** (`Mode × Paint × Skin`) bound on `<html>` (`html.dark`, `data-paint`, `data-skin`). Every surface—left navigation sidebar, top 3-slot room header bar, room canvas, controls/cards, modals/menus, and bottom Desk Status Bar—reads from one semantic Tailwind v4 + shadcn token contract in [globals.css](src/styles/globals.css).

## 1. The Three Orthogonal Axes

1. **Mode (Luminance):** `Light` | `Dark` | `System` via `next-themes` (`app-theme` in `localStorage`).
2. **Paint (Color & Gradient Layer — `data-paint`, persisted in `desk-paint`):**
   - **Quiet / Standard Palettes** (plain `GLOSSARY.md` room names, no faction coats or emblems): `neutral` (default), `study`, `midnight`, `emerald`, `amber`.
   - **Warhammer 40K Faction Paints** (Phase 5): flagship `custodes` and the other 8 factions in [coats.ts](src/coats.ts) (9 factions total), enabling coats and `--mark`-tinted monochrome SVG bar/header iconography.
3. **Skin (Structural Look & Feel — `data-skin`, persisted in `desk-skin`):**
   - **`command-studio` (default):** Rounded translucent surfaces (`12px–14px`), subtle ambient radial glow, tight geometric sans density.
   - **`atelier`:** Editorial IBM Plex Serif display headings, crisp `1px` hairlines, `3px` corners, flat sheet hierarchy.
   - **`monolith`:** Zero-radius architectural workbench, full-bleed hairline dividers, monospace micro-labels, high-contrast hover inversion.

`Paint` and `Skin` are freely mix-and-matchable across the entire app.

## 2. Core Semantic Token Contract

Defined on `:root` / `html.dark` / `html[data-paint]` / `html[data-skin]` in `src/styles/globals.css`:
- Surfaces & ink: `--desk-bg`, `--desk-surface`, `--desk-surface-2`, `--desk-ink`, `--desk-ink-soft`, `--desk-border`, `--desk-gradient`
- Accent: `--desk-accent`, `--desk-accent-soft`, `--desk-accent-ink`
- Structure & type: `--desk-radius`, `--desk-font-display`, `--desk-font-ui`, `--desk-font-mono`
- Mapped directly onto shadcn (`--background`, `--foreground`, `--card`, `--border`, `--primary`, `--sidebar`, `--sidebar-border`, `--sidebar-accent`) and Desk aliases (`--room`, `--paper`, `--ink`, `--ink-soft`, `--line`, `--mark`).

## 3. UI Review Gate (Impeccable)

Before shipping any room or shell change:
1. Verify all 3 Skins (`command-studio`, `atelier`, `monolith`) in both `Light` and `Dark` modes.
2. Run `impeccable critique` and `impeccable polish` (`docs/skills/full/impeccable/SKILL.md`) to catch hierarchy, contrast, spacing, and density regressions.
3. Keep `bun test` and `bun run build` (`tsc && vite build`) green with zero TypeScript overrides.
