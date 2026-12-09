# An agentic CI loop for this desk

A short guide for learning the loop on Valdorian Desk. The agent does the first pass. The checks decide whether the branch is even worth reading. A person decides whether it merges.

The review remote is your self-hosted Forgejo server (`$FORGEJO_URL`, configured on the local `forgejo` git remote). This checkout calls that remote `forgejo`. The other remote, `valdorian`, is a local path to the sibling checkout. It is not where pull requests are opened. There is no `origin` remote. Push the fix branch to `forgejo`.

This repo’s checks today:

| Check | Command | What it proves |
| --- | --- | --- |
| Typecheck and frontend build | `bun run build` | `tsc`, then the Vite build |
| Glass seam tests | `bun test src/seam.test.ts` | The small Bun suite under `src/` |
| Store tests | `cargo test --offline --manifest-path core/Cargo.toml` | The Rust database tests |

`cargo test` skips ignored tests unless you pass `-- --ignored`. Leave `upgrade_user_database` ignored. It opens a live desk database and does not belong on a CI machine.

There is no separate lint script in `package.json` yet. Do not invent a green lint job. When you add one, make it a required check too.

The token for the Forgejo API is the file `~/.config/forgejo/token`. The header is `Authorization: token` plus that file. Do not commit the token.

## 1. Seed known bugs as issues

An issue is a bug you can still reproduce, written so a stranger can follow it. One bug per issue. If you cannot make it happen on the current branch, do not file it.

Each issue needs:

- A title that names the failure, not the mood. “Delete column does nothing on an empty-looking column” is usable. “Columns feel broken” is not.
- The room and the board, if it matters.
- Steps, in order, with the clicks named.
- What you expected.
- What happened instead.
- What you will accept as fixed. Name the command that should pass.

File it on Forgejo. With the token file in place:

```bash
curl -sS -X POST \
  -H "Authorization: token $(cat ~/.config/forgejo/token)" \
  -H "Content-Type: application/json" \
  --data @- \
  "$FORGEJO_URL/api/v1/repos/$FORGEJO_OWNER/$FORGEJO_REPO/issues" <<'EOF'
{
  "title": "Delete column refuses a column whose only cards are archived",
  "body": "Steps, expected, actual, and the command that must pass."
}
EOF
```

`tea` can do the same call when it is logged in to this Forgejo: `tea issues create --title "..." --description "..."`. The curl above does not depend on `tea`.

### Seed A — archived cards block column delete

File this only if you can still see it.

**Title:** Delete column refuses a column whose only cards are archived

**Steps:**

1. Open Boards and pick a board with Today, Week, and Routines.
2. Add a card on Today. Archive it. The column looks empty.
3. Click the trash on Today’s heading once.

**Expected:** The empty column goes away, or the sheet says the archived card is still holding it.

**Actual:** The column stays. The status line says “Move the cards off this column first.” The store counts every card on that column, including archived ones (`delete_column` in `core/src/db.rs`).

**Done when:** An archived-only column can be removed, or the message names the archived card. `bun run build` passes, and `cargo test --offline --manifest-path core/Cargo.toml` passes.

### Seed B — use a bug you can still reproduce

The column sheet used to keep the previous board’s horizontal scroll, so Today, Week, and Routines could sit past the right edge after a switch. That reset is already in the working tree. Do not file it again.

Pick the next Boards bug you can still click through. Copy the shape of Seed A: title, steps, expected, actual, and the command that must pass.

## 2. Point an agent at the queue

One issue at a time. Tell the agent the issue number, the branch name, and the checks. Do not tell it to merge.

Cursor and Hermes can both take this brief. The words matter more than which one you open.

```text
Fix issue #<number> on valdorian-desk.

1. Read the issue on Forgejo. Reproduce it before you edit.
2. Branch from master: fix/<number>-<short-slug>
3. Change only what the issue needs.
4. Run:
   bun run build
   bun test src/seam.test.ts
   cargo test --offline --manifest-path core/Cargo.toml
5. Push the branch to the forgejo remote and open a pull request
   against master. In the body, write what changed, how you tested it,
   and anything you could not verify.
6. Stop. Do not merge. Do not push the fix branch to valdorian.
```

Example Git, once the fix is on the branch. The number 12 below is a stand-in until Forgejo assigns the real issue number.

