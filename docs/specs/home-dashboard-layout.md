Status: ready-for-agent

# Home dashboard layout

The picture is the frame. Goldfish has not been run. Do not implement from this file until that report exists and this file has been updated from it.

## Problem Statement

Home is two piles. Five doors share one equal row, and Focus and Boards appear again as taller widgets. Calendar is a different shape. The sheet does not read as one surface. A side pane of links with a content well was refused. It is not this layout.

## Solution

Home is one grid on the sheet. Each room appears once. Focus is the large door on the left and holds the sitting line. Boards, Lyceum, Library, and Chat are four separate plates of one size. Calendar is the only widget and sits under Focus. A click opens that room. The bar keeps the Home title. This file does not add a second title.

The picture that closed this is the 960 by 512 frame. Quiet shows the plain names on that frame. Any other paint shows that paint's coats in the same boxes. Paint does not change the grid.

## User Stories

1. As the person at the desk, I want Focus to be the one large door, so that the eye lands there.
2. As the person at the desk, I want the sitting line inside that door, so that Focus is not a second card.
3. As the person at the desk, I want Boards, Lyceum, Library, and Chat to share one size, so that the right side is not a ragged row.
4. As the person at the desk, I want Calendar under Focus at the height of one of those doors, so that the mark stays an instrument and not the tallest block.
5. As the person at the desk, I want each room once, so that Boards is not both a door and a widget.

## Implementation Decisions

The files that may change are `src/Home.tsx` and the Home rules in `src/shell.css`. No other room changes.

The content box is 960 wide and 512 tall. The gap is 16. The sheet padding stays 32. Those are the spacing scale. Padding on every Home card is the same. Paint may thicken the frame from 1px to 2px. It may not change the card's box.

Focus is 472 wide and 336 tall, at the origin of that box. The name sits at the top of the plate. The sitting line sits under the name, in the body of the same plate. It is not a nested card.

The four doors are separate plates, not one panel with shared edges. Each is 228 wide and 160 tall. Boards is at 488, 0. Lyceum is at 732, 0. Library is at 488, 176. Chat is at 732, 176. Boards keeps one preview line inside that same height. A longer line truncates. It does not wrap, and it does not grow the card.

Calendar is 472 wide and 160 tall, at 0, 352. Its left edge is the one Mark, 2px. It has no gem.

When the window is narrower than 1024, the 960 box does not stay put and overflow. The grid stacks in the content width. Focus comes first, the full width, still 336 tall. The four doors are a two-by-two of equal plates, 160 tall, with the 16 gap. Calendar comes last, the full width, 160 tall. This is a stack, not a side pane.

The picture measured the open Quiet palette and no new token. Room is `#CEAE65`. Paper is `#D4D3A3`. Ink is `#231F20`. The plate line is the line token already set, at 1px, with a 2px corner. Mark is `#991115`. The picture set the names in IBM Plex Sans because IBM Plex Serif is not installed on this machine. That is not a change to the type stack.

Gold plate, the gems, the spear, and the eagle stay on the surfaces that already have them, and only while the paint is Custodes. Another paint does not wear them. They are not a second row.

The largest text this face holds is one name and one line on a secondary door, and the sitting line in Focus. The empty sitting line is the placeholder under the name: On the sheet, or the Quiet memorandum line. An open task does not replace it. The plate stays.

## Testing Decisions

The layout is the window face, judged by looking at the frame. A seam test does not open a window, does not call a model, and does not fetch. The existing shell seam, which reads paint and palette and the worn name, is not widened to hold box sizes. Reading that seam does not prove the grid.

A check of this face fails if Focus and Boards each appear twice, if the four doors do not share one width and one height, if Calendar is taller than those doors, or if the sitting line is a second card. Under 1024 the stack above is the rule. A check must not pass by leaving the 960 grid to overflow that window.

## Out of Scope

- Any room besides Home.
- A new Home title on the sheet.
- A new token, a new coat, or a host switcher.
- Option 1, the even pile that leaves Focus as one peer and leaves Focus and Boards twice.
- Option 3, Calendar as the tallest rail.
- A side pane, a content well, and a click-to-open row. That pattern was refused. It is not a quiet default.

## Further Notes

The glossary and the numbered decisions are in the repo. Quiet is the only plain state. Each paint shows only the coats it owns. Cite the Custodes visual identity spec for the frame and the mark. Its gems, spear, eagle, and gold plate belong to the Custodes paint. They are not another paint's coat. Do not edit that spec to make this grid.

Goldfish has not read this file. The next stage is that read. It is not implementation.
