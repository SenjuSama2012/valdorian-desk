# ref-not-for-render

A ref is retained across renders. Setting state re-renders. Writing `ref.current` does not. Use a ref for a value the screen does not render from: a DOM node, a timer id, or a previous value. Do not keep state the UI depends on in a ref.

Source: https://react.dev/learn/escape-hatches
