---
name: skill-tool
description: Host helper for "Call the Skill tool". Validates a skill name, prints a JSON metadata line plus the SKILL.md body (or path-only with --path-only).
---

# Skill tool

Several skills say "Call the Skill tool with `<name>`". In hosts that can read files directly, simply read `skills/<name>/SKILL.md`. For hosts that invoke the helper script:

```sh
node scripts/skill-tool.mjs <name> [name...]
node scripts/skill-tool.mjs --path-only <name> [name...]
```

Example:

```sh
node scripts/skill-tool.mjs grilling domain-modeling
```

* Validates each `<name>` against `/^[a-z0-9][a-z0-9-]*$/i` (rejects path traversal).
* Prints one JSON metadata line per skill: `{ "skill": "<name>", "path": "skills/<name>/SKILL.md" }`, followed by the contents of `SKILL.md` (pass `--path-only` to emit JSON lines only).
* Exits `1` with a JSON error on stderr if any requested skill is invalid or missing.
