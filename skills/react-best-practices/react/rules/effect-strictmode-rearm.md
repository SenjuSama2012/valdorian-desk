# Re-Arm `useRef` Imperative Controllers on Effect Mount (React StrictMode)

Imperative controllers held in `useRef` (timers, WebSocket managers, resize observers, audio/canvas engines) that are torn down in a `useEffect` cleanup **must** expose an idempotent `mount()` or `rearm()` method called at the top of the effect.

## Why

React 18+ StrictMode intentionally runs `mount → cleanup → remount` while preserving the same `useRef` instance. If cleanup marks the controller disposed/closed and the effect never re-arms it, the controller stays permanently dead after StrictMode's remount.

## Rule

```tsx
useEffect(() => {
  const controller = controllerRef.current;
  controller.rearm();
  return () => controller.dispose();
}, []);
```

Ensure `rearm()` is idempotent so calling it on both initial mount and StrictMode remount restores subscriptions and internal state cleanly.
