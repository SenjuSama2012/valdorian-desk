# pg-zero-downtime-ddl

> Follow Expand-and-Contract migrations with non-zero `lock_timeout`, `CONCURRENTLY` indexes, and `NOT VALID` constraints.

## Contract

1. **Always bound DDL locks (`lock_timeout` + `statement_timeout`):**
   - Even metadata-only `ALTER TABLE` requires `ACCESS EXCLUSIVE`. Waiting in the lock queue behind a slow query blocks *all* subsequent reads and writes on that table.
   - Prefix every non-baseline migration containing `ALTER TABLE` with a non-zero `SET lock_timeout = '2s';` (or `'3s'`–`'5s'`, with retry logic in the runner). Never rely on `0` or `DEFAULT` (unbounded wait).
2. **Non-blocking index creation & removal (`CONCURRENTLY`):**
   - Plain `CREATE INDEX` acquires `SHARE` (blocking all writes); plain `DROP INDEX` acquires `ACCESS EXCLUSIVE`.
   - Always use `CREATE [UNIQUE] INDEX CONCURRENTLY` and `DROP INDEX CONCURRENTLY` on live tables, executed **outside** a transaction block (disable tx wrapper in the migration runner).
3. **Two-step constraints (`NOT VALID` → `VALIDATE CONSTRAINT`):**
   - Adding a `CHECK` or `FOREIGN KEY` constraint inline scans the entire table under `ACCESS EXCLUSIVE` (`CHECK`) or `SHARE ROW EXCLUSIVE` on both tables (`FK`).
   - Step 1: `ALTER TABLE t ADD CONSTRAINT c CHECK (...) NOT VALID;` (brief metadata lock).
   - Step 2: `ALTER TABLE t VALIDATE CONSTRAINT c;` (`SHARE UPDATE EXCLUSIVE` — allows concurrent reads and writes).
   - On PG 12+, enforce `NOT NULL` without a full-table lock by adding & validating `CHECK (col IS NOT NULL) NOT VALID`, then running `ALTER TABLE t ALTER COLUMN col SET NOT NULL` (catalog-only fast path) and dropping the redundant check.
4. **Avoid `ACCESS EXCLUSIVE` table rewrites & same-release drops:**
   - Never use volatile `DEFAULT` expressions (`gen_random_uuid()`, `random()`, `clock_timestamp()`, `timeofday()`) in `ALTER TABLE ... ADD COLUMN` (breaks PG 11+ catalog-only fast path and rewrites the table).
   - Never run `DROP COLUMN`, `DROP TABLE`, `TRUNCATE`, `VACUUM FULL`, or `CLUSTER` in the same release that removes application reads/writes — drop only in a follow-up contract release after all app instances stop referencing the object.
