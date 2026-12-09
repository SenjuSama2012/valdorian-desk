<!-- SEED: established with the user before implementation; re-run /impeccable document once there's code to capture the actual tokens and components. -->

---
name: Valdorian Desk
description: The private desk Jahmal opens on. A short Home, then the room.
---

# Design System: Valdorian Desk

## Overview

**Creative North Star: "Two switches"**

The desk is a window he sits in. Home is a short display. A click opens the room. The look has two switches, and they do not have to match.

Colors are one switch. Six jobs change together. Paint is the other switch. Drawings and motion wear whatever colors are on. They do not bring a private color. Custodes is a paint, not a color set. Quiet is a paint with nothing drawn. Study is the calm color set until he names it. Gold and stone is a sample color set, not a filed palette.

The Themes room is how he reaches the switches. A button stays on every page. It opens that room. Back returns him to the page he was on. That is not a pop-out.

**Key Characteristics:**

- One user, a long sit. The eye has one place to land.
- Names change with the paint. Ids do not.
- A color he can throw away does not become a glossary word.
- Drawings wait. They will use a job, or the calm set cannot turn them down.

## Colors

Six jobs. One switch replaces all of them. Exact values are not settled. The sample chips in the Themes skeleton are not these values.

### Primary

- **Mark** ([to be resolved during implementation]): The one color that means this matters. The calendar edge. A confirm. Used once, not as a coat of paint.

### Neutral

- **Room** ([to be resolved during implementation]): The color behind everything.
- **Paper** ([to be resolved during implementation]): The thing he reads. Words sit on paper, not on the room color, so he is not reading gold on black.
- **Ink** ([to be resolved during implementation]): The words on the paper.
- **Line** ([to be resolved during implementation]): The quiet borders.
- **Wait** ([to be resolved during implementation]): The held write. A write has not reached the server.

### Named Rules

**The Job Rule.** A surface takes its color from a job. A drawing does not bring its own gold.

**The Once Rule.** Mark is used once on a screen. Its rarity is the point.

## Typography

**Display Font:** [to be resolved during implementation]
**Body Font:** [to be resolved during implementation]

**Character:** A serif for the room names, a plain sans for the small notes, so a long sit stays readable. The faces in the HTML skeletons were stand-ins on this machine. They are not the choice.

### Hierarchy

- **Title** ([to be resolved during implementation]): The one name the eye lands on. Home. Calendar. Themes.
- **Body** ([to be resolved during implementation]): The room names he clicks.
- **Label** ([to be resolved during implementation]): The small line under a name. Opens its room. Sample. Not filed.

### Named Rules

**The Readable Hour Rule.** Type is big enough to read for an hour. A coat name does not shrink to fit a badge.

## Layout

Home is a short display. The small Calendar grid is the place the eye lands. The other rooms are short doors. A click opens the room. The grid is numbers only.

Calendar, the room, puts the piles on the left. That list can fold. The calendar sits on the right. Talk to Diablo sits on the bottom edge, not on the days. Days and spans are not drawn until the glass. A span is a month, a week, or a day. That word is already in the glossary.

Themes puts one large preview of Home above two columns. Colors on the left. Paint on the right. Each list scrolls. The preview stays. A click on either column changes the preview. They mix. One preview, not two pages. Two pages would shrink the thing he is judging.

These placements are the pictures he accepted. They are not glossary words. ADR 0004 still does not place the rooms as language. This file places them as look.

## Elevation & Depth

Flat. A sheet on a desk. Depth is a paper sitting on the room color, and a mark on the edge of the thing that matters. No floating card. No pop-out. A pop-out on Home stays refused.

### Named Rules

**The Sheet Rule.** A surface is paper on the room. It does not lift off the desk to announce itself.

## Shapes

Paper is square, or nearly. A mark is a thin edge, not a pill and not a crest. The Themes button is a word in the bar, not an icon.

## Do's and Don'ts

### Do:

- **Do** change all six jobs with one color pick.
- **Do** let paint wear the current jobs. Custodes drawings, when they exist, use Mark. They do not ship their own gold.
- **Do** show the plain name when paint is Quiet, and the coat when paint is Custodes.
- **Do** keep the Themes preview large, and the two lists beside each other under it.

### Don't:

- **Don't** call Custodes a color set. It is paint.
- **Don't** call the calm color set Omarchy. Omarchy is how a color switch works. Both sets use it.
- **Don't** draw a pop-out on Home. The small calendar is the place itself.
- **Don't** put event lines on the small grid. He accepted the picture without them.
- **Don't** bake color and paint into one card. He has to be able to mix them.
- **Don't** treat the HTML skeletons, or the sample names Night, Bone, Tobacco, and Edge, as the system. They were there so he could click.
- **Don't** copy this costume into First Principles. A lesson may move. The look does not.

## Reference

Specs, mockups, icon sources, and the Hermes theme note go in `docs/design/`. Read `docs/design/README.md` before treating any of those files as the system.
