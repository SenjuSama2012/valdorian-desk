# Use Custom `ease-out` for Enters/Exits — Never `ease-in` for UI Transitions

Choose easing curves based on motion physics: fast-start `ease-out` for entering, exiting, and user-triggered UI responses; `ease-in-out` only for elements already on screen moving to a new position; never `ease-in` on routine UI interactions.

## Why

`ease-in` starts sluggishly, making the interface feel laggy and unresponsive to user input. Default CSS `ease` or generic linear slides feel robotic compared to purposeful exponential/quartic `ease-out`.

## Rule

- **Enters, exits, menus, drawers, modals:** Use a crisp custom `ease-out` curve (e.g., `cubic-bezier(0.22, 1, 0.36, 1)` or `cubic-bezier(0.16, 1, 0.3, 1)`).
- **On-screen repositioning (tab indicator slide, toggle thumb):** Use symmetric `ease-in-out` or a critically damped spring.
- **Constant-rate progress bars / marquees / ambient continuous shaders:** Use `linear`.
