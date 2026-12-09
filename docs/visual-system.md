# Visual system

Proposed tokens for the default skin. Quiet is the paint: plain names, no drawings. Study is the calm color set these values fill, until he names it. `DESIGN.md` still has the jobs unresolved. This file does not replace it, and it does not add a color word to the glossary. The sample chips in Themes (Night, Bone, Tobacco, Gold and stone) are not this set.

A later Warhammer 40k faction pack is a separate theme layer. It swaps these tokens, and it may add a skin. The mechanics are not designed here. Placeholder swatches are below.

## Color

Six jobs, one switch. A surface takes its color from a job. Mark is used once on a screen: the calendar edge, or a confirm. It is a thin edge, not a coat.

The names in parentheses are the roles a usual palette would use. The job name is the one the desk already has.

| Job | Role | Hex | Use |
| --- | --- | --- | --- |
| Room | Background | `#e6e1d8` | The desk behind everything. |
| Paper | Surface | `#f7f4ee` | The sheet he reads. Widgets, doors, and the working room. |
| Ink | Text | `#1c1915` | Words on paper. |
| Ink, soft | Secondary text | `#5f584e` | The gist under a name. Still readable for an hour. |
| Line | Border | `#d4cdc2` | The quiet edge between room and paper. |
| Mark | Accent | `#1f4d42` | Once per screen. |
| Wait | Held write | `#7a7368` | A write that has not reached the server. |

State colors are not jobs. They do not fill a widget or a room. They appear as a word or a thin edge.

| State | Hex |
| --- | --- |
| Success | `#2a6b45` |
| Warning | `#7a4e12` |
| Danger | `#8e2f2f` |

## Type

IBM Plex Serif for the one name the eye lands on: Home, and the room he opened. IBM Plex Sans for the door names, the widget body, and the small line under a name. IBM Plex Mono for a time or a date. The sans and the mono are already in the app. The serif is the face `DESIGN.md` asked for and the skeletons did not choose.

A coat name stays at the same size as the plain name. It does not shrink to fit a badge.

| Step | Face | Size | Line |
| --- | --- | --- | --- |
| Title | Serif | 32px | 1.2 |
| Widget title | Serif | 22px | 1.25 |
| Body | Sans | 18px | 1.45 |
| Label | Sans | 15px | 1.4 |
| Time | Mono | 15px | 1.4 |

## Space and corner

The step is 4px. Use 8, 16, 24, and 32. The page inset is 32. The gap between widgets is 16. The padding inside a widget is 16. The bar uses 12 between its words.

Paper is square, or nearly. A widget, a door, and a control use a 2px corner. The room itself has none. No pill. No crest.

## The sheet

Two layers, and they do not lift.

Room is the desk, the full window. Paper sits on it: a widget, a door, the working room. The difference is the paper color against the room, plus a 1px line. No shadow. No pop-out. A widget is paper. It is not a card floating above the desk.

Mark is not a third layer. It is a 2px edge on the one thing that matters. Wait is ink turning to the Wait color, not a new surface.

Home is that sheet: doors and widgets, all paper, on the room. Opening a room replaces the dashboard with that room's sheet. The bar stays.

## Later

The faction pack swaps the Study tokens. Quiet and Study stay the default until he picks something else in Themes. The sets below are placeholders, not the pack.

## Faction placeholders

The other faction hexes in this section are still placeholders. Adeptus Custodes is taken from the local color palette reference folder (outside the repo). Those numbers are the 2019 community chart, not a Games Workshop measurement. The YouTube link is still pending.

Same roles as Study. Paper stays light and ink stays dark, so the words stay readable. Room and Mark carry the faction. Success, warning, and danger stay recognizable as state, shifted toward that faction. No skins, no drawings, no rules for how a faction is chosen.

Adeptus Custodes is the flagship swatch and sits first. This table is a color set. Custodes, the paint, is still the paint.

### Adeptus Custodes

Gold is the plate, parchment is the sheet, and the red cloth is the one mark. The chart has no green, so Success is not invented.

| Token | Hex | From |
| --- | --- | --- |
| Room | `#CEAE65` | Retributor Armour, the plate |
| Paper | `#D4D3A3` | Screaming Skull, called parchment in the pack |
| Ink | `#231F20` | Abaddon Black |
| Mark | `#991115` | Mephiston Red, the standard cloth, once |
| Warning | `#D7A767` | Ungor Flesh |
| Danger | `#EB2E28` | Wild Rider Red, hotter than the cloth so it is not Mark |
| Success | none | No green on this chart |

Sources for this set, and not for the other factions:

