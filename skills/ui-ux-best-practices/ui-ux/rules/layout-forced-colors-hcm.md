# Preserve Control Boundaries and Focus in Forced-Colors / High Contrast Mode

Ensure buttons, inputs, cards, selected states, and focus rings remain clearly visible when Windows High Contrast / `forced-colors: active` strips background fills and box shadows.

## Why

In `forced-colors` mode, the OS replaces `background-color` and drops `box-shadow`. Shadow-only buttons, background-only selected tabs, and `box-shadow` focus rings become completely invisible.

## Rule

- Give buttons, cards, and inputs a real border (even `1px solid transparent`) so `forced-colors` renders a crisp system border around every control boundary.
- Use `outline` (with `outline-color: transparent` fallback if using custom ring styling) rather than relying solely on `box-shadow` for `:focus-visible`.
- Mark active/selected tabs, checkboxes, and toggles with structural borders, check icons (`currentColor`), or `@media (forced-colors: active)` `Highlight` accents instead of background tint alone.
