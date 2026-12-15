# Keep `:focus-visible` Indicators High-Contrast and Unobscured

Never remove `:focus-visible` outlines (`outline: none` / `outline-0`) without providing a clear replacement indicator, and ensure focused controls are never hidden behind sticky headers or footers (WCAG 2.2 `2.4.11`).

## Why

Keyboard users rely on the focus ring to know where they are on the page. Sticky top bars and bottom toolbars routinely cover newly focused controls during `Tab` navigation.

## Rule

- Style keyboard focus with `:focus-visible` (not suppressing `:focus` globally) using a `>= 2px` high-contrast ring (`>= 3:1` against adjacent backgrounds) with `outline-offset: 2px` so it stays visible even on filled buttons and in `forced-colors` mode.
- Set `scroll-margin-top` / `scroll-margin-bottom` (or `scroll-padding-block` on the scroll container) equal to or greater than sticky header/footer heights so keyboard-focused elements scroll fully into view.
