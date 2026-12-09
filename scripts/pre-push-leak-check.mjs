#!/usr/bin/env node
// Zero-dependency pre-push secret & PII leak gate for Grill with Senju.
//
// Usage:
//   node scripts/pre-push-leak-check.mjs [--base <ref>] [--full-tree] [--check-identity] [--repo <dir>] [--help]
//
// Exit codes:
//   0 - clean (no leaks or identity policy violations)
//   1 - one or more leak/policy findings (fail closed)
//   2 - invalid CLI arguments, invalid --base, not a git repo, buffer overflow, or 0 files in --full-tree

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const MAX_BUFFER = 64 * 1024 * 1024;

function usage(exitCode = 0) {
  const out = exitCode === 0 ? process.stdout : process.stderr;
  out.write(
    "usage: node scripts/pre-push-leak-check.mjs [--base <ref>] [--full-tree] [--check-identity] [--repo <dir>] [--help]\n"
  );
  process.exit(exitCode);
}

function die(msg, code = 2) {
  process.stderr.write("leak-check error: " + msg + "\n");
  process.exit(code);
}

function parseArgs(argv) {
  const opts = {
    base: null,
    fullTree: false,
    checkIdentity: false,
    repo: process.cwd(),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      usage(0);
    } else if (arg === "--full-tree") {
      opts.fullTree = true;
    } else if (arg === "--check-identity") {
      opts.checkIdentity = true;
    } else if (arg === "--base") {
      if (i + 1 >= argv.length) die("--base requires a ref");
      const val = argv[++i];
      if (!val || val.startsWith("-")) die("--base ref cannot be empty or start with '-'");
      opts.base = val;
    } else if (arg === "--repo") {
      if (i + 1 >= argv.length) die("--repo requires a directory");
      const val = argv[++i];
      if (!val || val.startsWith("-")) die("--repo directory cannot be empty or start with '-'");
      opts.repo = path.resolve(val);
    } else {
      die("unknown argument: " + arg);
    }
  }
  return opts;
}

