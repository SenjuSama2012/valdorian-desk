# Stranger read: `skills/issue-runner/SKILL.md`

## Round 1

**Fence.** This pass IS the `skills/issue-runner/SKILL.md` contract and its wiring into `README.md`, `skills/README.md`, `AGENTS.md`, `CLAUDE.md`, `.cursor/rules/senju-chat.mdc`, and `install-senju.sh`: detecting Forgejo/GitHub, fetching open issues (excluding PRs and `wayfinder:*`), ranking by severity/tie-breakers, presenting lettered picks (chat + optional Card UI), preparing a clean branch, and routing into Fast Track or Design Track through to a `Closes #<n>` PR. It is NOT a runtime Node CLI wrapper, a rewrite of `grill-with-senju`/`implement`/`commit-push-pr`, or an implementation of any open issue.

**Readers.** Naive ran. Skeptic ran. Hostile ran.

### Findings (deduped)

| ID | Severity | Finding |
| --- | --- | --- |
| R1-1 | Blocker | Fast Track `implement` calls `code-review` before committing (empty `<fixed-point>...HEAD` diff) and lacked overrides for `code-review` fixed point, spec source, and missing `docs/agents/issue-tracker.md`. |
| R1-2 | Blocker | `AGENTS.md`, `CLAUDE.md`, `.cursor/rules/senju-chat.mdc`, and `install-senju.sh` unconditionally forbade starting implementation without Goldfish, contradicting Fast Track. |
| R1-3 | Major | Step 4 pre-created a branch before Track B (`grill-with-senju` / `implement-spec`), colliding with `implement-spec` integration branch creation, `to-tickets` child ticket closing, and `grill-with-senju` Pre-Flight when `issue-tracker.md` is missing. |
| R1-4 | Major | Excluding only `wayfinder:map` left `wayfinder:<type>` decision tickets and `Blocked by:` tickets in the pool; `assignees` was fetched on GitHub without being surfaced. |
| R1-5 | Major | GitHub `gh issue view <n> --comments` omits the issue body off a TTY (contradicting `issue-tracker-github.md:L8,L27`); `gh issue list` omitted `-R <owner>/<repo>` for forks and the 50-item truncation warning. |
| R1-6 | Major | Forgejo `<owner>/<repo>` parsing did not strip `.git` or handle SSH URLs; `FORGEJO_HOST` ignored `issue-tracker.md` / remote host; `tea` fallback commands, server-side label filters, and non-Forgejo/GitHub `issue-tracker.md` stop behavior were unspecified. |
| R1-7 | Major | Priority tier conflicts (e.g., `bug` + `Severity: Minor`), `ready-for-agent` label seam, concise human-filed bugs without 7-section headings, and doc/spec-only Fast Track verification were ambiguous. |
| R1-8 | Major | Optional Card UI parity risked hijacking an unrelated active session, lacked `q1` patch shape and timeout rule, and leaked `server.mjs` on Fast Track. |
| R1-9 | Minor | Step 4 lacked `git fetch`, `<remote>/HEAD` resolution, existing-branch handling, and direct-pick open/non-PR check; Fast Track override on unresolved A/B options lacked a quick decision step; `## Context` metadata was mixed with top-level headings; `README.md:L111` omitted `issue-runner`. |

### Verdict

