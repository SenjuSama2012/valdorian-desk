# security-authz-and-confirmation

> Re-verify auth/trust tiers on every execution and subscription endpoint, split server vs. client-adapter HITL honestly, and write metadata-only redacted MCP audit trails.

Generic SSRF/redirect validation, TLS/crypto, symlink/path containment, SQL/shell injection, secret redaction/`0600` storage, HITL confirmation tiers, and authoritative delete cleanup belong to `skills/security-standards/SKILL.md` (§2 & §3). This rule owns the MCP-specific delta.

## Contract

1. **Never rely on list hiding as authorization:**
   - Enforce backend-authoritative auth/trust tiers on every `tools/call`, `resources/read`, `resources/templates/list`, `resources/subscribe`, `resources/unsubscribe`, and `prompts/get` — never assume filtering `tools/list`, `resources/list`, or `prompts/list` blocks direct invocation.
   - Scope `notifications/resources/updated` delivery strictly per authorized subscriber (prevents cross-tenant existence/timing oracles).
   - Resolve opaque resource IDs server-side on every call; never trust caller-supplied filesystem paths, roles, or tenant IDs.
2. **Server vs. client-adapter HITL confirmation:**
   - **MCP servers** exposed to untrusted/automated callers enforce server-side authorization and explicit confirmation guards (e.g., two-step confirmation flag/token or dry-run) for destructive/external-side-effect actions.
   - **MCP client adapters / hosts** enforce HITL confirmation (exact action, target, and payload summary; default Deny on timeout/dismiss) and **never** trust third-party/remote server-supplied `annotations` (`readOnlyHint`, `destructiveHint`) to waive confirmation.
3. **Metadata-only redacted MCP audit trails:**
   - Record only timestamp, opaque/keyed-HMAC correlation ID (never raw `Mcp-Session-Id` or bearer tokens; plain SHA-256 is acceptable only for high-entropy CSPRNG values like `Mcp-Session-Id`), tool name, opaque target ID, outcome, and latency.
   - Length-cap and sanitize untrusted `params.protocolVersion` / `clientInfo` strings before logging.
   - Zero raw secrets, PII, or unredacted tool/resource payload bodies in audit logs.
