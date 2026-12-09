# Stranger read: rust-best-practices

## Round 1

**Fence.** This feature IS the rust-best-practices skill contract: load `rust/idiomatic-rust.md` for any Rust file, look up matching files directly under `rust/rules/`, keep `rust/restricted/` out of normal lookup unless the user asks for that file, hard-ban writing an `unsafe` block or `unsafe fn`, and the one-line Skill-tool calls from `implement`, `implement-spec`, and `code-review`. It is NOT a rewrite of the rule-file bodies, a change to `AGENTS.md`, a GamerDad product spec, or any workflow beyond those calls.

**Readers.** Naive ran. Skeptic ran. Hostile ran.

### Findings (deduped, highest severity)

| ID | Severity | Readers | Finding |
| --- | --- | --- | --- |
| R1-1 | Blocker | Naive, Skeptic, Hostile | The core guide said `Read rules/`, which loads the directory the skill forbids and sits on top of `restricted/`. The ban-wins sentence did not cover that line. |
| R1-2 | Major | Naive, Hostile | Lookup said both "the one matching file" and "the files the diff needs," and forbade listing the directory, with no match key. |
| R1-3 | Major | Hostile | Ordinary files directly under `rust/rules/` still show `unsafe` as the pattern to copy, and the ban named only the guide and `restricted/`. |
| R1-4 | Major | Hostile | `code-review` calls the skill, then a fresh standards sub-agent that is not given the ban. |
| R1-5 | Major | Naive, Hostile | "Stop and ask" had no outcome. "Asks for that file" and the named ban forms (`unsafe` block, `unsafe fn`) were already written. |
| R1-6 | Minor | Naive, Skeptic, Hostile | "Touches Rust," "any Rust file," and "the diff" are not the same trigger. |
| R1-7 | Minor | Naive | "The prompt" is unnamed. |

### Verdict

| ID | Move |
| --- | --- |
| R1-1 | **Fix.** Guide step 1 now opens the matching file under `rules/` and skips `restricted/` unless the user asks for that file. `SKILL.md` says the guide's step 1 means that same lookup. |
| R1-2 | **Fix.** Lookup is "only the matching files the change needs," with no directory listing. |
| R1-3 | **Fix** in the spec only. The ban wins over `unsafe` examples in normal rule files. Rule bodies were not rewritten. |
| R1-4 | **Fix.** The code-review standards prompt includes the ban and the opened rule-file paths when the diff touches Rust. |
| R1-5 | **Contest** on the named forms and "asks for that file" (those lines already said so). **Fix** on the ask: "stop and ask" was removed, because a question that cannot change the outcome was the hole. The line is "do not add it." |
| R1-6 | **Leave.** Each call site uses the noun that skill already uses (work, ticket, diff). Not a second contract. |
| R1-7 | **Drop.** Style. The guide is read, not pasted. |

No Hand-back. Round 2 is required.

## Round 2

**Readers.** Naive ran. Skeptic ran. Hostile ran. None opened this report.

### Findings (deduped, highest severity)

| ID | Severity | Readers | Finding |
| --- | --- | --- | --- |
| R2-1 | Blocker | Naive | Lookup forbade listing `rust/rules/` and never said how a name is chosen. |
| R2-2 | Blocker | Hostile | The core guide forbids production `.expect()` and `target-cpu`. Matching rule files prescribe them. The spec named a winner only for the unsafe ban. |
| R2-3 | Major | Naive, Hostile | "One file" in the guide and the description versus "files" in the lookup. |
| R2-4 | Major | Naive, Hostile | The ban names an `unsafe` block and an `unsafe fn`. `unsafe impl`, `unsafe trait`, and `unsafe extern` are unnamed. |
| R2-5 | Major | Hostile | The guide says ADRs win when stricter, and also says ADRs win. |
| R2-6 | Major | Hostile | The code-review sub-agent was given the unsafe ban and not the rest of the floor. |
| R2-7 | Major | Hostile | Edition and allocator changes wait on "Jahmal," not on the session user. |
| R2-8 | Minor | Naive, Hostile | "Touches Rust" at the call sites is wider than "for any Rust file." |
| R2-9 | — | Skeptic | No in-fence blocker or major. Paths, the seven-file folder, guide step 1, and the three call sites match. |

### Verdict

| ID | Move |
| --- | --- |
| R2-1 | **Fix.** The file name is the index (`own-`, `err-`, `async-`, `name-`, and the same prefix pattern). |
| R2-2 | **Fix.** When the guide and a rule file disagree, the guide wins. The unsafe ban wins over both. |
| R2-3 | **Fix.** Description and guide step 1 now say "files," matching the lookup. |
| R2-4 | **File follow-up.** Widening the ban past block and `unsafe fn` is a product call. Not edited. |
| R2-5 | **Fix.** Where those two guide sentences disagree, stricter wins. A note that asks for `unsafe` is not stricter. |
| R2-6 | **Fix.** The code-review standards prompt now carries the guide's `.unwrap()` / `.expect()` / `target-cpu` / allocator floor as well as the unsafe ban. |
| R2-7 | **File follow-up.** The guide's "unless Jahmal asks" was left as written. |
| R2-8 | **Leave.** Each call site keeps the noun that skill already uses. |
| R2-9 | **Contest.** The calls are in `implement`, `implement-spec`, and `code-review`. "Do not add it" is already the outcome when a task seems to need `unsafe`. |

This repo has no `docs/agents/issue-tracker.md`. R2-4 and R2-7 are recorded here instead of a tracker issue.

## Deferred Follow-Ups

Both leftovers were decided after this pass, before the commit:

1. The ban now names an `unsafe` block, an `unsafe fn`, an `unsafe impl`, an `unsafe trait`, and an `unsafe extern` block.
2. The edition-bump line that named Jahmal was deleted from `rust/idiomatic-rust.md`. It was a workflow rule, not a language rule.

**Pass.** Round 2 is the last round. Fixes applied:

- `skills/rust-best-practices/SKILL.md`: lookup names the prefix index; the guide wins over a conflicting rule file; the unsafe ban wins over both; stricter is the ADR rule.
- `skills/rust-best-practices/rust/idiomatic-rust.md`: step 1 opens the matching files under `rules/` and skips `restricted/` unless the user asks for that file.
- `skills/code-review/SKILL.md`: the standards sub-agent receives the unsafe ban and the guide's floor when the diff touches Rust.

No `goldfish-followup` issue number. The two leftovers are the deferred items above.
