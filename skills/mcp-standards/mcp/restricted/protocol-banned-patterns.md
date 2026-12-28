# protocol-banned-patterns

> Banned MCP protocol, negotiation, and transport patterns. For reference only when explicitly requested by the user.

## Banned: Hard-rejecting unknown `protocolVersion` on handshake-era `initialize`
```ts
// BAD: breaks newer/older clients (HTTP 400 on unknown valid string)
if (params.protocolVersion !== "2025-03-26") {
  return res.status(400).json({ error: "unsupported version" });
}
```
```ts
// GOOD: echo supported; fall back to latest supported on valid non-empty, non-whitespace <= 64-byte printable ASCII
if (typeof v !== "string" || v.trim().length === 0 || !/^[\x20-\x7e]{1,64}$/.test(v)) {
  return jsonRpcError(id, -32602, "invalid protocolVersion");
}
const negotiated = SUPPORTED.has(v) ? v : LATEST_SUPPORTED;
return jsonRpcOk(id, { protocolVersion: negotiated, capabilities, serverInfo });
```

## Banned: Logging to `stdout` on `stdio` transport or unauthenticated HTTP
- `console.log("MCP server started")` on `stdio` (corrupts JSON-RPC stream; use `console.error`).
- Binding Streamable HTTP to `0.0.0.0` or skipping bearer auth / `Host` / `Origin` checks (`Origin: null` must return `403`).
- Treating `Mcp-Session-Id` as authentication or downgrading an active `>= 2025-06-18` session to `2025-03-26` on absent `MCP-Protocol-Version`.
- Returning `isError: true` on `*/list` or `-32602` on malformed JSON-RPC envelopes (use `-32600`).
