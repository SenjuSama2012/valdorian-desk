# Issue tracker: Local Markdown

Issues and specs for this repo live as markdown files in `.scratch/`.

## Conventions

- One feature per directory: `.scratch/<feature-slug>/`
- The spec is `.scratch/<feature-slug>/spec.md`
- Implementation tickets (`to-tickets`) are one file per slice at `.scratch/<feature-slug>/tickets/<NN>-<slug>.md`, numbered from `01`, never a single combined tickets file
- Wayfinder decision tickets live separately at `.scratch/<effort>/decisions/<NN>-<slug>.md` (never mixed into `tickets/`; if an older effort already has Wayfinder decisions under `issues/`, leave them there and still write new `to-tickets` slices into `tickets/`)
- Triage state is recorded as a `Status:` line near the top of each issue file (see `triage-labels.md` for the role strings)
- Comments and conversation history append to the bottom of the file under a `## Comments` heading
- Deferred exploratory fuzz follow-ups (`fuzz-followup`, `skills/fuzz-gate/SKILL.md`) live as one file per finding at `.scratch/fuzz-followups/<NN>-<slug>.md` using the 7-section agent-ready template

## When a skill says "publish to the issue tracker"

Create a new file under `.scratch/<feature-slug>/` (creating the directory if needed).

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a file with one **child** file per ticket.

- **Map**: `.scratch/<effort>/map.md` (the Notes / Decisions-so-far / Fog body).
- **Child ticket**: `.scratch/<effort>/decisions/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.
- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.
- **Frontier**: scan `.scratch/<effort>/decisions/` for files that are open, unblocked, and unclaimed; first by number wins.
- **Claim**: set `Status: claimed` and save before any work.
- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then add a context pointer (gist + link) under the map's `## Decisions so far` heading in `map.md`.
