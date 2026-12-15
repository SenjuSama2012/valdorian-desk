# Enforce Exact Origin Checks on `postMessage`

Never send sensitive data with `targetWindow.postMessage(payload, "*")`, and never process incoming `message` events without verifying `event.origin === EXPECTED_ORIGIN` (and `event.source` when applicable).

## Why

A wildcard `"*"` targetOrigin leaks payloads to whatever origin happens to be navigated in the receiving frame. Skipping `event.origin` validation lets any third-party window or iframe forge commands into the app.

## Rule

```ts
const EXPECTED_ORIGIN = "https://example.invalid";

window.addEventListener("message", (event) => {
  if (event.origin !== EXPECTED_ORIGIN) return;
  if (event.source !== expectedFrame.contentWindow) return;
  // Validate payload shape explicitly before acting.
});

expectedFrame.contentWindow?.postMessage(payload, EXPECTED_ORIGIN);
```

- Never match origins with `.includes()`, `.startsWith()`, or unanchored regexes.
- Validate message payload schemas defensively before updating UI state.
