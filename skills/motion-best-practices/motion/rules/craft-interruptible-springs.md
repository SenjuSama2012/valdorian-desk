# Keep Transitions Interruptible and Prefer Physics Springs for Retargetable UI

Every state transition (hover, toggle, drawer open/close, gesture drag-release) must respond immediately if the user reverses or redirects it mid-flight — never lock input until an animation finishes.

## Why

Duration-based timers that ignore clicks until `onAnimationEnd` feel broken and sticky; interrupting a spring preserves velocity smoothly instead of snapping awkwardly.

## Rule

- Never set `pointer-events: none` on the whole app or ignore state toggles while a routine UI transition is in progress.
- For gestures, drawers, sheets, and shared-element transitions that can reverse mid-flight, prefer velocity-preserving critically damped springs (little or zero unintended bounce unless the chosen `DESIGN.md` archetype explicitly calls for playful bounce).
- In CSS transitions, rely on declarative state classes so toggling mid-transition smoothly reverses from the element's current interpolated position.
