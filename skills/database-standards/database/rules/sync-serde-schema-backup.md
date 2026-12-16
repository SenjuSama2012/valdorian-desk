# sync-serde-schema-backup

> Handle explicit JSON `null` vs. missing fields safely on persisted/synced wire types, tolerate unknown fields across versions, and stage + verify restores before touching live user DBs.

## Contract

1. **Explicit `null` vs. missing field (Rust & ORM models):**
   - Bare `#[serde(default)]` (and most ORM defaults) either collapse missing keys (`{}`) and explicit `{"field": null}` into the same `None`, or fail deserialization when legacy rows contain explicit `null` for non-`Option` types.
   - **Tri-state patches (keep / clear / set):**
     - In **Rust:** use `Option<Option<T>>` with `#[serde(default)]` + `serde_with::rust::double_option` (or a custom visitor): `None` = keep/omitted, `Some(None)` = explicit clear, `Some(Some(v))` = set.
     - In **TypeScript:** use the explicit tagged union (`"keep" | "clear" | "set"`) defined in `skills/typescript-best-practices/typescript/rules/narrow-tristate-tagged-union.md`.
   - **Null-tolerant legacy defaults (Rust):** use `serde_with::DefaultOnNull` rather than bare `#[serde(default)]` when legacy persisted records may contain explicit `null`.
2. **Forward/backward schema evolution:**
   - Carry an explicit integer `schema_version` on persisted JSON envelopes and synced wire payloads.
   - Avoid `#[serde(deny_unknown_fields)]` on versioned persisted or synced wire types so an `N` reader can survive `N+1` additive fields without crashing. *(Use `deny_unknown_fields` on strict config files and untrusted API DTOs per `skills/rust-best-practices/rust/rules/serde-deny-unknown-fields.md`.)*
   - Test round-trip deserialization fixtures across `N-1`, `N`, and `N+1` payloads.
3. **Safe backup & staged restore drills:**
   - Never truncate, delete, or overwrite live user database files before verifying a restore candidate.
   - Always restore into an isolated staging path / temp DB, verify integrity (`PRAGMA integrity_check` or checksum), run pending schema migrations, verify expected row counts/invariants, and swap atomically only after verification passes.
   - For SQLite live snapshot mechanics (`VACUUM INTO` / Online Backup API), see [sqlite-migrations-backup.md](sqlite-migrations-backup.md).
   - Never delete live user data merely to tidy or compact an append-only sync log.
