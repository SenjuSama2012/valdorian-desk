# security-untrusted-content-boundary

> Frame untrusted content pre-wrap on a UTF-8 boundary across MCP text sinks, preserve typed `structuredContent`, cap binary `blob` reads, and block silent chaining in client adapters.

Generic delimiter-safe, fixed-point, case-insensitive fencing mechanics belong to `skills/security-standards/SKILL.md` §3. This rule owns MCP sink coverage and server vs. host isolation.

## Contract

1. **Sink-by-sink untrusted-content handling:**
   - **`tools/call` `content[]` text & `isError: true` echoes:** Frame retrieved note, file, web, email, issue, or DB text with delimiter-safe fixed-point fencing neutralizing case-insensitive, Unicode, and whitespace tag-evasion variants.
   - **`tools/call` `structuredContent`:** Never wrap the JSON object or corrupt typed `outputSchema` scalars, booleans, or URLs; frame free-text prose fields or mirror fenced text in `content[]` with explicit untrusted metadata flags.
   - **`resources/read` text vs. `blob`:** Frame text resources identically; exempt base64 `blob` payloads from XML/text fencing and enforce a MIME allowlist + byte cap instead.
   - **`prompts/get` interpolated content:** Confine untrusted retrieved content strictly to `role: "user"` messages (never `role: "assistant"` or system roles) with delimiter-safe framing.
2. **Pre-wrap UTF-8 byte capping:**
   - Reserve headroom for wrapper tags and escape expansion, then truncate untrusted text on a **valid UTF-8 character boundary before wrapping** so closing fence tags are never sliced off.
3. **Host/client-adapter anti-chaining:**
   - MCP client adapters must never let read-only tool outputs silently chain into mutating or network-egress verbs without user intent/HITL confirmation.
   - Servers isolate mutating/egress verbs behind distinct auth/trust tiers (and hand off argument SQL/shell/URL/path validation to `skills/security-standards/SKILL.md`).
