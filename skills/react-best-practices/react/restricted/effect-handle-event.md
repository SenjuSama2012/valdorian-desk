# effect-handle-event

A buy button updates state, and an Effect watches that state to send the POST and show the notification. The Effect cannot tell which click happened. It is quarantined because the page marks event work inside an Effect as the pattern not to write: the POST and the notification belong in the click handler.

Source: https://react.dev/learn/you-might-not-need-an-effect
