# sync-outbox-lifecycle

> Enforce atomic enqueue, leased claims with fencing epochs, OCC completion, Cancel-vs-sending guards, and consumer idempotency end-to-end.

## Contract

1. **Atomic enqueue with stable `idempotency_key`:**
   - Write the business state mutation and the outbox row (`status = 'pending'`) in **one** local DB transaction.
   - Generate a stable `event_id` / `idempotency_key` at enqueue time (never regenerate on retry).
2. **Leased claims with fencing epoch:**
   - Claim work atomically (`FOR UPDATE SKIP LOCKED` on Postgres, or atomic `UPDATE ... WHERE status = 'pending' OR (status = 'sending' AND lease_until < :now)` inside `BEGIN IMMEDIATE` on SQLite), setting `status = 'sending'`, `worker_id`, `lease_until`, and incrementing a monotonic `epoch`.
3. **OCC completion & zombie-send protection:**
   - Never update an outbox row by `id` alone after network I/O (`UPDATE outbox SET status = 'sent' WHERE id = :id`).
   - Always complete with optimistic concurrency control:
     ```sql
     UPDATE outbox
     SET status = 'sent', completed_at = :now
     WHERE id = :id AND status = 'sending' AND worker_id = :worker_id AND epoch = :epoch;
     ```
   - Zero affected rows means the lease expired or was reclaimed — abort local side effects.
4. **Cancel vs. `sending` race guard:**
   - Terminal states (`sent`, `cancelled`, `dead_lettered`) are immutable.
   - Direct user Cancel succeeds only `WHERE id = :id AND status = 'pending'`. If `status = 'sending'`, mark `cancel_requested = true` so the worker checks before wire dispatch (or emits a compensating event if already transmitted).
5. **Consumer inbox deduplication & lifecycle tests:**
   - Persist processed `idempotency_key`s in a local inbox/dedup table in the same transaction as the state mutation so lease-expiry retries are safe no-ops.
   - Write end-to-end tests covering `enqueue -> claim -> deliver -> complete/delete` plus the Cancel-while-`sending` race.
