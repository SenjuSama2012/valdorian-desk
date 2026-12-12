---
name: implement-spec
description: "Implement the result of /to-spec and /to-tickets in code."
---

You have been provided a spec. This spec should have tickets associated with it, describing how to implement the spec.

The issue tracker should have been provided to you. If not, tell the user to run `/setup-matt-pocock-skills`.

The goal is the entire spec implemented on a single **integration branch**, with every ticket resolved the way the issue tracker closes work.

The tickets are not a list of steps. They are a **task graph** with blocking relationships between them. This means there is always a **frontier** of tickets which are ready to be grabbed.

Start every subagent with a fresh context window.

Communication to and from subagents should be sparse. Communicate primarily through **context pointers**: to the spec, tickets, research notes, and previous commits. Don't duplicate information already available via pointers.

**Implementer subagents** should be run in the background where possible for maximum concurrency.

## Steps

1. Read the spec and tickets to understand the task graph.

2. (optional) Use an **exploration subagent** to conduct any exploration required by the tickets - relevant codebase files or external documentation. Ensure the exploration subagent can save files - it should save its markdown notes in a directory outside the repo, accessible by all future subagents. This lets **implementer subagents** focus on implementation rather than exploration.

3. Create the integration branch. If the issue tracker closes work through PRs, or the user asks for one, open a draft PR after the first merge in step 5 (a branch with no commits ahead of main can't open one), marked as closing the spec and tickets.

4. Use **implementer subagents** to implement each ticket, each in its own worktree on its own branch. Each implementer subagent:
   - confirms its worktree is based on the integration branch before starting, and resets onto it if not;
   - calls the Skill tool with `tdd` to build the ticket;
   - calls the Skill tool with `rust-best-practices` when the ticket touches Rust;
   - calls the Skill tool with `typescript-best-practices` when the ticket touches TypeScript;
   - calls the Skill tool with `react-best-practices` when the ticket touches React;
   - calls the Skill tool with `security-standards` when the ticket touches a security-sensitive surface (HTTP/URLs/redirects, auth/sessions/crypto/secrets, file I/O/symlinks/archives, untrusted HTML/Markdown/webviews, AI/MCP tools, `vite.config.*`, `tauri.conf.json`, `capabilities/*.json`, CI workflows, containers, or dependency lockfiles/manifests);
   - treats a ticket as touching Rust when it edits a `.rs` file or `Cargo.toml`, TypeScript when it edits a `.ts`, `.tsx`, or `.jsx` file, and React when it edits a `.jsx` or `.tsx` file. A `.tsx` or `.jsx` file touches both TypeScript and React.
   - invokes local pinned toolchain binaries (e.g., `./node_modules/typescript/bin/tsc`, `./node_modules/.bin/...`) instead of floating `bunx`/`npx`, ensures `check`/`typecheck` scripts compile source files directly, and pairs hand-authored `.d.ts` declarations with runtime shape tests;
   - for web/desktop frontends (when assets, fonts, or build config change), verifies the built `dist/` bundle served from a **plain static HTTP server** (not only Vite dev/preview middleware + `build exit 0`), confirming referenced images/assets/fonts exist in `dist/` and web fonts load (`FontFace.status === "loaded"`), and records the static-server verification command and result in the commit message;
   - enforces config-first defaults and redaction hygiene (zero hardcoded private IPs, personal domains, concrete OS home paths, or raw secret/error leaks in source, tests, or logs), and when lockfiles/manifests change, verifies new packages against official registries, runs the stack's dependency audit (`cargo audit`, `bun audit`/`npm audit`, `pip-audit`, `govulncheck`) alongside tests, and records the audit command and result in the commit message;
   - merges the integration branch tip into its own branch before reporting done

5. Once an **implementer subagent** completes, merge its work to the integration branch with a **merger subagent**.

6. If this changes the **frontier** of available tickets, kick off more **implementer subagents** to work on the new tickets. This allows for maximum concurrency.

7. Once all tickets are complete, call the Skill tool with `code-review` on the integration branch. Fix hard standard violations and spec failures in a single **implementer subagent** and re-run tests; file any remaining non-blocking Majors or non-trivial Minors/smells as `review-followup` issues per `skills/code-review/SKILL.md` (Step 6) rather than looping, and pass their `#<n>` numbers forward to `commit-push-pr`.

8. If a draft PR exists, mark it ready for review. Otherwise, resolve each ticket the way the issue tracker closes work, and report the integration branch.

9. Clean up all **implementer subagent** worktrees.
