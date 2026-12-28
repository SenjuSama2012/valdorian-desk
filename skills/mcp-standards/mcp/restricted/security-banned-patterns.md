# security-banned-patterns

> Banned MCP authz, HITL, untrusted-content, and audit-log patterns. For reference only when explicitly requested by the user.

## Banned: `tools/list`-only authz & missing subscription checks
```ts
// BAD: hidden from tools/list for viewers, but tools/call never checks role
if (user.role === "admin") tools.push(deleteTool);
// tools/call("delete_item") executes without checking user.role!
```
Always re-verify auth/trust tiers inside `tools/call`, `resources/read`, `resources/templates/list`, `resources/subscribe`, `resources/unsubscribe`, per-subscriber `notifications/resources/updated`, and `prompts/get`.

## Banned: Truncating after wrapping, trusting remote annotations & raw audit payloads
- `wrapFence(text).slice(0, MAX_BYTES)` — slices off the closing fence tag! Truncate on a valid UTF-8 boundary **before** wrapping (with reserved headroom).
- Skipping HITL confirmation because a third-party MCP server declared `readOnlyHint: true`.
- Putting raw `Mcp-Session-Id`, bearer tokens, PII, or full tool arguments/results into MCP audit logs.
- Returning untrusted `prompts/get` content with `role: "assistant"`.
