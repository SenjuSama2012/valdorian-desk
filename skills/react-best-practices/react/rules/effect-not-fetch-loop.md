# effect-not-fetch-loop

Fetching in an Effect is allowed when it synchronizes results with a query. Leave that fetch out when render or a handler already knows the answer. A framework's built-in fetch is often the better place for the same synchronization.

Source: https://react.dev/learn/you-might-not-need-an-effect