```bash
git checkout -b fix/12-archived-column-delete
git add -u
git commit -m "Let an archived-only column be removed."
git push -u forgejo HEAD

curl -sS -X POST \
  -H "Authorization: token $(cat ~/.config/forgejo/token)" \
  -H "Content-Type: application/json" \
  --data @- \
  "$FORGEJO_URL/api/v1/repos/$FORGEJO_OWNER/$FORGEJO_REPO/pulls" <<'EOF'
{
  "title": "Let an archived-only column be removed",
  "head": "fix/12-archived-column-delete",
  "base": "master",
  "body": "## Summary\nFixes #12. Deleting a column whose only cards are archived now removes it.\n\n## Test plan\n- [x] bun run build\n- [x] bun test src/seam.test.ts\n- [x] cargo test --offline --manifest-path core/Cargo.toml\n- [ ] Click the column trash on an archived-only Today column\n"
}
EOF
```

`tea pulls create --base master --head fix/12-archived-column-delete --title "Let an archived-only column be removed" --description "..."` is the same call when `tea` is logged in. The review still happens on the pull request. The checks still have to go green.

## 3. CI is the gate

CI runs on the pull request without anyone asking. A red check means the branch cannot merge. A person does not override a red check.

The first gate only needs the three commands in the table above. Run them on every pull request to `master`.

Those checks are defined in Forgejo’s repository settings, on the branch protection rule for `master`. They are not GitHub Actions. In that protection rule, require the status checks and refuse a merge that skips them. The merge stays blocked while any required check is failing or still running.

A failing `bun run build` is a blocked merge even if the pull-request text says the build passed. Trust the check log, not the summary.

Do not add deploy, release, or a job that touches a live `focus.db`. This loop is about whether the branch builds and the tests pass.

## 4. What a person looks for

The agent will sound sure. Read the diff anyway. CI cannot see a wrong product decision that still compiles.

Before you approve:

- The change matches the issue. Extra refactors, new packages, and drive-by renames are a no.
- Reproduction is real. The steps in the issue are the ones that were tried, not a story written after the patch.
- Failure is visible. A click that used to fail silently should say why, or it should succeed. Swallowing the error in an empty `catch` is not a fix.
- Data is the data you think it is. A board delete must not take another board’s cards. A column action must use the board in the address, not a board id left over from the last load.
- The UI was exercised. `bun run build` does not click the trash button. If the issue is about the sheet, the test plan should say what was clicked.
- Rust stays inside the desk rules: no new `unwrap` or `expect` on a path a user can hit, and the ignored live-database test was not turned on.

If the diff is confident and the reproduction is missing, ask for the missing step. Do not approve to be polite.

## 5. The hybrid workflow

The agent is the first pass. CI is the filter. You are the last yes.

```text
issue  →  agent branch and PR  →  CI green  →  you read the diff  →  merge
```

- You file the bug. You do not start by asking the agent to “clean up Boards.”
- The agent reproduces, patches, runs the three commands, and opens the pull request on Forgejo.
- CI runs the same three commands on the pull request. Red stops the line.
- You read the diff against the issue. Green CI is permission to review, not permission to merge.
- You merge, or you send it back with one specific failure.

Nobody in this loop merges their own unchecked work. The agent does not merge. You do not merge a red check.

## 6. Start with one or two bugs

Do not automate the whole desk. The loop is real when one issue goes from a written reproduction to a merged pull request and you trusted each step.

Start here:

1. Reproduce Seed A (archived cards blocking column delete), or skip it if it is already gone.
2. File that one issue with the steps above.
3. Run one agent on that issue only.
4. Turn on the three required checks in Forgejo’s repository settings.
5. Review the pull request using the list in section 4.
6. Merge it yourself, then pick the next bug you can still click.

Two open issues is enough of a queue. A third can wait until the first one has merged.

## 7. Which remote

`forgejo` is the remote that holds the review. `valdorian` is the local sibling checkout. Push the fix branch to `forgejo`, then open the pull request with the curl in section 2, or with `tea` if it is already logged in.

- `git checkout -b` and `git push -u forgejo HEAD` are the branch steps.
- The pull request base is `master` on Forgejo.
- Required checks still block merge when they are red. The rule lives in Forgejo’s repository settings.
- Do not push the fix branch to `valdorian`, and do not invent an `origin` remote.
