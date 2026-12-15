# Polish Typography Rhythm and Concentric Corner Radii

Align numeric columns with `font-variant-numeric: tabular-nums`, balance display headings with `text-wrap: balance`, and keep nested container radii concentric (`innerRadius = outerRadius - padding`).

## Why

Proportional digits jitter horizontally in tables, timers, and counters; mismatched corner radii on nested pills and cards look subtly misaligned and amateurish.

## Rule

- Apply `font-variant-numeric: tabular-nums` (`tabular-nums`) to data tables, metrics, counters, timestamps, and progress percentages.
- Apply `text-wrap: balance` to short hero/card headings (`h1`–`h3`) and `text-wrap: pretty` to body paragraphs where supported.
- Compute nested border radii concentrically (`outerRadius = innerRadius + gap/padding`, floored at `0px`).
- *Severity note:* Violations of this micro-polish rule are **Non-Blocking Polish** (`review-followup` per `skills/ui-ux-standards/SKILL.md`), never a Hard Failure.
