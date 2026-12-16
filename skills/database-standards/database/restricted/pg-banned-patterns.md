# pg-banned-patterns (Restricted)

> Banned PostgreSQL anti-patterns. Do not open during normal lookup unless the user explicitly asks for this file.

## Banned Patterns

1. **Blocking index creation & inline constraint validation on live tables:**
   ```sql
   CREATE INDEX idx_orders_user ON orders (user_id); -- locks writes
   ALTER TABLE orders ADD CONSTRAINT fk_user FOREIGN KEY (user_id) REFERENCES users (id); -- locks both tables
   ```
   *Why banned:* Use `CREATE INDEX CONCURRENTLY` (outside a tx) and `ADD CONSTRAINT ... NOT VALID` + `VALIDATE CONSTRAINT`.

2. **Unbounded `ALTER TABLE` locks & volatile `DEFAULT` rewrites:**
   ```sql
   -- Missing SET lock_timeout!
   ALTER TABLE events ADD COLUMN trace_id UUID NOT NULL DEFAULT gen_random_uuid();
   ```
   *Why banned:* Queues behind long queries blocking all traffic and forces an `ACCESS EXCLUSIVE` full-table rewrite.

3. **Session-scoped state under PgBouncer transaction pooling:**
   ```sql
   SET app.tenant_id = 'acme';      -- leaks across clients!
   SELECT pg_advisory_lock(42);     -- pinned to backend connection!
   ```
   *Why banned:* Use `SET LOCAL` and `pg_advisory_xact_lock(42)` inside an explicit transaction.
