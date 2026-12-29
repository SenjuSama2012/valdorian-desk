---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
---

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it (and its spec, if any) from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

Before you change behaviour, call the Skill tool with "tdd".

Call the Skill tool with "rust-best-practices" when the work touches Rust.

Call the Skill tool with "typescript-best-practices" when the work touches TypeScript.

Call the Skill tool with "react-best-practices" when the work touches React.

Call the Skill tool with "ui-ux-best-practices" and "ui-ux-standards" when the work touches user-facing UI files (and pass repo-root `DESIGN.md` as context when present).

Call the Skill tool with "motion-best-practices" when the work touches any UI file or `.ts`/`.js` file that contains or imports motion/GPU primitives (`@keyframes`, `transition`, `animation`, `will-change`, `view-transition`, `motion`, `framer-motion`, `gsap`, `lenis`, `@paper-design/shaders`, `three`, `ogl`, `requestAnimationFrame`, `.animate(`, `startViewTransition`, or `<canvas>`).

Call the Skill tool with "security-standards" when the work touches a security-sensitive surface (HTTP/URLs/redirects, auth/sessions/crypto/secrets, file I/O/symlinks/archives, untrusted HTML/Markdown/webviews, AI/MCP tools, `vite.config.*`, `tauri.conf.json`, `capabilities/*.json`, CI workflows, containers, or dependency lockfiles/manifests).

Call the Skill tool with "database-standards" when the work touches schemas, migrations, caches, sync logs, outbox/queues, backup/restore, or persisted serialization (`*.sql`, `migrations/`, `prisma/`, `drizzle/`, `schema.*`, or files touching SQLite, PostgreSQL, Redis, outbox/sync workers, or persisted `serde`/ORM models), loading `database/idiomatic-database.md` + only the matching `sqlite-`/`pg-`/`redis-`/`sync-` rules.

Call the Skill tool with "mcp-standards" (co-loaded with "security-standards") when the work touches MCP server, transport, tool/resource/prompt catalog, or MCP client protocol adapter code (paths matching `*mcp*` excluding `skills/mcp-standards/`, `.agents/skills/mcp-standards`, `.claude/skills/mcp-standards`, `.cursor/skills/mcp-standards`, `README.md`, `skills/README.md`, `GLOSSARY.md`, `AGENTS.md`, `CLAUDE.md`, `.cursor/rules/senju-chat.mdc`, `docs/specs/mcp-standards.md`, `docs/specs/*stranger-read-report*.md`, `skills/grill-with-docs/SKILL.md`, `skills/grill-with-senju/SKILL.md`, `skills/goldfish/SKILL.md`, `skills/implement/SKILL.md`, `skills/implement-spec/SKILL.md`, `skills/code-review/SKILL.md`, `skills/security-standards/SKILL.md`, `skills/fuzz-gate/SKILL.md`, `install-senju.sh`, and `smoke.mjs`; files referencing MCP methods/headers such as `tools/list`, `tools/call`, `resources/list`, `resources/templates/list`, `resources/read`, `resources/subscribe`, `resources/unsubscribe`, `prompts/list`, `prompts/get`, `notifications/tools/list_changed`, `notifications/resources/updated`, `MCP-Protocol-Version`, `Mcp-Session-Id`, or `initialize` paired with MCP context; or imports of `rmcp`, `@modelcontextprotocol/sdk`, `fastmcp`, `modelcontextprotocol`), loading `skills/mcp-standards/mcp/idiomatic-mcp.md` + only the matching `protocol-`/`schema-`/`ergonomics-`/`security-` rules. Route client-only MCP config files (`.mcp.json`, `mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, `claude_desktop_config.json`) to "security-standards" only.

A change touches Rust when it includes a `.rs` file or `Cargo.toml`, TypeScript when it includes a `.ts`, `.tsx`, or `.jsx` file, React when it includes a `.jsx` or `.tsx` file, and user-facing UI when it includes `.html`, `.htm`, `.css`, `.scss`, `.jsx`, `.tsx`, `.vue`, `.svelte`, `.qml`, `.ui`, `page.html`, `DESIGN.md`, `vite.config.*`, or `tauri.conf.json`. A `.tsx` or `.jsx` file touches TypeScript, React, and UI/UX.

Enforce config-first defaults and redaction hygiene (zero hardcoded private IPs, personal domains, concrete OS home paths, or raw secret/error leaks in source, tests, or logs). When adding or updating dependencies in lockfiles/manifests, verify package names against the official registry (slopsquatting guard), run the stack's dependency audit (`cargo audit`, `bun audit`/`npm audit`, `pip-audit`, or `govulncheck`) alongside tests, and record the audit command and result in the commit message or PR Evidence.

Run typechecking regularly, single test files regularly, and the full test suite once at the end. When `scripts/ui-slop-check.mjs` exists and the work touches user-facing UI files, run `node scripts/ui-slop-check.mjs` pre-commit (and record the result in the commit message or PR Evidence). When `scripts/db-hygiene-check.mjs` exists and the work touches persistence/migration/cache/sync files, run `node scripts/db-hygiene-check.mjs` pre-commit (and record the command and result in the commit message or PR Evidence). When the work changes MCP server, handshake, transport, or tool/resource/prompt catalog surfaces, run the repo's Wire-Handshake Conformance Matrix and Catalog Linter Tests pre-commit (and record the exact command and result in the commit message or PR Evidence). Invoke local pinned toolchain binaries (e.g., `./node_modules/typescript/bin/tsc`, `./node_modules/.bin/...`) instead of floating `bunx`/`npx`, ensure `check`/`typecheck` scripts compile source files directly, and pair hand-authored `.d.ts` declarations with runtime shape tests.

**Stay focused on the feature (anti-churn):** If you spot an unrelated or pre-existing bug outside the current ticket's scope, do **not** derail into fixing it — file a `review-followup` issue on Forgejo or GitHub using the 7-section agent-ready template in `skills/code-review/SKILL.md` (Step 6) and keep shipping the feature.

Once done, commit your work to the current branch.

Then call the Skill tool with "code-review" **once** to review all commits made in this session (comparing against the pre-session base ref / `git merge-base HEAD <base>`, defaulting to `<remote>/<default-branch>` when unset). Fix only hard standard violations and spec failures in **one** pass, commit any fixes on top (never loop into a second `code-review`), auto-file any remaining non-blocking Majors or non-trivial Minors/smells as `review-followup` issues, and pass their `#<n>` numbers forward to `commit-push-pr`.
