# Restore Focus in LIFO Order When Closing Overlays or Deleting Focused Items

Whenever a dialog, drawer, popover, menu, or focused list item closes or disappears, return focus deterministically to the trigger that opened it (or the nearest surviving sibling).

## Why

Dropping focus back to `document.body` forces keyboard and screen-reader users to `Tab` from the top of the entire page after every overlay interaction or item deletion.

## Rule

- Capture `document.activeElement` before opening an overlay; manage nested overlays on a **LIFO stack** so closing an inner dialog returns focus to the outer dialog before returning to the original page trigger.
- If the original trigger was removed from the DOM (e.g., deleting the currently selected list item), move focus to the next remaining item, or the previous item, or the list's empty-state heading/container (`tabIndex={-1}`).
- Restore focus after unmount/close animation settles without causing jarring page scroll jumps (`focus({ preventScroll: true })` when appropriate).
