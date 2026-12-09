# effect-copy-into-state

`useEffect` watches `firstName` and `lastName` and calls `setFullName(firstName + ' ' + lastName)`. That Effect's only job is to copy props into state. It is quarantined because the page marks this as the pattern not to write: render already has both names, and the Effect adds a pass that still shows a stale `fullName`.

Source: https://react.dev/learn/you-might-not-need-an-effect
