# key-index-when-list-changes

A list that can be inserted into, deleted from, or reordered uses `key={index}`. Omitting `key` is the same choice: React uses the index. The row at a position keeps the previous row's state after the list changes. It is quarantined because the page marks that key as the source of those bugs.

Source: https://react.dev/learn/rendering-lists
