# Isolate Styles Across Embedded and Third-Party Surfaces

Scope component and vendored registry styles so global bare-tag selectors never bleed into embedded widgets, modals, or host pages.

## Why

Vendored components or widget embeds that emit unlayered bare-tag resets (`button { ... }`, `a { ... }`, `* { ... }`) break host typography, dialogs, and focus indicators unpredictably.

## Rule

- Use CSS Layers (`@layer`), CSS Modules, scoped tokens/custom properties, or Shadow DOM for embedded widgets.
- When vendoring a third-party registry component, inspect its CSS for global tag selectors, unprefixed CSS variable collisions, or `!important` overrides before committing.
- Prefix shared widget CSS variables with the component or design-system namespace so dark/light theme toggles never collide.
