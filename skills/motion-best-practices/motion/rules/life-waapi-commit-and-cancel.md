# Clean Up Web Animations API (`element.animate`) Handles Safely

Cancel active WAAPI `Animation` objects on unmount or superseding triggers, and avoid leaving dangling `fill: "forwards"` animations holding compositor memory indefinitely.

## Why

Accumulating uncancelled `fill: "forwards"` animations leaks compositor state, overrides later CSS rule updates, and throws `InvalidStateError` if `commitStyles()` is called on a disconnected or `display: none` element.

## Rule

- Store the `Animation` returned by `el.animate(...)`, cancel previous conflicting animations before starting a replacement, and cancel in effect cleanup.
- Prefer updating the resting CSS class/inline style on `finish` (or checking `el.isConnected` before `animation.commitStyles()`) followed by `animation.cancel()` instead of leaving indefinite `fill: "forwards"` locks.
