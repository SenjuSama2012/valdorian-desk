---
name: code-review
description: "Review the changes since a fixed point (commit, branch, tag, or merge-base) along two axes: Standards (does the code follow this repo's documented coding standards?) and Spec (does the code match what the originating issue/spec asked for?). Runs both reviews in parallel sub-agents and reports them side by side. Use when the user wants to review a branch, a PR, work-in-progress changes, or asks to \"review since X\"."
---

Two-axis review of the diff between `HEAD` and a fixed point the user supplies:

- **Standards**: does the code conform to this repo's documented coding standards?
- **Spec**: does the code faithfully implement the originating issue / spec?

Both axes run as **parallel sub-agents** so they don't pollute each other's context, then this skill aggregates their findings. Start every sub-agent with a fresh context window.

The issue tracker should have been provided to you. If not, tell the user to run `/setup-matt-pocock-skills`.

## Process

### 1. Pin the fixed point

Whatever the user said is the fixed point (a commit SHA, branch name, tag, `main`, `HEAD~5`, etc.). If they didn't specify one, ask for it.

Capture the diff command once: `git diff <fixed-point>...HEAD` (three-dot, so the comparison is against the merge-base). Also note the list of commits via `git log <fixed-point>..HEAD --oneline` (or full commit bodies via `git log <fixed-point>..HEAD --format="%h %s%n%b"` when verifying static-server `dist/` or dependency-audit evidence).

Before going further, confirm the fixed point resolves (`git rev-parse <fixed-point>`) and the diff is non-empty. A bad ref or empty diff should fail here, not inside two parallel sub-agents.

### 2. Identify the spec source

Look for the originating spec, in this order:

1. Issue references in the commit messages (`#123`, `Closes #45`, GitLab `!67`, etc.), fetched via the workflow in the tracker doc.
2. A path the user passed as an argument.
3. A spec file under `docs/`, `specs/`, or `.scratch/` matching the branch name or feature.
4. If nothing is found, ask the user where the spec is. If they say there isn't one, the **Spec** sub-agent will skip and report "no spec available".

### 3. Identify the standards sources

Search the repo for every file that documents how code should be written. When `CODING_STANDARDS.md` or `CONTRIBUTING.md` exists, it must be on the list.

Call the Skill tool with "rust-best-practices" when the diff touches Rust.

Call the Skill tool with "typescript-best-practices" when the diff touches TypeScript.

Call the Skill tool with "react-best-practices" when the diff touches React.

Call the Skill tool with "ui-ux-standards" when the diff touches user-facing UI files.

Call the Skill tool with "security-standards" when the diff touches a security-sensitive surface (HTTP/URLs/redirects, auth/sessions/crypto/secrets, file I/O/symlinks/archives, untrusted HTML/Markdown/webviews, AI/MCP tools, `vite.config.*`, `tauri.conf.json`, `capabilities/*.json`, `.github/workflows/` / `.forgejo/workflows/`, `Dockerfile`/compose, or dependency lockfiles/manifests).

A diff touches Rust when it includes a `.rs` file or `Cargo.toml`, TypeScript when it includes a `.ts`, `.tsx`, or `.jsx` file, React when it includes a `.jsx` or `.tsx` file, and user-facing UI when it includes `.html`, `.css`, `.scss`, `.jsx`, `.tsx`, `.vue`, `.svelte`, `.qml`, `.ui`, `page.html`, or frontend font/asset/build config (`vite.config.*`, `tauri.conf.json`). A `.tsx` or `.jsx` file touches TypeScript, React, and UI/UX standards.

On top of whatever the repo documents, the Standards axis always carries the **smell baseline** below: a fixed set of Fowler code smells (_Refactoring_, ch.3) that applies even when a repo documents nothing. Two rules bind it:

- **The repo overrides.** A documented repo standard always wins; where it endorses something the baseline would flag, suppress the smell.
- **Always a judgement call.** Each smell is a labelled heuristic ("possible Feature Envy"), never a hard violation. Like any standard here, skip anything tooling already enforces.

Each smell reads *what it is* → *how to fix*; match it against the diff:

