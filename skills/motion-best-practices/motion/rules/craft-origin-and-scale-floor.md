# Anchor Popovers to Their Trigger Origin and Floor Entrance Scale at `>= 0.95`

Popovers, dropdowns, tooltips, and menus must emerge from their trigger edge (`transform-origin`) starting from `scale(0.95)` (never `scale(0)`), paired with opacity and a slight directional shift (`4–8px`).

## Why

Scaling UI chrome up from `scale(0)` at the center looks cartoonish and ungrounded, while `scale(0.95)` -> `scale(1)` anchored to the trigger feels crisp, tactile, and spatially attached.

## Rule

- Set `transform-origin` dynamically from the overlay's placement relative to its trigger (e.g., `top left` when opening below-right, `bottom center` when opening above).
- Start scale entrances at `0.95`–`0.97` (never `< 0.9` for menus/dialogs) with `opacity: 0 -> 1` over `140–200ms` custom `ease-out`.
- Give tactile buttons a subtle `:active` press detent (`scale(0.97–0.98)` or `1px` vertical shift matching `DESIGN.md`) only on non-disabled controls.
