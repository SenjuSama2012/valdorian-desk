# Test Motion Deterministically Without `sleep()`

Assert animated UI state, reduced-motion fallbacks, and cleanup lifecycles deterministically using reduced-motion media emulation, Playwright `animations: "disabled"`, fake timers/rAF mocks, or explicit DOM state assertions — never arbitrary `sleep(500)` calls.

## Why

Hardcoded `sleep()` waits make test suites slow and flaky under CI CPU load, while un-tested reduced-motion or unmount paths let StrictMode and WebGL context leaks slip into production.

## Rule

- In browser E2E tests (e.g., Playwright), pass `{ animations: "disabled" }` for visual/layout assertions and explicitly run a test pass with `page.emulateMedia({ reducedMotion: "reduce" })` to verify all content remains visible and interactive.
- In unit/integration tests for `rAF` loops, GSAP contexts, or WebGL renderers, inject a controllable clock/frame stub, mount and unmount twice (simulating React StrictMode), and assert `cancelAnimationFrame` / `.revert()` / `.dispose()` were called with zero lingering timers or listeners.
- Wait on semantic end states (`aria-expanded`, `data-state="open"`, `hidden`, element visibility), never arbitrary wall-clock delays.
