# schema-cross-provider-compat

> Emit flat, single-type JSON Schemas compatible across Gemini, Claude, OpenAI, and Moonshot, and enforce them with a live recursive `tools/list` Catalog Linter Test.

## Contract

1. **Flat root object schema:**
   - Every tool `inputSchema` must have root `"type": "object"` with explicit `properties` (`{}` for zero-argument tools) and explicit `required` when fields are required.
   - Property-level `enum` uses explicit scalar values.
   - `additionalProperties: false` is strongly recommended on partial-update verbs to reject typoed `clear_*` keys (note: SDK-level enforcement returns JSON-RPC `-32602`).
2. **Recursive banned constructs (both `inputSchema` and `outputSchema` when present):**
   - Multi-type arrays such as `"type": ["string", "null"]`.
   - Schema indirection: `$ref`, `$defs`, and Draft-07 `definitions`.
   - Combinators anywhere (root or nested): `oneOf`, `anyOf`, `allOf` (including `anyOf`-null wrappers).
   - Provider-fragile keywords: `dependentRequired`, `if`, `then`, `else`, `not`.
3. **Generator flattening tips:**
   - **Rust (`schemars`):** Inline subschemas (`inline_subschemas: true`), disable nullable `type` arrays (use optional fields + `clear_<field>`), and avoid tagged-enum `oneOf` in tool inputs.
   - **TypeScript (`zod`):** Flatten `.nullable()` / `.discriminatedUnion()` into optional scalar fields + explicit string `enum` + `clear_<field>` booleans before JSON Schema conversion.
   - **Python (`pydantic`):** Post-process generated schemas to inline `$defs`/`$ref` and remove `anyOf: [{type: ...}, {type: "null"}]` wrappers.
4. **Mandatory Catalog Linter Test:**
   - Run an automated test against the live server's serialized `tools/list` payload, walking every `inputSchema` and `outputSchema` recursively.
   - **Fail closed** on circular schema references or recursion depth `> 16`.
   - Verify root `type: "object"`, explicit `properties`, zero banned constructs, and annotation field presence/types (behavioral truthfulness is verified in handler tests).
