---
name: fuzz-gate
description: Optional, stack- and OS-agnostic post-build and pre-release exploratory fuzzing gate (Tier 1 browser/dev-server, Tier 2 sandboxed native desktop, Tier 3 headless CLI/API/protocol) with hardware-aware worker sizing, calibrated 0–10 scoring, paired codebase truth-checking, regression lock-in, and fuzz-followup filing.
---

# Fuzz Gate

Opt-in, stack- and OS-agnostic exploratory verification skill combining multi-persona adversarial testing, honest longitudinal `0–10` scoring, paired codebase truth-checking, and permanent regression lock-in.

`fuzz-gate` complements — and never replaces — TDD, unit/integration tests, deterministic static checks (`scripts/ui-slop-check.mjs`, `scripts/db-hygiene-check.mjs`), or single-pass `code-review`.

## 1. Invocation Posture (Explicit Opt-In)

- Presence of `docs/agents/deep-fuzz-rubric.md` in a repository enables Touchpoint 1 scenario planning and stores that repo's default rubric — it does **not** automatically force `fuzz-gate` on every routine PR.
- Run `fuzz-gate` only when the user explicitly requests it or during a pre-release / milestone gate.

## 2. Selective Load Order (Low Token Burn)

1. Read repo-local `docs/agents/deep-fuzz-rubric.md` if present. If absent, offer to scaffold it and `docs/FUZZ-SCORECARD.md` from `templates/` tailored to the repo's stack (do not silently create files without asking).
2. Open **only** the matching tier playbook(s) under `tiers/` — do not load unrelated tiers:
   - `tiers/web-browser.md` — **Tier 1:** Dev-server / browser preview fuzz (web apps, UI-bearing SPAs, preview adapters).
   - `tiers/desktop-native.md` — **Tier 2:** Sandboxed native compiled binary fuzz (Tauri, Electron, Qt, native desktop apps).
   - `tiers/cli-api.md` — **Tier 3:** Headless CLI, HTTP/gRPC API, MCP server, daemon, or library fuzz.
3. Open `byo-runner-contract.md` **only** when running Tier 2 or checking whether a user-owned local sandbox runner is configured.

## 3. Execution Cadences & Hardware-Aware Worker Sizing

Two quota-disciplined cadences:

- **Cadence 1 — Feature-Integration Fuzz:** Lightweight gate after a major feature PR or multi-surface refactor (default: `2` Tier 1 + `2` Tier 2, or single-tier `2` workers for pure web/CLI repos).
- **Cadence 2 — Full Milestone / Pre-Release Fuzz:** Deep sweep before minor/major version bumps or release candidates, supporting **dual-mode fuzzing** up to hard safety ceilings of **`4` max Tier 1 dev-server/browser preview workers + `8` max Tier 2 headless native workers** (`12` total).

### Pre-Flight Hardware Probe & Confirmation

Before spawning parallel workers, inspect host CPU cores, **total RAM**, and **currently free RAM** (e.g., `os.cpus().length`, `os.totalmem()`, `os.freemem()`), plus required local driver availability. Classify using the mutually exclusive first-match-wins table below; if free RAM is below `4 GiB`, step down one tier. Always present the proposed worker topology and ask the user to confirm before spawning (unless the user explicitly supplied exact worker counts in their prompt):

| Host Profile | Classification (first match wins) | Feature-Integration | Full Milestone (Headless) |
| --- | --- | --- | --- |
| **Compact / Laptop** | `cores < 8` OR `totalRAM < 16 GiB` | `2` T1 *(or `1` T1 + `1` T2, or `2` T3)* | `2` T1 + `2` T2 *(or `2` T3)* |
| **Mid-Spec Desktop** | `cores < 12` OR `totalRAM < 32 GiB` | `2` T1 + `2` T2 *(or `2` T3)* | `2` T1 + `4` T2 *(or `4` T3)* |
| **Workstation** | `cores >= 12` AND `totalRAM >= 32 GiB` | `2` T1 + `2` T2 *(or `4` T3)* | Up to `4` T1 + up to `8` T2 *(or up to `8` T3)* |

