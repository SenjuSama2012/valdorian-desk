#!/usr/bin/env node
// Deterministic zero-dependency DB & persistence hygiene gate.
// Scans SQL, migrations, and persistence code for near-zero-false-positive
// Hard No-Go violations across SQLite, PostgreSQL, Redis, and Sync/Outbox.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_BUFFER = 64 * 1024 * 1024;
const MAX_WALK_DEPTH = 32;
const MAX_CONFIG_BYTES = 64 * 1024;
const MAX_IGNORE_PATHS = 256;

const SCANNED_EXTS = new Set([
  ".sql", ".rs", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".py", ".go",
]);

const SKIP_SEGMENTS = new Set([
  "node_modules", ".git", "dist", "build", "target",
  ".next", ".nuxt", "coverage", "vendor", ".scratch",
]);

const TEST_DIR_SEGMENTS = new Set([
  "__tests__", "tests", "fixtures", "testdata",
]);

const ROOT_MANIFESTS = [
  "Cargo.toml",
  "package.json",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "prisma/schema.prisma",
  "drizzle.config.ts",
  "drizzle.config.js",
  "drizzle.config.mjs",
  "drizzle.config.cjs",
  "drizzle.config.json",
];

const USAGE = "usage: node scripts/db-hygiene-check.mjs [--repo <dir>] [--full-tree | --staged | --diff <ref>] [--json] [--help | -h]";

function redactHome(str) {
  let out = String(str == null ? "" : str);
  const home = os.homedir();
  if (home && home.length > 1) {
    out = out.split(home).join("~");
  }
  out = out.replace(/\/home\/[A-Za-z0-9._-]+\//g, "~/");
  out = out.replace(/\/Users\/[A-Za-z0-9._-]+\//g, "~/");
  out = out.replace(/[A-Za-z]:\\Users\\[A-Za-z0-9._-]+\\/g, "~\\");
  return out;
}

function failConfig(msg) {
  process.stderr.write("db-hygiene-check error: " + redactHome(msg) + "\n");
  process.exit(2);
}

function parseArgs(argv) {
  const opts = {
    repo: process.cwd(),
    mode: "working-tree",
    diffRef: null,
    json: false,
    help: false,
  };
  let modeSet = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--repo") {
      const val = argv[++i];
      if (!val || val.startsWith("-")) failConfig("missing or invalid value for --repo");
      opts.repo = val;
    } else if (arg === "--full-tree") {
      if (modeSet) failConfig("cannot combine --full-tree with another mode");
      opts.mode = "full-tree";
      modeSet = true;
    } else if (arg === "--staged") {
      if (modeSet) failConfig("cannot combine --staged with another mode");
      opts.mode = "staged";
      modeSet = true;
    } else if (arg === "--diff") {
      if (modeSet) failConfig("cannot combine --diff with another mode");
      const val = argv[++i];
      if (!val || val.startsWith("-")) failConfig("missing or invalid <ref> for --diff");
      opts.mode = "diff";
      opts.diffRef = val;
      modeSet = true;
    } else {
      failConfig("unknown argument: " + arg + "\n" + USAGE);
    }
  }
  return opts;
}

