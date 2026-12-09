# assert-erased-overlap

A type assertion is erased and performs no runtime check. The checker allows it only when the target is a more specific or less specific version of the current type. Do not use an assertion in place of a check. When the checker rejects the assertion, do not force the conversion with a second assertion.

Source: https://www.typescriptlang.org/docs/handbook/2/everyday-types
