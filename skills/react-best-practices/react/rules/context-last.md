# context-last

Props are the normal path. Context lets a parent publish information anywhere below it without passing it through every middle component, and it is easy to overuse. Passing props several levels deep does not by itself justify context. Pass the props, even a dozen of them, so the flow stays explicit. Or extract components and pass JSX as `children` so a layout component does not forward data it does not use. Consider context only after those two.

Source: https://react.dev/learn/passing-data-deeply-with-context
