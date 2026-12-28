# ergonomics-verbs-and-budgets

> Favor cohesive workflow verbs over CRUD sprawl, bound every list and read output explicitly, keep `initialize.instructions` terse, and respect client schema caches.

## Contract

1. **Standard MCP `*/list` pagination (`tools/list`, `resources/list`, `resources/templates/list`, `prompts/list`):**
   - Accept `cursor?: string` only (no `limit` param; `List*Result` has no `isError` field).
   - Return JSON-RPC `-32602` on invalid, expired, or tampered `cursor`.
   - Enforce server-side page/row/byte caps on every response.
2. **Custom list/search and single-record `get`/`read` tool verbs:**
   - List/search tools enforce `limit` with a safe default and hard maximum: reject `limit <= 0` with actionable `isError: true`, and clamp or reject `limit > max` consistently (never unbounded).
   - Single-record `get`/`read` tools enforce an explicit byte cap and emit a truncation marker / continuation hint when capped (never silent truncation).
   - Bind pagination cursors via **opaque server-side tokens or HMAC-signed payloads** scoped to caller, tenant, and active filter — never unverified base64 JSON carrying `tenant_id` or `offset` (prevents cross-tenant/filter IDOR).
3. **Cohesive verbs, instructions & `list_changed`:**
   - Prefer cohesive workflow/composite verbs over 1-to-1 CRUD table sprawl.
   - Keep `initialize.instructions` concise (routing rules and invariants, not a prose manual).
   - Emit `notifications/tools/list_changed` only when backed by the declared capability, and assume some clients cache tool schemas for the full session.

## Non-Blocking (`review-followup`)
- Consolidating minor CRUD verb sprawl (illustrative threshold: `> 25` tools on one server that does not break clients or blow context budgets).
- Tightening verbose `initialize.instructions` prose (illustrative threshold: `> ~1.5 KB`).
- Adding `notifications/tools/list_changed` emission optimizations.
