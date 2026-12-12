---
name: rust-best-practices
description: "Use when writing or reviewing Rust. Load the core style guide for any Rust file, then open only the matching rule files. An unsafe block, fn, impl, trait, or extern block is a hard no-go."
---

# Rust best practices

Use this skill for any Rust edit, review, or refactor.

## Load

For any Rust file, read [rust/idiomatic-rust.md](rust/idiomatic-rust.md) first. That file is the core style guide. Do not paste it into the prompt.

For a specific rule, open only the matching files the change needs, directly under [rust/rules/](rust/rules/). The file name is the index: `anti-`, `api-`, `async-` (including `async-runtime-context.md` for Tokio cold-boot reactor context & plain sync `#[test]` coverage), `closure-`, `coll-`, `conc-` (including `conc-raii-slot-guard.md` for RAII per-key concurrency slot guards), `const-`, `conv-`, `doc-`, `err-`, `lint-`, `macro-`, `mem-`, `name-`, `num-`, `obs-`, `opt-`, `own-`, `pat-`, `perf-`, `proj-`, `serde-`, `test-`, `trait-`, `type-`, then the slug. Do not list the directory. Do not open [rust/restricted/](rust/restricted/) as part of that lookup. The core guide's lookup means this same lookup.

When the core guide and a rule file disagree, the core guide wins. The ban below wins over both.

## Restricted notes

[rust/restricted/](rust/restricted/) holds the seven files that teach how to write `unsafe`. They stay out of the normal rules lookup. Open one only when the user explicitly asks for that file. Reading one does not lift the ban below.

## Hard no-go

Do not write an `unsafe` block, an `unsafe fn`, an `unsafe impl`, an `unsafe trait`, or an `unsafe extern` block. All of them turn off the same checks the rest of these rules assume, and a `// SAFETY:` comment does not turn those checks back on. If a task seems to need `unsafe`, do not add it.

This ban wins over the core guide, over examples in files directly under `rust/rules/`, and over the files in `rust/restricted/`. Where the core guide says an ADR wins, and also says it wins only when it is stricter, stricter is the rule. A note that asks for `unsafe` is not stricter. Do not add it.
