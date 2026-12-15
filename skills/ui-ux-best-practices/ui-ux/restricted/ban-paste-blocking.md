# ban-paste-blocking

Calling `event.preventDefault()` or `return false` inside `paste` or `drop` handlers on password, OTP, email, or confirmation fields is quarantined because it breaks password managers, autofill, and WCAG 2.2 `3.3.8` (Accessible Authentication), forcing weaker passwords.

Allow paste/drop freely and supply standard `autocomplete` attributes. See `rules/form-paste-and-autocomplete.md`.
