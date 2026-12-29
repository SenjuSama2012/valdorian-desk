---
name: grill-with-docs
description: Single-session design interview on the local Card UI. Loads grilling and domain-modeling, settles GLOSSARY.md and ADRs, writes one spec on disk, then hands off to Goldfish before any code is written.
---

# Grill with Docs

Single-session front-end of the Grill with Senju pipeline. For work bigger than one session, start with `skills/wayfinder/SKILL.md` instead.

**Rule:** Do **not** write product code or start `implement` / `implement-spec` during this skill. Your finish line is a buildable spec on disk ready for `skills/goldfish/SKILL.md`. *(Repo-root `DESIGN.md`, `GLOSSARY.md`, and `docs/adr/` files are Touchpoint 1 design artifacts, not product code.)*

## 1. Load the Interview & Domain Disciplines

Read and follow:
1. `skills/grilling/SKILL.md` — design-tree frontier rounds; word questions so "yes" accepts your recommendation; look up codebase facts yourself via subagents instead of asking the user.
2. `skills/domain-modeling/SKILL.md` — write settled vocabulary to `GLOSSARY.md` immediately; write an ADR under `docs/adr/` only when a decision is hard to reverse, surprising without context, and a real trade-off.
3. `skills/grill-with-ui/SKILL.md` — publish each round to the local Card UI (`skills/grill-with-ui/server.mjs`) and collect answers via `wait` or `monitor`.

If your host uses the helper script, you can load all three via:
```sh
node scripts/skill-tool.mjs grilling domain-modeling grill-with-ui
```

## 2. Run the Interview

* Publish every round of frontier questions **both** as readable text in chat (numbered questions, lettered options, explicit recommendation) **and** on the Card UI via `node skills/grill-with-ui/server.mjs patch --session <dir>`.
* **Mandatory Unlock Key Handoff:** Whenever opening or resuming the Card UI in a browser, print `node skills/grill-with-ui/server.mjs token --session <dir> --copy` in a code block right below the `http://127.0.0.1:<port>/` URL in chat (never print the raw secret in chat or append it to the URL) so the user can copy the key to their clipboard in one terminal command.
* Whenever a frontier question involves screen layout, navigation, or interaction flows, attach an optional `preview: { format: "openui", defaultVariant, variants }` block with 2–3 structurally different `OpenUI Lang` variants so the user can toggle live previews inside the Card UI before any product code is written.
* **Auto-scoped Art Direction pass (UI-bearing features only):** Whenever the feature includes user-facing UI, load `skills/creative-ui-design/SKILL.md` (auto-skip completely for backend/CLI/non-UI specs). Probe optional OKF Design Bundle (`skills/creative-ui-design/okf-design-contract.md`) and MCP capability slots **once** (fall back silently with zero nagging when absent), follow its Greenfield / Existing `DESIGN.md` / Brownfield routing, and emit or update repo-root `DESIGN.md` (**Art Direction Contract**) alongside the spec's `UI Surface Contract`.
* **Auto-scoped Trust & Privacy Boundary check:** Consult `skills/security-standards/SKILL.md`. Whenever the feature crosses a security/privacy boundary (new config/endpoints, untrusted inputs/rendering/webviews, auth/secrets/network listeners, file I/O/archives, AI/MCP tools, or logging/deletion), include concise frontier questions on the Card UI where option **A** accepts the safe default (config-first with RFC 2606 placeholders, backend-authoritative validation + scriptless/sandboxed rendering, loopback/least-privilege auth + keychain/`0600` secrets, redacted logs/toasts + authoritative cascade delete). Skip asking questions for boundaries the feature clearly does not touch.
* **Auto-scoped Data & Persistence Boundary check:** Consult `skills/database-standards/SKILL.md` (loading `database/idiomatic-database.md` + only matching `sqlite-`/`pg-`/`redis-`/`sync-` rules). Whenever the feature introduces or modifies schemas, migrations, caches, sync logs, outbox queues, or backup/restore flows, include concise frontier questions on the Card UI where option **A** accepts the safe persistence default. Auto-skip completely for non-DB features.
* **Auto-scoped MCP Surface Boundary check:** Consult `skills/mcp-standards/SKILL.md` (loading `mcp/idiomatic-mcp.md` + only matching `protocol-`/`schema-`/`ergonomics-`/`security-` rules). Whenever the feature creates or modifies an MCP server, transport, tool/resource/prompt catalog, or MCP client protocol adapter, include concise frontier questions on the Card UI covering transport, protocol-era negotiation/fallback, flat cross-provider schemas, partial-update semantics, output caps, authz/HITL split, and conformance/linter tests (route client-only `.mcp.json` config edits to `skills/security-standards/SKILL.md` only). Auto-skip completely for non-MCP features.
* **Auto-scoped Exploratory Fuzzing note (opt-in repos only):** Only when `docs/agents/deep-fuzz-rubric.md` already exists in the target repo (or the user explicitly opted into `fuzz-gate`), note concrete adversarial fuzz scenarios for the new feature during design. Auto-skip silently when absent.
* Wait for the user's response via `node skills/grill-with-ui/server.mjs wait --session <dir>` (or monitor wake / chat reply). **Non-negotiable:** after every `patch`, immediately launch `wait` (or have `monitor.mjs` running) before ending your turn so the live heartbeat pill stays green — never ask the user to poke you in chat after clicking **Send to agent**. Never assume a timeout is approval.
* Keep `GLOSSARY.md` updated as terms crystallize. Never treat `GLOSSARY.md` as the implementation plan.

