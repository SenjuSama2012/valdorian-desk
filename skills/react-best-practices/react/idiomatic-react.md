---
name: idiomatic-react
description: Use when writing or reviewing React. Idiomatic floor, not a second catalog.
---

# Idiomatic React

Components are functions.

An effect is not a fetch loop.

## When to Use

Any React file edit, review, or refactor.

## Floor

An Effect synchronizes with an external system. If there is no external system, do not add one. A fetch that synchronizes results with a query may be that Effect. A fetch-and-setState cycle is a fetch loop when render or a handler already knows the answer.

Derive during render.

Events go in the handler.

Keys are stable ids.

Context is last. Pass props first, then pass JSX as children. Consider context only after those two.

## Procedure

Open only the matching files under `rules/` (`effect-`, `state-`, `key-`, `context-`, `ref-`, `event-`). Do not list that directory. Do not open `restricted/` unless the user explicitly asks for that file. This floor wins over a rule file. The hard bans win over this floor and over the restricted files.