function runGit(cwd, args, { allowFail = false, encoding = "utf8" } = {}) {
  try {
    return execFileSync("git", args, {
      cwd,
      shell: false,
      maxBuffer: MAX_BUFFER,
      encoding,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    if (allowFail) return null;
    const stderr = err && err.stderr ? String(err.stderr).trim() : String(err && err.message || err);
    failConfig("git " + args[0] + " failed: " + stderr);
  }
}

function isContained(canonicalTarget, canonicalRoot) {
  if (canonicalRoot === path.sep) return canonicalTarget.startsWith(path.sep);
  return canonicalTarget.startsWith(canonicalRoot + path.sep);
}

function safeReadDiskFile(canonicalRepo, relPath, maxBytes, { failOnSymlink = false } = {}) {
  const parts = relPath.split("/").filter(Boolean);
  let cur = canonicalRepo;
  for (let i = 0; i < parts.length; i++) {
    cur = path.join(cur, parts[i]);
    let st;
    try {
      st = fs.lstatSync(cur);
    } catch {
      return null;
    }
    if (st.isSymbolicLink()) {
      if (failOnSymlink) failConfig("symlinked file is not allowed: " + relPath);
      return null;
    }
    if (i < parts.length - 1 && !st.isDirectory()) return null;
    if (i === parts.length - 1) {
      if (!st.isFile()) return null;
      if (st.size > maxBytes) {
        if (failOnSymlink) failConfig("file exceeds size limit (" + maxBytes + " bytes): " + relPath);
        return null;
      }
    }
  }
  let realFile;
  try {
    realFile = fs.realpathSync(cur);
  } catch {
    return null;
  }
  if (!isContained(realFile, canonicalRepo)) {
    if (failOnSymlink) failConfig("path escapes repository root: " + relPath);
    return null;
  }
  try {
    return fs.readFileSync(realFile);
  } catch {
    return null;
  }
}

function isBinaryBuffer(buf) {
  const len = Math.min(buf.length, 8192);
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function loadConfig(canonicalRepo) {
  const cfgPath = path.join(canonicalRepo, ".senju-db-check.json");
  let st;
  try {
    st = fs.lstatSync(cfgPath);
  } catch (err) {
    if (err && err.code === "ENOENT") return { ignorePaths: [], dialect: null };
    failConfig("unable to inspect .senju-db-check.json: " + (err.message || err));
  }
  if (st.isSymbolicLink()) failConfig(".senju-db-check.json must not be a symlink");
  if (!st.isFile()) failConfig(".senju-db-check.json must be a regular file");
  if (st.size > MAX_CONFIG_BYTES) failConfig(".senju-db-check.json exceeds 64 KiB limit");

  const realCfg = fs.realpathSync(cfgPath);
  if (!isContained(realCfg, canonicalRepo)) failConfig(".senju-db-check.json escapes repository root");

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(realCfg, "utf8"));
  } catch (err) {
    failConfig("invalid JSON in .senju-db-check.json: " + (err.message || err));
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    failConfig(".senju-db-check.json must be a JSON object");
  }
  const allowedKeys = new Set(["ignorePaths", "dialect"]);
  const forbidden = new Set(["__proto__", "constructor", "prototype"]);
  for (const key of Object.getOwnPropertyNames(parsed)) {
    if (forbidden.has(key) || !allowedKeys.has(key)) {
      failConfig("unsupported key in .senju-db-check.json: " + key);
    }
  }

  const ignorePaths = [];
  if (Object.prototype.hasOwnProperty.call(parsed, "ignorePaths")) {
    if (!Array.isArray(parsed.ignorePaths)) failConfig("ignorePaths must be an array");
    if (parsed.ignorePaths.length > MAX_IGNORE_PATHS) {
      failConfig("ignorePaths exceeds maximum length of " + MAX_IGNORE_PATHS);
    }
    for (const raw of parsed.ignorePaths) {
      if (typeof raw !== "string" || !raw.trim()) failConfig("ignorePaths entries must be non-empty strings");
      if (raw.includes("\0") || raw.includes("\\") || raw.startsWith("/")) {
        failConfig("ignorePaths entry must be a relative POSIX path prefix: " + raw);
      }
      const norm = raw.replace(/\/+$/, "");
      if (!norm) failConfig("ignorePaths entry must not be empty: " + raw);
      const segs = norm.split("/");
      if (segs.some((s) => s === "" || s === "." || s === "..")) {
        failConfig("ignorePaths entry contains invalid path segment: " + raw);
      }
      ignorePaths.push(norm);
    }
  }

  let dialect = null;
  if (Object.prototype.hasOwnProperty.call(parsed, "dialect")) {
    if (parsed.dialect !== "sqlite" && parsed.dialect !== "postgres" && parsed.dialect !== "both") {
      failConfig("dialect in .senju-db-check.json must be 'sqlite', 'postgres', or 'both'");
    }
    dialect = parsed.dialect;
  }

  return { ignorePaths, dialect };
}

function normalizeRel(p) {
  return String(p || "").replace(/\\/g, "/").replace(/^\.\//, "");
}

function isSkippedPath(rel, ignorePaths) {
  const segs = rel.split("/");
  if (segs[0] === "skills") return true;
  for (const seg of segs) {
    if (SKIP_SEGMENTS.has(seg)) return true;
  }
  for (const ign of ignorePaths) {
    if (rel === ign || rel.startsWith(ign + "/")) return true;
  }
  return false;
}

function isExcludedTestOrSelf(rel) {
  if (rel === "smoke.mjs" || rel === "scripts/db-hygiene-check.mjs") return true;
  const segs = rel.split("/");
  const base = segs[segs.length - 1] || "";
  if (/\.test\.[^/]+$/i.test(base) || /\.spec\.[^/]+$/i.test(base)) return true;
  for (let i = 0; i < segs.length - 1; i++) {
    if (TEST_DIR_SEGMENTS.has(segs[i])) return true;
  }
  return false;
}

function hasScannedExt(rel) {
  const ext = path.extname(rel).toLowerCase();
  return SCANNED_EXTS.has(ext);
}

function walkNonGitTree(canonicalRepo, ignorePaths) {
  const results = [];
  function walk(absDir, relPrefix, depth) {
    if (depth > MAX_WALK_DEPTH) return;
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      const rel = relPrefix ? relPrefix + "/" + ent.name : ent.name;
      if (isSkippedPath(rel, ignorePaths)) continue;
      const absChild = path.join(absDir, ent.name);
      let st;
      try {
        st = fs.lstatSync(absChild);
      } catch {
        continue;
      }
      if (st.isSymbolicLink()) continue;
      let realChild;
      try {
        realChild = fs.realpathSync(absChild);
      } catch {
        continue;
      }
      if (!isContained(realChild, canonicalRepo)) continue;
      if (st.isDirectory()) {
        walk(absChild, rel, depth + 1);
      } else if (st.isFile() && hasScannedExt(rel) && !isExcludedTestOrSelf(rel)) {
        results.push(rel);
      }
    }
  }
  walk(canonicalRepo, "", 0);
  return results;
}

function readGitBlob(repoRoot, sha) {
  const sizeStr = runGit(repoRoot, ["cat-file", "-s", sha], { allowFail: true });
  if (sizeStr == null) return null;
  const size = Number(sizeStr.trim());
  if (!Number.isFinite(size) || size > MAX_FILE_BYTES) return null;
  const buf = runGit(repoRoot, ["cat-file", "blob", sha], { allowFail: true, encoding: null });
  if (!buf || isBinaryBuffer(buf)) return null;
  return buf.toString("utf8");
}

function loadIndexMap(repoRoot) {
  const raw = runGit(repoRoot, ["--literal-pathspecs", "ls-files", "-s", "-z"], { encoding: null });
  const map = new Map();
  if (!raw || !raw.length) return map;
  const str = raw.toString("utf8");
  for (const rec of str.split("\0")) {
    if (!rec) continue;
    const tab = rec.indexOf("\t");
    if (tab < 0) continue;
    const meta = rec.slice(0, tab).split(/\s+/);
    const mode = meta[0];
    const sha = meta[1];
    const stage = meta[2];
    const rel = normalizeRel(rec.slice(tab + 1));
    if (mode === "120000" || mode === "160000") continue;
    if (stage !== "0") continue;
    map.set(rel, sha);
  }
  return map;
}

function loadHeadTreeMap(repoRoot) {
  const raw = runGit(repoRoot, ["--literal-pathspecs", "ls-tree", "-r", "-l", "-z", "HEAD"], {
    allowFail: true,
    encoding: null,
  });
  const map = new Map();
  if (!raw || !raw.length) return map;
  const str = raw.toString("utf8");
  for (const rec of str.split("\0")) {
    if (!rec) continue;
    const tab = rec.indexOf("\t");
    if (tab < 0) continue;
    const meta = rec.slice(0, tab).trim().split(/\s+/);
    const mode = meta[0];
    const type = meta[1];
    const sha = meta[2];
    const size = Number(meta[3]);
    const rel = normalizeRel(rec.slice(tab + 1));
    if (type !== "blob" || mode === "120000" || mode === "160000") continue;
    if (!Number.isFinite(size) || size > MAX_FILE_BYTES) continue;
    map.set(rel, sha);
  }
  return map;
}

function collectFiles(opts, repoRoot, canonicalRepo, isGitRepo, config) {
  const files = [];
  if (opts.mode === "staged") {
    if (!isGitRepo) failConfig("--staged requires a git repository");
    const hasHead = runGit(repoRoot, ["rev-parse", "--verify", "HEAD"], { allowFail: true }) !== null;
    let changedRaw;
    if (hasHead) {
      changedRaw = runGit(repoRoot, ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], { encoding: null });
    } else {
      changedRaw = runGit(repoRoot, ["ls-files", "--cached", "-z"], { encoding: null });
    }
    const indexMap = loadIndexMap(repoRoot);
    const names = changedRaw.toString("utf8").split("\0").map(normalizeRel).filter(Boolean);
    for (const rel of names) {
      if (isSkippedPath(rel, config.ignorePaths) || !hasScannedExt(rel) || isExcludedTestOrSelf(rel)) continue;
      const sha = indexMap.get(rel);
      if (!sha) continue;
      const content = readGitBlob(repoRoot, sha);
      if (content != null) files.push({ rel, content });
    }
    return { files, blobMap: indexMap };
  }

  if (opts.mode === "diff") {
    if (!isGitRepo) failConfig("--diff requires a git repository");
    runGit(repoRoot, ["rev-parse", "--verify", "--end-of-options", opts.diffRef + "^{commit}"]);
    const diffRaw = runGit(
      repoRoot,
      ["diff", "--name-only", "--diff-filter=ACMR", "-z", opts.diffRef + "...HEAD", "--"],
      { encoding: null }
    );
    const headMap = loadHeadTreeMap(repoRoot);
    const names = diffRaw.toString("utf8").split("\0").map(normalizeRel).filter(Boolean);
    for (const rel of names) {
      if (isSkippedPath(rel, config.ignorePaths) || !hasScannedExt(rel) || isExcludedTestOrSelf(rel)) continue;
      const sha = headMap.get(rel);
      if (!sha) continue;
      const content = readGitBlob(repoRoot, sha);
      if (content != null) files.push({ rel, content });
    }
    return { files, blobMap: headMap };
  }

  if (opts.mode === "full-tree") {
    let rels;
    if (isGitRepo) {
      const lsRaw = runGit(repoRoot, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
        encoding: null,
      });
      rels = lsRaw.toString("utf8").split("\0").map(normalizeRel).filter(Boolean);
    } else {
      rels = walkNonGitTree(canonicalRepo, config.ignorePaths);
    }
    const seen = new Set();
    for (const rel of rels) {
      if (seen.has(rel)) continue;
      seen.add(rel);
      if (isSkippedPath(rel, config.ignorePaths) || !hasScannedExt(rel) || isExcludedTestOrSelf(rel)) continue;
      const buf = safeReadDiskFile(canonicalRepo, rel, MAX_FILE_BYTES);
      if (!buf || isBinaryBuffer(buf)) continue;
      files.push({ rel, content: buf.toString("utf8") });
    }
    return { files, blobMap: null };
  }

  // Default working-tree mode
  if (!isGitRepo) failConfig("default working-tree mode requires a git repository (use --full-tree for non-git dirs)");
  const hasHead = runGit(repoRoot, ["rev-parse", "--verify", "HEAD"], { allowFail: true }) !== null;
  const relSet = new Set();
  if (hasHead) {
    const unstaged = runGit(repoRoot, ["diff", "--name-only", "--diff-filter=ACMR", "-z"], { encoding: null });
    const staged = runGit(repoRoot, ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z"], { encoding: null });
    for (const raw of [unstaged, staged]) {
      for (const n of raw.toString("utf8").split("\0").map(normalizeRel).filter(Boolean)) relSet.add(n);
    }
  } else {
    const cached = runGit(repoRoot, ["ls-files", "--cached", "-z"], { encoding: null });
    for (const n of cached.toString("utf8").split("\0").map(normalizeRel).filter(Boolean)) relSet.add(n);
  }
  const untracked = runGit(repoRoot, ["ls-files", "--others", "--exclude-standard", "-z"], { encoding: null });
  for (const n of untracked.toString("utf8").split("\0").map(normalizeRel).filter(Boolean)) relSet.add(n);

  for (const rel of Array.from(relSet).sort()) {
    if (isSkippedPath(rel, config.ignorePaths) || !hasScannedExt(rel) || isExcludedTestOrSelf(rel)) continue;
    const buf = safeReadDiskFile(canonicalRepo, rel, MAX_FILE_BYTES);
    if (!buf || isBinaryBuffer(buf)) continue;
    files.push({ rel, content: buf.toString("utf8") });
  }
  return { files, blobMap: null };
}

