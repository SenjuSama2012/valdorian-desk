# The desk calendar writes the card

Status: accepted

A day drop on the desk calendar writes the card's date. An hour drop writes the card's time, and the card already has a date. A card with both sits on that hour. A dated card with no time stays unscheduled. Setting a date leaves a simple card simple, so the simple card stays off the calendar.

The card is the calendar record. A note or a task stays in `calendar_events`, and those rows can be changed or removed. A date that is not a real day is refused.

This write stays on the desk. It does not reach the calendar Diablo keeps. ADR 0003 still holds for that server, and ADR 0004 still holds for Talk.
