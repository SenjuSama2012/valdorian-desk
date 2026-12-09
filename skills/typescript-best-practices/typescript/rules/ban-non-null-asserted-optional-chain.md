# ban-non-null-asserted-optional-chain

Do not write `!` after an optional chain (`foo?.bar!`, `foo?.bar()!`). `?.` already yields `undefined` when the object is `null` or `undefined`. Asserting that result non-nullable is likely wrong: either the object was not nullable and did not need `?.`, or the `!` is a type-safety hole. Keep the chain and drop the `!` (`foo?.bar()`). This rule is on in `recommended`.

Source: https://typescript-eslint.io/rules/no-non-null-asserted-optional-chain/
