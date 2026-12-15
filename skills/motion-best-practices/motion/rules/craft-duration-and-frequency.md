# Keep Routine UI Transitions Under `300ms` and High-Frequency Keyboard UI at `0ms`

Calibrate animation duration strictly to interaction frequency and travel distance: routine UI stays `< 300ms`, micro-interactions `100–180ms`, and high-frequency (`> 50x/day`) keyboard/command surfaces open with `0ms` entrance delay.

## Why

Slow 500–800ms transitions feel delightful once on a marketing page and infuriating the 40th time a power user opens a command palette or context menu.

## Rule

- **High-frequency (`> 50x/day`) keyboard UI (`Cmd+K`, context menus, quick switchers, keyboard list navigation):** `0ms` entrance delay and `<= 150ms` (or instant `0ms`) total transition.
- **Routine micro-interactions (buttons, checkboxes, hover/active states, small popovers):** `100–180ms`.
- **Modals, drawers, panels:** `180–280ms` enter, slightly faster exit (`140–200ms`). Never exceed `300ms` for standard app chrome.
