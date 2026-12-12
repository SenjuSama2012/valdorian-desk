---
name: grill-with-senju
description: Master 3-touchpoint workflow orchestrator. Runs Wayfinder or Grill with Docs on the local Card UI, gates the spec with token-capped semi-autonomous Goldfish review (max 2 rounds + Forgejo/GitHub follow-up filing), then autonomously chains to-tickets, implement-spec (TDD), single-pass code-review, and commit-push-pr.
---

# Grill with Senju

One unified, low-interruption pipeline combining Matt Pocock's engineering discipline, the local Card UI (`grill-with-ui`), and the Elephant-Goldfish spec verification protocol.

## Pre-Flight (First-Time Repo Setup)

Before starting Touchpoint 1 in a target repo, verify `docs/agents/issue-tracker.md` and `docs/agents/domain.md` exist. If either is missing, run `skills/setup-matt-pocock-skills/SKILL.md` once (Forgejo, GitHub, GitLab, and local markdown are all supported out of the box).

## The 3-Touchpoint Contract

Minimize human interruptions and cap token burn. Keep the user in the loop at the design interview, Goldfish hand-backs, and **an explicit confirmation before `git push` / PR creation**; everything from `to-tickets` through `implement-spec`, single-pass `code-review`, and local commits runs autonomously, then stops before pushing until the user confirms.

### Touchpoint 1 — Front-End Design (Human + Agent · "The Elephant")
* **Strict rule:** Do **not** write product code during design.
* **Big effort (> 1 session):** Load `skills/wayfinder/SKILL.md` to chart decision tickets on the configured tracker (Forgejo, GitHub, or local markdown). Resolve one decision ticket per session (using `skills/grill-with-ui/SKILL.md` whenever a grilling ticket asks frontier questions). When the map reaches its destination, synthesize the resolved decisions into one spec file on disk (`docs/design.md`, `docs/specs/<feature>.md`, or `.scratch/<feature>/spec.md`) before Touchpoint 2.
* **Single session:** Load `skills/grill-with-docs/SKILL.md`, which runs `grilling` + `domain-modeling` through the local Card UI (`skills/grill-with-ui/SKILL.md`) and writes the spec file on disk.
* **Card UI vs. app UI:** `grill-with-ui` is the **local Card UI transport** for design interviews and batched Goldfish approvals, and supports optional **OpenUI Preview** (`preview.format = "openui"`) for greenfield/structural A/B/C layout exploration during Touchpoint 1 (superseding `skills/prototype/UI.md` Sub-shape B during design, without writing product code). For tweaking an existing styled page against real app data, `skills/prototype/UI.md` Sub-shape A remains preferred.
* **Chat + UI parity:** Write every question, lettered option, and recommendation in the chat transcript *and* publish it to the Card UI. Whenever any Card UI session is opened or resumed, always print `node skills/grill-with-ui/server.mjs token --session <dir> --copy` right below the `http://127.0.0.1:<port>/` URL in chat (never print the raw secret in chat or URLs).
* **Outputs:** Updated `GLOSSARY.md` (as terms settle), ADRs under `docs/adr/` (only for hard-to-reverse, surprising trade-offs), and one spec file on disk (always including a `## Trust & Privacy Boundary` section referencing `skills/security-standards/SKILL.md`, plus a **UI Surface Contract** referencing `skills/ui-ux-standards/SKILL.md` for UI-bearing features).

