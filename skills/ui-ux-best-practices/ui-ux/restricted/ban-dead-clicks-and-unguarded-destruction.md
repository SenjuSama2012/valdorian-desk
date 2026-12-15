# ban-dead-clicks-and-unguarded-destruction

Shipping silent dead-click / no-op controls, async views without explicit loading/empty/error states, or irreversible destructive actions without explicit target-and-consequence confirmation (or a reversible Undo toast) is quarantined because it destroys user trust and causes unrecoverable data loss.

See `rules/state-loading-empty-error.md` and `rules/state-destructive-confirm-vs-undo.md`.
