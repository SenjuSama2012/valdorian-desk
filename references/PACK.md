# Desk UI pack

For Grok. Filed 3 Dec 2026. References, not a theme and not an install list.

## Fence

Do not add a package unless a task names it. The glass already allows Tailwind v4, Radix, class-variance-authority, `cn`, `tw-animate-css`, lucide-react, and next-themes. `components.json` is `radix-nova`. Use the Radix docs path, not Base UI.

Do not `npm install` anything in `components/animation-candidates.md`. Those are candidates to name later.

Paid kits stay out. Commons Clause stays out. A proprietary grant stays out. See `components/registries.md`.

Light and dark are the only themes. Faction paints stay parked. Do not turn the color cards into a new theme.

Home stays a short display. The dense dashboard shots are a parts bin, not a layout to paste onto Home.

Fun motion has to respect `prefers-reduced-motion`. That is a desk rule, not a library.

## Already in the glass

Shell: collapsible icon sidebar, header, status bar stub (play, volume, a fixed timer).

Home: a short grid of door cards, plus a small calendar widget.

Focus: a checklist with an add field.

Boards: columns, cards, and pointer drag already in `App.tsx`. Do not add a drag library.

Calendar: its own month, week, and day, with draggable events. Do not replace it.

Chat: threads and a composer. No thinking state yet.

Library: shelf, notes, highlights. Writer: the writing desk.

shadcn source already copied: button, input, separator, sheet, sidebar, skeleton, tooltip.

`src/styles/globals.css` already imports `tw-animate-css`.

## What to copy now

Only pieces whose page was opened and did not name a new package.

- Card. Header, content, footer. No extra package on the page.[4]
- Spinner. Lucide `LoaderIcon`, `cn`, and `animate-spin`. No extra package.[5]
- Enter and exit motion that is already installed: `animate-in`, `fade-in`, `zoom-in`, `slide-in-from-*`, `duration-*`, `delay-*`, `accordion-down`, `accordion-up`, `collapsible-down`, `collapsible-up`, `caret-blink`. Read the installed README at `node_modules/tw-animate-css/README.md`. License of that package is MIT.[14]

The Radix index lists more components (badge, tabs, dialog, empty, scroll-area, kbd, progress). Their install pages were not opened this sitting. Open the Radix page before adding one. Stop if it names a package that is not already in `package.json`.

Do not add these, even though the docs list them:

- Chart. The page says it is built using Recharts, and the sample imports `recharts`.[2] Recharts itself is MIT, and it is still a new package.[29]
- shadcn Calendar. The page says it is built on React DayPicker.[3] The desk already has Calendar. Do not replace it.

## Rooms

Shell. Steal the quiet icon rail from `layout/Love This Alot lol.jpeg` and `layout/HYl-pU-W0AAirhJ.jpeg`. Do not add a second nav. The status bar can use the spinner and a short fade. Do not build a music app.

Home. Keep the short grid. Steal the soft card, the clock chip, and a one-line gist from the light planner. Do not paste the Tessera frame (`layout/HYSnsKUWYAAwUZ-.jpeg`) onto Home. Stat cards and charts are later widgets, not the home layout.

Focus. Steal grouped rows, a count, and the enter-to-save hint from the light planner. A list enter can be `fade-in` plus `slide-in-from-top-2`. Auto-animate is the candidate if that is not enough.[17]

Boards. Steal column chrome and counts. Drag already exists. Do not add a drag library. The `dnd-kit` org URL returned 404 this sitting, and it was not filed.

Calendar. Steal the month grid and the selected-day mark from the light planner as a look only. Keep the existing room.

Chat. The gap is a thinking state. In fence: spinner and skeleton. The candidate, still outside the fence, is thinking-orbs.[18]

Library. The gray frame's document tree is a pattern for a shelf, not a product to copy. Writer wants the paper surface, not a marketing text effect.

## Color

The ten cards in `color/` are user-supplied. Roles and the featured hexes that agreed with the printed RGB are in `color/NOTES.md`. Re-read the jpeg before writing CSS. Do not install them as a theme.

## Layout

Notes on the four frames and the one component shot are in `layout/NOTES.md` and `components/` is for catalogs, not for that jpeg. The component jpeg stays where the user put it.

## Sources

[2] https://ui.shadcn.com/docs/components/radix/chart
    > "Beautiful charts. Built using Recharts. Copy and paste into your apps."
[3] https://ui.shadcn.com/docs/components/radix/calendar
    > "The Calendar component is built on top of React DayPicker"
[4] https://ui.shadcn.com/docs/components/radix/card
    > "Displays a card with header, content, and footer."
[5] https://ui.shadcn.com/docs/components/radix/spinner
    > "import { LoaderIcon } from "lucide-react""
[14] https://raw.githubusercontent.com/Wombosvideo/tw-animate-css/main/LICENSE
    > "MIT License Copyright (c) 2025 Wombosvideo Permission is hereby granted, free of charge"
[17] https://raw.githubusercontent.com/formkit/auto-animate/master/LICENSE
    > "Copyright 2022 FormKit Inc. Permission is hereby granted, free of charge"
[18] https://raw.githubusercontent.com/Schoolees/thinking-orbs/main/LICENSE
    > "Copyright (c) 2026 Jakub Antalik Permission is hereby granted, free of charge"
[29] https://raw.githubusercontent.com/recharts/recharts/master/LICENSE
    > "Copyright (c) 2015-present recharts Permission is hereby granted, free of charge"
