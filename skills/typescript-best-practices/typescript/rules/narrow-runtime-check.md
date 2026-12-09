# narrow-runtime-check

Prefer a runtime check the checker can see, `instanceof` or a truthiness check. Do not silence the checker with a type assertion (`x as SomeType`) or a non-null assertion (`y!`). Those are unsafe: they silence the compiler and insert no runtime check, so the code can crash. The style guide says not to use them without an obvious or explicit reason, and to comment why when an assertion is truly safe. Do not add that comment in order to keep the assertion.

Source: https://google.github.io/styleguide/tsguide.html
