# Deep Fuzz Rubric

<!-- CUSTOMIZE: Copy to docs/agents/deep-fuzz-rubric.md and tailor placeholders in ~2 minutes. Keep zero personal data, private LAN/CGNAT IPs, or concrete OS home paths. -->

Opt-in exploratory gate (run when explicitly requested, or before major/minor version bumps and release candidates). Every run is logged honestly in [`docs/FUZZ-SCORECARD.md`](../FUZZ-SCORECARD.md), and every reproducible `P0` and fixed `P1` failure is converted into a permanent automated regression test.

---

## 1. Execution Architecture & Configured Tiers

<!-- CUSTOMIZE: Delete tiers this repo does not use. -->

- **Active Tier(s):** `Tier 1 (web-browser)` | `Tier 2 (desktop-native)` | `Tier 3 (cli-api)`
- **Tier 1 Command / URL:** `<!-- e.g. dev server / static dist server on http://127.0.0.1:4173 -->`
- **Tier 2 Binary / Build Command:** `<!-- e.g. release binary build command (headless default; Watch Mode opt-in 1–4) -->`
- **Tier 3 Command / Harness:** `<!-- e.g. CLI binary / loopback API test command -->`
- **Seed / Fixture Strategy:** `<!-- synthetic generator or safe online DB backup (zero secrets copied) -->`
- **Saved Default Cadence:** `Feature-Integration` *(override per run; hardware-aware probe confirms worker count)*

---

## 2. Universal Persona Matrix & Front-Door Priority Rule

> **Front-Door Priority Rule:** Entry-point clarity for first-time and everyday users is weighted **at least as heavily as** expert mastery. Advanced controls must never leak jargon, clutter, or dead ends onto the front door.

| Lens | Hard Floor | Target Bar | Adversarial Focus |
| --- | :---: | :---: | --- |
| **1. First-Time / Everyday User *(Front-Door Priority)*** | **9.0** | **9.5+** | Cold-start comprehension, plain-language labels and errors, reachable primary CTA, warm empty states, zero dead ends or "moment-I-would-quit" traps. |
| **2. Power User / Domain Expert *(Mastery Ceiling)*** | **9.0** | **9.5+** | Deep workflow fidelity, keyboard/CLI efficiency, edge-case completeness, accurate exports/imports, real domain rigor. |
| **3. Visual, Responsive, A11y & State-Persistence Sweeper** *(or **CLI/API Ergonomics & Output Clarity** for headless repos)* | **9.0** | **9.5+** | Multi-viewport sweep (`900×700`–`1440×900`), dark/light polarity checks, keyboard/focus flow, and draft/state survival across switches *(exact thresholds per `skills/ui-ux-standards/SKILL.md`)*. |
| **4. Hostile Breaker, Persistence & Security** | **10.0** | **10.0** | `0` crashes, `0` uncaught errors, injection/XSS/traversal/auth refusal *(per `skills/security-standards/SKILL.md`)*, DB/file integrity checks, clean offline/timeout recovery. |

### Optional Project-Specific Lenses

<!-- CUSTOMIZE: Add or remove project-specific lenses (e.g., screen-reader flow, multi-tenant isolation, offline sync, i18n/register fluency, AI policy guardrails). -->

| Lens | Hard Floor | Target Bar | Adversarial Focus |
| --- | :---: | :---: | --- |
| `<!-- Example: Multi-Tenant Isolation -->` | **9.0** | **9.5+** | `<!-- Project-specific adversarial checks -->` |

---

## 3. Calibrated `0–10` Scoring Scale (Anti-Inflation Anchors)

| Score | Meaning |
| :---: | --- |
| **10.0** | Flawless — zero defects, zero crashes/errors, verified end-to-end. |
| **9.5–9.9** | Release-ready polish — cohesive, crisp, at most cosmetic micro-nits. |
| **9.0–9.4** | Passing floor — solid core workflows with minor non-blocking rough edges logged as `fuzz-followup`. |
| **7.0–8.9** | Below bar — noticeable UX friction, partial gaps, contrast/layout glitches, or incomplete parity (needs polish before major release). |
| **< 7.0** | Failing — broken flows, dead ends, high quit-risk, or unverified major surfaces. |

*Rule:* Never inflate scores to look green. Cite concrete evidence (counts, timings, verified flows) for every score.

---

## 4. Opt-In Supplemental Passes

Enable the passes relevant to the release or feature under test:

1. **Cold-Start Empty-State Stranger Pass:** Boot against a completely empty database/config/workspace as a first-time user to catch zero-data friction hidden by seeded fixtures.
2. **Migration Continuity Pass:** Boot the new build against preserved older synthetic schema fixtures; verify pre-migration backup creation, zero data loss, and integrity checks.
3. **Scale & Stress Fixture Pass:** Exercise a high-volume synthetic dataset to expose N+1 queries, slow search, layout jank, or unbounded memory growth.
4. **Responsiveness & Latency Budget Pass:** Measure target ms budgets (`<!-- CUSTOMIZE: core action < X ms, view switch < Y ms -->`) and verify fast-fail behavior when external/AI endpoints are unreachable.
5. **Live External / AI Service Failure & Policy Pass:** Simulate offline, timeout, and malformed responses (zero hung spinners) and verify domain/policy guardrails.

---

## 5. Execution Cadences & Hard Pass Bars

| Cadence | When Used | Default Topology *(see hardware probe in `skills/fuzz-gate/SKILL.md`)* | Scope |
| --- | --- | --- | --- |
| **Feature-Integration Fuzz** | Explicit check after a major feature PR or multi-surface refactor | `2` Tier 1 + `2` Tier 2 *(or `2` single-tier)* | Touched surfaces, cross-screen seams, Front-Door + Expert lenses, persistence invariants. |
| **Full Milestone / Pre-Release Fuzz** | Minor/major version bump or Release Candidate | Hardware-aware up to `4` T1 + `8` T2 headless *(Watch Mode opt-in `1–4`)* | Full app sweep across active tiers, themes, viewports, hostile inputs, and supplemental passes. |

**Automatic Release Blockers:** Any `P0`, any Hostile Breaker score `< 10.0`, or any active lens below its Hard Floor (`9.0`).

---

## 6. Evolving Feature Scenario Registry

<!-- CUSTOMIZE: Touchpoint 1 plans concrete adversarial scenarios in spec.md; fuzz-gate appends verified scenarios here after each pass. -->

- **Core Entry & Navigation:** `<!-- e.g., cold-start onboarding, primary workflow creation, cancel/undo, global search -->`
- **Persistence & Recovery:** `<!-- e.g., unsaved draft survival, archive/restore, restart recovery, corrupt input refusal -->`

---

## 7. Scorecard, Regression Lock-In & Leak-Hygiene Protocol

1. Record every run honestly (`0–10` per lens) in [`docs/FUZZ-SCORECARD.md`](../FUZZ-SCORECARD.md) with commit SHA, worker topology, stability metrics, `[PROD]` vs `[PREVIEW-ONLY]` tags, and follow-up `#<n>` links.
2. Convert every reproducible `P0` and fixed `P1` into a permanent automated regression test.
3. Cap remediation to **max 1 fix sweep + 1 targeted re-verify**; file remaining deferred `P1` (`Major`) and non-trivial `P2` (`Minor`) items as `fuzz-followup` issues.
4. Keep scorecards, fixtures, and screenshots free of personal data, secrets, private LAN/CGNAT IPs, and concrete OS home paths (verified via `node scripts/pre-push-leak-check.mjs`).
