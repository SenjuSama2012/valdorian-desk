# Enforce Semantic Design Tokens and WCAG AA Contrast

Use semantic color tokens defined in `DESIGN.md` (canvas, surface, ink, muted ink, border, accent, status) and maintain `>= 4.5:1` contrast for normal text and `>= 3:1` for large text and UI components.

## Why

Hardcoded hex values collide across light/dark modes, wash out muted labels and input borders, and cause visual drift across screens.

## Rule

- Bind components to semantic CSS custom properties (`--color-canvas`, `--color-surface`, `--color-ink`, `--color-ink-muted`, `--color-border`, `--color-accent`), favoring brand-tinted OKLCH neutrals over raw `#000000` / `#ffffff`.
- Verify contrast ratios for muted text, placeholder text, disabled vs. active controls, focus rings, and text over translucent/glass surfaces (`>= 4.5:1` body text, `>= 3:1` UI boundaries and icons).
- Never layer nested cards-in-cards with competing borders and shadows; use whitespace, hairline dividers, or subtle surface luminance steps to group content cleanly.
