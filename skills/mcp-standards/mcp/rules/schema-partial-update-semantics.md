# schema-partial-update-semantics

> Treat omitted optional fields as unchanged (never clear), require explicit typed `clear_<field>` flags or unset verbs, and reject conflicts, nulls, and typoed keys.

## Contract

1. **Omitted means unchanged:**
   - In every partial-update verb, an omitted optional field MUST leave the stored value untouched. Never interpret omission as "clear", `null`, or reset-to-default.
2. **Explicit clearing:**
   - Expose clearable fields via explicit `"type": "boolean"` flags (`clear_<field>: true`) or dedicated unset verbs (`unset_<field>`).
   - `clear_<field>: false` with `<field>` omitted is a no-op.
   - `<field>` provided with `clear_<field>: false` updates `<field>` normally.
3. **Deterministic rejection (never silent ignore):**
   - `<field>` supplied together with `clear_<field>: true` must fail deterministically (either SDK schema-layer `-32602` or actionable handler-level `isError: true`).
   - Literal JSON `null` bypassing schema validation must be rejected (`-32602` or `isError: true`).
   - Unknown or typoed keys (e.g., `clear_titl: true`) must never be silently ignored — reject via either SDK schema-layer `-32602` (`additionalProperties: false`) or actionable handler-level `isError: true`.
4. **Strings, collections, immutables & concurrency:**
   - Treat empty string `""` as a literal value (or reject it if forbidden); never silently treat `""` as clear unless explicitly documented.
   - Replace collections with `[]` only when the array parameter is explicitly supplied and documented.
   - Protect immutable/authorization fields (`owner_id`, `tenant_id`, `role`) from mass assignment.
   - Recommend an optional optimistic-concurrency field (`expected_version` / `etag`) where concurrent writers can race partial updates.