- **Mysterious Name**: a function, variable, or type whose name doesn't reveal what it does or holds. → rename it; if no honest name comes, the design's murky.
- **Duplicated Code**: the same logic shape appears in more than one hunk or file in the change. → extract the shared shape, call it from both.
- **Feature Envy**: a method that reaches into another object's data more than its own. → move the method onto the data it envies.
- **Data Clumps**: the same few fields or params keep travelling together (a type wanting to be born). → bundle them into one type, pass that.
- **Primitive Obsession**: a primitive or string standing in for a domain concept that deserves its own type. → give the concept its own small type.
- **Repeated Switches**: the same `switch`/`if`-cascade on the same type recurs across the change. → replace with polymorphism, or one map both sites share.
- **Shotgun Surgery**: one logical change forces scattered edits across many files in the diff. → gather what changes together into one module.
- **Divergent Change**: one file or module is edited for several unrelated reasons. → split so each module changes for one reason.
- **Speculative Generality**: abstraction, parameters, or hooks added for needs the spec doesn't have. → delete it; inline back until a real need shows.
- **Message Chains**: long `a.b().c().d()` navigation the caller shouldn't depend on. → hide the walk behind one method on the first object.
- **Middle Man**: a class or function that mostly just delegates onward. → cut it, call the real target direct.
- **Refused Bequest**: a subclass or implementer that ignores or overrides most of what it inherits. → drop the inheritance, use composition.

### 4. Spawn both sub-agents in parallel

Issue both sub-agent calls together, in the foreground, and aggregate the reports they return.

**Standards sub-agent prompt** should include:

- The full diff command and commit list.
- The list of standards-source files you found in step 3, **plus the smell baseline from step 3** pasted in full (the sub-agent has no other access to it).
- When the diff touches Rust, paste the ban from `skills/rust-best-practices/`: do not write an `unsafe` block, an `unsafe fn`, an `unsafe impl`, an `unsafe trait`, or an `unsafe extern` block. A `// SAFETY:` comment does not lift it. This ban wins over the core guide. Where the guide and a rule file disagree, the guide wins. The guide's own floor, separate from this ban, is no production `.unwrap()` or `.expect()`, and no `target-cpu`, global allocator, or mimalloc unless the user asks. Include the path of each rule file opened for the diff.
- When the diff touches TypeScript, paste the ban from `skills/typescript-best-practices/`: do not write `any`, an `as` that overrides the checker (including `as any as` and `as unknown as`), a non-null `!`, or `@ts-ignore`, `@ts-expect-error`, or `@ts-nocheck`. A single `as` to a more specific type the checker already accepts is not this ban. A comment does not lift the ban. This ban wins over the core guide. Where the guide and a rule file disagree, the guide wins. The guide's own floor, separate from this ban, is that `strict` stays on and a boundary value stays `unknown` until a runtime check narrows it. Include the path of each rule file opened for the diff.
- When the diff touches React, paste the ban from `skills/react-best-practices/`: do not write an Effect whose only job is to copy props or state into more state, an Effect that handles a user event, the array index as a list key when items can be inserted, deleted, or reordered, or a key generated during render. This ban wins over the core guide. Where the guide and a rule file disagree, the guide wins. The guide's own floor, separate from this ban, is that an Effect is for an external system, a fetch that syncs results to a query may be that Effect, a fetch-and-setState cycle is a fetch loop when render or a handler already knows the answer, values are derived during render, events go in handlers, and context comes after props and children. Include the path of each rule file opened for the diff.
- When the diff touches user-facing UI files, paste the Hard Failures vs. Non-Blocking Polish split from `skills/ui-ux-standards/SKILL.md`: **Hard Failures (fix in single pass)** are missing interactive state coverage (dead clicks, missing loading/empty/error states), drag-then-click activation leaks on draggable items, deep-link/cross-link targets staying hidden behind an active filter, unreadable contrast or broken theme tokens/leaked global CSS, broken keyboard/focus accessibility (unfocusable controls, modal missing `role="dialog"`/`aria-modal="true"`/initial focus/backdrop+`Esc` cancel without mutating state/focus return, fixed modals not portaled to `document.body` with `max-h-[85vh]` + scrollable body, or keyboard shortcuts hijacking inputs including Shadow DOM inputs), missing static-server `dist/` + `FontFace.status === "loaded"` verification evidence in commit bodies when frontend assets/fonts/build config changed, and severe overflow/clipping on narrow viewports. **Non-Blocking Polish (file as `review-followup`)** covers visual hierarchy/spacing tuning, micro-copy polish, and secondary responsive ergonomics.
- When the diff touches security-sensitive surfaces, paste the Hard Failures vs. Non-Blocking split from `skills/security-standards/SKILL.md`: **Hard Failures (fix in single pass)** are any injection sink (SQL/shell/PowerShell/template/arg/HTML), auth/CORS/CSRF bypass, SSRF or authenticated redirect leak, XSS or webview/IPC sandbox escape, unhardened desktop scaffold (`csp: null`, unused plugins) or permissive Vite `server.fs.allow`, symlink/percent-encoded path traversal or intermediate archive symlink bypass, fail-open policy/trust loader, weak/custom crypto, secret/PII leak in source/logs/toasts/UI status JSON, unconfirmed destructive AI/MCP tool, `pull_request_target` untrusted checkout, or hardcoded private/CGNAT IP, OS home path, or credentials. **Non-Blocking (`review-followup`)** covers defense-in-depth hardening on internal-only paths, minor audit-log enrichment, non-critical CI SHA-pinning polish on untouched workflows, and missing dependency-audit evidence notes when lockfiles/manifests changed (check the commit list for audit evidence when lockfiles/manifests changed).
- The brief: "Report, per file/hunk where relevant, (a) every place the diff violates a documented standard: cite the standard (file + the rule); and (b) any baseline smell you spot: name it and quote the hunk. Distinguish hard violations from judgement calls: documented-standard breaches can be hard, but baseline smells are always judgement calls, and a documented repo standard overrides the baseline. Skip anything tooling enforces. Under 400 words."

