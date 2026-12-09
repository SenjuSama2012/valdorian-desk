# Card history is append-only

Status: accepted

Each change to a card's title, column, position, date, time, description, type, completion, archive, Diablo mark, or reminder appends one row: the card, the time, the field, the old value, the new value, and the actor. The actor is the text `desk`. There is no user table.

A delete removes the card and those rows. The rows are not a feed on the board. ADR 0008 and ADR 0011 still hold.