#### Pre-Goldfish Handoff Gates (Between Touchpoint 1 and Touchpoint 2)
Before starting Touchpoint 2 (`goldfish`), run three quick checks:
1. **Wayfinder-to-Spec Traceability Check (when Wayfinder was used):** Because Goldfish reads `spec.md` cold without opening `map.md` or decision tickets, verify that every resolved Wayfinder decision survived synthesis into `spec.md` with no silently dropped requirements or contradictions. After Goldfish finishes, if any Goldfish fix superseded wording in `map.md`, update `map.md` (or mark the old gist superseded) so the map never drifts stale behind `spec.md`.
2. **Buildable Spec Check:** Inspect the spec for parked technical surfaces — specifically **data schema**, **UI/window surface**, **module/API seams**, or **testing surface** (common when Wayfinder was scoped to product identity only). For UI-bearing specs, verify that approved OpenUI Preview layout decisions are captured in the **UI Surface Contract** and aligned with `skills/ui-ux-standards/SKILL.md`.
   * If all buildable surfaces are defined → proceed into Touchpoint 2 (`goldfish`) → **Goal Handoff** → **Autonomous Build Engine**.
   * If any surface is intentionally parked → **do not** jump straight into `to-tickets` → `implement-spec`. Offer the user two clean paths:
     1. Run a **Technical + UI `grill-with-docs` pass** (plus optional `skills/prototype/SKILL.md`) to turn the product spec into a buildable spec first, then run Goldfish and the Autonomous Build Engine.
     2. Run Goldfish now as a **product-spec-only checkpoint** (declaring in the Fence that schema, UI/window, and tests are parked) and **stop after Touchpoint 2** — do not emit a build `/goal` handoff or enter `to-tickets` / `implement-spec` until a follow-on Technical + UI spec pass defines the buildable surface.
3. **Live-Repo & Surface-Scoped Sanity Check:**
   * Grep referenced file paths, symbols, and DB columns in the spec against the live repo before spawning readers.
   * *When the spec touches SQLite:* audit proposed migrations for un-droppable `CHECK` constraints or offline-sync-breaking `UNIQUE` constraints on synced natural keys.
   * *When the spec touches HTTP clients or sync/retry loops:* verify the spec defines byte, row, and iteration caps (including error response bodies, per `skills/security-standards/SKILL.md`) plus forward-progress guards.

### Touchpoint 2 — Goldfish Gate (Semi-Autonomous Spec Review · Max 2 Rounds)
* Immediately after the spec is written on disk (or whenever the user says **goldfish**), run `skills/goldfish/SKILL.md` against that spec file.
* Three **truly isolated, read-only subagents** (`Naive`, `Skeptic`, `Hostile`) audit the spec in parallel with zero chat history (`Hostile` also runs the 7-point Hostile Security Pass against `skills/security-standards/SKILL.md`).
* **Auto-triage by default:** Silently apply unambiguous **Fix** items, **Contest** items already answered verbatim in the spec, and **Drop** `Nit` / out-of-fence items. Interrupt the user **only** with one batched prompt (in chat, and optionally also on the Card UI) for **Hand back** items.
* **Hard 2-round token budget & anti-bypass:** Early-exit after Round 1 only if 0 valid `Blocker` AND 0 valid `Major` findings are raised (never waive Round 2 after fixing a Round 1 Blocker or Major). Never let self-chaining micro-slice prompts bypass Goldfish (only `issue-runner` Fast Track for already-clear bugs/follow-ups skips Goldfish). On Round 2, fix any remaining Blocker and auto-file leftover non-blocking `Major` or non-trivial `Minor` items as agent-ready `goldfish-followup` issues on Forgejo or GitHub instead of looping into Round 3. Record `Spec SHA-256` in `<spec-stem>.stranger-read-report.md` on pass and stop the Card UI server via `node skills/grill-with-ui/server.mjs stop --session <dir>`.
* **Goal Handoff (After Goldfish PASS on a Buildable Spec):** In an interactive session, pause after Goldfish passes and emit:
  1. A concise **Spec & Slice Summary** explaining in plain words what each approved spec/wave/slice builds and which surfaces it touches.
  2. A **ready-to-paste `/goal` block** covering all approved slices (spec path, Goldfish report path + `Spec SHA-256`, ordered vertical slices, exact verification commands, single-pass `code-review`, `node scripts/pre-push-leak-check.mjs`, and explicit pre-push human confirmation stop).
  3. A **3-way choice**: **A (All — default):** paste the `/goal` block above; **B (Scoped `/goal`):** reply e.g. `goal: Wave 1` or `goal: 1, 2` to receive a narrowed `/goal` block with an explicit **Scoped `/goal` Fence** (`Out of Scope: ...`) listing deferred items; **C (Interactive):** reply `interactive` / `proceed` to run `to-tickets` → `implement-spec` in the current chat.
  * *Re-entry rule:* When the user pastes an emitted `/goal` prompt referencing a spec whose `<spec-stem>.stranger-read-report.md` records a completed `Pass` and whose current file SHA-256 matches the recorded `Spec SHA-256`, enter the Autonomous Build Engine directly without re-running Goldfish or pausing again at Goal Handoff. If the spec changed (SHA-256 mismatch), re-run Goldfish first.

