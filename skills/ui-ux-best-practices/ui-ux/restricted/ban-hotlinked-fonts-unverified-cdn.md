# ban-hotlinked-fonts-unverified-cdn

Hotlinking third-party font CDNs (`fonts.googleapis.com` / `fonts.gstatic.com`) by default or loading unverified external scripts/stylesheets without Subresource Integrity (`integrity` + `crossorigin`) is quarantined because it leaks user IP addresses on every page load, breaks offline reliability, and introduces silent supply-chain execution risks.

Self-host fonts via `@fontsource` or local `.woff2` bundles and pin SRI on any explicitly opted-in external asset. See `rules/sec-privacy-fonts-sri.md`.
