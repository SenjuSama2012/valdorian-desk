# Pause Off-Screen and Background-Tab Animations and Shaders

Every continuous canvas, WebGL shader, or ambient animation loop must pause automatically when scrolled out of the viewport (`IntersectionObserver`) or when the browser tab is hidden (`document.visibilitychange`).

## Why

Running continuous WebGL shaders or `rAF` loops off-screen or in background tabs drains laptop/mobile batteries, spins fans, and starves active content on the page.

## Rule

- Track both `isIntersecting` (from `IntersectionObserver`, e.g., `threshold: 0.01`) and `document.visibilityState === "visible"`.
- Start the `rAF` loop only when `isIntersecting && isVisible && !reducedMotion && !pausedByUser`; cancel immediately when any condition turns false and reset `prevTimestamp` on resume so `dt` never jumps.
- Disconnect the `IntersectionObserver` and remove the `visibilitychange` listener on unmount.
