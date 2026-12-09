# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Already decided in docs/adr/0001-the-brain-and-the-glass.md. The brain is Rust. The glass is Vite, React, and TypeScript. Not the Omarchy kit. Not reopened here.

## Users

Jahmal is the only user. He opens the desk on his own machine, sees a short Home, and clicks into a room.

## Product Purpose

Valdorian Desk is the desk he opens on. Home is the short display. A click opens the room, and the room holds the full thing. Success is that he can sit in it and find the room without hunting.

## Positioning

One calendar, the one Diablo keeps, not a second copy. A write to that calendar does not leave until he confirms. Empty rooms still open. A neighboring desk app that keeps its own calendar, or that refuses to open an empty room, is not this product.

## Operating Context

He uses it as a window on his machine. The glass inside that window is web tech. It is not a website he opens in a browser, and it is not a phone app. Boards, in the product, is his kanban. The Hermes board we build with is not that room.

## Capabilities and Constraints

Home holds Focus, Boards, Lyceum, Library, Chat, and a small grid of Calendar. The ids and the plain names are in GLOSSARY.md. A coat is the name a place shows when the Custodes paint is on. When that paint is off, the plain name shows. The id never changes.

Calendar is the room the small grid opens. It is Diablo's calendar. A span is a month, a week, or a day. Talk to Diablo is a talk inside Calendar. It is not Chat, and it is not mail. Mail waits.

Colors, and the jobs those colors fill, are not glossary words. They belong in the look file.

Open, and not to be invented:

- What the three calendar piles hold.
- How agents sit in each room.
- A custom color he builds himself. Later. Not this plate.
- Themes as a room word. Wanted. Not in the glossary until he sends that word to Gabiru.

## Brand Commitments

The desk is named Valdorian. That name is his, and it refers to the Adeptus Custodes and the older name Legio Custodes. The name is binding. The visual world is not this file.

## Evidence on Hand

GLOSSARY.md and docs/adr/0001 through 0005 are the filed words. There is no glass yet. No other users, no testimonials, and no public page. Do not invent them.

A local folder of color palette reference cards sits outside the repository. Those cards are a well for later color sets. They are not product evidence.

## Product Principles

- One user. The desk is private. It is not handed out.
- A new noun the glass shows has to be in the glossary first.
- A click opens that room, even when the room is empty.
- A write to Diablo's calendar waits until he confirms.
- A lesson may move to First Principles. The look of this desk does not.
