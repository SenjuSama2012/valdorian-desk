# Survive React StrictMode Double-Mount Without Dead Loops or Leaked Contexts

Every imperative animation engine, `rAF` controller, `IntersectionObserver`, `ResizeObserver`, or WebGL/Canvas manager held in a ref or effect must clean up idempotently and re-arm cleanly on remount.

## Why

React 18+ StrictMode intentionally executes `mount -> cleanup -> remount` in development while keeping the same `useRef` instance. Controllers that flip `disposed = true` without re-arming stay permanently frozen, while uncleaned WebGL canvases rapidly hit Chromium's 16-context ceiling.

## Rule

- Cross-reference `skills/react-best-practices/react/rules/effect-strictmode-rearm.md`: expose an idempotent `rearm()` / `start()` method on `useRef`-held motion controllers called at the top of `useEffect`, paired with `dispose()` / `stop()` in cleanup.
- Ensure every async setup step (shader compile, texture fetch, WASM init) checks a local `cancelled` flag after every `await` before attaching listeners or starting a render loop.
