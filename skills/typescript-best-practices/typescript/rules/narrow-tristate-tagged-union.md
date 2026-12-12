# Use Explicit Tagged Unions for Tri-State Patch Fields

Never model tri-state JSON or IPC patch fields (*keep existing*, *clear to empty*, *set new value*) with nested optional/nullable types such as `T | null | undefined`.

## Why

JSON serializers drop `undefined`, bridge codecs collapse omitted keys and `null`, and callers frequently pass `null` when they meant *"leave unchanged"* — silently wiping stored fields.

## Rule

Represent every tri-state patch field with an explicit discriminated union:

```ts
export type FieldPatch<T> =
  | { readonly kind: "keep" }
  | { readonly kind: "clear" }
  | { readonly kind: "set"; readonly value: T };
```

Narrow exhaustively on `patch.kind` at both the TypeScript boundary and the backend handler.
