Status: ready-for-agent

# Custodes visual identity

## Problem Statement

The desk can wear Custodes, and the research already holds the Retributor colors, the two alternate palettes, and the miniature's spear and eagle. The five door coats are finalized. Quiet is the only plain state. A builder can follow Quiet's 1px line, or the heavier frame, and can either leave the spear and the eagle undrawn or draw them.

## Solution

Custodes stays a paint. It composes with a palette. The frame is heavier than Quiet's line, and that frame is separate from Mark. The icon layer may carry a spear and an eagle for Custodes. Neither emblem is required. Surfaces may be gold plate, parchment, and gem inlay, using tokens the palette already has. Quiet is the only plain state, and it shows the plain names. Any other paint shows the coats that paint owns. The Custodes door coats are Vigil, Strategium, Scriptorium, Athenaeum, and Conclave. Themes keeps the word Themes on every paint.

The largest face is Home. Its title is one name. Its five doors are Focus, Boards, Lyceum, Library, and Chat. Calendar is a widget on that sheet, not a door. A widget is a paper card on Home. The focus sheet is the Focus room's sheet.

## User Stories

1. As the person at the desk, I want the finalized Custodes door coats to show on every paint except Quiet, so that the doors read Vigil, Strategium, Scriptorium, Athenaeum, and Conclave, and Quiet stays the only plain state.
2. As the person at the desk, I want Quiet to keep the plain room names, so that one paint stays the plain one.
3. As the person at the desk, I want a heavier frame on Custodes doors, widgets, and the Focus sheet, so that the plate reads as a frame and not as Quiet's hairline.
4. As the person at the desk, I want Mark to stay one thin edge, so that the frame does not spend Mark on every door.
5. As the person at the desk, I want a spear and an eagle to be allowed in the icon layer when the paint is Custodes, so that the order's devices can sit on the desk.
6. As the person at the desk, I want those emblems, when drawn, to follow the icon sizes and the stroke already used, so that they sit with the other icons.
7. As the person at the desk, I want gold plate, parchment, and gems to be allowed as surfaces, so that the miniature's materials can appear on the sheet.
8. As the person at the desk, I want a gem or a plate to take its color from the active palette, so that a surface does not invent a new color.
9. As the person at the desk, I want words and emblems on a dark Custodes room to stay the light paper color, so that Dusk and Black and gold stay readable.
10. As the person at the desk, I want another paint to keep its own coats, so that Iron Hands does not wear Aegis.
11. As the person at the desk, I want to switch the Custodes palette without switching the paint, so that Retributor, Dusk, and Black and gold stay color sets.
12. As the person at the desk, I want Custodes to suggest Black and gold and still let me pick another palette, so that the suggestion does not lock.

## Implementation Decisions

