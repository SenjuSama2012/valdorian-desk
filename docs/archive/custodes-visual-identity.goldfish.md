# Goldfish, Custodes visual identity

Round 1. Three readers ran. They read `docs/specs/custodes-visual-identity.md` only. They did not edit it.

Fence: Custodes paint, its three palettes, the frame versus Mark, the spear and the eagle, surfaces that use tokens the palette already has, and which paint owns which coats. Not code. Not other factions' coat lists. Not Shield Host colors. Not Heresy dress. Not official picture files. Not a new hex.

## Findings

1. **Major.** The spear and the eagle are required, optional, and one device is enough. The story and the seam put both on the face. The decisions and the test say the layer may carry them, and that a spear or an eagle may be present. Building them is out of scope this turn. Naive, skeptic, and hostile.
2. **Major.** An emblem cannot be the Mark. Mark is one 2px edge. An emblem is an unfilled 1.5 stroke. Giving the emblem the Mark makes one mark with two widths. Skeptic and hostile.
3. **Blocker.** Mark never names its target. "The one thing that matters" has no example, so the emblem rule has nothing to attach to. Naive.
4. **Blocker.** Entering Custodes selects two palettes. Retributor is the default, and Black and gold is pre-selected on the same paint change. Hostile. The naive reader filed the open-already-on-Custodes case as major. Same hole.
5. **Blocker.** Dusk and Black and gold have no numbers in the file. The sentence says to keep chart numbers the file does not contain. Naive.
6. **Major.** Home has five doors and seven coats, and the test calls Aegis a Home door. The five doors are not named. Naive and hostile.
7. **Major.** "Widget" and "the focus sheet" are unnamed. The focus sheet can be read as the Focus room or as whichever sheet is open. Naive and hostile.
8. **Major.** Gold plate and parchment may each take room or paper, so a dark room can be called gold plate. Naive and hostile.
9. **Major.** An emblem beside a light title on a dark room stays Ink, which is the dark text color. Hostile.
10. **Major.** The frame has no color, so every door frame can be painted with the mark token and still "not count as the Mark." Hostile.
11. **Major.** On a dark room the rule covers a title and a lede, and the only test is Black and gold. Dusk can stay dark. "Lede" is undefined. Door names are not classified as room or paper. Naive and hostile.
12. **Major.** Themes has no coat, and plain names are only for Quiet, so Themes has no legal label on Custodes. Naive and hostile.
13. **Blocker.** A paint other than Quiet or Custodes has no legal door name. Plain names are Quiet's. Custodes coats are forbidden. This file does not name the other coats. The title still has to hold one name. Hostile.
14. **Major.** The coat check passes if only the Home door says Aegis. Focus can keep a plain name. Hostile.
15. **Major.** The frame check passes if only the Retributor door is 2px. Widgets and the sheet can stay 1px. Hostile.
16. **Major.** A 20px emblem is both beside the name and beside an action. Hostile.
17. **Nit.** Emblem stroke and sizes have no unit. The frame is in px. Naive and hostile.
18. **Nit.** A Retributor title on the gold room has no color rule. Hostile.

The skeptic's note that the spec needs to exist is not a hole. The file says the colors and the devices already exist apart, and this file is how they sit together.

## Resolution

1. Fixed. The emblems are permitted. A Custodes desk with neither emblem follows the file. A spear does not stand in for the eagle. Drawing them is still out of scope this turn.
2. Fixed. An emblem is never the Mark. It stays an unfilled 1.5px stroke.
3. Fixed. Mark is the selected day's edge on Calendar, or a confirm, and still only one of those on a screen.
4. Fixed. The desk opens on Quiet and Retributor. Retributor is the flagship swatch of the Custodes set. Changing the paint to Custodes pre-selects Black and gold and does not lock. Those are not two selections at once.
5. Fixed. The three palette tables are now in the file. No new hex.
6. Fixed. The five doors are Focus, Boards, Lyceum, Library, and Chat. Home's title is Aegis. Calendar is a widget and shows Chronarium. There is no Home door.
7. Fixed. A widget is a paper card on Home. The focus sheet is the Focus room's sheet.
8. Fixed. Parchment uses the paper token. Gold plate uses the Retributor Armour token that palette already has: the room on Retributor, the mark on Black and gold. Dusk has no gold token, so this file does not place gold plate on Dusk. Surfaces are permitted, not required on every screen.
9. Fixed. An emblem on the room uses the same color as the title on that room. On Dusk and Black and gold that color is the paper token. On paper, the emblem uses ink.
10. Fixed. The frame uses the border between room and paper. It does not use the mark token.
11. Fixed. The lede is the sentence under the room title. Door names and widget names sit on paper and use ink. Dusk is in the dark-room test with Black and gold.
12. Fixed. Themes keeps the word Themes on every paint. It is not a room coat, and it is not a plain-name exception for the rooms.
13. Handed. A paint with no coat list yet still needs one name on a door. This file forbids the plain name and forbids the Custodes coats, and it does not name the other coats. That choice is the user's.
14. Fixed. The Custodes test names each door's coat, the Home title, and the Calendar widget.
15. Fixed. The Custodes test measures the door, the widget, and the Focus sheet on Retributor, Dusk, and Black and gold.
16. Fixed. 24px sits beside a title or a door name. 20px sits on an action.
17. Fixed. Stroke and sizes are in px.
18. Fixed. On Retributor, a title on the room uses ink.

## Handed

What does a door show on a paint that is not Quiet and not Custodes, until that paint's own coats are named? Plain names, a blank, and the Custodes coats each break a sentence already in the file. No answer was written.
