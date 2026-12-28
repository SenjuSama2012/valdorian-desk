# schema-banned-patterns

> Banned MCP JSON Schema and partial-update patterns. For reference only when explicitly requested by the user.

## Banned: Multi-type arrays, `$ref`/`$defs`/`definitions`, and combinators
```json
{
  "type": "object",
  "properties": {
    "due_date": { "type": ["string", "null"] },
    "owner": { "$ref": "#/$defs/Owner" },
    "filter": { "anyOf": [{ "type": "string" }, { "type": "null" }] }
  }
}
```
Use flat single-type optional properties plus `"clear_due_date": { "type": "boolean" }` and explicit `properties: {}` on zero-arg tools.

## Banned: Omitted-field clearing & silently ignoring typoed keys
```ts
// BAD: omitted title wipes stored title; unknown clear_titl silently succeeds
record.title = args.title ?? "";
```
```ts
// GOOD: omitted = unchanged; reject conflicting value + clear_flag and unknown keys
if (args.title !== undefined && args.clear_title === true) {
  return toolError("Pass either title or clear_title: true, not both.");
}
```
Never rename/remove existing parameters or tighten enums in place.
