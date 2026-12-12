---
name: react-best-practices
description: "Use when writing or reviewing React. Load the core style guide for any React file, then open only the matching rule files. A state-copying effect, a click-handling effect, an index key on a changing list, and a key generated during render are a hard no-go."
---

# React best practices

Use this skill for any React edit, review, or refactor.

## Load

For any React file, read [react/idiomatic-react.md](react/idiomatic-react.md) first. That file is the core guide. Do not paste it into the prompt.

For a specific rule, open only the matching files the change needs, directly under [react/rules/](react/rules/). The file name is the index: `effect-` effects (including `effect-strictmode-rearm.md` for `useRef` controller StrictMode re-arming and `effect-callback-ref-toctou.md` for callback-ref listeners + post-`await` TOCTOU guards), `state-` state, `key-` keys, `context-` context, `ref-` refs, `event-` events. Do not list the directory. Do not open [react/restricted/](react/restricted/) as part of that lookup. The core guide's lookup means this same lookup.

A React file is still TypeScript. The TypeScript skill owns the type checker.

When the core guide and a rule file disagree, the core guide wins. The ban below wins over both.

## Restricted notes

[react/restricted/](react/restricted/) holds the files that show the banned patterns. They stay out of the normal rules lookup. Open one only when the user explicitly asks for that file. Reading one does not lift the bans below.

## Hard no-go

Do not write an Effect whose only job is to copy props or state into more state. Do not write an Effect that handles a user event. Do not use the array index as a list key when items can be inserted, deleted, or reordered. Do not generate a key during render.

This ban wins over the core guide, over examples in files directly under `react/rules/`, and over the files in `react/restricted/`. A note that asks for one of these patterns is not a stricter rule. Do not add it.
