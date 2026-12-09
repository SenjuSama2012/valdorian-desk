# A card has a slot. A column has an order.

Status: accepted

A move names the destination column and, when a slot is given, the place among the open cards there. No slot means the end of another column. A drop in the same column with no slot leaves the card where it is. Positions in that column are rewritten so the slot holds, including archived cards in their existing order.

A column moves the same way, by an index among the columns on its board. Renaming a column rewrites the copied lane on every card in it.

This decision does not make a column a status, and it does not add a history row. ADR 0008 still holds.
