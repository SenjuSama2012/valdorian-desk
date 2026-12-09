# Handoff

Read this before changing Valdorian Desk. Do not overwrite `docs/visual-system.md` unless the task names that file. `DESIGN.md`, `GLOSSARY.md`, and `docs/adr/` still name things.

## Branch

Repo: local scratch checkout (`valdorian-desk-test-grok`)

Local `master` contains `9180f55`, "Put the Quiet shell on Home and run the desk with Bun." That commit merged `bun-experiment`. The branch `bun-experiment` still exists and was not deleted. Nothing from this work has been pushed. Work after `9180f55` is still uncommitted.

## Bun

Bun 1.4.5 is at `~/.bun/bin/bun`. `bun.lock` is the lockfile. `src-tauri/tauri.conf.json` runs `bun run dev` and `bun run build`. The dev server is `http://127.0.0.1:1420/`. A production build (`tsc` then Vite) succeeded. The Tauri window opened on this machine and rendered Home. That run did not show a WebGL loss, a GPU process crash, or a SwiftShader failure. The older NVIDIA Wayland workaround, if it is needed again, is `__NV_DISABLE_EXPLICIT_SYNC=1` in front of the Tauri command.

## Three layers

Paint is the skin: surfaces, type, spacing, frame weight, and letter spacing. Quiet uses plain names and the Quiet lines. Any other paint shows the filed coats (Aegis, Vigil, Strategium, Scriptorium, Athenaeum, Conclave, Chronarium) and a heavier frame.

Palette is the color set. It only swaps the CSS variables on `.desk-shell`. Custodes palettes are Retributor, Dusk, and Black and gold. The eight newer paints each have one palette taken from Soka’s token files.

Iconography is the third layer. Lucide, stroke 1.5. Titles and doors are 24. Actions are 20. Themes is still a word, not an icon.

The suggested-coat map is `suggestedPalette` in `src/look.tsx`. Switching paint pre-selects that palette. Changing the palette does not change the paint. Default is Quiet plus Retributor.

## Files

- `src/look.tsx` — paint, palette, suggestion map, Quiet lines, coat names
- `src/Shell.tsx` — bar, Rooms menu, Themes word, title icon
- `src/shell.css` — scale, palettes, paint frame, hover and focus
- `src/Home.tsx` — doors and widgets
- `src/rooms.ts` — one room list and the Lucide icons
- `src/FocusRoom.tsx` — tasks, sitting note, status
- `src/App.tsx` — Boards and Themes
- `src/Writer.tsx` — Lyceum
- `src/Reader.tsx` — Library
- `src/ChatRoom.tsx` — Chat
- `src/Calendar.tsx` — Calendar
- `docs/ia-default-shell.md` — shell sketch
- `docs/research-notes.md` — desk patterns and the naming seats
- `docs/iconography.md` — Lucide sizes
- Soka’s shelves: local Warhammer 40K color palette reference folder (outside the repo)

## Quiet lines

| Phrase | Where |
| --- | --- |
| A short titulus | Bar, under the room name |
| A short memorandum | Focus door, widget, and sheet label |
| A private carrel | Library door and Library lede |
| No excerpt yet | Library, empty shelf |
| A brief scholium | Lyceum door and Lyceum lede |
| No incipit yet | Lyceum, empty draft |

Wax diptych and no marginalia yet were not used.

## Factions wired

From shelves `08` through `15`, each is a paint and suggests its own palette:

Iron Hands, Necrons, Aeldari, Drukhari, Black Templars, World Eaters, Adeptus Mechanicus (Mars), Dark Mechanicum.

Necrons had no dynasty hex. That palette uses the three chart paints in `09-necrons/tokens/chart-named-paints.json`. The other seven use the default or named token file on that shelf. Hexes were not invented past those files, except Necron text uses the chart’s near-black so words stay readable.

## Remains

An artistic pass. Icons on the smaller controls (column moves, month week and day). A Themes icon. Do not start those unless asked.
