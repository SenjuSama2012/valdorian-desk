# Roll Back Optimistic UI Updates Cleanly on Failure

Whenever the UI updates optimistically before server confirmation, snapshot prior state and roll back deterministically with a clear error message if the mutation fails.

## Why

Leaving phantom checked boxes, renamed titles, or removed rows in local state after a rejected request causes silent data loss when the user navigates away.

## Rule

- Capture the exact pre-mutation snapshot (or derive optimistic overlays from pending mutation entries) before applying optimistic UI changes.
- On error, restore the previous state, announce the failure cleanly (e.g., error banner/toast with Retry), and keep user edits intact where applicable.
- Never use optimistic updates for irreversible destructive or financial/security-critical actions — wait for authoritative backend confirmation.