function detectRepoDialect(opts, repoRoot, canonicalRepo, blobMap) {
  let repoHasSqlite = false;
  let repoHasPostgres = false;
  for (const manifest of ROOT_MANIFESTS) {
    let text = null;
    if ((opts.mode === "staged" || opts.mode === "diff") && blobMap) {
      const sha = blobMap.get(manifest);
      if (sha) text = readGitBlob(repoRoot, sha);
    } else {
      const buf = safeReadDiskFile(canonicalRepo, manifest, MAX_FILE_BYTES);
      if (buf && !isBinaryBuffer(buf)) text = buf.toString("utf8");
    }
    if (!text) continue;
    if (manifest === "package.json") {
      try {
        const pkg = JSON.parse(text);
        if (pkg && typeof pkg === "object") {
          const depSets = [pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies, pkg.peerDependencies];
          for (const deps of depSets) {
            if (!deps || typeof deps !== "object") continue;
            for (const k of Object.keys(deps)) {
              if (k === "pg" || k === "postgres" || k === "@neondatabase/serverless") repoHasPostgres = true;
              if (k === "better-sqlite3" || k === "sqlite3" || k === "@libsql/client") repoHasSqlite = true;
            }
          }
        }
      } catch {
        // Ignore malformed package.json for advisory dialect detection
      }
      continue;
    }
    if (
      /\brusqlite\b|\blibsql\b|\b(?:aio|py)?sqlite\d*\b|provider\s*=\s*"sqlite"|dialect\s*:\s*['"](?:sqlite|turso)['"]/i.test(text)
    ) {
      repoHasSqlite = true;
    }
    if (
      /\btokio-postgres\b|\bpostgres\b|\bpgx\b|\bpsycopg\d*(?:-binary)?\b|\basyncpg\b|github\.com\/jackc\/pgx|github\.com\/lib\/pq|provider\s*=\s*"postgres(?:ql)?"|dialect\s*:\s*['"]postgresql['"]/i.test(text)
    ) {
      repoHasPostgres = true;
    }
  }
  return { repoHasSqlite, repoHasPostgres };
}

function maskSqlComments(src) {
  const out = [];
  const allowDestructiveLines = new Set();
  let line = 1;
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === "\n") {
      out.push("\n");
      line++;
      i++;
      continue;
    }
    // Single-quoted literal
    if (ch === "'") {
      out.push(ch);
      i++;
      while (i < n) {
        const c = src[i];
        out.push(c);
        if (c === "\n") line++;
        i++;
        if (c === "'") {
          if (i < n && src[i] === "'") {
            out.push("'");
            i++;
          } else {
            break;
          }
        }
      }
      continue;
    }
    // Double-quoted identifier
    if (ch === '"') {
      out.push(ch);
      i++;
      while (i < n) {
        const c = src[i];
        out.push(c);
        if (c === "\n") line++;
        i++;
        if (c === '"') {
          if (i < n && src[i] === '"') {
            out.push('"');
            i++;
          } else {
            break;
          }
        }
      }
      continue;
    }
    // Dollar-quoted literal ($$...$$ or $tag$...$tag$)
    if (ch === "$") {
      const m = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(src.slice(i, i + 64));
      if (m) {
        const tag = m[0];
        out.push(tag);
        i += tag.length;
        const closeIdx = src.indexOf(tag, i);
        const end = closeIdx === -1 ? n : closeIdx + tag.length;
        for (let j = i; j < end; j++) {
          const c = src[j];
          out.push(c);
          if (c === "\n") line++;
        }
        i = end;
        continue;
      }
    }
    // Line comment --
    if (ch === "-" && i + 1 < n && src[i + 1] === "-") {
      const startLine = line;
      let comment = "";
      while (i < n && src[i] !== "\n") {
        comment += src[i];
        out.push(" ");
        i++;
      }
      if (/--\s*db-hygiene:allow-destructive\b/i.test(comment)) {
        allowDestructiveLines.add(startLine);
      }
      continue;
    }
    // Block comment /* ... */
    if (ch === "/" && i + 1 < n && src[i + 1] === "*") {
      out.push("  ");
      i += 2;
      let depth = 1;
      while (i < n && depth > 0) {
        if (src[i] === "/" && i + 1 < n && src[i + 1] === "*") {
          depth++;
          out.push("  ");
          i += 2;
        } else if (src[i] === "*" && i + 1 < n && src[i + 1] === "/") {
          depth--;
          out.push("  ");
          i += 2;
        } else {
          if (src[i] === "\n") {
            out.push("\n");
            line++;
          } else {
            out.push(" ");
          }
          i++;
        }
      }
      continue;
    }
    out.push(ch);
    i++;
  }
  return { masked: out.join(""), allowDestructiveLines };
}