function runGit(repo, args, { allowFail = false, encoding = "utf8" } = {}) {
  try {
    return execFileSync("git", args, {
      cwd: repo,
      maxBuffer: MAX_BUFFER,
      encoding,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    if (err && err.code === "ENOBUFS") {
      die("git output exceeded 64 MiB maxBuffer for: git " + args.join(" "), 2);
    }
    if (allowFail) return null;
    const stderr = err && err.stderr ? String(err.stderr).trim() : String(err && err.message || err);
    die("git " + args[0] + " failed: " + stderr, 2);
  }
}

function redact(value) {
  const s = String(value || "").trim();
  if (s.length <= 12) return "***";
  return s.slice(0, 3) + "..." + s.slice(-3);
}

function isForbiddenFilename(filePath) {
  const base = path.basename(filePath).toLowerCase();
  if (base === ".env.example" || base === ".env.sample" || base === ".env.template") {
    return false;
  }
  if (base === ".env" || base.startsWith(".env.") || base.endsWith(".env")) {
    return true;
  }
  if (
    base === "id_ed25519" ||
    base === "id_rsa" ||
    base.endsWith(".pem") ||
    base.endsWith(".key") ||
    base.endsWith(".db") ||
    base.endsWith(".sqlite") ||
    base.endsWith(".sqlite3")
  ) {
    return true;
  }
  return false;
}

function isPrivateRfc1918(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isCgnatRfc6598(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  return a === 100 && b >= 64 && b <= 127;
}

const IPV4_RE = /(?<![0-9.])(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(?![0-9.])/g;
const PRIVATE_KEY_RE = /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g;
const PROVIDER_TOKEN_RE =
  /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,}|ghs_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{16,}|sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})\b/g;
const AUTH_HEADER_RE = /Authorization:\s*(?:Bearer|token)\s+([A-Za-z0-9._~+/=-]{16,})/gi;
const UNIX_HOME_RE = /(?:^|[^A-Za-z0-9_])(\/(?:home|Users)\/([A-Za-z0-9._-]+)\/)/g;
const WIN_HOME_RE = /([A-Za-z]:\\Users\\([A-Za-z0-9._-]+)\\)/g;

const GENERIC_HOME_USERS = new Set(["user", "runner"]);

function isBearerPlaceholder(token) {
  const upper = token.toUpperCase();
  if (token.includes("<") || token.includes("$") || token.includes("{")) return true;
  if (upper.includes("REDACTED") || upper.includes("YOUR_") || upper.includes("EXAMPLE")) return true;
  return false;
}

function loadDenylist(repo) {
  const terms = new Set();
  const gitDirs = new Set();
  for (const flag of ["--git-dir", "--git-common-dir"]) {
    const raw = runGit(repo, ["rev-parse", flag], { allowFail: true });
    if (raw) {
      const resolved = path.resolve(repo, raw.trim());
      gitDirs.add(resolved);
    }
  }
  for (const dir of gitDirs) {
    const file = path.join(dir, "leak-denylist.txt");
    if (fs.existsSync(file)) {
      const content = fs.readFileSync(file, "utf8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        terms.add(trimmed);
      }
    }
  }
  if (process.env.LEAK_DENYLIST) {
    for (const part of process.env.LEAK_DENYLIST.split(",")) {
      const trimmed = part.trim();
      if (trimmed) terms.add(trimmed);
    }
  }
  return Array.from(terms);
}

function loadAllowlist(repo) {
  const entries = new Set();
  const file = path.join(repo, ".leak-check-allowlist");
  if (!fs.existsSync(file)) return entries;
  try {
    const content = fs.readFileSync(file, "utf8");
    for (const raw of content.split(/\r?\n/)) {
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      entries.add(trimmed);
    }
  } catch { /* ignore unreadable allowlist */ }
  return entries;
}

function scanLine(line, location, denylist, findings) {
  // Never allow same-line inline ignore markers to silence leaks.

  for (const m of line.matchAll(IPV4_RE)) {
    const ip = m[1];
    if (isPrivateRfc1918(ip)) {
      findings.push({ rule: "private-ip", location, preview: redact(ip) });
    } else if (isCgnatRfc6598(ip)) {
      findings.push({ rule: "cgnat-ip", location, preview: redact(ip) });
    }
  }

  for (const m of line.matchAll(PRIVATE_KEY_RE)) {
    findings.push({ rule: "private-key", location, preview: redact(m[0]) });
  }

  for (const m of line.matchAll(PROVIDER_TOKEN_RE)) {
    findings.push({ rule: "provider-token", location, preview: redact(m[0]) });
  }

  for (const m of line.matchAll(AUTH_HEADER_RE)) {
    const tok = m[1];
    if (!isBearerPlaceholder(tok)) {
      findings.push({ rule: "auth-header-token", location, preview: redact(tok) });
    }
  }

  for (const m of line.matchAll(UNIX_HOME_RE)) {
    const fullPath = m[1];
    const user = m[2].toLowerCase();
    if (!GENERIC_HOME_USERS.has(user)) {
      findings.push({ rule: "os-home-path", location, preview: redact(fullPath) });
    }
  }

  for (const m of line.matchAll(WIN_HOME_RE)) {
    const fullPath = m[1];
    const user = m[2].toLowerCase();
    if (!GENERIC_HOME_USERS.has(user)) {
      findings.push({ rule: "os-home-path", location, preview: redact(fullPath) });
    }
  }

  if (denylist.length > 0) {
    const lower = line.toLowerCase();
    for (const term of denylist) {
      if (lower.includes(term.toLowerCase())) {
        findings.push({ rule: "personal-denylist", location, preview: redact(term) });
      }
    }
  }
}

function isBinaryBuffer(buf) {
  const len = Math.min(buf.length, 8192);
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function scanFullTree(repo, denylist, findings) {
  const allowlist = loadAllowlist(repo);
  const raw = runGit(repo, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  const files = Array.from(new Set(raw.split("\0").filter(Boolean)));
  if (files.length === 0) {
    die("no files found to scan in --full-tree mode", 2);
  }
  for (const relPath of files) {
    if (isForbiddenFilename(relPath)) {
      findings.push({ rule: "forbidden-file", location: relPath, preview: redact(path.basename(relPath)) });
    }
    const fullPath = path.join(repo, relPath);
    let st;
    try {
      st = fs.lstatSync(fullPath);
    } catch {
      continue;
    }
    if (!st.isFile() || st.isSymbolicLink()) continue;
    let buf;
    try {
      buf = fs.readFileSync(fullPath);
    } catch {
      continue;
    }
    if (isBinaryBuffer(buf)) continue;
    const lines = buf.toString("utf8").split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      const loc = `${relPath}:${idx + 1}`;
      if (allowlist.has(loc)) continue;
      scanLine(lines[idx], loc, denylist, findings);
    }
  }
}

function scanPatchText(patchText, denylist, findings, { commitPrefix = null } = {}) {
  let currentCommit = commitPrefix;
  let currentFile = null;
  let lineNo = 0;

  for (const rawLine of patchText.split(/\r?\n/)) {
    if (rawLine.startsWith("commit ")) {
      const sha = rawLine.slice(7).trim().split(/\s+/)[0];
      if (/^[0-9a-f]{7,40}$/i.test(sha)) {
        currentCommit = sha.slice(0, 7);
        currentFile = null;
        lineNo = 0;
        continue;
      }
    }
    if (rawLine.startsWith("+++ b/")) {
      currentFile = rawLine.slice(6);
      continue;
    }
    if (rawLine.startsWith("+++ /dev/null")) {
      currentFile = null;
      continue;
    }
    if (rawLine.startsWith("@@ ")) {
      const match = /\+(\d+)(?:,\d+)?/.exec(rawLine);
      lineNo = match ? Number(match[1]) : 0;
      continue;
    }
    if (currentFile && rawLine.startsWith("+") && !rawLine.startsWith("+++")) {
      const added = rawLine.slice(1);
      const loc = currentCommit ? `${currentCommit}:${currentFile}:${lineNo}` : `${currentFile}:${lineNo}`;
      scanLine(added, loc, denylist, findings);
      lineNo += 1;
    }
  }
}

function scanCommitHistory(repo, rangeArgs, denylist, findings) {
  const nameRaw = runGit(repo, ["log", "-m", "--name-only", "--diff-filter=ACMR", "-z", "--format=", ...rangeArgs]);
  const seenFiles = new Set();
  for (const entry of nameRaw.split("\0")) {
    const cleaned = entry.replace(/^\r?\n+|\r?\n+$/g, "");
    if (!cleaned || seenFiles.has(cleaned)) continue;
    seenFiles.add(cleaned);
    if (isForbiddenFilename(cleaned)) {
      findings.push({ rule: "forbidden-file", location: cleaned, preview: redact(path.basename(cleaned)) });
    }
  }

  const patchText = runGit(repo, [
    "-c", "diff.noprefix=false",
    "-c", "diff.mnemonicPrefix=false",
    "log", "-m", "-p", "-U0",
    "--no-ext-diff", "--no-textconv",
    "--diff-filter=ACMR",
    ...rangeArgs,
  ]);
  if (patchText) {
    scanPatchText(patchText, denylist, findings);
  }

  const msgRaw = runGit(repo, ["log", "--format=%H%x00%B%x00", ...rangeArgs]);
  const parts = msgRaw.split("\0");
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const sha = parts[i].trim();
    const msg = parts[i + 1] || "";
    if (!sha) continue;
    const shortSha = sha.slice(0, 7);
    for (const line of msg.split(/\r?\n/)) {
      scanLine(line, `commit:${shortSha}`, denylist, findings);
    }
  }
}

function resolveBaseRef(repo, explicitBase) {
  if (explicitBase) {
    const ok = runGit(repo, ["rev-parse", "--verify", "--end-of-options", `${explicitBase}^{commit}`], { allowFail: true });
    if (!ok) {
      die("invalid --base ref: " + explicitBase, 2);
    }
    return ok.trim();
  }
  const upstream = runGit(repo, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], { allowFail: true });
  if (upstream && upstream.trim()) {
    const ok = runGit(repo, ["rev-parse", "--verify", "--end-of-options", `${upstream.trim()}^{commit}`], { allowFail: true });
    if (ok) return ok.trim();
  }
  for (const candidate of ["forgejo/master", "forgejo/main", "origin/main", "origin/master"]) {
    const ok = runGit(repo, ["rev-parse", "--verify", "--end-of-options", `${candidate}^{commit}`], { allowFail: true });
    if (ok) return ok.trim();
  }
  return null;
}

