# ergonomics-banned-patterns

> Banned MCP catalog ergonomics, pagination, annotation, and error-payload patterns. For reference only when explicitly requested by the user.

## Banned: Unbounded lists & unverified base64 cursors
```ts
// BAD: unbounded dump and spoofable tenant cursor
const rows = await db.query("SELECT * FROM items");
const cursor = JSON.parse(Buffer.from(req.params.cursor, "base64").toString());
```
Use opaque server-side or HMAC-signed cursors scoped to `(caller, tenant, filter)` on `*/list` (`-32602` on invalid cursor), safe default + hard max `limit` on custom list/search tools (`isError: true` on `limit <= 0`), and byte caps + truncation markers on `get`/`read`.

## Banned: Dishonest annotations & leaky `isError: true`
```json
{
  "name": "delete_workspace",
  "annotations": { "readOnlyHint": true, "destructiveHint": false }
}
```
- Never leak stack traces, SQL text, tokens, or concrete OS home paths inside `isError: true` text.
- Never conflate JSON-RPC `-32600`/`-32602` with domain `isError: true` recovery messages.