function maskCLikeComments(src, ext) {
  const isRust = ext === ".rs";
  const out = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    // Rust raw string r#"..."# or r"..."
    if (isRust && ch === "r" && (i === 0 || !/[A-Za-z0-9_]/.test(src[i - 1]))) {
      let j = i + 1;
      while (j < n && src[j] === "#") j++;
      if (j < n && src[j] === '"') {
        const hashes = j - (i + 1);
        const closeDelim = '"' + "#".repeat(hashes);
        out.push(src.slice(i, j + 1));
        i = j + 1;
        const endIdx = src.indexOf(closeDelim, i);
        const end = endIdx === -1 ? n : endIdx + closeDelim.length;
        out.push(src.slice(i, end));
        i = end;
        continue;
      }
    }
    // Double-quoted or backtick string
    if (ch === '"' || ch === "`") {
      const q = ch;
      out.push(ch);
      i++;
      while (i < n) {
        const c = src[i];
        out.push(c);
        i++;
        if (c === "\\" && q !== "`" && i < n) {
          out.push(src[i]);
          i++;
        } else if (c === "\\" && q === "`" && ext !== ".go" && i < n) {
          out.push(src[i]);
          i++;
        } else if (c === q) {
          break;
        }
      }
      continue;
    }
    // Single-quoted string (with Rust lifetime 'a guard)
    if (ch === "'") {
      if (isRust) {
        // Distinguish char literal ('x', '\n', '\x7f', '\u{...}') from lifetime ('a, 'static)
        const charLit = /^'(?:[^'\\\n]|\\(?:[nrt0\\'"]|x[0-9a-fA-F]{2}|u\{[0-9a-fA-F_]+\}))'/.exec(src.slice(i, i + 16));
        if (charLit) {
          out.push(charLit[0]);
          i += charLit[0].length;
        } else {
          out.push(ch);
          i++;
        }
        continue;
      }
      out.push(ch);
      i++;
      while (i < n) {
        const c = src[i];
        out.push(c);
        i++;
        if (c === "\\" && i < n) {
          out.push(src[i]);
          i++;
        } else if (c === "'" || c === "\n") {
          break;
        }
      }
      continue;
    }
    // Line comment //
    if (ch === "/" && i + 1 < n && src[i + 1] === "/") {
      while (i < n && src[i] !== "\n") {
        out.push(" ");
        i++;
      }
      continue;
    }
    // Block comment /* ... */
    if (ch === "/" && i + 1 < n && src[i + 1] === "*") {
      out.push("  ");
      i += 2;
      while (i < n) {
        if (src[i] === "*" && i + 1 < n && src[i + 1] === "/") {
          out.push("  ");
          i += 2;
          break;
        }
        out.push(src[i] === "\n" ? "\n" : " ");
        i++;
      }
      continue;
    }
    out.push(ch);
    i++;
  }
  return out.join("");
}