### Autonomous Build Engine (Hands-Off)
Once the user selects Goal Handoff Choice **A**/**B** (pasting `/goal`) or **C** (`interactive`) on a Goldfish-verified spec, execute these three stages straight through using the **Autonomous Mode Overrides** below (which take precedence over interactive prompts in the vendored Pocock skills; invoke local pinned toolchain binaries such as `./node_modules/typescript/bin/tsc` over floating `bunx`/`npx` per `skills/implement-spec/SKILL.md`):

1. **`skills/to-tickets/SKILL.md`** — break the verified spec into tracer-bullet vertical slices with blocking edges on the configured tracker (Forgejo, GitHub, or local).
2. **`skills/implement-spec/SKILL.md`** (with `skills/tdd/SKILL.md`, `skills/codebase-design/SKILL.md`, and `skills/security-standards/SKILL.md` on security-sensitive surfaces) — build unblocked slices in parallel on an integration branch, tests first at the agreed seams, then run its built-in two-axis `code-review` (**Standards** + **Spec Drift**) against the base branch in **one fix pass** (filing any remaining non-blocking Majors or non-trivial Minors/smells as agent-ready `review-followup` issues on Forgejo or GitHub rather than looping).
3. **`skills/commit-push-pr/SKILL.md`** (with `skills/pr/SKILL.md` and `scripts/pre-push-leak-check.mjs`) — run the automated pre-push secret/PII leak gate (fail closed), verify no unfiled leftovers remain (safety-net check), **stop and ask the user for explicit confirmation before `git push` or PR creation**, and once confirmed, push the verified integration branch to the configured remote (`forgejo` or GitHub `origin`), open the pull request, attach the structured PR body (Summary, Evidence, Merge Danger), and list every filed `goldfish-followup` / `review-followup` issue under `## Follow-Up Issues`. *(For publishing clean-history snapshots from a private Forgejo repo to public GitHub, run `skills/public-release/SKILL.md`.)*

#### Autonomous Mode Overrides (Resolving Vendored Skill Collisions)
When running inside this orchestrator, apply these exact overrides to the vendored Matt Pocock skills:
* **`to-spec` (if used during Touchpoint 1):** Write the spec to disk first; do **not** publish or apply `ready-for-agent` until Goldfish passes.
* **`to-tickets`:** Skip Step 4 (*Quiz the user*) because the spec already passed Goldfish; publish the vertical-slice tickets directly. Apply `ready-for-agent` only if configured on the tracker (or create it once on Forgejo per `issue-tracker-forgejo.md`).
* **`implement-spec`:**
  * Do **not** open a draft PR in Step 3 or mark a draft PR ready in Step 8 (all PR creation goes through `commit-push-pr` + `pr`).
  * Do **not** close tracker tickets early in Step 8 (reference `Closes #<n>` in the final PR body so merging closes them after Touchpoint 3).
  * In Step 7 (`code-review`), pass the repo's default remote base branch (`forgejo/master`, `forgejo/main`, `origin/main`, or `origin/master`) as the fixed point — do **not** ask the user for it, and do **not** run a duplicate second `code-review` afterward. Cap fixes to **one implementer pass** + test verification; file any remaining non-blocking Majors or non-trivial Minors/judgement-call smells as agent-ready `review-followup` issues on the configured tracker per `skills/code-review/SKILL.md` (Step 6) instead of looping.
* **`commit-push-pr`:** If `implement-spec` already left clean commits on the integration branch with no unstaged changes, skip Step 1 (*Commit*), **always execute Step 2 (Human confirmation before push)**, and only after confirmation proceed to Step 3 (Push) → Step 4 (Open PR) → Step 5 (`pr` body + `## Follow-Up Issues` if any were filed) → Step 6 (Attach body).

### Touchpoint 3 — Final Review (Human)
* Present the pull request URL (Forgejo or GitHub), a concise summary of what shipped, the two-axis `code-review` result, and any `goldfish-followup` / `review-followup` issue links. Stop and hand control back to the user.
