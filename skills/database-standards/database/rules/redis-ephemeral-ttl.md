# redis-ephemeral-ttl

> Treat Redis as strictly ephemeral, require TTLs with jitter on cached keys, and handle eviction or cold starts gracefully.

## Contract

1. **Strictly ephemeral — never sole source of truth:**
   - Even with RDB snapshots or AOF (`appendfsync everysec`), crashes can lose recent writes and `maxmemory` eviction can drop keys at any moment (`redis.io/docs/latest/operate/oss_and_stack/management/persistence/`).
   - Every piece of durable user or business state must live in a primary database; Redis entries must be safely reconstructible or expendable.
2. **Mandatory TTL + jitter:**
   - Every cache, session, and rate-limit write must set an explicit TTL (`EX`/`PX`). Omitting TTL causes unbounded memory growth and turns `volatile-lru`/`volatile-lfu`/`volatile-ttl` into OOM `noeviction` once `maxmemory` is reached.
   - Add random jitter (e.g., ±10–20% of base TTL) or single-flight/mutex deduplication on hot keys to prevent cache stampedes (thundering herd) on synchronized expiry.
3. **Eviction-policy awareness & versioned key namespaces:**
   - Align `maxmemory-policy` with workload (`allkeys-lru`/`allkeys-lfu` for pure caches; `volatile-*` only when every evictable key carries a TTL; never rely on default `noeviction` for caches).
   - Namespace keys as `<app>:<env>:<domain>:v<N>:<id>` so schema changes invalidate cleanly by bumping `v<N>` without `FLUSHDB`.
4. **Secrets & PII hygiene:**
   - Never store raw credentials, unhashed tokens, or unredacted PII in Redis without short bounded TTLs, encryption/hashing, TLS in transit, and least-privilege ACLs (`-flushall -flushdb -@dangerous`) — see `skills/security-standards/SKILL.md`.