**Spec sub-agent prompt** should include:

- The diff command and commit list.
- The path or fetched contents of the spec.
- The brief: "Report: (a) requirements the spec asked for that are missing or partial; (b) behaviour in the diff that wasn't asked for (scope creep); (c) requirements that look implemented but where the implementation looks wrong. Quote the spec line for each finding. Under 400 words."

If the spec is missing, skip the Spec sub-agent and note this in the final report.

### 5. Aggregate

Present the two reports under `## Standards` and `## Spec` headings, verbatim or lightly cleaned. Do **not** merge or rerank findings, because the two axes are deliberately separate (see _Why two axes_).

End with a one-line summary: total findings per axis, and the worst issue _within each axis_ (if any). Don't pick a single winner across axes: that's the reranking the separation exists to prevent.

### 6. Single Fix Pass & Follow-Up Issue Filing (`review-followup`)

To avoid burning tokens on repeated review-and-fix loops, apply a **strict single-pass cap** — run `code-review` **once**, run at most **one** fix pass (re-running tests/typecheck afterward), and **never** spawn a second `code-review` pass unless the user explicitly asks:

| Finding Category | Action |
| --- | --- |
| **Hard Standard Violation / Spec Failure (Blocker)** | Fix in the single implementer pass and re-run verification. If it cannot be resolved safely in that pass, file a `review-followup` issue (or escalate to the user if it blocks merge). |
| **Non-blocking Major or Non-trivial Minor / Judgement-Call Smell / Pre-existing Unrelated Bug** | Do **not** chase or loop into a second fix pass. **Auto-file as a `review-followup` issue** (`#7c3aed`) on Forgejo or GitHub so feature delivery stays unblocked. |
| **Nit / Tooling-enforced item** | Drop. |

**Tracker & fallback rule:** Read `docs/agents/issue-tracker.md` when it exists and follow it. If that file is missing, do **not** skip filing: file on the same host and repo `commit-push-pr` would push to (the `forgejo` remote, or GitHub `origin` when that is the only remote). Create the `review-followup` label (`#7c3aed`) if missing. Fall back to a local note only when the tracker API cannot be reached. Pass every filed issue number (`#<n>`) forward so `commit-push-pr` lists them under `## Follow-Up Issues`.

**Follow-Up Issue Template (Agent-Ready)** — every `review-followup` issue must be self-contained so a cold downstream agent can pull `#<n>`, implement the fix, and open a PR without asking a human:

```markdown
## Context
- **Source:** `code-review` (`Standards` | `Spec`)
- **Severity:** `Major` | `Minor`
- **Spec / Source Path:** `<repo-relative spec path or "none">`
- **Report Path:** `<repo-relative review/report path or "n/a">`
- **Originating Branch / PR:** `<branch name or PR #n>`

## Finding
<Exact violation, spec drift, or smell with verbatim code hunk and `path/to/file.ext:Lstart-Lend` citations.>

## Why It Matters
<Concrete risk, standard breached, or spec mismatch — 1–3 sentences.>

## Affected Surface
- `<path/to/file1>` — <what needs to change or be checked>
- `<path/to/file2>` — <what needs to change or be checked>

## Proposed Fix / Decision Needed
<Concrete fix direction if unambiguous, OR explicit options (Option A / Option B) if a judgement call is needed.>

## Acceptance Criteria
- [ ] <Observable, testable outcome 1>
- [ ] <Observable, testable outcome 2>
- [ ] Verification passes (`<exact test/check command>`)

## Out of Scope
- <Explicit fence so the downstream agent does not creep scope>
```

**Title format:** `[review] <area/module>: <concise finding>`

## Why two axes

A change can pass one axis and fail the other:

- Code that follows every standard but implements the wrong thing → **Standards pass, Spec fail.**
- Code that does exactly what the issue asked but breaks the project's conventions → **Spec pass, Standards fail.**

Reporting them separately stops one axis from masking the other.
