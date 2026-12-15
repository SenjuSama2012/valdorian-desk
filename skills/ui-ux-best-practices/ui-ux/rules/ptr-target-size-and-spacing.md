# Meet WCAG 2.2 Target Size and Spacing Minimums

Interactive controls must meet WCAG 2.2 AA minimum target size (`>= 24x24px` CSS pixels, or adequate offset spacing) and aim for `>= 44x44px` on touch/coarse-pointer viewports.

## Why

Cramped `14x14px` icon buttons (close `×`, delete trash icons, filter chips) next to each other cause constant mis-taps on touchscreens and for users with motor tremor.

## Rule

- Ensure every interactive button, checkbox, radio, and icon action has at least a `24x24px` clickable hitbox on desktop and `44x44px` on coarse pointers (`@media (pointer: coarse)`).
- You can expand the clickable hitbox without bloating visual chrome by using an invisible `::after` pseudo-element (`inset: -8px`) inside a `position: relative` control while keeping adjacent hitboxes non-overlapping.
- Separate destructive controls (Delete, Discard) from primary actions (Save, Confirm) with clear spacing so accidental slips do not trigger data loss.