function maskPythonComments(src) {
  const out = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const triple = src.slice(i, i + 3) === ch.repeat(3);
      const delim = triple ? ch.repeat(3) : ch;
      out.push(delim);
      i += delim.length;
      while (i < n) {
        if (src[i] === "\\" && i + 1 < n) {
          out.push(src[i], src[i + 1]);
          i += 2;
          continue;
        }
        if (src.slice(i, i + delim.length) === delim) {
          out.push(delim);
          i += delim.length;
          break;
        }
        out.push(src[i]);
        i++;
      }
      continue;
    }
    if (ch === "#") {
      while (i < n && src[i] !== "\n") {
        out.push(" ");
        i++;
      }
      continue;
    }
    out.push(ch);
    i++;
  }
  return out.join("");
}

function lineNumberAt(text, offset) {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === "\n") line++;
  }
  return line;
}

function splitSqlStatements(maskedSql) {
  const stmts = [];
  let start = 0;
  let i = 0;
  let depth = 0;
  const n = maskedSql.length;
  while (i < n) {
    const ch = maskedSql[i];
    if (ch === "'") {
      i++;
      while (i < n) {
        if (maskedSql[i] === "'") {
          i++;
          if (i < n && maskedSql[i] === "'") i++;
          else break;
        } else i++;
      }
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < n) {
        if (maskedSql[i] === '"') {
          i++;
          if (i < n && maskedSql[i] === '"') i++;
          else break;
        } else i++;
      }
      continue;
    }
    if (ch === "$") {
      const m = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(maskedSql.slice(i, i + 64));
      if (m) {
        const tag = m[0];
        i += tag.length;
        const closeIdx = maskedSql.indexOf(tag, i);
        i = closeIdx === -1 ? n : closeIdx + tag.length;
        continue;
      }
    }
    if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
    else if (ch === ";" && depth === 0) {
      const slice = maskedSql.slice(start, i);
      const leadMatch = /^\s*/.exec(slice);
      const lead = leadMatch ? leadMatch[0].length : 0;
      const trimmed = slice.trim();
      if (trimmed) {
        stmts.push({
          text: trimmed,
          offset: start + lead,
          line: lineNumberAt(maskedSql, start + lead),
        });
      }
      start = i + 1;
    }
    i++;
  }
  const tail = maskedSql.slice(start);
  const leadMatch = /^\s*/.exec(tail);
  const lead = leadMatch ? leadMatch[0].length : 0;
  const trimmed = tail.trim();
  if (trimmed) {
    stmts.push({
      text: trimmed,
      offset: start + lead,
      line: lineNumberAt(maskedSql, start + lead),
    });
  }
  return stmts;
}

function splitDepthZeroCommas(text) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === "'") {
      i++;
      while (i < n) {
        if (text[i] === "'") {
          i++;
          if (i < n && text[i] === "'") i++;
          else break;
        } else i++;
      }
      continue;
    }
    if (ch === '"') {
      i++;
      while (i < n) {
        if (text[i] === '"') {
          i++;
          if (i < n && text[i] === '"') i++;
          else break;
        } else i++;
      }
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
    else if (ch === "," && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
    i++;
  }
  const last = text.slice(start).trim();
  if (last) parts.push(last);
  return parts;
}

function normalizeSqlIdent(raw) {
  if (!raw) return "";
  let s = raw.trim();
  const dot = s.lastIndexOf(".");
  if (dot >= 0) s = s.slice(dot + 1);
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("`") && s.endsWith("`"))) {
    s = s.slice(1, -1);
  }
  return s.trim().toLowerCase();
}

