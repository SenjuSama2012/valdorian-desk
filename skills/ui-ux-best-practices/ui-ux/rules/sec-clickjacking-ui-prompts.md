# Keep Security Prompts Opaque and Free of Pointer Passthrough

Security-sensitive dialogs (permissions, destructive confirmations, OAuth/consent, payment, or sign-in prompts) must render with an opaque surface, unambiguous framing, and zero `pointer-events: none` passthrough over underlying controls.

## Why

Semi-transparent overlays, misaligned click targets, or pointer passthrough enable UI redressing / clickjacking and accidental user approvals.

## Rule

- Render confirmation and authorization dialogs on an opaque backdrop/surface with high-contrast target and consequence copy.
- Never layer interactive buttons behind `pointer-events: none` masks or deceptive invisible overlays.
- Disable or delay dangerous confirmation actions only when preventing double-click mis-taps after modal open (never trap or block keyboard focus).
- Server-side `Content-Security-Policy: frame-ancestors` and `X-Frame-Options` headers are governed by `skills/security-standards/SKILL.md`.