## 3. Write the Spec & Hand Off to Goldfish

When the design-tree frontier is empty and the user confirms shared understanding:
1. Synthesize the settled decisions into one concrete, buildable spec file on disk (default `docs/design.md`, or `docs/specs/<feature>.md` if the repo uses a specs folder). Always emit a concise `## Trust & Privacy Boundary` section capturing the settled safe defaults (config/defaults, untrusted inputs/sandbox, auth/secrets/network, logs/retention/deletion) referencing `skills/security-standards/SKILL.md`. When the feature touches schemas, migrations, caches, sync logs, outbox queues, or backup/restore flows, emit a concise `## Data & Persistence Boundary` section referencing `skills/database-standards/SKILL.md`. When the feature creates or modifies an MCP server, transport, tool/resource/prompt catalog, or MCP client protocol adapter, emit a concise `## MCP Surface Contract` section (transport, protocol era & version negotiation/fallback, verb/resource/prompt inventory with annotations & partial-update semantics, output caps, authz/HITL split, and Wire-Handshake Conformance Matrix + Catalog Linter Tests) referencing `skills/mcp-standards/SKILL.md`. When `docs/agents/deep-fuzz-rubric.md` already exists (or the user opted into `fuzz-gate`), append concrete adversarial fuzz scenarios for the new feature to `spec.md` (updating the rubric's Feature Scenario Registry happens during `fuzz-gate`, not during Touchpoint 1). For UI-bearing features, emit/update repo-root `DESIGN.md` (when greenfield or updating visual tokens) and include a **UI Surface Contract** section capturing the approved layout hierarchy, component roles, interactive states (loading/empty/error), and responsive rules, referencing `DESIGN.md`, `skills/ui-ux-standards/SKILL.md`, and `skills/ui-ux-best-practices/SKILL.md` (plus `skills/motion-best-practices/SKILL.md` when animations or shaders are in scope). You may follow `skills/to-spec/SKILL.md` for seam structure, but write the spec to disk **without** applying `ready-for-agent` until Goldfish passes.
   **Known gap:** The spec is written, but creating `docs/design.md` is optional and skipped by design — the card server already labels the session doc as `docs/design.md`, and this skip was a deliberate earlier call, not an oversight, so do not re-litigate it.
2. Keep the Card UI session alive during Goldfish in case a `Hand back` batch needs UI cards (or stop it cleanly afterward with `node skills/grill-with-ui/server.mjs stop --session <dir>`).
3. Hand off directly to `skills/goldfish/SKILL.md` on that spec file — **do not jump straight to `implement` or `implement-spec` before Goldfish passes**.