function hasSqliteStrictTable(stmts) {
  for (const s of stmts) {
    if (!/^CREATE\s+(?:TEMP(?:ORARY)?\s+)?TABLE\b/i.test(s.text)) continue;
    const openIdx = s.text.indexOf("(");
    if (openIdx < 0) continue;
    let depth = 0;
    let closeIdx = -1;
    for (let i = openIdx; i < s.text.length; i++) {
      const ch = s.text[i];
      if (ch === "'") {
        i++;
        while (i < s.text.length) {
          if (s.text[i] === "'") {
            if (i + 1 < s.text.length && s.text[i + 1] === "'") i += 2;
            else break;
          } else i++;
        }
        continue;
      }
      if (ch === "(") depth++;
      else if (ch === ")") {
        depth--;
        if (depth === 0) {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx >= 0) {
      const tail = s.text.slice(closeIdx + 1);
      if (/^\s*(?:WITHOUT\s+ROWID\s*,\s*)?STRICT\b/i.test(tail)) return true;
    }
  }
  return false;
}

function parsePositiveLockTimeout(stmtText) {
  const m = /^SET\s+(?:LOCAL\s+)?lock_timeout\s*(?:=|TO)\s+(.+)$/i.exec(stmtText);
  if (!m) return null;
  let val = m[1].trim();
  if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) {
    val = val.slice(1, -1).trim();
  }
  if (/^DEFAULT$/i.test(val)) return false;
  const numMatch = /^(\d+(?:\.\d+)?)\s*(?:us|ms|s|min|h|d)?$/i.exec(val);
  if (!numMatch) return false;
  return Number(numMatch[1]) > 0;
}

function checkSqliteRules(rel, text, hardViolations) {
  const push = (rule, line, message) => hardViolations.push({ rule, file: rel, line, message });

  const syncRe = /\bPRAGMA\s+(?:[\w"`]+\.)?synchronous\s*(?:=|\()\s*['"]?(?:OFF|0)['"]?/gi;
  let m;
  while ((m = syncRe.exec(text)) !== null) {
    push("sqlite-sync-off", lineNumberAt(text, m.index), "PRAGMA synchronous=OFF disables fsync and risks database corruption on crash");
  }

  const journalRe = /\bPRAGMA\s+(?:[\w"`]+\.)?journal_mode\s*(?:=|\()\s*['"]?(?:OFF|MEMORY)['"]?/gi;
  while ((m = journalRe.exec(text)) !== null) {
    push("sqlite-journal-off", lineNumberAt(text, m.index), "PRAGMA journal_mode=OFF|MEMORY compromises durability on persistent SQLite databases");
  }

  const ignoreRe = /\bPRAGMA\s+(?:[\w"`]+\.)?(?:ignore_check_constraints|legacy_alter_table)\s*(?:=|\()\s*['"]?(?:ON|1|TRUE|YES)['"]?/gi;
  while ((m = ignoreRe.exec(text)) !== null) {
    push("sqlite-ignore-check", lineNumberAt(text, m.index), "Disabling SQLite CHECK constraints or enabling legacy_alter_table risks silent schema corruption");
  }

  const fkOffRe = /\bPRAGMA\s+(?:[\w"`]+\.)?foreign_keys\s*(?:=|\()\s*['"]?(?:OFF|0|FALSE|NO)['"]?/gi;
  const fkOnRe = /\bPRAGMA\s+(?:[\w"`]+\.)?foreign_keys\s*(?:=|\()\s*['"]?(?:ON|1|TRUE|YES)['"]?/gi;
  const hasFkCheck = /\bPRAGMA\s+(?:[\w"`]+\.)?foreign_key_check\b|\bFROM\s+(?:[\w"`]+\.)?pragma_foreign_key_check\b|\bpragma_foreign_key_check\s*\(/i.test(text);
  let lastOnOffset = -1;
  while ((m = fkOnRe.exec(text)) !== null) {
    lastOnOffset = m.index;
  }
  while ((m = fkOffRe.exec(text)) !== null) {
    const hasOnAfterOff = lastOnOffset > m.index;
    if (!(hasOnAfterOff && hasFkCheck)) {
      push(
        "sqlite-fk-off-unrestored",
        lineNumberAt(text, m.index),
        "PRAGMA foreign_keys=OFF requires both a subsequent PRAGMA foreign_keys=ON restore and PRAGMA foreign_key_check (or pragma_foreign_key_check) in the same file"
      );
    }
  }
}

function checkPgAdvisoryLock(rel, text, hardViolations) {
  const re = /\bpg_advisory_lock\s*\(/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    hardViolations.push({
      rule: "pg-session-advisory-lock",
      file: rel,
      line: lineNumberAt(text, m.index),
      message: "Session-scoped pg_advisory_lock() leaks under PgBouncer transaction pooling; use pg_advisory_xact_lock()",
    });
  }
}

function checkOutboxUpdateWarning(rel, text, isSql, warnings) {
  const re = /\bUPDATE\s+\w*outbox\w*\s+SET\b/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    let end = text.length;
    if (isSql) {
      const semi = text.indexOf(";", m.index);
      if (semi >= 0) end = semi;
    } else {
      for (let j = m.index + m[0].length; j < text.length; j++) {
        const c = text[j];
        if (c === ";" || c === '"' || c === "'" || c === "`") {
          end = j;
          break;
        }
      }
    }
    const snippet = text.slice(m.index, end);
    const whereMatch = /\bWHERE\b([\s\S]*)$/i.exec(snippet);
    if (!whereMatch) continue;
    const whereClause = whereMatch[1];
    if (/^\s*id\s*=/i.test(whereClause) && !/\b(?:status|worker_id|epoch|lease\w*)\b/i.test(whereClause)) {
      warnings.push({
        rule: "sync-unguarded-outbox-update",
        file: rel,
        line: lineNumberAt(text, m.index),
        message: "Outbox UPDATE filters by id alone; include status, worker_id, epoch, or lease OCC guard",
      });
    }
  }
}

function scanSqlFile(rel, rawContent, configDialect, repoDialect, hardViolations, warnings) {
  const { masked, allowDestructiveLines } = maskSqlComments(rawContent);
  const stmts = splitSqlStatements(masked);

  const fileHasSqlite =
    /\bPRAGMA\b|\bAUTOINCREMENT\b|\bWITHOUT\s+ROWID\b/i.test(masked) ||
    hasSqliteStrictTable(stmts);
  const fileHasPostgres =
    /\bTIMESTAMPTZ\b|\bJSONB\b|\b(?:BIG|SMALL)?SERIAL\b|\bCREATE\s+EXTENSION\b|\bCONCURRENTLY\b|\bpg_advisory_|\block_timeout\b|\bFORCE\s+ROW\s+LEVEL\s+SECURITY\b/i.test(masked);

  let runSqlite = false;
  let runPostgres = false;
  if (configDialect === "sqlite") {
    runSqlite = true;
  } else if (configDialect === "postgres") {
    runPostgres = true;
  } else if (configDialect === "both") {
    runSqlite = true;
    runPostgres = true;
  } else {
    runSqlite = fileHasSqlite || (repoDialect.repoHasSqlite && !fileHasPostgres);
    runPostgres = fileHasPostgres || (repoDialect.repoHasPostgres && !repoDialect.repoHasSqlite && !fileHasSqlite);
  }

  // Universal SQL checks
  for (const s of stmts) {
    const delMatch = /^DELETE\s+FROM\s+(?:ONLY\s+)?(?:"[^"]+"|`[^`]+`|[\w.]+)(?:\s+(?:AS\s+)?[\w"]+)?\s*(?:RETURNING\b[\s\S]*)?$/i.exec(s.text);
    if (delMatch && !/\bWHERE\b/i.test(s.text)) {
      const allowed = allowDestructiveLines.has(s.line) || allowDestructiveLines.has(s.line - 1);
      if (!allowed) {
        hardViolations.push({
          rule: "sql-unqualified-delete",
          file: rel,
          line: s.line,
          message: "Unqualified DELETE without WHERE clause (add WHERE or -- db-hygiene:allow-destructive on same/preceding line)",
        });
      }
    }
  }

  if (runSqlite) {
    checkSqliteRules(rel, masked, hardViolations);
  }

  if (runPostgres) {
    checkPgAdvisoryLock(rel, masked, hardViolations);

    const createdTables = new Set();
    const createdIndexes = new Set();
    for (const s of stmts) {
      const ct = /^CREATE\s+(?:(?:GLOBAL|LOCAL)\s+)?(?:TEMP(?:ORARY)?\s+|UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"[^"]+"|[\w.]+)/i.exec(s.text);
      if (ct) {
        const nameMatch = /TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?("[^"]+"|[\w.]+)/i.exec(ct[0]);
        if (nameMatch) createdTables.add(normalizeSqlIdent(nameMatch[1]));
      }
      const ci = /^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?("[^"]+"|[\w.]+)\s+ON\b/i.exec(s.text);
      if (ci) createdIndexes.add(normalizeSqlIdent(ci[1]));
    }

    const baseName = path.basename(rel);
    const baselineNameMatch = /^(?:0000|0001|001|01|init)[_-]|[_-]init\.sql$|^V1__.*\.sql$/i.test(baseName);
    let touchesPreExisting = false;
    for (const s of stmts) {
      const alt = /^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?("[^"]+"|[\w.]+)/i.exec(s.text);
      if (alt && !createdTables.has(normalizeSqlIdent(alt[1]))) touchesPreExisting = true;
      const drp = /^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?("[^"]+"|[\w.]+)/i.exec(s.text);
      if (drp && !createdTables.has(normalizeSqlIdent(drp[1]))) touchesPreExisting = true;
      const trn = /^TRUNCATE\s+(?:TABLE\s+)?(?:ONLY\s+)?("[^"]+"|[\w.]+)/i.exec(s.text);
      if (trn && !createdTables.has(normalizeSqlIdent(trn[1]))) touchesPreExisting = true;
    }
    const isBaseline = baselineNameMatch && !touchesPreExisting;

    let lockTimeoutActive = false;
    for (const s of stmts) {
      if (/^RESET\s+(?:ALL|lock_timeout)\b/i.test(s.text)) {
        lockTimeoutActive = false;
        continue;
      }
      const ltParsed = parsePositiveLockTimeout(s.text);
      if (ltParsed !== null) {
        lockTimeoutActive = ltParsed;
        continue;
      }

      // pg-destructive-ddl
      const dropTbl = /^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?("[^"]+"|[\w.]+)/i.exec(s.text);
      const truncTbl = /^TRUNCATE\s+(?:TABLE\s+)?(?:ONLY\s+)?("[^"]+"|[\w.]+)/i.exec(s.text);
      const isVacuumFull = /^VACUUM\s+(?:\([^)]*\bFULL\b[^)]*\)|FULL\b)/i.test(s.text);
      const isCluster = /^CLUSTER\b/i.test(s.text);
      const destructivePreExisting =
        (dropTbl && !createdTables.has(normalizeSqlIdent(dropTbl[1]))) ||
        (truncTbl && !createdTables.has(normalizeSqlIdent(truncTbl[1]))) ||
        isVacuumFull ||
        isCluster;
      if (destructivePreExisting) {
        const allowed = allowDestructiveLines.has(s.line) || allowDestructiveLines.has(s.line - 1);
        if (!allowed) {
          hardViolations.push({
            rule: "pg-destructive-ddl",
            file: rel,
            line: s.line,
            message: "Destructive or table-rewriting DDL (DROP TABLE/TRUNCATE/VACUUM FULL/CLUSTER) requires -- db-hygiene:allow-destructive on same/preceding line",
          });
        }
      }

      // pg-index-not-concurrent (same-file tables/indexes are always exempt; pre-existing tables require CONCURRENTLY even in baseline-named files)
      const createIdx = /^CREATE\s+(?:UNIQUE\s+)?INDEX\b/i.exec(s.text);
      if (createIdx && !/^CREATE\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\b/i.test(s.text)) {
        const onTbl = /\bON\s+(?:ONLY\s+)?("[^"]+"|[\w.]+)/i.exec(s.text);
        const tblName = onTbl ? normalizeSqlIdent(onTbl[1]) : "";
        if (!createdTables.has(tblName)) {
          hardViolations.push({
            rule: "pg-index-not-concurrent",
            file: rel,
            line: s.line,
            message: "CREATE INDEX on an existing table must use CONCURRENTLY to avoid blocking writes",
          });
        }
      }
      const dropIdx = /^DROP\s+INDEX\s+(?!CONCURRENTLY\b)(?:IF\s+EXISTS\s+)?("[^"]+"|[\w.]+)/i.exec(s.text);
      if (dropIdx && !createdIndexes.has(normalizeSqlIdent(dropIdx[1]))) {
        hardViolations.push({
          rule: "pg-index-not-concurrent",
          file: rel,
          line: s.line,
          message: "DROP INDEX on an existing index must use CONCURRENTLY to avoid ACCESS EXCLUSIVE lock",
        });
      }

      // ALTER TABLE checks on pre-existing tables
      const alterHdr = /^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?("[^"]+"|[\w.]+)\s+([\s\S]+)$/i.exec(s.text);
      if (alterHdr && !createdTables.has(normalizeSqlIdent(alterHdr[1]))) {
        if (!lockTimeoutActive) {
          hardViolations.push({
            rule: "pg-alter-no-lock-timeout",
            file: rel,
            line: s.line,
            message: "ALTER TABLE on an existing table requires an earlier non-zero SET lock_timeout",
          });
        }
        const actions = splitDepthZeroCommas(alterHdr[2]);
        for (const action of actions) {
          if (/^ADD\s+CONSTRAINT\b/i.test(action) && /\b(?:CHECK|FOREIGN\s+KEY)\b/i.test(action) && !/\bNOT\s+VALID\b/i.test(action)) {
            hardViolations.push({
              rule: "pg-constraint-not-valid",
              file: rel,
              line: s.line,
              message: "ALTER TABLE ADD CONSTRAINT (CHECK/FOREIGN KEY) must use NOT VALID followed by VALIDATE CONSTRAINT",
            });
          }
          if (
            /^ADD\s+(?:COLUMN\s+)?/i.test(action) &&
            /\bDEFAULT\b/i.test(action) &&
            /\b(?:gen_random_uuid|uuid_generate_v4|random|clock_timestamp|timeofday)\s*\(/i.test(action)
          ) {
            hardViolations.push({
              rule: "pg-volatile-default",
              file: rel,
              line: s.line,
              message: "Volatile DEFAULT in ALTER TABLE ADD COLUMN breaks catalog-only fast path and rewrites the table",
            });
          }
        }
      }
    }
  }

  checkOutboxUpdateWarning(rel, masked, true, warnings);
}

function scanCodeFile(rel, rawContent, configDialect, hardViolations, warnings) {
  const ext = path.extname(rel).toLowerCase();
  const masked = ext === ".py" ? maskPythonComments(rawContent) : maskCLikeComments(rawContent, ext);

  if (configDialect !== "postgres") {
    checkSqliteRules(rel, masked, hardViolations);
  }
  if (configDialect !== "sqlite") {
    checkPgAdvisoryLock(rel, masked, hardViolations);
  }

  // Redis blocking O(N) commands
  const fileHasRedisContext =
    /\b(?:ioredis|upstash|valkey|deadpool_redis|go-redis|redis)\b|rediss?:\/\/|\bredis(?:client|conn|pool|db|cache|store|url)\b/i.test(
      masked
    ) || /[a-z]Redis|Redis[A-Z_]/.test(masked);
  const redisMethodPatterns = [
    /\.keys\s*\(\s*['"]\*['"]/gi,
    /\.(?:flushall|flushdb)\s*\(/gi,
    /\.lrange\s*\([^,]+,\s*0\s*,\s*-1\s*\)/gi,
  ];
  const redisLiteralPatterns = [
    /['"]KEYS\s+\*['"]/gi,
    /['"](?:FLUSHALL|FLUSHDB)['"]/gi,
  ];
  const hasRedisReceiver = (offset) => {
    const before = masked.slice(Math.max(0, offset - 64), offset);
    const recv = /([A-Za-z_$][\w$]*)\s*$/.exec(before);
    return Boolean(recv && /(?:redis|valkey|cache)/i.test(recv[1]));
  };
  for (const re of redisMethodPatterns) {
    let m;
    while ((m = re.exec(masked)) !== null) {
      if (!fileHasRedisContext && !hasRedisReceiver(m.index)) continue;
      hardViolations.push({
        rule: "redis-blocking-cmd",
        file: rel,
        line: lineNumberAt(masked, m.index),
        message: "Blocking O(N) Redis command (KEYS */FLUSHALL/FLUSHDB/unbounded LRANGE) stalls the event loop",
      });
    }
  }
  for (const re of redisLiteralPatterns) {
    let m;
    while ((m = re.exec(masked)) !== null) {
      hardViolations.push({
        rule: "redis-blocking-cmd",
        file: rel,
        line: lineNumberAt(masked, m.index),
        message: "Blocking O(N) Redis command (KEYS */FLUSHALL/FLUSHDB/unbounded LRANGE) stalls the event loop",
      });
    }
  }

  // Heuristic: #[serde(...deny_unknown_fields...)] on versioned sync/outbox models
  if (ext === ".rs" && /\b(?:schema_version|sync_\w+|outbox)\b/i.test(masked)) {
    const serdeRe = /#\[serde\([^\]]*\bdeny_unknown_fields\b[^\]]*\)\]/g;
    let m;
    while ((m = serdeRe.exec(masked)) !== null) {
      warnings.push({
        rule: "sync-deny-unknown-fields",
        file: rel,
        line: lineNumberAt(masked, m.index),
        message: "deny_unknown_fields on versioned persisted/synced structs can break forward compatibility across N+1 payloads",
      });
    }
  }

  checkOutboxUpdateWarning(rel, masked, false, warnings);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(USAGE + "\n");
    process.exit(0);
  }

  let statRepo;
  try {
    statRepo = fs.statSync(opts.repo);
  } catch {
    failConfig("repository path does not exist: " + opts.repo);
  }
  if (!statRepo.isDirectory()) failConfig("repository path is not a directory: " + opts.repo);

  const gitTop = runGit(opts.repo, ["rev-parse", "--show-toplevel"], { allowFail: true });
  const isGitRepo = gitTop !== null && gitTop.trim().length > 0;
  const repoRoot = isGitRepo ? gitTop.trim() : opts.repo;
  const canonicalRepo = fs.realpathSync(repoRoot);

  const config = loadConfig(canonicalRepo);
  const { files, blobMap } = collectFiles(opts, repoRoot, canonicalRepo, isGitRepo, config);
  const repoDialect = detectRepoDialect(opts, repoRoot, canonicalRepo, blobMap);

  const hardViolations = [];
  const warnings = [];

  for (const { rel, content } of files) {
    const ext = path.extname(rel).toLowerCase();
    if (ext === ".sql") {
      scanSqlFile(rel, content, config.dialect, repoDialect, hardViolations, warnings);
    } else {
      scanCodeFile(rel, content, config.dialect, hardViolations, warnings);
    }
  }

  const reportDialect = config.dialect || "auto";
  const ok = hardViolations.length === 0;

  if (opts.json) {
    const payload = {
      ok,
      mode: opts.mode,
      dialect: reportDialect,
      scannedFiles: files.length,
      hardViolations,
      warnings,
    };
    process.stdout.write(redactHome(JSON.stringify(payload, null, 2)) + "\n");
  } else {
    for (const f of hardViolations) {
      process.stdout.write(redactHome(`FAIL  [${f.rule}] ${f.file}:${f.line} — ${f.message}`) + "\n");
    }
    for (const w of warnings) {
      process.stdout.write(redactHome(`WARN  [${w.rule}] ${w.file}:${w.line} — ${w.message}`) + "\n");
    }
    process.stdout.write(
      `db-hygiene-check: ${files.length} file(s) scanned, ${hardViolations.length} hard violation(s), ${warnings.length} warning(s)\n`
    );
  }

  process.exit(ok ? 0 : 1);
}

main();
