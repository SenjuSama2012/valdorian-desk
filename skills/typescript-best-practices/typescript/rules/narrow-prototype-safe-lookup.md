# Use Prototype-Safe Lookups and Cap `localStorage` Deserialized Maps

Never index a plain `{}` object with untrusted or user-supplied string keys (`obj[key]`), and never deserialize unbounded maps from `localStorage`.

## Why

Plain objects inherit `Object.prototype` properties (`constructor`, `toString`, `valueOf`, `__proto__`), so `dict["constructor"]` returns a truthy function instead of `undefined` and breaks lookup logic or enables prototype-pollution bugs. Uncapped `localStorage` maps can grow indefinitely or crash parsing on corrupt entries.

## Rule

1. Use `Map<string, V>` (preferred) or `Object.create(null)` paired with `Object.hasOwn(dict, key)` for any string-keyed lookup whose key originates from user input, URLs, IPC, or JSON.
2. When hydrating a map/record from `localStorage`, parse as `unknown`, validate entries at runtime, reject `__proto__`/`constructor`/`prototype` keys, and enforce an explicit maximum entry count (and value size cap).