function extractRemoteHost(remoteUrl) {
  const s = String(remoteUrl || "").trim();
  if (!s) return "";
  if (/^https?:\/\//i.test(s) || /^ssh:\/\//i.test(s)) {
    try {
      return new URL(s).hostname.toLowerCase();
    } catch {
      return "";
    }
  }
  // SCP-style SSH remote: git@github.com:owner/repo.git
  const scp = /^[^@\s/]+@([A-Za-z0-9._-]+):/.exec(s);
  return scp ? scp[1].toLowerCase() : "";
}

function checkIdentity(repo, findings) {
  const emailRaw = runGit(repo, ["config", "user.email"], { allowFail: true });
  const email = emailRaw ? emailRaw.trim() : "";
  if (!email) {
    findings.push({ rule: "git-identity", location: "git-config:user.email", preview: "***" });
    return;
  }
  const originUrl = runGit(repo, ["remote", "get-url", "origin"], { allowFail: true });
  const host = extractRemoteHost(originUrl);
  if (host === "github.com" && process.env.LEAK_ALLOW_EMAIL !== "1") {
    if (!email.toLowerCase().endsWith("@users.noreply.github.com")) {
      findings.push({ rule: "git-identity", location: "git-config:user.email", preview: redact(email) });
    }
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(opts.repo) || !fs.statSync(opts.repo).isDirectory()) {
    die("repo directory does not exist: " + opts.repo, 2);
  }
  const inside = runGit(opts.repo, ["rev-parse", "--is-inside-work-tree"], { allowFail: true });
  if (!inside || inside.trim() !== "true") {
    die("not inside a git work tree: " + opts.repo, 2);
  }

  const denylist = loadDenylist(opts.repo);
  const findings = [];

  if (opts.checkIdentity) {
    checkIdentity(opts.repo, findings);
  }

  if (opts.fullTree) {
    scanFullTree(opts.repo, denylist, findings);
  } else {
    // 1. Staged filenames & diff (ACMR only so deleting forbidden files is never blocked)
    const stagedNames = runGit(opts.repo, ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"]);
    for (const relPath of stagedNames.split("\0").filter(Boolean)) {
      if (isForbiddenFilename(relPath)) {
        findings.push({ rule: "forbidden-file", location: relPath, preview: redact(path.basename(relPath)) });
      }
    }
    const stagedPatch = runGit(opts.repo, [
      "-c", "diff.noprefix=false",
      "-c", "diff.mnemonicPrefix=false",
      "diff", "--cached", "-U0",
      "--no-ext-diff", "--no-textconv",
      "--diff-filter=ACMR",
    ]);
    if (stagedPatch) {
      scanPatchText(stagedPatch, denylist, findings);
    }

    // 2. Unpushed commits (skip cleanly if HEAD is unborn)
    const headExists = runGit(opts.repo, ["rev-parse", "--verify", "HEAD"], { allowFail: true });
    if (headExists) {
      const baseRef = resolveBaseRef(opts.repo, opts.base);
      if (baseRef) {
        scanCommitHistory(opts.repo, [`${baseRef}..HEAD`], denylist, findings);
      } else {
        // Brand-new repo with commits but no upstream: scan full tree + full HEAD history
        scanFullTree(opts.repo, denylist, findings);
        scanCommitHistory(opts.repo, ["HEAD"], denylist, findings);
      }
    }
  }

  if (findings.length > 0) {
    for (const f of findings) {
      process.stderr.write(`${f.rule}  ${f.location}  ${f.preview}\n`);
    }
    process.stderr.write(`leak-check FAILED: ${findings.length} finding(s) detected.\n`);
    process.exit(1);
  }

  process.stdout.write("leak-check ok: 0 findings\n");
  process.exit(0);
}

main();
