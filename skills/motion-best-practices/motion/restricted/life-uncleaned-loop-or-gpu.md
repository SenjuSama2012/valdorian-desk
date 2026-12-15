# life-uncleaned-loop-or-gpu

Starting `requestAnimationFrame` without `cancelAnimationFrame` + a disposed guard, registering component GSAP tweens/`ScrollTrigger` outside `useGSAP()`/`gsap.context().revert()`, or mounting WebGL canvases without `.dispose()` on unmount is quarantined because it leaks callbacks, duplicates scroll pins on StrictMode double-mount, and exhausts Chromium's 16-WebGL-context ceiling.

See `rules/life-raf-cancel-and-delta.md`, `rules/life-gsap-usegsap-context.md`, `rules/life-strictmode-double-mount.md`, and `rules/gpu-dispose-on-unmount.md`.
