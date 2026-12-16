# sqlite-local-first-sync

> Keep synced tables merge-safe by avoiding hard `UNIQUE` constraints on mutable natural keys and separating local-only state from replicated state.

## Contract

1. **No `UNIQUE` on synced natural keys:**
   - Enforcing `UNIQUE` on mutable or user-entered natural keys (e.g., `title`, `slug`, `email`, `folder + name`) in offline-synced tables causes irreconcilable constraint failures when two offline devices create or rename colliding records before syncing.
   - Use immutable surrogate primary keys (UUIDv7 / ULID / opaque `sync_id`) and resolve natural-key collisions deterministically in application/merge logic (e.g., deterministic suffixing or LWW/tombstone resolution).
2. **Explicit sync columns & local-only separation:**
   - Keep `sync_id` / `sync_hlc` nullable during local draft creation if assigned at sync enqueue, or generate deterministically at creation; never conflate local autoincrement rowids across devices.
   - Store device-local UI state (window geometry, local cache paths, transient cursor state) in separate local-only tables rather than mixing them into replicated rows.
3. **Append-only outboxes & un-droppable `CHECK` awareness:**
   - Avoid brittle `CHECK (status IN (...))` constraints on rapidly evolving synced tables unless you are prepared for a 12-step rebuild whenever a new enum variant is added; validate domain enums at the application boundary or plan the rebuild explicitly.
   - Pair local mutations with an append-only outbox row in the same `BEGIN IMMEDIATE` transaction (see [sync-outbox-lifecycle.md](sync-outbox-lifecycle.md)).
