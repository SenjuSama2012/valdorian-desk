# Cap Canvas and WebGL Backing-Store DPR at `<= 2`

Clamp `window.devicePixelRatio` to `Math.min(window.devicePixelRatio || 1, 2)` when sizing HTML5 `<canvas>` or WebGL/Three.js/OGL renderers, and resize cleanly via `ResizeObserver`.

## Why

3x–4x mobile displays allocate `9x–16x` pixel fill-rate buffers when un-capped, causing severe shader frame drops, thermal throttling, and GPU memory spikes with zero perceptible sharpness gain over 2x.

## Rule

```ts
const dpr = Math.min(window.devicePixelRatio || 1, 2);
canvas.width = Math.max(1, Math.floor(rect.width * dpr));
canvas.height = Math.max(1, Math.floor(rect.height * dpr));
```

- Observe element bounds with `ResizeObserver` (not only `window.resize`) and guard against `0x0` dimensions when hidden.
- Cap fragment-shader-heavy hero canvases even lower (`<= 1.5`) when profiling shows GPU-bound frames on integrated graphics.
