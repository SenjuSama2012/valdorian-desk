# protocol-version-negotiation

> Negotiate MCP handshake versions leniently on unknown valid strings, validate `MCP-Protocol-Version` strictly post-init, and lock behavior with a 12-case Wire-Handshake Conformance Matrix.

## Contract

1. **Protocol era:** Rules below govern the MCP handshake era (`2024-11-05` through `2025-11-25`). Servers explicitly targeting a future stateless per-request versioning revision follow that revision's documented negotiation/error contract instead.
2. **`initialize` request (`params.protocolVersion`):**
   - Reject unparseable JSON with JSON-RPC `-32700` (HTTP `400`) and malformed JSON-RPC envelopes (missing `"jsonrpc": "2.0"`, missing `method`, invalid `id` type) with `-32600` (HTTP `400`).
   - Reject missing, empty `""`, whitespace-only, non-string, `> 64`-byte, or non-printable-ASCII `params.protocolVersion` with JSON-RPC `-32602` (HTTP `200` or `400` carrying the `-32602` envelope).
   - If the value is in the server's supported set, echo it verbatim with `200 OK`.
   - If it is any other valid non-empty, non-whitespace printable-ASCII string `<= 64` bytes (older e.g. `2024-11-05` or newer/future e.g. `2025-11-25`, `2099-01-01`), respond `200 OK` with the server's **latest supported** version (client decides whether to proceed or disconnect). **Never** reflect the unknown string verbatim in responses or raw logs.
3. **Streamable HTTP `MCP-Protocol-Version` header:**
   - On `initialize`: accept an **absent** header; if present and supported, negotiate via `params.protocolVersion`; if present and invalid/unsupported, reject with HTTP `400`.
   - Post-init: reject invalid, unsupported, or session-mismatched headers with HTTP `400`. When absent, assume `2025-03-26` **only** for stateless requests or sessions with no negotiated version `>= 2025-06-18`; active stateful sessions that negotiated `>= 2025-06-18` enforce their negotiated version or reject absent headers with HTTP `400` (never silently downgrade).
4. **Mandatory 12-case Wire-Handshake Conformance Matrix:**
   - *Stdio + Streamable HTTP `initialize` cases:* (1) omitted/missing, (2) empty `""` / whitespace `"   "`, (3) non-string (`123` / `null`), (4) oversized `> 64`-byte or non-printable-ASCII string (`-32602`, not reflected), (5) exact matched supported version, (6) older version (`2024-11-05`), (7) newer/future version (`2025-11-25`, `2099-01-01`).
   - *Streamable HTTP-only header cases:* (8) `initialize` with absent `MCP-Protocol-Version` header, (9) `initialize` with invalid/unsupported header (`400`), (10) post-init with absent header (stateless `2025-03-26` vs. stateful `>= 2025-06-18` no-downgrade / `400`), (11) post-init with valid matched header (`200`), (12) post-init with unsupported or session-mismatched header (`400`).
