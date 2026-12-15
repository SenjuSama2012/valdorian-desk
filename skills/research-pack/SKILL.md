---
name: research-pack
description: Publish the shape of a research pack. Do not commit a filled pack into the product repo.
---

# Research pack

This skill publishes a schema. It does not write the pack into the product tree.

## Shape

A pack is a directory, never one markdown file that a later session overwrites.

- A new question is a directory named `{date}-{slug}`.
- The same question again adds `round-N` inside that directory and updates `index.md`.
- Round 1 stays.
- Notes for that round live inside the round, not in a second file that replaces the first.

The product repo stores only the path to that index.

## Where the directory lives

If `docs/agents/research.md` exists and says the root is external, read the sibling file it names. That sibling is not committed.

If neither file exists, do the thin search and say the search was thin.

Do not commit `docs/agents/research.md` or the sibling from this skill. A private repo may add them later. This pack does not.
