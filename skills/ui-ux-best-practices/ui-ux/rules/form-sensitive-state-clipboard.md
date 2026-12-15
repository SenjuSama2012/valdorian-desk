# Handle Sensitive Form State and Clipboard Copy Safely

Never leak secrets, tokens, or PII into URL query strings, `localStorage`, browser history, or unannounced clipboard writes.

## Why

Query params land in server logs, `Referer` headers, and browser history. Unredacted client error banners and persistent clipboard secrets expose credentials to shoulder-surfing and local apps.

## Rule

- Send credentials and tokens in request bodies or headers (never `GET` query parameters), and keep sensitive form state in memory only (not `localStorage` / `sessionStorage`).
- Mask secret inputs by default with an accessible show/hide `<button type="button" aria-pressed={...}>` toggle; set `spellCheck={false}` and `autoCapitalize="none"` on token/code fields.
- Require explicit user gesture for clipboard writes (`navigator.clipboard.writeText`), surface a concise copied confirmation, and follow `skills/security-standards/SKILL.md` §6.15 for module-scope clipboard auto-clear timers when copying sensitive secrets.
