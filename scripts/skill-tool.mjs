#!/usr/bin/env node
// Host interface for "Call the Skill tool".
//
//   node scripts/skill-tool.mjs grilling
//   node scripts/skill-tool.mjs grilling domain-modeling
//   node scripts/skill-tool.mjs --path-only grilling
//
// Prints one JSON line per skill (`{"skill","path"}`), followed by the SKILL.md text
// unless `--path-only` is passed. Rejects invalid names and exits 1 if any skill is missing.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const pathOnly = args.includes("--path-only");
const names = args.filter((a) => a !== "--path-only");

if (names.length === 0) {
  process.stderr.write("usage: node scripts/skill-tool.mjs [--path-only] <skill> [skill...]\n");
  process.exit(1);
}

const VALID_NAME = /^[a-z0-9][a-z0-9-]*$/i;
let missing = 0;

for (const name of names) {
  if (!VALID_NAME.test(name)) {
    process.stderr.write(JSON.stringify({ skill: name, error: "invalid skill name" }) + "\n");
    missing += 1;
    continue;
  }
  const relPath = path.join("skills", name, "SKILL.md");
  const file = path.join(root, relPath);
  if (!fs.existsSync(file)) {
    process.stderr.write(JSON.stringify({ skill: name, error: "no SKILL.md" }) + "\n");
    missing += 1;
    continue;
  }
  process.stdout.write(JSON.stringify({ skill: name, path: relPath }) + "\n");
  if (!pathOnly) {
    const body = fs.readFileSync(file, "utf8");
    process.stdout.write(body.endsWith("\n") ? body : body + "\n");
  }
}
process.exit(missing ? 1 : 0);
