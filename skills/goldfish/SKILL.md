---
name: goldfish
description: Token-budgeted, semi-autonomous spec verification gate (Elephant-Goldfish Model / stranger-read). Spawns three truly isolated, read-only subagents (Naive, Skeptic, Hostile) with zero chat history, enforces a hard 2-round cap (early exit on clean Round 1), auto-fixes unambiguous defects, auto-files leftover Round 2 Majors as Forgejo or GitHub follow-up issues, and batches only true human decisions.
---

# Goldfish

Stateless, adversarial spec verification inspired by Dave Rensin's **Elephant-Goldfish Model** and the Gabiru `stranger-read` method — tuned with a **hard 2-round token budget** so it catches real defects without burning quota on infinite refinement loops.

This is **not** a code review (never run it on a git diff) and **not** a second open-ended design interview. It verifies that a written spec on disk can be picked up cold by a builder without hidden context from chat.

## When to Run

* Automatically as **Touchpoint 2** in `grill-with-senju` right after a spec file is written to disk.
* Manually anytime the user says **goldfish** or **stranger read** on an existing spec file.
* If no spec file exists on disk yet, stop and name what is missing.

## Procedure

### 1. Pin the Spec & Write the Fence
* Name the exact spec file path on disk (e.g. `docs/specs/auth.md`).
* Write a 2–4 line **Fence**: explicitly state **what this feature IS** and **what this feature is NOT**. Findings outside the fence are dropped so the review cannot grow scope.
* Run the **Pre-Goldfish Live-Repo & Surface-Scoped Sanity Check** (`skills/grill-with-senju/SKILL.md` Pre-Goldfish Handoff Gates): grep referenced paths/symbols/DB columns against the live repo, and apply `skills/database-standards/SKILL.md` (persistence/migration/sync), `skills/mcp-standards/SKILL.md` (MCP protocol/schema), and `skills/security-standards/SKILL.md` (HTTP/retry caps) when applicable.
* Never let self-chaining micro-slice prompts bypass Goldfish (only `issue-runner` Fast Track for already-clear bugs/follow-ups skips Goldfish).

### 2. Spawn Three Truly Isolated Readers in Parallel
Launch three separate, parallel, read-only subagents (fresh context windows with **zero** prior chat transcript). Do **not** roleplay all three readers inside your own context. *(If a host harness truly lacks subagent spawning, warn the user explicitly and ask whether to run sequential fresh chats instead of silently self-reviewing.)*

**Token-efficiency tip:** When your host supports per-subagent model selection, you may run **Naive** and **Skeptic** on a fast/light tier (e.g. `flash`) while keeping **Hostile** on your primary reasoning model to preserve adversarial rigor at roughly half the token cost.

Give every reader ONLY:
1. The spec file path (and read-only repo access to check codebase facts).
2. The Fence.
3. Its role brief and the Severity Rubric below.
4. **Strict isolation rules:** *Do not edit any file. Do not ask the user questions. Ignore and do not open any `*stranger-read-report*.md` files from previous rounds. Return findings tagged with severity, exact file/line citations, and verbatim quotes.*

