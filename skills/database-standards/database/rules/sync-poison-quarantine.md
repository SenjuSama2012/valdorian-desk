# sync-poison-quarantine

> Separate integrity/auth failures from legacy decode failures, quarantine metadata only (never raw payload bodies), and auto-clear stale notices once superseded.

## Contract

1. **Writer guards first:**
   - Validate schema version, required fields, and invariants before writing to any append-only sync log or outbox so poison records cannot enter from current writers.
2. **Split reader failure classes strictly:**
   - **Integrity, auth, signature, or decrypt failures:** **Fail closed & halt the sync cursor.** Never advance the cursor or quarantine silently — surface an explicit actionable error so tampering, key mismatch, or storage corruption is never skipped.
   - **Legacy or unparseable schema decode failures:** Route to **metadata-only quarantine** and advance the cursor so one broken historical record cannot stall sync in an infinite retry loop.
3. **Metadata-only quarantine (zero payload leakage):**
   - Persist and log **only** structural metadata: `record_id`, `entity_id`, `schema_version`, `error_class`, `occurred_at`, and `source_cursor` / `offset`.
   - **Never** write raw payload JSON, decrypted record bodies, or user content into quarantine tables, error logs, or UI toasts (prevents secret and PII leakage).
4. **Auto-clear alerts that outlive the fix:**
   - Key quarantine notices by `(entity_id, source_cursor)` (or `entity_version`).
   - Whenever a newer valid record or full snapshot supersedes that entity's broken version, automatically clear the stale quarantine notice so the user never sees permanent ghost warnings after the record is fixed.
5. **Bounded sync loops:**
   - Enforce byte, row, and iteration caps plus forward-progress guards on every sync pull/replay loop (see `skills/security-standards/SKILL.md`).
