# Support Pointer-Up Cancellation and Suppress Drag-Then-Click Activation

Trigger standard buttons on `click` (pointer-up inside target) so users can drag off to cancel, and suppress the trailing `click` event whenever a pointer gesture crosses a drag threshold.

## Why

Firing irreversible actions on `mousedown`/`pointerdown` removes the user's ability to abort a mis-click by moving the cursor away. Failing to suppress trailing `click` after dragging a card or timeline item opens or toggles the item unintentionally.

## Rule

- Use `onClick` (not `onMouseDown`/`onPointerDown`) for standard action buttons and links (WCAG `2.5.2` Pointer Cancellation).
- On draggable items (kanban cards, sortable rows, canvas nodes), track pointer travel distance from `pointerdown` (`Math.hypot(dx, dy) > 4`); if drag occurred, call `event.preventDefault()` / `event.stopPropagation()` on the subsequent `click` handler and reset the flag cleanly.
- Provide a keyboard alternative (Move Up/Down, Move to Column menu) for every drag-and-drop operation (WCAG 2.2 `2.5.7`).