| ID | Move |
| --- | --- |
| R1-1 | **Fix.** Added Fast Track overrides: commit before `code-review`, pass `<remote>/<default-branch>` and `#<n>` as fixed point/spec source, rely on `code-review` Step 6 remote fallback when `issue-tracker.md` is absent, and delegate language skill loading to `implement`. |
| R1-2 | **Fix.** Added explicit `issue-runner` Fast Track carve-out to the Goldfish rule in `AGENTS.md`, `CLAUDE.md`, `.cursor/rules/senju-chat.mdc`, and `install-senju.sh`. |
| R1-3 | **Fix.** Moved branch creation inside Track A; Track B delegates integration branch management and Pre-Flight to `grill-with-senju` and closes both `#<n>` and any `to-tickets` child tickets. |
| R1-4 | **Fix.** Excluded all `wayfinder:*`, `wontfix`, and `needs-info` labels; flagged `[blocked]` and `(assigned)` issues in the pick table. |
| R1-5 | **Fix.** Switched GitHub fetch to `gh issue view <n> -R <owner>/<repo> --json number,title,body,labels,comments,state`, added `-R <owner>/<repo>` to `gh issue list`, and added the 50-item truncation notice. |
| R1-6 | **Fix.** Specified `.git` stripping for HTTPS/SSH, `FORGEJO_HOST` precedence, `tea` fallback commands, server-side label filters, and explicit Forgejo/GitHub-only scope when `issue-tracker.md` names another tracker. |
| R1-7 | **Fix.** Added tier conflict precedence (`P0 > P1 > P2 > P3`, with explicit `Severity: Minor` overriding generic `bug`), recognized `ready-for-agent` and concise human-filed bugs for Fast Track, and specified repo checks for doc/spec-only fixes. |
| R1-8 | **Fix.** Required a fresh Card UI session only when requested, defined the `q1` shape and timeout rule, and required stopping `server.mjs` before Fast Track implementation. |
| R1-9 | **Fix.** Added `git fetch` + `<remote>/HEAD`, existing-branch prompt, open/non-PR validation, A/B override question, `## Context` distinction, and `README.md:L111` update. |

No Hand-back. Round 2 is required.

## Round 2

**Readers.** Naive ran. Skeptic ran. Hostile ran. None opened this report.

### Findings (deduped)

| ID | Severity | Finding |
| --- | --- | --- |
| R2-1 | Major | Forgejo `&labels=<csv>` evaluates multiple labels with AND semantics, breaking `"only follow-ups"` (`goldfish-followup,review-followup`). |
| R2-2 | Major | Native open dependency checking lacked `blockedBy` in GitHub's `--json` list and Forgejo `GET .../issues/<n>/dependencies` check. |
| R2-3 | Major | Optional Card UI picker server was stopped only for Fast Track, risking an orphaned `server.mjs` process when Design Track starts its own `grill-with-docs` session. |
| R2-4 | Major | Fast Track lacked an already-fixed/unreproducible exit contract, needed explicit ordering that the commit precedes `implement`'s single `code-review` call, and ordered fix-pass commit before re-running verification. |
| R2-5 | Minor | Track B referenced a removed Step 4 branch-creation line; Step 1.1 needed explicit remote fallback when `issue-tracker.md` omits `<owner>/<repo>`; all-blocked edge case lacked Pick A / Tier guidance; `tea` fallback needed `--limit 50 --fields ...`. |

### Verdict

| ID | Move |
| --- | --- |
| R2-1 | **Fix.** Scoped Forgejo `&labels=` to single-label filters and required client-side OR filtering (or merged single-label queries) for multi-label filters. |
| R2-2 | **Fix.** Added `blockedBy` to GitHub's `--json` fields and added `GET .../issues/<n>/dependencies` check on the selected issue in Step 4 for Forgejo. |
| R2-3 | **Fix.** Required stopping the picker Card UI server unconditionally after selection before entering either track. |
| R2-4 | **Fix.** Added already-fixed/unreproducible exit path, clarified commit-before-single-`code-review`, and reversed fix-pass ordering to verify before committing. |
| R2-5 | **Fix.** Removed stale Step 4 reference, added Step 1.1 fallback, defined all-blocked behavior and blocked Tier assignment, and updated the `tea` fallback command. |

**Pass.** Round 2 is the last round (0 Blockers; all Round 2 Majors and Minors resolved cleanly). Fixes applied in `skills/issue-runner/SKILL.md`: Forgejo single-label vs OR filter rule, GitHub `blockedBy` + Forgejo Step 4 dependency check, unconditional Card UI picker server shutdown, Fast Track commit/verify/unreproducible contracts, and Step 1/Track B minor cleanups. No `goldfish-followup` issues needed.