- Custodes is the paint. Retributor, Dusk, and Black and gold are palettes. They compose. Choosing a palette does not change the paint.
- The desk opens on Quiet and Retributor. Retributor is the hero swatch of the Custodes set. Black and gold is the flagship mood. Changing the paint to Custodes pre-selects Black and gold. That suggestion does not lock. Retributor is not selected again at that moment. Dusk stays on the chart and stays unused as a swatch for this mood.
- Quiet's frame is the 1px line between room and paper. Quiet is the only paint on that hairline.
- Every paint except Quiet uses a 2px frame on a door, a widget, and the Focus room's sheet. That is the rule the stylesheet already follows. The frame uses the border between room and paper. It does not use the mark token. Custodes is not the only paint on that frame.
- Mark is one 2px edge. On Calendar it is the selected day's edge. A confirm may be that edge instead. A screen has one of those, not both. The Custodes frame is not that edge. An emblem is not that edge.
- Mephiston Red may also sit on a cloak, a banner, or a secondary surface. That is a slight departure from keeping red to one accent. It does not fill parchment or paper, and it does not become the room. No new hex. The departure follows Imperial Iterator, "ADEPTUS CUSTODES: The Price of Guarding the Emperor" (https://youtu.be/RKBQ-NAQFog), where red cloth and banners cross near-black scenes.
- The five doors are Focus, Boards, Lyceum, Library, and Chat. Home is the sheet title, not a door. Calendar is a widget.
- The icon layer for Custodes may include a spear emblem and an eagle emblem. A desk with neither follows this file. Drawing one does not satisfy a requirement for the other, because neither is required. When drawn, both sit beside the Focus door name and beside the Focus sheet label, and only while the paint is Custodes. This exception to the ban on faction pictures stands for Custodes. Other factions stay under the ban until their own identity is specced.
- An emblem uses a 1.5px stroke, round caps and joins, no fill, no duotone, no bevel, and no shadow.
- An emblem beside a title or a door name is 24px. An emblem on an action is 20px. It does not replace the coat or the plain name.
- An emblem on paper uses ink. An emblem on the room uses the same color as the title on that room. It does not take the mark token, and it does not carry a private gold.
- Surfaces may be flat paper, parchment, gold plate, or gem inlay. They are permitted. A screen with none of them follows this file.
- Parchment uses the paper token. Gold plate uses the Retributor Armour token that palette already has: the room on Retributor, the mark on Black and gold. It is placed on the Focus door and the Focus sheet when the paint is Custodes and the palette is Retributor or Black and gold. Dusk has no gold token, so this file does not place gold plate on Dusk. A gem uses a token already on that palette. No surface adds a hex.
- Gems are inlay, 8px, filled with the palette's mark token. They are not an edge. Three places, and no others: the Focus door, the Boards widget, and the Focus sheet beside its label. On a door or a widget the gem sits out of the name's flow, 2px inside the top-right of the frame, so the coat stays on the same line as the other doors. The Focus sheet gem stays beside the label. The Calendar widget keeps the Mark edge and has no gem. Dusk's gem is Genestealer Purple. Black and gold's gem is Retributor Armour. No new hex.
- Home still has no pop-out. A gem or a plate does not lift a door off the sheet.
- The lede is the sentence under the room title. On Dusk and Black and gold, a title, a lede, and an emblem that sit on the room use the paper token. On Retributor, a title on the room uses ink. Text on a paper surface, including a door name and a widget name, uses ink.
- The Citadel chart still has no success green. The five values below are accepted. They are not chart numbers.
- Line `#6B7280`, a soft mid-gray for the frame between room and paper. Quiet's 1px frame uses it.
- Ink-soft `#6B6560`, a desaturated secondary ink. The hex is accepted.
- Wait `#D4A017`, amber for a held state.
- Success `#3D7A4A`, a muted green.
- Motion: an entrance is 200ms ease-out. A micro-interaction is 120ms ease-out. They share that ease. A lede starts 80ms into the entrance so the two overlap instead of queueing. Choreograph's rule is that overlap, not a second curve. These timings are accepted.

Retributor. Room `#CEAE65` Retributor Armour. Paper `#D4D3A3` Screaming Skull. Ink `#231F20` Abaddon Black. Mark `#991115` Mephiston Red. Warning `#D7A767` Ungor Flesh. Danger `#EB2E28` Wild Rider Red.

Dusk. Room `#471F5E` Xereus Purple. Paper `#CDCEBE` Pallid Wych Flesh. Ink `#231F20` Abaddon Black. Mark `#7761AA` Genestealer Purple. Warning `#D7A767` Ungor Flesh. Danger `#EB2E28` Wild Rider Red.

Black and gold. Room `#231F20` Abaddon Black. Paper `#D4D3A3` Screaming Skull. Ink `#231F20` Abaddon Black. Mark `#CEAE65` Retributor Armour. Warning `#D7A767` Ungor Flesh. Danger `#991115` Mephiston Red.

- Quiet shows the plain names on the rooms: Home, Focus, Boards, Lyceum, Library, Chat, and Calendar.
- Custodes owns these coats: Home Aegis, Focus Vigil, Boards Strategium, Lyceum Scriptorium, Library Athenaeum, Chat Conclave, Calendar Chronarium.
- The five door coats are finalized. Each keeps the 2px line frame. Focus is Vigil and carries the door gem. Boards is Strategium and its widget carries the gem. Lyceum is Scriptorium. Library is Athenaeum. Chat is Conclave. Quiet still shows the plain names.
- Themes has no coat. It shows the word Themes on Quiet and on Custodes.
- Any other paint shows its own coats. It does not show the Custodes coats. Quiet remains the only plain state.
- Iron Hands, in the clan's own words: Home Medusa, Focus Gorgon, Boards Clan, Lyceum Father, Library Vault, Chat Signal, Calendar Council. Medusa is the world, the Gorgon is the primarch's emblem, the Father is the Iron Father, and the Council is the Iron Council.
- Necrons, in the tomb's own words: Home Tomb, Focus Stasis, Boards Dynasty, Lyceum Cryptek, Library Crypt, Chat Canoptek, Calendar Aeon. A cryptek keeps the tomb's knowledge. A canoptek carries it. An aeon is their span.
- Aeldari, in the craftworld's own words: Home Craftworld, Focus Path, Boards Seer, Lyceum Bonesinger, Library Circuit, Chat Webway, Calendar Strand. The path is the life they walk. The circuit holds the dead. The strand is fate.
- Drukhari, in the kabal's own words: Home Kabal, Focus Raid, Boards Arena, Lyceum Haemonculus, Library Ossuary, Chat Splinter, Calendar Midnight. The haemonculus is their flesh-wright. Midnight is when the raid goes out.
- Black Templars, in the crusade's own words: Home Crusade, Focus Vow, Boards Marshal, Lyceum Oath, Library Reliquary, Chat Chapter, Calendar Campaign. These are the chapter's words for the war, the promise, the officer, the oath, the relics, the brotherhood, and the campaign.
- World Eaters, in the legion's own words: Home Pit, Focus Nails, Boards Warhost, Lyceum Brand, Library Skulls, Chat Howl, Calendar Rampage. The nails are the Butcher's Nails. The pit is their arena. The howl is the legion's cry, not a watch-word.
- Adeptus Mechanicus, in the cult's own words: Home Forge, Focus Rite, Boards Synod, Lyceum Schema, Library Noosphere, Chat Cant, Calendar Litany. The noosphere is their shared mind. The cant is how a priest speaks. The litany is the rite said over a machine.
- Dark Mechanicum, in the schism's own words: Home Schism, Focus Warp, Boards Coven, Lyceum Heretek, Library Blight, Chat Scrapcode, Calendar Unmaking. Scrapcode is their corrupted signal. Unmaking is the machine-cult's opposite of a litany.
- Local reference use of the faction's names, colors, and these two symbols is permitted on this desk. Official picture files stay out of the program. The emblems are drawn for the desk.
- The seam is the shell's paint and its palette. The face reads those and shows the frame, the coat that paint owns, and the on-room title color. Quiet shows the plain door name. An emblem is checked only when one is drawn. The test does not call a model and does not fetch.

## Testing Decisions

`src/seam.test.ts` checks behavior at the shell seam: the paint, the palette, the frame weight, the name on each door, and the title color on a dark room. It does not pass because Quiet's 1px frame is still present on a Custodes door, widget, or the Focus sheet. It does not pass because a Custodes coat is still on a paint that does not own it. It does not fail because the spear and the eagle are absent. It does not open a window to prove the stroke. It does not call a model or fetch a picture.

- Quiet paint, any palette: the five doors show Focus, Boards, Lyceum, Library, and Chat, and each door frame is 1px.
- Custodes paint, Retributor: the five doors show Vigil, Strategium, Scriptorium, Athenaeum, and Conclave. The Home title is Aegis. The Calendar widget is Chronarium. Each door frame, each widget frame, and the Focus sheet frame is 2px. A title on the room uses ink.
- Custodes paint, Black and gold: the room title, the lede, and an emblem on the room use `#D4D3A3`. The room color stays `#231F20`. The door, widget, and Focus sheet frames are 2px.
- Custodes paint, Dusk: the room title and the lede use `#CDCEBE`. The room color stays `#471F5E`. The same frames are 2px.
- Custodes paint, when an emblem is drawn: a title or door emblem is 24px, an action emblem is 20px, and the stroke is 1.5px with no fill and no shadow. A second paint does not show those emblems under this spec.
- A non-Custodes, non-Quiet paint does not show Aegis, Vigil, Strategium, Scriptorium, Athenaeum, Conclave, or Chronarium. Its doors show that paint's own coats.

## Out of Scope

- Repainting the room for a Shield Host. The cloak colors below are accepted. A white or purple room is not.
- A separate palette for each armour name on the 40k shelf.
- Heresy dress from the Legio shelf, beyond the note that it is not this palette set.
- Gold plate on Dusk. That palette has no gold token.
- Shipping a Games Workshop picture file inside the program.
- Building the emblems or the surfaces in this turn.

## Shield Host colors

Accepted for the cloak, not for the room. The opened Lexicanum page names the hosts and attaches no color. The five mappings below are the community note, used here as cloth only. The one added hex is White Scar, already printed on the chart. The other named hosts stay uncolored. This does not add a palette, and it does not retire Black and gold.

- Shadowkeepers: black armour, red cloak. The cloak on the Focus door uses Mephiston Red `#991115`. Abaddon Black is already the Black and gold room.
- Dread Host: black armour. The cloak uses Abaddon Black `#231F20` when the host is Dread Host.
- Aquilan Shield: purple cloth. The cloak uses Genestealer Purple `#7761AA` when the host is Aquilan Shield. The room does not become Dusk.
- White `#FFFFFF`, White Scar on the chart. It is the cloak token. It is not paper, and it is not ivory. The chart prints the same digits for Corax White.
- Solar Watch: the cloak uses that white when the host is Solar Watch. Recommendation, not applied: do not turn the room white.
- Emissaries Imperatus: gold armour is already Retributor Armour. The cloak uses that same white when the host is Emissaries. Recommendation, not applied: do not replace Black and gold with a white room.

A host is selected with `data-host` on the shell. With no host, the cloak stays Mephiston Red, which is the standing cloth.

## Further Notes

ADR 0006 still holds: Custodes is the paint, and the id does not change. The glossary gives each filed coat to Custodes and says another paint wears its own. Quiet shows the plain room names. Cite ADR 0006 for the paint, and this file for the ownership.

`DESIGN.md` says a drawing uses the current jobs and does not bring a private color. The spear and the eagle follow that. The standing note in `AGENTS.md` waives the research-pack caution for local use of names, colors, and these symbols. It does not waive the rule against putting official picture files in the program.

The YouTube source is Imperial Iterator, "ADEPTUS CUSTODES: The Price of Guarding the Emperor", https://youtu.be/RKBQ-NAQFog. The red-cloth rule cites it. The other rules do not depend on it.

Goldfish round 1 is `docs/specs/custodes-visual-identity.goldfish.md`.
