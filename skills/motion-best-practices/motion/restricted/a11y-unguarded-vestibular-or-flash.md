# a11y-unguarded-vestibular-or-flash

Shipping flashing motion `> 3 Hz` (WCAG `2.3.1`), spatial/vestibular/shader/View-Transition animations without `prefers-reduced-motion: reduce` fallbacks (WCAG `2.3.3`), or auto-playing loops lasting `> 5s` alongside content without a pause/stop/hide control (WCAG `2.2.2`) is quarantined because it causes physical harm (seizures, nausea) and blocks reading.

See `rules/a11y-three-flashes-ban.md`, `rules/a11y-reduced-motion-replace.md`, `rules/a11y-autoplay-pause-control.md`, and `rules/a11y-motion-config-user.md`.
