# Reveal Deep-Linked and Cross-Linked Items Across Active Filters

Jumping to an item via URL hash, query parameter, notification, or cross-link must reveal and focus the target even when an active list filter or collapsed section currently hides it.

## Why

Clicking a cross-link or opening a shared URL only to land on an empty or filtered-out list feels broken like a dead link.

## Rule

- When resolving a deep link (`#item-id`, `?selected=...`, or in-app cross-link), check whether the target item exists in the unfiltered dataset before reporting "not found."
- If an active filter, search query, or tab hides the target, automatically relax/switch the filter (or show a clear banner noting the filter was adjusted), scroll the item into view, and move focus/highlight to it.
- Keep shareable view state (active tab, selected item, search query) reflected cleanly in the URL where appropriate.
