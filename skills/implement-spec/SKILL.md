---
name: implement-spec
description: "Implement the result of /to-spec and /to-tickets in code."
---

You have been provided a spec. This spec should have tickets associated with it, describing how to implement the spec.

The issue tracker should have been provided to you. If not, tell the user to run `/setup-matt-pocock-skills`.

The goal is the entire spec implemented on a single **integration branch**, with every ticket resolved the way the issue tracker closes work.

The tickets are not a list of steps. They are a **task graph** with blocking relationships between them. This means there is always a **frontier** of tickets which are ready to be grabbed.

Delegate all hands-on work, including debugging, to subagents, each started with a fresh context window.

Communication to and from subagents should be sparse. Communicate primarily through **context pointers**: to the spec, tickets, research notes, and previous commits. Don't duplicate information already available via pointers.

**Implementer subagents** should be run in the background where possible for maximum concurrency.

## Steps

1. Read the spec and tickets to understand the task graph.

2. (optional) Use an **exploration subagent** to conduct any exploration required by the tickets - relevant codebase files or external documentation. Ensure the exploration subagent can save files - it should save its markdown notes in a directory outside the repo, accessible by all future subagents. This lets **implementer subagents** focus on implementation rather than exploration.

3. Create the integration branch. If the issue tracker closes work through PRs, or the user asks for one, open a draft PR after the first merge in step 5 (a branch with no commits ahead of main can't open one), marked as closing the spec and tickets.

4. Use a fresh **implementer subagent** for each ticket, each in its own worktree on its own branch. Each implementer subagent:
   - confirms its worktree is based on the integration branch before starting, and resets onto it if not;
   - calls the Skill tool with `tdd` to build the ticket;
   - calls the Skill tool with `rust-best-practices` when the ticket touches Rust;
   - calls the Skill tool with `typescript-best-practices` when the ticket touches TypeScript;
   - calls the Skill tool with `react-best-practices` when the ticket touches React;
   - calls the Skill tool with `ui-ux-best-practices` and `ui-ux-standards` when the ticket touches user-facing UI files (and receives repo-root `DESIGN.md` as a read context pointer when present);
   - calls the Skill tool with `motion-best-practices` when the ticket touches any UI file or `.ts`/`.js` file that contains or imports motion/GPU primitives (`@keyframes`, `transition`, `animation`, `will-change`, `view-transition`, `motion`, `framer-motion`, `gsap`, `lenis`, `@paper-design/shaders`, `three`, `ogl`, `requestAnimationFrame`, `.animate(`, `startViewTransition`, or `<canvas>`);
   - calls the Skill tool with `security-standards` when the ticket touches a security-sensitive surface (HTTP/URLs/redirects, auth/sessions/crypto/secrets, file I/O/symlinks/archives, untrusted HTML/Markdown/webviews, AI/MCP tools, `vite.config.*`, `tauri.conf.json`, `capabilities/*.json`, CI workflows, containers, or dependency lockfiles/manifests);
   - calls the Skill tool with `database-standards` when the ticket touches persistence, migrations, caches, sync logs, outbox queues, or backup/restore (`*.sql`, `migrations/`, `prisma/`, `drizzle/`, `schema.*`, or files touching SQLite, PostgreSQL, Redis, outbox/sync workers, or persisted `serde`/ORM models), loading `database/idiomatic-database.md` + only the matching `sqlite-`/`pg-`/`redis-`/`sync-` rules;
   - calls the Skill tool with `mcp-standards` (co-loaded with `security-standards`) when the ticket touches MCP server, transport, tool/resource/prompt catalog, or MCP client protocol adapter code (paths matching `*mcp*` excluding `skills/mcp-standards/`, `.agents/skills/mcp-standards`, `.claude/skills/mcp-standards`, `.cursor/skills/mcp-standards`, `README.md`, `skills/README.md`, `GLOSSARY.md`, `AGENTS.md`, `CLAUDE.md`, `.cursor/rules/senju-chat.mdc`, `docs/specs/mcp-standards.md`, `docs/specs/*stranger-read-report*.md`, `skills/grill-with-docs/SKILL.md`, `skills/grill-with-senju/SKILL.md`, `skills/goldfish/SKILL.md`, `skills/implement/SKILL.md`, `skills/implement-spec/SKILL.md`, `skills/code-review/SKILL.md`, `skills/security-standards/SKILL.md`, `skills/fuzz-gate/SKILL.md`, `install-senju.sh`, and `smoke.mjs`; files referencing MCP methods/headers such as `tools/list`, `tools/call`, `resources/list`, `resources/templates/list`, `resources/read`, `resources/subscribe`, `resources/unsubscribe`, `prompts/list`, `prompts/get`, `notifications/tools/list_changed`, `notifications/resources/updated`, `MCP-Protocol-Version`, `Mcp-Session-Id`, or `initialize` paired with MCP context; or imports of `rmcp`, `@modelcontextprotocol/sdk`, `fastmcp`, `modelcontextprotocol`), loading `skills/mcp-standards/mcp/idiomatic-mcp.md` + only the matching `protocol-`/`schema-`/`ergonomics-`/`security-` rules; routes client-only MCP config files (`.mcp.json`, `mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, `claude_desktop_config.json`) to `security-standards` only;
   - treats a ticket as touching Rust when it edits a `.rs` file or `Cargo.toml`, TypeScript when it edits a `.ts`, `.tsx`, or `.jsx` file, React when it edits a `.jsx` or `.tsx` file, and user-facing UI when it edits `.html`, `.htm`, `.css`, `.scss`, `.jsx`, `.tsx`, `.vue`, `.svelte`, `.qml`, `.ui`, `page.html`, `DESIGN.md`, `vite.config.*`, or `tauri.conf.json`. A `.tsx` or `.jsx` file touches TypeScript, React, and UI/UX;
   - when `scripts/ui-slop-check.mjs` exists and the ticket touches UI files, runs `node scripts/ui-slop-check.mjs` pre-commit alongside tests/typecheck (and records the command and result in the commit message);
   - when `scripts/db-hygiene-check.mjs` exists and the ticket touches persistence/migration/cache/sync files, runs `node scripts/db-hygiene-check.mjs` pre-commit alongside tests/typecheck (and records the command and result in the commit message);
   - when the ticket changes MCP server, handshake, transport, or tool/resource/prompt catalog surfaces, runs the repo's Wire-Handshake Conformance Matrix and Catalog Linter Tests pre-commit alongside tests/typecheck (and records the exact command and result in the commit message);
   - invokes local pinned toolchain binaries (e.g., `./node_modules/typescript/bin/tsc`, `./node_modules/.bin/...`) instead of floating `bunx`/`npx`, ensures `check`/`typecheck` scripts compile source files directly, and pairs hand-authored `.d.ts` declarations with runtime shape tests;
   - for web/desktop frontends (when assets, fonts, or build config change), verifies the built `dist/` bundle served from a **plain static HTTP server** (not only Vite dev/preview middleware + `build exit 0`), confirming referenced images/assets/fonts exist in `dist/` and web fonts load (`FontFace.status === "loaded"`), and records the static-server verification command and result in the commit message;
   - enforces config-first defaults and redaction hygiene (zero hardcoded private IPs, personal domains, concrete OS home paths, or raw secret/error leaks in source, tests, or logs), and when lockfiles/manifests change, verifies new packages against official registries, runs the stack's dependency audit (`cargo audit`, `bun audit`/`npm audit`, `pip-audit`, `govulncheck`) alongside tests, and records the audit command and result in the commit message;
   - merges the integration branch tip into its own branch before reporting done

5. Once an **implementer subagent** completes, merge its work to the integration branch with a **merger subagent**.

6. If this changes the **frontier** of available tickets, kick off more **implementer subagents** to work on the new tickets. This allows for maximum concurrency.

7. Once all tickets are complete, call the Skill tool with `code-review` on the integration branch. Fix hard standard violations and spec failures in a single fresh **implementer subagent** and re-run tests; file any remaining non-blocking Majors or non-trivial Minors/smells as `review-followup` issues per `skills/code-review/SKILL.md` (Step 6) rather than looping, and pass their `#<n>` numbers forward to `commit-push-pr`.

8. If a draft PR exists, rewrite its body (keeping the closing references and using `skills/pr/SKILL.md` format including `## Follow-Up Issues` + redaction + `pre-push-leak-check.mjs` + human confirmation before mutating remote PRs), comment the code review's reports on it and mark it ready for review. Otherwise, resolve each ticket the way the issue tracker closes work, and report the integration branch.

9. Clean up all **implementer subagent** worktrees.
