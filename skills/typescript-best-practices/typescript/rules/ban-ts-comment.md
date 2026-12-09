# ban-ts-comment

Do not suppress a compiler error with a ts comment directive. Correct the types so the directive is unnecessary. The recommended config reports `@ts-ignore` and `@ts-nocheck`, including when a description sits on the same line. It allows `@ts-expect-error` only when a description follows the directive on the same line, and that description must be at least 3 characters. The strict config raises the minimum to 10 characters. Do not add `@ts-expect-error` to meet either minimum. `@ts-check` is allowed because it enables checking rather than suppressing errors. Do not remove `@ts-check`.

Source: https://typescript-eslint.io/rules/ban-ts-comment/
