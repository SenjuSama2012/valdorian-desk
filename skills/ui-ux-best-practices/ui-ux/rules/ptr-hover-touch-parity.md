# Never Hide Essential Controls Behind Hover-Only States

Every action, tooltip, or preview revealed on hover must also be reachable via keyboard focus and touch devices (`@media (hover: hover)`).

## Why

Touchscreens have no hover state, and keyboard users cannot hover a mouse cursor. Hover-only row actions ("Delete", "Edit", "Copy") vanish completely on phones, tablets, and keyboard-only workflows (WCAG `1.4.13`).

## Rule

- Never hide essential row actions exclusively behind `:hover` — keep them visible on coarse pointers (`@media (hover: none)`), reveal them on `:focus-within`, or group them inside an always-visible `...` action menu button.
- Gate purely decorative hover highlights inside `@media (hover: hover) and (pointer: fine)` so touch taps do not leave sticky stuck-hover highlights behind.
- Make hover tooltips/popovers dismissible with `Escape`, hoverable (the pointer can move onto the popover without it disappearing), and persistent until dismissed or blurred (WCAG `1.4.13`).