### Headless Default + Opt-In Windowed Watch Mode

- **Headless mode** is always the default so parallel workers never steal focus or disrupt the user's desktop.
- **Windowed / Watch Mode** is an explicit opt-in strictly capped at **`1–4` visible sandboxed windows** (regardless of host profile), optionally routed to a separate virtual desktop or monitor if the user's OS/window manager supports it.

## 4. Interactive State & Draft-Persistence Matrix

Every UI-bearing fuzz run exercises these adversarial flows (deferring exact visual, contrast, and a11y pass thresholds to `skills/ui-ux-standards/SKILL.md` and `skills/ui-ux-best-practices/SKILL.md`):

1. **Draft & state survival:** Unsaved drafts survive tab/route switches, pause/resume cycles, modal open/close, and filter or view-mode toggles without silent clobbering or misrouting.
2. **Keyboard-only completion:** Full task completion via keyboard navigation, dialogs, `Escape` closing, and focus return (per `skills/ui-ux-standards/SKILL.md`).
3. **Multi-viewport / split-screen collision sweep:** Exercise `900×700`, `1024×768`, `1280×800`, and `1440×900` to catch clipping, unreachable primary CTAs, or overlapping controls.
4. **Theme / polarity sweep:** Cycle every active theme and dark/light polarity across enabled, active, disabled, placeholder, focus, and overlay/popover states.

## 5. Severity Taxonomy & Mapping

| Severity | Meaning | Follow-Up Label / Mapping | Required Action |
| --- | --- | --- | --- |
| **`P0` (Release Blocker)** | Crash, uncaught runtime error, security/XSS/traversal/auth failure, data loss/corruption, broken primary flow with no workaround, or any Hard-Floor (`< 9.0`, or Hostile `< 10.0`) failure. | Not deferred — release blocker | Fix in the single remediation pass and lock with a permanent automated regression test. |
| **`P1` (`Major`)** | Significant UX friction, broken secondary flow, serious layout/contrast defect, or reproducible `[PROD]` defect with a workaround. | `fuzz-followup`, `Severity: Major` | Fix during the single remediation pass if small and squarely in scope (with regression test); otherwise defer as `fuzz-followup` (`Major`). |
| **`P2` (`Minor`)** | Non-blocking polish, minor copy drift, `[PREVIEW-ONLY]` mock/adapter parity gap, or cosmetic edge case. | `fuzz-followup`, `Severity: Minor` | Defer as `fuzz-followup` (`Minor`); do not block release. |

## 6. Paired Codebase Truth-Check & Anti-Churn Contract

1. **Paired Codebase Truth-Check:** Verify every finding against live source code and tag it `[PROD]` (real defect in production code) or `[PREVIEW-ONLY]` (dev-server/mock adapter stub divergence) alongside the tier(s) that observed it. Never add bogus production workarounds for preview stubs, and catch real bugs hidden by mocks in Tier 2.
2. **Hard Pass Bars:**
   - Hostile Breaker, Persistence & Security lens: strictly **`10.0`** (`0` crashes, `0` uncaught runtime errors, `0` security/injection/traversal/auth failures, `0` persistence integrity/FK failures).
   - Every other active lens: at or above its configured **Hard Floor** (default **`9.0`**).
3. **Strict Anti-Churn Remediation Cap (Max 1 Fix Sweep + 1 Targeted Re-Verify):**
   - Fix all confirmed `[PROD]` `P0` / Hard-Floor blockers (and quick in-scope `P1`s) in **one** focused remediation pass.
   - Convert **every** reproducible `P0` and fixed `P1` finding into a permanent automated regression test (unit, integration, or E2E) in the target repository's test suite.
   - After the fix sweep, re-run affected tests, `scripts/ui-slop-check.mjs` / `scripts/db-hygiene-check.mjs` (when present and relevant), and perform a targeted diff sanity check on the remediation edits (do **not** run a second full `code-review`).
   - Run **one** targeted re-verification fuzz pass on the touched surfaces, append any newly covered scenarios to `docs/agents/deep-fuzz-rubric.md`'s **Feature Scenario Registry**, and update `docs/FUZZ-SCORECARD.md` with honest before/after scores and commit SHA.
   - **Never** loop into a second full fix/re-fuzz cycle on the same branch. If a `P0` / Hard-Floor failure remains unresolved after the single fix sweep + single targeted re-verify, **stop and escalate to the user** rather than passing or looping.
