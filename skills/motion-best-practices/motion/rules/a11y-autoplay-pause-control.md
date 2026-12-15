# Provide Pause/Stop/Hide Controls for Auto-Playing Motion Lasting Over 5 Seconds

Any auto-playing, looping, or continuously moving visual (marquee, carousel, background shader, ambient canvas, animated SVG) that starts automatically, lasts longer than `5 seconds`, and appears alongside readable content must provide a visible mechanism to pause, stop, or hide it (WCAG `2.2.2`).

## Why

Continuous peripheral movement makes reading impossible for users with ADHD, vestibular sensitivity, or cognitive disabilities.

## Rule

- Either finish ambient entrances within `5s` and settle cleanly to rest, or provide a keyboard-accessible **Pause animation** toggle (`aria-pressed`) in close proximity to the moving surface.
- Respect `prefers-reduced-motion: reduce` by defaulting continuous ambient motion to its paused/static state on load.
