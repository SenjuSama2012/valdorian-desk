---
name: idiomatic-mcp
description: "Use when designing, writing, or reviewing MCP servers, transports, tool catalogs, or client adapters. Idiomatic MCP floor, not a second catalog."
---

# Idiomatic MCP

MCP servers stay interoperable and safe only when handshakes negotiate down, schemas stay flat, bounds stay explicit, and every call re-verifies trust.

## When to Use

Any MCP server, `stdio`/Streamable HTTP transport, `initialize` handshake, `tools/list` schema, `tools/call`, `resources/*`, `prompts/*`, or MCP client protocol adapter edit, review, or refactor.

## Floor

- **Protocol & Transport:** In the MCP handshake era (`2024-11-05`–`2025-11-25`), echo supported `params.protocolVersion` or fall back to the server's latest supported version with `200 OK` on unknown printable-ASCII strings `<= 64` bytes (never reflecting them); reject missing/empty/whitespace/non-string/`> 64`-byte/non-ASCII values with `-32602`, unparseable JSON with `-32700`, and malformed envelopes with `-32600` (`400`). Route `stdio` logs strictly to `stderr` with streaming pre-`\n` byte caps. On Streamable HTTP, bind `127.0.0.1` (or opted-in RFC 6598 CGNAT VPN), require constant-time bearer auth, enforce exact `Host`/`Origin` (`403 Forbidden`, `Origin: null` rejected), bind `Mcp-Session-Id` to the principal (`403` cross-principal, `404` unknown/expired), and enforce body/depth/SSE/batch bounds. Advertise only implemented capabilities; verify via an automated **Wire-Handshake Conformance Matrix**.
- **Schemas & Evolution:** Keep tool `inputSchema` root `"type": "object"` with explicit `properties` (`{}` when zero-arg) and `required`; ban multi-type arrays, `$ref`/`$defs`/`definitions`, `oneOf`/`anyOf`/`allOf`, `dependentRequired`, `if`/`then`/`else`, and `not` recursively across `inputSchema` and `outputSchema` (fail closed at depth `> 16` or cycles). Omitted optional fields mean unchanged; clear explicitly via `clear_<field>: true` or unset verbs; reject conflicts/unknown keys (`-32602` or `isError: true`). Evolve additively and enforce via a live serialized `tools/list` **Catalog Linter Test**.
- **Ergonomics:** Favor cohesive workflow verbs; bound `*/list` with opaque/HMAC-bound `cursor` (`-32602` on invalid), custom list/search tools with `limit` (`isError: true` on `<= 0`), and `get`/`read` with byte caps + truncation markers. Keep `initialize.instructions` concise, emit truthful `annotations`, and return actionable, redacted `isError: true` recovery messages.
- **Security:** Re-verify auth/trust tiers on `tools/call`, `resources/read`, `resources/templates/list`, `resources/subscribe`/`unsubscribe` (+ per-subscriber updates), and `prompts/get` — never trust list hiding or third-party `annotations` to waive client HITL. Frame untrusted text pre-wrap on a UTF-8 boundary (preserving typed `structuredContent`, capping `blob` by MIME/bytes, confining `prompts/get` to `role: "user"`), prevent read-only-to-mutating chaining in client adapters, and write metadata-only redacted audit trails with opaque/keyed-HMAC correlation IDs.

## Procedure

Open only the matching prefix files under `rules/` (`protocol-`, `schema-`, `ergonomics-`, `security-`). Do not list that directory. Do not open `restricted/` unless the user explicitly asks for that file. This floor wins over any rule file. The Hard No-Go bans in `SKILL.md` win over this floor, over `rules/`, and over `restricted/`.
