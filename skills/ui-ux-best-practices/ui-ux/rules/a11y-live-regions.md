# Announce Dynamic Status Changes with Pre-Mounted Live Regions

Announce async status updates, validation summaries, search result counts, and non-modal toasts via ARIA live regions mounted in the DOM before text is injected.

## Why

Screen readers frequently ignore `aria-live` containers that are mounted and populated in the exact same render frame, and overuse of `assertive` interrupts critical user navigation.

## Rule

- Mount the live-region container (`role="status"` / `aria-live="polite"` for routine updates; `role="alert"` / `aria-live="assertive"` **only** for urgent errors) persistently before inserting message text.
- Keep live-region announcements brief and human-readable (`"3 results found"`, `"Saved changes"`, `"Failed to save: network error"`).
- Do not place interactive buttons inside `role="alert"` without also offering a keyboard-reachable focus path (e.g., an Undo shortcut or dedicated toast region landmark).
