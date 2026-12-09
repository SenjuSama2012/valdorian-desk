# key-generated-during-render

A list item uses `key={Math.random()}`, so the key is generated while rendering and never matches on the next render. It is quarantined because the page marks keys that change, and keys generated during render, as the pattern not to write.

Source: https://react.dev/learn/rendering-lists
