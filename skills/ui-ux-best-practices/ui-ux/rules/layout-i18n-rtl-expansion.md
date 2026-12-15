# Use Logical Properties for RTL Support and Text Expansion Headroom

Use CSS logical properties (`margin-inline`, `padding-block`, `inset-inline-start`, `text-align: start`) and leave headroom for 30–40% longer translated labels.

## Why

Hardcoded `left`/`right` margins, fixed-width pill buttons, and tight single-line headers break immediately in RTL locales (`dir="rtl"`) and verbose translations (German, Finnish, Spanish).

## Rule

- Prefer `ms-*`/`me-*`/`ps-*`/`pe-*` (`margin-inline-start`, `padding-inline-end`, `border-inline-start`) over physical `ml-*`/`mr-*` for directional spacing and borders.
- Mirror directional icons (chevrons, back arrows, indent icons) in RTL while keeping non-directional symbols (checkmarks, media play buttons, clocks) unmirrored.
- Never hardcode fixed pixel widths on buttons, tabs, or form labels; allow wrapping or sensible `min-width` + `max-width` growth.