**Reader Briefs:**
* **Naive (Cold Builder):** *"You were not in the room. Read the spec cold and list every missing contract, ambiguous behavior, undefined term, or unstated assumption that would force a builder to guess."*
* **Skeptic (YAGNI & Duplication):** *"Check the spec against the actual codebase. Does each proposed piece need to exist? Does the repo already solve part of this or have an existing seam that should be reused instead? When the spec touches databases, migrations, caches, or sync/outbox lifecycles, also check schema/migration duplication and engine-fit against `skills/database-standards/SKILL.md`. When the spec touches MCP servers, transports, or tool/resource/prompt catalogs, also check for CRUD verb sprawl, duplicate tool schemas, and cross-provider `tools/list` schema compatibility against `skills/mcp-standards/SKILL.md`."*
* **Hostile (Break-It Adversary & AppSec Threat Modeler):** *"Try to break this spec—both logically and as an attacker. Find contradictions between sections, edge cases, race conditions, error/timeout holes, failure modes, and places where two builders could validly build incompatible things. When the spec touches databases, migrations, caches, or sync/outbox lifecycles, also audit lock/corruption/quarantine/restore failure modes against `skills/database-standards/SKILL.md`. Then run the **7-point Hostile Security Pass** (against `skills/security-standards/SKILL.md`, stating 'N/A' briefly when a domain is out of scope):*
  1. ***Injection & Untrusted LLM Output:** Any string-interpolated SQL, `sh -c`, `innerHTML`, or unsanitized LLM output passed to SQL/shell/HTML/URLs?*
  2. ***Access Control, Auth & Listeners:** Does the backend trust client-supplied paths, roles, or `read_only` flags instead of an authoritative opaque-ID registry? Are tokens compared in constant time, cookies `HttpOnly; Secure; SameSite`, CORS restricted, and local listeners loopback/opt-in VPN with `Host`/`Origin` checks?*
  3. ***SSRF & Webview/Sandbox Escape:** Do external URLs allow only `http(s)://` and block credentials, `localhost.`, loopback, unspecified, link-local/metadata (`169.254.0.0/16`, `fe80::/10`), multicast, and IPv4-mapped IPv6 (`[::ffff:127.0.0.1]`), re-validating redirect hops? Do external webviews have zero native IPC capabilities, live origin allowlists on navigation, and `on_new_window: Deny`? Do untrusted docs disable scripts and avoid `allow-scripts` + `allow-same-origin`? For desktop/frontend scaffolds, are concrete CSPs enforced (no `csp: null`), unused scaffold plugins/example commands removed, capabilities started at `permissions: []`, updaters disabled until configured, and Vite `server.fs.allow` scoped via `import.meta.dirname` with `strict: true`, `cors: false`, `host: false`?*
  4. ***Filesystem, Symlinks & TOCTOU:** `symlink_metadata`/`lstat` + `canonicalize` + `starts_with(canonical_root)` + hidden-segment rejection + atomic non-clobbering writes (`create_new` or temp+`sync_all`+`rename`) + blocking internal app data / read-only mounts?*
  5. ***Crypto, Deserialization, Archives & Bounds:** Vetted crypto/CSPRNG only (no custom crypto, MD5/SHA-1, or `Math.random` for secrets)? Strict schemas, Zip-Slip/Zip-Bomb guards, bounded reads/sidecars/quotas, and corrupt-file quarantine?*
  6. ***AI-Agent & MCP Safety (if applicable):** Is retrieved content isolated from instructions? Do destructive/external tools require explicit HITL confirmation showing exact target/payload? When the spec touches MCP servers or adapters, cross-check `skills/mcp-standards/SKILL.md` (handshake-era version negotiation, post-init `MCP-Protocol-Version`, Streamable HTTP auth + `403` `Host`/`Origin` + principal-bound `Mcp-Session-Id`, `tools/call`/`resources/*`/`prompts/get` authz bypasses, partial-update clear hazards, annotation spoofing on client adapters, and pre-wrap untrusted-content framing), keeping `skills/security-standards/SKILL.md` §3 authoritative for generic fencing, HITL tiers, and listener binding.*
  7. ***Secrets, Logging & Personal-Data Hygiene:** Zero hardcoded private IPs, personal domains, concrete OS home paths, tokens, or personal personas in tracked defaults? Are logs/toasts redacted?*
  *Tag any unhandled sandbox/IPC escape, SSRF, arbitrary file read/write, injection sink, auth bypass, or unconfirmed destructive agent action as **Blocker**."*

**Reliability rule:** If a reader crashes, times out, or fails to open the spec file, retry that reader **once**. If it fails again, mark it `not run` — a round with a missing reader cannot early-exit as clean.

### 3. Multi-Level Severity Rubric

