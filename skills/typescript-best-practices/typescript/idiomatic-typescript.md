---
name: idiomatic-typescript
description: Use when writing or reviewing TypeScript in any repo. Idiomatic floor, not a second catalog.
---

# Idiomatic TypeScript

The TypeScript lie, the thing you do not use, is telling the checker a type it cannot see.

- Do not use `any`.
- Do not use `as` to override the checker.
- Do not use a non-null `!`.
- Do not use `@ts-ignore`, `@ts-expect-error`, or `@ts-nocheck`.
- `strict` stays on.

## Unknown at the boundary

`any` disables further checking. At a boundary, use `unknown`, or a more specific type. Anything may be assigned to `unknown`. Do not dereference an `unknown` value until it has been narrowed. Keep `noImplicitAny` on so an implicit `any` is flagged.

## Narrow instead of assert

A type assertion is erased and performs no runtime check. The checker accepts it only for a more specific or less specific version of the type it already has. Prefer a runtime check the checker can see, `instanceof` or truthiness. A non-null assertion (`!`) is the same kind of unsafety: it silences the compiler, inserts no runtime check, and can crash. Keep `strictNullChecks` on. Turning it off is a major source of bugs.

## Annotate literals

Give an object literal its type with an annotation (`: Foo`). An assertion (`as Foo`) hides extra fields and renamed fields.

## Lookup

Open only the matching files under `rules/` by prefix-slug name. Do not list that directory. Do not open `restricted/` unless the user explicitly asks for that file.

## Sources

- https://www.typescriptlang.org/docs/handbook/2/everyday-types
- https://typescript-eslint.io/blog/avoiding-anys/
- https://google.github.io/styleguide/tsguide.html
