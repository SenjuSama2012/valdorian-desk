# pg-append-only-bloat

> Separate high-churn append-only logs and sync deltas from hot OLTP tables and retire old data via partitioning instead of massive `DELETE` sweeps.

## Contract

1. **Keep append-only streams out of hot OLTP tables:**
   - Mixing unbounded audit logs, webhook deliveries, event streams, or opaque sync deltas into core transactional tables bloats indexes, degrades cache hit ratios, and starves autovacuum.
   - Store high-churn append-only records in dedicated tables with explicit retention policies.
2. **Time-partitioned retention over bulk `DELETE`:**
   - Massive `DELETE FROM audit_log WHERE created_at < ...` sweeps generate huge WAL volumes, leave dead tuples across pages, and trigger expensive autovacuum cycles (without shrinking disk space unless rewritten).
   - Partition append-only tables by time range (`PARTITION BY RANGE (created_at)`) and drop expired windows via `ALTER TABLE ... DETACH PARTITION ... CONCURRENTLY;` followed by `DROP TABLE <partition>;`.
3. **Bounded compaction & no `VACUUM FULL` in live paths:**
   - Never run `VACUUM FULL` or `CLUSTER` on live production tables (acquires `ACCESS EXCLUSIVE` for the full rewrite duration).
   - If batched cleanup is unavoidable on a non-partitioned table, delete in small bounded primary-key chunks (e.g., 1,000–5,000 rows per transaction with brief pauses) so autovacuum and replication lag stay bounded.

## Non-Blocking (`review-followup`)
- Tuning per-table `autovacuum_vacuum_scale_factor` / `autovacuum_vacuum_cost_limit` on hot tables.
- Adding covering/partial indexes on growing filter or `ORDER BY` columns.
