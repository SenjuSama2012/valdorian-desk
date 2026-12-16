---
name: implement
description: "Implement a piece of work based on a spec or set of tickets."
---

Implement the work described by the user in the spec or tickets.

If the user passes a ticket reference, fetch it from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

Call the Skill tool with "tdd" where possible, at pre-agreed seams.

Call the Skill tool with "rust-best-practices" when the work touches Rust.

Call the Skill tool with "typescript-best-practices" when the work touches TypeScript.

Call the Skill tool with "react-best-practices" when the work touches React.

Call the Skill tool with "ui-ux-best-practices" and "ui-ux-standards" when the work touches user-facing UI files (and pass repo-root `DESIGN.md` as context when present).

Call the Skill tool with "motion-best-practices" when the work touches any UI file or `.ts`/`.js` file that contains or imports motion/GPU primitives (`@keyframes`, `transition`, `animation`, `will-change`, `view-transition`, `motion`, `framer-motion`, `gsap`, `lenis`, `@paper-design/shaders`, `three`, `ogl`, `requestAnimationFrame`, `.animate(`, `startViewTransition`, or `<canvas>`).

Call the Skill tool with "security-standards" when the work touches a security-sensitive surface (HTTP/URLs/redirects, auth/sessions/crypto/secrets, file I/O/symlinks/archives, untrusted HTML/Markdown/webviews, AI/MCP tools, `vite.config.*`, `tauri.conf.json`, `capabilities/*.json`, CI workflows, containers, or dependency lockfiles/manifests).

Call the Skill tool with "database-standards" when the work touches schemas, migrations, caches, sync logs, outbox/queues, backup/restore, or persisted serialization (`*.sql`, `migrations/`, `prisma/`, `drizzle/`, `schema.*`, or files touching SQLite, PostgreSQL, Redis, outbox/sync workers, or persisted `serde`/ORM models), loading `database/idiomatic-database.md` + only the matching `sqlite-`/`pg-`/`redis-`/`sync-` rules.

A change touches Rust when it includes a `.rs` file or `Cargo.toml`, TypeScript when it includes a `.ts`, `.tsx`, or `.jsx` file, React when it includes a `.jsx` or `.tsx` file, and user-facing UI when it includes `.html`, `.htm`, `.css`, `.scss`, `.jsx`, `.tsx`, `.vue`, `.svelte`, `.qml`, `.ui`, `page.html`, `DESIGN.md`, `vite.config.*`, or `tauri.conf.json`. A `.tsx` or `.jsx` file touches TypeScript, React, and UI/UX.

Enforce config-first defaults and redaction hygiene (zero hardcoded private IPs, personal domains, concrete OS home paths, or raw secret/error leaks in source, tests, or logs). When adding or updating dependencies in lockfiles/manifests, verify package names against the official registry (slopsquatting guard), run the stack's dependency audit (`cargo audit`, `bun audit`/`npm audit`, `pip-audit`, or `govulncheck`) alongside tests, and record the audit command and result in the commit message or PR Evidence.

Run typechecking regularly, single test files regularly, and the full test suite once at the end. When `scripts/ui-slop-check.mjs` exists and the work touches user-facing UI files, run `node scripts/ui-slop-check.mjs` pre-commit (and record the result in the commit message or PR Evidence). When `scripts/db-hygiene-check.mjs` exists and the work touches persistence/migration/cache/sync files, run `node scripts/db-hygiene-check.mjs` pre-commit (and record the command and result in the commit message or PR Evidence). Invoke local pinned toolchain binaries (e.g., `./node_modules/typescript/bin/tsc`, `./node_modules/.bin/...`) instead of floating `bunx`/`npx`, ensure `check`/`typecheck` scripts compile source files directly, and pair hand-authored `.d.ts` declarations with runtime shape tests.

**Stay focused on the feature (anti-churn):** If you spot an unrelated or pre-existing bug outside the current ticket's scope, do **not** derail into fixing it — file a `review-followup` issue on Forgejo or GitHub using the 7-section agent-ready template in `skills/code-review/SKILL.md` (Step 6) and keep shipping the feature.

Once done, call the Skill tool with "code-review" **once** to review the work. Fix only hard standard violations and spec failures in **one** pass (never loop into a second `code-review`), auto-file any remaining non-blocking Majors or non-trivial Minors/smells as `review-followup` issues, and pass their `#<n>` numbers forward to `commit-push-pr`.

Commit your work to the current branch.
