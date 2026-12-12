# Use RAII Drop Guards for Per-Key Concurrency Slots and Permits

When tracking in-flight per-key concurrency slots (e.g., an active set of job IDs, per-account locks, or bounded worker permits), acquire and release the slot through an RAII guard implementing `Drop` rather than manual `insert()` / `remove()` calls around a body.

## Why

Manual `remove()` at the end of a function or async block leaks the slot on early `?` returns, `break`/`return`, cancelled futures, or panics — permanently locking that key until process restart.

## Rule

Wrap slot acquisition in a small owned guard type whose `Drop` removes the key (or releases the permit) unconditionally:

```rust
struct SlotGuard {
    active: Arc<Mutex<HashSet<String>>>,
    key: String,
}

impl Drop for SlotGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.active.lock() {
            guard.remove(&self.key);
        }
    }
}
```

Hold the guard for the exact lifetime of the critical operation and let scope exit (normal return, `?`, future cancellation, or unwind) release the slot automatically.
