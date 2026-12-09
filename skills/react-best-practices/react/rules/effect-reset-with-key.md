# effect-reset-with-key

Reset state when an id changes by passing that id as `key` (`<Profile userId={userId} key={userId} />`) so React remounts the child. Do not clear that state with an Effect full of setters.

Source: https://react.dev/learn/you-might-not-need-an-effect
