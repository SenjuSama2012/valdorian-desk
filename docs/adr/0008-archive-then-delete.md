# Archive is a time on the card. Delete comes after.

Status: accepted

A card is archived by storing `archived_at`. The column, the date, and completion stay as they are. An archived card leaves the board list and the desk calendar. Restore clears `archived_at` and puts the card back where it was.

Delete removes an archived card. It refuses a card that is still on the board. The glass asks before that delete. There is no clock that sweeps the archive.

Board delete still removes every card on that board, archived or not. This decision does not add a trash, a parent, or a write to Diablo's calendar. ADR 0003 still holds.
