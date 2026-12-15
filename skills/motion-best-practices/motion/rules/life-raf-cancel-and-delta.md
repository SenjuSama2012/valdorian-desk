# Cancel `requestAnimationFrame` Loops with Disposed Guards and Clamped Delta Time

Every `requestAnimationFrame` loop must store its active handle, guard against scheduling after cleanup (`disposed = true`), cancel on unmount, and clamp frame `dt` for refresh-rate independence.

## Why

Uncleaned `rAF` loops leak callbacks on every remount, burn CPU/battery in background tabs, and explode physics integrators when a hidden tab resumes with a multi-second `dt` spike.

## Rule

```ts
let rafId = 0;
let disposed = false;
let prev = performance.now();

function tick(now: number) {
  if (disposed) return;
  const dt = Math.min((now - prev) / 1000, 0.05); // clamp <= 50ms
  prev = now;
  step(dt);
  rafId = requestAnimationFrame(tick);
}

rafId = requestAnimationFrame(tick);
return () => {
  disposed = true;
  cancelAnimationFrame(rafId);
};
```

- Always advance motion using `dt` (not per-frame constants) so 60Hz, 120Hz, and 240Hz displays move at identical physical speed.
