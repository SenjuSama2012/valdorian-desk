---
name: idiomatic-rust
description: Use when writing or reviewing Rust in any repo. Idiomatic floor, not a second catalog.
---

# Idiomatic Rust

This is the floor for every repo on this machine. It does not replace a repo's `AGENTS.md` or its ADRs. Those win when they are stricter.

## When to Use

Any Rust edit, review, or refactor. A non-Rust repo does not get a Rust rewrite from this skill.

## Procedure

1. Open only the matching files directly under `rules/`. Do not open `restricted/` unless the user explicitly asks for that file. Do not paste the catalog into the prompt.
2. If the repo has `.cursor/skills/rust-skills/` or a Rust section in `AGENTS.md`, follow those too. The repo's edition, crate boundary, and ADRs win when they are stricter.
3. Do not adopt optional defaults from a guidelines dump: no global allocator, no `target-cpu`, no mimalloc, unless the user asks.
4. No production `.unwrap()` or `.expect()`. Do not write `unsafe`. A `// SAFETY:` comment does not allow it. No `.clone()` used only to silence the borrow checker. No clever shortcut the matching rule file forbids.

## Verification

Where this guide and a rule file disagree, this guide wins. The diff did not bump the edition or add an allocator the user did not ask for.
