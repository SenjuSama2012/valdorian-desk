# assert-bypass-overlap

To make the checker treat a value as another type, write `value as Target`. The assertion is erased and performs no runtime check. The checker allows a single `as` only when `Target` is a more specific or less specific version of the current type. To coerce a pair of types that fail that overlap check, assert twice. The handbook's escape is `value as any as Target`. The other escape is `value as unknown as Target`. Do not put `{}` in the middle. Angle brackets are the same assertion (`<Target>value`). This file is restricted because each of those forms tells the checker a type it cannot see. The hard ban forbids using `as` to override the checker, including both double assertions. Google's preference for `unknown` as the middle type, rather than `any` or `{}`, is still the bypass.

Sources: https://www.typescriptlang.org/docs/handbook/2/everyday-types and https://google.github.io/styleguide/tsguide.html
