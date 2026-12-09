# ban-any-disables-checking

To turn checking off for a value, annotate it `any` (`const value: any = input`) or assert to it (`input as any`). After that, property reads, calls, and assignments that would have been errors are accepted, because `any` disables further checking. The same hole is an implicit `any`, which is what the checker fills in when no type is given; `noImplicitAny` flags that form, and an explicit `any` is how the flag is cleared without a real type. This file is restricted because that is how the checker is told to stop looking. The hard ban forbids explicit and implicit `any`.

Source: https://www.typescriptlang.org/docs/handbook/2/everyday-types
