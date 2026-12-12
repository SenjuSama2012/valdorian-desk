# Stabilize Long-Lived Listeners With Callback Refs and Guard Post-`await` State (TOCTOU)

Mount long-lived external event listeners (IPC streams, window events, WebSocket channels) once and invoke the latest handler through a callback ref. Inside async handlers, re-read live state/refs **after** every `await` before committing.

## Why

- Putting unstable callbacks in a `useEffect` dependency array tears down and re-subscribes listeners on every render, dropping events in the gap.
- Capturing React state before an `await` and writing it back afterward overwrites newer user edits or updates an unmounted/switched view (classic post-`await` TOCTOU).

## Rule

1. Keep the latest callback in a ref (`onEventRef.current = onEvent`) and register the listener once in `useEffect(..., [])`.
2. After any `await` in an effect or event handler, check both a cancellation/version token (e.g., `if (cancelled || activeIdRef.current !== requestId) return;`) and current ref values before calling `setState`.
