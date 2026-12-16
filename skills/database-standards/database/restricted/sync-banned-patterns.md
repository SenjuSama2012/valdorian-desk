# sync-banned-patterns (Restricted)

> Banned Cross-Store Sync, Outbox, and Serialization anti-patterns. Do not open during normal lookup unless the user explicitly asks for this file.

## Banned Patterns

1. **Unguarded outbox completion (zombie send):**
   ```sql
   UPDATE outbox SET status = 'sent' WHERE id = :id;
   ```
   *Why banned:* Overwrites a reclaimed or cancelled row after lease expiry. Require `AND status = 'sending' AND worker_id = :w AND epoch = :e`.

2. **Logging or storing raw payload bodies in poison-pill quarantine:**
   ```js
   db.run("INSERT INTO quarantine (id, raw_body) VALUES (?, ?)", [rec.id, rawJson]);
   ```
   *Why banned:* Leaks PII/secrets into quarantine tables/logs. Store metadata only (`record_id`, `entity_id`, `schema_version`, `error_class`, `occurred_at`, `source_cursor`).

3. **`#[serde(deny_unknown_fields)]` on versioned synced wire models:**
   ```rust
   #[derive(Deserialize)]
   #[serde(deny_unknown_fields)]
   struct SyncEnvelope { schema_version: u32, payload: String }
   ```
   *Why banned:* Crashes older `N` clients when an `N+1` writer adds a new field.

4. **Wiping live user DB before verifying a restore:**
   ```js
   fs.unlinkSync(liveDbPath);
   restoreBackupTo(liveDbPath); // if backup is corrupt, live user data is gone!
   ```
   *Why banned:* Restore into an isolated staging DB, verify integrity + migrations, then swap atomically.
