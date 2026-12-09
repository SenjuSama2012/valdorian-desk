# assert-literal-annotation

Annotate an object literal with its type (`const value: Foo = { ... }`). Do not write `as Foo` on that literal. The annotation reports extra fields and renamed fields. The assertion does not. Do not assert a literal to slip a field past the checker.

Source: https://google.github.io/styleguide/tsguide.html
