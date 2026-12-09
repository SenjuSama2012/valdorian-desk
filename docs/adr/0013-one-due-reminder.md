# One due reminder, quiet when the card is done or archived

Status: accepted

A reminder is an optional number of minutes before the card's date and time. Empty means no reminder. A card with a date and no time has no reminder instant, so the lead stays unused until a time is set.

The desk shows the card once that instant has passed, while the card is open and still on the board. Completion and archive keep it quiet. Dismiss stores `reminded_at` so it does not show again until the date, the time, or the lead changes. The check uses the desk's local clock while the board is open. It does not talk to Diablo. ADR 0011 still holds.
