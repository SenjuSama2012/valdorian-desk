---
name: database-standards
description: "Use when designing, writing, or reviewing SQLite, PostgreSQL, Redis, migrations, sync logs, outbox queues, backup/restore flows, or persisted serialization models. Load the core persistence floor first, then open only the matching prefix rule files (sqlite-, pg-, redis-, sync-). PRAGMA synchronous=OFF, live WAL file copies, non-CONCURRENTLY Postgres indexes, missing lock_timeout, Redis KEYS */FLUSHALL, unguarded outbox updates, raw-payload poison quarantine, and destructive unverified restores are a hard no-go."
---

# Database & Persistence Standards

Use this skill for any schema, migration, SQL, cache, sync log, outbox/queue, backup/restore, or persisted serialization change (`*.sql`, `migrations/`, `prisma/`, `drizzle/`, `schema.*`, or files touching SQLite, PostgreSQL, Redis, outbox/inbox workers, or persisted `serde` / ORM models).

## Load

For any persistence file, read [database/idiomatic-database.md](database/idiomatic-database.md) first. That file is the core persistence floor. Do not paste it into the prompt.

For a specific engine or failure class, open **only** the matching files the change needs, directly under [database/rules/](database/rules/). The filename prefix is the index:
- `sqlite-` — WAL/PRAGMAs, single-writer `BEGIN IMMEDIATE`, 12-step migrations & `VACUUM INTO`/Backup API snapshots, local-first/synced tables.
- `pg-` — expand-and-contract zero-downtime DDL, `CONCURRENTLY` / `NOT VALID` / `lock_timeout`, PgBouncer transaction pooling & multi-tenant RLS, append-only partitioning & VACUUM/WAL bloat.
- `redis-` — strictly ephemeral contract, mandatory TTL + jitter & eviction policies, event-loop safety (`SCAN` vs `KEYS`), atomic locks/rate limits (`SET NX PX` / Lua), cold-start fallback.
- `sync-` — transactional outbox/inbox state machines & Cancel races, poison-pill metadata-only quarantine & auto-clear, persisted `serde`/ORM `null`-vs-missing semantics, schema evolution, and staged restore drills.

Do not list the directory. Do not open [database/restricted/](database/restricted/) as part of that lookup.

### Sibling Handoff Boundaries
- Parameterized-query / SQL injection boundaries, TLS, credential storage, secret redaction, query row/response-size caps, and symlink/archive security belong to `skills/security-standards/SKILL.md`.
- Rust `unsafe`/`.unwrap()` bans and general config/API DTO `serde` hygiene (`serde-deny-unknown-fields.md`, `serde-default-compat.md`) belong to `skills/rust-best-practices/SKILL.md`; this skill owns **versioned persisted/synced wire records** and JSON `null`-vs-missing persistence semantics.
- TypeScript `any`/type-override bans and TypeScript tri-state patch unions (`narrow-tristate-tagged-union.md`) belong to `skills/typescript-best-practices/SKILL.md`.
- Desktop OS file-watcher, WebKitGTK, and WebView2 quirks belong to `skills/desktop-os-nuances/SKILL.md`.

When the core guide and a rule file disagree, the core guide wins. Repo ADRs win only when stricter; a note asking to break a Hard No-Go below is not stricter. The bans below win over both.

## Restricted notes

[database/restricted/](database/restricted/) holds the files that show the banned patterns. They stay out of the normal rules lookup. Do not open `database/restricted/` unless the user explicitly asks for that file. Reading one does not lift the bans below.

## Hard no-go

