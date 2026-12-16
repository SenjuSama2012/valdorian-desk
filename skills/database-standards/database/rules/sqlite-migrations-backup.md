# sqlite-migrations-backup

> Run idempotent transactional `user_version` migrations, follow SQLite's 12-step table rebuild safely, and snapshot live WAL DBs with `VACUUM INTO` or the Online Backup API.

## Contract

1. **Transactional, idempotent `PRAGMA user_version` migrations:**
   - Track schema version with `PRAGMA user_version` and execute each migration step inside an explicit `BEGIN IMMEDIATE ... COMMIT` transaction updating `user_version` atomically.
   - Guard additive changes with `IF NOT EXISTS` (or `table_exists`/`column_exists` probes) so partially-migrated or re-run dev DBs stay safe.
2. **SQLite 12-step table rebuilds (`PRAGMA foreign_keys` trap):**
   - Toggling `PRAGMA foreign_keys` **inside** an active `BEGIN`/`SAVEPOINT` is a **silent no-op** (`sqlite.org/foreignkeys.html`).
   - Required order:
     1. Snapshot the DB first (`VACUUM INTO` or Online Backup API) before destructive rebuilds.
     2. Outside any transaction: `PRAGMA foreign_keys = OFF;`.
     3. Wrap the rebuild in an RAII/guard or `try { ... } finally { PRAGMA foreign_keys = ON; }` so an error path **never** leaves `foreign_keys = OFF` for the connection's lifetime.
     4. Inside `BEGIN IMMEDIATE`: create new table, copy rows, drop old table, rename new table, recreate indexes/triggers/views, run `PRAGMA foreign_key_check;` (fail & `ROLLBACK` if any row returns), bump `PRAGMA user_version`, `COMMIT`.
     5. Outside the transaction (in `finally`/guard): `PRAGMA foreign_keys = ON;`.
3. **Never OS-copy a live WAL database:**
   - `cp`, `fs.copyFile`, or `std::fs::copy` on an open WAL database captures torn pages or drops uncommitted `-wal` frames.
   - Always create snapshots via `VACUUM INTO 'backup.db'` (to a new, non-existing staging path) or SQLite's Online Backup API (`sqlite3_backup_*` / `rusqlite::backup::Backup`).
   - For cross-store staged restore verification before swapping a live DB, see [sync-serde-schema-backup.md](sync-serde-schema-backup.md).
