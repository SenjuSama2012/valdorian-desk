# Ban Flashing Above 3 Hz (Photosensitive Seizure Safety)

Never flash, strobe, or alternate high-contrast luminance or saturated red areas more than 3 times in any 1-second period (WCAG `2.3.1`).

## Why

Rapid luminance or saturated-red flashing above 3 Hz can trigger photosensitive epileptic seizures.

## Rule

- Keep all skeleton shimmers, pulse indicators, glitch effects, and shader oscillations smooth, low-contrast, and well below `3 Hz` (typically `0.5–1 Hz` gentle sinusoidal transitions).
- Never ship rapid strobe keyframes, high-frequency CRT flicker, or frame-alternating shader flashes.