4. **Agent-Ready `fuzz-followup` Filing:** File every remaining deferred `P1` (`Major`) and non-trivial `P2` (`Minor`) finding on the configured tracker (`fuzz-followup`, `#0891b2` on Forgejo/GitHub; or `.scratch/fuzz-followups/<NN>-<slug>.md` on local-markdown trackers). Create the label once if missing. Use this exact **7-section agent-ready template** and title format `[fuzz] <area/surface>: <concise defect or parity gap>`:

```markdown
## Context
- **Source:** `fuzz-gate`
- **Severity:** `Major` | `Minor`
- **Tier:** `Tier 1` | `Tier 2` | `Tier 3`
- **Scope:** `[PROD]` | `[PREVIEW-ONLY]`
- **Spec / Source Path:** `docs/agents/deep-fuzz-rubric.md` <!-- or docs/specs/<feature>.md / none -->
- **Report Path:** `docs/FUZZ-SCORECARD.md` <!-- or n/a -->
- **Originating Branch / PR:** `<branch name or PR #n>`

## Finding
<Exact problem statement with verbatim quote(s) and `path/to/file.ext:Lstart-Lend` citations.>

## Why It Matters
<Concrete user impact or regression risk if left unresolved — 1–3 sentences.>

## Affected Surface
- `<path/to/file1>` — <what needs to change or be verified>

## Proposed Fix / Decision Needed
<Concrete fix direction if unambiguous, OR explicit options (Option A / Option B) if a human policy call is required.>

## Acceptance Criteria
- [ ] <Observable, testable outcome 1>
- [ ] Regression test added where applicable
- [ ] Verification passes (`<exact test/check command>`)

## Out of Scope
- <Explicit fence preventing scope creep>
```

Pass all filed `#<n>` numbers forward to `commit-push-pr` for `## Follow-Up Issues` (`- #<n> (\`fuzz-followup\`, \`Major\` | \`Minor\`) — <one-line summary>`). If the tracker API is unreachable, record them under `## Deferred Follow-Ups` in `docs/FUZZ-SCORECARD.md` so `commit-push-pr`'s pre-PR safety check files them when online.

## 7. Sibling Handoff Boundaries

- Security, XSS, SSRF, CSP, and symlink/archive checklists → `skills/security-standards/SKILL.md`
- Database, SQL, backup/WAL (`VACUUM INTO` / Online Backup API), and sync hygiene → `skills/database-standards/SKILL.md` + `scripts/db-hygiene-check.mjs`
- MCP wire-handshake, cross-provider JSON Schema portability, and `tools/call` contract hygiene → `skills/mcp-standards/SKILL.md`
- UI/UX contrast, keyboard, focus, and a11y rubrics → `skills/ui-ux-standards/SKILL.md` + `skills/ui-ux-best-practices/SKILL.md` + `scripts/ui-slop-check.mjs`
- Desktop OS runtime traps → `skills/desktop-os-nuances/SKILL.md`
- Single-pass PR code review → `skills/code-review/SKILL.md`

## 8. Privacy & Artifact Hygiene

- Screenshots, crash dumps, and driver logs stay strictly ephemeral under OS temp or gitignored `.scratch/fuzz-<runId>/` — never commit them.
- Committed `docs/FUZZ-SCORECARD.md` entries and regression fixtures use synthetic / RFC 2606 / RFC 5737 data only (`*.example.test`, `192.0.2.x`), verified fail-closed by `node scripts/pre-push-leak-check.mjs`.
