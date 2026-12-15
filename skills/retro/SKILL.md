---
name: retro
description: After a merge, ask three questions and file a reusable scar as a lesson issue.
---

# Retro

Run this after a merge lands. Do not start a new feature from it.

## Questions

1. Did this teach a scar the next repo should not relearn?
2. What was the failure mode?
3. What should the next agent do instead?

If every answer is "nothing," stop. Do not file an empty issue.

## When an answer is reusable

Open one issue on the tracker this repo already uses. Read `docs/agents/issue-tracker.md`. Resolve the host from the environment or the git remote. Never hardcode a private address.

Label the issue `lesson`. Create that label once if it is missing. The body is the scar, the failure mode, and the next action. No personal names. No private wiki URL.

## When the tracker cannot be reached

Leave the same three answers under `## Deferred Follow-Ups` in the pull request. Do not invent a second place to hide them.

## Tell the user

After the questions, and after any lesson issue or deferred note, tell the user in plain language. Four short sentences at most.

- What merged.
- Whether a lesson was filed, or there was nothing to keep.
- The issue number, if one was filed.
- That this piece is done and the next piece in the cycle can start.

Do not paste the three questions back as a form. Do not start that next piece yourself.
