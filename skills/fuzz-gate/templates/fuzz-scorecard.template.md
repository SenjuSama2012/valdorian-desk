# Exploratory Fuzz Scorecard & Trend Ledger

<!-- CUSTOMIZE: Copy to docs/FUZZ-SCORECARD.md. Keep all entries strictly free of personal data, secrets, private LAN/CGNAT IPs, and concrete OS home paths. -->

Longitudinal **exploratory UX, domain rigor, accessibility, persistence, and security** scores (`0–10`) across releases and milestones.

> **Methodology:** See [`docs/agents/deep-fuzz-rubric.md`](./agents/deep-fuzz-rubric.md).

---

## 1. Longitudinal Score Trend (`0–10`)

| Lens | Baseline (`<sha>`) | Milestone (`<sha>`) | Target |
| --- | :---: | :---: | :---: |
| **First-Time / Everyday User *(Front-Door Priority)*** | — | — | **9.5+** |
| **Power User / Domain Expert *(Mastery Ceiling)*** | — | — | **9.5+** |
| **Visual, Responsive, A11y & State-Persistence Sweeper** | — | — | **9.5+** |
| **Hostile Breaker, Persistence & Security** | — | — | **10.0** |
| `<!-- Optional Project-Specific Lens -->` | — | — | **9.5+** |

---

## 2. Run History & Remediation Log

### `<Milestone / Feature Name>` (`<commit-sha>`)
- **Date:** `YYYY-MM-DD`
- **Cadence & Worker Topology:** `Feature-Integration | Full Milestone` · `<N> Tier 1 + <M> Tier 2 (headless|watch) | <K> Tier 3`
- **Stability & Integrity:** `<0> crashes, <0> uncaught/console errors, <integrity/FK check result>`
- **Scores (`0–10`):** Front-Door `—` · Expert `—` · Visual/State `—` · Hostile `—`
- **Fixed & Regression-Locked Findings (`[PROD]`):**
  1. `<!-- Summary + regression test path -->`
- **`[PREVIEW-ONLY]` Parity Notes:**
  1. `<!-- None or summary -->`
- **Non-Blocking `fuzz-followup` Issues Filed:**
  - `<!-- #<n> (Major | Minor) — one-line summary -->`

---

## 3. Deferred Follow-Ups

<!-- Populate ONLY when the issue tracker API is unreachable during a fuzz run. commit-push-pr's pre-PR safety check files any entries here once reachable. Leave empty otherwise. -->

- *(none)*

---

## 4. Update & Sanitization Rules

1. Add a new column to Section 1 with the commit short SHA and honest `0–10` scores per active lens (never inflate scores).
2. Append a concise run entry to Section 2 recording stability metrics, `[PROD]` vs `[PREVIEW-ONLY]` findings, regression tests added, and `fuzz-followup` issue links.
3. Keep all entries 100% synthetic / sanitized — zero personal data, private LAN/CGNAT IPs, credentials, or concrete OS home paths (enforced by `node scripts/pre-push-leak-check.mjs`).
