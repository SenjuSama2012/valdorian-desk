---
name: setup-matt-pocock-skills
description: "Configure this repo for the engineering skills: set up its issue tracker, triage label vocabulary, and domain doc layout. Run once before first use of the other engineering skills."
---

# Setup Matt Pocock's Skills

Scaffold the per-repo configuration that the engineering skills assume:

- **Issue tracker**: where issues live (Forgejo, GitHub, GitLab, or local markdown are supported out of the box)
- **Triage labels**: the strings used for the five canonical triage roles
- **Domain docs**: where `GLOSSARY.md` and ADRs live, and the consumer rules for reading them

This is a prompt-driven skill, not a deterministic script. Explore, present what you found, confirm with the user, then write.

## Process

### 1. Explore

Look at the current repo to understand its starting state. Read whatever exists; don't assume:

- `git remote -v` and `.git/config`: is this a Forgejo, GitHub, or GitLab repo? Which one?
- `AGENTS.md` and `CLAUDE.md` at the repo root: does either exist? Is there already an `## Agent skills` section in either?
- `GLOSSARY.md` and `GLOSSARY-MAP.md` at the repo root, and the legacy `CONTEXT.md` / `CONTEXT-MAP.md`. If a legacy file exists and is a glossary of domain terms (not, say, the agent context file `CLAUDE.md` links to), offer to `git mv` it to its `GLOSSARY` name and rewrite those names in `docs/agents/domain.md`.
- `docs/adr/` and any `src/*/docs/adr/` directories
- `docs/agents/`: does this skill's prior output already exist?
- `.scratch/`: a sign that a local-markdown issue tracker convention is already in use
- Is the `triage` skill installed? (a `triage` skill folder alongside this one, or `triage` in your available skills.) This decides whether Section B runs at all.
- [Bounded contexts](https://martinfowler.com/bliki/BoundedContext.html), in the DDD sense. Almost every repo has just one.

### 2. Present findings and ask

Summarise what's present and what's missing. Then take the sections in order. One section, one answer, then the next.

Lead each section with the recommended answer so the user can accept it in a word. Give a one-line explainer only when the choice genuinely branches; skip the section entirely when exploration already settled it (Section B when `triage` isn't installed, Section C when there's only one bounded context).

**Section A: Issue tracker.**

> Explainer: The "issue tracker" is where issues live for this repo. Skills like `to-tickets`, `triage`, and `to-spec` read from and write to it. They need to know whether to call Forgejo (`tea` / REST API), `gh issue create`, `glab issue create`, write a markdown file under `.scratch/`, or follow some other workflow you describe. Pick the place you actually track work for this repo.

Default posture: if a `forgejo` git remote exists (or `$FORGEJO_URL` is configured), propose **Forgejo**. If a `git remote` points at GitHub, propose GitHub. If a `git remote` points at GitLab (`gitlab.com` or a self-hosted host), propose GitLab. Otherwise (or if the user prefers), offer:

- **Forgejo**: issues live on your self-hosted Forgejo instance (uses `tea` or the Forgejo REST API with `~/.config/forgejo/token`)
- **GitHub**: issues live in the repo's GitHub Issues (uses the `gh` CLI)
- **GitLab**: issues live in the repo's GitLab Issues (uses the [`glab`](https://gitlab.com/gitlab-org/cli) CLI)
- **Local markdown**: issues live as files under `.scratch/<feature>/` in this repo (good for solo projects or repos without a remote)
- **Other** (Jira, Linear, etc.): ask the user to describe the workflow in one paragraph; the skill will record it as freeform prose

Record the choice in `docs/agents/issue-tracker.md`. The Forgejo, GitHub, and GitLab templates carry a "PRs as a request surface" flag, defaulted **off**. Leave it off: a user who wants external PRs in the triage queue can flip the flag in the file later.

A Forgejo, GitHub, or GitLab tracker needs a reachable repo. When the user picks one and no `git remote` points at that host, get the repo URL from them and wire it up (`git init` if needed, `git remote add forgejo <url>` or `origin <url>`) before going further. Done when the Forgejo API (`$FORGEJO_URL/api/v1/repos/<owner>/<repo>`), `gh repo view`, or `glab repo view` succeeds from inside this directory; if it can't, stop and tell the user what's missing.

**Section B: Triage label vocabulary.** Skip this section entirely if the `triage` skill isn't installed (exploration told you), since an uninstalled skill needs no labels.

If it is installed, ask exactly one question:

> Do you want to keep the default triage labels? (recommended: **yes**)

The defaults are the five canonical roles, each label string equal to its name: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. On **yes**, write them as-is. Only if the user says no, usually because their tracker already uses other names (e.g. `bug:triage` for `needs-triage`), collect the overrides so `triage` applies existing labels instead of creating duplicates.

**Section C: Domain docs.** Default to **single-context** (one `GLOSSARY.md` + `docs/adr/` at the repo root). This fits almost every repo; write it without asking.

Offer **multi-context** (a root `GLOSSARY-MAP.md` pointing to per-context `GLOSSARY.md` files) only when exploration found several bounded contexts. Then confirm which layout they want.

**Section D: Security & `.gitignore` baseline.** Inspect `.gitignore` at the repo root and ensure it ignores secrets, keys, local databases, and ephemeral agent scratch files from day one: `.env`, `.env.*`, `*.env` (with `!.env.example`, `!.env.sample`, `!.env.template`), `*.pem`, `*.key`, `id_ed25519`, `id_rsa`, `*.db`, `*.sqlite`, `*.sqlite3`, and `.scratch/` (keep `.scratch/` gitignored intentionally even when the local-markdown tracker stores scratch specs/tickets there, and keep ephemeral `/goal` prompts and agent scratch notes out of tracked `docs/` to avoid concrete OS home path leaks and prompt-file commit churn). Append any missing entries without removing user rules. Note that `scripts/pre-push-leak-check.mjs` runs automatically before pushes in `commit-push-pr`, and mention optional local `.git/hooks/pre-push` and untracked `<git-common-dir>/leak-denylist.txt` for personal terms.

**Section E: Optional Exploratory Fuzzing (`fuzz-gate`).** Skip silently on tiny libraries or one-off scripts unless the user opts in. On web, desktop, or CLI product repos, ask one yes/no question:

> Do you want to scaffold an optional `docs/agents/deep-fuzz-rubric.md` and `docs/FUZZ-SCORECARD.md` for `fuzz-gate`? (recommended: **no** for small repos, **yes** for user-facing apps)

On **yes**, tailor `skills/fuzz-gate/templates/deep-fuzz-rubric.template.md` → `docs/agents/deep-fuzz-rubric.md` and `skills/fuzz-gate/templates/fuzz-scorecard.template.md` → `docs/FUZZ-SCORECARD.md` for the repo's stack, and note `fuzz-followup` (`#0891b2`) in `docs/agents/issue-tracker.md`.

### 3. Confirm and edit

Show the user a draft of:

- The `## Agent skills` block to add to whichever of `CLAUDE.md` / `AGENTS.md` is being edited (see step 4 for selection rules)
- The contents of `docs/agents/issue-tracker.md`, `docs/agents/domain.md`, and `docs/agents/triage-labels.md` (the last only when `triage` is installed)
- `docs/agents/deep-fuzz-rubric.md` and `docs/FUZZ-SCORECARD.md` (only when Section E is opted in)

Let them edit before writing.

### 4. Write

**Pick the file(s) to edit:**

- If both `CLAUDE.md` and `AGENTS.md` exist (for example, after `./install-senju.sh --into`), update the `## Agent skills` block in **both** so Claude Code and Antigravity/Codex stay in sync.
- Else if `CLAUDE.md` exists, edit it.
- Else if `AGENTS.md` exists, edit it.
- If neither exists, ask the user which one to create; don't pick for them.

Never create `AGENTS.md` when only `CLAUDE.md` exists (or vice versa) unless the user asks.

If an `## Agent skills` block already exists in the chosen file, update its contents in-place rather than appending a duplicate. Don't overwrite user edits to the surrounding sections.

The block:

```markdown
## Agent skills

### Issue tracker

[one-line summary of where issues are tracked]. See `docs/agents/issue-tracker.md`.

### Triage labels

[one-line summary of the label vocabulary]. See `docs/agents/triage-labels.md`.

### Domain docs

[one-line summary of layout: "single-context" or "multi-context"]. See `docs/agents/domain.md`.
```

On GitLab, end the `### Issue tracker` summary with: "Write merge request (MR) descriptions with the `pr` skill."

Include the `### Triage labels` sub-block, and write `docs/agents/triage-labels.md`, only when `triage` is installed and Section B ran. When it isn't, both are omitted.

When Section B ran on Forgejo, GitHub, or GitLab, create each configured label the tracker lacks (Forgejo REST `POST /api/v1/repos/<owner>/<repo>/labels`, `gh label create`, or `glab label create`). On Forgejo, even without `triage`, you may optionally create `ready-for-agent` per `issue-tracker-forgejo.md`.

Then write the docs files using the seed templates in this skill folder as a starting point:

- [issue-tracker-forgejo.md](./issue-tracker-forgejo.md): Forgejo issue tracker (self-hosted homelab default)
- [issue-tracker-github.md](./issue-tracker-github.md): GitHub issue tracker
- [issue-tracker-gitlab.md](./issue-tracker-gitlab.md): GitLab issue tracker
- [issue-tracker-local.md](./issue-tracker-local.md): local-markdown issue tracker
- [triage-labels.md](./triage-labels.md): label mapping (only if `triage` is installed)
- [domain.md](./domain.md): domain doc consumer rules + layout

For "other" issue trackers, write `docs/agents/issue-tracker.md` from scratch using the user's description.

### 5. Done

Tell the user the setup is complete. Mention they can edit `docs/agents/*.md` directly later; re-running this skill is only necessary if they want to switch issue trackers or restart from scratch.
