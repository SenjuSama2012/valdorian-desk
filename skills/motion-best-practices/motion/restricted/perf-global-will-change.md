# perf-global-will-change

Applying `will-change` or `transform: translateZ(0)` globally on `*`, page wrappers, or repeating list items is quarantined because it allocates excessive GPU texture VRAM, degrades text rasterization, and stalls mobile/integrated GPUs.

Reserve `will-change` for actively animating profiled layers and reset to `auto` when idle. See `rules/perf-will-change-sparingly.md`.
