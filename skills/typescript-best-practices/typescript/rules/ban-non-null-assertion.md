# ban-non-null-assertion

Do not write the postfix non-null assertion `!`. It tells the checker that an expression is not `null` or `undefined`, which is new information, and it is often a sign the code is not type-safe. Structure the logic so nullability is already understood, as in `example.property?.includes('baz') ?? false` rather than `example.property!.includes('baz')`. The typescript-eslint `strict` config enables this rule. Do not keep a `!` because `recommended` omits the rule.

Source: https://typescript-eslint.io/rules/no-non-null-assertion/
