# ban-unsafe-function-type

Do not use the built-in `Function` type. It can be called with any arguments, it returns `any`, and it also accepts a class or a plain object that merely has `Function`'s properties. Write the parameters and the return type with function type syntax. Use `() => void` for a function with no parameters whose return is ignored. Use `(...args: never) => unknown` for a top type that any function can be assigned to and that cannot be called. Do not use `Function` as that catch-all. This rule is on in `recommended`.

Source: https://typescript-eslint.io/rules/no-unsafe-function-type/
