# In fence

Copy these without a new package. If a page you open names a package that is not in `package.json`, stop.

The project style is `radix-nova`. Open `https://ui.shadcn.com/docs/components/radix/<name>`, not the Base UI path.

## Already copied

button, input, separator, sheet, sidebar, skeleton, tooltip.

## Opened and clear

| Piece | Why it fits | Stop if |
| --- | --- | --- |
| Card | Home door cards, Focus groups, a stat later. Page shows header, content, footer, and does not name an extra package.[4] | The CLI output names a new package. |
| Spinner | Chat thinking, save, board refresh. Page uses Lucide `LoaderIcon`, `cn`, and `animate-spin`.[5] | You are about to add ldrs or svg-spinners instead. Those stay outside the fence. |
| Skeleton | Already copied. Use it for a thread that has not loaded. | |
| Sheet | Already copied. Use it before any drawer package. | |

## Motion already installed

`tw-animate-css` is imported in `src/styles/globals.css`. Its license is MIT.[14]

Use, do not install:

- `animate-in` with `fade-in`, `zoom-in`, `slide-in-from-top`, `slide-in-from-bottom`, `slide-in-from-left`, `slide-in-from-right`
- `animate-out` with the matching `fade-out` and `slide-out-to-*`
- `duration-*`, `delay-*`, `ease-*`
- `accordion-down`, `accordion-up`, `collapsible-down`, `collapsible-up`, `caret-blink`

Those names are from the installed README at `node_modules/tw-animate-css/README.md`, not from a new download.

Room enter: `animate-in fade-in slide-in-from-top-2 duration-300`.

List row: the same, with `delay-75` on the second row only. Do not stagger a whole board.

Loading: spinner, or skeleton. Not a WebGL orb.

Respect `prefers-reduced-motion`. Drop transform and keep a short opacity change, or no motion.

## Not opened

The Radix index lists badge, tabs, dialog, dropdown-menu, empty, scroll-area, kbd, progress, popover, switch, checkbox, label, textarea, avatar, and item.[2]

Open that component's Radix page before copying it. This sitting did not. Chart and Calendar were opened and are not in fence. See `PACK.md`.

## Sources

[2] https://ui.shadcn.com/docs/components/radix/chart
    > "Beautiful charts. Built using Recharts. Copy and paste into your apps."
[4] https://ui.shadcn.com/docs/components/radix/card
    > "Displays a card with header, content, and footer."
[5] https://ui.shadcn.com/docs/components/radix/spinner
    > "import { LoaderIcon } from "lucide-react""
[14] https://raw.githubusercontent.com/Wombosvideo/tw-animate-css/main/LICENSE
    > "MIT License Copyright (c) 2025 Wombosvideo Permission is hereby granted, free of charge"
