# ban-unvalidated-url-schemes

Binding raw user or external strings directly to `href`, `src`, `action`, `formaction`, `xlink:href`, or `window.open()` without protocol allowlisting is quarantined because `javascript:`, `vbscript:`, and `data:` HTML/SVG URLs execute arbitrary script in the host origin.

Parse and allowlist explicit safe schemes (`https:`, `http:`, `mailto:`) before rendering links or opening windows. See `rules/sec-url-scheme-allowlist.md`.
