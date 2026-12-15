# Use Mutating HTTP Methods and Forward CSRF Tokens from UI Actions

Never trigger state-changing mutations via `<a href>`, `<img>`, or `GET` fetches; always use `POST`/`PUT`/`PATCH`/`DELETE` and forward the application's CSRF token header on cookie-authenticated mutations.

## Why

Prefetchers, link previews, browser extensions, and cross-site `<img>`/`<a>` tags can silently fire `GET` endpoints, causing unintended data changes or CSRF exploits.

## Rule

- Bind state-changing actions (delete, toggle, approve, sign-out) to `<button type="button">` or `<form method="post">`, never to `<a href>`.
- Include the configured CSRF token header (or hidden form field) on every state-changing `fetch` when session cookies are used.
- Server-side `SameSite` cookie attributes, Origin/Referer verification, and CSRF token generation/validation are governed by `skills/security-standards/SKILL.md`.
