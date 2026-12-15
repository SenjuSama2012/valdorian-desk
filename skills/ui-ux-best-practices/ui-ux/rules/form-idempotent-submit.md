# Guard Forms and Action Buttons Against Double Submission

Prevent duplicate mutations from rapid double-clicks, Enter key repeats, or slow networks while keeping the button focusable and communicating pending status clearly.

## Why

Double-submitting create, payment, or invite actions creates duplicate records, race conditions, and confusing error toasts.

## Rule

- Track in-flight submission state (`isSubmitting`) and ignore re-entrant submit calls immediately at the start of the handler.
- Prefer `aria-disabled="true"` (with an early return in `onClick`/`onSubmit` and pending indicator) over removing the button from the DOM so keyboard focus is not dropped mid-action; send an idempotency key when the backend supports one.
- Preserve user-entered form values on validation or network failure so the user never has to retype a form after an error.