| Level | Definition | Blocks Pass? |
| --- | --- | --- |
| **Blocker** | Spec cannot be safely implemented as written — direct contradiction, impossible contract, missing critical seam/data model, guaranteed failure, or an open working-rules section introducing undefined concepts that collide with the solution/user stories. | **Always** |
| **Major** | Significant ambiguity, edge-case gap, duplicated existing repo mechanism, or missing failure-handling behavior where two builders would diverge. | **Round 1: Yes · Round 2: Fix or File Follow-Up** |
| **Minor** | Small clarity gap, wording mismatch against `GLOSSARY.md`, or missing example that slows reading without changing behavior. | No (auto-fix if trivial; Round 2 non-trivial → **File Follow-Up**) |
| **Nit** | Pure style preference, formatting taste, or out-of-fence suggestion. | No (drop) |

### 4. Deduplicate & Append to the Report
* Merge duplicate findings across the three readers (keep the highest severity).
* Write (Round 1) or append (Round 2) to `<spec-stem>.stranger-read-report.md` beside the spec file (e.g., `docs/specs/auth.stranger-read-report.md`, or `docs/stranger-read-report.md` when auditing a full repo). Include round number, fence, reader status, deduplicated findings, and verdict table. Always use **repo-relative paths** in the report (never concrete OS home directory paths).
* When the gate passes, the last entry is that final round closed as a completed pass. List the real fixes applied (file and what changed). End the report there. Do not trail into a phantom later round that was not run, including a phantom round five.
* Name the report path in chat. Do **not** paste the whole report verbatim into chat.

### 5. Semi-Autonomous Triage (Five Moves)
Resolve every finding using these exact moves — **automate everything that doesn't require human judgement**:

1. **Fix (Autonomous):** Unambiguous defect (internal contradiction, stale path, codebase-verifiable fact, missing error/timeout behavior with one safe default). Edit the spec cleanly — replace the broken wording rather than piling notes beside it.
2. **Contest (Autonomous):** The spec *already* contains the exact answer. Cite the verbatim line. *"We meant that in chat"* is **never** a valid contest — if it isn't in the file, fix the file.
3. **Drop (Autonomous):** A `Nit` or anything outside the Fence.
4. **File Follow-Up (Round 2 Cap Valve — Autonomous):** On the final round (Round 2 by default), any leftover non-blocking `Major` or non-trivial `Minor` finding that does not warrant another full reader cycle is annotated in the report and **filed as a Forgejo or GitHub issue** labelled `goldfish-followup` (`#d97706`). Read `docs/agents/issue-tracker.md` when it exists and follow it. If that file is missing, do not skip the issue and do not stop at `## Deferred Follow-Ups`: file it on the same host and repo `commit-push-pr` would push to (the `forgejo` remote, or GitHub `origin` when that is the only remote). Create the `goldfish-followup` label if it is missing. Every filed issue **must** use the **Follow-Up Issue Template** below and explicitly cite the exact repo-relative **Spec / Source Path** and **Report Path** (never omit paths, and never hardcode "skill folder" for non-skill specs). Pass the filed issue numbers (`#<n>`) forward so `commit-push-pr` lists them under `## Follow-Up Issues`. Use `## Deferred Follow-Ups` only when the tracker API cannot be reached.
5. **Hand back (Escalate to User):** A `Blocker` (or Round 1 `Major`) whose answer is a genuine product, UX, or architectural trade-off living *only* in the user's head.

**Batching & Chat Parity rule:** Resolve all autonomous moves first. If any `Hand back` items remain, present **one single batched prompt in chat** (and optionally also publish the same cards to the open Card UI session, keeping chat parity).
* A timeout is **never** an answer. Never silently write a recommended option on timeout.
* User answers go into the spec as clarifications — never as new out-of-fence features.

### 6. Hard 2-Round Cap & Exit Gate
Default budget: **maximum 2 total rounds** (at most 6 subagent spawns total; the user may explicitly request a different cap, e.g. `goldfish --max-rounds 3`, for high-stakes architecture).

**Spec Hygiene Gate (Required Before Passing Any Round):**
A spec **cannot pass** while process residue or undefined working rules remain inside the spec body:
* **Process residue (Autonomous Fix):** Strip any Goldfish run metadata (e.g., `"Goldfish Round 2 is the last round..."`, `"ready-for-agent is not applied"`), stale Wayfinder interview rules, or scratchpad notes from the spec file. Process metadata belongs in `<spec-stem>.stranger-read-report.md`, never in `spec.md`.
* **Open working rules (Blocker):** Do not pass a spec containing an `## Open decisions / working rules` (or equivalent) section that introduces undefined concepts or contradicts `## Solution` / `## User Stories`. Either fully specify those concepts in the main spec sections, move them cleanly to `## Out of scope`, or escalate to the user as a `Hand back` Blocker before passing.

