# ban-explicit-any

`any` is dangerous and undermines static types. Prefer a more specific type, or `unknown`. Do not introduce `any`. The style guide's allowance is a documented suppression for a legitimate case such as a test mock. Do not take that allowance. The hard ban forbids `any`, including in a test.

Source: https://google.github.io/styleguide/tsguide.html
