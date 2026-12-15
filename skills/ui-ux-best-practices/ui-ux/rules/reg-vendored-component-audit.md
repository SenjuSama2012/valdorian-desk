# Registry Supply-Chain Gate for Vendored Components

Every third-party UI component or theme installed via `shadcn` or another copy-in registry must pass a strict pre-install and post-install supply-chain gate before committing.

## Why

Copy-in component registries vendor executable source code and npm dependencies directly into the repository. Running floating `npx shadcn@latest add <arbitrary-url>` blindly can execute `postinstall` scripts, pull non-OSI licensed code, or overwrite unrelated files.

## Rule (Mandatory Execution-Time Gate)

1. **Allowlisted Namespaces Only:** Only install from registries explicitly allowlisted in repo-root `DESIGN.md` (`registries:`) and `components.json`. Any ad-hoc external theme or registry URL (e.g., a `tweakcn` JSON URL) requires explicit **HITL approval** plus direct inspection of the raw JSON/CSS tokens before running any install command.
2. **Pinned Local Binary:** Invoke the project's pinned local binary (`./node_modules/.bin/shadcn` or package-manager pinned script) — never floating `npx shadcn@latest` or `bunx shadcn@latest` unless a version-pinned CLI command was explicitly approved by the user.
3. **Pre-Install Source & License Audit:** Inspect component source and transitive dependencies first via `view_items_in_registries` (when `shadcn` MCP is present) or raw upstream source before installing. Flag non-OSI / source-available licenses explicitly to the user before proceeding (e.g., `@react-bits` / `Animate UI` **MIT + Commons Clause**; `GSAP` **Webflow No-Charge non-compete**).
4. **Script & Dependency Hardening:** Review any added npm packages for `postinstall` / `install` lifecycle scripts and `trustedDependencies`; install with `--ignore-scripts` where supported by the package manager.
5. **Post-Install Diff & Audit:** Run `git status` and `git diff` to verify only expected component/style paths were created or touched, check imported code against `ui-ux-best-practices` (no `innerHTML`, `transition: all`, hotlinked fonts, or missing `prefers-reduced-motion`), and run the stack dependency audit (`npm audit` / `bun audit`) per `skills/security-standards/SKILL.md` §5.
