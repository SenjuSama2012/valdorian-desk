#!/usr/bin/env node
/**
 * Generates structured, Imperial/Valdorian-flavored Markdown release notes
 * between the previous v* tag and the target tag (or HEAD).
 * Works identically for GitHub and Forgejo releases.
 *
 * Usage: node scripts/release-notes.mjs [tag]
 */
import { execFileSync } from "node:child_process";

const targetTag = (process.argv[2] || "").trim() || "HEAD";

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function findPreviousTag(tag) {
  try {
    const ref = tag === "HEAD" ? "HEAD" : `${tag}^`;
    return git(["describe", "--tags", "--abbrev=0", "--match", "v*", ref]);
  } catch {
    return null;
  }
}

function collectCommits(prevTag, tag) {
  const range = prevTag ? `${prevTag}..${tag}` : tag;
  const raw = git(["log", range, "--no-merges", "--pretty=format:%h\t%s"]);
  if (!raw) {
    return [];
  }
  return raw
    .split("\n")
    .map((line) => {
      const [sha, ...rest] = line.split("\t");
      return { sha: sha.trim(), subject: rest.join("\t").trim() };
    })
    .filter((item) => item.subject.length > 0);
}

const CATEGORIES = [
  { key: "feat", title: "### ⚔️ New Capabilities & Rooms", match: /^feat(\([^)]*\))?!?:/i },
  { key: "fix", title: "### 🛠️ Field Repairs & Bug Fixes", match: /^fix(\([^)]*\))?!?:/i },
  { key: "sec", title: "### 🛡️ Sanctum Security & Hardening", match: /^(sec|security)(\([^)]*\))?!?:/i },
  { key: "perf", title: "### ⚡ Cogitator Performance & Architecture", match: /^(perf|refactor)(\([^)]*\))?!?:/i },
  { key: "other", title: "### 📜 Archive Maintenance & Docs", match: /.*/ },
];

function cleanSubject(subject) {
  const stripped = subject.replace(/^[a-z]+(\(([^)]+)\))?!?:\s*/i, (_, __, scope) =>
    scope ? `**${scope}:** ` : "",
  );
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

const prevTag = findPreviousTag(targetTag);
const commits = collectCommits(prevTag, targetTag);

const buckets = new Map(CATEGORIES.map((c) => [c.key, []]));
for (const commit of commits) {
  if (/^chore\(release\):/i.test(commit.subject)) {
    continue;
  }
  const cat =
    CATEGORIES.find((c) => c.match.test(commit.subject)) ?? CATEGORIES[CATEGORIES.length - 1];
  buckets.get(cat.key).push(`- ${cleanSubject(commit.subject)} (\`${commit.sha}\`)`);
}

const sections = [];
const versionLabel = targetTag === "HEAD" ? "Unreleased" : targetTag;

sections.push(`# 🦅 Valdorian Desk ${versionLabel}`);
sections.push("");
sections.push('> *"By Will and Focus, Order Endures." — Imperial Dispatch from the Golden Desk*');
sections.push("");

if (prevTag) {
  sections.push(
    `A new sanctioned build of **Valdorian Desk** has been forged and verified (**${commits.length}** commits since \`${prevTag}\`). Installers for Linux, Windows, and macOS are attached below alongside signed checksums.`,
  );
} else {
  sections.push(
    "Initial public dispatch of **Valdorian Desk** — a local-first desktop command sanctuary built with Tauri v2, Rust, SQLite, React, and Tailwind CSS v4.",
  );
}
sections.push("");
sections.push("---");
sections.push("");
sections.push("## 📋 Battle Log — What Changed");
sections.push("");

let hasChanges = false;
for (const cat of CATEGORIES) {
  const items = buckets.get(cat.key);
  if (items && items.length > 0) {
    hasChanges = true;
    sections.push(cat.title);
    sections.push(...items);
    sections.push("");
  }
}

if (!hasChanges) {
  sections.push("### ✨ Highlights");
  sections.push("- Maintenance, signing, and multi-platform installer packaging update.");
  sections.push("");
}

sections.push("---");
sections.push("");
sections.push("## 📦 Sanctum Installers & Verification");
sections.push("");
sections.push("| Platform | Installer Artifact | Notes |");
sections.push("| --- | --- | --- |");
sections.push("| **Linux — Ubuntu / Debian / Mint** | `.deb` | Native system WebKitGTK package (`sudo apt install ./Valdorian*.deb`) |");
sections.push("| **Linux — Fedora / Bazzite / RHEL** | `.rpm` | Native system WebKitGTK package (`sudo dnf install ./Valdorian*.rpm`) |");
sections.push("| **Linux — Universal / Omarchy / Arch** | `.AppImage` | Portable executable (`chmod +x` and launch; powers Linux auto-updates) |");
sections.push("| **Windows 10/11 (x64)** | `.msi` or `-setup.exe` | Standard desktop installer |");
sections.push("| **macOS (Apple Silicon)** | `.dmg` | Drag **Valdorian Desk** into Applications (`.app.tar.gz` powers auto-updates) |");
sections.push("");
sections.push("### 🔐 Integrity & Auto-Updates");
sections.push("- **Checksums:** Verify downloads against the attached `SHA256SUMS.txt` and Ed25519 `.sig` signatures.");
sections.push("- **Already installed?** Open **Settings → Updates** inside Valdorian Desk to pull this signed release automatically.");
if (prevTag && targetTag !== "HEAD") {
  sections.push(`- **Full diff:** Compare \`${prevTag}...${targetTag}\``);
}

process.stdout.write(`${sections.join("\n")}\n`);
