# Apply `will-change` Sparingly and Dynamically

Never apply static `will-change` or `translateZ(0)` promotion hacks globally (`*`, page wrappers, or repeating list rows). Reserve `will-change` strictly for an actively animating hero/layer that shows measured jank, and remove it when idle.

## Why

Every promoted compositor layer allocates dedicated GPU texture VRAM. Promoting hundreds of cards or `*` exhausts GPU memory on mobile/integrated GPUs, triggers texture thrashing, and blurs rasterized text.

## Rule

- Let the browser promote layers automatically during active `transform`/`opacity` animations first; only add `will-change: transform` when DevTools profiling proves rasterization stalls.
- Apply `will-change` only immediately before interaction (e.g., on pointer enter / drag start) and reset to `will-change: auto` once the transition completes.
