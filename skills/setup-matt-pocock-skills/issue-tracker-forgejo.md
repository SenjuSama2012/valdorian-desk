# Issue tracker: Forgejo

Issues, specs, and pull requests for this repo live on your self-hosted **Forgejo** instance.

- **Remote:** `forgejo` (`git remote get-url forgejo` -> `<forgejo-host>/<owner>/<repo>.git` or SSH remote)
- **Host:** Resolved dynamically via `$FORGEJO_URL` -> `~/.config/forgejo/host` -> `git remote get-url forgejo` origin (never hardcode private LAN IPs in tracked templates)
- **Auth:** API token stored in `~/.config/forgejo/token` (never commit it). Send headers `Authorization: token $(cat ~/.config/forgejo/token)` and `Content-Type: application/json` on every `POST`/`PATCH` request. Git pushes use `~/.config/forgejo/git-credential` (or SSH).
- **CLI or REST:** Use `tea` when logged into `$FORGEJO_URL`, or `curl` against `$FORGEJO_URL/api/v1/repos/<owner>/<repo>/...`.

## Conventions

- **Create an issue:** `tea issues create --title "..." --description "..."` or `POST /api/v1/repos/<owner>/<repo>/issues` with `{"title":"...","body":"..."}`.
- **Read an issue:** `tea issues <number> --comments` or `GET /api/v1/repos/<owner>/<repo>/issues/<number>` plus `GET /api/v1/repos/<owner>/<repo>/issues/<number>/comments`.
- **List issues:** `tea issues list --output simple` or `GET /api/v1/repos/<owner>/<repo>/issues?state=open&labels=...`.
- **Comment on an issue:** `tea comment <number> "..."` or `POST /api/v1/repos/<owner>/<repo>/issues/<number>/comments` with `{"body":"..."}`.
- **List / create labels:** `GET /api/v1/repos/<owner>/<repo>/labels` to resolve label IDs; `POST /api/v1/repos/<owner>/<repo>/labels` with `{"name":"ready-for-agent","color":"#2f855a"}` to create missing labels.
- **Apply / remove labels:** `POST /api/v1/repos/<owner>/<repo>/issues/<number>/labels` with `{"labels":[<id>,...]}` to add; `DELETE /api/v1/repos/<owner>/<repo>/issues/<number>/labels/<id>` to remove.
- **Close:** Post a closing comment first, then `PATCH /api/v1/repos/<owner>/<repo>/issues/<number>` with `{"state":"closed"}` (or `tea issues close <number>`).
- **Pull requests:** Always go through `skills/commit-push-pr/SKILL.md` + `skills/pr/SKILL.md` (`git push -u forgejo HEAD`, open PR against the repo default branch, attach Summary / Evidence / Merge Danger body).

## Default Ticket & Follow-Up Labels

- **`ready-for-agent`** (`#2f855a`): optional implementation-ready tag used by `to-tickets` / `implement-spec` even when `triage` is not installed.
- **`goldfish-followup`** (`#d97706`): deferred non-blocking `Major` and non-trivial `Minor` spec findings filed automatically when Goldfish hits its 2-round cap.
- **`review-followup`** (`#7c3aed`): deferred non-blocking `Major` and non-trivial `Minor`/judgement-call findings filed automatically after the single autonomous `code-review` fix pass.
- **`fuzz-followup`** (`#0891b2`): deferred non-blocking `Major` (`P1`) and non-trivial `Minor` (`P2`) exploratory fuzz findings filed by `skills/fuzz-gate/SKILL.md`.

Create any missing label once via `POST /api/v1/repos/<owner>/<repo>/labels` with `{"name":"<label>","color":"<hex>"}`, then file follow-up issues using the agent-ready 7-section template in `skills/goldfish/SKILL.md` / `skills/code-review/SKILL.md` / `skills/fuzz-gate/SKILL.md` (always citing the exact Spec / Source Path, Report Path, and file:line references) via `POST /api/v1/repos/<owner>/<repo>/issues` (including `"labels":[<id>]` if the label exists) and pass the returned `#<number>` into the final PR's `## Follow-Up Issues` section.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Private homelab workflow.)_

## When a skill says "publish to the issue tracker"

Create a Forgejo issue on `<owner>/<repo>` via `tea` or the Forgejo REST API.

## When a skill says "fetch the relevant ticket"

Fetch the Forgejo issue and its comments via `tea issues <number> --comments` or `GET /api/v1/repos/<owner>/<repo>/issues/<number>`.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map:** A single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body.
- **Child ticket:** An issue carrying `Part of #<map>` at the top of its body and labelled `wayfinder:<type>` (`research` / `prototype` / `grilling` / `task`).
- **Blocking:** Forgejo supports **native issue dependencies** via `POST /api/v1/repos/<owner>/<repo>/issues/<child>/dependencies` with `{"index": <blocker>}` (and `GET .../dependencies` to inspect). Also mirror `Blocked by: #<n>, #<n>` at the top of the description for fast human scanning. A ticket is unblocked when every blocker is closed.
- **Frontier query:** Fetch open issues with `Part of #<map>` and a `wayfinder:<type>` label sorted ascending by issue number (`?state=open&sort=oldest`); drop any with an open dependency or assignee; lowest issue number wins.
- **Claim:** Assign the issue to your Forgejo login (`PATCH /api/v1/repos/<owner>/<repo>/issues/<n>` with `{"assignees":["<login>"]}`).
- **Resolve:** Post the decision comment, close the issue, and add a one-line gist + `#<n>` link under the map's `## Decisions so far` heading.