- `WarHammer 40K Reference Material/01-adeptus-custodes/colors.md`
- `WarHammer 40K Reference Material/01-adeptus-custodes/tokens/adeptus-custodes.json`
- `WarHammer 40K Reference Material/01-adeptus-custodes/swatches/` — the named chips, including `retributor-armour.png`, `screaming-skull.png`, `abaddon-black.png`, `mephiston-red.png`, `ungor-flesh.png`, `wild-rider-red.png`
- [Bolter and Chainsword, 2019 hex chart](https://bolterandchainsword.com/topic/352780-paint-color-hexadecimal-codes)
- [Liveries of the Legio Custodes](https://www.warhammer-community.com/en-gb/articles/e5pkuure/liveries-of-the-legio-custodes-during-the-horus-heresy)
- [Lexicanum, Adeptus Custodes](https://wh40k.lexicanum.com/wiki/Adeptus_Custodes)

`02-legio-custodes/` is the same plate and the same red cloth, plus Heresy variants. This table uses the 40k shelf. The `X Color Palettes (X Account - archéa)/` folder is screenshots and one video. It was not sampled for these numbers. The one image already in the Custodes shelf is `01-adeptus-custodes/user-supplied/guarding-the-emperor-warhammer-40k-lore.png`.

The Retributor set above is the default. The two sets under it are alternates he can pick on the paint side. Every hex below is a chart number, and the assignment to a token is a placeholder.

#### Dusk

Gray-purple. Room is the deep purple. The sheet stays pale so the words stay readable.

| Token | Hex | From | Placeholder |
| --- | --- | --- | --- |
| Room | `#471F5E` | Xereus Purple | yes |
| Paper | `#CDCEBE` | Pallid Wych Flesh | yes |
| Ink | `#231F20` | Abaddon Black | yes |
| Mark | `#7761AA` | Genestealer Purple | yes |
| Warning | `#D7A767` | Ungor Flesh | yes |
| Danger | `#EB2E28` | Wild Rider Red | yes |
| Success | none | No green on this chart | yes |

#### Black and gold

The desk is the black. The sheet stays parchment. The gold is the one mark.

| Token | Hex | From | Placeholder |
| --- | --- | --- | --- |
| Room | `#231F20` | Abaddon Black | yes |
| Paper | `#D4D3A3` | Screaming Skull | yes |
| Ink | `#231F20` | Abaddon Black | yes |
| Mark | `#CEAE65` | Retributor Armour | yes |
| Warning | `#D7A767` | Ungor Flesh | yes |
| Danger | `#991115` | Mephiston Red | yes |
| Success | none | No green on this chart | yes |

### Ultramarines

| Token | Hex | Placeholder |
| --- | --- | --- |
| Room | `#1a2433` | yes |
| Paper | `#f4f1e8` | yes |
| Ink | `#1a1c22` | yes |
| Mark | `#1e4b92` | yes |
| Success | `#2f6a4e` | yes |
| Warning | `#a6842c` | yes |
| Danger | `#8e3030` | yes |

### Blood Angels

| Token | Hex | Placeholder |
| --- | --- | --- |
| Room | `#2a1518` | yes |
| Paper | `#f6f0ea` | yes |
| Ink | `#1c1414` | yes |
| Mark | `#8e2434` | yes |
| Success | `#3d6b48` | yes |
| Warning | `#a67c3a` | yes |
| Danger | `#c43838` | yes |

### Imperial Fists

| Token | Hex | Placeholder |
| --- | --- | --- |
| Room | `#e2d2a4` | yes |
| Paper | `#fbf6e8` | yes |
| Ink | `#1c1912` | yes |
| Mark | `#8a6810` | yes |
| Success | `#2f6a3e` | yes |
| Warning | `#8a4b12` | yes |
| Danger | `#8e3030` | yes |

### Death Guard

| Token | Hex | Placeholder |
| --- | --- | --- |
| Room | `#1c2218` | yes |
| Paper | `#e8e4d4` | yes |
| Ink | `#1a1c16` | yes |
| Mark | `#6d7a3c` | yes |
| Success | `#2f6b48` | yes |
| Warning | `#8a5428` | yes |
| Danger | `#8a3030` | yes |

### Thousand Sons

| Token | Hex | Placeholder |
| --- | --- | --- |
| Room | `#1a1424` | yes |
| Paper | `#f3efe8` | yes |
| Ink | `#1a1620` | yes |
| Mark | `#6e3d92` | yes |
| Success | `#3d6b58` | yes |
| Warning | `#a67c3a` | yes |
| Danger | `#8e3058` | yes |
