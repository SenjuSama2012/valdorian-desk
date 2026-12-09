# Operate UI beside another task

Use when the surface is a tool the person keeps open next to the real work (a game, a document, a call). Scanability beats decoration. Decide the pane split and build it; do not stop to ask when they already asked for a suggestion.

- Text-size controls scale type only. `zoom` or `transform: scale()` on the page box either overflows the window or leaves a dead strip when the scale changes. Gutter math that mixes visual pixels with CSS pixels snaps the panes. The layout box stays 100% of the window.
- A selected-item detail does not eat the list being scanned. Put it in the sparse pane. `flex: none` or `min-height: auto` on that detail expands the pane past the viewport and clips the text; give it `min-height: 0` and its own scroll.
- Split gutters pin only the edge pane and leave the grower at `flex: 1`. Fixing both sides to px leaves a void when the parent grows. Do not clear those inline widths from a click handler.
- Do not bind a click listener with a selector that also matches the document root. An attribute set on `html` for theming receives every bubbled click.
- Cap card art. `width: 100%` plus `aspect-ratio: 1` eats the column and overlaps the labels. Two columns of pair-cards, not three, when each card carries two labeled icons — a third column crushes the state words.
- Fast-scan state (have, need, ready) goes on the border, not only on the words.
