# ergonomics-annotations-and-errors

> Declare truthful MCP tool `annotations` aligned with actual side effects, and return actionable, redacted `isError: true` payloads for LLM-recoverable tool failures.

## Contract

1. **Truthful tool `annotations`:**
   - Align `readOnlyHint`, `destructiveHint`, `idempotentHint`, and `openWorldHint` strictly with real handler behavior.
   - Never mark a mutating or destructive tool `readOnlyHint: true`.
   - Always set `destructiveHint: true` on destructive delete/overwrite/truncate verbs and `openWorldHint: true` on external-network, messaging, or external-side-effect verbs.
   - Remember that annotations are **server hints for trusted UX**, never a sole client-side security boundary (see `security-authz-and-confirmation.md`).
2. **Actionable, redacted `isError: true` messages:**
   - Reserve `result.isError: true` for LLM-recoverable tool-handler failures (keep malformed envelopes `-32600` and protocol/SDK param errors `-32602` separate).
   - State *what failed*, *which argument or constraint was violated*, and *how to recover* (e.g., valid enum values or follow-up lookup verb).
   - Strip raw stack traces, SQL/driver text, bearer tokens, secrets, and concrete OS home paths before returning error content.
   - Frame any echoed untrusted input using `security-untrusted-content-boundary.md`.

## Non-Blocking (`review-followup`)
- Adding optional human-readable `title` fields or tuning `idempotentHint` on harmless read-only verbs.
- Enriching already-safe `isError: true` messages with extra recovery suggestions.
