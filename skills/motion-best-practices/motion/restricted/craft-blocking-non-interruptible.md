# craft-blocking-non-interruptible

Locking user input until an animation finishes, making transitions non-interruptible mid-flight, or adding entrance delays (`> 0ms` spatial delay or `> 150ms` total) to high-frequency (`> 50x/day`) keyboard/command surfaces (`Cmd+K`, context menus, rapid list navigation) is quarantined because it actively slows down power-user workflows and makes interfaces feel sticky.

See `rules/craft-duration-and-frequency.md` and `rules/craft-interruptible-springs.md`.
