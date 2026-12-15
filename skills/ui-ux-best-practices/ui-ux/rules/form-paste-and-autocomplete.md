# Allow Paste/Drop and Semantic `autocomplete` on Auth and Confirmation Fields

Never block paste or drop (`onPaste` `preventDefault()`) on password, OTP, email, or confirmation fields, and supply standard HTML `autocomplete` tokens.

## Why

Blocking paste breaks password managers, passkey/OTP autofill, and users with cognitive or motor disabilities, directly violating WCAG 2.2 `3.3.8` (Accessible Authentication). It decreases security by forcing shorter, memorizable passwords.

## Rule

- Never attach `preventDefault()` or `return false` to `paste` or `drop` handlers on auth/confirmation inputs.
- Pair every `<input>` with an explicit `<label htmlFor="...">` and accurate `autocomplete` token (`username`, `current-password`, `new-password`, `one-time-code`, `email`).
- For multi-digit OTP inputs, support pasting the entire code into the first box and automatically distributing digits across inputs.
