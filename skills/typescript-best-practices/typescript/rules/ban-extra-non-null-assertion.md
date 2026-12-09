# ban-extra-non-null-assertion

Do not apply `!` more than once on a single value (`foo!!!`, `bar!!!`). Extra assertions do nothing. Do not write `!` on the left of optional chaining (`bar!?.n`). This rule is on in `recommended`. The rule's own corrected samples still include a single `!` (`foo!.bar`, `bar!`). Do not copy that remaining `!`. For `bar!?.n`, the form this rule accepts is `bar?.n`.

Source: https://typescript-eslint.io/rules/no-extra-non-null-assertion/
