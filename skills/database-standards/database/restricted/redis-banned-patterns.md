# redis-banned-patterns (Restricted)

> Banned Redis anti-patterns. Do not open during normal lookup unless the user explicitly asks for this file.

## Banned Patterns

1. **Blocking `O(N)` commands in production request handlers:**
   ```js
   const all = await redis.keys("*");
   await redis.flushall();
   const items = await redis.lrange("feed", 0, -1);
   ```
   *Why banned:* Stalls Redis's single-threaded event loop for all connected clients. Use `SCAN` with bounded `COUNT` and versioned key prefixes.

2. **Cache writes without TTL:**
   ```js
   await redis.set(`user:${id}`, JSON.stringify(user)); // no EX/PX!
   ```
   *Why banned:* Leaks memory and turns `volatile-*` eviction into OOM `noeviction`.

3. **Non-atomic check-then-act lock or rate limiter:**
   ```js
   const count = Number(await redis.get(key) || 0);
   if (count < limit) {
     await redis.incr(key);
     await redis.expire(key, 60); // crash before expire -> permanent key!
   }
   ```
   *Why banned:* TOCTOU race and orphaned TTL-less keys. Use `SET key token NX PX ms` + Lua unlock or atomic Lua/`EVALSHA` rate limiters.
