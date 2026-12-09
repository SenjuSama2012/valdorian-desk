# Default shell

A sketch of the information architecture for the Quiet shell. `DESIGN.md`, `GLOSSARY.md`, and `docs/adr/` still name things. This file does not replace them, and it does not set a color.

Quiet is the default. Plain names, no drawings. A later Warhammer 40k faction pack is a theme layer on this same shell: more paints, and skins, chosen in Themes. It is not designed here. It does not add rooms and it does not move the doors.

This sketch replaces the earlier landing in this file. He does not open on the calendar grid. Home is a dashboard. The old boxy grid was a skeleton. It is not the dashboard.

## Rooms

Home is the first screen. It is a dashboard, not a working room, and not the full calendar. The five doors stay on it. A click opens that room.

Themes is not a door. It is a word in the bar on every page. Back returns to the page that opened it. The room already has one large preview of Home and two lists under it, colors and paint. That shell stays. When the preview is brought up to date, it shows this dashboard, not the number grid.

Quiet shows the plain name. The coat is what Custodes shows. The id is never shown.

| Plain name | Id | Coat | Opens from |
| --- | --- | --- | --- |
| Home | home | Aegis | Launch |
| Focus | focus | Vigil | Door, and its widget |
| Boards | boards | Strategium | Door, and its widget |
| Lyceum | writing-desk | Scriptorium | Door, and its widget |
| Library | library | Athenaeum | Door, and its widget |
| Chat | chat | Conclave | Door, and its widget |
| Calendar | calendar | Chronarium | Its widget, and the switcher |
| Themes | themes | none | The word in the bar |

The running app still uses older labels. The launch surface is titled Focus, the doors say "The writer", "The reader", and "The calendar", and those ids are `writer` and `reader`. The shell uses the names in the table. Focus is a room on Home, not the map.

## Home, the dashboard

Home is a sheet of widgets, with the five doors on the same sheet.

A widget is a small card or a short doc. It shows off the app, or it shows where he is in it. It is not the room. A click on it opens that room.

Minimum on the first dashboard:

- The five doors: Focus, Boards, Lyceum, Library, Chat. Empty rooms stay reachable.
- The calendar preview. A short look at where he is in the month, not the piles, the spans, or Talk to Diablo. A click opens Calendar.
- One widget each for Focus and Boards, once those rooms have something to show: the gist, and one or two cards. A click opens that room. Lyceum, Library, and Chat get a widget when they have something to show. Until then the door is enough.

Widgets are the extensible unit. A new room or a new feature ships a widget. Home lays the widgets out. It does not get a new layout, and the bar does not gain a button. The same registry that lists a room can carry its widget: id, plain name, and the short thing the card shows. No widget means the door still works.

## Navigation

One word bar, plus the doors on Home. Not a sidebar. Not a command palette.

A sidebar would sit beside every room and fight the sheet: Calendar already uses the left side for piles, Themes already uses two lists under the preview. A top bar of one link per room will shrink or wrap once a room is added, and a coat name has to stay readable for an hour. A command palette hides the doors he already has.

The bar is the same on every page. It holds four things, and only these:

- The plain name of the current room (the coat, when the paint is Custodes).
- Back. From a room, Back returns to Home. From Themes, Back returns to the page that opened it, which is what the room does now.
- The room switcher. One control. It lists every door plus Calendar and Home. It does not list Themes.
- Themes. A word, not an icon.

Inside a room, that room's own tools sit on the sheet. Columns, cards, spans, piles, and the theme lists are not items in the shell. Reaching everything in a room means opening the room. The shell only changes which room is open.

## Adding a room

One registry. Home's doors, Home's widgets, and the switcher all read it. An entry is an id, a plain name, a coat, a one-line gist, whether it is a door on Home, and whether it ships a widget.

A new room is a new entry and a new view. The bar does not change. The doors stay the five unless an entry is pinned. The switcher shows the whole registry. A widget, if the entry has one, appears on the dashboard without a redesign of Home.

Themes stays out of the registry of doors. A new theme is a paint or a skin in Themes, not a room.

## First use

1. He opens the desk and lands on Home. The dashboard is the first thing he sees: doors, and widgets. The calendar preview is one widget. Themes is available and is not the task.
2. He clicks the calendar widget. Calendar opens: piles on the left, the calendar on the right, Talk to Diablo on the bottom edge.
3. That is the first meaningful action. The other first step, if the work is the board, is the Boards door or the Boards widget. Same bar, same Back to Home.
