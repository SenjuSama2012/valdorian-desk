# pg-pooling-multitenancy

> Keep PostgreSQL connections safe under PgBouncer transaction pooling, wrap multi-step writes in explicit transactions, and enforce transaction-scoped tenant isolation.

## Contract

1. **PgBouncer transaction-pooling hygiene:**
   - In transaction-pooling mode, backend connections rotate between clients after every `COMMIT`/`ROLLBACK`.
   - **Never** use session-scoped `SET` (without `LOCAL`), `RESET`, `LISTEN`/`NOTIFY`, SQL-level `PREPARE`/`DEALLOCATE`, temporary tables across transactions, or session-scoped `pg_advisory_lock(...)`.
   - **Always** use `SET LOCAL` (automatically reset at transaction end), `pg_advisory_xact_lock(...)`, and protocol-level prepared statements (`max_prepared_statements > 0` on PgBouncer 1.21+).
2. **Explicit transaction boundaries for multi-step writes:**
   - Never issue dependent `INSERT`/`UPDATE`/`DELETE` statements in autocommit mode — a mid-flight error or crash leaves partial state.
   - Wrap multi-step state mutations (including outbox enqueues) in explicit `BEGIN ... COMMIT` (or ORM `db.transaction(...)`).
3. **Multi-tenant isolation:**
   - Scope every tenant-owned query and unique index by `tenant_id`.
   - When using Row-Level Security (RLS), set tenant context exclusively via `SET LOCAL app.tenant_id = ...` inside a transaction and enable `ALTER TABLE ... FORCE ROW LEVEL SECURITY` so table owners cannot silently bypass policies.
4. **Parameterized queries only:**
   - Bind all values with positional parameters (`$1`, `$2`). For dynamic identifiers, use an explicit allowlist or `format('%I', ...)` — see `skills/security-standards/SKILL.md`.
