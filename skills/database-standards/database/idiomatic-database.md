---
name: idiomatic-database
description: "Use when designing, writing, or reviewing persistence, migrations, caches, or sync queues. Idiomatic persistence floor, not a second catalog."
---

# Idiomatic Database & Persistence

State is durable only when transactions, locks, migrations, and recovery paths are explicit and bounded.

## When to Use

Any schema, migration, SQL, SQLite, PostgreSQL, Redis, sync log, outbox/queue, backup/restore, or persisted serialization edit, review, or refactor.

## Floor

- **SQLite:** Bootstrap every connection with `PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;`. Use single-writer discipline with `BEGIN IMMEDIATE` for writes, short read transactions to avoid WAL checkpoint starvation, `PRAGMA user_version` transactional migrations (12-step rebuild with `foreign_keys = OFF` outside the tx, `PRAGMA foreign_key_check` before `COMMIT`, and `finally`/RAII restore to `ON`), `VACUUM INTO` / Online Backup API snapshots before destructive surgery, `STRICT` tables, and surrogate PKs on synced tables.
- **PostgreSQL:** Follow Expand-and-Contract zero-downtime DDL. Set non-zero `lock_timeout` + `statement_timeout` before `ALTER TABLE`, run `CREATE/DROP INDEX CONCURRENTLY` outside transaction blocks, use `ADD CONSTRAINT ... NOT VALID` → `VALIDATE CONSTRAINT`, keep PgBouncer transaction-pooling clean (`SET LOCAL`, `pg_advisory_xact_lock`), wrap multi-step writes in explicit transactions, and separate high-churn append-only logs into time-partitioned tables retired via `DETACH PARTITION CONCURRENTLY`.
- **Redis:** Treat Redis as strictly ephemeral and rebuildable. Set explicit TTLs with jitter, match `maxmemory-policy` to workload, iterate with bounded `SCAN`, use `SET key token NX PX ms` + Lua compare-and-delete for locks and Lua/`EVALSHA` for rate limits, namespace keys with version prefixes, and enforce connect/command timeouts + graceful fallback on outage or flush.
- **Cross-Store Sync, Outbox & Serialization:** Enqueue business state + outbox row atomically; claim with lease + worker ID + monotonic epoch; complete with OCC (`WHERE id = :id AND status = 'sending' AND worker_id = :w AND epoch = :e`); guard Cancel against `sending`; persist stable `idempotency_key`s in consumer inboxes; fail closed on integrity/auth/decrypt errors while routing legacy decode failures to metadata-only quarantine (zero raw payload bodies) with auto-clear on superseding valid state; model explicit JSON `null` vs. missing fields explicitly, carry `schema_version`, and stage + verify restores before swapping live DBs.

## Procedure

Open only the matching prefix files under `rules/` (`sqlite-`, `pg-`, `redis-`, `sync-`). Do not list that directory. Do not open `restricted/` unless the user explicitly asks for that file. This floor wins over any rule file. The Hard No-Go bans in `SKILL.md` win over this floor, over `rules/`, and over `restricted/`.
