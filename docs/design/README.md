# Design reference

Source material for the Themes room. It is not the system.

`DESIGN.md` is the look. `GLOSSARY.md` is the language. `docs/adr/0005`, `0006`, and `0007` name the paints, the coats, and the Themes room. A file dropped here does not override those. Do not add color words to the glossary. Do not edit `workspace-talk`.

Custodes is the paint, not a color set. Quiet is the other paint. Omarchy, in `DESIGN.md`, is how a color switch works. It is not the name of a palette.

## Where to put a file

| Folder | Put this here |
| --- | --- |
| `themes/` | Theme specs. The Omarchy-style base, and the Adeptus Custodes direction, as written specs rather than pictures. |
| `mockups/` | Exports from FigCraft and ArtCraft Studio. One folder per export is fine. Keep the tool's name in the filename. |
| `iconography/` | Icon sources and notes for the Custodes drawings. Say which job a drawing uses. A drawing does not bring its own color. |
| `hermes/` | The theme note from the Hermes agent. This is not the Hermes client in `src-tauri/src/hermes.rs`, and it is not Talk. |

Leave a file as exported. Do not redraw it into `DESIGN.md` until the values are accepted.
