# sqlite-pragmas-wal

> Bootstrap every SQLite connection cleanly, use `BEGIN IMMEDIATE` for writes, and prevent WAL checkpoint starvation.

## Contract

1. **Per-connection bootstrap (every connection, not just once per DB file):**
   ```sql
   PRAGMA journal_mode = WAL;
   PRAGMA synchronous = NORMAL;
   PRAGMA busy_timeout = 5000;
   PRAGMA foreign_keys = ON;
   ```
   - `foreign_keys` defaults to `OFF` on every new connection and silently ignores `REFERENCES` constraints if omitted.
   - `PRAGMA synchronous = OFF` risks catastrophic corruption on OS crash or power loss (`sqlite.org/howtocorrupt.html`).
2. **Single-writer discipline + `BEGIN IMMEDIATE`:**
   - Default `BEGIN DEFERRED` starts a read snapshot and upgrades to a write lock on the first `INSERT`/`UPDATE`/`DELETE`. Under concurrent writes, that upgrade fails immediately with `SQLITE_BUSY_SNAPSHOT`, **ignoring `busy_timeout`**.
   - Use a single writer connection/mutex (or `max_connections(1)` write pool) and explicit `BEGIN IMMEDIATE` for all write transactions (`rusqlite`: `TransactionBehavior::Immediate`; `better-sqlite3`: `db.transaction(fn).immediate()`).
3. **Prevent WAL checkpoint starvation:**
   - Never hold a read transaction or un-reset statement open across network I/O, UI awaits, or long computations — pinned `-shm` read marks block WAL checkpoints and cause unbounded `-wal` growth.
   - After bulk imports or large sync pulls, run `PRAGMA wal_checkpoint(TRUNCATE);` (or `PASSIVE` if readers are active).
4. **Schema hygiene:**
   - Prefer `STRICT` tables (SQLite >= 3.37) for new tables so type mismatches fail immediately instead of storing coerced text/blobs.
   - Index every foreign key column to avoid parent-delete full table scans.

## Non-Blocking (`review-followup`)
- Periodic or pre-close `PRAGMA optimize;`.
- Avoiding unnecessary `AUTOINCREMENT` where `INTEGER PRIMARY KEY` suffices.
- Tuning `cache_size`, `temp_store = MEMORY`, `mmap_size`, or `PRAGMA quick_check` startup diagnostics.
