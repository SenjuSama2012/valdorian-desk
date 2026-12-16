# Agent Instructions

<!-- grill-with-senju:start -->
<!-- senju-source: main@9fc8262 -->
## Grill with Senju

- **Workflow:** Follow `skills/grill-with-senju/SKILL.md` (3 touchpoints: Design on Card UI → Token-capped Goldfish gate → Goal Handoff (`/goal` All/Scoped or Interactive) → Autonomous `to-tickets` / `implement-spec` / single-pass `code-review` / local commit → Human confirmation before `git push` & PR → Final PR review).
- **Chat + UI parity & unlock key:** Write every interview question, lettered option, and recommendation in the chat transcript as well as on the Card UI (`skills/grill-with-ui/server.mjs`). Whenever any Card UI session opens or resumes, print `node skills/grill-with-ui/server.mjs token --session <dir> --copy` right below the `http://127.0.0.1:<port>/` URL in chat (never print raw secrets in chat or URLs). A voice summary may accompany it, never replace it.
- **Goldfish gate (max 2 rounds) & Goal Handoff:** Never start implementation before the spec passes `skills/goldfish/SKILL.md` (except `issue-runner` Fast Track for already-clear bugs and follow-ups). Early-exit on a clean Round 1 (0 Blockers and 0 Majors); never waive Round 2 after fixing a Round 1 Blocker or Major; on Round 2, auto-fix unambiguous defects, batch only true Hand-Back decisions, and auto-file leftover non-blocking Majors and non-trivial Minors as `goldfish-followup` issues on Forgejo or GitHub instead of looping. On buildable-spec Pass in an interactive session, record `Spec SHA-256` and emit the Goal Handoff (Spec & Slice Summary + ready-to-paste `/goal` + 3-way All/Scoped/Interactive choice).
- **Single-pass review & anti-churn:** Run `code-review` **once** per branch, fix only hard standard violations and spec failures in **one** pass (never loop into a second review/fix cycle), and auto-file remaining non-blocking Majors, non-trivial Minors/smells, and unrelated pre-existing bugs as `review-followup` issues instead of derailing feature work.
- **Follow-up issue contract (strict paths & agent-ready format):** Every `goldfish-followup` and `review-followup` issue (from `skills/goldfish/SKILL.md` or `skills/code-review/SKILL.md`) **must** use the 7-section agent-ready template (`Context`, `Finding`, `Why It Matters`, `Affected Surface`, `Proposed Fix / Decision Needed`, `Acceptance Criteria`, `Out of Scope`) and explicitly cite the exact repo-relative **Spec / Source Path**, **Report Path**, and `path:Lstart-Lend` quotes — never omit paths or hardcode repo-specific wording.
- **PRs & follow-ups (Forgejo or GitHub):** Every pull request must go through `skills/commit-push-pr/SKILL.md` and `skills/pr/SKILL.md` (running the pre-PR follow-up safety check, pausing for explicit human confirmation before `git push` or PR creation, pushing explicitly to `forgejo` or GitHub `origin`, and listing every `goldfish-followup` / `review-followup` issue under `## Follow-Up Issues`).
- **Pulling & fixing issues:** Use `skills/issue-runner/SKILL.md` to pull open Forgejo/GitHub issues, rank them by severity/blast radius, pick one with the user, and route it into Fast Track (`implement` + `commit-push-pr`) or Design Track (`grill-with-senju`) with `Closes #<n>`.
- **Security & pre-push leak gate:** Follow `skills/security-standards/SKILL.md` (Trust & Privacy Boundary in Touchpoint 1, 7-point Hostile Security Pass in Goldfish, security triggers in `implement`/`implement-spec`/`code-review`). Always run `node scripts/pre-push-leak-check.mjs` before `git push` (fail closed), and use `skills/public-release/SKILL.md` for clean-history public GitHub snapshots.
- **Creative UI/UX, Motion & slop gate:** For UI-bearing features, use `skills/creative-ui-design/SKILL.md` in Touchpoint 1 to lock repo-root `DESIGN.md` (with optional BYOW OKF Design Bundle via `skills/creative-ui-design/okf-design-contract.md`), enforce `skills/ui-ux-best-practices/SKILL.md` + `skills/ui-ux-standards/SKILL.md` (and `skills/motion-best-practices/SKILL.md` on motion/GPU diffs) during build and `code-review`, and run `node scripts/ui-slop-check.mjs` on UI changes when present.
- **Database & persistence hygiene gate:** For persistence, migration, cache, or sync/outbox features, load `skills/database-standards/SKILL.md` (core floor + only matching `sqlite-`/`pg-`/`redis-`/`sync-` rules) across Touchpoint 1, Goldfish, build, and `code-review`, and run `node scripts/db-hygiene-check.mjs` on persistence changes when present.
- **AI co-author attribution (non-negotiable):** Every git commit written or assisted by an AI agent **must** include an accurate `Co-Authored-By:` trailer identifying the model/harness (e.g., `Co-Authored-By: Grok <noreply@x.ai>`, `Co-Authored-By: Gemini <noreply@google.com>`, `Co-Authored-By: Claude <noreply@anthropic.com>`) after a blank line at the end of the commit message so Forgejo and GitHub credit AI contributors accurately.
- **First-time repo setup:** If `docs/agents/issue-tracker.md` or `docs/agents/domain.md` is missing, run `skills/setup-matt-pocock-skills/SKILL.md` (Forgejo and GitHub templates included).
<!-- grill-with-senju:end -->

## Agent skills

### Issue tracker

Self-hosted Forgejo (configured via the local `forgejo` git remote and `$FORGEJO_URL`). See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context (`GLOSSARY.md` + `docs/adr/` at the repo root). See `docs/agents/domain.md`.
