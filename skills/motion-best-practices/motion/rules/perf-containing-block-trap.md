# Avoid the `position: fixed` Containing-Block Trap

Never keep `transform`, `filter`, `backdrop-filter`, `perspective`, or `contain: paint` permanently set on an ancestor of `position: fixed` overlays, modals, or sticky headers — and portal fixed overlays to `document.body`.

## Why

Any non-`none` `transform`, `filter`, or `backdrop-filter` creates a new CSS containing block, silently turning `position: fixed` descendants into coordinates relative to that animated wrapper instead of the viewport.

## Rule

- Portal `position: fixed` dialogs, drawers, toasts, and tooltips to `document.body` (or use top-layer `<dialog>.showModal()` / Popover API).
- Clear residual `transform: translateY(0)` after entrance animations finish (`transform: none`) so static wrappers do not trap fixed children or sticky positioning.
