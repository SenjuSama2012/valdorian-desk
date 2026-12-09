# ban-empty-object-type

Do not use the empty object type `{}`, an interface with no fields, or a type alias to `{}`. `{}` means any non-nullish value, including `0` and `""`, not an object with no properties. Use `unknown` for any value, including `null` and `undefined`. Use `object` for any object. This rule does not report `{}` when it is only a constituent of an intersection, as in `T & {}`, and it does not report an interface that extends more than one interface. Leave those in place. This rule is on in `recommended`.

Source: https://typescript-eslint.io/rules/no-empty-object-type/
