# Choose Undo Toast for Reversible Deletes and Explicit Confirmation for Irreversible Ones

Match friction to blast radius: use a timed **Undo** toast for reversible actions (archive, dismiss, soft-delete) and an explicit confirmation dialog for irreversible or high-impact destruction.

## Why

Confirmation dialogs on every minor action train users to click "OK" blindly, while zero confirmation on irreversible deletes causes catastrophic accidental data loss.

## Rule

- **Reversible actions:** Execute immediately (or defer commit briefly) and provide an accessible **Undo** control with sufficient time (`>= 5s`, paused on hover/focus).
- **Irreversible destruction:** Require an explicit confirmation dialog naming the exact **target** (e.g., `"Delete workspace 'Acme'?"`) and **consequence** (e.g., `"Permanently removes 42 records; cannot be undone."`), with a visually distinct destructive action label (`"Delete workspace"`, never generic `"OK"`/`"Yes"`).
- Default initial focus inside destructive confirmation dialogs to the safe **Cancel** action so an accidental `Enter` press never destroys data.
