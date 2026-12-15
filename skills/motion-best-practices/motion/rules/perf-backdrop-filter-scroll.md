# Budget `backdrop-filter` and Filter Blur on Scrolling Surfaces

Keep `backdrop-filter: blur(...)` to small, stationary chrome surfaces with conservative blur radii, and never stack multiple blurred translucent layers over fast-scrolling or animated content.

## Why

Every `backdrop-filter` region forces the GPU to copy and multi-pass blur the backdrop pixels every frame anything behind it scrolls or animates, tanking frame rates on integrated GPUs and WebKit/Linux desktops.

## Rule

- Limit `backdrop-filter` to 1–2 small surfaces (e.g., a top navbar or command palette backdrop), never every card in a scrolling feed.
- Keep blur radius modest (`<= 12–16px`), pair with a high-opacity fallback background for readability and `prefers-reduced-transparency`, and test scrolling smoothness on non-discrete GPUs.
