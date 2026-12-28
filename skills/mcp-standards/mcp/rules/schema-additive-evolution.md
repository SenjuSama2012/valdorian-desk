# schema-additive-evolution

> Evolve MCP tool schemas additively across releases so pinned prompts, agents, and cached client catalogs keep working without breaking.

## Contract

1. **Additive-only parameter changes:**
   - Add new parameters strictly as **optional** with safe, backwards-compatible defaults (omitted = unchanged / prior behavior).
   - Never rename or delete existing parameters, remove/narrow existing `enum` values, change a parameter's JSON type, or flip an optional parameter to `required` in place.
2. **Deprecation path for breaking shapes:**
   - Mark retiring parameters or verbs as deprecated in their `description` (naming the replacement).
   - Retain a compatibility alias for at least one release window so existing callers can migrate without outage.
   - Introduce a new verb name (e.g., `verb_v2` or a clearer domain verb) whenever the input/output contract changes incompatibly.
3. **Catalog stability regression test:**
   - Maintain a regression test asserting that previously published tool names and their `required` parameter keys remain present and type-compatible across releases.