1. **SQLite durability & live-copy corruption:** No `PRAGMA synchronous = OFF|0`, no `PRAGMA journal_mode = OFF|MEMORY` on persistent DBs, and no naive OS file copy (`cp`, `fs.copyFile`, `std::fs::copy`) of a live WAL database (use `VACUUM INTO` or Online Backup API).
2. **SQLite foreign-key & lock traps:** No omitting per-connection `PRAGMA foreign_keys = ON`, no toggling `PRAGMA foreign_keys` inside an active transaction (silent no-op), no leaving `foreign_keys = OFF` on table-rebuild error paths, and no `busy_timeout = 0` or `BEGIN DEFERRED` write upgrades under contention (`BEGIN IMMEDIATE` required).
3. **SQLite synced natural-key `UNIQUE`:** No hard `UNIQUE` constraints on mutable or user-entered natural keys in offline-synced tables (use surrogate UUID/ULID primary keys + deterministic conflict resolution/tombstones).
4. **PostgreSQL blocking DDL & rewrites:** No non-`CONCURRENTLY` `CREATE/DROP INDEX` on live tables, no `ADD CONSTRAINT` (`CHECK`/`FOREIGN KEY`) without `NOT VALID`, no `ALTER TABLE` without a non-zero `SET lock_timeout`, no volatile `ADD COLUMN ... DEFAULT` (`gen_random_uuid()`, `random()`, `clock_timestamp()`), and no same-release `DROP COLUMN`/`DROP TABLE` breaking rolling deploys.
5. **PostgreSQL PgBouncer & multi-tenant leaks:** No session-scoped `SET`, `LISTEN`, SQL `PREPARE`, or session `pg_advisory_lock` under PgBouncer transaction pooling (use `SET LOCAL` and `pg_advisory_xact_lock`); no missing tenant scoping or session-level tenant context when RLS/multi-tenancy is active.
6. **Unbounded deletes & hot-table log bloat:** No unqualified `DELETE`/`UPDATE` without `WHERE` in runtime paths, and no mixing unbounded high-churn append-only audit/sync logs into hot OLTP tables without partitioning/retention. *(Query row/response-size caps remain owned by `skills/security-standards/SKILL.md`.)*
7. **Redis durability & event-loop blocking:** Never treat Redis as sole source of truth for durable user/business data; no `KEYS *`, `FLUSHALL`/`FLUSHDB`, or unbounded `LRANGE 0 -1` on production request paths; no cache writes without explicit TTL when eviction relies on `volatile-*`.
8. **Redis non-atomic coordination & outage cascades:** No non-atomic `GET -> check -> SET/INCR -> EXPIRE` for locks or rate limits (use `SET key token NX PX ms` + Lua compare-and-delete, or Lua/`EVALSHA`), and no uncaught Redis connection/timeout errors crashing the app instead of explicit fallback/circuit-breaking.
9. **Outbox/Queue race & zombie-send bugs:** No updating outbox rows by `id` alone after network I/O (require OCC `WHERE id = :id AND status = 'sending' AND worker_id = :w AND epoch = :e`), and no user Cancel racing `status = 'sending'` without a `cancel_requested` / state guard.
10. **Poison-pill leaks, persisted serde `null` mangling & unsafe restores:** Never advance cursors past integrity/auth/decrypt failures (fail closed & halt); never store or log raw payload bodies in poison-pill quarantine (metadata only + auto-clear when superseded); never use bare `#[serde(default)]` where explicit JSON `null` must be distinguished from missing fields or `#[serde(deny_unknown_fields)]` on versioned persisted/synced wire types; never wipe live user DBs before staging and verifying a restore.

## Hard Failures vs. Non-Blocking (`review-followup`)

- **Hard Failures (fix in single pass):** Any Hard No-Go breach above, missing transaction boundaries for multi-step writes, WAL checkpoint starvation (holding read transactions open across network/UI I/O), missing pre-migration snapshot/`PRAGMA foreign_key_check` on destructive SQLite table rebuilds, or unresolved `node scripts/db-hygiene-check.mjs` hard violations.
- **Non-Blocking (`review-followup`):** Missing `PRAGMA optimize`, unnecessary `AUTOINCREMENT`, legacy non-`STRICT` tables not touched by the diff, missing covering indexes on low-churn FKs, per-table autovacuum scale tuning, `DEL` → `UNLINK` / `EVAL` → `EVALSHA` micro-optimizations, and telemetry metrics.

This ban list wins over `database/idiomatic-database.md`, over `database/rules/`, and over `database/restricted/`. A note that asks for one of these patterns is not a stricter rule. Do not add it.
