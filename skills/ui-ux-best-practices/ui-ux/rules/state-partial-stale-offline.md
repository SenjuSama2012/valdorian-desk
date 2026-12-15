# Handle Partial, Stale, and Offline States Gracefully

Multi-query dashboards and local-first or network-backed UIs must surface partial failures, stale cached data, and offline status without blanking out usable content.

## Why

Failing an entire screen because one secondary widget timed out destroys user productivity; silently showing hours-old cached numbers misleads users into acting on stale state.

## Rule

- Isolate secondary widgets with per-section error boundaries and retry controls so healthy sections stay interactive.
- When serving cached/stale data during revalidation or offline mode, show a subtle non-blocking freshness or offline banner (`navigator.onLine` + failed fetch confirmation) and clearly indicate which actions require connectivity.
- Guard stale async responses with `AbortController` or request-sequence tokens so an older slow response never overwrites a newer query.
