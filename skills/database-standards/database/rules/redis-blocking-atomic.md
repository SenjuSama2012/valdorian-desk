# redis-blocking-atomic

> Protect Redis's single-threaded event loop from `O(N)` commands, use atomic primitives for locks and rate limits, and degrade gracefully on outages.

## Contract

1. **No event-loop blocking `O(N)` commands on production request paths:**
   - Never call `KEYS *`, synchronous `FLUSHALL`/`FLUSHDB`, or unbounded `LRANGE key 0 -1` / `SMEMBERS` / `HGETALL` on unbounded collections in production request handlers — they stall the single-threaded Redis event loop for all clients.
   - Use incremental `SCAN` / `HSCAN` / `SSCAN` / `ZSCAN` with bounded `COUNT` (e.g., 100–500) for keyspace or large-collection traversal.
2. **Atomic coordination for locks & rate limits:**
   - Never split `GET -> check -> SET/INCR -> EXPIRE` across separate round trips (TOCTOU race + orphaned TTL-less keys on crash).
   - **Distributed locks:** Acquire with `SET key <random-token> NX PX <ttl_ms>` and release via a Lua script that compares `<random-token>` before `DEL` so a slow worker never deletes another worker's lock.
   - **Rate limits / quotas:** Execute read-modify-write logic atomically inside a Lua script (`EVALSHA` / `defineCommand` / Redis Functions) using `KEYS[]` and `ARGV[]`.
3. **Bounded timeouts & graceful degradation:**
   - Configure explicit `connectTimeout`, `commandTimeout`, and bounded retries on every Redis client.
   - Define explicit failure behavior: fail-open (fall back to primary DB with circuit breaker) for caches; fail-closed (or explicit degraded policy) for security-critical locks/rate limits. Never let an uncaught Redis error crash the host process.
4. **Bounded pipelines & async deletes:**
   - Chunk large pipelines (e.g., <= 1,000–10,000 commands per batch) so reply buffers do not OOM the server.

## Non-Blocking (`review-followup`)
- Replacing `DEL` with `UNLINK` (async lazy free) on large compound keys.
- Switching `EVAL` to `EVALSHA` / Redis Functions and adding hit/miss/fallback metrics.
