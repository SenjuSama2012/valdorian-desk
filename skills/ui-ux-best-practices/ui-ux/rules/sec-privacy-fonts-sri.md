# Self-Host Fonts and Require Subresource Integrity on External Assets

Self-host fonts by default via `@fontsource` / `@fontsource-variable/*` or local `.woff2` bundles. Never hotlink `fonts.googleapis.com` or `fonts.gstatic.com` by default, and never load unverified third-party scripts or stylesheets without Subresource Integrity (SRI).

## Why

Hotlinking external font CDNs leaks every visitor's IP address and page context to a third party on first paint, breaks offline/air-gapped apps, and creates a supply-chain dependency. Unverified third-party CDN scripts execute arbitrary code if compromised.

## Rule

- Bundle open-source fonts locally (`@fontsource/*` or app-owned `.woff2` served from the app's own origin).
- If an external CDN stylesheet or script is explicitly opted into (and documented in `.senju-ui-check.json` `allowExternalFonts` when applicable), pin an immutable versioned URL and include both `integrity="sha384-..."` and `crossorigin="anonymous"`.
- Verify bundled fonts actually load (`FontFace.status === "loaded"`) from a plain static HTTP server against `dist/`.
