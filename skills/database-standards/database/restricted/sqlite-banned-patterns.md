# sqlite-banned-patterns (Restricted)

> Banned SQLite anti-patterns. Do not open during normal lookup unless the user explicitly asks for this file.

## Banned Patterns

1. **Disabling durability on persistent databases:**
   ```sql
   PRAGMA synchronous = OFF;
   PRAGMA journal_mode = MEMORY;
   ```
   *Why banned:* Power loss or OS crash during a WAL checkpoint corrupts pages permanently.

2. **Live OS file copy of a WAL database:**
   ```js
   fs.copyFileSync("app.db", "app-backup.db"); // misses -wal frames or copies torn pages
   ```
   *Why banned:* Use `VACUUM INTO` or SQLite's Online Backup API.

3. **Toggling `foreign_keys` inside a transaction or leaving it `OFF` on error:**
   ```sql
   BEGIN;
   PRAGMA foreign_keys = OFF; -- silent no-op inside tx!
   DROP TABLE old_items;
   COMMIT;
   ```
   *Why banned:* Must disable outside the transaction, run `PRAGMA foreign_key_check` before `COMMIT`, and restore `PRAGMA foreign_keys = ON` in a `finally`/RAII guard.

4. **Hard `UNIQUE` on synced mutable natural keys:**
   ```sql
   CREATE TABLE notes (id TEXT PRIMARY KEY, title TEXT UNIQUE NOT NULL);
   ```
   *Why banned:* Offline multi-device creates/renames collide irreconcilably on merge.