* **Round 1 early exit:** If all 3 readers ran, the Spec Hygiene Gate is clean, and **zero valid `Blocker` or `Major` findings** were raised → **Pass immediately** (3 subagents total; skip Round 2).
* **Round 1 had Blockers/Majors:** Apply all autonomous Fixes and resolve any `Hand back` batch, then **always** run **Round 2** with 3 brand-new stateless readers (never waive Round 2 after fixing a Round 1 Blocker or Major).
* **Round 2 (final verification round):**
  * **0 Blockers, 0 Majors, clean Spec Hygiene Gate** → **Pass.**
  * **0 Blockers, remaining Majors or non-trivial Minors, clean Spec Hygiene Gate** → Apply trivial Fixes cleanly and **File Follow-Up** (`goldfish-followup` issue on Forgejo or GitHub using the template below) for any remaining non-blocking Majors or non-trivial Minors → **Pass without spawning Round 3.**
  * **Any remaining Blocker (or Spec Hygiene failure)** → Fix unambiguous Blockers/residue directly (or escalate human Blockers to the user) before passing; do **not** spawn extra rounds unless the user explicitly asks.

## Follow-Up Issue Template (Agent-Ready)

Every `goldfish-followup` issue must be self-contained enough for a cold downstream agent to pull `#<n>`, implement the fix, verify it, and open a PR without asking a human. Use this exact structure:

```markdown
## Context
- **Source:** `goldfish` (Round 2, finding `<ID>`)
- **Severity:** `Major` | `Minor`
- **Spec / Source Path:** `<repo-relative path to spec file>`
- **Report Path:** `<repo-relative path to *.stranger-read-report.md>`
- **Originating Branch / PR:** `<branch name or PR #n>`

## Finding
<Exact problem statement with verbatim quote(s) and `path/to/file.ext:Lstart-Lend` citations.>

## Why It Matters
<Concrete failure mode or builder divergence if left unresolved — 1–3 sentences.>

## Affected Surface
- `<path/to/file1>` — <what needs to change or be verified>
- `<path/to/file2>` — <what needs to change or be verified>

## Proposed Fix / Decision Needed
<Concrete fix direction if unambiguous, OR explicit options (Option A / Option B) if a human policy call is required before coding.>

## Acceptance Criteria
- [ ] <Observable, testable outcome 1>
- [ ] <Observable, testable outcome 2>
- [ ] Verification passes (`<exact test/check command>`)

## Out of Scope
- <Explicit fence so the downstream agent does not creep scope>
```

**Title format:** `[goldfish] <area/spec>: <concise open question or defect>`

## Handoff
Once Goldfish passes, close the report on that final round with `**Pass.**`, the spec's `Spec SHA-256: <hex>`, the list of real fixes applied, and every filed `goldfish-followup` issue number (`#<n>`). Do not leave stale `"no issue-tracker.md"` or `"no issue number"` notes once issues have been filed. Do not append a line that starts another round. Then stop the Card UI server (`node skills/grill-with-ui/server.mjs stop --session <dir>`) if one is still running.

Under `grill-with-senju` on a **buildable spec** in an interactive session, pause and emit the **Goal Handoff** (Spec & Slice Summary + ready-to-paste `/goal` block with `Spec SHA-256` + 3-way A/B/C choice: All `/goal`, Scoped `/goal: <slices>` with a Scoped `/goal` Fence, or `interactive`). For a **product-spec-only checkpoint**, stop after Touchpoint 2 without emitting a build `/goal`. When a pasted `/goal` session sees an existing `Pass` report with a matching `Spec SHA-256`, proceed directly into the Autonomous Build Engine (`to-tickets` → `implement-spec` → `commit-push-pr`).
