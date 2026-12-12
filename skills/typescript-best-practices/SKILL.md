---
name: typescript-best-practices
description: "Use when writing or reviewing TypeScript. Load the core style guide for any TypeScript file, then open only the matching rule files. any, an overriding as, a non-null !, and @ts-ignore, @ts-expect-error, or @ts-nocheck are a hard no-go."
---

# TypeScript best practices

Use this skill for any TypeScript edit, review, or refactor.

## Load

For any TypeScript file, read [typescript/idiomatic-typescript.md](typescript/idiomatic-typescript.md) first. That file is the core style guide. Do not paste it into the prompt.

For a specific rule, open only the matching files the change needs, directly under [typescript/rules/](typescript/rules/). The file name is the index: `ban-` banned forms, `unknown-` the unknown boundary, `narrow-` runtime narrowing (including `narrow-tristate-tagged-union.md` for explicit `keep`/`clear`/`set` patch unions and `narrow-prototype-safe-lookup.md` for `Map`/`Object.create(null)` + capped `localStorage` maps), `wire-` cross-language wire contracts (`wire-casing-parity.md` for `snake_case`/`camelCase` DTO parity tests), `assert-` assertion limits, `strict-` strictNullChecks and noImplicitAny. Do not list the directory. Do not open [typescript/restricted/](typescript/restricted/) as part of that lookup. The core guide's lookup means this same lookup.

When the core guide and a rule file disagree, the core guide wins. The ban below wins over both.

## Restricted notes

[typescript/restricted/](typescript/restricted/) holds the files that teach how to turn the checker off. They stay out of the normal rules lookup. Open one only when the user explicitly asks for that file. Reading one does not lift the ban below.

## Hard no-go

Do not tell the checker a type it cannot see. Do not write `any`, an `as` that overrides the checker (including `as any as` and `as unknown as`), a non-null `!`, or `@ts-ignore`, `@ts-expect-error`, or `@ts-nocheck`. A single `as` to a more specific type the checker already accepts is not this ban. They turn the check off, and a comment does not turn it back on. `strict` stays on. `@ts-check` is not banned.

This ban wins over the core guide, over examples in files directly under `typescript/rules/`, and over the files in `typescript/restricted/`. The Google style guide allows a commented assertion and a documented `any` in tests, and typescript-eslint allows a described `@ts-expect-error`. Those allowances do not lift this ban. Do not add one of these forms.
