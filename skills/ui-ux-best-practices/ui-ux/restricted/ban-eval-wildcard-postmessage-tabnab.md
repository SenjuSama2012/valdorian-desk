# ban-eval-wildcard-postmessage-tabnab

Using `eval()`, `new Function()`, string-argument `setTimeout`/`setInterval`, `postMessage(secret, "*")`, `message` listeners without strict `event.origin === EXPECTED_ORIGIN` verification, or `target="_blank"` external links without `rel="noopener noreferrer"` is quarantined because each breaks CSP, leaks sensitive cross-origin payloads, or enables reverse tabnabbing.

See `rules/sec-csp-clean-ui-shaders.md`, `rules/reg-postmessage-origin-check.md`, and `rules/reg-external-links-noopener.md`.
