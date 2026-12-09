# Handoff for Frey

Paste the block below to Frey. The repo root is the Valdorian Desk repo. All of this lands under `docs/design/`. Do not edit `workspace-talk`. Do not push.

```
Frey, file the theme source for Valdorian Desk. Read DESIGN.md, GLOSSARY.md, and docs/adr/0005, 0006, and 0007 first. Those name Quiet and Custodes. Do not add color words to the glossary. A file you drop here does not replace DESIGN.md until it is accepted.

The two themes are Quiet and Custodes. Quiet is the clean base, built the Omarchy way: one color switch, six jobs, no private palette name. Custodes is the Warhammer 40K Adeptus Custodes direction. Do not call the calm color set Omarchy. Omarchy is how the switch works.

1. Export every mockup and every icon as PNG or SVG. One file per asset. Name the file for what it is, for example custodes-board-view or quiet-home. Put mockups in docs/design/mockups/ and icons in docs/design/iconography/.

2. Write a short theme spec in docs/design/themes/ as plain markdown. One spec can cover both themes if each theme has its own section. For each theme, state colors, fonts, border style, and the icon set. This spec is the primary artifact the coding agent will build against.

3. Drop your architecture note in docs/design/hermes/. That note is not the Hermes client and it is not Talk. Use it so Quiet and Custodes do not collide on assumptions.

4. In that note, keep this distinction. A skin means custom components and iconography baked in. A paint means a palette and CSS variable swaps. The base theme system has to support both modes. Quiet can be paint alone. Custodes can be a skin on top of a paint. A Custodes drawing uses a color job. It does not bring its own color.

5. Do not put these files anywhere else. The folders under docs/design/ are hermes, iconography, mockups, and themes.
```
