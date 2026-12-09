# Hermes CI loop handover

A proposal for the head Hermes agent to discuss. Nothing in this file is configured. Do not file issues, open pull requests, change Forgejo settings, or merge anything because this note exists.

The habit guide is `research_notes/agentic-ci-loop.md`. This note is the stricter rule for an automated loop. The habit guide still has the agent open the pull request and stop before merge. Here, opening the pull request also waits for an explicit human yes.

## Goal

Automate the CI loop as far as it can go without taking the two human gates.

Hermes would watch Boards bugs on Forgejo, reproduce one, branch from `master`, run the checks, and prepare the pull request. A person still says when that pull request may be opened, and a person still says when it may merge.

## Two gates that stay human

1. Opening the pull request requires the human’s explicit go-ahead.
2. Merging requires the human’s explicit go-ahead.

Nothing auto-merges. A green check is not a merge. A prepared branch is not a pull request until the human says to open it. Hermes does not call the merge API, does not click merge, and does not push the fix onto `master`.

## Rule of thumb

- One issue per branch. The branch name is `fix/<number>-<short-slug>`.
- The branch is small. It changes only what that issue needs.
- The three commands must pass on the branch before a pull request is even proposed.
- Forgejo CI is required on pull requests to `master`. A red check blocks merge.
- No direct pushes to `master`.
- No direct pushes of the fix branch to the `valdorian` remote. That remote is a local sibling checkout, not the review host.

The three commands, unchanged:

| Check | Command |
| --- | --- |
| Typecheck and frontend build | `bun run build` |
| Glass seam tests | `bun test src/seam.test.ts` |
| Store tests | `cargo test --offline --manifest-path core/Cargo.toml` |

Leave `upgrade_user_database` ignored. Do not add a lint job, a deploy, or a job that opens a live `focus.db`.

## What Hermes would need configured

This is the shopping list. It is not done.

**Forgejo.** Host `$FORGEJO_URL` (from local environment or `git remote get-url forgejo`). Repository `$FORGEJO_OWNER/$FORGEJO_REPO`. Git remote name `forgejo`. API base `$FORGEJO_URL/api/v1/repos/$FORGEJO_OWNER/$FORGEJO_REPO`.

**Authentication.** A token in `~/.config/forgejo/token`. Send it as `Authorization: token <contents>`. The token must stay out of the repo. `tea` is optional. If it is logged in to this host, `tea issues` and `tea pulls` are the same API calls. The curl commands in the habit guide do not depend on `tea`.

**Read issues.** `GET /issues?state=open&type=issues`. One issue at a time. The body has to include steps, expected, actual, and the command that must pass. If it does not, stop and ask. Do not invent a bug to fill the queue.

**Claim an issue.** Not decided. A claim has to be visible to the human, such as an assignee or a label, so two agents do not take the same number. See open questions.

**Branch.** Start from current `forgejo/master`. `git checkout -b fix/<number>-<short-slug>`. Do not branch from `valdorian/master` until that remote has been fast-forwarded. It can lag Forgejo.

**Checks, on the branch, before asking to open a pull request.**

```bash
bun run build
bun test src/seam.test.ts
cargo test --offline --manifest-path core/Cargo.toml
```

If any command fails, do not ask to open the pull request. Report the failure.

**Push.** `git push -u forgejo HEAD`. Push to `forgejo` only.

**Open the pull request, only after the human says yes.** `POST /pulls` with `head` set to the fix branch, `base` set to `master`, plus a title and a body. The body says what changed, how it was tested, and anything that was not verified. The same call is `tea pulls create --base master --head <branch> --title "..." --description "..."`. Then stop.

**CI gate.** The required checks are turned on in Forgejo’s repository settings, on the branch protection rule for `master`. They are not GitHub Actions. Hermes does not turn that protection off to get a merge through.

## What stays with the human

- Choosing which bug is real enough to file.
- The explicit yes before the pull request is opened.
- Reading the diff against the issue. The review list is section 4 of the habit guide.
- Approving.
- Merging, on Forgejo, after the required checks are green.
- Sending the branch back with one specific failure when the diff is wrong.

## Open questions

- Which Forgejo user account Hermes acts as. The token’s user becomes the author of issues, comments, and pull requests.
- How issue selection priority works. Oldest open Boards bug, a label such as `agent`, a milestone, or a human naming the number each time.
- What “claim” looks like so a second agent does not pick the same issue.
- What the human’s go-ahead to open a pull request looks like: a reply in this chat, a Forgejo comment, or a label.
- Which status-check names branch protection will require, and where those checks are run from, so the settings page has names to require. This proposal does not add that workflow.
- Whether Hermes may update an existing pull request after review comments, or whether each review round waits for another yes.
