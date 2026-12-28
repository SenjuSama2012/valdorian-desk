# protocol-lifecycle-capabilities

> Advertise only live capabilities, sequence initialization cleanly, and keep JSON-RPC protocol errors strictly separate from tool-handler `isError: true`.

## Contract

1. **Capability honesty:**
   - Advertise each MCP capability **only** when backed by live, tested handlers: `resources`, `resources.subscribe`, `resources.listChanged`, `prompts`, `prompts.listChanged`, `tools.listChanged`, `logging`, `roots`, `sampling`, `elicitation`.
   - Never advertise unimplemented `sampling` or `elicitation` flags in v1 servers.
2. **Lifecycle & cancellation:**
   - Honor `notifications/initialized` sequencing (do not emit unsolicited post-init notifications prematurely).
   - Support graceful `notifications/cancelled` handling and clean shutdown without leaking background tasks or partial mutations.
3. **JSON-RPC vs. tool-execution error seam:**
   - **Protocol / SDK schema layer (JSON-RPC `error`):**
     - `-32700` Parse Error — unparseable JSON bytes.
     - `-32600` Invalid Request — malformed JSON-RPC envelope (missing `"jsonrpc": "2.0"`, missing `method`, invalid `id`).
     - `-32601` Method Not Found — unknown JSON-RPC method.
     - `-32602` Invalid Params — missing/empty/whitespace/non-string/`> 64`-byte/non-ASCII `protocolVersion`, unknown tool name, missing/non-object `arguments`, invalid `cursor` on `*/list`, or SDK-enforced schema-layer violations (`additionalProperties: false`, wrong JSON type, missing `required` property).
   - **Tool-handler layer (`result.isError: true`):** LLM-recoverable domain/tool-level validation, mutual exclusion (`<field>` + `clear_<field>: true`), unknown/typoed arg keys caught inside the handler, and runtime/business failures.
